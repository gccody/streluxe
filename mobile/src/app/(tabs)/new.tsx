import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { FlatList, Platform, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { TitleDetail } from "#shared/types";
import { fetchTitle } from "#web/core/api";
import { newReleases, topTen } from "#web/core/catalog";
import { episodeCode } from "#web/components/ui";
import { readHistory, readList } from "#web/core/store";
import { keyOf, paths } from "@/components/cards";
import { useStore } from "@/components/hooks";
import { TopBar } from "@/components/page";
import { ListButton, Metadata } from "@/components/title";
import { Art, Chip, Empty, Loading, T } from "@/components/ui";
import { color, font, PAD } from "@/theme";

const tabs = [["releases", "New releases"], ["top", "Top 10"], ["upcoming", "Upcoming"]] as const;
type Tab = (typeof tabs)[number][0];

/** The next episode of every series the viewer follows. */
function useUpcoming(active: boolean) {
  const ids = useStore(() => [...new Set([...readList(), ...Object.values(readHistory()).map((record) => record.item)]
    .filter((item) => item.mediaType === "tv").map((item) => item.id))].join(","));
  const [state, setState] = useState<{ shows: TitleDetail[]; busy: boolean }>({ shows: [], busy: true });
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    const queue = ids ? ids.split(",").map(Number) : [];
    const shows: TitleDetail[] = [];
    setState({ shows: [], busy: true });
    async function work() {
      while (!stopped && queue.length) {
        const show = await fetchTitle("tv", queue.shift()!).catch(() => null);
        if (show?.nextAir && new Date(show.nextAir.date + "T23:59:59").getTime() >= Date.now()) shows.push(show);
      }
    }
    void Promise.all([work(), work(), work()]).then(() => {
      if (stopped) return;
      shows.sort((a, b) => a.nextAir!.date.localeCompare(b.nextAir!.date));
      setState({ shows, busy: false });
    });
    return () => { stopped = true; };
  }, [active, ids]);
  return state;
}

export default function New() {
  const router = useRouter();
  const { top, bottom, left, right } = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>("releases");
  const upcoming = useUpcoming(tab === "upcoming");
  const items = tab === "top" ? topTen() : tab === "releases" ? newReleases() : upcoming.shows;
  return (
    <View style={[styles.page, Platform.OS === "ios" && { paddingLeft: left, paddingRight: right }]}>
      <TopBar title="New & Popular" />
      <View style={[styles.tabs, Platform.OS === "ios" && { marginTop: top }]}>
        {tabs.map(([id, label]) => <Chip key={id} label={label} active={id === tab} onPress={() => setTab(id)} />)}
      </View>
      <FlatList
        key={tab} data={items} keyExtractor={keyOf} contentContainerStyle={[styles.list, Platform.OS === "ios" && { paddingBottom: bottom + PAD }]}
        ListEmptyComponent={tab === "upcoming" && upcoming.busy ? <Loading />
          : tab === "upcoming" ? <Empty title="No upcoming dates yet" text="Save a series to My List to follow its schedule." />
          : <Empty title="Nothing here yet" text="The catalog is empty at the moment." />}
        renderItem={({ item, index }) => {
          const next = tab === "upcoming" ? (item as TitleDetail).nextAir : null;
          return (
            <Pressable accessibilityRole="link" accessibilityLabel={item.title} onPress={() => router.push(paths.title(item))} style={styles.entry}>
              <Art item={item} title path={item.backdropPath ?? item.posterPath} size="w780" style={styles.art} />
              <View style={styles.head}>
                {tab === "top" && <T style={styles.rank}>{index + 1}</T>}
                <View style={styles.copy}>
                  <T kind="heading">{item.title}</T>
                  {next ? (
                    <T tint={color.white}>
                      {new Date(next.date + "T12:00:00").toLocaleDateString(undefined, { month: "long", day: "numeric" })}
                      {` · ${episodeCode(next.season, next.episode)} ${next.name}`}
                    </T>
                  ) : <Metadata item={item} />}
                </View>
                <ListButton item={item} />
              </View>
              {!next && <T numberOfLines={3}>{item.overview}</T>}
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.black },
  tabs: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: PAD, paddingVertical: 8 },
  list: { padding: PAD, gap: 30, flexGrow: 1 },
  entry: { gap: 10, maxWidth: 640, width: "100%", alignSelf: "center" },
  art: { width: "100%", aspectRatio: 16 / 9 },
  head: { flexDirection: "row", alignItems: "center", gap: 12 },
  copy: { flex: 1, gap: 4 },
  rank: { color: color.white, fontFamily: font.narrow, fontSize: 48, lineHeight: 50 },
});
