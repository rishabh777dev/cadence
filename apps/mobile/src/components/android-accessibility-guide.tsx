import { ChevronDown, ChevronUp, Info, Settings } from "lucide-react-native";
import { useState } from "react";
import { Linking, Platform, Pressable, StyleSheet, View } from "react-native";

import { GlassSurface } from "@/components/glass";
import { ThemedText } from "@/components/themed-text";
import { Fonts, Radius, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { openAccessibilitySettings } from "@/lib/overlay-sync";

interface AndroidAccessibilityGuideProps {
  /** Only renders when true on Android. */
  visible: boolean;
}

/**
 * Step-by-step guidance for enabling Android Accessibility on sideloaded APKs,
 * including the Android 13+ "Allow restricted settings" unlock via App Info.
 */
export function AndroidAccessibilityGuide({
  visible,
}: AndroidAccessibilityGuideProps) {
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);

  if (Platform.OS !== "android" || !visible) {
    return null;
  }

  return (
    <GlassSurface variant="card" borderRadius={Radius.xl} style={styles.card}>
      <Pressable
        onPress={() => setExpanded((prev) => !prev)}
        style={styles.header}
      >
        <View
          style={[styles.iconWrap, { backgroundColor: `${theme.primary}18` }]}
        >
          <Info size={16} color={theme.primary} />
        </View>
        <View style={styles.headerText}>
          <ThemedText style={styles.title}>
            Toggle greyed out or hard to find?
          </ThemedText>
          <ThemedText themeColor="mutedForeground" style={styles.subtitle}>
            Tap for APK Restricted Settings unlock & menu path
          </ThemedText>
        </View>
        {expanded ? (
          <ChevronUp size={18} color={theme.mutedForeground} />
        ) : (
          <ChevronDown size={18} color={theme.mutedForeground} />
        )}
      </Pressable>

      {expanded && (
        <View style={[styles.body, { borderTopColor: theme.border }]}>
          <View style={styles.stepList}>
            <ThemedText style={styles.stepLine}>
              <ThemedText style={styles.stepNum}>1. </ThemedText>
              In Accessibility, open{" "}
              <ThemedText style={styles.bold}>
                Downloaded / Installed apps
              </ThemedText>{" "}
              →{" "}
              <ThemedText style={styles.bold}>
                Cadence Voice Typing Assistant
              </ThemedText>{" "}
              and switch it <ThemedText style={styles.bold}>ON</ThemedText>.
            </ThemedText>
            <ThemedText style={styles.stepLine}>
              <ThemedText style={styles.stepNum}>2. </ThemedText>
              If Android blocks the toggle as a{" "}
              <ThemedText style={styles.bold}>Restricted setting</ThemedText>:
              tap <ThemedText style={styles.bold}>Open App Info</ThemedText>{" "}
              below → tap the top-right{" "}
              <ThemedText style={styles.bold}>⋮</ThemedText> menu →{" "}
              <ThemedText style={styles.bold}>
                Allow restricted settings
              </ThemedText>
              , then return to Accessibility.
            </ThemedText>
          </View>

          <View style={styles.actions}>
            <Pressable
              onPress={() => openAccessibilitySettings()}
              style={[
                styles.actionBtn,
                {
                  backgroundColor: `${theme.primary}20`,
                  borderColor: `${theme.primary}44`,
                },
              ]}
            >
              <Settings size={14} color={theme.primary} />
              <ThemedText style={[styles.actionText, { color: theme.primary }]}>
                Accessibility
              </ThemedText>
            </Pressable>
            <Pressable
              onPress={() => void Linking.openSettings()}
              style={[
                styles.actionBtn,
                { backgroundColor: theme.secondary, borderColor: theme.border },
              ]}
            >
              <ThemedText style={styles.actionText}>Open App Info</ThemedText>
            </Pressable>
          </View>
        </View>
      )}
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: Spacing.three,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two + 2,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  headerText: {
    flex: 1,
  },
  title: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 13.5,
  },
  subtitle: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 1,
  },
  body: {
    marginTop: Spacing.two + 2,
    paddingTop: Spacing.two + 2,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Spacing.two + 2,
  },
  stepList: {
    gap: Spacing.two,
  },
  stepLine: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  stepNum: {
    fontFamily: Fonts.sansSemiBold,
  },
  bold: {
    fontFamily: Fonts.sansSemiBold,
  },
  actions: {
    flexDirection: "row",
    gap: Spacing.two,
  },
  actionBtn: {
    flex: 1,
    height: 38,
    borderRadius: Radius.full,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  actionText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 12.5,
  },
});
