import { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, G, Path } from "react-native-svg";

interface SigmaRepelProps {
  size?: number;
  color?: string;
  glow?: boolean;
  repelLevel?: number; // 0 to 1 for animated repel force
}

/**
 * Sigma Repel Icon
 * Represents the Cadence Agentic Core — replacing generic AI stars/sparkles with
 * a mathematical Greek Sigma (Σ) surrounded by dynamic repel field-lines.
 */
export function SigmaRepelMark({
  size = 24,
  color = "#C15F3D",
  glow = false,
  repelLevel = 0.5,
}: SigmaRepelProps) {
  // Scale viewBox 0 0 32 32
  const strokeWidth = useMemo(() => Math.max(1.5, size / 14), [size]);

  return (
    <View style={[styles.container, { width: size, height: size }]}>
      <Svg width={size} height={size} viewBox="0 0 32 32" fill="none">
        <G>
          {glow && (
            <Circle
              cx={16}
              cy={16}
              r={14}
              fill={color}
              opacity={0.12 + repelLevel * 0.15}
            />
          )}

          {/* Outer Repel Wave 2 */}
          <Path
            d="M 5 8 A 12 12 0 0 1 27 8"
            stroke={color}
            strokeWidth={strokeWidth * 0.75}
            strokeLinecap="round"
            strokeOpacity={0.3 + repelLevel * 0.4}
          />

          {/* Inner Repel Wave 1 */}
          <Path
            d="M 8 11 A 8 8 0 0 1 24 11"
            stroke={color}
            strokeWidth={strokeWidth * 0.85}
            strokeLinecap="round"
            strokeOpacity={0.5 + repelLevel * 0.5}
          />

          {/* Central Bold Sigma (Σ) Symbol */}
          {/* Clean, geometric mathematical Sigma stroke */}
          <Path
            d="M 23 13.5 H 10.5 L 17 19 L 10.5 24.5 H 23"
            stroke={color}
            strokeWidth={strokeWidth * 1.25}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Top and Bottom Anchor Nodes on the Sigma arms */}
          <Circle cx={23} cy={13.5} r={strokeWidth * 0.7} fill={color} />
          <Circle cx={23} cy={24.5} r={strokeWidth * 0.7} fill={color} />

          {/* Subtle Repel Particle Dots on the field */}
          <Circle
            cx={16}
            cy={5.5}
            r={strokeWidth * 0.6}
            fill={color}
            opacity={0.6 + repelLevel * 0.4}
          />
        </G>
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: "center",
    justifyContent: "center",
  },
});
