import { createAppLogger } from "@cadence-voice/utils";
import { parseCleanupDeveloperTags } from "@cadence-voice/validations";
import { getDb, readSetting } from "./db.js";
import { loadDictionaryKeys } from "./dictionary-replacements.js";
import {
  extractContextVocabularyTerms,
  SMART_BRAND_AND_TECH_TERMS,
} from "./smart-vocabulary.js";

const log = createAppLogger("vocabulary");

export interface VocabularyRow {
  id: number;
  term: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface VocabularyEntry {
  term: string;
  notes: string | null;
}

export function loadVocabularyEntries(): VocabularyEntry[] {
  const db = getDb();
  try {
    const rows = db
      .prepare(
        "SELECT term, notes FROM vocabulary ORDER BY length(term) DESC, created_at DESC",
      )
      .all() as { term: string; notes: string | null }[];
    return rows
      .map((r) => ({ term: r.term.trim(), notes: r.notes?.trim() || null }))
      .filter((r) => r.term.length > 0);
  } catch (err) {
    log.error(`Failed to load vocabulary terms: ${err}`);
    return [];
  }
}

/** All vocabulary terms for ASR biasing, longest first for provider limits. */
export function loadVocabularyTerms(): string[] {
  return loadVocabularyEntries().map((e) => e.term);
}

const NOTE_TEXT_MAX_CHARS = 2000;

export function buildVocabularyNoteText(
  entries: VocabularyEntry[],
): string | undefined {
  const lines: string[] = [];
  let used = 0;
  for (const entry of entries) {
    if (!entry.notes) continue;
    const line = `${entry.term}: ${entry.notes}`;
    if (used + line.length + 1 > NOTE_TEXT_MAX_CHARS) continue;
    lines.push(line);
    used += line.length + 1;
  }
  return lines.length > 0 ? lines.join("\n") : undefined;
}

const DICTIONARY_BIAS_KEY_MAX_CHARS = 48;
const DICTIONARY_BIAS_MAX_TERMS = 50;
const CLEANUP_HINT_MAX_TERMS = 28;

export function isSmartVocabularyBrandsEnabled(): boolean {
  return readSetting("smart_vocabulary_brands") !== "false";
}

function safeDeveloperTags(): string[] {
  try {
    return parseCleanupDeveloperTags(readSetting("cleanup_developer_tags"));
  } catch {
    return [];
  }
}

/**
 * Merge explicit vocabulary terms (highest priority) with short dictionary
 * trigger keys, screenshot-free active window/repo context terms, and curated
 * brand/tech terms so STT recognizes technical names and user corrections cleanly.
 */
export function loadAsrBiasTerms(
  vocabEntries: VocabularyEntry[],
  options?: { appContext?: string | null; includeSmartTerms?: boolean },
): string[] {
  const seen = new Set<string>();
  const terms: string[] = [];

  const pushTerm = (raw: string): void => {
    const t = raw.trim();
    if (!t) return;
    const lower = t.toLowerCase();
    if (seen.has(lower)) return;
    seen.add(lower);
    terms.push(t);
  };

  for (const entry of vocabEntries) {
    pushTerm(entry.term);
  }

  let dictKeys: string[] = [];
  try {
    dictKeys = loadDictionaryKeys(getDb());
  } catch {
    dictKeys = [];
  }

  let addedDict = 0;
  for (const rawKey of dictKeys) {
    if (addedDict >= DICTIONARY_BIAS_MAX_TERMS) break;
    const key = rawKey.trim();
    if (!key || key.length > DICTIONARY_BIAS_KEY_MAX_CHARS) continue;
    const lower = key.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    terms.push(key);
    addedDict++;
  }

  if (options?.includeSmartTerms) {
    for (const ctxTerm of extractContextVocabularyTerms(
      options.appContext ?? null,
      safeDeveloperTags(),
    )) {
      pushTerm(ctxTerm);
    }

    if (isSmartVocabularyBrandsEnabled()) {
      for (const brand of SMART_BRAND_AND_TECH_TERMS) {
        pushTerm(brand);
      }
    }
  }

  return terms;
}

/**
 * Compact priority list of proper nouns, brands, and user vocabulary passed to
 * LLM cleanup so phonetic misses (e.g. "whisper flow", "cloud code") are
 * corrected consistently alongside formatting.
 */
export function getCleanupVocabularyHints(
  appContext?: string | null,
): string[] {
  const seen = new Set<string>();
  const hints: string[] = [];

  const pushHint = (raw: string): void => {
    if (hints.length >= CLEANUP_HINT_MAX_TERMS) return;
    const t = raw.trim();
    if (t.length < 2 || t.length > 48) return;
    const lower = t.toLowerCase();
    if (seen.has(lower)) return;
    seen.add(lower);
    hints.push(t);
  };

  for (const entry of loadVocabularyEntries()) {
    pushHint(entry.term);
  }
  for (const ctxTerm of extractContextVocabularyTerms(
    appContext ?? null,
    safeDeveloperTags(),
  )) {
    pushHint(ctxTerm);
  }
  if (isSmartVocabularyBrandsEnabled()) {
    for (const brand of SMART_BRAND_AND_TECH_TERMS) {
      pushHint(brand);
    }
  }
  return hints;
}

/**
 * Raw custom-vocabulary bias forwarded to Freestyle Cloud's `/v2/transcribe`.
 * The cloud assembles the recognizer prompt from these terms, so the desktop
 * sends the raw values rather than a formatted prompt. Shape mirrors the
 * cloud's `{ terms, text }` contract.
 */
export interface CloudVocabularyBias {
  terms: string[];
  text?: string;
}

/**
 * Collect the user's vocabulary terms and dictionary trigger keys for the cloud
 * batch transcription path. Returns `undefined` when there is nothing to send
 * so callers can omit the field entirely.
 */
export function getCloudVocabularyBias(options?: {
  appContext?: string | null;
  includeSmartTerms?: boolean;
}): CloudVocabularyBias | undefined {
  const entries = loadVocabularyEntries();
  const terms = loadAsrBiasTerms(entries, options);
  if (terms.length === 0) return undefined;
  const text = buildVocabularyNoteText(entries);
  return { terms, ...(text ? { text } : {}) };
}
