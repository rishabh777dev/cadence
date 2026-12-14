import { ExternalLink, KeyRound, Zap } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from "react-native";

import {
  Card,
  SectionTitle,
  SettingsScreenScaffold,
} from "@/components/settings-ui";
import { SigmaRepelMark } from "@/components/sigma-repel";
import { ThemedText } from "@/components/themed-text";
import { Fonts, Radius, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import {
  type ComposioAccount,
  getComposioApiKey,
  searchComposioWorkspace,
  setComposioApiKey,
  verifyComposioConnection,
} from "@/lib/composio";

export default function ComposioSettingsScreen() {
  const theme = useTheme();

  const [apiKey, setApiKey] = useState("");
  const [loading, setLoading] = useState(false);
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState<"idle" | "connected" | "error">("idle");
  const [accounts, setAccounts] = useState<ComposioAccount[]>([]);
  const [testResult, setTestResult] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const stored = await getComposioApiKey();
      if (stored) {
        setApiKey(stored);
        setLoading(true);
        const res = await verifyComposioConnection(stored);
        setLoading(false);
        if (res.success) {
          setStatus("connected");
          setAccounts(res.accounts);
        } else {
          setStatus("error");
        }
      }
    })();
  }, []);

  const handleSaveAndVerify = useCallback(async () => {
    if (!apiKey.trim()) {
      await setComposioApiKey("");
      setStatus("idle");
      setAccounts([]);
      Alert.alert("Cleared", "Composio API key removed.");
      return;
    }

    setLoading(true);
    await setComposioApiKey(apiKey.trim());
    const res = await verifyComposioConnection(apiKey.trim());
    setLoading(false);

    if (res.success) {
      setStatus("connected");
      setAccounts(res.accounts);
      Alert.alert(
        "Connected to Composio!",
        `Found ${res.accounts.length} connected account(s). Your agentic keyboard can now access these tools.`,
      );
    } else {
      setStatus("error");
      Alert.alert(
        "Connection Failed",
        res.error || "Could not connect to Composio.",
      );
    }
  }, [apiKey]);

  const handleQuickTest = useCallback(async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const entities = await searchComposioWorkspace({
        prompt:
          "Reply to this conversation. Please attach my Notion page about domain buying and schedule a meeting Thursday.",
        conversationContext:
          "Hey, what are our next steps after buying the domain, and when can we jump on a call?",
      });
      setTesting(false);
      setTestResult(
        `✓ Retrieved ${entities.length} items:\n` +
          entities
            .map(
              (e) =>
                `• [${e.app.toUpperCase()}] ${e.title} -> ${e.url || e.details}`,
            )
            .join("\n"),
      );
    } catch (err) {
      setTesting(false);
      setTestResult(
        `Error: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }, []);

  return (
    <SettingsScreenScaffold
      title="Composio Integrations"
      subtitle="Connect Notion, Google Calendar, Slack, and 250+ tools via Composio so your Cadence Agentic Keyboard can retrieve links, verify schedules, and draft smart contextual replies directly in any app."
    >
      {/* Status Hero Card */}
      <Card
        style={[
          styles.statusCard,
          {
            borderColor:
              status === "connected"
                ? `${theme.primary}50`
                : status === "error"
                  ? `${theme.destructive}50`
                  : theme.border,
          },
        ]}
      >
        <View style={styles.statusRow}>
          <SigmaRepelMark
            size={28}
            color={
              status === "connected" ? theme.primary : theme.mutedForeground
            }
            repelLevel={status === "connected" ? 0.8 : 0.2}
          />
          <View style={styles.statusMeta}>
            <ThemedText style={styles.statusTitle}>
              {status === "connected"
                ? "Agent Tools Active"
                : status === "error"
                  ? "Connection Error"
                  : "Composio Standby"}
            </ThemedText>
            <ThemedText
              themeColor="mutedForeground"
              style={styles.statusSubtitle}
            >
              {status === "connected"
                ? `${accounts.length} connected app(s) ready for Agentic Keyboard`
                : "Enter your Composio API key to connect Notion & Calendar"}
            </ThemedText>
          </View>
          {loading && <ActivityIndicator color={theme.primary} size="small" />}
        </View>
      </Card>

      {/* API Key Input */}
      <Card>
        <SectionTitle icon={KeyRound} title="Composio API Key" />
        <ThemedText themeColor="mutedForeground" style={styles.fieldDesc}>
          Get your free API key from the Composio Dashboard (app.composio.dev).
        </ThemedText>
        <View
          style={[
            styles.inputContainer,
            { backgroundColor: theme.secondary, borderColor: theme.border },
          ]}
        >
          <TextInput
            value={apiKey}
            onChangeText={setApiKey}
            placeholder="cmp_live_..."
            placeholderTextColor={theme.mutedForeground}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            style={[styles.input, { color: theme.foreground }]}
          />
        </View>

        <View style={styles.actionRow}>
          <Pressable
            onPress={handleSaveAndVerify}
            disabled={loading}
            style={[styles.primaryBtn, { backgroundColor: theme.primary }]}
          >
            {loading ? (
              <ActivityIndicator color={theme.primaryForeground} size="small" />
            ) : (
              <ThemedText
                style={[styles.btnText, { color: theme.primaryForeground }]}
              >
                {apiKey ? "Save & Verify Key" : "Clear Key"}
              </ThemedText>
            )}
          </Pressable>

          <Pressable
            onPress={() => Linking.openURL("https://app.composio.dev")}
            style={[styles.secondaryBtn, { borderColor: theme.border }]}
          >
            <ThemedText themeColor="foreground" style={styles.secondaryBtnText}>
              Open Dashboard
            </ThemedText>
            <ExternalLink size={14} color={theme.mutedForeground} />
          </Pressable>
        </View>
      </Card>

      {/* Connected Apps & Tool Preview */}
      <Card>
        <SectionTitle icon={Zap} title="Agent Integrations" />
        <ThemedText themeColor="mutedForeground" style={styles.fieldDesc}>
          Tools connected to your Composio account are automatically accessible
          by the Cadence Agentic Keyboard.
        </ThemedText>

        <View style={styles.appsList}>
          <AppRow
            name="Notion"
            desc="Search pages, retrieve checklists, grab doc links"
            active={accounts.some((a) => a.appUniqueId.includes("notion"))}
            themeColor={theme.primary}
          />
          <AppRow
            name="Google Calendar"
            desc="Find free slots, check availability, share schedules"
            active={accounts.some((a) => a.appUniqueId.includes("calendar"))}
            themeColor={theme.primary}
          />
          <AppRow
            name="Slack"
            desc="Pull team threads, search project channels"
            active={accounts.some((a) => a.appUniqueId.includes("slack"))}
            themeColor={theme.primary}
          />
          <AppRow
            name="GitHub & Linear"
            desc="Reference PRs, check issue statuses"
            active={accounts.some(
              (a) =>
                a.appUniqueId.includes("github") ||
                a.appUniqueId.includes("linear"),
            )}
            themeColor={theme.primary}
          />
        </View>

        {/* Quick Simulator / Verification */}
        <Pressable
          onPress={handleQuickTest}
          disabled={testing}
          style={[
            styles.testBtn,
            { backgroundColor: theme.secondary, borderColor: theme.border },
          ]}
        >
          <SigmaRepelMark size={16} color={theme.primary} />
          <ThemedText style={[styles.testBtnText, { color: theme.foreground }]}>
            {testing
              ? "Executing Composio Tools..."
              : "Test Notion & Calendar Retrieval"}
          </ThemedText>
        </Pressable>

        {testResult && (
          <View
            style={[
              styles.testResultBox,
              {
                backgroundColor: `${theme.primary}0D`,
                borderColor: `${theme.primary}26`,
              },
            ]}
          >
            <ThemedText style={styles.testResultText}>{testResult}</ThemedText>
          </View>
        )}
      </Card>
    </SettingsScreenScaffold>
  );
}

function AppRow({
  name,
  desc,
  active,
  themeColor,
}: {
  name: string;
  desc: string;
  active: boolean;
  themeColor: string;
}) {
  return (
    <View style={styles.appRow}>
      <View style={styles.appInfo}>
        <ThemedText style={styles.appName}>{name}</ThemedText>
        <ThemedText themeColor="mutedForeground" style={styles.appDesc}>
          {desc}
        </ThemedText>
      </View>
      <View
        style={[
          styles.badge,
          {
            backgroundColor: active
              ? `${themeColor}20`
              : "rgba(150,150,150,0.15)",
          },
        ]}
      >
        <ThemedText
          style={[styles.badgeText, { color: active ? themeColor : "#888888" }]}
        >
          {active ? "READY" : "CONNECT"}
        </ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  statusCard: {
    borderWidth: 1,
    padding: Spacing.three,
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
  },
  statusMeta: {
    flex: 1,
  },
  statusTitle: {
    fontFamily: Fonts.mono,
    fontSize: 14,
    fontWeight: "600",
    letterSpacing: 0.5,
  },
  statusSubtitle: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  fieldDesc: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: Spacing.two,
  },
  inputContainer: {
    borderRadius: Radius.md,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
    marginBottom: Spacing.three,
  },
  input: {
    fontFamily: Fonts.mono,
    fontSize: 14,
    padding: 0,
  },
  actionRow: {
    flexDirection: "row",
    gap: Spacing.two,
    alignItems: "center",
  },
  primaryBtn: {
    flex: 1,
    borderRadius: Radius.md,
    paddingVertical: Spacing.two + 4,
    alignItems: "center",
    justifyContent: "center",
  },
  btnText: {
    fontFamily: Fonts.mono,
    fontSize: 13,
    fontWeight: "600",
  },
  secondaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: Radius.md,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 4,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: "500",
  },
  appsList: {
    gap: Spacing.two,
    marginVertical: Spacing.two,
  },
  appRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(150,150,150,0.15)",
  },
  appInfo: {
    flex: 1,
    paddingRight: Spacing.two,
  },
  appName: {
    fontSize: 14,
    fontWeight: "600",
  },
  appDesc: {
    fontSize: 11,
    lineHeight: 15,
    marginTop: 2,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.full,
  },
  badgeText: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: "600",
    letterSpacing: 0.5,
  },
  testBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingVertical: Spacing.two + 2,
    marginTop: Spacing.two,
  },
  testBtnText: {
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: "600",
  },
  testResultBox: {
    borderRadius: Radius.md,
    borderWidth: 1,
    padding: Spacing.three,
    marginTop: Spacing.two,
  },
  testResultText: {
    fontFamily: Fonts.mono,
    fontSize: 12,
    lineHeight: 18,
  },
});
