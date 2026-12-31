import type { SubtitleOffer } from "../../shared/types";
import { getJson } from "../core/api";
import { deviceLanguage } from "../core/platform";
import { preferences } from "../core/store";
import { audioCode } from "./tracks";

export async function externalSubtitles(stream: number, signal: AbortSignal) {
  const { tracks } = await getJson<{ tracks: SubtitleOffer[] }>(`/api/stream/${stream}/subtitles.json`, signal);
  const wanted = audioCode(preferences().subtitles) || audioCode({ language: deviceLanguage(), label: "" });
  return tracks.filter(track => /^[0-9]{1,15}-[\w-]{43}$/.test(track.file))
    .sort((a, b) => Number(b.language === wanted) - Number(a.language === wanted));
}
