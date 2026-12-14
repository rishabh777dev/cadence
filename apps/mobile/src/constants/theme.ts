/**
 * Cadence design tokens, lifted from the desktop app's globals.css.
 * Claude-inspired Warm Glass & Terracotta palette. Never pure white/black.
 */

export const Colors = {
  light: {
    background: "#F6F2EA", // warm luminous paper substrate for light liquid glass
    foreground: "#1F1E1B", // deep warm obsidian ink
    card: "rgba(255, 255, 255, 0.72)",
    primary: "#C15F3D", // signature terracotta accent
    primaryForeground: "#FFFFFF",
    secondary: "rgba(242, 239, 232, 0.78)",
    muted: "#EDE8DE",
    mutedForeground: "#6E6960",
    accent: "rgba(246, 235, 229, 0.85)",
    accentForeground: "#8A3D22",
    destructive: "#DC2626",
    destructiveForeground: "#FFFFFF",
    border: "rgba(31, 30, 27, 0.09)",
    cardRing: "rgba(31, 30, 27, 0.08)",
    destructiveTint: "rgba(220, 38, 38, 0.08)",
    destructiveTintPressed: "rgba(220, 38, 38, 0.16)",
    switchTrack: "#E5E0D8",
    // Liquid Glass tokens
    glassSurface: "rgba(255, 255, 255, 0.68)",
    glassSurfaceStrong: "rgba(255, 252, 247, 0.82)",
    glassBorder: "rgba(31, 30, 27, 0.09)",
    glassHighlight: "rgba(255, 255, 255, 0.94)",
    glassActivePill: "rgba(193, 95, 61, 0.16)",
    glassPillTab: "rgba(193, 95, 61, 0.13)",
    ambientGlowPrimary: "rgba(217, 119, 87, 0.20)",
    ambientGlowSecondary: "rgba(232, 165, 130, 0.18)",
  },
  dark: {
    background: "#0B0A0A", // rich deep obsidian canvas matching Liquid Glass UI
    foreground: "#F3EFE8", // luminous warm cream ink
    card: "rgba(28, 25, 24, 0.64)",
    primary: "#D97757", // luminous glowing terracotta
    primaryForeground: "#FFFFFF",
    secondary: "rgba(255, 255, 255, 0.07)",
    muted: "rgba(255, 255, 255, 0.06)",
    mutedForeground: "#9F988C",
    accent: "rgba(217, 119, 87, 0.18)",
    accentForeground: "#F5AC92",
    destructive: "#EF4444",
    destructiveForeground: "#FFFFFF",
    border: "rgba(255, 255, 255, 0.11)",
    cardRing: "rgba(255, 255, 255, 0.12)",
    destructiveTint: "rgba(239, 68, 68, 0.15)",
    destructiveTintPressed: "rgba(239, 68, 68, 0.25)",
    switchTrack: "#2A2824",
    // Liquid Glass tokens
    glassSurface: "rgba(26, 23, 22, 0.58)",
    glassSurfaceStrong: "rgba(18, 17, 16, 0.74)",
    glassBorder: "rgba(255, 255, 255, 0.14)",
    glassHighlight: "rgba(255, 255, 255, 0.26)",
    glassActivePill: "rgba(217, 119, 87, 0.26)",
    glassPillTab: "rgba(255, 255, 255, 0.15)",
    ambientGlowPrimary: "rgba(217, 119, 87, 0.22)",
    ambientGlowSecondary: "rgba(168, 56, 44, 0.16)",
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

/**
 * Three families, three jobs (DESIGN.md §3):
 * - Instrument Serif → display / page titles (the signature italic accent word)
 * - DM Sans → body & UI
 * - JetBrains Mono → uppercase, tracked micro-labels
 */
export const Fonts = {
  serif: "InstrumentSerif_400Regular",
  serifItalic: "InstrumentSerif_400Regular_Italic",
  sans: "DMSans_400Regular",
  sansMedium: "DMSans_500Medium",
  sansSemiBold: "DMSans_600SemiBold",
  mono: "JetBrainsMono_400Regular",
} as const;

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const Radius = {
  sm: 6,
  md: 8,
  lg: 10,
  xl: 14,
  "2xl": 18,
  full: 999,
} as const;
