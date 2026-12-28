import { plural } from "../components/ui";
import { partProgress, saveProgress, releasedSeasons } from "../core/store";
import type { TitleDetail, TitleSummary } from "../../shared/types";
import type { PlayRequest } from "./player";

export function clock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const pad = (value: number): string => String(value).padStart(2, "0");
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return hours ? `${hours}:${pad(minutes)}:${pad(total % 60)}` : `${minutes}:${pad(total % 60)}`;
}

export function spokenTime(seconds: number): string {
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return [
    hours ? plural(hours, "hour") : "",
    minutes ? plural(minutes, "minute") : "",
    plural(total % 60, "second"),
  ]
    .filter(Boolean)
    .join(" ");
}

interface State {
  media: HTMLVideoElement | null;
  ready: boolean;
  item: TitleSummary | null;
  detail: TitleDetail | null;
  request: PlayRequest | null;
}

export function watchProgress(current: () => State) {
  let savedAt = 0;
  function save(): void {
    const { ready, media, request, item, detail } = current();
    if (!ready || !media || !request || !item) return;
    savedAt = Date.now();
    saveProgress({
      item,
      season: request.season,
      episode: request.episode,
      position: media.currentTime,
      duration: media.duration,
      seasons: detail ? releasedSeasons(detail) : [],
    });
  }

  function startPosition(): number {
    const { request } = current();
    if (!request) return 0;
    const part = partProgress(request.mediaType, request.id, request.season, request.episode);
    return part && !part.done ? part.position : 0;
  }

  return { save, startPosition, tick() { if (Date.now() - savedAt > 5000) save(); } };
}
