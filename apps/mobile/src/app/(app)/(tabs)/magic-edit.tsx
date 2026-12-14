import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  Edit2,
  FileText,
  Mic,
  RotateCcw,
  Sigma,
  Sliders,
  Trash2,
  X,
  Zap,
} from "lucide-react-native";
import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AgenticKeyboard } from "@/components/agentic-keyboard";
import { GlassSurface } from "@/components/glass";
import { HeaderActions } from "@/components/header-actions";
import { SigmaRepelMark } from "@/components/sigma-repel";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Fonts, Radius, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { directTranscribe } from "@/lib/audio/direct-transcribe";
import { useRecorder } from "@/lib/audio/recorder";
import { executeDirectLLM } from "@/lib/direct-llm";
import { useHistory } from "@/lib/history";
import {
  ALL_PROVIDERS,
  getSecureApiKey,
  type ProviderId,
  useModelConfig,
} from "@/lib/models";

const SAMPLE_TEXTS = {
  email:
    "hey bob just following up on our chat from yesterday. we need to push the deployment to friday because the tests are failing on staging. let me know if that works for you or if you want to hop on a call to debug.",
  notes:
    "meeting notes 10am: alex says design system is 80% done. still need mobile pill widget and magic edit tab. sarah working on cloud auth sync. target release next tuesday.",
};

const CHAT_SCENARIOS = [
  {
    id: "domain",
    title: "Domain Setup",
    context:
      "Hey Alex, what are our next steps after buying the domain, and when can we jump on a call?",
    sender: "Alex (Product Lead)",
    app: "Slack #product",
  },
  {
    id: "sprint",
    title: "Sprint Planning",
    context:
      "Can you send over the sprint milestone checklist and verify if the team is free to meet Thursday afternoon?",
    sender: "Sarah (Engineering)",
    app: "iMessage",
  },
  {
    id: "client",
    title: "Client Onboarding",
    context:
      "Do you have the checklist for client onboarding ready? Let me know when you have 15 mins to sync.",
    sender: "Marcus (Operations)",
    app: "WhatsApp",
  },
];

const PROMPT_CHIPS = [
  { id: "concise", label: "Make it concise", icon: Zap },
  { id: "polish", label: "Polish grammar & tone", icon: Sigma },
  { id: "bullets", label: "Turn into bullet points", icon: FileText },
  { id: "professional", label: "Professional email", icon: ArrowRight },
];

export default function MagicEditScreen() {
  const theme = useTheme();
  const router = useRouter();

  const {
    provider: defaultVoiceProvider,
    voiceModel,
    magicEditLlmProvider,
    magicEditLlmModel,
    cleanupProvider,
    cleanupModel,
    discoveredModels,
    customServerUrl,
    setMagicEditLlmProvider,
    setMagicEditLlmModel,
  } = useModelConfig();
  const { addHistory } = useHistory();

  // Mode: "keyboard" (Agentic Keyboard Canvas) vs "rewrite" (Classic Document Rewrite)
  const [viewMode, setViewMode] = useState<"keyboard" | "rewrite">("keyboard");

  // Agentic Keyboard State
  const [selectedScenarioIndex, setSelectedScenarioIndex] = useState(0);
  const [chatContext, setChatContext] = useState(CHAT_SCENARIOS[0].context);
  const [editingContext, setEditingContext] = useState(false);
  const [composedMessage, setComposedMessage] = useState("");
  const [copiedComposer, setCopiedComposer] = useState(false);

  // Document Rewrite State
  const [sourceText, setSourceText] = useState(SAMPLE_TEXTS.email);
  const [instruction, setInstruction] = useState("");
  const [resultText, setResultText] = useState("");
  const [loading, setLoading] = useState(false);
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showDiff, setShowDiff] = useState(false);
  const [showModelPicker, setShowModelPicker] = useState(false);
  const [lastMeta, setLastMeta] = useState<{
    provider: string;
    model: string;
  } | null>(null);

  // Resolved active provider & model
  const resolvedProvider: ProviderId = useMemo(() => {
    if (magicEditLlmProvider && magicEditLlmProvider !== "auto") {
      return magicEditLlmProvider as ProviderId;
    }
    if (cleanupProvider && cleanupProvider !== "off") {
      return cleanupProvider as ProviderId;
    }
    return "groq";
  }, [magicEditLlmProvider, cleanupProvider]);

  const providerMeta = useMemo(
    () =>
      ALL_PROVIDERS.find((p) => p.id === resolvedProvider) || ALL_PROVIDERS[0],
    [resolvedProvider],
  );

  const resolvedModel: string = useMemo(() => {
    if (magicEditLlmModel) return magicEditLlmModel;
    if (
      (magicEditLlmProvider === "auto" ||
        magicEditLlmProvider === cleanupProvider) &&
      cleanupModel &&
      cleanupModel !== "off"
    ) {
      return cleanupModel;
    }
    return providerMeta.defaultLlmModel || "llama-3.1-8b-instant";
  }, [
    magicEditLlmModel,
    magicEditLlmProvider,
    cleanupProvider,
    cleanupModel,
    providerMeta,
  ]);

  const recorder = useRecorder({});

  // Spoken voice instruction recording for document rewrite
  const handleToggleVoiceInstruction = async () => {
    if (recordingVoice) {
      setRecordingVoice(false);
      try {
        const fileUri = await recorder.stop();
        if (!fileUri) {
          Alert.alert("Notice", "No audio detected.");
          return;
        }

        const voiceProv = defaultVoiceProvider || "groq";
        const key = await getSecureApiKey(voiceProv);

        if (!key) {
          Alert.alert(
            "API Key Required",
            `Please configure your ${voiceProv.toUpperCase()} key in Settings > Models to transcribe voice instructions.`,
            [
              { text: "Cancel", style: "cancel" },
              {
                text: "Open Settings",
                onPress: () => router.push("/settings/models"),
              },
            ],
          );
          return;
        }

        const res = await directTranscribe({
          fileUri,
          provider: voiceProv,
          model: voiceModel,
          apiKey: key,
        });

        if (res.text?.trim()) {
          setInstruction(res.text.trim());
          void Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Success,
          );
        }
      } catch (err) {
        Alert.alert(
          "Voice Error",
          `Could not transcribe voice instruction: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    } else {
      try {
        await recorder.start();
        setRecordingVoice(true);
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      } catch {
        Alert.alert(
          "Permission",
          "Microphone access is required for voice instructions.",
        );
      }
    }
  };

  const handleRunMagicEdit = useCallback(async () => {
    const effectiveInstruction =
      instruction.trim() ||
      "Polish grammar and make the text clear and professional";

    setLoading(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    try {
      const apiKey = await getSecureApiKey(resolvedProvider);
      if (!apiKey && resolvedProvider !== "custom") {
        Alert.alert(
          "Missing Key",
          `Please configure your ${resolvedProvider.toUpperCase()} API key in Settings > Models to use Magic Edit.`,
          [
            { text: "Cancel", style: "cancel" },
            {
              text: "Configure Key",
              onPress: () => router.push("/settings/models"),
            },
          ],
        );
        setLoading(false);
        return;
      }

      let systemPrompt = "";
      let userPrompt = "";

      if (sourceText.trim()) {
        systemPrompt = `You are an elite, highly capable AI editor and writing assistant.
Your goal is to rewrite, refine, or transform the user's selected text according to their instruction: "${effectiveInstruction}".
CRITICAL RULES:
1. Output ONLY the final transformed text ready to paste directly.
2. Do NOT include conversational commentary (e.g. "Here is the revised text:").
3. Preserve key facts, names, and intent unless explicitly told to alter them.`;

        userPrompt = `<text_to_transform>\n${sourceText.trim()}\n</text_to_transform>\n\nInstruction: ${effectiveInstruction}`;
      } else {
        systemPrompt = `You are an elite AI ghostwriter and assistant.
Generate the text requested by the user: "${effectiveInstruction}".
CRITICAL RULES:
1. Write directly from the user's first-person perspective if writing an email, letter, or message.
2. Output ONLY the completed text without conversational preambles.`;

        userPrompt = effectiveInstruction;
      }

      const transformed = await executeDirectLLM({
        provider: resolvedProvider,
        model: resolvedModel,
        systemPrompt,
        messages: [{ role: "user", content: userPrompt }],
        apiKey,
        customUrl: customServerUrl,
        temperature: 0.2,
      });

      setResultText(transformed);
      setLastMeta({
        provider: resolvedProvider.toUpperCase(),
        model: resolvedModel,
      });
      addHistory(transformed, 0, {
        instruction: effectiveInstruction,
        sourceText: sourceText.trim() || undefined,
        type: sourceText.trim() ? "magic-edit" : "magic-generate",
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      console.error("[Magic Edit Error]", err);
      Alert.alert(
        "Magic Edit Failed",
        err instanceof Error ? err.message : String(err),
      );
    } finally {
      setLoading(false);
    }
  }, [
    sourceText,
    instruction,
    resolvedProvider,
    resolvedModel,
    customServerUrl,
    router,
    addHistory,
  ]);

  const copyResult = useCallback(async () => {
    if (!resultText) return;
    await Clipboard.setStringAsync(resultText);
    setCopied(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setTimeout(() => setCopied(false), 1800);
  }, [resultText]);

  const copyComposerText = useCallback(async () => {
    if (!composedMessage) return;
    await Clipboard.setStringAsync(composedMessage);
    setCopiedComposer(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setTimeout(() => setCopiedComposer(false), 1800);
  }, [composedMessage]);

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={["top"]}>
        {/* Top Header with Sigma Repel Mark */}
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <SigmaRepelMark color={theme.primary} size={26} repelLevel={0.7} />
            <ThemedText type="title" style={styles.title}>
              Agentic Edit
            </ThemedText>
          </View>
          <HeaderActions />
        </View>

        {/* View Mode Segmented Switcher in Liquid Glass */}
        <View style={styles.modeSwitcherContainer}>
          <GlassSurface
            variant="card"
            borderRadius={Radius.full}
            style={styles.segmentedTrack}
          >
            <Pressable
              onPress={() => {
                setViewMode("keyboard");
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              }}
              style={styles.segmentTabWrap}
            >
              {viewMode === "keyboard" ? (
                <GlassSurface
                  variant="activePill"
                  borderRadius={Radius.full}
                  style={styles.segmentTab}
                >
                  <Sigma size={14} color={theme.foreground} />
                  <ThemedText
                    style={[
                      styles.segmentTabText,
                      { color: theme.foreground, fontWeight: "700" },
                    ]}
                  >
                    Agentic Keyboard
                  </ThemedText>
                </GlassSurface>
              ) : (
                <View style={styles.segmentTab}>
                  <Sigma size={14} color={theme.mutedForeground} />
                  <ThemedText
                    style={[
                      styles.segmentTabText,
                      { color: theme.mutedForeground, fontWeight: "500" },
                    ]}
                  >
                    Agentic Keyboard
                  </ThemedText>
                </View>
              )}
            </Pressable>

            <Pressable
              onPress={() => {
                setViewMode("rewrite");
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              }}
              style={styles.segmentTabWrap}
            >
              {viewMode === "rewrite" ? (
                <GlassSurface
                  variant="activePill"
                  borderRadius={Radius.full}
                  style={styles.segmentTab}
                >
                  <FileText size={14} color={theme.foreground} />
                  <ThemedText
                    style={[
                      styles.segmentTabText,
                      { color: theme.foreground, fontWeight: "700" },
                    ]}
                  >
                    Document Rewrite
                  </ThemedText>
                </GlassSurface>
              ) : (
                <View style={styles.segmentTab}>
                  <FileText size={14} color={theme.mutedForeground} />
                  <ThemedText
                    style={[
                      styles.segmentTabText,
                      { color: theme.mutedForeground, fontWeight: "500" },
                    ]}
                  >
                    Document Rewrite
                  </ThemedText>
                </View>
              )}
            </Pressable>
          </GlassSurface>
        </View>

        {/* ═══════════════ VIEW A: AGENTIC KEYBOARD CANVAS ═══════════════ */}
        {viewMode === "keyboard" ? (
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            style={styles.keyboardModeContainer}
          >
            <ScrollView
              contentContainerStyle={styles.keyboardScrollContent}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {/* Context Header Card: Simulated Chat Environment */}
              <View
                style={[
                  styles.contextCard,
                  {
                    borderColor: theme.cardRing,
                    backgroundColor: theme.card,
                  },
                ]}
              >
                <View style={styles.contextHeaderRow}>
                  <View style={styles.senderBadge}>
                    <View
                      style={[
                        styles.avatarDot,
                        { backgroundColor: theme.primary },
                      ]}
                    />
                    <ThemedText style={styles.senderText}>
                      {CHAT_SCENARIOS[selectedScenarioIndex].sender}
                    </ThemedText>
                    <ThemedText
                      style={[
                        styles.appPill,
                        {
                          backgroundColor: theme.secondary,
                          color: theme.mutedForeground,
                        },
                      ]}
                    >
                      {CHAT_SCENARIOS[selectedScenarioIndex].app}
                    </ThemedText>
                  </View>
                  <Pressable
                    onPress={() => setEditingContext((prev) => !prev)}
                    hitSlop={8}
                    style={[
                      styles.editContextBtn,
                      { borderColor: theme.border },
                    ]}
                  >
                    <Edit2 size={12} color={theme.mutedForeground} />
                  </Pressable>
                </View>

                {/* Scenario Context Body */}
                {editingContext ? (
                  <TextInput
                    value={chatContext}
                    onChangeText={setChatContext}
                    placeholder="Type or paste incoming conversation context..."
                    placeholderTextColor={theme.mutedForeground}
                    multiline
                    style={[
                      styles.contextTextInput,
                      {
                        color: theme.foreground,
                        borderColor: theme.border,
                        backgroundColor: theme.secondary,
                      },
                    ]}
                  />
                ) : (
                  <ThemedText style={styles.chatBubbleText}>
                    "{chatContext}"
                  </ThemedText>
                )}

                {/* Quick Scenario Preset Selectors */}
                <View style={styles.scenarioChipsRow}>
                  {CHAT_SCENARIOS.map((sc, idx) => {
                    const isSelected = selectedScenarioIndex === idx;
                    return (
                      <Pressable
                        key={sc.id}
                        onPress={() => {
                          setSelectedScenarioIndex(idx);
                          setChatContext(sc.context);
                          void Haptics.impactAsync(
                            Haptics.ImpactFeedbackStyle.Light,
                          );
                        }}
                        style={[
                          styles.scenarioChip,
                          {
                            borderColor: isSelected
                              ? theme.primary
                              : theme.border,
                            backgroundColor: isSelected
                              ? `${theme.primary}15`
                              : theme.secondary,
                          },
                        ]}
                      >
                        <ThemedText
                          style={[
                            styles.scenarioChipText,
                            {
                              color: isSelected
                                ? theme.primary
                                : theme.mutedForeground,
                              fontWeight: isSelected ? "700" : "500",
                            },
                          ]}
                        >
                          {sc.title}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Host Target Input: The Composer that receives text */}
              <View
                style={[
                  styles.composerCard,
                  {
                    backgroundColor: theme.card,
                    borderColor: composedMessage
                      ? theme.primary
                      : theme.cardRing,
                  },
                ]}
              >
                <View style={styles.composerHeader}>
                  <ThemedText style={styles.composerLabel}>
                    Message Composer (Target Field)
                  </ThemedText>
                  <View style={styles.composerActions}>
                    {composedMessage ? (
                      <>
                        <Pressable
                          onPress={copyComposerText}
                          style={[
                            styles.composerMiniBtn,
                            { backgroundColor: `${theme.primary}15` },
                          ]}
                        >
                          {copiedComposer ? (
                            <Check size={12} color={theme.primary} />
                          ) : (
                            <Copy size={12} color={theme.primary} />
                          )}
                          <ThemedText
                            style={[
                              styles.composerMiniBtnText,
                              { color: theme.primary },
                            ]}
                          >
                            {copiedComposer ? "Copied" : "Copy"}
                          </ThemedText>
                        </Pressable>
                        <Pressable
                          onPress={() => {
                            setComposedMessage("");
                            void Haptics.impactAsync(
                              Haptics.ImpactFeedbackStyle.Light,
                            );
                          }}
                          style={[
                            styles.composerMiniBtn,
                            { backgroundColor: theme.secondary },
                          ]}
                        >
                          <Trash2 size={12} color={theme.mutedForeground} />
                        </Pressable>
                      </>
                    ) : null}
                  </View>
                </View>

                <TextInput
                  value={composedMessage}
                  onChangeText={setComposedMessage}
                  placeholder="Hold Spacebar to dictate or tap Σ SIGMA to draft context-aware reply…"
                  placeholderTextColor={theme.mutedForeground}
                  multiline
                  style={[
                    styles.composerInput,
                    {
                      color: theme.foreground,
                      backgroundColor: theme.secondary,
                      borderColor: theme.border,
                    },
                  ]}
                />
              </View>

              {/* Composio Integration Banner */}
              <Pressable
                onPress={() => router.push("/(app)/settings/composio" as any)}
                style={[
                  styles.composioBanner,
                  {
                    borderColor: `${theme.primary}40`,
                    backgroundColor: `${theme.primary}10`,
                  },
                ]}
              >
                <View style={styles.composioBannerLeft}>
                  <SigmaRepelMark
                    size={18}
                    color={theme.primary}
                    repelLevel={0.6}
                  />
                  <View>
                    <ThemedText
                      style={[
                        styles.composioBannerTitle,
                        { color: theme.primary },
                      ]}
                    >
                      Composio Workspace Tools Active
                    </ThemedText>
                    <ThemedText
                      style={[
                        styles.composioBannerSubtitle,
                        { color: theme.mutedForeground },
                      ]}
                    >
                      Notion Search · Google Calendar Free Slots · 250+ Tools
                    </ThemedText>
                  </View>
                </View>
                <ThemedText
                  style={[
                    styles.composioBannerAction,
                    { color: theme.primary },
                  ]}
                >
                  Manage →
                </ThemedText>
              </Pressable>

              {/* Live Interactive Agentic Keyboard Component */}
              <View style={styles.keyboardEmbedWrap}>
                <ThemedText
                  type="eyebrow"
                  themeColor="mutedForeground"
                  style={styles.keyboardEyebrow}
                >
                  LIVE AGENTIC KEYBOARD MVP
                </ThemedText>
                <AgenticKeyboard
                  onInsertText={(text) => {
                    setComposedMessage(text);
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  }}
                  conversationContext={chatContext}
                  activeText={composedMessage}
                />
              </View>
            </ScrollView>
          </KeyboardAvoidingView>
        ) : (
          /* ═══════════════ VIEW B: DOCUMENT REWRITE ═══════════════ */
          <>
            {/* Model Selector Pill */}
            <View style={styles.modelPillContainer}>
              <Pressable
                onPress={() => setShowModelPicker(true)}
                style={[
                  styles.modelPill,
                  {
                    backgroundColor: theme.secondary,
                    borderColor: theme.border,
                  },
                ]}
              >
                <ThemedText style={styles.modelPillIcon}>
                  {providerMeta.icon}
                </ThemedText>
                <ThemedText style={styles.modelPillText} numberOfLines={1}>
                  {providerMeta.name}: {resolvedModel}
                </ThemedText>
                <ChevronDown size={14} color={theme.mutedForeground} />
              </Pressable>
            </View>

            <KeyboardAvoidingView
              behavior={Platform.OS === "ios" ? "padding" : undefined}
              style={{ flex: 1 }}
            >
              <ScrollView
                contentContainerStyle={styles.scrollContent}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {/* Hero Headline */}
                <View style={styles.heroSection}>
                  <ThemedText type="eyebrow" themeColor="mutedForeground">
                    AI VOICE REWRITE
                  </ThemedText>
                  <ThemedText type="display" style={styles.heroHeadline}>
                    speak &
                    <ThemedText type="displayItalic" themeColor="primary">
                      {" "}
                      transform
                    </ThemedText>
                    .
                  </ThemedText>
                  <ThemedText
                    themeColor="mutedForeground"
                    style={styles.heroSubtitle}
                  >
                    Select or paste any text, speak what to change, and Cadence
                    Sigma AI executes in-place rewrites.
                  </ThemedText>
                </View>

                {/* Source Text Input Card */}
                <View
                  style={[
                    styles.card,
                    {
                      borderColor: theme.cardRing,
                      backgroundColor: theme.card,
                    },
                  ]}
                >
                  <View style={styles.cardHeader}>
                    <ThemedText style={styles.cardTitle}>
                      Text to Rewrite
                    </ThemedText>
                    <View style={styles.sampleChipsRow}>
                      <Pressable
                        onPress={() => setSourceText(SAMPLE_TEXTS.email)}
                        style={[styles.miniChip, { borderColor: theme.border }]}
                      >
                        <ThemedText style={styles.miniChipText}>
                          Sample Email
                        </ThemedText>
                      </Pressable>
                      <Pressable
                        onPress={() => setSourceText(SAMPLE_TEXTS.notes)}
                        style={[styles.miniChip, { borderColor: theme.border }]}
                      >
                        <ThemedText style={styles.miniChipText}>
                          Sample Notes
                        </ThemedText>
                      </Pressable>
                      {sourceText ? (
                        <Pressable
                          onPress={() => setSourceText("")}
                          style={[
                            styles.miniChip,
                            { borderColor: theme.border },
                          ]}
                        >
                          <RotateCcw size={11} color={theme.mutedForeground} />
                        </Pressable>
                      ) : null}
                    </View>
                  </View>

                  <TextInput
                    value={sourceText}
                    onChangeText={setSourceText}
                    placeholder="Paste or type text here to transform (or leave empty to ghostwrite)…"
                    placeholderTextColor={theme.mutedForeground}
                    multiline
                    numberOfLines={4}
                    style={[
                      styles.textArea,
                      {
                        color: theme.foreground,
                        borderColor: theme.border,
                        backgroundColor: theme.secondary,
                      },
                    ]}
                  />
                </View>

                {/* Edit Instruction Card */}
                <View
                  style={[
                    styles.card,
                    {
                      borderColor: theme.cardRing,
                      backgroundColor: theme.card,
                    },
                  ]}
                >
                  <ThemedText style={styles.cardTitle}>
                    What should change?
                  </ThemedText>
                  <ThemedText
                    themeColor="mutedForeground"
                    style={styles.cardHint}
                  >
                    Speak your command or pick a preset prompt:
                  </ThemedText>

                  {/* Quick Chips */}
                  <View style={styles.chipsWrap}>
                    {PROMPT_CHIPS.map((chip) => {
                      const Icon = chip.icon;
                      const isSelected = instruction === chip.label;
                      return (
                        <Pressable
                          key={chip.id}
                          onPress={() => setInstruction(chip.label)}
                          style={[
                            styles.chip,
                            {
                              borderColor: isSelected
                                ? theme.primary
                                : theme.border,
                              backgroundColor: isSelected
                                ? theme.accent
                                : theme.secondary,
                            },
                          ]}
                        >
                          <Icon
                            size={13}
                            color={
                              isSelected ? theme.primary : theme.mutedForeground
                            }
                          />
                          <ThemedText
                            style={[
                              styles.chipText,
                              {
                                color: isSelected
                                  ? theme.primary
                                  : theme.foreground,
                              },
                            ]}
                          >
                            {chip.label}
                          </ThemedText>
                        </Pressable>
                      );
                    })}
                  </View>

                  {/* Spoken / Typed Instruction Bar */}
                  <View
                    style={[
                      styles.instructionBar,
                      {
                        borderColor: recordingVoice
                          ? theme.destructive
                          : theme.border,
                        backgroundColor: theme.secondary,
                      },
                    ]}
                  >
                    <TextInput
                      value={instruction}
                      onChangeText={setInstruction}
                      placeholder={
                        recordingVoice
                          ? "Listening to voice instruction…"
                          : "e.g. 'Make it punchy and polite'…"
                      }
                      placeholderTextColor={theme.mutedForeground}
                      style={[
                        styles.instructionInput,
                        { color: theme.foreground },
                      ]}
                    />
                    <Pressable
                      onPress={handleToggleVoiceInstruction}
                      style={[
                        styles.micBtn,
                        {
                          backgroundColor: recordingVoice
                            ? theme.destructive
                            : theme.primary,
                        },
                      ]}
                    >
                      <Mic size={15} color={theme.primaryForeground} />
                    </Pressable>
                  </View>

                  {/* Run Action with Sigma Repel Mark */}
                  <Pressable
                    onPress={handleRunMagicEdit}
                    disabled={loading}
                    style={({ pressed }) => [
                      styles.runButton,
                      {
                        backgroundColor: theme.primary,
                        opacity: pressed || loading ? 0.85 : 1,
                      },
                    ]}
                  >
                    {loading ? (
                      <ActivityIndicator color={theme.primaryForeground} />
                    ) : (
                      <>
                        <SigmaRepelMark
                          size={18}
                          color={theme.primaryForeground}
                          repelLevel={0.7}
                        />
                        <ThemedText
                          style={[
                            styles.runButtonText,
                            { color: theme.primaryForeground },
                          ]}
                        >
                          Transform with Sigma AI
                        </ThemedText>
                      </>
                    )}
                  </Pressable>
                </View>

                {/* Output Result Card */}
                {resultText ? (
                  <View
                    style={[
                      styles.card,
                      {
                        borderColor: theme.primary,
                        backgroundColor: theme.card,
                      },
                    ]}
                  >
                    <View style={styles.cardHeader}>
                      <View style={styles.resultBadge}>
                        <SigmaRepelMark
                          size={15}
                          color={theme.primary}
                          repelLevel={0.6}
                        />
                        <ThemedText
                          style={[
                            styles.resultBadgeText,
                            { color: theme.primary },
                          ]}
                        >
                          Transformed Result
                        </ThemedText>
                      </View>
                      <Pressable
                        onPress={() => setShowDiff((prev) => !prev)}
                        style={[styles.miniChip, { borderColor: theme.border }]}
                      >
                        <ThemedText style={styles.miniChipText}>
                          {showDiff ? "Hide Diff" : "Show Diff"}
                        </ThemedText>
                      </Pressable>
                    </View>

                    {showDiff ? (
                      <View style={styles.diffBox}>
                        <ThemedText
                          style={[
                            styles.diffRaw,
                            { color: theme.mutedForeground },
                          ]}
                        >
                          Before: {sourceText}
                        </ThemedText>
                        <View
                          style={[
                            styles.divider,
                            { backgroundColor: theme.border },
                          ]}
                        />
                        <ThemedText
                          style={[
                            styles.diffCleaned,
                            { color: theme.foreground },
                          ]}
                        >
                          After: {resultText}
                        </ThemedText>
                      </View>
                    ) : (
                      <ThemedText
                        style={[styles.resultBody, { color: theme.foreground }]}
                      >
                        {resultText}
                      </ThemedText>
                    )}

                    {lastMeta ? (
                      <ThemedText style={styles.resultMeta}>
                        Powered by {lastMeta.provider} · {lastMeta.model}
                      </ThemedText>
                    ) : null}

                    <View style={styles.resultActions}>
                      <Pressable
                        onPress={copyResult}
                        style={[
                          styles.actionBtn,
                          { backgroundColor: theme.primary },
                        ]}
                      >
                        {copied ? (
                          <Check size={14} color={theme.primaryForeground} />
                        ) : (
                          <Copy size={14} color={theme.primaryForeground} />
                        )}
                        <ThemedText
                          style={[
                            styles.actionBtnText,
                            { color: theme.primaryForeground },
                          ]}
                        >
                          {copied ? "Copied" : "Copy to Clipboard"}
                        </ThemedText>
                      </Pressable>
                    </View>
                  </View>
                ) : null}

                {/* Model & Settings Footer */}
                <Pressable
                  onPress={() => router.push("/settings/models")}
                  style={[
                    styles.settingsCard,
                    {
                      borderColor: theme.border,
                      backgroundColor: theme.secondary,
                    },
                  ]}
                >
                  <View style={styles.settingsRow}>
                    <Sliders size={16} color={theme.mutedForeground} />
                    <ThemedText
                      themeColor="mutedForeground"
                      style={styles.settingsLabel}
                    >
                      Configure Providers & Discover Models in Settings
                    </ThemedText>
                  </View>
                </Pressable>
              </ScrollView>
            </KeyboardAvoidingView>
          </>
        )}

        {/* Model Selection Modal */}
        <Modal
          visible={showModelPicker}
          animationType="slide"
          transparent
          onRequestClose={() => setShowModelPicker(false)}
        >
          <View style={styles.modalOverlay}>
            <View
              style={[
                styles.modalContent,
                {
                  backgroundColor: theme.background,
                  borderColor: theme.border,
                },
              ]}
            >
              <View style={styles.modalHeader}>
                <ThemedText style={styles.modalTitle}>
                  Select Sigma LLM Model
                </ThemedText>
                <Pressable
                  onPress={() => setShowModelPicker(false)}
                  hitSlop={8}
                  style={styles.modalCloseBtn}
                >
                  <X size={20} color={theme.foreground} />
                </Pressable>
              </View>

              <ScrollView style={styles.modalScroll}>
                {ALL_PROVIDERS.filter((p) => p.hasLlm).map((p) => {
                  const models = (discoveredModels[p.id] || []).filter(
                    (m) => m.type === "llm",
                  );
                  return (
                    <View key={p.id} style={styles.modalProviderGroup}>
                      <ThemedText style={styles.modalProviderTitle}>
                        {p.icon} {p.name}
                      </ThemedText>
                      <View style={styles.modalModelList}>
                        {models.map((m) => {
                          const isCurrent =
                            resolvedProvider === p.id && resolvedModel === m.id;
                          return (
                            <Pressable
                              key={m.id}
                              onPress={() => {
                                setMagicEditLlmProvider(p.id);
                                setMagicEditLlmModel(m.id);
                                setShowModelPicker(false);
                                void Haptics.impactAsync(
                                  Haptics.ImpactFeedbackStyle.Light,
                                );
                              }}
                              style={[
                                styles.modalModelItem,
                                {
                                  backgroundColor: isCurrent
                                    ? theme.accent
                                    : theme.secondary,
                                  borderColor: isCurrent
                                    ? theme.primary
                                    : theme.border,
                                },
                              ]}
                            >
                              <ThemedText
                                style={[
                                  styles.modalModelName,
                                  {
                                    color: isCurrent
                                      ? theme.primary
                                      : theme.foreground,
                                    fontWeight: isCurrent ? "700" : "500",
                                  },
                                ]}
                              >
                                {m.name || m.id}
                              </ThemedText>
                              {isCurrent ? (
                                <Check size={14} color={theme.primary} />
                              ) : null}
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  );
                })}
              </ScrollView>
            </View>
          </View>
        </Modal>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
  },
  title: {
    fontSize: 20,
    fontWeight: "700",
  },
  modeSwitcherContainer: {
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.two,
  },
  segmentedTrack: {
    flexDirection: "row",
    padding: 4,
    gap: 4,
  },
  segmentTabWrap: {
    flex: 1,
  },
  segmentTab: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 8,
  },
  segmentTabActive: {
    borderWidth: 1,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 2,
  },
  segmentTabText: {
    fontSize: 12,
  },
  keyboardModeContainer: {
    flex: 1,
  },
  keyboardScrollContent: {
    paddingHorizontal: Spacing.four,
    paddingBottom: 130,
    gap: Spacing.two,
  },
  contextCard: {
    borderWidth: 1,
    borderRadius: Radius.lg,
    padding: Spacing.three,
  },
  contextHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  senderBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  avatarDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  senderText: {
    fontSize: 13,
    fontWeight: "600",
  },
  appPill: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radius.sm,
  },
  editContextBtn: {
    width: 24,
    height: 24,
    borderRadius: Radius.sm,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  chatBubbleText: {
    fontSize: 13,
    lineHeight: 18,
    fontStyle: "italic",
    opacity: 0.88,
    marginBottom: 8,
  },
  contextTextInput: {
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.two,
    fontSize: 12,
    minHeight: 50,
    marginBottom: 8,
  },
  scenarioChipsRow: {
    flexDirection: "row",
    gap: 6,
    flexWrap: "wrap",
  },
  scenarioChip: {
    borderWidth: 1,
    borderRadius: Radius.full,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  scenarioChipText: {
    fontFamily: Fonts.mono,
    fontSize: 10,
  },
  composerCard: {
    borderWidth: 1,
    borderRadius: Radius.lg,
    padding: Spacing.three,
  },
  composerHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  composerLabel: {
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: "600",
    opacity: 0.7,
  },
  composerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  composerMiniBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: Radius.sm,
  },
  composerMiniBtnText: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: "600",
  },
  composerInput: {
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.two,
    minHeight: 64,
    fontSize: 13,
    lineHeight: 18,
    textAlignVertical: "top",
  },
  composioBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  composioBannerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
  },
  composioBannerTitle: {
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: "700",
  },
  composioBannerSubtitle: {
    fontSize: 10,
    opacity: 0.8,
  },
  composioBannerAction: {
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: "700",
  },
  keyboardEmbedWrap: {
    marginTop: 2,
    gap: 6,
  },
  keyboardEyebrow: {
    letterSpacing: 1,
  },
  modelPillContainer: {
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.two,
  },
  modelPill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
  modelPillIcon: {
    fontSize: 12,
  },
  modelPillText: {
    fontSize: 12,
    fontFamily: Fonts.mono,
    maxWidth: 220,
  },
  scrollContent: {
    padding: Spacing.four,
    paddingBottom: 130,
    gap: Spacing.three,
  },
  heroSection: {
    marginBottom: Spacing.one,
  },
  heroHeadline: {
    fontSize: 28,
    fontWeight: "700",
    letterSpacing: -0.5,
    marginTop: 2,
  },
  heroSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 4,
  },
  card: {
    borderWidth: 1,
    borderRadius: Radius.lg,
    padding: Spacing.three,
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: Spacing.two,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: "600",
  },
  cardHint: {
    fontSize: 12,
    marginBottom: Spacing.two,
  },
  sampleChipsRow: {
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
  },
  miniChip: {
    borderWidth: 1,
    borderRadius: Radius.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  miniChipText: {
    fontSize: 11,
    opacity: 0.8,
  },
  textArea: {
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.three,
    minHeight: 90,
    fontSize: 13,
    textAlignVertical: "top",
  },
  chipsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: Spacing.three,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: Radius.full,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  chipText: {
    fontSize: 12,
  },
  instructionBar: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.two,
    marginBottom: Spacing.three,
  },
  instructionInput: {
    flex: 1,
    height: 40,
    fontSize: 13,
  },
  micBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: "center",
    alignItems: "center",
  },
  runButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    borderRadius: Radius.md,
  },
  runButtonText: {
    fontSize: 14,
    fontWeight: "600",
  },
  resultBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  resultBadgeText: {
    fontSize: 13,
    fontWeight: "600",
  },
  diffBox: {
    gap: 8,
    marginVertical: Spacing.two,
  },
  diffRaw: {
    fontSize: 12,
    lineHeight: 16,
    textDecorationLine: "line-through",
    opacity: 0.7,
  },
  divider: {
    height: 1,
    width: "100%",
  },
  diffCleaned: {
    fontSize: 13,
    lineHeight: 18,
  },
  resultBody: {
    fontSize: 14,
    lineHeight: 20,
    marginVertical: Spacing.two,
  },
  resultMeta: {
    fontSize: 11,
    fontFamily: Fonts.mono,
    opacity: 0.5,
    marginBottom: Spacing.two,
  },
  resultActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
  },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.md,
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: "600",
  },
  settingsCard: {
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.three,
    marginTop: Spacing.two,
  },
  settingsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  settingsLabel: {
    fontSize: 12,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  modalContent: {
    maxHeight: "75%",
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    borderTopWidth: 1,
    padding: Spacing.four,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: Spacing.three,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: "700",
  },
  modalCloseBtn: {
    padding: 4,
  },
  modalScroll: {
    marginBottom: Spacing.four,
  },
  modalProviderGroup: {
    marginBottom: Spacing.three,
  },
  modalProviderTitle: {
    fontSize: 13,
    fontFamily: Fonts.mono,
    fontWeight: "700",
    marginBottom: 6,
    opacity: 0.8,
  },
  modalModelList: {
    gap: 6,
  },
  modalModelItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  modalModelName: {
    fontSize: 13,
  },
});
