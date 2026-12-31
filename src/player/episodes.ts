import { audioCode, preferredAudio } from "./tracks";
import type { Segment } from "./segments";
import { fetchWatch } from "../core/api";
import { preferences, type Episode } from "../core/store";
import type { PlayRequest } from "./player";

export const episodeKey = (r: PlayRequest) => [r.mediaType, r.id, r.season, r.episode].join(":");

const labels = { intro: "Skip intro", recap: "Skip recap", credits: "Skip credits" };

export function skipState(at: number, duration: number, segments: Segment[] = []) {
  if (!Number.isFinite(duration) || duration <= 0) return { point: null, offerNext: false };
  const credits = segments.filter(s => s.kind === "credits");
  const final = credits.find(s => s.end === null || s.end >= duration - 1);
  const lead = Math.min(40, Math.max(12, duration * 0.02));
  const offerNext = credits.length ? !!final && at >= final.start : duration - at <= lead;
  const active = (s: Segment) => at >= s.start && at < (s.end ?? duration) &&
    (s.end ?? duration) <= duration + (s.kind === "credits" ? 1 : 0);
  const segment = credits.find(active) ?? segments.find(s => s.kind !== "credits" && active(s));
  const point = segment && at < duration - 1
    ? { label: labels[segment.kind], to: Math.min(segment.end ?? duration, duration - 0.25) } : null;
  return { point, offerNext };
}

export function skipPoint(at: number, duration: number, segments?: Segment[]) {
  return skipState(at, duration, segments).point;
}

// Warm the server's metadata cache only. No media segments are downloaded.
let last = "";
export function prepareNext(id: number, next: Episode | null, left: number) {
  if (!next || !(left > 0 && left <= 90) || !preferences().autoplayNext) return;
  const language = audioCode(preferredAudio(preferences().audio));
  const key = [id, next.season, next.episode, language].join(":");
  if (last === key) return;
  last = key;
  void fetchWatch("tv", id, { ...next, language, fast: !language || language === "en" }).catch(() => {});
}
