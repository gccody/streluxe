import { hueFor } from "#web/components/ui";
import type { Gel } from "#web/core/store";

/** The same tokens as the website (src/styles/base.css). */
export const color = {
  black: "#000",
  surface: "#181818",
  raised: "#242424",
  red: "#e50914",
  green: "#46d369",
  white: "#fff",
  soft: "#d2d2d2",
  muted: "#a3a3a3",
  line: "rgba(255,255,255,0.14)",
  wash: "rgba(255,255,255,0.08)",
  button: "rgba(128,128,128,0.42)",
};

export const font = {
  regular: "Archivo_400Regular",
  semibold: "Archivo_600SemiBold",
  extrabold: "Archivo_800ExtraBold",
  /** For numerals and titles without a logo, set like poster lettering. */
  narrow: "ArchivoNarrow_700Bold",
};

export const PAD = 16;
export const RADIUS = 4;

/** What stands in for artwork that is missing or on its way. */
export function artColors(item: { title: string; id: number }): [string, string] {
  const hue = hueFor(item.title + item.id);
  return [`hsl(${hue}, 38%, 26%)`, `hsl(${(hue + 30) % 360}, 42%, 9%)`];
}

/** The profile colours of the website, from oklch to what React Native reads. */
export const gels: Record<Gel, { light: string; base: string; dark: string; ink: string }> = {
  amber: { light: "#ffd492", base: "#fdaf3b", dark: "#b67a1c", ink: "#2f1c00" },
  fire: { light: "#ffa48c", base: "#fc613a", dark: "#b63f22", ink: "#320b02" },
  pink: { light: "#ffb0cf", base: "#f97bb0", dark: "#b3537b", ink: "#310f1e" },
  violet: { light: "#ceb0ff", base: "#ad7cf6", dark: "#7a55b1", ink: "#1e1130" },
  blue: { light: "#a8c9ff", base: "#5f9ffc", dark: "#4070b5", ink: "#0c1b31" },
  steel: { light: "#bfe9f3", base: "#93d7e6", dark: "#6798a4", ink: "#17272b" },
  moss: { light: "#b5e4a8", base: "#83cb70", dark: "#5b904d", ink: "#142510" },
};
