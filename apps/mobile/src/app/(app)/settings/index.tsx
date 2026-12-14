import Constants from "expo-constants";
import { useRouter } from "expo-router";
import type { LucideIcon } from "lucide-react-native";
import {
  CircleDot,
  Cpu,
  Globe,
  Keyboard,
  Monitor,
  Moon,
  RotateCcw,
  Sigma,
  Sun,
} from "lucide-react-native";
import { useMemo, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";

import { CadenceMark } from "@/components/cadence-mark";
import { LanguageSheet } from "@/components/language-sheet";
import {
  Card,
  NavRow,
  SectionTitle,
  SettingsScreenScaffold,
} from "@/components/settings-ui";
import { ThemedText } from "@/components/themed-text";
import { Fonts, Radius, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { type ColorModePreference, useColorMode } from "@/lib/color-mode";
import { useModelConfig } from "@/lib/models";
import { LANGUAGES, useSettings } from "@/lib/settings";

const APPEARANCE: {
  value: ColorModePreference;
  label: string;
  icon: LucideIcon;
}[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "system", label: "System", icon: Monitor },
  { value: "dark", label: "Dark", icon: Moon },
];

export default function SettingsScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { settings, setLanguage, setOnboardingCompleted } = useSettings();
  const { provider, cleanupProvider, configuredKeys } = useModelConfig();
  const { preference, setPreference } = useColorMode();
  const [languageOpen, setLanguageOpen] = useState(false);

  const languageName = useMemo(
    () =>
      LANGUAGES.find((l) => l.code === settings.language)?.name ??
      "Auto detect",
    [settings.language],
  );

  const modelsSummary = useMemo(() => {
    const hasKey = configuredKeys[provider];
    const voiceLabel = `${provider.toUpperCase()}${hasKey ? "" : " (needs key)"}`;
    const cleanLabel =
      cleanupProvider === "off" ? "Raw" : cleanupProvider.toUpperCase();
    return `${voiceLabel} · ${cleanLabel}`;
  }, [provider, cleanupProvider, configuredKeys]);

  const bubbleSummary = useMemo(() => {
    if (!settings.floatingBubbleEnabled) return "Off";
    const modeLabel =
      settings.floatingBubbleMode === "tap" ? "Tap + ✕" : "Hold";
    const visLabel =
      settings.floatingBubbleVisibility === "typing" ? "When typing" : "Always";
    return `${modeLabel} · ${visLabel}`;
  }, [
    settings.floatingBubbleEnabled,
    settings.floatingBubbleMode,
    settings.floatingBubbleVisibility,
  ]);

  const appVersion = Constants.expoConfig?.version ?? "0.7.6";

  return (
    <SettingsScreenScaffold title="Settings">
      <Card style={styles.navCard}>
        <NavRow
          icon={Cpu}
          label="Models & Providers"
          value={modelsSummary}
          onPress={() => router.push("/(app)/settings/models")}
        />
        <NavRow
          icon={CircleDot}
          label="Floating Voice Bubble"
          value={bubbleSummary}
          onPress={() => router.push("/(app)/settings/floating-bubble")}
        />
        <NavRow
          icon={Globe}
          label="Language"
          value={languageName}
          onPress={() => setLanguageOpen(true)}
        />
        <NavRow
          icon={Sigma}
          label="Composio Integrations"
          value="Notion, Calendar, 250+ Tools"
          onPress={() => router.push("/(app)/settings/composio")}
        />
        <NavRow
          icon={Keyboard}
          label={
            Platform.OS === "android"
              ? "Permissions & Cross-App Setup"
              : "Voice keyboard"
          }
          value={
            Platform.OS === "android"
              ? "Overlay & keyboard detection"
              : "Dictate in any app"
          }
          onPress={() => router.push("/(app)/keyboard-setup")}
        />
        <NavRow
          icon={RotateCcw}
          label="Replay Setup Guide"
          value="Permissions, API key & orb preferences"
          onPress={() => {
            setOnboardingCompleted(false);
            router.replace("/onboarding");
          }}
          last
        />
      </Card>

      <Card>
        <SectionTitle icon={Monitor} title="Appearance" />
        <View
          style={[styles.toggleTrack, { backgroundColor: theme.secondary }]}
        >
          {APPEARANCE.map((opt) => {
            const active = preference === opt.value;
            const Icon = opt.icon;
            return (
              <Pressable
                key={opt.value}
                onPress={() => setPreference(opt.value)}
                accessibilityRole="button"
                accessibilityLabel={opt.label}
                accessibilityState={active ? { selected: true } : {}}
                style={[
                  styles.toggleItem,
                  active && {
                    backgroundColor: theme.card,
                    borderColor: theme.border,
                  },
                ]}
              >
                <Icon
                  color={active ? theme.foreground : theme.mutedForeground}
                  size={18}
                />
              </Pressable>
            );
          })}
        </View>
      </Card>

      {/* About Cadence */}
      <Card style={styles.aboutCard}>
        <View style={styles.aboutRow}>
          <CadenceMark size={28} color={theme.foreground} />
          <View style={styles.aboutContent}>
            <ThemedText style={styles.aboutTitle}>Cadence Voice</ThemedText>
            <ThemedText
              themeColor="mutedForeground"
              style={styles.aboutSubtitle}
            >
              v{appVersion} · Voice typing that works everywhere
            </ThemedText>
          </View>
        </View>
      </Card>

      <LanguageSheet
        visible={languageOpen}
        selected={settings.language}
        onSelect={setLanguage}
        onClose={() => setLanguageOpen(false)}
      />
    </SettingsScreenScaffold>
  );
}

const styles = StyleSheet.create({
  navCard: { gap: 0, paddingVertical: Spacing.one },
  toggleTrack: {
    flexDirection: "row",
    borderRadius: Radius.lg,
    padding: 3,
  },
  toggleItem: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: Spacing.two + 2,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: "transparent",
  },
  aboutCard: {
    paddingVertical: Spacing.three,
  },
  aboutRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
  },
  aboutContent: {
    flex: 1,
  },
  aboutTitle: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 15,
  },
  aboutSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
});
