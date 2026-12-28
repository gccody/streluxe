import { Image } from "expo-image";
import { StyleSheet, Text, View } from "react-native";
import type { TitleDetail, TitleSummary } from "#shared/types";
import { imgUrl, mediaLabel, plural, runtimeText } from "#web/components/ui";
import { matcher, rankOf } from "#web/core/catalog";
import { inList, rate, ratingOf, toggleList, type Rating } from "#web/core/store";
import { color, font } from "@/theme";
import { useStore } from "./hooks";
import { Button, Icon, RoundButton, T, TopTen, type IconName } from "./ui";

/** A title in its own logo, or set like poster lettering. */
export function TitleArt({ item, center }: { item: TitleSummary; center?: boolean }) {
  if (item.logoPath) {
    return (
      <Image
        source={imgUrl(item.logoPath, "w500")} accessibilityLabel={item.title} accessibilityRole="header"
        style={styles.logo} contentFit="contain" contentPosition={center ? "bottom" : "bottom left"} transition={200}
      />
    );
  }
  const size = item.title.length > 26 ? 32 : item.title.length > 14 ? 40 : 50;
  return (
    <Text
      accessibilityRole="header" maxFontSizeMultiplier={1.2}
      style={[styles.lettering, { fontSize: size, lineHeight: size }, center && styles.center]}
    >
      {item.title}
    </Text>
  );
}

export function Metadata({ item, detail, center }: { item: TitleSummary; detail?: TitleDetail | null; center?: boolean }) {
  const rank = rankOf(item.mediaType, item.id);
  const match = useStore(() => matcher()(item));
  const length = !detail ? "" : detail.mediaType === "tv"
    ? detail.numberOfSeasons ? plural(detail.numberOfSeasons, "season") : ""
    : detail.runtime ? runtimeText(detail.runtime) : "";
  return (
    <View style={[styles.meta, center && styles.metaCenter]}>
      {rank && <View style={styles.inline}><TopTen /><T kind="small" tint={color.white}>No. {rank}</T></View>}
      {match !== null && <T kind="small" tint={color.green} style={styles.strong}>{match}% match</T>}
      {item.voteAverage > 0 && (
        <View style={styles.inline} accessible accessibilityLabel={`Rated ${item.voteAverage.toFixed(1)}`}>
          <Icon name="star" /><T kind="small" tint={color.white} style={styles.strong}>{item.voteAverage.toFixed(1)}</T>
        </View>
      )}
      {item.year && <T kind="small" tint={color.soft}>{item.year}</T>}
      <T kind="small" tint={color.soft}>{length || mediaLabel(item.mediaType)}</T>
    </View>
  );
}

export function ListButton({ item, long }: { item: TitleSummary; long?: boolean }) {
  const saved = useStore(() => inList(item.mediaType, item.id));
  const label = saved ? "Remove from My List" : "Add to My List";
  const icon = saved ? "check" : "plus";
  return long
    ? <Button label="My List" icon={icon} onPress={() => toggleList(item)} />
    : <RoundButton icon={icon} label={label} active={saved} onPress={() => toggleList(item)} />;
}

const RATINGS: [Rating, string, IconName, IconName][] = [
  ["down", "Not for me", "thumbDown", "thumbDownFilled"],
  ["up", "I like this", "thumbUp", "thumbUpFilled"],
  ["love", "Love this", "heart", "heartFilled"],
];
export function Ratings({ item }: { item: TitleSummary }) {
  const rating = useStore(() => ratingOf(item.mediaType, item.id));
  return RATINGS.map(([value, label, icon, filled]) => (
    <RoundButton
      key={value} label={label} active={rating === value} icon={rating === value ? filled : icon}
      onPress={() => rate(item, rating === value ? null : value)}
    />
  ));
}

const styles = StyleSheet.create({
  logo: { width: "82%", maxWidth: 380, height: 104 },
  lettering: { color: color.white, fontFamily: font.narrow, letterSpacing: -0.8, textTransform: "uppercase" },
  center: { textAlign: "center" },
  meta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 12, rowGap: 4 },
  metaCenter: { justifyContent: "center" },
  inline: { flexDirection: "row", alignItems: "center", gap: 5 },
  strong: { fontFamily: font.semibold },
});
