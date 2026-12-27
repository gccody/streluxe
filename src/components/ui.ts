import type { MediaType, TitleSummary } from "../../shared/types";
import { watchPath } from "../core/router";
import { resumePoint, type ResumePoint } from "../core/store";
// ---------- Words and numbers ----------

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString("en")} ${count === 1 ? one : many}`;
}

export function mediaLabel(mediaType: MediaType): string {
  return mediaType === "tv" ? "TV Series" : "Film";
}

export function runtimeText(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  return [hours ? `${hours}h` : "", rest || !hours ? `${rest}m` : ""].filter(Boolean).join(" ");
}

export function timeLeft(point: { position: number; duration: number }): string {
  return `${runtimeText(Math.max(1, Math.round((point.duration - point.position) / 60)))} left`;
}

export function episodeCode(season: number, episode: number): string {
  return `S${season} E${episode}`;
}

export function longDate(date: Date): string {
  return date.toLocaleDateString("en", { day: "numeric", month: "long", year: "numeric" });
}

// ---------- Artwork ----------

export function imgUrl(path: string, size: string): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  return `https://image.tmdb.org/t/p/${size}${clean}`;
}

export function hueFor(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i++) hash = (hash * 31 + value.charCodeAt(i)) % 360;
  return hash;
}

export const seenArt = new Set<string>();

/** Artwork fades in the first time; from then on it is in the cache and simply there. */
export function markArtSeen(url: string): void {
  seenArt.add(url);
}

/** A copy of a picture that has been on screen before, to stand in until a sharper one loads. */
export function seenCopy(path: string): string | null {
  const urls = ["w1280", "w780", "w300"].map((size) => imgUrl(path, size));
  return urls.find((url) => seenArt.has(url)) ?? null;
}

/** Play buttons are links, so an episode can also be opened in a new tab. */
export function playPath(item: TitleSummary, resume = resumePoint(item.mediaType, item.id)): string {
  if (item.mediaType === "movie") return watchPath("movie", item.id);
  return watchPath("tv", item.id, resume?.season ?? 1, resume?.episode ?? 1);
}

export function playLabel(resume: ResumePoint | null, long: boolean): string {
  if (!resume) return "Play";
  const verb = resume.position > 0 ? "Resume" : "Play";
  if (!long || resume.season === null || resume.episode === null) return verb;
  return `${verb} ${episodeCode(resume.season, resume.episode)}`;
}
