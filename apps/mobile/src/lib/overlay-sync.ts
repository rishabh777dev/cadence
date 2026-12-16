import { useEffect } from "react";
import { AppState, Platform } from "react-native";

import { useColorMode } from "@/lib/color-mode";
import { useEntries, vocabularyTerms } from "@/lib/entries";
import { useHistory } from "@/lib/history";
import { getSecureApiKey, useModelConfig } from "@/lib/models";
import { languageHint, useSettings } from "@/lib/settings";
import {
  clearOverlaySession,
  drainPendingOverlayHistory,
  hasOverlayPermission,
  isAccessibilityEnabled,
  isOverlayNativeAvailable,
  openAccessibilitySettings,
  requestOverlayPermission,
  startOverlayService,
  stopOverlayService,
  syncOverlayConfig,
} from "../../modules/cadence-overlay";

export {
  hasOverlayPermission,
  isAccessibilityEnabled,
  isOverlayNativeAvailable,
  openAccessibilitySettings,
  requestOverlayPermission,
  startOverlayService,
  stopOverlayService,
};

/**
 * Keeps the Android system-wide floating overlay & AccessibilityService in sync
 * with React Native settings, API keys, vocabulary, dictionary, and theme, and
 * ingests overlay dictations back into Cadence History when the app resumes.
 */
export function useAndroidOverlaySync(): void {
  const { settings, ready: settingsReady } = useSettings();
  const { dictionary, vocabulary } = useEntries();
  const { addHistory } = useHistory();
  const { scheme } = useColorMode();
  const {
    provider,
    voiceModel,
    cleanupProvider,
    cleanupModel,
    customServerUrl,
    configuredKeys,
    ready,
  } = useModelConfig();

  useEffect(() => {
    if (!ready) clearOverlaySession();
    return () => clearOverlaySession();
  }, [ready]);

  useEffect(() => {
    if (
      Platform.OS !== "android" ||
      !settingsReady ||
      !ready ||
      !isOverlayNativeAvailable()
    ) {
      return;
    }

    let cancelled = false;

    const pushConfig = async () => {
      const voiceApiKey = configuredKeys[provider]
        ? ((await getSecureApiKey(provider)) ?? "")
        : "";
      const cleanupApiKey =
        cleanupProvider === "off" || !configuredKeys[cleanupProvider]
          ? ""
          : ((await getSecureApiKey(cleanupProvider)) ?? "");

      if (cancelled) return;

      syncOverlayConfig({
        enabled: settings.floatingBubbleEnabled,
        mode: settings.floatingBubbleMode,
        visibility: settings.floatingBubbleVisibility,
        provider,
        voiceModel,
        voiceApiKey,
        cleanupEnabled: settings.cleanup,
        cleanupProvider,
        cleanupModel,
        cleanupApiKey,
        customServerUrl,
        intensity: settings.intensity,
        customPrompt: settings.customPrompt,
        language: languageHint(settings.language) ?? "auto",
        personalTone: settings.personalTone,
        workTone: settings.workTone,
        emailTone: settings.emailTone,
        overallTone: settings.overallTone,
        vocabulary: vocabularyTerms(vocabulary),
        dictionary: dictionary.map((d) => ({ key: d.key, value: d.value })),
        isDark: scheme === "dark",
      });
    };

    void pushConfig();

    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") {
        void pushConfig();
        const pending = drainPendingOverlayHistory();
        for (const item of pending) {
          if (item.text?.trim()) {
            addHistory(item.text.trim(), item.durationMs || 0);
          }
        }
      }
    });

    return () => {
      cancelled = true;
      sub.remove();
    };
  }, [
    settingsReady,
    ready,
    configuredKeys,
    settings,
    provider,
    voiceModel,
    cleanupProvider,
    cleanupModel,
    customServerUrl,
    vocabulary,
    dictionary,
    scheme,
    addHistory,
  ]);
}
