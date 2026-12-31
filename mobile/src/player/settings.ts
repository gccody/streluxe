import type { NativeTrack, PlayerRef, Source } from "streluxe-player";
import type { TitleSummary, WatchStream } from "#shared/types";
import { imgUrl } from "#web/components/ui";
import { preferences, type SubtitleSize } from "#web/core/store";
import { preferredAudio, closest, type Track } from "#web/player/tracks";
import { playerCookie } from "@/core/address";
import { session } from "@/core/session";
import { choosePicture, pictures, sounds, type PlayerState } from "./controller";

/** What the viewer has chosen, in the player's terms. */

export const SCALE: Record<SubtitleSize, number> = { small: 0.75, medium: 1, large: 1.4 };
export const describeTrack = (track: NativeTrack): Track => ({ label: track.title ?? "", language: track.lang ?? "" });

/** Take the languages picked before, and no larger a picture than a phone needs. */
export function settle(native: PlayerRef | null, { tracks }: PlayerState): void {
  if (!native) return;
  const { audio, subtitles, subtitlesOn, subtitleSize, bestQuality } = preferences();
  const pick = (type: "audio" | "sub", wanted: Track | null, fallback: number) => {
    const list = type === "audio" ? sounds(tracks) : tracks.filter((track) => track.type === type);
    const index = closest(list.map(describeTrack), wanted);
    const track = list[index < 0 ? fallback : index];
    if (track && !track.selected) void native.selectTrack(type, track.id);
  };
  const sound = preferredAudio(audio);
  pick("audio", sound, -1);
  if (subtitlesOn) pick("sub", subtitles, subtitles ? -1 : 0);
  void native.setSubtitleScale(SCALE[subtitleSize]);
  if (bestQuality) return;
  const sizes = pictures(tracks);
  if ((sizes.find((track) => track.selected)?.["demux-h"] ?? 0) <= 1080) return;
  const fitting = sizes.find((track) => (track["demux-h"] ?? 0) <= 1080);
  if (fitting) {
    choosePicture(native, tracks, fitting);
    const group = sounds(tracks, fitting);
    const preferred = group[closest(group.map(describeTrack), sound)];
    if (preferred) void native.selectTrack("audio", preferred.id);
  }
}

export function sourceFor(stream: WatchStream, item: TitleSummary | null, subtitle: string): Omit<Source, "id" | "startAt"> {
  const { server = "", cookie = null } = session() ?? {};
  const uri = new URL(stream.playUrl, server + "/").toString();
  return {
    uri, cookie: playerCookie(uri, server, cookie), speed: preferences().speed, title: item?.title ?? "Streluxe", subtitle,
    artwork: item?.posterPath ? imgUrl(item.posterPath, "w500") : null,
  };
}
