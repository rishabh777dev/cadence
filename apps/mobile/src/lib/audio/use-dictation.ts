/**
 * Shared recording orchestration for Cadence Mobile.
 *
 * Runs 100% direct client-side speech recognition using Groq Whisper, OpenAI
 * Whisper, or Deepgram Nova with optional LLM cleanup, vocabulary biasing,
 * and destination tone guidance.
 */

import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Linking } from "react-native";
import { useSharedValue } from "react-native-reanimated";

import type { MicState } from "@/components/mic-button";
import {
  applyDictionaryReplacements,
  useEntries,
  vocabularyTerms,
} from "@/lib/entries";
import { useHistory } from "@/lib/history";
import { getSecureApiKey, useModelConfig } from "@/lib/models";
import { languageHint, tonesForCloud, useSettings } from "@/lib/settings";
import { directCleanup, directTranscribe } from "./direct-transcribe";
import {
  checkMicPermission,
  requestMicPermission,
  useRecorder,
} from "./recorder";

/** Debounce so an accidental tiny tap doesn't trigger a wasted API call. */
const MIN_RECORDING_MS = 300;
/** Hold threshold: pressing longer than this = hold-to-talk (stops on release). */
const HOLD_THRESHOLD_MS = 320;

const DEMO_SAMPLE_TRANSCRIPTS = [
  "Let's push the release review to tomorrow at 10 AM and share the checklist in Slack.",
  "Cadence voice dictation test: natural speech turns into clean, formatted text.",
];

interface UseDictationOptions {
  signedIn?: boolean;
  /** Called with trimmed final transcript and recording duration (ms). */
  onFinal: (text: string, durationMs: number) => void;
  /** Reset any prior result when a new recording begins. */
  onRecordingStart?: () => void;
  /** Auto-start recording once on mount (keyboard-handoff flow). */
  autoStart?: boolean;
  /** Only intended for guided tutorial demos before an API key is added. */
  allowDemoFallback?: boolean;
}

export interface Dictation {
  micState: MicState;
  partial: string;
  level: ReturnType<typeof useSharedValue<number>>;
  /** Press-and-hold / hybrid handlers for the mic button. */
  onPressIn: () => void;
  onPressOut: () => void;
  /** Toggle start/stop cleanly. */
  toggle: () => void;
  /** Explicit start/stop/cancel controls for tap-with-cancel UIs. */
  start: () => Promise<boolean>;
  stop: () => Promise<void>;
  cancel: () => Promise<void>;
}

export function useDictation({
  onFinal,
  onRecordingStart,
  autoStart = false,
  allowDemoFallback = false,
}: UseDictationOptions): Dictation {
  const router = useRouter();
  const { settings } = useSettings();
  const { dictionary, vocabulary } = useEntries();
  const { addHistory } = useHistory();
  const {
    ready,
    provider: modelProvider,
    voiceModel,
    cleanupProvider,
    cleanupModel,
    customServerUrl,
  } = useModelConfig();

  const [micState, setMicState] = useState<MicState>("idle");
  const [partial, setPartial] = useState("");
  const level = useSharedValue(0);

  const startedAt = useRef(0);
  const recordingRef = useRef(false);
  const startingRef = useRef(false);
  const cancelledRef = useRef(false);
  const pressInAt = useRef(0);
  useEffect(
    () => () => {
      cancelledRef.current = true;
    },
    [],
  );

  const onFinalRef = useRef(onFinal);
  useEffect(() => {
    onFinalRef.current = onFinal;
  });
  const onStartRef = useRef(onRecordingStart);
  useEffect(() => {
    onStartRef.current = onRecordingStart;
  });
  const addHistoryRef = useRef(addHistory);
  useEffect(() => {
    addHistoryRef.current = addHistory;
  });

  const recorder = useRecorder({
    onFrame: () => {},
    onLevel: (l) => {
      level.value = l;
    },
  });

  const startRecording = useCallback(async (): Promise<boolean> => {
    if (recordingRef.current || startingRef.current) return false;
    startingRef.current = true;
    cancelledRef.current = false;

    try {
      let permission = await checkMicPermission();
      if (cancelledRef.current) return false;
      if (permission !== "granted") {
        permission = await requestMicPermission();
        if (cancelledRef.current) return false;
        if (permission !== "granted") {
          Alert.alert(
            "Microphone access needed",
            "Please enable microphone permission in your device settings to use voice typing.",
            [
              { text: "Cancel", style: "cancel" },
              {
                text: "Open Settings",
                onPress: () => {
                  void Linking.openSettings();
                },
              },
            ],
          );
          return false;
        }
      }

      if (cancelledRef.current) return false;

      // Verify API key upfront unless running an interactive tutorial demo
      const activeProvider = modelProvider || "groq";
      const activeKey = await getSecureApiKey(activeProvider);
      if (cancelledRef.current) return false;
      if (!activeKey?.trim() && !allowDemoFallback) {
        Alert.alert(
          "Voice Engine Key Needed",
          `Add your ${activeProvider.toUpperCase()} API key in Settings > Models to start transcribing your voice.`,
          [
            { text: "Later", style: "cancel" },
            {
              text: "Configure Key",
              onPress: () => router.push("/(app)/settings/models"),
            },
          ],
        );
        return false;
      }

      await recorder.start();
      if (cancelledRef.current) {
        await recorder.stop();
        return false;
      }
      recordingRef.current = true;
      startedAt.current = Date.now();
      setPartial("Listening to your voice…");
      onStartRef.current?.();
      setMicState("recording");
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

      return true;
    } catch (startErr) {
      console.error(
        "[Cadence Dictation Error] Could not start microphone:",
        startErr,
      );
      if (recordingRef.current) await recorder.stop();
      recordingRef.current = false;
      if (cancelledRef.current) return false;
      setMicState("idle");
      setPartial("");
      Alert.alert("Recording failed", "Could not start the microphone.");
      return false;
    } finally {
      startingRef.current = false;
    }
  }, [recorder, modelProvider, allowDemoFallback, router]);

  const cancel = useCallback(async () => {
    cancelledRef.current = true;
    if (!recordingRef.current) {
      setMicState("idle");
      setPartial("");
      level.value = 0;
      return;
    }
    recordingRef.current = false;
    level.value = 0;
    setPartial("");
    setMicState("idle");
    try {
      await recorder.stop();
    } catch {
      // safe discard
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, [recorder, level]);

  const finishRecording = useCallback(async () => {
    if (startingRef.current) {
      cancelledRef.current = true;
      return;
    }
    if (!recordingRef.current) return;
    recordingRef.current = false;
    level.value = 0;
    setMicState("finalizing");

    const elapsed = Math.max(0, Date.now() - startedAt.current);
    let fileUri: string | null = null;
    try {
      fileUri = await recorder.stop();
    } catch (stopErr) {
      console.error(
        "[Cadence Dictation Error] Error stopping recorder:",
        stopErr,
      );
    }

    if (cancelledRef.current || elapsed < MIN_RECORDING_MS) {
      setMicState("idle");
      setPartial("");
      return;
    }

    const activeProvider = modelProvider || "groq";
    const activeKey = await getSecureApiKey(activeProvider);
    if (cancelledRef.current) return;
    const hasKey = Boolean(activeKey?.trim());

    if (!hasKey) {
      if (allowDemoFallback) {
        setPartial("Previewing demo transcript…");
        setTimeout(() => {
          if (cancelledRef.current) return;
          setPartial("");
          setMicState("idle");
          const idx = Math.floor(
            Math.random() * DEMO_SAMPLE_TRANSCRIPTS.length,
          );
          const text = applyDictionaryReplacements(
            DEMO_SAMPLE_TRANSCRIPTS[idx],
            dictionary,
          ).trim();
          onFinalRef.current(text, elapsed);
          void Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Success,
          );
        }, 350);
      } else {
        setMicState("idle");
        setPartial("");
        Alert.alert(
          "API Key Required",
          `Configure your ${activeProvider.toUpperCase()} API key in Settings > Models to transcribe.`,
        );
      }
      return;
    }

    if (!fileUri) {
      setMicState("idle");
      setPartial("");
      Alert.alert("Error", "No audio recorded.");
      return;
    }

    const vocabList = vocabularyTerms(vocabulary);

    try {
      setPartial(
        activeProvider === "groq"
          ? "Transcribing with Groq Whisper…"
          : activeProvider === "deepgram"
            ? "Transcribing with Deepgram…"
            : "Transcribing with OpenAI…",
      );

      const result = await directTranscribe({
        fileUri,
        provider: activeProvider,
        model: voiceModel,
        apiKey: activeKey as string,
        language: languageHint(settings.language),
        vocabulary: vocabList,
      });

      if (cancelledRef.current) return;
      let rawText = result.text.trim();
      if (!rawText) {
        setMicState("idle");
        setPartial("");
        return;
      }

      if (
        settings.cleanup &&
        cleanupModel !== "off" &&
        cleanupProvider !== "off"
      ) {
        setPartial("Polishing with AI…");
        rawText = await directCleanup({
          text: rawText,
          cleanupProvider,
          cleanupModel,
          intensity: settings.intensity,
          customPrompt: settings.customPrompt || undefined,
          customUrl: customServerUrl || undefined,
          tones: tonesForCloud(settings),
          vocabulary: vocabList,
        });
      }

      if (cancelledRef.current) return;
      const finalText = applyDictionaryReplacements(rawText, dictionary).trim();

      setPartial("");
      setMicState("idle");

      if (finalText) {
        addHistoryRef.current(finalText, elapsed);
        onFinalRef.current(finalText, elapsed);
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        );
      }
    } catch (err: unknown) {
      console.error("[Cadence Dictation Error] Processing failed:", err);
      setMicState("idle");
      setPartial("");
      const msg = err instanceof Error ? err.message : "Transcription failed.";
      Alert.alert("Dictation Error", msg);
    }
  }, [
    recorder,
    level,
    modelProvider,
    voiceModel,
    cleanupModel,
    cleanupProvider,
    customServerUrl,
    settings,
    dictionary,
    vocabulary,
    allowDemoFallback,
  ]);

  const onPressIn = useCallback(() => {
    if (recordingRef.current || startingRef.current) {
      void finishRecording();
      return;
    }
    pressInAt.current = Date.now();
    void startRecording();
  }, [startRecording, finishRecording]);

  const onPressOut = useCallback(() => {
    const elapsed = Date.now() - pressInAt.current;
    if (elapsed >= HOLD_THRESHOLD_MS) {
      void finishRecording();
    }
  }, [finishRecording]);

  const toggle = useCallback(() => {
    if (recordingRef.current || startingRef.current) {
      void finishRecording();
    } else {
      void startRecording();
    }
  }, [startRecording, finishRecording]);

  const autoStarted = useRef(false);
  useEffect(() => {
    if (ready && autoStart && !autoStarted.current) {
      autoStarted.current = true;
      void startRecording();
    }
  }, [ready, autoStart, startRecording]);

  return {
    micState,
    partial,
    level,
    onPressIn,
    onPressOut,
    toggle,
    start: startRecording,
    stop: finishRecording,
    cancel,
  };
}
