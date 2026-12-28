import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import type { ReactNode } from "react";
import {
  ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type TextProps, type ViewStyle,
} from "react-native";
import Svg, { Path, Text as SvgText } from "react-native-svg";
import type { TitleSummary } from "#shared/types";
import { shapes } from "#web/components/icons";
import { imgUrl } from "#web/components/ui";
import type { Profile } from "#web/core/store";
import { artColors, color, font, gels, PAD, RADIUS } from "@/theme";

export type IconName = keyof typeof shapes;

const glass = isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

/** Keep the hit target and accessibility on the button, with UIKit drawing its background. */
export function GlassBackground({ radius }: { radius: number }) {
  return glass ? <GlassView pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius }]} /> : null;
}

export function Icon({ name, size, tint = color.white }: { name: IconName; size?: number; tint?: string }) {
  const { path, size: natural } = shapes[name];
  return (
    <Svg viewBox="0 0 24 24" width={size ?? natural} height={size ?? natural}>
      <Path fill={tint} fillRule="evenodd" d={path} />
      {(name === "back10" || name === "forward10") && (
        <SvgText x="12" y="16.1" fill={tint} fontSize="7.6" fontWeight="800" textAnchor="middle">
          10
        </SvgText>
      )}
    </Svg>
  );
}

type Kind = "body" | "small" | "label" | "heading" | "title";
export function T({ kind = "body", tint, style, ...rest }: TextProps & { kind?: Kind; tint?: string }) {
  return <Text {...rest} maxFontSizeMultiplier={1.6} style={[text[kind], tint ? { color: tint } : null, style]} />;
}
const text = StyleSheet.create({
  body: { color: color.soft, fontFamily: font.regular, fontSize: 15, lineHeight: 22 },
  small: { color: color.muted, fontFamily: font.regular, fontSize: 13, lineHeight: 18 },
  label: { color: color.white, fontFamily: font.semibold, fontSize: 15, lineHeight: 20 },
  heading: { color: color.white, fontFamily: font.extrabold, fontSize: 19, lineHeight: 24 },
  title: { color: color.white, fontFamily: font.extrabold, fontSize: 28, lineHeight: 34 },
});

interface ButtonProps {
  label: string;
  icon?: IconName;
  kind?: "primary" | "secondary" | "danger";
  small?: boolean;
  busy?: boolean;
  disabled?: boolean;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}
export function Button({ label, icon, kind = "secondary", small, busy, disabled, onPress, style }: ButtonProps) {
  const ink = kind === "primary" ? color.black : color.white;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button, small && styles.small, !(glass && kind === "secondary") && styles[kind],
        (disabled || busy) && styles.disabled, pressed && styles.pressed, style,
      ]}
    >
      {kind === "secondary" && <GlassBackground radius={small ? 20 : 23} />}
      {busy ? <ActivityIndicator color={ink} /> : icon && <Icon name={icon} tint={ink} />}
      <T kind="label" tint={ink} numberOfLines={1} style={styles.buttonLabel}>{label}</T>
    </Pressable>
  );
}

export function RoundButton({ icon, label, active, plain, onPress }: {
  icon: IconName; label: string; active?: boolean; plain?: boolean; onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [styles.round, (plain || glass) && styles.plain, pressed && styles.pressed]}
    >
      {!plain && <GlassBackground radius={22} />}
      <Icon name={icon} />
    </Pressable>
  );
}

export function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      hitSlop={{ top: 4, bottom: 4 }}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, active && styles.chipActive, pressed && styles.pressed]}
    >
      <T kind="small" tint={active ? color.black : color.white}>{label}</T>
    </Pressable>
  );
}

/** Artwork, over a colour of its own until it's there. */
export function Art({ item, path, size, style, title, children }: {
  item: Pick<TitleSummary, "title" | "id">;
  path: string | null | undefined;
  size: string;
  style?: StyleProp<ViewStyle>;
  /** Written on it when there's no picture. */
  title?: boolean;
  children?: ReactNode;
}) {
  return (
    <LinearGradient colors={artColors(item)} start={{ x: 0.3, y: 0 }} end={{ x: 0.7, y: 1 }} style={[styles.art, style]}>
      {title && !path && <Text style={styles.fallback} maxFontSizeMultiplier={1.2}>{item.title}</Text>}
      {path && (
        <Image source={imgUrl(path, size)} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top" transition={250} />
      )}
      {children}
    </LinearGradient>
  );
}

export function Progress({ point }: { point: { position: number; duration: number } | null }) {
  if (!point?.duration || point.position <= 0) return null;
  const share = Math.min(1, Math.max(0.02, point.position / point.duration));
  return (
    <View style={styles.progress}>
      <View style={[styles.progressBar, { width: `${share * 100}%` }]} />
    </View>
  );
}

export function TopTen() {
  return (
    <View style={styles.topTen}>
      <Text allowFontScaling={false} style={styles.topTenWord}>TOP</Text>
      <Text allowFontScaling={false} style={styles.topTenNumber}>10</Text>
    </View>
  );
}

export function Gel({ profile, size }: { profile: Pick<Profile, "name" | "gel">; size: number }) {
  const { light, base, dark, ink } = gels[profile.gel];
  return (
    <LinearGradient colors={[light, base, dark]} locations={[0, 0.5, 1]} style={[styles.gel, { width: size, height: size }]}>
      <Text allowFontScaling={false} style={{ color: ink, fontFamily: font.narrow, fontSize: size * 0.62, lineHeight: size * 0.8 }}>
        {Array.from(profile.name.trim())[0]?.toUpperCase() ?? "?"}
      </Text>
    </LinearGradient>
  );
}

export function Empty({ title, text: body, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <View style={styles.empty}>
      <T kind="heading" style={styles.centered}>{title}</T>
      <T style={styles.centered}>{body}</T>
      {children}
    </View>
  );
}

export function Loading() {
  return (
    <View style={styles.empty} accessibilityLabel="Loading">
      <ActivityIndicator color={color.white} size="large" />
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 46, paddingHorizontal: 22,
    borderRadius: glass ? 23 : RADIUS,
  },
  buttonLabel: { flexShrink: 1 },
  small: { minHeight: 40, paddingHorizontal: 16 },
  primary: { backgroundColor: color.white },
  secondary: { backgroundColor: color.button },
  danger: { backgroundColor: color.red },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.7 },
  round: {
    width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22, borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.5)",
  },
  plain: { borderWidth: 0 },
  chip: {
    minHeight: 36, justifyContent: "center", paddingHorizontal: 15, borderRadius: 18, borderWidth: 1,
    borderColor: "rgba(255,255,255,0.3)",
  },
  chipActive: { backgroundColor: color.white, borderColor: color.white },
  art: { overflow: "hidden", borderRadius: RADIUS, justifyContent: "flex-end" },
  fallback: { color: color.white, fontFamily: font.narrow, fontSize: 19, lineHeight: 21, padding: 10 },
  progress: { height: 4, borderRadius: 2, overflow: "hidden", backgroundColor: "rgba(255,255,255,0.3)" },
  progressBar: { height: 4, backgroundColor: color.red },
  topTen: { alignItems: "center", minWidth: 22, paddingHorizontal: 3, paddingVertical: 2, borderRadius: 2, backgroundColor: color.red },
  topTenWord: { color: color.white, fontFamily: font.extrabold, fontSize: 7, lineHeight: 9 },
  topTenNumber: { color: color.white, fontFamily: font.narrow, fontSize: 14, lineHeight: 14 },
  gel: { alignItems: "center", justifyContent: "center", borderRadius: RADIUS },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: PAD * 2, minHeight: 240 },
  centered: { textAlign: "center" },
});
