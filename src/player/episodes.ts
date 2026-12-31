import { audioCode, preferredAudio } from "./tracks";
import type { Segment } from "./segments";
import { fetchWatch } from "../core/api";
import { markers, preferences, type Episode, type Markers } from "../core/store";
import type { PlayRequest } from "./player";

export const episodeKey = (r: PlayRequest) => [r.mediaType, r.id, r.season, r.episode].join(":");
export function parseMarkers(text: string, duration: number): Markers | null {
  const fields = text.trim().split(/[ ,]+/).map(Number);
  const [start, end, credits] = fields;
  return fields.length === 3 &&
    fields.every(Number.isFinite) &&
    start >= 0 &&
    end >= start &&
    end <= duration &&
    (credits === 0 || (credits >= end && credits < duration))
    ? { start, end, credits }
    : null;
}

const labels = { intro: "Skip intro", recap: "Skip recap", credits: "Skip credits" };

export function skipState(r: PlayRequest, at: number, duration: number, segments: Segment[] = [], profileId?: string) {
  const manual = markers(episodeKey(r), profileId);
  if (!Number.isFinite(duration) || duration <= 0) return { point: null, offerNext: false };
  const credits = segments.filter(s => s.kind === "credits");
  // A manual start replaces the first credit start, never a known scene boundary.
  if (manual && manual.credits > 0 && manual.credits < duration) {
    const first = credits[0];
    if (!first) credits.push({ kind: "credits", start: manual.credits, end: null });
    else if (manual.credits < (first.end ?? duration)) credits[0] = { ...first, start: manual.credits };
  }
  const final = credits.find(s => s.end === null || s.end >= duration - 1);
  const lead = Math.min(40, Math.max(12, duration * 0.02));
  const offerNext = credits.length ? !!final && at >= final.start : duration - at <= lead;
  const active = (s: Segment) => at >= s.start && at < (s.end ?? duration) &&
    (s.end ?? duration) <= duration + (s.kind === "credits" ? 1 : 0);
  const intro = manual && manual.start < manual.end && manual.end < duration
    ? { kind: "intro" as const, start: manual.start, end: manual.end } : null;
  const segment = intro && active(intro) ? intro : credits.find(active) ??
    segments.find(s => s.kind !== "credits" && !(intro && s.kind === "intro") && active(s));
  const point = segment && at < duration - 1
    ? { label: labels[segment.kind], to: Math.min(segment.end ?? duration, duration - 0.25) } : null;
  return { point, offerNext };
}

export function skipPoint(r: PlayRequest, at: number, duration: number, segments?: Segment[]) {
  return skipState(r, at, duration, segments).point;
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
