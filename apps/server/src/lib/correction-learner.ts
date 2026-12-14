import type { DatabaseSync } from "node:sqlite";
import { invalidateDictionaryCache } from "./dictionary-replacements.js";

export interface CorrectionPair {
  original: string;
  corrected: string;
  key: string;
  /** True when safe to add straight into unconditional dictionary regex rules. */
  safeForDictionary: boolean;
}

export interface LearnCorrectionResult {
  pairsEvaluated: number;
  dictionaryAdded: Array<{ key: string; value: string }>;
  vocabularyAdded: string[];
  promotedFromCandidates: Array<{ key: string; value: string }>;
}

const CANDIDATES_SETTING_KEY = "learned_correction_candidates";
const CANDIDATES_MAX_ENTRIES = 200;
const MAX_HUNKS_PER_CORRECTION = 4;
const MAX_WORDS_PER_HUNK = 4;
const MAX_PHRASE_CHARS = 48;

/**
 * Common standalone lowercase English words that should NOT be unconditionally
 * mapped in regex `dictionary` on a single occurrence (e.g. "cloud" -> "Claude"
 * would corrupt unrelated sentences like "cloud server"). Instead they boost
 * `vocabulary` immediately and only promote to `dictionary` after repeated
 * consistent corrections or explicit user confirmation.
 */
const AMBIGUOUS_SINGLE_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "but",
  "by",
  "can",
  "code",
  "cloud",
  "cursor",
  "data",
  "do",
  "fast",
  "flow",
  "for",
  "from",
  "get",
  "go",
  "good",
  "have",
  "he",
  "her",
  "here",
  "his",
  "how",
  "i",
  "if",
  "in",
  "into",
  "is",
  "it",
  "its",
  "just",
  "like",
  "line",
  "list",
  "make",
  "may",
  "me",
  "more",
  "my",
  "new",
  "no",
  "not",
  "now",
  "of",
  "on",
  "one",
  "or",
  "our",
  "out",
  "over",
  "point",
  "read",
  "right",
  "run",
  "rust",
  "say",
  "see",
  "set",
  "she",
  "so",
  "some",
  "start",
  "stop",
  "take",
  "test",
  "that",
  "the",
  "their",
  "them",
  "then",
  "there",
  "these",
  "they",
  "this",
  "time",
  "to",
  "two",
  "up",
  "use",
  "very",
  "was",
  "we",
  "well",
  "were",
  "what",
  "when",
  "which",
  "who",
  "will",
  "window",
  "windows",
  "with",
  "word",
  "work",
  "you",
  "your",
]);

interface WordToken {
  raw: string;
  core: string;
  lower: string;
}

function tokenizeWords(text: string): WordToken[] {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  return parts
    .map((raw) => {
      const core = raw.replace(/^[\s"'`([{]+|[\s"'`)\].,!?;:]+$/g, "");
      return {
        raw,
        core,
        lower: core.toLowerCase(),
      };
    })
    .filter((t) => t.core.length > 0);
}

function lcsAlignment(a: WordToken[], b: WordToken[]): Array<[number, number]> {
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () =>
    Array(m + 1).fill(0),
  );
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (a[i]!.core === b[j]!.core) {
        dp[i]![j] = 1 + dp[i + 1]![j + 1]!;
      } else {
        dp[i]![j] = Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
      }
    }
  }

  const pairs: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i]!.core === b[j]!.core) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      i++;
    } else {
      j++;
    }
  }
  return pairs;
}

function isBlockedSecretOrNoise(value: string): boolean {
  if (/https?:\/\//i.test(value)) return true;
  if (/@[^\s]+\.[^\s]+/.test(value)) return true;
  if (/^(sk-|ghp_|xoxb-|AIza|eyJ)[A-Za-z0-9_-]{6,}/.test(value)) return true;
  if (/\d{4,}/.test(value)) return true;
  if (/^\d[\d.,:%/-]*$/.test(value)) return true;
  return false;
}

function shouldAutoPromoteToDictionary(
  original: string,
  corrected: string,
): boolean {
  const origWords = original.split(/\s+/);
  const corrWords = corrected.split(/\s+/);
  // Multi-word misrecognition -> brand/phrase (e.g. "whisper flow" -> "Wispr Flow").
  if (origWords.length >= 2 || corrWords.length >= 2) return true;
  // Pure casing normalization of the exact same word ("cadence" -> "Cadence", "claude" -> "Claude").
  if (original.toLowerCase() === corrected.toLowerCase()) {
    return original !== corrected;
  }
  // Single non-ambiguous / misspelled token ("whisperflow" -> "Wispr Flow", "curser" -> "Cursor").
  return !AMBIGUOUS_SINGLE_WORDS.has(original.toLowerCase());
}

/**
 * Diff an original delivered transcript against the user's edited version and
 * extract crisp word/phrase replacement candidates.
 */
export function extractCorrectionPairs(
  originalText: string,
  editedText: string,
): CorrectionPair[] {
  const orig = originalText.trim();
  const edit = editedText.trim();
  if (!orig || !edit || orig === edit) return [];
  if (orig.length > 2000 || edit.length > 2000) return [];

  const a = tokenizeWords(orig);
  const b = tokenizeWords(edit);
  if (a.length === 0 || b.length === 0) return [];

  const anchors = lcsAlignment(a, b);
  // Skip wholesale rewrites where fewer than ~45% of original tokens match.
  if (a.length >= 4 && anchors.length / a.length < 0.45) {
    return [];
  }

  const results: CorrectionPair[] = [];
  let prevA = -1;
  let prevB = -1;

  const sentinelAnchors: Array<[number, number]> = [
    ...anchors,
    [a.length, b.length],
  ];

  for (const [currA, currB] of sentinelAnchors) {
    const gapA = a.slice(prevA + 1, currA);
    const gapB = b.slice(prevB + 1, currB);

    if (gapA.length > 0 && gapB.length > 0) {
      if (
        gapA.length <= MAX_WORDS_PER_HUNK &&
        gapB.length <= MAX_WORDS_PER_HUNK
      ) {
        const original = gapA.map((t) => t.core).join(" ");
        const corrected = gapB.map((t) => t.core).join(" ");
        if (
          original.length >= 2 &&
          corrected.length >= 2 &&
          original.length <= MAX_PHRASE_CHARS &&
          corrected.length <= MAX_PHRASE_CHARS &&
          original !== corrected &&
          !isBlockedSecretOrNoise(original) &&
          !isBlockedSecretOrNoise(corrected)
        ) {
          results.push({
            original,
            corrected,
            key: original.toLowerCase(),
            safeForDictionary: shouldAutoPromoteToDictionary(
              original,
              corrected,
            ),
          });
        }
      }
    } else if (
      currA < a.length &&
      currB < b.length &&
      a[currA]!.core !== b[currB]!.core &&
      a[currA]!.lower === b[currB]!.lower
    ) {
      // Exact word retained, casing changed (e.g. "claude" -> "Claude").
      const original = a[currA]!.core;
      const corrected = b[currB]!.core;
      if (
        original.length >= 2 &&
        original.length <= MAX_PHRASE_CHARS &&
        !isBlockedSecretOrNoise(corrected)
      ) {
        results.push({
          original,
          corrected,
          key: original.toLowerCase(),
          safeForDictionary: true,
        });
      }
    }

    prevA = currA;
    prevB = currB;
  }

  if (results.length === 0 || results.length > MAX_HUNKS_PER_CORRECTION) {
    return results.length > MAX_HUNKS_PER_CORRECTION ? [] : results;
  }
  return results;
}

/**
 * Locate where `pastedText` lives inside a larger text box (`fieldText`) using
 * leading/trailing shared words so edits made in-place inside an existing note
 * or Slack draft can be isolated cleanly without reading surrounding unrelated prose.
 */
export function findEditedSpanInField(
  pastedText: string,
  fieldText: string,
): string | null {
  const pasted = pastedText.trim();
  const field = fieldText.trim();
  if (!pasted || !field) return null;
  if (field === pasted) return null;

  const pWords = tokenizeWords(pasted);
  const fWords = tokenizeWords(field);
  if (pWords.length === 0 || fWords.length === 0) return null;

  // Locate approximate start via the first 2-3 shared words of pastedText.
  let startIdx = -1;
  const anchorLen = Math.min(3, pWords.length);
  for (let i = 0; i <= fWords.length - anchorLen; i++) {
    let matches = 0;
    for (let k = 0; k < anchorLen; k++) {
      if (fWords[i + k]!.lower === pWords[k]!.lower) matches++;
    }
    if (matches >= Math.min(2, anchorLen)) {
      startIdx = i;
      break;
    }
  }
  if (startIdx < 0) {
    return fWords.length <= pWords.length + 4 ? field : null;
  }

  // Locate approximate end near startIdx + pWords.length matching the last 1-2 words.
  const targetEnd = Math.min(fWords.length - 1, startIdx + pWords.length + 4);
  const tailTarget = pWords[pWords.length - 1]!.lower;
  let endIdx = Math.min(fWords.length - 1, startIdx + pWords.length - 1);
  for (
    let j = targetEnd;
    j >= Math.max(startIdx, startIdx + pWords.length - 4);
    j--
  ) {
    if (fWords[j]!.lower === tailTarget) {
      endIdx = j;
      break;
    }
  }

  const slice = fWords
    .slice(startIdx, endIdx + 1)
    .map((t) => t.raw)
    .join(" ");
  return slice && slice !== pasted ? slice : null;
}

type CandidateCounts = Record<string, { value: string; count: number }>;

function readCandidates(db: DatabaseSync): CandidateCounts {
  try {
    const row = db
      .prepare("SELECT value FROM settings WHERE key = ?")
      .get(CANDIDATES_SETTING_KEY) as { value: string } | undefined;
    if (!row?.value) return {};
    const parsed = JSON.parse(row.value) as unknown;
    return parsed && typeof parsed === "object"
      ? (parsed as CandidateCounts)
      : {};
  } catch {
    return {};
  }
}

function writeCandidates(db: DatabaseSync, candidates: CandidateCounts): void {
  const entries = Object.entries(candidates).slice(-CANDIDATES_MAX_ENTRIES);
  const trimmed = Object.fromEntries(entries);
  db.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
  ).run(CANDIDATES_SETTING_KEY, JSON.stringify(trimmed));
}

/**
 * Persist extracted correction deltas into `dictionary` and `vocabulary`
 * without clobbering existing user entries.
 */
export function learnFromCorrection(
  db: DatabaseSync,
  params: {
    originalText: string;
    editedText: string;
    forceDictionary?: boolean;
  },
): LearnCorrectionResult {
  const pairs = extractCorrectionPairs(params.originalText, params.editedText);
  const dictionaryAdded: Array<{ key: string; value: string }> = [];
  const vocabularyAdded: string[] = [];
  const promotedFromCandidates: Array<{ key: string; value: string }> = [];

  if (pairs.length === 0) {
    return {
      pairsEvaluated: 0,
      dictionaryAdded,
      vocabularyAdded,
      promotedFromCandidates,
    };
  }

  const insertDict = db.prepare(
    "INSERT OR IGNORE INTO dictionary (key, value) VALUES (?, ?)",
  );
  const insertVocab = db.prepare(
    "INSERT OR IGNORE INTO vocabulary (term, notes) VALUES (?, ?)",
  );
  const candidates = readCandidates(db);
  let candidatesDirty = false;

  for (const pair of pairs) {
    // Always add the corrected term to vocabulary for first-pass ASR bias.
    const vocabRes = insertVocab.run(
      pair.corrected,
      "Auto-learned from user correction",
    );
    if (vocabRes.changes > 0) {
      vocabularyAdded.push(pair.corrected);
    }

    if (pair.safeForDictionary || params.forceDictionary) {
      const dictRes = insertDict.run(pair.key, pair.corrected);
      if (dictRes.changes > 0) {
        dictionaryAdded.push({ key: pair.key, value: pair.corrected });
      }
      if (candidates[pair.key]) {
        delete candidates[pair.key];
        candidatesDirty = true;
      }
      continue;
    }

    // Ambiguous single lowercase word: promote on >=2 identical corrections.
    const prev = candidates[pair.key];
    const nextCount =
      prev && prev.value.toLowerCase() === pair.corrected.toLowerCase()
        ? prev.count + 1
        : 1;
    if (nextCount >= 2) {
      const dictRes = insertDict.run(pair.key, pair.corrected);
      if (dictRes.changes > 0) {
        promotedFromCandidates.push({ key: pair.key, value: pair.corrected });
      }
      delete candidates[pair.key];
    } else {
      candidates[pair.key] = { value: pair.corrected, count: nextCount };
    }
    candidatesDirty = true;
  }

  if (candidatesDirty) {
    writeCandidates(db, candidates);
  }
  if (dictionaryAdded.length > 0 || promotedFromCandidates.length > 0) {
    invalidateDictionaryCache(db);
  }

  return {
    pairsEvaluated: pairs.length,
    dictionaryAdded,
    vocabularyAdded,
    promotedFromCandidates,
  };
}
