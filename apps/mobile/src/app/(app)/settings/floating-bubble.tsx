import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import {
  Check,
  Clipboard as ClipboardIcon,
  Eye,
  Hand,
  HelpCircle,
  Layers,
  ShieldCheck,
  Sigma,
  Zap,
} from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import {
  AppState,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from "react-native";
import {
  Card,
  OptionCard,
  SectionTitle,
  SettingsScreenScaffold,
} from "@/components/settings-ui";
import { ThemedText } from "@/components/themed-text";
import { Fonts, Radius, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { checkMicPermission, requestMicPermission } from "@/lib/audio/recorder";
import {
  hasOverlayPermission,
  isAccessibilityEnabled,
  isOverlayNativeAvailable,
  openAccessibilitySettings,
  requestOverlayPermission,
  startOverlayService,
} from "@/lib/overlay-sync";
import { useSettings } from "@/lib/settings";

export default function FloatingBubbleSettingsScreen() {
  const theme = useTheme();
  const {
    settings,
    setFloatingBubbleEnabled,
    setFloatingBubbleMode,
    setFloatingBubbleVisibility,
  } = useSettings();
  const [sandboxText, setSandboxText] = useState("");
  const [pasted, setPasted] = useState(false);

  const [micGranted, setMicGranted] = useState(false);
  const [overlayGranted, setOverlayGranted] = useState(false);
  const [accessibilityGranted, setAccessibilityGranted] = useState(false);

  const refreshSystemPermissions = useCallback(() => {
    if (Platform.OS !== "android" || !isOverlayNativeAvailable()) return;
    const ov = hasOverlayPermission();
    const acc = isAccessibilityEnabled();
    setOverlayGranted(ov);
    setAccessibilityGranted(acc);
    void checkMicPermission().then((status) => {
      setMicGranted(status === "granted");
      if (
        ov &&
        settings.floatingBubbleEnabled &&
        status === "granted" &&
        AppState.currentState === "active"
      )
        startOverlayService();
    });
  }, [settings.floatingBubbleEnabled]);

  useEffect(() => {
    refreshSystemPermissions();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") refreshSystemPermissions();
    });
    return () => sub.remove();
  }, [refreshSystemPermissions]);

  const handlePaste = async () => {
    const text = await Clipboard.getStringAsync();
    if (text) {
      setSandboxText(text);
      setPasted(true);
      setTimeout(() => setPasted(false), 2000);
    }
  };

  return (
    <SettingsScreenScaffold
      title="Floating Voice Bubble"
      subtitle="Customize how your floating dictation orb behaves inside Cadence and across every other Android app."
    >
      {/* Primary Enable Toggle */}
      <Card>
        <View style={styles.toggleRow}>
          <View style={styles.toggleInfo}>
            <ThemedText style={styles.toggleTitle}>
              Enable Floating Voice Orb
            </ThemedText>
            <ThemedText themeColor="mutedForeground" style={styles.toggleDesc}>
              Edge-docking voice orb synced with your active voice & cleanup
              model. Hold the orb anytime for quick options.
            </ThemedText>
          </View>
          <Switch
            value={settings.floatingBubbleEnabled}
            onValueChange={setFloatingBubbleEnabled}
            trackColor={{
              false: theme.switchTrack,
              true: theme.primary,
            }}
            thumbColor={theme.primaryForeground}
          />
        </View>
      </Card>

      {/* Activation Style: Tap (with ✕ Cancel) vs Press & Hold */}
      <Card>
        <SectionTitle icon={Hand} title="Orb Activation Mode" />
        <OptionCard
          label="Tap to Dictate (with ✕ Cancel)"
          hint="Tap once to start speaking, then tap ✓ to finish or ✕ beside the orb to cancel. Long-press to open quick options."
          selected={settings.floatingBubbleMode === "tap"}
          onPress={() => {
            setFloatingBubbleMode("tap");
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          }}
        />
        <OptionCard
          label="Press & Hold to Speak"
          hint="Hold the orb while speaking and release to automatically transcribe and insert. Quick-tap the orb anytime to change settings."
          selected={settings.floatingBubbleMode === "hold"}
          onPress={() => {
            setFloatingBubbleMode("hold");
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          }}
        />
      </Card>

      {/* Auto-Detection Visibility Trigger */}
      <Card>
        <SectionTitle icon={Eye} title="When Should It Appear?" />
        <OptionCard
          label="Only When Typing (Auto-Detect)"
          hint="Detects open keyboards and focused text boxes so the orb stays out of your way until you are ready to type."
          selected={settings.floatingBubbleVisibility === "typing"}
          onPress={() => {
            setFloatingBubbleVisibility("typing");
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          }}
        />
        <OptionCard
          label="Always Docked on Screen Edge"
          hint="Keeps the orb docked cleanly at your left or right edge across screens."
          selected={settings.floatingBubbleVisibility === "always"}
          onPress={() => {
            setFloatingBubbleVisibility("always");
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          }}
        />
      </Card>

      {/* Android Cross-App System Permissions */}
      {Platform.OS === "android" && (
        <Card>
          <SectionTitle
            icon={ShieldCheck}
            title="System-Wide Setup (Android Apps)"
          />
          <ThemedText themeColor="mutedForeground" style={styles.sandboxHint}>
            Allow microphone access and display over other apps. Enable
            accessibility for automatic insertion. Without it, use the
            always-visible bubble and paste from the clipboard.
          </ThemedText>
          <Pressable
            style={styles.permRow}
            disabled={micGranted}
            onPress={async () => {
              if ((await requestMicPermission()) !== "granted") {
                await Linking.openSettings();
                return;
              }
              refreshSystemPermissions();
            }}
          >
            <ThemedText style={styles.permTitle}>1. Microphone</ThemedText>
            <ThemedText style={styles.permAction}>
              {micGranted ? "Granted ✓" : "Enable →"}
            </ThemedText>
          </Pressable>

          <Pressable
            onPress={() => requestOverlayPermission()}
            style={[
              styles.permRow,
              {
                borderColor: overlayGranted ? theme.primary : theme.border,
                backgroundColor: overlayGranted
                  ? theme.accent
                  : theme.secondary,
              },
            ]}
          >
            <View style={styles.permInfo}>
              <ThemedText style={styles.permTitle}>
                2. Display Over Other Apps
              </ThemedText>
              <ThemedText themeColor="mutedForeground" style={styles.permDesc}>
                {overlayGranted
                  ? "Enabled — orb can float over any Android app"
                  : "Required to show the floating orb outside Cadence"}
              </ThemedText>
            </View>
            <ThemedText
              style={[
                styles.permAction,
                { color: overlayGranted ? theme.primary : theme.foreground },
              ]}
            >
              {overlayGranted ? "Granted ✓" : "Enable →"}
            </ThemedText>
          </Pressable>

          <Pressable
            onPress={() => openAccessibilitySettings()}
            style={[
              styles.permRow,
              {
                borderColor: accessibilityGranted
                  ? theme.primary
                  : theme.border,
                backgroundColor: accessibilityGranted
                  ? theme.accent
                  : theme.secondary,
              },
            ]}
          >
            <View style={styles.permInfo}>
              <ThemedText style={styles.permTitle}>
                3. Detect Keyboards & Auto-Insert
              </ThemedText>
              <ThemedText themeColor="mutedForeground" style={styles.permDesc}>
                {accessibilityGranted
                  ? "Enabled — detects open keyboards & pastes directly"
                  : "Turn on “Cadence Voice Typing Assistant” in Accessibility"}
              </ThemedText>
            </View>
            <ThemedText
              style={[
                styles.permAction,
                {
                  color: accessibilityGranted
                    ? theme.primary
                    : theme.foreground,
                },
              ]}
            >
              {accessibilityGranted ? "Active ✓" : "Open →"}
            </ThemedText>
          </Pressable>
        </Card>
      )}

      {/* Interactive Testing Sandbox */}
      <Card>
        <SectionTitle icon={Sigma} title="Interactive Test Sandbox" />
        <ThemedText themeColor="mutedForeground" style={styles.sandboxHint}>
          The orb is visible right here. Tap the text box below or test your{" "}
          {settings.floatingBubbleMode === "tap"
            ? "Tap (with ✕)"
            : "Press & Hold"}{" "}
          setting live!
        </ThemedText>

        <View
          style={[
            styles.sandboxInputWrap,
            {
              backgroundColor: theme.secondary,
              borderColor: theme.border,
            },
          ]}
        >
          <TextInput
            multiline
            numberOfLines={4}
            value={sandboxText}
            onChangeText={setSandboxText}
            placeholder="Tap here to bring up the keyboard, dictate, and paste…"
            placeholderTextColor={theme.mutedForeground}
            style={[styles.sandboxInput, { color: theme.foreground }]}
          />
        </View>

        <Pressable
          onPress={handlePaste}
          style={({ pressed }) => [
            styles.pasteBtn,
            {
              backgroundColor: pressed ? theme.secondary : theme.card,
              borderColor: theme.cardRing,
            },
          ]}
        >
          {pasted ? (
            <Check size={16} color={theme.primary} />
          ) : (
            <ClipboardIcon size={16} color={theme.primary} />
          )}
          <ThemedText
            style={[
              styles.pasteBtnText,
              { color: pasted ? theme.primary : theme.foreground },
            ]}
          >
            {pasted ? "Pasted from Clipboard!" : "Paste from Clipboard"}
          </ThemedText>
        </Pressable>
      </Card>

      {/* How It Works */}
      <Card>
        <SectionTitle icon={Layers} title="How It Works" />
        <View style={styles.featureItem}>
          <View
            style={[
              styles.featureBadge,
              { backgroundColor: `${theme.primary}20` },
            ]}
          >
            <Zap size={14} color={theme.primary} />
          </View>
          <View style={styles.featureContent}>
            <ThemedText style={styles.featureTitle}>
              Smart Auto-Insert + Clipboard
            </ThemedText>
            <ThemedText themeColor="mutedForeground" style={styles.featureDesc}>
              Dictations are inserted straight into focused fields (with
              Accessibility enabled) and copied to clipboard automatically.
            </ThemedText>
          </View>
        </View>

        <View style={styles.featureItem}>
          <View
            style={[
              styles.featureBadge,
              { backgroundColor: `${theme.primary}20` },
            ]}
          >
            <HelpCircle size={14} color={theme.primary} />
          </View>
          <View style={styles.featureContent}>
            <ThemedText style={styles.featureTitle}>
              Long-Press Quick Menu
            </ThemedText>
            <ThemedText themeColor="mutedForeground" style={styles.featureDesc}>
              {settings.floatingBubbleMode === "tap"
                ? "Hold the orb for half a second anytime to switch between Tap and Hold modes without leaving your current screen."
                : "Quick-tap the orb anytime to switch back to Tap mode or adjust visibility trigger."}
            </ThemedText>
          </View>
        </View>
      </Card>
    </SettingsScreenScaffold>
  );
}

const styles = StyleSheet.create({
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.three,
  },
  toggleInfo: {
    flex: 1,
    gap: 4,
  },
  toggleTitle: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 16,
  },
  toggleDesc: {
    fontSize: 13,
    lineHeight: 18,
  },
  permRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 4,
  },
  permInfo: {
    flex: 1,
    gap: 2,
  },
  permTitle: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 14,
  },
  permDesc: {
    fontSize: 12,
    lineHeight: 17,
  },
  permAction: {
    fontFamily: Fonts.mono,
    fontSize: 11.5,
    fontWeight: "700",
  },
  sandboxHint: {
    fontSize: 13,
    lineHeight: 19,
    marginBottom: Spacing.one,
  },
  sandboxInputWrap: {
    borderWidth: 1,
    borderRadius: Radius.lg,
    padding: Spacing.three,
    minHeight: 100,
    marginBottom: Spacing.two,
  },
  sandboxInput: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    textAlignVertical: "top",
  },
  pasteBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.two,
    height: 44,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
  pasteBtnText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 14,
  },
  featureItem: {
    flexDirection: "row",
    gap: Spacing.three,
    marginVertical: Spacing.one,
  },
  featureBadge: {
    width: 28,
    height: 28,
    borderRadius: Radius.full,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  featureContent: {
    flex: 1,
    gap: 2,
  },
  featureTitle: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 14,
  },
  featureDesc: {
    fontSize: 12.5,
    lineHeight: 18,
  },
});
