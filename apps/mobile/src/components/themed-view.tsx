import { StyleSheet, View, type ViewProps } from "react-native";

import { LiquidAmbientBackdrop } from "@/components/glass";
import type { ThemeColor } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

export type ThemedViewProps = ViewProps & {
  type?: ThemeColor;
  /** Disable ambient Liquid Glass backdrop on nested child views. */
  ambient?: boolean;
};

export function ThemedView({
  style,
  type,
  ambient = true,
  children,
  ...otherProps
}: ThemedViewProps) {
  const theme = useTheme();
  const useBackdrop = ambient && (!type || type === "background");

  return (
    <View
      style={[
        { backgroundColor: theme[type ?? "background"] },
        useBackdrop && styles.relative,
        style,
      ]}
      {...otherProps}
    >
      {useBackdrop && <LiquidAmbientBackdrop />}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  relative: {
    position: "relative",
  },
});
