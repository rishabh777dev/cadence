/**
 * Liquid Glass Bottom Navigation Bar.
 *
 * Floating frosted pill matching Apple/Liquid Glass aesthetics:
 * the active destination expands into an inner luminous glass capsule
 * displaying icon + label while inactive tabs remain minimal icons.
 */

export interface FloatingTabBarProps {
  state: any;
  navigation?: any;
  navigateToTab?: (routeKey: string) => void;
  emitter?: any;
  descriptors?: any;
}

import {
  BookOpen,
  Home,
  type LucideIcon,
  Replace,
  Sigma,
  Sliders,
} from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { GlassSurface } from "@/components/glass";
import { ThemedText } from "@/components/themed-text";
import { Fonts, Radius, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

interface NavSpec {
  name: string;
  label: string;
  icon: LucideIcon;
}

const ITEMS: NavSpec[] = [
  { name: "index", label: "Home", icon: Home },
  { name: "magic-edit", label: "Edit", icon: Sigma },
  { name: "tone", label: "Tone", icon: Sliders },
  { name: "vocabulary", label: "Vocab", icon: BookOpen },
  { name: "dictionary", label: "Dict", icon: Replace },
];

function NavButton({
  spec,
  focused,
  onPress,
}: {
  spec: NavSpec;
  focused: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const Icon = spec.icon;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={focused ? { selected: true } : {}}
      accessibilityLabel={spec.label}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [
        focused ? styles.navButtonFocused : styles.navButton,
        pressed && { opacity: 0.75 },
      ]}
    >
      {focused ? (
        <GlassSurface
          variant="pill"
          borderRadius={Radius.full}
          style={styles.activePillInner}
        >
          <Icon color={theme.foreground} size={18} strokeWidth={2.3} />
          <ThemedText
            style={[styles.activeLabel, { color: theme.foreground }]}
            numberOfLines={1}
          >
            {spec.label}
          </ThemedText>
        </GlassSurface>
      ) : (
        <Icon color={theme.mutedForeground} size={21} strokeWidth={1.9} />
      )}
    </Pressable>
  );
}

export function FloatingTabBar({
  state,
  navigation,
  navigateToTab,
  emitter,
}: FloatingTabBarProps) {
  const insets = useSafeAreaInsets();
  const focusedName = state.routes[state.index]?.name;

  const go = (name: string) => {
    const target = state.routes.find(
      (r: { key: string; name: string }) => r.name === name,
    );
    if (!target) return;

    if (navigateToTab) {
      const event = emitter?.emit?.({
        type: "tabPress",
        target: target.key,
        canPreventDefault: true,
      });
      if (focusedName !== name && !event?.defaultPrevented) {
        navigateToTab(target.key);
      }
      return;
    }

    if (navigation?.emit) {
      const event = navigation.emit({
        type: "tabPress",
        target: target.key,
        canPreventDefault: true,
      });
      if (focusedName !== name && !event?.defaultPrevented) {
        navigation.navigate(name);
      }
    }
  };

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.wrap,
        {
          paddingBottom: Math.max(insets.bottom - 4, 10),
        },
      ]}
    >
      <GlassSurface variant="floating" borderRadius={30} style={styles.pill}>
        {ITEMS.map((spec) => (
          <NavButton
            key={spec.name}
            spec={spec}
            focused={focusedName === spec.name}
            onPress={() => go(spec.name)}
          />
        ))}
      </GlassSurface>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    paddingHorizontal: Spacing.four,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    width: "100%",
    height: 58,
    paddingHorizontal: 8,
  },
  navButton: {
    flex: 1,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  navButtonFocused: {
    flex: 1.45,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  activePillInner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 42,
    width: "100%",
    paddingHorizontal: 10,
  },
  activeLabel: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 12.5,
    letterSpacing: 0.1,
  },
});
