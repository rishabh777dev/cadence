import { Check } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import {
  AppState,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";

import { AndroidAccessibilityGuide } from "@/components/android-accessibility-guide";
import { SettingsScreenScaffold } from "@/components/settings-ui";
import { ThemedText } from "@/components/themed-text";
import { Fonts, Radius, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import {
  checkMicPermission,
  type MicPermission,
  requestMicPermission,
} from "@/lib/audio/recorder";
import {
  hasOverlayPermission,
  isAccessibilityEnabled,
  isOverlayNativeAvailable,
  openAccessibilitySettings,
  requestOverlayPermission,
  startOverlayService,
} from "@/lib/overlay-sync";
import { useSettings } from "@/lib/settings";

const IOS_STEPS = [
  "Grant microphone access below (Cadence records your voice when you dictate).",
  "Open Settings › General › Keyboard › Keyboards.",
  "Tap “Add New Keyboard…” and choose Cadence.",
  "Tap Cadence in the list, then enable “Allow Full Access”.",
  "In any app, switch to the Cadence keyboard and tap the mic to dictate.",
];

const ANDROID_STEPS = [
  "Grant microphone access so Cadence can listen when you tap or hold the floating orb.",
  "Allow “Display over other apps” so the orb floats over WhatsApp, Slack, Gmail, and browsers.",
  "Enable “Cadence Voice Typing Assistant” in Accessibility so the orb appears automatically when a keyboard opens and inserts dictated text into fields.",
];

export default function KeyboardSetupScreen() {
  const theme = useTheme();
  const { settings } = useSettings();
  const [micStatus, setMicStatus] = useState<MicPermission>("undetermined");
  const [overlayGranted, setOverlayGranted] = useState(false);
  const [accessibilityGranted, setAccessibilityGranted] = useState(false);

  const refresh = useCallback(async () => {
    const mic = await checkMicPermission();
    setMicStatus(mic);
    if (Platform.OS === "android" && isOverlayNativeAvailable()) {
      const ov = hasOverlayPermission();
      const acc = isAccessibilityEnabled();
      setOverlayGranted(ov);
      setAccessibilityGranted(acc);
      if (ov && settings.floatingBubbleEnabled) {
        startOverlayService();
      }
    }
  }, [settings.floatingBubbleEnabled]);

  useEffect(() => {
    void refresh();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  const grantMic = useCallback(async () => {
    const status =
      (await checkMicPermission()) === "granted"
        ? "granted"
        : await requestMicPermission();
    setMicStatus(status);
    if (status === "denied") void Linking.openSettings();
  }, []);

  const steps = Platform.OS === "android" ? ANDROID_STEPS : IOS_STEPS;

  return (
    <SettingsScreenScaffold
      title={
        Platform.OS === "android"
          ? "Cross-App Voice Setup"
          : "Cadence Voice Keyboard"
      }
      subtitle={
        Platform.OS === "android"
          ? "Enable Microphone, Display Over Other Apps, and Accessibility once so the floating Cadence orb pops up whenever you type in any app."
          : "Add the Cadence keyboard once, then use it in any app. Tap the mic and Cadence opens to capture your voice, then drops the transcript straight back into the field."
      }
    >
      <Pressable
        onPress={grantMic}
        disabled={micStatus === "granted"}
        style={[
          styles.micRow,
          {
            borderColor: micStatus === "granted" ? theme.primary : theme.border,
          },
        ]}
      >
        <View style={styles.switchLabel}>
          <ThemedText style={styles.rowLabel}>Microphone access</ThemedText>
          <ThemedText themeColor="mutedForeground" style={styles.rowHint}>
            {micStatus === "granted"
              ? "Granted — Cadence can record your dictation."
              : micStatus === "denied"
                ? "Denied — tap to open Settings and enable it."
                : "Tap to grant microphone access."}
          </ThemedText>
        </View>
        {micStatus === "granted" ? (
          <Check color={theme.primary} size={18} />
        ) : (
          <ThemedText type="eyebrow" themeColor="primary">
            Grant
          </ThemedText>
        )}
      </Pressable>

      {Platform.OS === "android" && (
        <>
          <Pressable
            onPress={() => requestOverlayPermission()}
            style={[
              styles.micRow,
              {
                borderColor: overlayGranted ? theme.primary : theme.border,
              },
            ]}
          >
            <View style={styles.switchLabel}>
              <ThemedText style={styles.rowLabel}>
                Display over other apps
              </ThemedText>
              <ThemedText themeColor="mutedForeground" style={styles.rowHint}>
                {overlayGranted
                  ? "Enabled — orb floats cleanly across apps."
                  : "Tap to open Android overlay permission settings."}
              </ThemedText>
            </View>
            {overlayGranted ? (
              <Check color={theme.primary} size={18} />
            ) : (
              <ThemedText type="eyebrow" themeColor="primary">
                Allow
              </ThemedText>
            )}
          </Pressable>

          <Pressable
            onPress={() => openAccessibilitySettings()}
            style={[
              styles.micRow,
              {
                borderColor: accessibilityGranted
                  ? theme.primary
                  : theme.border,
              },
            ]}
          >
            <View style={styles.switchLabel}>
              <ThemedText style={styles.rowLabel}>
                Keyboard & field detection (Accessibility)
              </ThemedText>
              <ThemedText themeColor="mutedForeground" style={styles.rowHint}>
                {accessibilityGranted
                  ? "Active — detects keyboards & auto-pastes into fields."
                  : "Enable “Cadence Voice Typing Assistant” in Installed Apps."}
              </ThemedText>
            </View>
            {accessibilityGranted ? (
              <Check color={theme.primary} size={18} />
            ) : (
              <ThemedText type="eyebrow" themeColor="primary">
                Enable
              </ThemedText>
            )}
          </Pressable>
          <AndroidAccessibilityGuide visible={!accessibilityGranted} />
        </>
      )}

      <View style={styles.steps}>
        {steps.map((step, i) => (
          <View key={step} style={styles.step}>
            <View style={[styles.badge, { backgroundColor: theme.accent }]}>
              <ThemedText
                style={[styles.badgeText, { color: theme.accentForeground }]}
              >
                {i + 1}
              </ThemedText>
            </View>
            <ThemedText style={styles.stepText}>{step}</ThemedText>
          </View>
        ))}
      </View>

      {Platform.OS === "ios" && (
        <Pressable
          onPress={() => void Linking.openSettings()}
          style={[styles.cta, { backgroundColor: theme.primary }]}
        >
          <ThemedText
            style={[styles.ctaText, { color: theme.primaryForeground }]}
          >
            Open Settings
          </ThemedText>
        </Pressable>
      )}
    </SettingsScreenScaffold>
  );
}

const styles = StyleSheet.create({
  micRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    borderWidth: 1,
    borderRadius: Radius.xl,
    padding: Spacing.three,
  },
  switchLabel: { flex: 1 },
  rowLabel: { fontFamily: Fonts.sansSemiBold, fontSize: 15 },
  rowHint: { fontSize: 13, lineHeight: 19, marginTop: 2 },
  steps: { gap: Spacing.three, marginTop: Spacing.two },
  step: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.three },
  badge: {
    width: 26,
    height: 26,
    borderRadius: Radius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { fontFamily: Fonts.sansSemiBold, fontSize: 13 },
  stepText: { flex: 1, fontFamily: Fonts.sans, fontSize: 15, lineHeight: 22 },
  cta: {
    marginTop: Spacing.two,
    height: 52,
    borderRadius: Radius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  ctaText: { fontFamily: Fonts.sansSemiBold, fontSize: 16 },
});
