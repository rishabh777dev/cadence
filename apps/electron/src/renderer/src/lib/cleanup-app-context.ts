import { SETTINGS_KEYS } from "../../../shared/settings-keys";
import { getClient } from "./api";

// Mirror active tone options from packages/validations/src/cleanup-tones.ts without
// importing the full validations barrel + Zod into the always-resident pill bundle.
const ACTIVE_PERSONAL_TONES = new Set(["polished", "casual", "very_casual"]);
const ACTIVE_WORK_TONES = new Set(["direct", "friendly", "formal"]);
const ACTIVE_EMAIL_TONES = new Set(["casual", "warm", "formal"]);
const ACTIVE_DEVELOPER_TONES = new Set([
  "commits",
  "docstrings",
  "terminal",
  "technical",
]);
const ACTIVE_OVERALL_TONES = new Set(["casual", "neutral", "professional"]);

let cachedNeedsAppContext: boolean | null = null;

/**
 * Derive (and cache) whether we should capture the frontmost app for
 * destination routing from an already-loaded settings snapshot. Lets callers
 * that have just fetched `/api/settings` avoid a second round-trip.
 */
export function applyNeedsAppContextForCleanup(
  settings: Record<string, string>,
): boolean {
  if (settings[SETTINGS_KEYS.llmCleanup] !== "true") {
    cachedNeedsAppContext = false;
    return false;
  }

  const hasActiveTone =
    ACTIVE_PERSONAL_TONES.has(
      settings[SETTINGS_KEYS.cleanupPersonalTone] ?? "",
    ) ||
    ACTIVE_WORK_TONES.has(settings[SETTINGS_KEYS.cleanupWorkTone] ?? "") ||
    ACTIVE_EMAIL_TONES.has(settings[SETTINGS_KEYS.cleanupEmailTone] ?? "") ||
    ACTIVE_DEVELOPER_TONES.has(
      settings[SETTINGS_KEYS.cleanupDeveloperTone] ?? "",
    ) ||
    ACTIVE_OVERALL_TONES.has(settings[SETTINGS_KEYS.cleanupOverallTone] ?? "");

  cachedNeedsAppContext = hasActiveTone;
  return cachedNeedsAppContext;
}

/**
 * Re-read cleanup tone settings and cache whether we should capture the
 * frontmost app for destination routing.
 */
export async function refreshNeedsAppContextForCleanup(): Promise<boolean> {
  try {
    const res = await getClient().api.settings.$get();
    if (!res.ok) {
      return cachedNeedsAppContext ?? true;
    }

    return applyNeedsAppContextForCleanup(await res.json());
  } catch {
    return cachedNeedsAppContext ?? true;
  }
}
