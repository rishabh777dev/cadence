import { describe, expect, it } from "vitest";
import { isMagicEditEntry, parseMagicEditEntry } from "./magic-edit-history";

describe("magic-edit-history", () => {
  it("detects and parses modern structured JSON Magic Edit entries", () => {
    const rawJson = JSON.stringify({
      type: "magic-edit",
      instruction: "Make this concise",
      selectedText:
        "Hello there, I am writing to ask you if you can please send the files.",
      appContext: "com.apple.mail",
    });

    const entry = {
      voice_provider: "magic-edit",
      raw_text: rawJson,
    };

    expect(isMagicEditEntry(entry)).toBe(true);
    const parsed = parseMagicEditEntry(entry);
    expect(parsed).toEqual({
      type: "magic-edit",
      instruction: "Make this concise",
      selectedText:
        "Hello there, I am writing to ask you if you can please send the files.",
      appContext: "com.apple.mail",
    });
  });

  it("detects and parses modern structured JSON Magic Generate entries", () => {
    const rawJson = JSON.stringify({
      type: "magic-generate",
      instruction: "Write a poem about coding at night",
      selectedText: "",
      appContext: null,
    });

    const entry = {
      voice_provider: "magic-edit",
      raw_text: rawJson,
    };

    expect(isMagicEditEntry(entry)).toBe(true);
    const parsed = parseMagicEditEntry(entry);
    expect(parsed).toEqual({
      type: "magic-generate",
      instruction: "Write a poem about coding at night",
      selectedText: "",
      appContext: null,
    });
  });

  it("parses legacy string [Magic Edit] format", () => {
    const entry = {
      voice_provider: "magic-edit",
      raw_text:
        '[Magic Edit] "Make it shorter" on: "This is a very long paragraph that needs to be shorter."',
    };

    expect(isMagicEditEntry(entry)).toBe(true);
    const parsed = parseMagicEditEntry(entry);
    expect(parsed).toEqual({
      type: "magic-edit",
      instruction: "Make it shorter",
      selectedText: "This is a very long paragraph that needs to be shorter.",
    });
  });

  it("parses legacy string [Magic Generate] format", () => {
    const entry = {
      voice_provider: "magic-edit",
      raw_text: '[Magic Generate] "Write a meeting invite"',
    };

    expect(isMagicEditEntry(entry)).toBe(true);
    const parsed = parseMagicEditEntry(entry);
    expect(parsed).toEqual({
      type: "magic-generate",
      instruction: "Write a meeting invite",
      selectedText: "",
    });
  });

  it("returns null for regular dictation entries", () => {
    const entry = {
      voice_provider: "freestyle-cloud",
      raw_text: "Just dictating normal text here.",
    };

    expect(isMagicEditEntry(entry)).toBe(false);
    expect(parseMagicEditEntry(entry)).toBeNull();
  });
});
