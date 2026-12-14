import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { usePathname, useRouter } from "expo-router";
import { Check, SlidersHorizontal, X } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  PanResponder,
  Platform,
  Pressable,
  Animated as RNAnimated,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, {
  ClipPath,
  Defs,
  G,
  Path,
  Circle as SvgCircle,
} from "react-native-svg";

import { CadenceMark } from "@/components/cadence-mark";
import { GlassSurface } from "@/components/glass";
import { ThemedText } from "@/components/themed-text";
import { Fonts, Radius, Spacing } from "@/constants/theme";
import { useAuth } from "@/hooks/use-auth";
import { useTheme } from "@/hooks/use-theme";
import { useDictation } from "@/lib/audio/use-dictation";
import { useAndroidOverlaySync } from "@/lib/overlay-sync";
import { useSettings } from "@/lib/settings";

const SIZE_IDLE = 56;
const SIZE_RECORDING = 74;

function generateCircleWavePath(
  w: number,
  h: number,
  t: number,
  amp: number,
): string {
  const N = 56;
  const top: string[] = [];
  const bot: string[] = [];
  const yMid = h / 2;

  const pCenter = 0.95 + 0.12 * Math.sin(t * 4.2);
  const pMidL = 0.72 + 0.15 * Math.sin(t * 3.6 + 1.2);
  const pMidR = 0.72 + 0.15 * Math.cos(t * 3.9 + 0.7);
  const pOutL = 0.42 + 0.1 * Math.sin(t * 5.1 + 2.1);
  const pOutR = 0.42 + 0.1 * Math.cos(t * 4.7 + 1.8);

  for (let i = 0; i <= N; i++) {
    const tt = i / N;
    const x = (tt * w).toFixed(1);

    const gCenter = Math.exp(-(((tt - 0.5) / 0.095) ** 2)) * pCenter;
    const gMidL = Math.exp(-(((tt - 0.33) / 0.075) ** 2)) * pMidL;
    const gMidR = Math.exp(-(((tt - 0.67) / 0.075) ** 2)) * pMidR;
    const gOutL = Math.exp(-(((tt - 0.18) / 0.055) ** 2)) * pOutL;
    const gOutR = Math.exp(-(((tt - 0.82) / 0.055) ** 2)) * pOutR;

    const baseFloor = 0.08 * Math.sin(Math.PI * tt);
    const combined = Math.max(
      baseFloor,
      gCenter + gMidL + gMidR + gOutL + gOutR,
    );

    const taper = Math.sin(Math.PI * tt) ** 1.2;
    const waveH = Math.max(0.5, h * 0.28 * amp * combined * taper);

    top.push(`${x},${(yMid - waveH).toFixed(2)}`);
    bot.unshift(`${x},${(yMid + waveH).toFixed(2)}`);
  }

  return `M ${top.join(" L ")} L ${bot.join(" L ")} Z`;
}

function generateCircleRestingPath(w: number, h: number): string {
  const N = 40;
  const top: string[] = [];
  const bot: string[] = [];
  const yMid = h / 2;

  for (let i = 0; i <= N; i++) {
    const tt = i / N;
    const x = (tt * w).toFixed(1);
    const env = Math.sin(Math.PI * tt);
    const halfH = h * 0.02 * env;
    top.push(`${x},${(yMid - halfH).toFixed(2)}`);
    bot.unshift(`${x},${(yMid + halfH).toFixed(2)}`);
  }

  return `M ${top.join(" L ")} L ${bot.join(" L ")} Z`;
}

/**
 * FloatingCircleBubble:
 * Edge-docking, draggable floating orb with:
 * - Zero stale closures (reads live refs across PanResponder callbacks)
 * - Auto-detection of open keyboard / active input when visibility === "typing"
 * - Tap-to-Dictate mode with a side ✕ Cancel Cross + ✓ Finish button
 * - Press & Hold Push-to-Talk mode (hold to speak, release to finish/copy)
 * - Long-press Quick Settings popover for instant mode & visibility control
 * - Syncs configuration & history with native Android system overlay service
 */
export function FloatingCircleBubble() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const router = useRouter();
  const pathname = usePathname();
  const { signedIn } = useAuth();
  const { settings, setFloatingBubbleMode, setFloatingBubbleVisibility } =
    useSettings();

  // Keep Android system-wide Accessibility & Overlay service in sync
  useAndroidOverlaySync();

  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [quickSettingsOpen, setQuickSettingsOpen] = useState(false);
  const [dockedSide, setDockedSide] = useState<"left" | "right">("right");
  const [bubbleNearTop, setBubbleNearTop] = useState(false);
  const [toastText, setToastText] = useState<string | null>(null);
  const [toastVisible, setToastVisible] = useState(false);
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const edgeMargin = 14;
  const pan = useRef(
    new RNAnimated.ValueXY({
      x: screen.width - SIZE_IDLE - edgeMargin,
      y: Math.max(120, screen.height * 0.45),
    }),
  ).current;

  const panPosRef = useRef({
    x: screen.width - SIZE_IDLE - edgeMargin,
    y: Math.max(120, screen.height * 0.45),
  });

  useEffect(() => {
    const lx = pan.x.addListener(({ value }) => {
      panPosRef.current.x = value;
    });
    const ly = pan.y.addListener(({ value }) => {
      panPosRef.current.y = value;
    });
    return () => {
      pan.x.removeListener(lx);
      pan.y.removeListener(ly);
    };
  }, [pan]);

  // Clamp position if orientation / window size changes
  useEffect(() => {
    const targetX =
      dockedSide === "left"
        ? edgeMargin
        : Math.max(edgeMargin, screen.width - SIZE_IDLE - edgeMargin);
    const minY = insets.top + 20;
    const maxY = Math.max(minY, screen.height - insets.bottom - SIZE_IDLE - 96);
    const clampedY = Math.max(minY, Math.min(maxY, panPosRef.current.y));
    pan.setValue({ x: targetX, y: clampedY });
  }, [screen.width, screen.height, insets.top, insets.bottom, dockedSide, pan]);

  // Detect soft keyboard visibility in-app
  useEffect(() => {
    const showEvent =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";

    const s1 = Keyboard.addListener(showEvent, () => setKeyboardOpen(true));
    const s2 = Keyboard.addListener(hideEvent, () => setKeyboardOpen(false));
    return () => {
      s1.remove();
      s2.remove();
    };
  }, []);

  const sizeVal = useSharedValue(SIZE_IDLE);
  const pulse = useSharedValue(1);
  const breathe = useSharedValue(0);

  const [wavePathD, setWavePathD] = useState(() =>
    generateCircleRestingPath(SIZE_RECORDING, SIZE_RECORDING),
  );
  const smoothedAmpRef = useRef(0.2);
  const animFrameRef = useRef<number | null>(null);

  const dictation = useDictation({
    signedIn,
    onFinal: async (finalText) => {
      if (!finalText.trim()) return;
      await Clipboard.setStringAsync(finalText);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

      setToastText(finalText);
      setToastVisible(true);
      if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
      toastTimeoutRef.current = setTimeout(() => {
        setToastVisible(false);
      }, 2800);
    },
  });

  const { micState, level, start, stop, cancel } = dictation;
  const isRecording = micState === "recording";
  const isFinalizing = micState === "finalizing";

  // Keep fresh refs so PanResponder NEVER closes over stale state or handlers
  const latestRef = useRef({
    micState,
    mode: settings.floatingBubbleMode,
    screen,
    insets,
    quickSettingsOpen,
    start,
    stop,
    cancel,
  });
  latestRef.current = {
    micState,
    mode: settings.floatingBubbleMode,
    screen,
    insets,
    quickSettingsOpen,
    start,
    stop,
    cancel,
  };

  useEffect(() => {
    if (isRecording) {
      sizeVal.value = withSpring(SIZE_RECORDING, {
        damping: 16,
        stiffness: 220,
      });
      breathe.value = withRepeat(withTiming(1, { duration: 1200 }), -1, true);
      pulse.value = withRepeat(
        withTiming(1.35, { duration: 550, easing: Easing.inOut(Easing.ease) }),
        -1,
        true,
      );
    } else {
      sizeVal.value = withSpring(SIZE_IDLE, { damping: 18, stiffness: 220 });
      breathe.value = withTiming(0, { duration: 250 });
      pulse.value = 1;
    }
  }, [isRecording, sizeVal, breathe, pulse]);

  useEffect(() => {
    if (!isRecording) {
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
      setWavePathD(generateCircleRestingPath(SIZE_RECORDING, SIZE_RECORDING));
      return;
    }

    const startTime = Date.now();
    let isMounted = true;

    const tick = () => {
      if (!isMounted) return;
      const t = (Date.now() - startTime) / 1000;
      const rawLevel = level?.value ?? 0;

      const targetAmp =
        rawLevel > 0.02
          ? Math.min(1.0, 0.28 + rawLevel * 1.8)
          : 0.22 + 0.08 * Math.sin(t * 2.2);

      smoothedAmpRef.current += (targetAmp - smoothedAmpRef.current) * 0.32;

      setWavePathD(
        generateCircleWavePath(
          SIZE_RECORDING,
          SIZE_RECORDING,
          t,
          smoothedAmpRef.current,
        ),
      );
      animFrameRef.current = requestAnimationFrame(tick);
    };

    animFrameRef.current = requestAnimationFrame(tick);

    return () => {
      isMounted = false;
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, [isRecording, level]);

  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchFlagsRef = useRef({
    dragging: false,
    holdDictating: false,
    longPressSettings: false,
  });

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, gs) =>
        Math.abs(gs.dx) > 4 || Math.abs(gs.dy) > 4,
      onPanResponderGrant: () => {
        const cur = latestRef.current;
        touchFlagsRef.current = {
          dragging: false,
          holdDictating: false,
          longPressSettings: false,
        };
        pan.setOffset({ x: panPosRef.current.x, y: panPosRef.current.y });
        pan.setValue({ x: 0, y: 0 });

        if (holdTimerRef.current) clearTimeout(holdTimerRef.current);

        if (cur.mode === "hold" && cur.micState === "idle") {
          holdTimerRef.current = setTimeout(() => {
            if (!touchFlagsRef.current.dragging) {
              touchFlagsRef.current.holdDictating = true;
              void cur.start();
            }
          }, 150);
        } else if (cur.mode === "tap" && cur.micState === "idle") {
          holdTimerRef.current = setTimeout(() => {
            if (!touchFlagsRef.current.dragging) {
              touchFlagsRef.current.longPressSettings = true;
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              setQuickSettingsOpen(true);
            }
          }, 500);
        }
      },
      onPanResponderMove: (evt, gs) => {
        if (
          !touchFlagsRef.current.holdDictating &&
          Math.hypot(gs.dx, gs.dy) > 8
        ) {
          touchFlagsRef.current.dragging = true;
          if (holdTimerRef.current) {
            clearTimeout(holdTimerRef.current);
            holdTimerRef.current = null;
          }
          RNAnimated.event([null, { dx: pan.x, dy: pan.y }], {
            useNativeDriver: false,
          })(evt, gs);
        }
      },
      onPanResponderRelease: (_, gs) => {
        if (holdTimerRef.current) {
          clearTimeout(holdTimerRef.current);
          holdTimerRef.current = null;
        }
        pan.flattenOffset();

        const cur = latestRef.current;
        const { dragging, holdDictating, longPressSettings } =
          touchFlagsRef.current;

        if (holdDictating) {
          void cur.stop();
          return;
        }

        if (longPressSettings) {
          return;
        }

        const totalDist = Math.hypot(gs.dx, gs.dy);
        if (!dragging && totalDist < 10) {
          if (cur.quickSettingsOpen) {
            setQuickSettingsOpen(false);
            return;
          }
          if (cur.mode === "tap") {
            if (cur.micState === "idle") {
              void cur.start();
            } else if (cur.micState === "recording") {
              void cur.stop();
            }
          } else {
            // In Hold mode, a quick tap opens the quick settings drawer cleanly
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setQuickSettingsOpen(true);
          }
          return;
        }

        const currentSize =
          cur.micState === "recording" ? SIZE_RECORDING : SIZE_IDLE;
        const nextSide =
          panPosRef.current.x + currentSize / 2 < cur.screen.width / 2
            ? "left"
            : "right";
        setDockedSide(nextSide);

        const targetX =
          nextSide === "left"
            ? edgeMargin
            : cur.screen.width - currentSize - edgeMargin;
        const minY = cur.insets.top + 20;
        const maxY = Math.max(
          minY,
          cur.screen.height - cur.insets.bottom - currentSize - 96,
        );
        const targetY = Math.max(minY, Math.min(maxY, panPosRef.current.y));
        setBubbleNearTop(targetY < cur.screen.height * 0.35);

        RNAnimated.spring(pan, {
          toValue: { x: targetX, y: targetY },
          friction: 7,
          tension: 55,
          useNativeDriver: false,
        }).start();
      },
      onPanResponderTerminate: () => {
        if (holdTimerRef.current) {
          clearTimeout(holdTimerRef.current);
          holdTimerRef.current = null;
        }
        pan.flattenOffset();
        if (touchFlagsRef.current.holdDictating) {
          void latestRef.current.cancel();
        }
      },
    }),
  ).current;

  const ringOuterStyle = useAnimatedStyle(() => {
    const drive =
      (breathe.value + (level?.value ?? 0) * 1.2) * (isRecording ? 1 : 0);
    const scale = 1 + interpolate(drive, [0, 1.2], [0.05, 0.45]);
    return {
      transform: [{ scale }],
      opacity: isRecording ? interpolate(scale, [1, 1.45], [0.5, 0]) : 0,
    };
  });

  const dotAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
  }));

  if (!settings.floatingBubbleEnabled) {
    return null;
  }

  // Always show in the Floating Bubble settings/sandbox screen or while recording/menu open
  const isInSandbox = pathname?.includes("floating-bubble");
  const visibleNow =
    isRecording ||
    isFinalizing ||
    quickSettingsOpen ||
    toastVisible ||
    isInSandbox ||
    settings.floatingBubbleVisibility === "always" ||
    keyboardOpen;

  if (!visibleNow) {
    return null;
  }

  const currentSize = isRecording ? SIZE_RECORDING : SIZE_IDLE;
  const isLeft = dockedSide === "left";

  return (
    <RNAnimated.View
      style={[
        styles.wrap,
        {
          transform: pan.getTranslateTransform(),
        },
      ]}
      pointerEvents="box-none"
    >
      <View
        style={[
          styles.bubbleRow,
          { flexDirection: isLeft ? "row" : "row-reverse" },
        ]}
        pointerEvents="box-none"
      >
        {/* Main Draggable Orb */}
        <View style={styles.orbAnchor} pointerEvents="box-none">
          {isRecording && (
            <Animated.View
              style={[
                styles.sonarRing,
                {
                  width: SIZE_RECORDING,
                  height: SIZE_RECORDING,
                  borderRadius: SIZE_RECORDING / 2,
                  backgroundColor: `${theme.primary}25`,
                },
                ringOuterStyle,
              ]}
            />
          )}

          <GlassSurface
            variant={isRecording ? "activePill" : "floating"}
            borderRadius={currentSize / 2}
            style={{
              width: currentSize,
              height: currentSize,
            }}
          >
            <View
              {...panResponder.panHandlers}
              accessibilityRole="button"
              accessibilityLabel={
                isRecording
                  ? "Finish voice dictation"
                  : settings.floatingBubbleMode === "hold"
                    ? "Hold to dictate, tap for options"
                    : "Tap to dictate, hold for options"
              }
              style={[
                styles.circleBubble,
                {
                  width: currentSize,
                  height: currentSize,
                  borderRadius: currentSize / 2,
                  borderColor: isRecording ? theme.primary : "transparent",
                  shadowColor: isRecording ? theme.primary : "#000",
                },
              ]}
            >
              {isRecording ? (
                <View style={styles.recordingContent}>
                  <Animated.View
                    style={[
                      styles.activeDot,
                      { backgroundColor: theme.primary },
                      dotAnimatedStyle,
                    ]}
                  />
                  <Svg
                    width={SIZE_RECORDING}
                    height={SIZE_RECORDING}
                    viewBox={`0 0 ${SIZE_RECORDING} ${SIZE_RECORDING}`}
                  >
                    <Defs>
                      <ClipPath id="bubbleCircleClip">
                        <SvgCircle
                          cx={SIZE_RECORDING / 2}
                          cy={SIZE_RECORDING / 2}
                          r={SIZE_RECORDING / 2 - 2}
                        />
                      </ClipPath>
                    </Defs>
                    <G clipPath="url(#bubbleCircleClip)">
                      <Path
                        d={wavePathD}
                        fill={theme.primary}
                        fillOpacity={0.92}
                      />
                    </G>
                  </Svg>
                </View>
              ) : isFinalizing ? (
                <View style={styles.centerContent}>
                  <ActivityIndicator size="small" color={theme.primary} />
                </View>
              ) : (
                <View style={styles.centerContent}>
                  <CadenceMark size={24} color={theme.foreground} />
                </View>
              )}
            </View>
          </GlassSurface>
        </View>

        {/* Active Side Controls: Check (finish) + Cross ✕ (cancel dictation) */}
        {isRecording && (
          <GlassSurface
            variant="floating"
            borderRadius={Radius.full}
            style={[styles.sideActionsPill, { marginHorizontal: 8 }]}
          >
            {settings.floatingBubbleMode === "tap" && (
              <Pressable
                onPress={() => void stop()}
                accessibilityRole="button"
                accessibilityLabel="Finish and copy dictation"
                hitSlop={6}
                style={[
                  styles.sideActionBtn,
                  { backgroundColor: theme.primary },
                ]}
              >
                <Check
                  size={16}
                  color={theme.primaryForeground}
                  strokeWidth={2.5}
                />
              </Pressable>
            )}
            <Pressable
              onPress={() => void cancel()}
              accessibilityRole="button"
              accessibilityLabel="Cancel dictation"
              hitSlop={6}
              style={[
                styles.sideActionBtn,
                {
                  backgroundColor: theme.secondary,
                  borderColor: theme.border,
                  borderWidth: 1,
                },
              ]}
            >
              <X size={15} color={theme.destructive} strokeWidth={2.4} />
            </Pressable>
          </GlassSurface>
        )}
      </View>

      {/* Long-Press Quick Settings Popover */}
      {quickSettingsOpen && !isRecording && (
        <GlassSurface
          variant="floating"
          borderRadius={Radius.xl}
          style={[
            styles.quickMenu,
            isLeft ? { left: 0 } : { right: 0 },
            bubbleNearTop
              ? { top: currentSize + 10 }
              : { bottom: currentSize + 10 },
          ]}
        >
          <View style={styles.quickMenuHeader}>
            <View style={styles.quickMenuTitleRow}>
              <SlidersHorizontal size={13} color={theme.primary} />
              <ThemedText style={styles.quickMenuTitle}>
                Floating Orb
              </ThemedText>
            </View>
            <Pressable
              onPress={() => setQuickSettingsOpen(false)}
              hitSlop={8}
              accessibilityLabel="Close quick settings"
            >
              <X size={14} color={theme.mutedForeground} />
            </Pressable>
          </View>

          <ThemedText
            themeColor="mutedForeground"
            style={styles.quickSectionLabel}
          >
            ACTIVATION
          </ThemedText>
          <View style={styles.quickPillRow}>
            {(["tap", "hold"] as const).map((m) => {
              const active = settings.floatingBubbleMode === m;
              return (
                <Pressable
                  key={m}
                  onPress={() => {
                    setFloatingBubbleMode(m);
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  }}
                  style={[
                    styles.quickOptionBtn,
                    {
                      backgroundColor: active ? theme.primary : theme.secondary,
                      borderColor: active ? theme.primary : theme.border,
                    },
                  ]}
                >
                  <ThemedText
                    style={[
                      styles.quickOptionText,
                      {
                        color: active
                          ? theme.primaryForeground
                          : theme.foreground,
                      },
                    ]}
                  >
                    {m === "tap" ? "Tap (with ✕)" : "Press & Hold"}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>

          <ThemedText
            themeColor="mutedForeground"
            style={styles.quickSectionLabel}
          >
            VISIBILITY
          </ThemedText>
          <View style={styles.quickPillRow}>
            {(["typing", "always"] as const).map((v) => {
              const active = settings.floatingBubbleVisibility === v;
              return (
                <Pressable
                  key={v}
                  onPress={() => {
                    setFloatingBubbleVisibility(v);
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  }}
                  style={[
                    styles.quickOptionBtn,
                    {
                      backgroundColor: active ? theme.primary : theme.secondary,
                      borderColor: active ? theme.primary : theme.border,
                    },
                  ]}
                >
                  <ThemedText
                    style={[
                      styles.quickOptionText,
                      {
                        color: active
                          ? theme.primaryForeground
                          : theme.foreground,
                      },
                    ]}
                  >
                    {v === "typing" ? "When Typing" : "Always Show"}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>

          <Pressable
            onPress={() => {
              setQuickSettingsOpen(false);
              router.push("/(app)/settings/floating-bubble");
            }}
            style={[styles.quickMoreBtn, { borderColor: theme.border }]}
          >
            <ThemedText
              style={[styles.quickMoreText, { color: theme.primary }]}
            >
              System-Wide & Sandbox Settings →
            </ThemedText>
          </Pressable>
        </GlassSurface>
      )}

      {/* Completion Toast Pill (positioned safely above or below depending on orb Y) */}
      {toastVisible && toastText && (
        <Pressable
          onPress={() => setToastVisible(false)}
          style={[
            styles.toastPillWrap,
            isLeft ? { left: 0 } : { right: 0 },
            bubbleNearTop
              ? { top: currentSize + 8 }
              : { bottom: currentSize + 8 },
          ]}
        >
          <GlassSurface
            variant="floating"
            borderRadius={Radius.lg}
            style={styles.toastPill}
          >
            <ThemedText style={[styles.toastLabel, { color: theme.primary }]}>
              ✓ Copied to clipboard
            </ThemedText>
            <ThemedText
              numberOfLines={1}
              style={[styles.toastSnippet, { color: theme.foreground }]}
            >
              "{toastText}"
            </ThemedText>
          </GlassSurface>
        </Pressable>
      )}
    </RNAnimated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "absolute",
    left: 0,
    top: 0,
    zIndex: 9999,
  },
  bubbleRow: {
    alignItems: "center",
  },
  orbAnchor: {
    alignItems: "center",
    justifyContent: "center",
  },
  sonarRing: {
    position: "absolute",
    pointerEvents: "none",
  },
  circleBubble: {
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    shadowOpacity: 0.28,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  centerContent: {
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  recordingContent: {
    width: SIZE_RECORDING,
    height: SIZE_RECORDING,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  activeDot: {
    position: "absolute",
    top: 8,
    width: 6,
    height: 6,
    borderRadius: 3,
    zIndex: 10,
  },
  sideActionsPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    padding: 5,
  },
  sideActionBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  quickMenu: {
    position: "absolute",
    width: 236,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  quickMenuHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  quickMenuTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  quickMenuTitle: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 13,
  },
  quickSectionLabel: {
    fontFamily: Fonts.mono,
    fontSize: 9.5,
    letterSpacing: 1,
    marginTop: 2,
  },
  quickPillRow: {
    flexDirection: "row",
    gap: 6,
  },
  quickOptionBtn: {
    flex: 1,
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderRadius: Radius.md,
    borderWidth: 1,
    alignItems: "center",
  },
  quickOptionText: {
    fontFamily: Fonts.sansMedium,
    fontSize: 11.5,
  },
  quickMoreBtn: {
    marginTop: 2,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
  },
  quickMoreText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 11.5,
  },
  toastPillWrap: {
    position: "absolute",
  },
  toastPill: {
    paddingHorizontal: Spacing.three,
    paddingVertical: 7,
    width: 220,
  },
  toastLabel: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 11,
    letterSpacing: 0.2,
  },
  toastSnippet: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    marginTop: 2,
    opacity: 0.9,
  },
});
