import { Stack, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { activeProfile } from "#web/core/store";
import { color, font, PAD } from "@/theme";
import { useStore } from "./hooks";
import { Gel, RoundButton, T } from "./ui";

/** Keeps a bar's buttons clear of the clock and camera, which sit at the side on some phones. */
function useEdges(start = PAD) {
  const { top, left, right } = useSafeAreaInsets();
  return { paddingTop: top + 6, paddingLeft: Math.max(left, start), paddingRight: Math.max(right, PAD) };
}

/** The bar at the top of the tabs: the name of the page, search, and who's watching. */
export function TopBar({ title, over }: { title?: string; /** Lies on the picture instead of above it. */ over?: boolean }) {
  const router = useRouter();
  const edges = useEdges();
  const profile = useStore(activeProfile);
  if (Platform.OS === "ios") return null;
  return (
    <View style={[styles.bar, edges, over && styles.over]}>
      {title ? <T kind="title" accessibilityRole="header" numberOfLines={1} style={styles.flex}>{title}</T> : <T style={[styles.brand, styles.flex]}>STRELUXE</T>}
      <RoundButton plain icon="search" label="Search" onPress={() => router.push("/search")} />
      <Pressable accessibilityRole="button" accessibilityLabel={`${profile.name}, settings`} hitSlop={8} onPress={() => router.push("/settings")}>
        <Gel profile={profile} size={32} />
      </Pressable>
    </View>
  );
}

/** The bar of a page that was opened from another. */
export function BackBar({ title, children, over }: { title?: string; children?: ReactNode; over?: boolean }) {
  const router = useRouter();
  const edges = useEdges(6);
  if (Platform.OS === "ios") return <Stack.Title>{title ?? ""}</Stack.Title>;
  return (
    <View style={[styles.bar, edges, over && styles.over]}>
      <RoundButton plain icon="back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
      {title ? <T kind="heading" accessibilityRole="header" numberOfLines={1} style={styles.flex}>{title}</T> : !children && <View style={styles.flex} />}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", gap: 6, paddingBottom: 6 },
  over: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 2 },
  flex: { flex: 1 },
  brand: { color: color.red, fontFamily: font.narrow, fontSize: 26, lineHeight: 32, letterSpacing: 0.4 },
});
