import type { ReactNode } from "react";
import { useId, useState } from "react";
import {
  type LayoutChangeEvent,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";
import Svg, {
  Defs,
  LinearGradient,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";

import { Radius } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { useColorMode } from "@/lib/color-mode";

/**
 * Full-screen atmospheric lighting backdrop positioned behind scrolling UI so
 * translucent Liquid Glass cards, floating docks, and nav capsules visibly
 * refract subtle warm terracotta & obsidian light.
 */
export function LiquidAmbientBackdrop() {
  const theme = useTheme();
  const { scheme } = useColorMode();
  const dark = scheme === "dark";
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <RadialGradient
            id={`topGlow_${uid}`}
            cx="82%"
            cy="8%"
            rx="58%"
            ry="32%"
          >
            <Stop
              offset="0%"
              stopColor={theme.primary}
              stopOpacity={dark ? "0.24" : "0.18"}
            />
            <Stop offset="65%" stopColor={theme.primary} stopOpacity="0.04" />
            <Stop offset="100%" stopColor={theme.primary} stopOpacity="0" />
          </RadialGradient>

          <RadialGradient
            id={`midGlow_${uid}`}
            cx="14%"
            cy="48%"
            rx="54%"
            ry="34%"
          >
            <Stop
              offset="0%"
              stopColor={dark ? "#9A3D28" : "#E59F85"}
              stopOpacity={dark ? "0.18" : "0.22"}
            />
            <Stop
              offset="100%"
              stopColor={dark ? "#9A3D28" : "#E59F85"}
              stopOpacity="0"
            />
          </RadialGradient>

          <RadialGradient
            id={`bottomGlow_${uid}`}
            cx="54%"
            cy="92%"
            rx="65%"
            ry="28%"
          >
            <Stop
              offset="0%"
              stopColor={theme.primary}
              stopOpacity={dark ? "0.22" : "0.18"}
            />
            <Stop offset="100%" stopColor={theme.primary} stopOpacity="0" />
          </RadialGradient>
        </Defs>

        <Rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill={`url(#topGlow_${uid})`}
        />
        <Rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill={`url(#midGlow_${uid})`}
        />
        <Rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill={`url(#bottomGlow_${uid})`}
        />
      </Svg>
    </View>
  );
}

interface GlassSurfaceProps {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Corner radius; defaults to Radius.xl (14). */
  borderRadius?: number;
  /** Stronger opacity for floating bars sitting above scrolling content. */
  variant?: "card" | "floating" | "pill" | "activePill";
}

/**
 * Liquid Glass container:
 * Combines translucent dark/warm frosted fill, diagonal top-left specular
 * light reflection, and an asymmetric glowing rim hairline matching native
 * Liquid Glass aesthetics cleanly at 60fps across Android & iOS.
 */
export function GlassSurface({
  children,
  style,
  borderRadius = Radius.xl,
  variant = "card",
}: GlassSurfaceProps) {
  const theme = useTheme();
  const { scheme } = useColorMode();
  const dark = scheme === "dark";
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [size, setSize] = useState({ width: 0, height: 0 });

  const handleLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (
      Math.abs(width - size.width) > 0.5 ||
      Math.abs(height - size.height) > 0.5
    ) {
      setSize({ width, height });
    }
  };

  const bgColor =
    variant === "activePill"
      ? theme.glassActivePill
      : variant === "floating"
        ? theme.glassSurfaceStrong
        : variant === "pill"
          ? theme.glassPillTab
          : theme.glassSurface;

  const topSheenOpacity =
    variant === "activePill"
      ? dark
        ? "0.22"
        : "0.45"
      : dark
        ? "0.14"
        : "0.75";

  const rimStart =
    variant === "activePill"
      ? dark
        ? "rgba(242, 162, 133, 0.58)"
        : "rgba(193, 95, 61, 0.45)"
      : dark
        ? "rgba(255, 255, 255, 0.34)"
        : "rgba(255, 255, 255, 0.96)";

  const rimMid = dark ? "rgba(255, 255, 255, 0.08)" : "rgba(31, 30, 27, 0.06)";
  const rimEnd =
    variant === "activePill"
      ? dark
        ? "rgba(217, 119, 87, 0.22)"
        : "rgba(193, 95, 61, 0.18)"
      : dark
        ? "rgba(255, 255, 255, 0.14)"
        : "rgba(31, 30, 27, 0.10)";

  const clampedR =
    size.width > 0 && size.height > 0
      ? Math.min(borderRadius, size.width / 2, size.height / 2)
      : borderRadius;

  return (
    <View
      onLayout={handleLayout}
      style={[
        styles.container,
        {
          borderRadius,
          backgroundColor: bgColor,
          shadowColor: "#000",
        },
        variant === "floating" && styles.floatingShadow,
        style,
      ]}
    >
      {size.width > 0 && size.height > 0 && (
        <Svg
          width={size.width}
          height={size.height}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        >
          <Defs>
            <LinearGradient
              id={`sheen_${uid}`}
              x1="0%"
              y1="0%"
              x2="85%"
              y2="100%"
            >
              <Stop
                offset="0%"
                stopColor="#FFFFFF"
                stopOpacity={topSheenOpacity}
              />
              <Stop offset="42%" stopColor="#FFFFFF" stopOpacity="0.02" />
              <Stop
                offset="100%"
                stopColor="#FFFFFF"
                stopOpacity={dark ? "0.05" : "0.18"}
              />
            </LinearGradient>
            <LinearGradient
              id={`rim_${uid}`}
              x1="0%"
              y1="0%"
              x2="100%"
              y2="100%"
            >
              <Stop offset="0%" stopColor={rimStart} stopOpacity="1" />
              <Stop offset="50%" stopColor={rimMid} stopOpacity="1" />
              <Stop offset="100%" stopColor={rimEnd} stopOpacity="1" />
            </LinearGradient>
          </Defs>

          <Rect
            x={0.5}
            y={0.5}
            width={Math.max(0, size.width - 1)}
            height={Math.max(0, size.height - 1)}
            rx={clampedR}
            ry={clampedR}
            fill={`url(#sheen_${uid})`}
          />
          <Rect
            x={0.6}
            y={0.6}
            width={Math.max(0, size.width - 1.2)}
            height={Math.max(0, size.height - 1.2)}
            rx={clampedR}
            ry={clampedR}
            fill="none"
            stroke={`url(#rim_${uid})`}
            strokeWidth={1.1}
          />
        </Svg>
      )}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: "hidden",
    position: "relative",
  },
  floatingShadow: {
    shadowOpacity: 0.34,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
});
