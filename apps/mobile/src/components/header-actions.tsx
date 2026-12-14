/**
 * Top-right Liquid Glass header actions shared across all tab screens:
 * circular frosted Settings gear and Profile avatar ring.
 */

import { useRouter } from "expo-router";
import { Settings } from "lucide-react-native";
import { Image, Pressable, StyleSheet, View } from "react-native";

import { GlassSurface } from "@/components/glass";
import { ThemedText } from "@/components/themed-text";
import { Fonts, Spacing } from "@/constants/theme";
import { useAuth } from "@/hooks/use-auth";
import { useTheme } from "@/hooks/use-theme";
import { initialsFor } from "@/lib/initials";

export function HeaderActions() {
  const theme = useTheme();
  const router = useRouter();
  const { user } = useAuth();

  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Settings"
        onPress={() => router.push("/(app)/settings")}
        hitSlop={10}
        style={({ pressed }) => [pressed && { opacity: 0.72 }]}
      >
        <GlassSurface
          variant="floating"
          borderRadius={19}
          style={styles.iconButton}
        >
          <Settings color={theme.foreground} size={17} />
        </GlassSurface>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Profile"
        onPress={() => router.push("/(app)/profile")}
        hitSlop={10}
        style={({ pressed }) => [pressed && { opacity: 0.72 }]}
      >
        <GlassSurface
          variant="floating"
          borderRadius={19}
          style={styles.iconButton}
        >
          {user?.image ? (
            <Image
              source={{ uri: user.image }}
              style={styles.avatarImage}
              accessibilityIgnoresInvertColors
            />
          ) : (
            <ThemedText
              style={[styles.avatarText, { color: theme.foreground }]}
            >
              {user ? initialsFor(user) : "?"}
            </ThemedText>
          )}
        </GlassSurface>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two + 2,
  },
  iconButton: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarImage: {
    width: 34,
    height: 34,
    borderRadius: 17,
  },
  avatarText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 13,
  },
});
