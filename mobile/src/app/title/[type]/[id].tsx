import { Download } from "@/components/downloads";
import { Lists } from "@/components/personal";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useState } from "react";
import { FlatList, Pressable, ScrollView, Share, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { MediaType, TitleDetail } from "#shared/types";
import { episodeCode, longDate, playLabel, timeLeft } from "#web/components/ui";
import { explain, fetchTitle, loadedTitle } from "#web/core/api";
import { comingDate, findTitle, remember, similarTo } from "#web/core/catalog";
import { titlePath } from "#web/core/router";
import { ratingOf, resumePoint } from "#web/core/store";
import { Card, keyOf, paths } from "@/components/cards";
import { boardSeasons, Episodes } from "@/components/episodes";
import { useStore } from "@/components/hooks";
import { BackBar } from "@/components/page";
import { ListButton, Metadata, Ratings, TitleArt } from "@/components/title";
import { Art, Button, Empty, Loading, Progress, RoundButton, T } from "@/components/ui";
import { session } from "@/core/session";
import { color, PAD } from "@/theme";

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return <View style={styles.fact}><T kind="small" style={styles.term}>{label}</T><View style={styles.flex}>{children}</View></View>;
}

function Facts({ detail }: { detail: TitleDetail }) {
  const router = useRouter();
  const link = (kind: "person" | "collection", { id, name }: { id: number; name: string }) => (
    <T key={id} kind="small" accessibilityRole="link" tint={color.white} style={styles.link} onPress={() => router.push(`/library/${kind}/${id}`)}>{name}</T>
  );
  return (
    <View style={styles.section}>
      {!!detail.directors?.length && (
        <Fact label={detail.mediaType === "tv" ? "Created by" : "Directed by"}>{detail.directors.map((person) => link("person", person))}</Fact>
      )}
      {detail.collection && <Fact label="Collection">{link("collection", detail.collection)}</Fact>}
      {detail.nextAir && (
        <Fact label="Next episode"><T kind="small" tint={color.white}>{episodeCode(detail.nextAir.season, detail.nextAir.episode)} · {detail.nextAir.date}</T></Fact>
      )}
      {detail.genres.length > 0 && <Fact label="Genres"><T kind="small" tint={color.white}>{detail.genres.join(", ")}</T></Fact>}
      {detail.releaseDate && !comingDate(detail) && detail.source === "tmdb" && (
        <Fact label={detail.mediaType === "tv" ? "First aired" : "Released"}>
          <T kind="small" tint={color.white}>{longDate(new Date(detail.releaseDate + "T00:00:00"))}</T>
        </Fact>
      )}
    </View>
  );
}

function Cast({ detail }: { detail: TitleDetail }) {
  const router = useRouter();
  if (!detail.cast.length) return null;
  return (
    <View style={styles.group}>
      <T kind="heading" style={styles.inset}>Cast</T>
      <FlatList
        horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.track}
        data={detail.cast} keyExtractor={(member, index) => `${member.id}-${index}`}
        renderItem={({ item }) => (
          <Pressable
            disabled={detail.source !== "tmdb"} accessibilityRole="link" style={styles.member}
            onPress={() => router.push(`/library/person/${item.id}`)}
          >
            <Art item={{ title: item.name, id: 0 }} title path={item.profilePath} size="w185" style={styles.photo} />
            <T kind="small" tint={color.white} numberOfLines={2}>{item.name}</T>
            <T kind="small" numberOfLines={2}>{item.character}</T>
          </Pressable>
        )}
      />
    </View>
  );
}

export default function Title() {
  const params = useLocalSearchParams<{ type: string; id: string }>();
  const mediaType: MediaType = params.type === "tv" ? "tv" : "movie";
  const id = Number.parseInt(params.id, 10);
  const router = useRouter();
  const { bottom, left, right } = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [detail, setDetail] = useState(() => loadedTitle(mediaType, id));
  const [error, setError] = useState("");
  const [turn, setTurn] = useState(0);
  const resume = useStore(() => resumePoint(mediaType, id));
  useEffect(() => {
    let stopped = false;
    setError("");
    fetchTitle(mediaType, id)
      .then((loaded) => { if (!stopped) { remember([loaded]); setDetail(loaded); } })
      .catch((reason) => { if (!stopped) setError(explain(reason)); });
    return () => { stopped = true; };
  }, [mediaType, id, turn]);

  const item = detail ?? findTitle(mediaType, id);
  if (!item) {
    return (
      <View style={styles.page}>
        <BackBar />
        {error ? <Empty title="Couldn’t open this title" text={error}><Button icon="replay" label="Try again" onPress={() => setTurn(turn + 1)} /></Empty> : <Loading />}
      </View>
    );
  }
  const coming = comingDate(detail);
  const similar = [...new Map([...(detail?.recommendations ?? []), ...similarTo(item)]
    .filter((other) => ratingOf(other.mediaType, other.id) !== "down" && keyOf(other) !== keyOf(item))
    .map((other) => [keyOf(other), other])).values()].slice(0, 12);
  const art = Math.min(width * 0.62, height * 0.6);
  const seasons = detail?.mediaType === "tv" && boardSeasons(detail).length > 0;
  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={{ paddingBottom: bottom + 32, paddingLeft: left, paddingRight: right }}>
        <Art item={item} path={item.backdropPath ?? item.posterPath} size="w1280" style={{ marginLeft: -left, marginRight: -right, height: art, borderRadius: 0 }}>
          <LinearGradient colors={["rgba(0,0,0,0.55)", "transparent", "transparent", color.black]} locations={[0, 0.35, 0.5, 1]} style={StyleSheet.absoluteFill} />
        </Art>
        <View style={styles.copy}>
          <TitleArt item={item} />
          <Metadata item={item} detail={detail} />
          {!!resume?.position && !!resume.duration && (
            <View style={styles.resume}>
              <Progress point={resume} />
              <T kind="small">{[resume.season != null && resume.episode != null && episodeCode(resume.season, resume.episode), timeLeft(resume)].filter(Boolean).join(", ")}</T>
            </View>
          )}
          {coming && <T tint={color.white}>Coming {longDate(coming)}</T>}
          <Button
            kind="primary" icon="play" label={playLabel(resume, true)}
            onPress={() => router.push(paths.watch(item, resume?.season, resume?.episode))}
          />
          <View style={styles.actions}>
            <ListButton item={item} />
            <Ratings item={item} />
            <RoundButton
              icon="share" label="Share"
              onPress={() => void Share.share({ message: `${item.title}\n${session()?.server}${titlePath(item)}` })}
            />
            {detail?.trailerKey && (
              <Button
                small icon="trailer" label="Trailer" style={styles.trailer}
                onPress={() => void WebBrowser.openBrowserAsync(`https://www.youtube.com/watch?v=${detail.trailerKey}`)}
              />
            )}
          </View>
          <Lists item={item}/>
          <Download item={item} season={resume?.season} episode={resume?.episode}/>
          {!!detail?.tagline && <T tint={color.white}>{detail.tagline}</T>}
          <T>{item.overview || "No description yet."}</T>
        </View>
        {!detail && !error && <Loading />}
        {error !== "" && <T style={styles.inset}>Some details couldn’t be loaded. {error}</T>}
        {seasons && (
          <View style={styles.group}>
            <T kind="heading" style={styles.inset}>Episodes</T>
            <Episodes key={detail.id} detail={detail} onPlay={({ season, episode }) => router.push(paths.watch(item, season, episode))} />
          </View>
        )}
        {detail && <Facts detail={detail} />}
        {detail && <Cast detail={detail} />}
        {similar.length >= 3 && (
          <View style={styles.group}>
            <T kind="heading" style={styles.inset}>More like this</T>
            <FlatList
              horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.track}
              data={similar} keyExtractor={keyOf} renderItem={({ item: other }) => <Card item={other} width={112} />}
            />
          </View>
        )}
      </ScrollView>
      <BackBar over />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.black },
  flex: { flex: 1 },
  copy: { gap: 14, paddingHorizontal: PAD, marginTop: -64, maxWidth: 720 },
  resume: { gap: 6 },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  trailer: { marginLeft: "auto" },
  group: { marginTop: 28, gap: 12 },
  inset: { paddingHorizontal: PAD },
  track: { paddingHorizontal: PAD, gap: 8 },
  section: { marginTop: 24, paddingHorizontal: PAD, gap: 8 },
  fact: { flexDirection: "row", gap: 12 },
  term: { width: 96 },
  link: { textDecorationLine: "underline" },
  member: { width: 92, gap: 4 },
  photo: { width: 92, height: 116 },
});
