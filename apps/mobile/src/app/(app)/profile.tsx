import { useRouter } from "expo-router";
import { LogIn, LogOut } from "lucide-react-native";
import { Alert, Image, Pressable, StyleSheet, View } from "react-native";

import { CadenceMark } from "@/components/cadence-mark";
import { Card, SettingsScreenScaffold } from "@/components/settings-ui";
import { ThemedText } from "@/components/themed-text";
import { Fonts, Radius, Spacing } from "@/constants/theme";
import { useAuth } from "@/hooks/use-auth";
import { useTheme } from "@/hooks/use-theme";
import { initialsFor } from "@/lib/initials";

export default function ProfileScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { user, signedIn, signOut } = useAuth();

  return (
    <SettingsScreenScaffold title="Profile">
      {/* Account */}
      <Card>
        <View style={styles.accountHeader}>
          {signedIn && user?.image ? (
            <Image
              source={{ uri: user.image }}
              style={styles.avatarImage}
              accessibilityIgnoresInvertColors
            />
          ) : (
            <View style={[styles.avatar, { backgroundColor: theme.accent }]}>
              {signedIn && user ? (
                <ThemedText
                  style={[styles.avatarText, { color: theme.accentForeground }]}
                >
                  {initialsFor(user)}
                </ThemedText>
              ) : (
                <CadenceMark size={20} color={theme.accentForeground} />
              )}
            </View>
          )}
          <View style={styles.accountInfo}>
            <ThemedText style={styles.accountName} numberOfLines={1}>
              {signedIn ? (user?.name ?? "Signed in") : "Guest Account"}
            </ThemedText>
            <ThemedText
              themeColor="mutedForeground"
              style={styles.accountEmail}
              numberOfLines={1}
            >
              {signedIn
                ? (user?.email ?? "")
                : "Local storage active (sign-in optional)"}
            </ThemedText>
          </View>
        </View>

        <View style={[styles.divider, { backgroundColor: theme.border }]} />

        <View style={styles.inlineRow}>
          <ThemedText themeColor="mutedForeground" style={styles.rowLabel}>
            {signedIn ? "Cloud Sync" : "Data Storage"}
          </ThemedText>
          <ThemedText style={styles.rowValue}>
            {signedIn ? "Supabase (Synced)" : "Local App Data"}
          </ThemedText>
        </View>
      </Card>

      {/* Action button */}
      {signedIn ? (
        <Pressable
          onPress={() => {
            void signOut()
              .then(() => router.replace("/(app)/(tabs)"))
              .catch(() =>
                Alert.alert(
                  "Still signed in",
                  "Check your connection and try signing out again.",
                ),
              );
          }}
          style={({ pressed }) => [
            styles.signOutCard,
            {
              backgroundColor: pressed
                ? theme.destructiveTintPressed
                : theme.destructiveTint,
            },
          ]}
        >
          <LogOut color={theme.destructive} size={18} />
          <ThemedText
            style={[styles.signOutText, { color: theme.destructive }]}
          >
            Sign out
          </ThemedText>
        </Pressable>
      ) : (
        <View style={styles.guestActions}>
          <Pressable
            onPress={() => router.push("/sign-in")}
            style={({ pressed }) => [
              styles.signInCard,
              {
                backgroundColor: theme.primary,
                opacity: pressed ? 0.9 : 1,
              },
            ]}
          >
            <LogIn color={theme.primaryForeground} size={18} />
            <ThemedText
              style={[styles.signInText, { color: theme.primaryForeground }]}
            >
              Sign In or Create Account (Optional)
            </ThemedText>
          </Pressable>
        </View>
      )}
    </SettingsScreenScaffold>
  );
}

const styles = StyleSheet.create({
  divider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: -Spacing.three,
  },
  accountHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: Radius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarImage: {
    width: 48,
    height: 48,
    borderRadius: Radius.full,
  },
  avatarText: { fontFamily: Fonts.sansSemiBold, fontSize: 17 },
  accountInfo: { flex: 1 },
  accountName: { fontFamily: Fonts.serif, fontSize: 22, lineHeight: 24 },
  accountEmail: { fontSize: 13, marginTop: 3 },
  inlineRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  rowLabel: { fontFamily: Fonts.sans, fontSize: 15 },
  rowValue: { fontFamily: Fonts.sansMedium, fontSize: 15 },
  signOutCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.two,
    height: 52,
    borderRadius: Radius.xl,
    marginTop: Spacing.two,
  },
  signOutText: { fontFamily: Fonts.sansMedium, fontSize: 15 },
  guestActions: {
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  signInCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.two,
    height: 52,
    borderRadius: Radius.xl,
  },
  signInText: { fontFamily: Fonts.sansSemiBold, fontSize: 15 },
  leaveGuestCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    height: 48,
    borderRadius: Radius.xl,
    borderWidth: 1,
  },
  leaveGuestText: { fontFamily: Fonts.sansMedium, fontSize: 14 },
});
