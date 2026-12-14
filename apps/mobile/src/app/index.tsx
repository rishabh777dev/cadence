import { Redirect } from "expo-router";
import { ActivityIndicator } from "react-native";

import { ThemedView } from "@/components/themed-view";
import { useAuth } from "@/hooks/use-auth";
import { useTheme } from "@/hooks/use-theme";
import { useSettings } from "@/lib/settings";

export default function Index() {
  const theme = useTheme();
  const { loading } = useAuth();
  const { settings, ready } = useSettings();

  if (loading || !ready) {
    return (
      <ThemedView
        style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
      >
        <ActivityIndicator color={theme.primary} />
      </ThemedView>
    );
  }

  if (!settings.onboardingCompleted) {
    return <Redirect href="/onboarding" />;
  }

  return <Redirect href="/(app)/(tabs)" />;
}
