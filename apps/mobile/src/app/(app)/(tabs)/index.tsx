import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import {
  Check,
  Clock,
  Copy,
  Mic,
  Search,
  Share2,
  Square,
  Trash2,
  X,
} from "lucide-react-native";
import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  Share,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

import { CadenceMark } from "@/components/cadence-mark";
import { GlassSurface } from "@/components/glass";
import { HeaderActions } from "@/components/header-actions";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { TranscriptView } from "@/components/transcript-view";
import { TutorialPillDemo } from "@/components/tutorial-pill-demo";
import { Waveform } from "@/components/waveform";
import { Fonts, Radius, Spacing } from "@/constants/theme";
import { useAuth } from "@/hooks/use-auth";
import { useTheme } from "@/hooks/use-theme";
import { useDictation } from "@/lib/audio/use-dictation";
import { type HistoryEntry, useHistory } from "@/lib/history";
import { useModelConfig } from "@/lib/models";

function dateGroup(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const startOf = (x: Date) =>
    new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dayMs = 86_400_000;
  const diff = Math.round((startOf(now) - startOf(d)) / dayMs);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function formatClock(ts: number): string {
  return new Date(ts)
    .toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
    })
    .toLowerCase();
}

function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export default function TodayScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { signedIn } = useAuth();
  const { history, removeHistory } = useHistory();
  const { provider, voiceModel, configuredKeys } = useModelConfig();
  const hasVoiceKey = configuredKeys[provider];

  const [liveText, setLiveText] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);

  const { micState, partial, level, onPressIn, onPressOut, cancel } =
    useDictation({
      signedIn,
      onRecordingStart: () => setLiveText(""),
      onFinal: (t) => {
        setLiveText(t);
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        );
      },
    });

  const filteredHistory = useMemo(() => {
    if (!searchQuery.trim()) return history;
    const q = searchQuery.toLowerCase().trim();
    return history.filter((entry) => entry.text.toLowerCase().includes(q));
  }, [history, searchQuery]);

  const totalWords = useMemo(
    () => history.reduce((acc, curr) => acc + wordCount(curr.text), 0),
    [history],
  );

  const copyEntry = useCallback(async (entry: HistoryEntry) => {
    await Clipboard.setStringAsync(entry.text);
    setCopiedId(entry.id);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setTimeout(() => setCopiedId(null), 1500);
  }, []);

  const shareEntry = useCallback((entry: HistoryEntry) => {
    void Share.share({ message: entry.text });
  }, []);

  const deleteEntry = useCallback(
    (id: string) => {
      Alert.alert(
        "Delete transcription?",
        "This removes this transcription from your device.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Delete",
            style: "destructive",
            onPress: () => removeHistory(id),
          },
        ],
      );
    },
    [removeHistory],
  );

  const renderHeader = () => (
    <View style={styles.listHeader}>
      {/* Central Interactive Pill Demo Hero */}
      <TutorialPillDemo
        activeRecording={micState === "recording"}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        latestTranscript={liveText || partial}
      />

      {/* Voice Engine Liquid Glass Pill */}
      <Pressable
        onPress={() => router.push("/(app)/settings/models")}
        style={({ pressed }) => [pressed && { opacity: 0.78 }]}
      >
        <GlassSurface
          variant={hasVoiceKey ? "card" : "activePill"}
          borderRadius={Radius.xl}
          style={styles.statusBanner}
        >
          <ThemedText
            style={[
              styles.guestBannerText,
              {
                color: hasVoiceKey ? theme.foreground : theme.accentForeground,
              },
            ]}
          >
            {hasVoiceKey
              ? `${provider.toUpperCase()} · ${voiceModel} Ready ✓`
              : `Voice API Key Required (${provider.toUpperCase()})`}
          </ThemedText>
          <ThemedText
            style={[styles.guestBannerAction, { color: theme.primary }]}
          >
            {hasVoiceKey ? "Models →" : "Setup Key →"}
          </ThemedText>
        </GlassSurface>
      </Pressable>

      {/* Live In-Progress Transcript Preview */}
      {(micState !== "idle" || liveText) && (
        <GlassSurface
          variant="card"
          borderRadius={Radius.xl}
          style={styles.liveCardWrap}
        >
          <TranscriptView
            text={liveText}
            partial={partial}
            placeholder="Listening to your voice…"
          />
        </GlassSurface>
      )}

      {/* Section Header: Recent Transcriptions */}
      <View style={styles.sectionRow}>
        <View>
          <ThemedText style={styles.sectionTitle}>
            Recent Transcriptions
          </ThemedText>
          <ThemedText
            themeColor="mutedForeground"
            style={styles.sectionSubtitle}
          >
            {history.length === 0
              ? "Your voice dictations will appear here"
              : `${history.length} ${history.length === 1 ? "dictation" : "dictations"} · ${totalWords} words`}
          </ThemedText>
        </View>

        {history.length > 0 && (
          <View style={styles.sectionActionsRow}>
            <Pressable
              onPress={() => router.push("/(app)/(tabs)/history")}
              hitSlop={8}
            >
              <GlassSurface
                variant="activePill"
                borderRadius={Radius.full}
                style={styles.historyLinkBtn}
              >
                <ThemedText
                  style={[styles.historyLinkText, { color: theme.foreground }]}
                >
                  All History →
                </ThemedText>
              </GlassSurface>
            </Pressable>
            <Pressable
              onPress={() => setSearchOpen((prev) => !prev)}
              hitSlop={8}
            >
              <GlassSurface
                variant="floating"
                borderRadius={16}
                style={styles.searchBtn}
              >
                <Search size={14} color={theme.foreground} />
              </GlassSurface>
            </Pressable>
          </View>
        )}
      </View>

      {/* Search Input */}
      {searchOpen && (
        <GlassSurface
          variant="card"
          borderRadius={Radius.full}
          style={styles.searchBar}
        >
          <Search size={14} color={theme.mutedForeground} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search transcriptions…"
            placeholderTextColor={theme.mutedForeground}
            style={[styles.searchInput, { color: theme.foreground }]}
            autoFocus
          />
          {searchQuery ? (
            <Pressable onPress={() => setSearchQuery("")} hitSlop={8}>
              <X size={14} color={theme.mutedForeground} />
            </Pressable>
          ) : null}
        </GlassSurface>
      )}
    </View>
  );

  const dockBottom = Math.max(insets.bottom - 4, 10) + 68;

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={["top"]}>
        {/* Top Header */}
        <View style={styles.topHeader}>
          <View style={styles.brandRow}>
            <CadenceMark size={26} color={theme.foreground} />
            <ThemedText style={styles.brandTitle}>Cadence</ThemedText>
          </View>
          <HeaderActions />
        </View>

        {/* Transcriptions Feed */}
        <FlatList
          data={filteredHistory}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={renderHeader}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: dockBottom + 96 },
          ]}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            filteredHistory.length === 0 && history.length > 0 ? (
              <View style={styles.emptyWrap}>
                <ThemedText
                  themeColor="mutedForeground"
                  style={styles.emptyText}
                >
                  No transcriptions matching "{searchQuery}".
                </ThemedText>
              </View>
            ) : history.length === 0 ? (
              <GlassSurface
                variant="card"
                borderRadius={Radius.xl}
                style={styles.emptyCard}
              >
                <Clock size={20} color={theme.mutedForeground} />
                <ThemedText style={styles.emptyTitle}>
                  No Transcriptions Yet
                </ThemedText>
                <ThemedText
                  themeColor="mutedForeground"
                  style={styles.emptyHint}
                >
                  Tap or hold the glass microphone bar below to speak. Your
                  dictated text will appear here automatically.
                </ThemedText>
              </GlassSurface>
            ) : undefined
          }
          renderItem={({ item }) => {
            const isCopied = copiedId === item.id;
            return (
              <GlassSurface
                variant="card"
                borderRadius={Radius.xl}
                style={styles.entryCard}
              >
                <View style={styles.entryHeader}>
                  <ThemedText
                    themeColor="mutedForeground"
                    style={styles.entryMeta}
                  >
                    {dateGroup(item.createdAt)} · {formatClock(item.createdAt)}{" "}
                    · {formatSeconds(item.durationMs)}
                  </ThemedText>
                  <View style={styles.entryActions}>
                    <Pressable
                      onPress={() => copyEntry(item)}
                      hitSlop={8}
                      style={[
                        styles.entryActionBtn,
                        { borderColor: theme.border },
                      ]}
                    >
                      {isCopied ? (
                        <Check size={13} color={theme.primary} />
                      ) : (
                        <Copy size={13} color={theme.mutedForeground} />
                      )}
                    </Pressable>
                    <Pressable
                      onPress={() => shareEntry(item)}
                      hitSlop={8}
                      style={[
                        styles.entryActionBtn,
                        { borderColor: theme.border },
                      ]}
                    >
                      <Share2 size={13} color={theme.mutedForeground} />
                    </Pressable>
                    <Pressable
                      onPress={() => deleteEntry(item.id)}
                      hitSlop={8}
                      style={[
                        styles.entryActionBtn,
                        { borderColor: theme.border },
                      ]}
                    >
                      <Trash2 size={13} color={theme.destructive} />
                    </Pressable>
                  </View>
                </View>

                <ThemedText style={styles.entryText}>{item.text}</ThemedText>
              </GlassSurface>
            );
          }}
        />

        {/* Floating Liquid Glass Dictation Mini-Dock above Bottom Nav */}
        <View
          style={[styles.dockWrap, { bottom: dockBottom }]}
          pointerEvents="box-none"
        >
          <GlassSurface
            variant={micState === "recording" ? "activePill" : "floating"}
            borderRadius={32}
            style={styles.dockCapsule}
          >
            <View style={styles.dockLeft}>
              <GlassSurface
                variant="pill"
                borderRadius={21}
                style={styles.dockMarkWrap}
              >
                <CadenceMark
                  size={20}
                  color={
                    micState === "recording" ? theme.primary : theme.foreground
                  }
                />
              </GlassSurface>

              {micState === "recording" ? (
                <View style={styles.dockWaveWrap}>
                  <Waveform
                    inline
                    level={level}
                    active={micState === "recording"}
                  />
                </View>
              ) : (
                <View style={styles.dockTextCol}>
                  <ThemedText style={styles.dockTitle} numberOfLines={1}>
                    {micState === "finalizing"
                      ? "Polishing transcript…"
                      : "Tap or hold to dictate"}
                  </ThemedText>
                  <ThemedText
                    themeColor="mutedForeground"
                    style={styles.dockSubtitle}
                    numberOfLines={1}
                  >
                    {hasVoiceKey
                      ? `${provider.toUpperCase()} · ${voiceModel}`
                      : "Configure API key in Models"}
                  </ThemedText>
                </View>
              )}
            </View>

            <View style={styles.dockActions}>
              {micState === "recording" && (
                <Pressable
                  onPress={() => void cancel()}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel dictation"
                >
                  <GlassSurface
                    variant="pill"
                    borderRadius={20}
                    style={styles.dockSecondaryBtn}
                  >
                    <X size={16} color={theme.destructive} strokeWidth={2.4} />
                  </GlassSurface>
                </Pressable>
              )}

              <Pressable
                onPressIn={onPressIn}
                onPressOut={onPressOut}
                disabled={micState === "finalizing"}
                accessibilityRole="button"
                accessibilityLabel={
                  micState === "recording"
                    ? "Stop dictation"
                    : "Start dictation"
                }
                style={({ pressed }) => [
                  styles.dockMicOrb,
                  {
                    backgroundColor:
                      micState === "recording"
                        ? theme.destructive
                        : theme.primary,
                    opacity: pressed ? 0.85 : 1,
                    shadowColor:
                      micState === "recording"
                        ? theme.destructive
                        : theme.primary,
                  },
                ]}
              >
                {micState === "finalizing" ? (
                  <ActivityIndicator
                    size="small"
                    color={theme.primaryForeground}
                  />
                ) : micState === "recording" ? (
                  <Square
                    size={15}
                    color={theme.primaryForeground}
                    fill={theme.primaryForeground}
                  />
                ) : (
                  <Mic size={19} color={theme.primaryForeground} />
                )}
              </Pressable>
            </View>
          </GlassSurface>
        </View>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1 },
  topHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.one,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
  },
  brandTitle: {
    fontFamily: Fonts.serif,
    fontSize: 25,
    fontWeight: "600",
    letterSpacing: -0.4,
  },
  listContent: {
    paddingHorizontal: Spacing.four,
    gap: Spacing.two,
  },
  listHeader: {
    gap: Spacing.two,
    marginBottom: Spacing.one,
  },
  statusBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
  },
  guestBannerText: {
    fontFamily: Fonts.sansMedium,
    fontSize: 12.5,
    flex: 1,
  },
  guestBannerAction: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 12.5,
    marginLeft: Spacing.two,
  },
  liveCardWrap: {
    paddingHorizontal: Spacing.three,
    marginVertical: Spacing.one,
  },
  sectionRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    marginTop: Spacing.two,
    paddingBottom: Spacing.one,
  },
  sectionTitle: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 17,
  },
  sectionSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  sectionActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  historyLinkBtn: {
    height: 32,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  historyLinkText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 12,
  },
  searchBtn: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.three,
    height: 42,
    gap: Spacing.two,
    marginVertical: Spacing.one,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    fontFamily: Fonts.sans,
  },
  entryCard: {
    padding: Spacing.three + 2,
    gap: Spacing.one + 2,
    marginVertical: 4,
  },
  entryHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  entryMeta: {
    fontFamily: Fonts.mono,
    fontSize: 10.5,
    letterSpacing: 0.5,
  },
  entryActions: {
    flexDirection: "row",
    gap: Spacing.one,
  },
  entryActionBtn: {
    width: 26,
    height: 26,
    borderRadius: Radius.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  entryText: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 21,
  },
  emptyCard: {
    padding: Spacing.five,
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  emptyTitle: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 16,
  },
  emptyHint: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
    maxWidth: 280,
  },
  emptyWrap: {
    paddingVertical: Spacing.four,
    alignItems: "center",
  },
  emptyText: {
    fontSize: 13,
  },
  dockWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    paddingHorizontal: Spacing.four,
  },
  dockCapsule: {
    height: 62,
    paddingLeft: 10,
    paddingRight: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  dockLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  dockMarkWrap: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
  },
  dockTextCol: {
    flex: 1,
    gap: 1,
  },
  dockTitle: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 14,
  },
  dockSubtitle: {
    fontFamily: Fonts.mono,
    fontSize: 10.5,
  },
  dockWaveWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  dockActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  dockSecondaryBtn: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
  },
  dockMicOrb: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    shadowOpacity: 0.4,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
});
