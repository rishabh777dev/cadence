import * as Haptics from "expo-haptics";
import {
  Calendar,
  ChevronDown,
  CornerDownLeft,
  Edit3,
  FileText,
  Globe,
  Mic,
  X,
} from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { Fonts, Radius, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { directTranscribe } from "@/lib/audio/direct-transcribe";
import {
  checkMicPermission,
  requestMicPermission,
  useRecorder,
} from "@/lib/audio/recorder";
import {
  type ComposioEntity,
  searchComposioWorkspace,
  synthesizeAgenticReply,
} from "@/lib/composio";
import { getSecureApiKey, useModelConfig } from "@/lib/models";
import { languageHint, useSettings } from "@/lib/settings";
import { SigmaRepelMark } from "./sigma-repel";

const QWERTY_ROWS = [
  ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
  ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
  ["⇧", "Z", "X", "C", "V", "B", "N", "M", "⌫"],
];

const PROMPT_CHIPS = [
  "Reply & attach Notion guide + Cal schedule",
  "Summarize domain buying next steps",
  "Propose Thursday 2:00 PM call",
];

interface AgenticKeyboardProps {
  onInsertText: (text: string) => void;
  conversationContext?: string;
  activeText?: string;
}

export function AgenticKeyboard({
  onInsertText,
  conversationContext = "Hey Alex, what are our next steps after buying the domain, and when can we jump on a call?",
  activeText = "",
}: AgenticKeyboardProps) {
  const theme = useTheme();
  const { settings } = useSettings();
  const {
    provider: voiceProvider,
    voiceModel,
    cleanupProvider,
    cleanupModel,
  } = useModelConfig();

  // Mode: "normal" | "dictating" | "agent_listening" | "agent_thinking" | "staged_draft"
  const [mode, setMode] = useState<
    | "normal"
    | "dictating"
    | "agent_listening"
    | "agent_thinking"
    | "staged_draft"
  >("normal");

  const [shifted, setShifted] = useState(false);
  const [dictateStatus, setDictateStatus] = useState(
    "LISTENING — RELEASE TO TYPE",
  );
  const [thinkingStep, setThinkingStep] = useState(0);
  const [agentPrompt, setAgentPrompt] = useState("");
  const [selectedPrompt, setSelectedPrompt] = useState(PROMPT_CHIPS[0]);
  const [showCustomPromptInput, setShowCustomPromptInput] = useState(false);
  const [stagedReply, setStagedReply] = useState<string>("");
  const [retrievedEntities, setRetrievedEntities] = useState<ComposioEntity[]>(
    [],
  );
  const [repelForce, setRepelForce] = useState(0.4);

  const runTokenRef = useRef(0);
  const spaceHoldingRef = useRef(false);
  const recorder = useRecorder({});

  // Animations
  const blurAnim = useRef(new Animated.Value(1)).current; // 1 = clear, 0.15 = blurred
  const waveAnim = useRef(new Animated.Value(0)).current;
  const draftSlideAnim = useRef(new Animated.Value(200)).current;

  // Waveform loop animation for dictation
  useEffect(() => {
    if (mode === "dictating" || mode === "agent_listening") {
      Animated.loop(
        Animated.sequence([
          Animated.timing(waveAnim, {
            toValue: 1,
            duration: 600,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(waveAnim, {
            toValue: 0,
            duration: 600,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
      ).start();
    } else {
      waveAnim.setValue(0);
    }
  }, [mode, waveAnim]);

  // Key blurring animation
  const setBlurState = useCallback(
    (blurred: boolean) => {
      Animated.timing(blurAnim, {
        toValue: blurred ? 0.18 : 1,
        duration: 180,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }).start();
    },
    [blurAnim],
  );

  // 1. SPACEBAR HOLD: Real voice dictation with Key Blurring
  const handleSpacePressIn = async () => {
    spaceHoldingRef.current = true;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    let perm = await checkMicPermission();
    if (perm !== "granted") {
      perm = await requestMicPermission();
      if (perm !== "granted") {
        spaceHoldingRef.current = false;
        Alert.alert(
          "Microphone access needed",
          "Enable microphone permission to dictate from the Agentic Keyboard.",
        );
        return;
      }
    }

    const key = await getSecureApiKey(voiceProvider);
    if (!key?.trim()) {
      spaceHoldingRef.current = false;
      Alert.alert(
        "Voice API Key Needed",
        `Configure your ${voiceProvider.toUpperCase()} API key in Settings > Models to dictate here.`,
      );
      return;
    }

    if (!spaceHoldingRef.current) return;
    setMode("dictating");
    setBlurState(true);
    setDictateStatus("LISTENING — RELEASE TO TYPE");
    try {
      await recorder.start();
    } catch {
      spaceHoldingRef.current = false;
      setBlurState(false);
      setMode("normal");
    }
  };

  const handleSpacePressOut = async () => {
    spaceHoldingRef.current = false;
    if (mode !== "dictating") return;

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setDictateStatus("TRANSCRIBING…");
    try {
      const fileUri = await recorder.stop();
      const key = await getSecureApiKey(voiceProvider);
      if (fileUri && key?.trim()) {
        const res = await directTranscribe({
          fileUri,
          provider: voiceProvider,
          model: voiceModel,
          apiKey: key,
          language: languageHint(settings.language),
        });
        const spoken = res.text?.trim();
        if (spoken) {
          onInsertText(activeText ? `${activeText} ${spoken}` : spoken);
        }
      }
    } catch (err) {
      Alert.alert(
        "Dictation Error",
        err instanceof Error ? err.message : "Could not transcribe voice.",
      );
    } finally {
      setBlurState(false);
      setMode("normal");
      setDictateStatus("LISTENING — RELEASE TO TYPE");
    }
  };

  // 2. SIGMA REPEL ACTION: Agentic Synthesis with Composio
  const handleTriggerAgent = async (customPrompt?: string) => {
    const token = ++runTokenRef.current;
    const promptToUse =
      customPrompt ||
      (showCustomPromptInput && agentPrompt.trim()
        ? agentPrompt.trim()
        : selectedPrompt) ||
      "Reply to this conversation contextually.";

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    setMode("agent_thinking");
    setBlurState(true);
    setRepelForce(1.0);
    setThinkingStep(1);

    await new Promise((r) => setTimeout(r, 350));
    if (runTokenRef.current !== token) return;
    setThinkingStep(2);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    const entities = await searchComposioWorkspace({
      prompt: promptToUse,
      conversationContext,
    });
    if (runTokenRef.current !== token) return;
    setRetrievedEntities(entities);
    setThinkingStep(3);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    const resolvedAgentProv =
      cleanupProvider && cleanupProvider !== "off" ? cleanupProvider : "groq";
    const resolvedAgentModel =
      cleanupModel && cleanupModel !== "off"
        ? cleanupModel
        : "llama-3.1-8b-instant";

    const result = await synthesizeAgenticReply({
      conversationContext,
      instruction: promptToUse,
      entities,
      provider: resolvedAgentProv,
      model: resolvedAgentModel,
    });
    if (runTokenRef.current !== token) return;

    setStagedReply(result.text);
    setMode("staged_draft");
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    Animated.spring(draftSlideAnim, {
      toValue: 0,
      damping: 15,
      mass: 0.8,
      stiffness: 120,
      useNativeDriver: true,
    }).start();
  };

  // Insert staged draft into conversation
  const handleConfirmDraft = () => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onInsertText(stagedReply);
    handleCancelDraft();
  };

  const handleCancelDraft = () => {
    runTokenRef.current += 1;
    Animated.timing(draftSlideAnim, {
      toValue: 200,
      duration: 180,
      useNativeDriver: true,
    }).start(() => {
      setMode("normal");
      setBlurState(false);
      setRepelForce(0.4);
      setStagedReply("");
    });
  };

  return (
    <View
      style={[
        styles.keyboardContainer,
        { backgroundColor: theme.card, borderColor: theme.border },
      ]}
    >
      {/* ── Top Sigma Action Bar ── */}
      <View style={[styles.topActionBar, { borderBottomColor: theme.border }]}>
        <Pressable
          onPress={() => handleTriggerAgent()}
          style={[
            styles.sigmaActionButton,
            {
              backgroundColor: `${theme.primary}18`,
              borderColor: `${theme.primary}40`,
            },
          ]}
        >
          <SigmaRepelMark
            size={20}
            color={theme.primary}
            repelLevel={repelForce}
          />
          <Text style={[styles.sigmaActionText, { color: theme.primary }]}>
            SIGMA AGENT
          </Text>
        </Pressable>

        {/* Composio Connected Tools Indicators */}
        <View style={styles.toolBadgesRow}>
          <View
            style={[
              styles.toolBadge,
              { backgroundColor: `${theme.primary}12` },
            ]}
          >
            <Text style={[styles.toolBadgeText, { color: theme.primary }]}>
              Composio: Notion & Cal
            </Text>
          </View>
          <Pressable
            onPress={() => {
              setShowCustomPromptInput((prev) => !prev);
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            }}
            hitSlop={8}
            style={[
              styles.promptToggleBtn,
              {
                borderColor: showCustomPromptInput
                  ? theme.primary
                  : theme.border,
                backgroundColor: showCustomPromptInput
                  ? `${theme.primary}15`
                  : theme.secondary,
              },
            ]}
          >
            <Edit3
              size={11}
              color={
                showCustomPromptInput ? theme.primary : theme.mutedForeground
              }
            />
          </Pressable>
        </View>

        {mode !== "normal" && (
          <Pressable
            onPress={handleCancelDraft}
            hitSlop={10}
            style={styles.cancelPill}
          >
            <Text style={[styles.cancelText, { color: theme.mutedForeground }]}>
              Reset
            </Text>
          </Pressable>
        )}
      </View>

      {/* ── Prompt Selector / Custom Input Bar ── */}
      {showCustomPromptInput ? (
        <View
          style={[
            styles.customPromptBar,
            { backgroundColor: theme.secondary, borderColor: theme.border },
          ]}
        >
          <TextInput
            value={agentPrompt}
            onChangeText={setAgentPrompt}
            placeholder="Type agent goal (e.g. 'Attach Notion doc...')"
            placeholderTextColor={theme.mutedForeground}
            style={[styles.customPromptInput, { color: theme.foreground }]}
          />
          {agentPrompt ? (
            <Pressable onPress={() => setAgentPrompt("")} hitSlop={8}>
              <X size={13} color={theme.mutedForeground} />
            </Pressable>
          ) : null}
        </View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.promptChipsRow}
        >
          {PROMPT_CHIPS.map((chip) => {
            const isSelected = selectedPrompt === chip;
            return (
              <Pressable
                key={chip}
                onPress={() => {
                  setSelectedPrompt(chip);
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                }}
                style={[
                  styles.promptChip,
                  {
                    borderColor: isSelected ? theme.primary : theme.border,
                    backgroundColor: isSelected
                      ? `${theme.primary}18`
                      : theme.secondary,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.promptChipText,
                    {
                      color: isSelected ? theme.primary : theme.mutedForeground,
                      fontWeight: isSelected ? "600" : "400",
                    },
                  ]}
                  numberOfLines={1}
                >
                  {chip}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      {/* ── Main Keyboard Canvas (Keys / Wave / Draft) ── */}
      <View style={styles.canvasArea}>
        {/* State A: Key Grid (with animated blur) */}
        <Animated.View style={[styles.keysWrapper, { opacity: blurAnim }]}>
          {QWERTY_ROWS.map((row, rIdx) => (
            <View key={rIdx} style={styles.keyRow}>
              {row.map((k) => (
                <Pressable
                  key={k}
                  onPress={() => {
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    if (k === "⌫") {
                      onInsertText(activeText.slice(0, -1));
                    } else if (k === "⇧") {
                      setShifted((prev) => !prev);
                    } else {
                      const ch = shifted ? k.toUpperCase() : k.toLowerCase();
                      onInsertText(activeText + ch);
                      if (shifted) setShifted(false);
                    }
                  }}
                  style={[
                    styles.key,
                    {
                      backgroundColor:
                        k === "⇧" && shifted
                          ? `${theme.primary}22`
                          : theme.secondary,
                      borderColor:
                        k === "⇧" && shifted ? theme.primary : theme.border,
                    },
                    (k === "⇧" || k === "⌫") && styles.specialKey,
                  ]}
                >
                  <Text
                    style={[
                      styles.keyText,
                      {
                        color:
                          k === "⇧" && shifted
                            ? theme.primary
                            : theme.foreground,
                      },
                    ]}
                  >
                    {k === "⇧" || k === "⌫"
                      ? k
                      : shifted
                        ? k.toUpperCase()
                        : k.toLowerCase()}
                  </Text>
                </Pressable>
              ))}
            </View>
          ))}
        </Animated.View>

        {/* State B: Spacebar Hold Liquid Wave Overlay */}
        {mode === "dictating" && (
          <View style={styles.dictationOverlay}>
            <View style={styles.waveContainer}>
              <AnimatedWaveform color={theme.primary} animValue={waveAnim} />
              <Text
                style={[styles.dictateStatusText, { color: theme.primary }]}
              >
                {dictateStatus}
              </Text>
            </View>
          </View>
        )}

        {/* State C: Thinking Rail Overlay */}
        {mode === "agent_thinking" && (
          <View style={styles.thinkingOverlay}>
            <SigmaRepelMark size={32} color={theme.primary} repelLevel={0.9} />
            <Text style={[styles.thinkingTitle, { color: theme.foreground }]}>
              {thinkingStep === 1 && "Σ Ingesting Conversation Context..."}
              {thinkingStep === 2 &&
                "✓ Composio: Querying Notion & Google Calendar..."}
              {thinkingStep === 3 && "Σ Synthesizing Contextual Reply..."}
            </Text>
            <ActivityIndicator
              color={theme.primary}
              size="small"
              style={{ marginTop: 8 }}
            />
          </View>
        )}

        {/* State D: Interactive Staged Draft Canvas */}
        {mode === "staged_draft" && (
          <Animated.View
            style={[
              styles.draftCard,
              {
                backgroundColor: theme.card,
                borderColor: `${theme.primary}45`,
                transform: [{ translateY: draftSlideAnim }],
              },
            ]}
          >
            <View style={styles.draftHeader}>
              <View style={styles.draftHeaderBadge}>
                <SigmaRepelMark
                  size={16}
                  color={theme.primary}
                  repelLevel={0.6}
                />
                <Text
                  style={[styles.draftHeaderTitle, { color: theme.primary }]}
                >
                  AGENTIC STAGED DRAFT
                </Text>
              </View>
              <Pressable onPress={handleCancelDraft} hitSlop={8}>
                <Text
                  style={[styles.dismissText, { color: theme.mutedForeground }]}
                >
                  ✕ Discard
                </Text>
              </Pressable>
            </View>

            {/* Draft Content with High-Resolution Typography */}
            <Text style={[styles.draftBodyText, { color: theme.foreground }]}>
              {stagedReply}
            </Text>

            {/* Interactive Entity Tags (Notion / Calendar) */}
            <View style={styles.entityPillsContainer}>
              {retrievedEntities.map((entity) => (
                <View
                  key={entity.id}
                  style={[
                    styles.entityPill,
                    {
                      backgroundColor: `${theme.primary}12`,
                      borderColor: `${theme.primary}30`,
                    },
                  ]}
                >
                  {entity.app === "notion" ? (
                    <FileText size={11} color={theme.primary} />
                  ) : (
                    <Calendar size={11} color={theme.primary} />
                  )}
                  <Text
                    style={[styles.entityPillText, { color: theme.primary }]}
                    numberOfLines={1}
                  >
                    {entity.title}
                  </Text>
                  <ChevronDown size={10} color={theme.primary} />
                </View>
              ))}
            </View>

            {/* Actions: Flick Up / Insert into Host Field */}
            <View style={styles.draftActionsRow}>
              <Pressable
                onPress={handleConfirmDraft}
                style={[
                  styles.flickSendBtn,
                  { backgroundColor: theme.primary },
                ]}
              >
                <CornerDownLeft size={16} color={theme.primaryForeground} />
                <Text
                  style={[
                    styles.flickSendText,
                    { color: theme.primaryForeground },
                  ]}
                >
                  Insert into Chat
                </Text>
              </Pressable>
            </View>
          </Animated.View>
        )}
      </View>

      {/* ── Bottom Row: Globe | Spacebar (Hold to dictate) | Return ── */}
      <View style={styles.bottomRow}>
        <View
          style={[styles.bottomIconKey, { backgroundColor: theme.secondary }]}
        >
          <Globe size={18} color={theme.foreground} />
        </View>

        {/* Space Button with Waveform & Hold Listener */}
        <Pressable
          onPressIn={() => void handleSpacePressIn()}
          onPressOut={() => void handleSpacePressOut()}
          style={[
            styles.spaceBar,
            {
              backgroundColor:
                mode === "dictating" ? `${theme.primary}20` : theme.secondary,
              borderColor: mode === "dictating" ? theme.primary : theme.border,
            },
          ]}
        >
          {mode === "dictating" ? (
            <View style={styles.spaceWaveInner}>
              <Mic size={14} color={theme.primary} />
              <Text
                style={[
                  styles.spaceText,
                  { color: theme.primary, fontWeight: "600" },
                ]}
              >
                Dictating with Cadence
              </Text>
            </View>
          ) : (
            <Text style={[styles.spaceText, { color: theme.mutedForeground }]}>
              hold space to dictate
            </Text>
          )}
        </Pressable>

        <Pressable
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            onInsertText(`${activeText}\n`);
          }}
          style={[styles.bottomIconKey, { backgroundColor: theme.secondary }]}
        >
          <CornerDownLeft size={18} color={theme.foreground} />
        </Pressable>
      </View>
    </View>
  );
}

/**
 * Animated liquid-like voice waveform for the Spacebar
 */
function AnimatedWaveform({
  color,
  animValue,
}: {
  color: string;
  animValue: Animated.Value;
}) {
  const bars = [0.4, 0.8, 1.0, 0.7, 0.9, 0.5, 0.3];

  return (
    <View style={styles.waveformContainer}>
      {bars.map((scale, i) => {
        const heightAnim = animValue.interpolate({
          inputRange: [0, 1],
          outputRange: [6 * scale, 24 * scale],
        });

        return (
          <Animated.View
            key={i}
            style={[
              styles.waveBar,
              {
                backgroundColor: color,
                height: heightAnim,
              },
            ]}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  keyboardContainer: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingTop: 8,
    paddingBottom: 10,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 8,
  },
  topActionBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: 8,
    marginBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sigmaActionButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
  sigmaActionText: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.8,
  },
  toolBadgesRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  toolBadge: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: Radius.sm,
  },
  toolBadgeText: {
    fontFamily: Fonts.mono,
    fontSize: 9,
    fontWeight: "600",
  },
  promptToggleBtn: {
    width: 22,
    height: 22,
    borderRadius: Radius.sm,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  customPromptBar: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: 8,
    height: 32,
    marginBottom: 6,
  },
  customPromptInput: {
    flex: 1,
    fontFamily: Fonts.mono,
    fontSize: 11,
    paddingVertical: 0,
  },
  promptChipsRow: {
    flexDirection: "row",
    gap: 6,
    paddingBottom: 6,
    marginBottom: 4,
  },
  promptChip: {
    borderWidth: 1,
    borderRadius: Radius.full,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  promptChipText: {
    fontFamily: Fonts.mono,
    fontSize: 10,
  },
  cancelPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  cancelText: {
    fontFamily: Fonts.mono,
    fontSize: 10,
  },
  canvasArea: {
    position: "relative",
    minHeight: 160,
    justifyContent: "center",
  },
  keysWrapper: {
    gap: 6,
  },
  keyRow: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 5,
  },
  key: {
    height: 42,
    flex: 1,
    maxWidth: 34,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  specialKey: {
    flex: 1.4,
    maxWidth: 46,
  },
  keyText: {
    fontFamily: Fonts.sans,
    fontSize: 16,
    fontWeight: "500",
  },
  dictationOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.65)",
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 10,
  },
  waveContainer: {
    alignItems: "center",
    gap: 12,
  },
  dictateStatusText: {
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.8,
  },
  waveformContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 32,
  },
  waveBar: {
    width: 3.5,
    borderRadius: 2,
  },
  thinkingOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.85)",
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
    zIndex: 15,
  },
  thinkingTitle: {
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: "600",
    textAlign: "center",
    marginTop: 10,
    lineHeight: 18,
  },
  draftCard: {
    ...StyleSheet.absoluteFill,
    borderRadius: 10,
    borderWidth: 1,
    padding: Spacing.three,
    justifyContent: "space-between",
    zIndex: 20,
  },
  draftHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  draftHeaderBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  draftHeaderTitle: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.6,
  },
  dismissText: {
    fontSize: 11,
    fontFamily: Fonts.mono,
  },
  draftBodyText: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: Fonts.sans,
    marginVertical: 4,
  },
  entityPillsContainer: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginVertical: 4,
  },
  entityPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: Radius.sm,
    borderWidth: 1,
    maxWidth: "85%",
  },
  entityPillText: {
    fontFamily: Fonts.mono,
    fontSize: 9,
    fontWeight: "600",
  },
  draftActionsRow: {
    marginTop: 6,
  },
  flickSendBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 8,
    borderRadius: Radius.md,
  },
  flickSendText: {
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: "700",
  },
  bottomRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 8,
  },
  bottomIconKey: {
    width: 44,
    height: 42,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  spaceBar: {
    flex: 1,
    height: 42,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  spaceWaveInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  spaceText: {
    fontFamily: Fonts.mono,
    fontSize: 11,
  },
});
