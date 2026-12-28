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
export function skipPoint(r: PlayRequest, at: number, duration: number) {
  const m = markers(episodeKey(r));
  if (!m || !Number.isFinite(duration)) return null;
  if (at >= m.start && at < m.end && m.end < duration) return { label: "Skip intro", to: m.end };
  if (m.credits > 0 && at >= m.credits && at < duration - 1) return { label: "Skip credits", to: duration - 0.25 };
  return null;
}

// Warm the server's metadata cache only. No media segments are downloaded.
let last = "";
export function prepareNext(id: number, next: Episode | null, left: number) {
  if (!next || !(left > 0 && left <= 90) || !preferences().autoplayNext) return;
  const key = [id, next.season, next.episode].join(":");
  if (last === key) return;
  last = key;
  void fetchWatch("tv", id, { ...next, fast: true }).catch(() => {});
}
