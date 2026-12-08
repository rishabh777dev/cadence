import { describe, expect, it } from "vitest";
import { SETTINGS_KEYS } from "../../../shared/settings-keys";
import { applyNeedsAppContextForCleanup } from "./cleanup-app-context";

describe("applyNeedsAppContextForCleanup", () => {
  it("returns false when llm cleanup is disabled", () => {
    expect(
      applyNeedsAppContextForCleanup({
        [SETTINGS_KEYS.llmCleanup]: "false",
        [SETTINGS_KEYS.cleanupPersonalTone]: "casual",
      }),
    ).toBe(false);
  });

  it("returns false when all sector tones are off or invalid", () => {
    expect(
      applyNeedsAppContextForCleanup({
        [SETTINGS_KEYS.llmCleanup]: "true",
        [SETTINGS_KEYS.cleanupPersonalTone]: "off",
        [SETTINGS_KEYS.cleanupWorkTone]: "off",
        [SETTINGS_KEYS.cleanupEmailTone]: "off",
        [SETTINGS_KEYS.cleanupOverallTone]: "invalid_tone",
      }),
    ).toBe(false);
  });

  it("returns true when cleanup is on and any sector tone is active", () => {
    expect(
      applyNeedsAppContextForCleanup({
        [SETTINGS_KEYS.llmCleanup]: "true",
        [SETTINGS_KEYS.cleanupPersonalTone]: "off",
        [SETTINGS_KEYS.cleanupWorkTone]: "direct",
      }),
    ).toBe(true);
    expect(
      applyNeedsAppContextForCleanup({
        [SETTINGS_KEYS.llmCleanup]: "true",
        [SETTINGS_KEYS.cleanupEmailTone]: "warm",
      }),
    ).toBe(true);
    expect(
      applyNeedsAppContextForCleanup({
        [SETTINGS_KEYS.llmCleanup]: "true",
        [SETTINGS_KEYS.cleanupOverallTone]: "professional",
      }),
    ).toBe(true);
    expect(
      applyNeedsAppContextForCleanup({
        [SETTINGS_KEYS.llmCleanup]: "true",
        [SETTINGS_KEYS.cleanupPersonalTone]: "off",
        [SETTINGS_KEYS.cleanupWorkTone]: "off",
        [SETTINGS_KEYS.cleanupEmailTone]: "off",
        [SETTINGS_KEYS.cleanupOverallTone]: "off",
        [SETTINGS_KEYS.cleanupDeveloperTone]: "commits",
      }),
    ).toBe(true);
  });
});
