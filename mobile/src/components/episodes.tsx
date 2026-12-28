import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { SeasonSummary, TitleDetail } from "#shared/types";
import { plural, runtimeText, timeLeft } from "#web/components/ui";
import { partProgress, resumePoint, type Episode } from "#web/core/store";
import { library } from "@/core/library";
import { color, font, PAD, RADIUS } from "@/theme";
import { offerDownload } from "./downloads";
import { useStore } from "./hooks";
import { Chip, Icon, Progress, T } from "./ui";

/** The website's episode board: numbered tiles, since the catalog knows how many episodes there are but not their names. */

const PAGE = 50;
export const boardSeasons = (detail: TitleDetail): SeasonSummary[] => detail.seasons.filter((season) => season.episodeCount > 0);

function upcoming(detail: TitleDetail, season: number, episode: number): string | null {
  const next = detail.nextAir;
  if (!next || new Date(next.date + "T00:00:00").getTime() <= Date.now()) return null;
  if (season < next.season || (season === next.season && episode < next.episode)) return null;
  return season === next.season && episode === next.episode ? next.date : "Upcoming";
}

export function Episodes({ detail, playing, onPlay }: { detail: TitleDetail; playing?: Episode | null; onPlay: (episode: Episode) => void }) {
  const seasons = boardSeasons(detail);
  const resume = useStore(() => resumePoint("tv", detail.id));
  const place = playing ?? (resume?.season != null && resume.episode != null ? { season: resume.season, episode: resume.episode } : null);
  const [view, setView] = useState(() => ({
    season: seasons.some((season) => season.seasonNumber === place?.season) ? place!.season : seasons[0]?.seasonNumber,
    page: place ? Math.floor((place.episode - 1) / PAGE) : 0,
  }));
  const season = seasons.find((entry) => entry.seasonNumber === view.season) ?? seasons[0];
  if (!season) return null;
  const count = season.episodeCount;
  const pages = Math.ceil(count / PAGE);
  const first = Math.min(view.page, pages - 1) * PAGE + 1;
  const last = Math.min(count, first + PAGE - 1);
  const downloadable = !playing && !!library();
  return (
    <View style={styles.board}>
      {seasons.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {seasons.map((entry) => (
            <Chip
              key={entry.seasonNumber} label={entry.name} active={entry === season}
              onPress={() => setView({ season: entry.seasonNumber, page: 0 })}
            />
          ))}
        </ScrollView>
      )}
      <T kind="small" style={styles.facts}>{[plural(count, "episode"), season.airDate?.slice(0, 4)].filter(Boolean).join(", ")}</T>
      {downloadable && <T kind="small" style={styles.facts}>Hold an episode to download it.</T>}
      {pages > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {Array.from({ length: pages }, (_, index) => (
            <Chip
              key={index} label={`${index * PAGE + 1}–${Math.min(count, (index + 1) * PAGE)}`} active={index * PAGE + 1 === first}
              onPress={() => setView({ ...view, page: index })}
            />
          ))}
        </ScrollView>
      )}
      <View style={styles.tiles}>
        {Array.from({ length: last - first + 1 }, (_, index) => {
          const episode = first + index;
          const waiting = upcoming(detail, season.seasonNumber, episode);
          const part = partProgress("tv", detail.id, season.seasonNumber, episode);
          const here = place?.season === season.seasonNumber && place.episode === episode;
          const started = part && !part.done && part.position > 0 ? part : null;
          const note = waiting ?? (part?.done ? "Watched" : started ? timeLeft(started) : here ? (playing ? "Playing" : "Up next")
            : detail.runtime ? runtimeText(detail.runtime) : "");
          return (
            <Pressable
              key={episode} disabled={!!waiting} accessibilityRole="button" accessibilityState={{ disabled: !!waiting, selected: here }}
              accessibilityLabel={`Play season ${season.seasonNumber}, episode ${episode}${note ? ", " + note : ""}`}
              accessibilityHint={downloadable && !waiting ? "Hold to download" : undefined}
              onLongPress={downloadable ? () => offerDownload(detail, season.seasonNumber, episode) : undefined}
              onPress={() => onPlay({ season: season.seasonNumber, episode })}
              style={({ pressed }) => [styles.tile, here && styles.here, (pressed || !!waiting) && { opacity: 0.55 }]}
            >
              <View style={styles.tileHead}>
                <T style={styles.number}>{episode}</T>
                {!waiting && <Icon name={part?.done ? "check" : "play"} size={18} tint={color.muted} />}
              </View>
              <T kind="small" numberOfLines={1}>{note}</T>
              <Progress point={started} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  board: { gap: 10 },
  chips: { gap: 8, paddingHorizontal: PAD },
  facts: { paddingHorizontal: PAD },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: PAD },
  tile: {
    flexGrow: 1, flexBasis: 96, maxWidth: 180, minHeight: 84, justifyContent: "space-between", padding: 10, borderRadius: RADIUS,
    backgroundColor: color.wash, borderWidth: 1, borderColor: "transparent",
  },
  here: { borderColor: color.white },
  tileHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  number: { color: color.white, fontFamily: font.narrow, fontSize: 30, lineHeight: 34 },
});
