import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import {
  extractCorrectionPairs,
  findEditedSpanInField,
  learnFromCorrection,
} from "../src/lib/correction-learner.js";

function createTestDb(): { db: DatabaseSync; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "cadence-learn-test-"));
  const db = new DatabaseSync(join(dir, "test.db"));
  db.exec(`
    CREATE TABLE dictionary (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key TEXT NOT NULL UNIQUE,
      value TEXT NOT NULL,
      usage_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE vocabulary (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      term TEXT NOT NULL UNIQUE,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  return {
    db,
    cleanup: () => {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

describe("extractCorrectionPairs", () => {
  it("extracts multi-word brand corrections safely for dictionary", () => {
    const pairs = extractCorrectionPairs(
      "Compare this with whisper flow and apple silicon support.",
      "Compare this with Wispr Flow and Apple Silicon support.",
    );
    expect(pairs).toHaveLength(2);
    expect(pairs[0]).toMatchObject({
      original: "whisper flow",
      corrected: "Wispr Flow",
      key: "whisper flow",
      safeForDictionary: true,
    });
    expect(pairs[1]).toMatchObject({
      original: "apple silicon",
      corrected: "Apple Silicon",
      key: "apple silicon",
      safeForDictionary: true,
    });
  });

  it("flags common single-word substitutions as vocabulary-first candidates", () => {
    const pairs = extractCorrectionPairs(
      "Ask cloud to review the commit.",
      "Ask Claude to review the commit.",
    );
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({
      original: "cloud",
      corrected: "Claude",
      key: "cloud",
      safeForDictionary: false,
    });
  });

  it("ignores wholesale rewrites and URLs/secrets", () => {
    expect(
      extractCorrectionPairs(
        "The cat sat on the mat yesterday morning.",
        "Buy groceries milk eggs bread butter cheese.",
      ),
    ).toEqual([]);

    expect(
      extractCorrectionPairs(
        "Send key sk-old12345678 to endpoint.",
        "Send key sk-new99999999 to endpoint.",
      ),
    ).toEqual([]);
  });
});

describe("findEditedSpanInField", () => {
  it("isolates edited pasted segment inside a larger draft", () => {
    const field =
      "Hey team, here is my note: Please test whisperflow and apple silicon builds tonight. Let me know!";
    const pasted = "Please test Wispr Flow and apple silicon builds tonight.";
    const originalPasted =
      "Please test whisperflow and apple silicon builds tonight.";

    const extracted = findEditedSpanInField(
      originalPasted,
      field.replace("whisperflow", "Wispr Flow"),
    );
    expect(extracted).toBe(pasted);
  });
});

describe("learnFromCorrection", () => {
  const cleanups: Array<() => void> = [];
  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
  });

  it("immediately adds phonetic/multi-word corrections to dictionary + vocabulary", () => {
    const { db, cleanup } = createTestDb();
    cleanups.push(cleanup);

    const res = learnFromCorrection(db, {
      originalText: "Try whisperflow on cloud code today.",
      editedText: "Try Wispr Flow on Claude Code today.",
    });

    expect(res.dictionaryAdded).toEqual([
      { key: "whisperflow", value: "Wispr Flow" },
      { key: "cloud code", value: "Claude Code" },
    ]);
    expect(res.vocabularyAdded).toContain("Wispr Flow");
    expect(res.vocabularyAdded).toContain("Claude Code");
  });

  it("promotes common single-word swap to dictionary after 2 consistent corrections", () => {
    const { db, cleanup } = createTestDb();
    cleanups.push(cleanup);

    const first = learnFromCorrection(db, {
      originalText: "Open cloud now.",
      editedText: "Open Claude now.",
    });
    expect(first.vocabularyAdded).toEqual(["Claude"]);
    expect(first.dictionaryAdded).toEqual([]);
    expect(first.promotedFromCandidates).toEqual([]);

    const second = learnFromCorrection(db, {
      originalText: "Ask cloud to explain this.",
      editedText: "Ask Claude to explain this.",
    });
    expect(second.promotedFromCandidates).toEqual([
      { key: "cloud", value: "Claude" },
    ]);
  });
});
