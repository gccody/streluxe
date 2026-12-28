import { useRouter } from "expo-router";
import { memo, useState } from "react";
import { FlatList, Platform, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Text as SvgText } from "react-native-svg";
import type { TitleSummary } from "#shared/types";
import { episodeCode, timeLeft } from "#web/components/ui";
import { rankOf, type PageRow } from "#web/core/catalog";
import { continueWatching, forgetProgress, resumePoint, titleKey, type ContinueItem } from "#web/core/store";
import { color, font, PAD } from "@/theme";
import { useStore } from "./hooks";
import { Art, Icon, Progress, RoundButton, T, TopTen } from "./ui";

const GAP = 8;
export const keyOf = (item: TitleSummary): string => titleKey(item.mediaType, item.id);

export const paths = {
  title: (item: Pick<TitleSummary, "mediaType" | "id">) => `/title/${item.mediaType}/${item.id}` as const,
  watch: (item: Pick<TitleSummary, "mediaType" | "id">, season?: number | null, episode?: number | null) =>
    item.mediaType === "tv"
      ? `/watch/tv/${item.id}?season=${season ?? 1}&episode=${episode ?? 1}`
      : `/watch/movie/${item.id}`,
};

export const Card = memo(function Card({ item, width, wide, badge = true }: {
  item: TitleSummary; width: number; wide?: boolean; badge?: boolean;
}) {
  const router = useRouter();
  const point = useStore(() => resumePoint(item.mediaType, item.id));
  const landscape = wide && !!item.backdropPath;
  const ranked = !landscape && badge && rankOf(item.mediaType, item.id) !== null;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={[item.title, item.year, ranked && "Top 10"].filter(Boolean).join(", ")}
      onPress={() => router.push(paths.title(item))}
      style={({ pressed }) => ({ width, opacity: pressed ? 0.7 : 1 })}
    >
      <Art
        item={item} title
        path={landscape ? item.backdropPath : item.posterPath}
        size={landscape ? "w780" : "w342"}
        style={{ width, aspectRatio: landscape ? 16 / 9 : 2 / 3 }}
      >
        {ranked && <View style={styles.badge}><TopTen /></View>}
        {!landscape && point && <View style={styles.progress}><Progress point={point} /></View>}
      </Art>
      {landscape && <T kind="small" tint={color.soft} numberOfLines={1} style={styles.caption}>{item.title}</T>}
    </Pressable>
  );
});

function ContinueCard({ entry, width }: { entry: ContinueItem; width: number }) {
  const router = useRouter();
  const { item, season, episode } = entry;
  const code = season !== null && episode !== null ? episodeCode(season, episode) : "";
  const left = entry.position > 0 && entry.duration > 0 ? timeLeft(entry) : "Up next";
  return (
    <View style={{ width }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[entry.position > 0 ? "Resume" : "Play", item.title, code, left].filter(Boolean).join(", ")}
        onPress={() => router.push(paths.watch(item, season, episode))}
        style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
      >
        <Art item={item} title path={item.backdropPath ?? item.posterPath} size="w780" style={{ width, aspectRatio: 16 / 9 }}>
          <View style={styles.play}><Icon name="play" size={28} /></View>
          <View style={styles.progress}><Progress point={entry} /></View>
        </Art>
      </Pressable>
      <View style={styles.continueRow}>
        <View style={styles.flex}>
          <T kind="small" tint={color.white} numberOfLines={1}>{item.title}</T>
          <T kind="small" numberOfLines={1}>{[code, left].filter(Boolean).join(" · ")}</T>
        </View>
        <RoundButton plain icon="info" label={`Details for ${item.title}`} onPress={() => router.push(paths.title(item))} />
        <RoundButton plain icon="close" label={`Remove ${item.title} from Continue Watching`} onPress={() => forgetProgress(item.mediaType, item.id)} />
      </View>
    </View>
  );
}

function Rank({ number, height }: { number: number; height: number }) {
  const width = number > 9 ? height * 0.66 : height * 0.42;
  return (
    <Svg width={width} height={height} accessibilityElementsHidden importantForAccessibility="no">
      <SvgText
        x={width} y={height - 4} textAnchor="end" fontFamily={font.narrow} fontSize={height * 0.98} letterSpacing={-height * 0.06}
        fill={color.black} stroke="#8c8c8c" strokeWidth={3}
      >
        {number}
      </SvgText>
    </Svg>
  );
}

export const Row = memo(function Row({ row }: { row: PageRow }) {
  const router = useRouter();
  const large = useWindowDimensions().width >= 700;
  const poster = large ? 148 : 112;
  const wide = large ? 280 : 220;
  const { left, right } = useSafeAreaInsets();
  const inset = { paddingLeft: left + PAD, paddingRight: right + PAD };
  const continues = useStore(() => (row.style === "continue" ? continueWatching() : []));
  const more = /^\/browse\/([\w-]+)$/.exec(row.href ?? "")?.[1];
  const heading = (
    <View style={[styles.head, inset]}>
      <T kind="heading" numberOfLines={1} style={styles.shrink}>{row.title}</T>
      {more && <Icon name="chevronRight" size={22} tint={color.muted} />}
    </View>
  );
  return (
    <View style={styles.row}>
      {more ? (
        <Pressable accessibilityRole="link" accessibilityLabel={`${row.title}, see all`} onPress={() => router.push(`/browse/${more}`)}>
          {heading}
        </Pressable>
      ) : heading}
      {row.style === "continue" ? (
        <FlatList
          horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.track, inset]}
          data={continues} keyExtractor={(entry) => keyOf(entry.item)}
          renderItem={({ item }) => <ContinueCard entry={item} width={wide} />}
        />
      ) : (
        <FlatList
          horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.track, inset]}
          initialNumToRender={5} windowSize={5}
          data={row.items} keyExtractor={keyOf}
          renderItem={({ item, index }) => row.style === "ranked" ? (
            <View style={styles.ranked}>
              <Rank number={index + 1} height={poster * 1.5} />
              <Card item={item} width={poster} badge={false} />
            </View>
          ) : (
            <Card item={item} width={row.style === "wide" ? wide : poster} wide={row.style === "wide"} />
          )}
        />
      )}
    </View>
  );
});

export function Grid({ items, header, empty, bottom = 0 }: {
  items: TitleSummary[]; header?: React.ReactElement; empty?: React.ReactElement; bottom?: number;
}) {
  // A vertical tab bar or a split window can take up part of the display.
  const { left, right } = useSafeAreaInsets();
  const [width, setWidth] = useState(useWindowDimensions().width - left - right);
  const columns = width < 330 ? 2 : Math.max(3, Math.floor(width / (width >= 700 ? 160 : 130)));
  const card = Math.floor((width - PAD * 2 - GAP * (columns - 1)) / columns);
  return (
    <FlatList
      key={columns} numColumns={columns} data={items} keyExtractor={keyOf}
      style={{ marginLeft: left, marginRight: right }}
      onLayout={({ nativeEvent }) => { if (nativeEvent.layout.width > 0) setWidth(nativeEvent.layout.width); }}
      columnWrapperStyle={styles.columns}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ gap: GAP, paddingBottom: (Platform.OS === "ios" ? 0 : bottom) + PAD }}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      ListHeaderComponent={header} ListEmptyComponent={empty}
      renderItem={({ item }) => <Card item={item} width={card} />}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  row: { marginBottom: 26 },
  head: { flexDirection: "row", alignItems: "center", marginBottom: 10, minHeight: 28 },
  track: { gap: GAP },
  columns: { gap: GAP, paddingHorizontal: PAD },
  ranked: { flexDirection: "row", alignItems: "flex-end" },
  badge: { position: "absolute", top: 0, right: 4 },
  progress: { padding: 6 },
  caption: { marginTop: 6 },
  play: {
    position: "absolute", alignSelf: "center", top: "32%", width: 46, height: 46, alignItems: "center", justifyContent: "center",
    borderRadius: 23, backgroundColor: "rgba(0,0,0,0.55)", borderWidth: 1.5, borderColor: color.white,
  },
  continueRow: { flexDirection: "row", alignItems: "center", marginTop: 4 },
});
