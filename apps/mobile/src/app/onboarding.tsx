import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Check,
  ExternalLink,
  Hand,
  Key,
  Keyboard,
  Mic,
  ShieldCheck,
  Sparkles,
} from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  KeyboardAvoidingView,
  Linking,
  PermissionsAndroid,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AndroidAccessibilityGuide } from "@/components/android-accessibility-guide";
import { CadenceMark } from "@/components/cadence-mark";
import { GlassSurface } from "@/components/glass";
import { OptionCard } from "@/components/settings-ui";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { TutorialPillDemo } from "@/components/tutorial-pill-demo";
import { Fonts, Radius, Spacing } from "@/constants/theme";
import { useAuth } from "@/hooks/use-auth";
import { useTheme } from "@/hooks/use-theme";
import {
  checkMicPermission,
  type MicPermission,
  requestMicPermission,
} from "@/lib/audio/recorder";
import { useDictation } from "@/lib/audio/use-dictation";
import { type TranscriptionProvider, useModelConfig } from "@/lib/models";
import {
  hasOverlayPermission,
  isAccessibilityEnabled,
  isOverlayNativeAvailable,
  openAccessibilitySettings,
  requestOverlayPermission,
  startOverlayService,
} from "@/lib/overlay-sync";
import { useSettings } from "@/lib/settings";

type Step = 0 | 1 | 2 | 3;

const ENGINE_OPTIONS: Array<{
  id: TranscriptionProvider;
  title: string;
  hint: string;
  keyUrl: string;
  placeholder: string;
}> = [
  {
    id: "groq",
    title: "Groq Whisper (Recommended)",
    hint: "Ultra-fast (~200ms) with a generous free tier",
    keyUrl: "https://console.groq.com/keys",
    placeholder: "gsk_...",
  },
  {
    id: "openai",
    title: "OpenAI Whisper",
    hint: "Standard accuracy across 99+ languages",
    keyUrl: "https://platform.openai.com/api-keys",
    placeholder: "sk-...",
  },
  {
    id: "deepgram",
    title: "Deepgram Nova-3",
    hint: "Low-latency production speech-to-text",
    keyUrl: "https://console.deepgram.com",
    placeholder: "Token key...",
  },
];

export default function OnboardingScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { signedIn } = useAuth();
  const {
    settings,
    setFloatingBubbleMode,
    setFloatingBubbleVisibility,
    setOnboardingCompleted,
  } = useSettings();
  const { provider, setProvider, configuredKeys, saveApiKey } =
    useModelConfig();

  const [step, setStep] = useState<Step>(0);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [savingKey, setSavingKey] = useState(false);

  const [micStatus, setMicStatus] = useState<MicPermission>("undetermined");
  const [overlayGranted, setOverlayGranted] = useState(false);
  const [accessibilityGranted, setAccessibilityGranted] = useState(false);
  const [notificationsGranted, setNotificationsGranted] = useState(
    Platform.OS !== "android" || Number(Platform.Version) < 33,
  );
  const [demoResult, setDemoResult] = useState("");

  const needsNotificationPermission =
    Platform.OS === "android" && Number(Platform.Version) >= 33;

  const refreshPermissions = useCallback(async () => {
    const mic = await checkMicPermission();
    setMicStatus(mic);
    if (Platform.OS === "android") {
      if (Number(Platform.Version) >= 33) {
        try {
          const notif = await PermissionsAndroid.check(
            PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
          );
          setNotificationsGranted(notif);
        } catch {
          // Ignore notification check errors on older custom ROMs
        }
      }
      if (isOverlayNativeAvailable()) {
        setOverlayGranted(hasOverlayPermission());
        setAccessibilityGranted(isAccessibilityEnabled());
      }
    }
  }, []);

  useEffect(() => {
    void refreshPermissions();
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") void refreshPermissions();
    });
    return () => sub.remove();
  }, [refreshPermissions]);

  const { micState, partial, onPressIn, onPressOut } = useDictation({
    signedIn,
    allowDemoFallback: true,
    onRecordingStart: () => setDemoResult(""),
    onFinal: (text) => setDemoResult(text),
  });

  const finishOnboarding = useCallback(() => {
    setOnboardingCompleted(true);
    if (Platform.OS === "android" && isOverlayNativeAvailable()) {
      startOverlayService();
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.replace("/(app)/(tabs)");
  }, [setOnboardingCompleted, router]);

  const selectedEngine =
    ENGINE_OPTIONS.find((e) => e.id === provider) ?? ENGINE_OPTIONS[0];
  const hasVoiceKey = configuredKeys[provider];

  const handleSaveKey = useCallback(async () => {
    const trimmed = apiKeyInput.trim();
    if (!trimmed) return;
    setSavingKey(true);
    try {
      await saveApiKey(provider, trimmed);
      setApiKeyInput("");
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      Alert.alert(
        "Could not save key",
        "Please verify your API key and retry.",
      );
    } finally {
      setSavingKey(false);
    }
  }, [apiKeyInput, provider, saveApiKey]);

  const handleRequestMic = useCallback(async () => {
    const cur = await checkMicPermission();
    if (cur === "granted") {
      setMicStatus("granted");
      return;
    }
    const next = await requestMicPermission();
    setMicStatus(next);
    if (next === "denied") {
      void Linking.openSettings();
    }
  }, []);

  const handleRequestNotifications = useCallback(async () => {
    if (!needsNotificationPermission) return;
    try {
      const result = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
      );
      if (result === PermissionsAndroid.RESULTS.GRANTED) {
        setNotificationsGranted(true);
      } else if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
        void Linking.openSettings();
      }
    } catch {
      void Linking.openSettings();
    }
  }, [needsNotificationPermission]);

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        {/* Top bar: Progress dots + Corner Skip button */}
        <View style={styles.topBar}>
          <View style={styles.progressRow}>
            {[0, 1, 2, 3].map((idx) => (
              <View
                key={idx}
                style={[
                  styles.progressDot,
                  {
                    width: step === idx ? 22 : 7,
                    backgroundColor: step >= idx ? theme.primary : theme.border,
                  },
                ]}
              />
            ))}
          </View>
          <Pressable
            onPress={finishOnboarding}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Skip onboarding"
            style={[styles.skipBtn, { borderColor: theme.border }]}
          >
            <ThemedText themeColor="mutedForeground" style={styles.skipBtnText}>
              Skip
            </ThemedText>
          </Pressable>
        </View>

        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.flex}
        >
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {step === 0 && (
              <View style={styles.stepWrap}>
                <View style={styles.heroMark}>
                  <View
                    style={[
                      styles.markHalo,
                      {
                        backgroundColor: `${theme.primary}15`,
                        borderColor: `${theme.primary}30`,
                      },
                    ]}
                  >
                    <CadenceMark size={52} color={theme.primary} />
                  </View>
                </View>

                <ThemedText type="display" style={styles.heroTitle}>
                  speak{" "}
                  <ThemedText type="displayItalic" themeColor="primary">
                    naturally
                  </ThemedText>
                  .
                </ThemedText>
                <ThemedText
                  themeColor="mutedForeground"
                  style={styles.heroSubtitle}
                >
                  Fast AI voice dictation with automatic cleanup, smart brand
                  spelling, and a floating orb that types across any app.
                </ThemedText>

                <View style={styles.highlights}>
                  <HighlightItem
                    icon={Mic}
                    title="Zero-lag voice capture"
                    desc="Runs directly via your own Groq, OpenAI, or Deepgram key."
                    theme={theme}
                  />
                  <HighlightItem
                    icon={Sparkles}
                    title="Polished grammar & point-wise lists"
                    desc="Removes filler words and formats lists automatically."
                    theme={theme}
                  />
                  <HighlightItem
                    icon={Hand}
                    title="Smart floating orb everywhere"
                    desc="Appears when your keyboard opens—Tap (with ✕ cancel) or Press & Hold."
                    theme={theme}
                  />
                </View>

                <Pressable
                  onPress={() => setStep(1)}
                  style={[
                    styles.primaryBtn,
                    { backgroundColor: theme.primary },
                  ]}
                >
                  <ThemedText
                    style={[
                      styles.primaryBtnText,
                      { color: theme.primaryForeground },
                    ]}
                  >
                    Get Started
                  </ThemedText>
                  <ArrowRight size={17} color={theme.primaryForeground} />
                </Pressable>
              </View>
            )}

            {step === 1 && (
              <View style={styles.stepWrap}>
                <ThemedText type="eyebrow" themeColor="primary">
                  STEP 1 OF 3 · VOICE ENGINE
                </ThemedText>
                <ThemedText type="title" style={styles.stepTitle}>
                  Bring your API key
                </ThemedText>
                <ThemedText
                  themeColor="mutedForeground"
                  style={styles.stepSubtitle}
                >
                  Cadence connects directly to your chosen speech provider for
                  instant speed and full privacy—or skip to try Guest Demo mode
                  first.
                </ThemedText>

                <View style={styles.optionsCol}>
                  {ENGINE_OPTIONS.map((eng) => {
                    const selected = provider === eng.id;
                    const keyReady = configuredKeys[eng.id];
                    return (
                      <OptionCard
                        key={eng.id}
                        label={
                          keyReady ? `${eng.title} · Key Active ✓` : eng.title
                        }
                        hint={eng.hint}
                        selected={selected}
                        onPress={() => {
                          void setProvider(eng.id);
                          void Haptics.impactAsync(
                            Haptics.ImpactFeedbackStyle.Light,
                          );
                        }}
                      />
                    );
                  })}
                </View>

                <GlassSurface
                  variant={hasVoiceKey ? "activePill" : "card"}
                  borderRadius={Radius.xl}
                  style={styles.keyCard}
                >
                  <View style={styles.keyHeader}>
                    <View style={styles.keyTitleRow}>
                      <Key size={14} color={theme.primary} />
                      <ThemedText style={styles.keyLabel}>
                        {selectedEngine.title.split(" (")[0]} Key
                      </ThemedText>
                    </View>
                    <Pressable
                      onPress={() =>
                        void Linking.openURL(selectedEngine.keyUrl)
                      }
                      style={styles.linkBtn}
                    >
                      <ThemedText
                        style={[styles.linkText, { color: theme.primary }]}
                      >
                        Get key
                      </ThemedText>
                      <ExternalLink size={12} color={theme.primary} />
                    </Pressable>
                  </View>

                  <View style={styles.keyInputRow}>
                    <TextInput
                      value={apiKeyInput}
                      onChangeText={setApiKeyInput}
                      placeholder={
                        hasVoiceKey
                          ? "Key configured ✓ (paste to replace)"
                          : selectedEngine.placeholder
                      }
                      placeholderTextColor={theme.mutedForeground}
                      secureTextEntry
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={[
                        styles.textInput,
                        {
                          backgroundColor: theme.secondary,
                          borderColor: theme.border,
                          color: theme.foreground,
                        },
                      ]}
                    />
                    <Pressable
                      onPress={() => void handleSaveKey()}
                      disabled={!apiKeyInput.trim() || savingKey}
                      style={[
                        styles.saveKeyBtn,
                        {
                          backgroundColor: apiKeyInput.trim()
                            ? theme.primary
                            : theme.muted,
                        },
                      ]}
                    >
                      {savingKey ? (
                        <ActivityIndicator
                          size="small"
                          color={theme.primaryForeground}
                        />
                      ) : (
                        <ThemedText
                          style={[
                            styles.saveKeyBtnText,
                            {
                              color: apiKeyInput.trim()
                                ? theme.primaryForeground
                                : theme.mutedForeground,
                            },
                          ]}
                        >
                          Save
                        </ThemedText>
                      )}
                    </Pressable>
                  </View>
                </GlassSurface>

                {!signedIn && (
                  <Pressable
                    onPress={() => router.push("/sign-in")}
                    style={[styles.secondaryBtn, { borderColor: theme.border }]}
                  >
                    <ThemedText style={styles.secondaryBtnText}>
                      Sign in / Sync History with Account
                    </ThemedText>
                  </Pressable>
                )}

                <View style={styles.navFooter}>
                  <Pressable
                    onPress={() => setStep(0)}
                    style={[styles.backBtn, { borderColor: theme.border }]}
                  >
                    <ArrowLeft size={16} color={theme.foreground} />
                  </Pressable>
                  <Pressable
                    onPress={() => setStep(2)}
                    style={[styles.nextBtn, { backgroundColor: theme.primary }]}
                  >
                    <ThemedText
                      style={[
                        styles.primaryBtnText,
                        { color: theme.primaryForeground },
                      ]}
                    >
                      {hasVoiceKey ? "Continue" : "Continue without key"}
                    </ThemedText>
                    <ArrowRight size={17} color={theme.primaryForeground} />
                  </Pressable>
                </View>
              </View>
            )}

            {step === 2 && (
              <View style={styles.stepWrap}>
                <ThemedText type="eyebrow" themeColor="primary">
                  STEP 2 OF 3 · PERMISSIONS
                </ThemedText>
                <ThemedText type="title" style={styles.stepTitle}>
                  Quick permissions
                </ThemedText>
                <ThemedText
                  themeColor="mutedForeground"
                  style={styles.stepSubtitle}
                >
                  Allow mic access so Cadence can hear you, and optionally
                  enable the system-wide floating orb.
                </ThemedText>

                <View style={styles.permList}>
                  <PermissionTile
                    icon={Mic}
                    title="Microphone Access"
                    subtitle="Required to record your voice for transcription."
                    granted={micStatus === "granted"}
                    actionLabel={
                      micStatus === "granted"
                        ? "Granted"
                        : micStatus === "denied"
                          ? "Open Settings"
                          : "Grant"
                    }
                    onPress={() => void handleRequestMic()}
                    theme={theme}
                  />

                  {Platform.OS === "android" ? (
                    <>
                      <PermissionTile
                        icon={ShieldCheck}
                        title="Display Over Other Apps"
                        subtitle="Lets the floating voice orb appear over WhatsApp, Slack, or Gmail."
                        granted={overlayGranted}
                        actionLabel={overlayGranted ? "Granted" : "Allow"}
                        onPress={() => {
                          requestOverlayPermission();
                        }}
                        theme={theme}
                      />
                      <PermissionTile
                        icon={Keyboard}
                        title="Auto-Detect Keyboards & Text Fields"
                        subtitle="Open Accessibility › Downloaded/Installed apps › Cadence Voice Typing Assistant."
                        granted={accessibilityGranted}
                        actionLabel={accessibilityGranted ? "Active" : "Enable"}
                        onPress={() => {
                          openAccessibilitySettings();
                        }}
                        theme={theme}
                      />
                      {needsNotificationPermission && (
                        <PermissionTile
                          icon={Bell}
                          title="Background Orb Notification"
                          subtitle="Keeps Android from closing the floating orb while dictating in other apps."
                          granted={notificationsGranted}
                          actionLabel={
                            notificationsGranted ? "Allowed" : "Allow"
                          }
                          onPress={() => void handleRequestNotifications()}
                          theme={theme}
                        />
                      )}
                      <AndroidAccessibilityGuide
                        visible={!accessibilityGranted}
                      />
                    </>
                  ) : (
                    <PermissionTile
                      icon={Keyboard}
                      title="Cadence iOS Voice Keyboard"
                      subtitle="Enable under iOS Settings › Keyboards to dictate in any app."
                      granted={false}
                      actionLabel="Setup Guide"
                      onPress={() => router.push("/(app)/keyboard-setup")}
                      theme={theme}
                    />
                  )}
                </View>

                <View style={styles.navFooter}>
                  <Pressable
                    onPress={() => setStep(1)}
                    style={[styles.backBtn, { borderColor: theme.border }]}
                  >
                    <ArrowLeft size={16} color={theme.foreground} />
                  </Pressable>
                  <Pressable
                    onPress={() => setStep(3)}
                    style={[styles.nextBtn, { backgroundColor: theme.primary }]}
                  >
                    <ThemedText
                      style={[
                        styles.primaryBtnText,
                        { color: theme.primaryForeground },
                      ]}
                    >
                      Continue
                    </ThemedText>
                    <ArrowRight size={17} color={theme.primaryForeground} />
                  </Pressable>
                </View>
              </View>
            )}

            {step === 3 && (
              <View style={styles.stepWrap}>
                <ThemedText type="eyebrow" themeColor="primary">
                  STEP 3 OF 3 · FLOATING ORB
                </ThemedText>
                <ThemedText type="title" style={styles.stepTitle}>
                  Choose your orb style
                </ThemedText>
                <ThemedText
                  themeColor="mutedForeground"
                  style={styles.stepSubtitle}
                >
                  Pick how you want to trigger dictation, then give the pill
                  below a try!
                </ThemedText>

                <View style={styles.optionsCol}>
                  <OptionCard
                    label="Tap to Dictate (with ✕ Cancel)"
                    hint="Click once to dictate, click ✓ to finish or ✕ beside the orb to cancel. Long-press orb for settings."
                    selected={settings.floatingBubbleMode === "tap"}
                    onPress={() => setFloatingBubbleMode("tap")}
                  />
                  <OptionCard
                    label="Press & Hold to Speak"
                    hint="Hold to record and release to finish & insert automatically."
                    selected={settings.floatingBubbleMode === "hold"}
                    onPress={() => setFloatingBubbleMode("hold")}
                  />
                </View>

                <View style={styles.optionsCol}>
                  <OptionCard
                    label="Show When Typing / Keyboard Up"
                    hint="Automatically appears when a text field or keyboard is open."
                    selected={settings.floatingBubbleVisibility === "typing"}
                    onPress={() => setFloatingBubbleVisibility("typing")}
                  />
                  <OptionCard
                    label="Always Docked on Screen Edge"
                    hint="Keep the orb ready along your screen edge."
                    selected={settings.floatingBubbleVisibility === "always"}
                    onPress={() => setFloatingBubbleVisibility("always")}
                  />
                </View>

                <TutorialPillDemo
                  activeRecording={micState === "recording"}
                  onPressIn={onPressIn}
                  onPressOut={onPressOut}
                  latestTranscript={demoResult || partial}
                />

                <View style={styles.navFooter}>
                  <Pressable
                    onPress={() => setStep(2)}
                    style={[styles.backBtn, { borderColor: theme.border }]}
                  >
                    <ArrowLeft size={16} color={theme.foreground} />
                  </Pressable>
                  <Pressable
                    onPress={finishOnboarding}
                    style={[styles.nextBtn, { backgroundColor: theme.primary }]}
                  >
                    <ThemedText
                      style={[
                        styles.primaryBtnText,
                        { color: theme.primaryForeground },
                      ]}
                    >
                      Start Using Cadence
                    </ThemedText>
                    <Check size={17} color={theme.primaryForeground} />
                  </Pressable>
                </View>
              </View>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ThemedView>
  );
}

function HighlightItem({
  icon: Icon,
  title,
  desc,
  theme,
}: {
  icon: typeof Mic;
  title: string;
  desc: string;
  theme: ReturnType<typeof useTheme>;
}) {
  return (
    <GlassSurface
      variant="card"
      borderRadius={Radius.xl}
      style={styles.highlightRow}
    >
      <View
        style={[
          styles.highlightIcon,
          { backgroundColor: `${theme.primary}18` },
        ]}
      >
        <Icon size={17} color={theme.primary} />
      </View>
      <View style={styles.flex}>
        <ThemedText style={styles.highlightTitle}>{title}</ThemedText>
        <ThemedText themeColor="mutedForeground" style={styles.highlightDesc}>
          {desc}
        </ThemedText>
      </View>
    </GlassSurface>
  );
}

function PermissionTile({
  icon: Icon,
  title,
  subtitle,
  granted,
  actionLabel,
  onPress,
  theme,
}: {
  icon: typeof Mic;
  title: string;
  subtitle: string;
  granted: boolean;
  actionLabel: string;
  onPress: () => void;
  theme: ReturnType<typeof useTheme>;
}) {
  return (
    <Pressable onPress={onPress}>
      <GlassSurface
        variant={granted ? "activePill" : "card"}
        borderRadius={Radius.xl}
        style={styles.permCard}
      >
        <View
          style={[
            styles.highlightIcon,
            {
              backgroundColor: granted ? `${theme.primary}26` : theme.secondary,
            },
          ]}
        >
          <Icon
            size={17}
            color={granted ? theme.primary : theme.mutedForeground}
          />
        </View>
        <View style={styles.flex}>
          <ThemedText style={styles.highlightTitle}>{title}</ThemedText>
          <ThemedText themeColor="mutedForeground" style={styles.highlightDesc}>
            {subtitle}
          </ThemedText>
        </View>
        <View
          style={[
            styles.permBadge,
            {
              backgroundColor: granted ? theme.primary : theme.secondary,
            },
          ]}
        >
          <ThemedText
            style={[
              styles.permBadgeText,
              { color: granted ? theme.primaryForeground : theme.foreground },
            ]}
          >
            {actionLabel}
          </ThemedText>
        </View>
      </GlassSurface>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1 },
  flex: { flex: 1 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.one,
  },
  progressRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  progressDot: {
    height: 7,
    borderRadius: 4,
  },
  skipBtn: {
    paddingHorizontal: Spacing.three,
    paddingVertical: 6,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
  skipBtnText: {
    fontFamily: Fonts.sansMedium,
    fontSize: 13,
  },
  scrollContent: {
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.five,
  },
  stepWrap: {
    gap: Spacing.three,
  },
  heroMark: {
    alignItems: "center",
    marginTop: Spacing.two,
    marginBottom: Spacing.one,
  },
  markHalo: {
    width: 96,
    height: 96,
    borderRadius: 48,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  heroTitle: {
    textAlign: "center",
  },
  heroSubtitle: {
    textAlign: "center",
    fontSize: 15,
    lineHeight: 22,
    paddingHorizontal: Spacing.two,
  },
  highlights: {
    gap: Spacing.two,
    marginVertical: Spacing.two,
  },
  highlightRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    padding: Spacing.three,
  },
  highlightIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  highlightTitle: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 14.5,
  },
  highlightDesc: {
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 2,
  },
  stepTitle: {
    fontSize: 28,
    lineHeight: 32,
  },
  stepSubtitle: {
    fontSize: 14,
    lineHeight: 20,
    marginTop: -4,
  },
  optionsCol: {
    gap: Spacing.two,
  },
  keyCard: {
    padding: Spacing.three,
    gap: Spacing.two,
  },
  keyHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  keyTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  keyLabel: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 13.5,
  },
  linkBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  linkText: {
    fontFamily: Fonts.sansMedium,
    fontSize: 12,
  },
  keyInputRow: {
    flexDirection: "row",
    gap: Spacing.two,
    alignItems: "center",
  },
  textInput: {
    flex: 1,
    height: 44,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.three,
    fontFamily: Fonts.mono,
    fontSize: 13,
  },
  saveKeyBtn: {
    height: 44,
    paddingHorizontal: Spacing.three + 2,
    borderRadius: Radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  saveKeyBtnText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 13.5,
  },
  secondaryBtn: {
    height: 46,
    borderRadius: Radius.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryBtnText: {
    fontFamily: Fonts.sansMedium,
    fontSize: 13.5,
  },
  permList: {
    gap: Spacing.two + 2,
  },
  permCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    padding: Spacing.three,
  },
  permBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.full,
  },
  permBadgeText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 12,
  },
  primaryBtn: {
    height: 52,
    borderRadius: Radius.full,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  primaryBtnText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 15.5,
  },
  navFooter: {
    flexDirection: "row",
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  backBtn: {
    width: 50,
    height: 50,
    borderRadius: 25,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  nextBtn: {
    flex: 1,
    height: 50,
    borderRadius: Radius.full,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.two,
  },
});
