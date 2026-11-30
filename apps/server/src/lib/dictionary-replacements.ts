import type { DatabaseSync } from "node:sqlite";

/** Apply user dictionary word replacements (longest keys first). */
const CJK_SCRIPT_RE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const WORDLIKE_CHAR_CLASS = "[\\p{L}\\p{N}\\p{M}_]";

const TRAILING_PUNCT_RE = /[.\u2026,!?;:\s]+$/gu;
const OUTER_PUNCT_RE =
  /^[.\u2026,!?;:\u201C\u201D\u2018\u2019"'()[\]\s]+|[.\u2026,!?;:\u201C\u201D\u2018\u2019"'()[\]\s]+$/gu;
const LEADING_FILLERS_RE =
  /^(?:(?:um+|uh+|ah+|er+|hm+|hmm+|mm+|mhm+)(?:[,.\u2026!?;:\s]+|$))+/giu;
const TRAILING_FILLERS_RE =
  /(?:(?:^|[,.\u2026!?;:\s]+)(?:um+|uh+|ah+|er+|hm+|hmm+|mm+|mhm+))+$/giu;

const CONDENSED_MIN_LENGTH = 4;
const REGEX_CACHE_MAX = 5000;
const regexCache = new Map<string, RegExp>();

export interface CachedDictionaryEntry {
  id: number;
  key: string;
  normalizedKey: string;
  condensedKey: string;
  value: string;
  regex: RegExp;
}

export interface StandaloneShortcutMatch {
  id: number;
  key: string;
  value: string;
}

interface CachedDictionary {
  entries: CachedDictionaryEntry[];
  exactMap: Map<string, CachedDictionaryEntry>;
  condensedMap: Map<string, CachedDictionaryEntry>;
}

let dictionaryCache = new WeakMap<DatabaseSync, CachedDictionary>();

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildDictionaryRegex(key: string): RegExp {
  const cached = regexCache.get(key);
  if (cached) return cached;

  // Allow flexible whitespace/hyphen separation between words inside multi-word
  // Latin keys (e.g. "my-github" matches "my github"), while keeping strict word
  // boundaries at the start and end so substrings inside words aren't altered.
  const isCjk = CJK_SCRIPT_RE.test(key);
  const pattern = isCjk
    ? escapeRegex(key)
    : key.trim().split(/\s+/).map(escapeRegex).join("(?:\\s+|-+)");

  // Chinese/Japanese/Korean phrases are commonly written without spaces, so
  // "whole word" boundaries prevent valid replacements inside running text.
  let regex: RegExp;
  if (isCjk) {
    regex = new RegExp(pattern, "gu");
  } else {
    const startsWordLike = /^[\p{L}\p{N}\p{M}_]/u.test(key);
    const endsWordLike = /[\p{L}\p{N}\p{M}_]$/u.test(key);
    const prefix = startsWordLike ? `(?<!${WORDLIKE_CHAR_CLASS})` : "";
    const suffix = endsWordLike ? `(?!${WORDLIKE_CHAR_CLASS})` : "";
    regex = new RegExp(`${prefix}${pattern}${suffix}`, "giu");
  }

  if (regexCache.size >= REGEX_CACHE_MAX) regexCache.clear();
  regexCache.set(key, regex);
  return regex;
}

function normalizePhrase(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

function stripTrailingPunctuation(text: string): string {
  return normalizePhrase(text.trim().replace(TRAILING_PUNCT_RE, ""));
}

function stripOuterPunctuation(text: string): string {
  return normalizePhrase(text.trim().replace(OUTER_PUNCT_RE, ""));
}

function stripOuterFillersAndPunctuation(text: string): string {
  let out = text.trim().replace(OUTER_PUNCT_RE, "");
  out = out.replace(LEADING_FILLERS_RE, "");
  out = out.replace(TRAILING_FILLERS_RE, "");
  out = out.replace(OUTER_PUNCT_RE, "");
  return normalizePhrase(out);
}

function condensePhrase(text: string): string {
  return stripOuterPunctuation(text).replace(/[\s\-_.]+/g, "");
}

function loadCachedDictionary(db: DatabaseSync): CachedDictionary {
  const existing = dictionaryCache.get(db);
  if (existing) return existing;

  const empty: CachedDictionary = {
    entries: [],
    exactMap: new Map(),
    condensedMap: new Map(),
  };

  let rows: { id: number; key: string; value: string }[];
  try {
    rows = db
      .prepare(
        "SELECT id, key, value FROM dictionary ORDER BY length(key) DESC",
      )
      .all() as { id: number; key: string; value: string }[];
  } catch {
    // Dictionary table may not exist yet — do not cache errors.
    return empty;
  }

  const entries: CachedDictionaryEntry[] = [];
  const exactMap = new Map<string, CachedDictionaryEntry>();
  const condensedMap = new Map<string, CachedDictionaryEntry>();
  const condensedAmbiguous = new Set<string>();

  for (const row of rows) {
    const normalizedKey = normalizePhrase(row.key);
    if (!normalizedKey) continue;
    const condensedKey = condensePhrase(row.key);
    const entry: CachedDictionaryEntry = {
      id: row.id,
      key: row.key,
      normalizedKey,
      condensedKey,
      value: row.value,
      regex: buildDictionaryRegex(row.key),
    };
    entries.push(entry);

    if (!exactMap.has(normalizedKey)) {
      exactMap.set(normalizedKey, entry);
    }

    if (
      condensedKey.length >= CONDENSED_MIN_LENGTH &&
      !condensedAmbiguous.has(condensedKey)
    ) {
      const prev = condensedMap.get(condensedKey);
      if (prev && prev.value !== entry.value) {
        condensedMap.delete(condensedKey);
        condensedAmbiguous.add(condensedKey);
      } else if (!prev) {
        condensedMap.set(condensedKey, entry);
      }
    }
  }

  const built: CachedDictionary = { entries, exactMap, condensedMap };
  dictionaryCache.set(db, built);
  return built;
}

/** Invalidate the in-memory dictionary cache for one DB connection or all DBs. */
export function invalidateDictionaryCache(db?: DatabaseSync): void {
  if (db) {
    dictionaryCache.delete(db);
  } else {
    dictionaryCache = new WeakMap();
  }
}

/** Increment `usage_count` for one or more dictionary entry IDs. */
export function recordDictionaryUsage(
  db: DatabaseSync,
  matchedIds: number[],
): void {
  if (matchedIds.length === 0) return;
  try {
    const placeholders = matchedIds.map(() => "?").join(",");
    db.prepare(
      `UPDATE dictionary SET usage_count = usage_count + 1 WHERE id IN (${placeholders})`,
    ).run(...matchedIds);
  } catch {
    // Dictionary table may not exist or DB closed
  }
}

/** Load cached dictionary trigger keys (ordered longest first). */
export function loadDictionaryKeys(db: DatabaseSync): string[] {
  return loadCachedDictionary(db).entries.map((entry) => entry.key);
}

/**
 * Fast-path matcher for standalone voice shortcuts (where the entire spoken
 * utterance corresponds to a single dictionary entry, optionally surrounded by
 * ASR sentence punctuation or hesitation fillers).
 *
 * Returns the exact target value verbatim — without spurious ASR trailing
 * periods — and bypasses unnecessary LLM post-processing when matched.
 */
export function matchStandaloneDictionaryShortcut(
  rawText: string,
  db: DatabaseSync,
  options: { incrementUsage?: boolean } = {},
): StandaloneShortcutMatch | null {
  if (!rawText?.trim()) return null;

  const { exactMap, condensedMap } = loadCachedDictionary(db);
  if (exactMap.size === 0) return null;

  let match: CachedDictionaryEntry | undefined;

  const exactNorm = normalizePhrase(rawText);
  match = exactMap.get(exactNorm);

  if (!match) {
    const noTrailing = stripTrailingPunctuation(rawText);
    if (noTrailing) match = exactMap.get(noTrailing);
  }

  if (!match) {
    const noOuter = stripOuterPunctuation(rawText);
    if (noOuter) match = exactMap.get(noOuter);
  }

  let fillerCleaned: string | undefined;
  if (!match) {
    fillerCleaned = stripOuterFillersAndPunctuation(rawText);
    if (fillerCleaned) match = exactMap.get(fillerCleaned);
  }

  if (!match && condensedMap.size > 0) {
    const condensedOuter = condensePhrase(rawText);
    if (condensedOuter.length >= CONDENSED_MIN_LENGTH) {
      match = condensedMap.get(condensedOuter);
    }
    if (!match && fillerCleaned) {
      const condensedFiller = condensePhrase(fillerCleaned);
      if (condensedFiller.length >= CONDENSED_MIN_LENGTH) {
        match = condensedMap.get(condensedFiller);
      }
    }
  }

  if (!match) return null;

  if (options.incrementUsage !== false) {
    recordDictionaryUsage(db, [match.id]);
  }

  return { id: match.id, key: match.key, value: match.value };
}

export function applyDictionaryReplacements(
  text: string,
  db: DatabaseSync,
): string {
  let cleanedText = text;

  try {
    const { entries } = loadCachedDictionary(db);
    if (entries.length === 0) return cleanedText;

    const matchedIds: number[] = [];
    for (const { id, value, regex } of entries) {
      regex.lastIndex = 0;
      const nextText = cleanedText.replace(regex, () => value);
      if (nextText !== cleanedText) {
        matchedIds.push(id);
        cleanedText = nextText;
      }
    }

    if (matchedIds.length > 0) {
      recordDictionaryUsage(db, matchedIds);
    }
  } catch {
    // Dictionary table may not exist yet
  }

  return cleanedText;
}
