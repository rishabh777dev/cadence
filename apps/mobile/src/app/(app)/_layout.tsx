import { Stack } from "expo-router";

import { FloatingCircleBubble } from "@/components/floating-circle-bubble";

/**
 * Authenticated area. A Stack hosts the bottom-tab group `(tabs)` plus the
 * pushed pages (settings, profile, keyboard setup, dictate). Because these
 * pages are pushed on top of the whole tab group, Back returns to whichever
 * tab was active — not always Home.
 */
export default function AppLayout() {
  return (
    <>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="settings" />
        <Stack.Screen name="profile" />
        <Stack.Screen name="keyboard-setup" />
        <Stack.Screen name="agent" />
        <Stack.Screen
          name="dictate"
          options={{
            presentation: "fullScreenModal",
          }}
        />
      </Stack>
      <FloatingCircleBubble />
    </>
  );
}
