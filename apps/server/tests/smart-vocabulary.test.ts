import { describe, expect, it } from "vitest";
import {
  extractContextVocabularyTerms,
  SMART_BRAND_AND_TECH_TERMS,
} from "../src/lib/smart-vocabulary.js";

describe("smart-vocabulary", () => {
  it("seeds high-priority AI and developer brand spellings", () => {
    expect(SMART_BRAND_AND_TECH_TERMS).toContain("Claude");
    expect(SMART_BRAND_AND_TECH_TERMS).toContain("Anthropic");
    expect(SMART_BRAND_AND_TECH_TERMS).toContain("Wispr Flow");
    expect(SMART_BRAND_AND_TECH_TERMS).toContain("Apple Silicon");
    expect(SMART_BRAND_AND_TECH_TERMS).toContain("GitHub");
  });

  it("extracts brand and identifier context terms without screenshots", () => {
    const context = JSON.stringify({
      app: "Google Chrome",
      url: "https://claude.ai/chat/123",
      windowTitle: "claude.ai - refactor cadence-cloud.ts",
    });

    const terms = extractContextVocabularyTerms(context, [
      "TypeScript",
      "Hono",
    ]);
    expect(terms).toContain("Claude");
    expect(terms).toContain("Anthropic");
    expect(terms).toContain("cadence-cloud.ts");
    expect(terms).toContain("TypeScript");
    expect(terms).toContain("Hono");
  });

  it("ignores generic browser/window words", () => {
    const context = JSON.stringify({
      app: "Chrome",
      windowTitle: "Inbox - Home - Settings",
    });

    const terms = extractContextVocabularyTerms(context);
    expect(terms).not.toContain("Chrome");
    expect(terms).not.toContain("Inbox");
    expect(terms).not.toContain("Settings");
  });
});
