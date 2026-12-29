import { request } from "../core/platform";
import type { PlayRequest } from "./player";

export interface Segment {
  kind: "intro" | "recap" | "credits";
  start: number;
  end: number | null;
}

// Both endpoints return milliseconds. A null credit end explicitly means through EOF.
export function readSegments(data: unknown, duration: number): Segment[] {
  if (!data || typeof data !== "object" || !Number.isFinite(duration) || duration <= 0) return [];
  const raw = data as Record<string, unknown>;
  const runtime = raw.group_duration_ms;
  if (typeof runtime === "number" && runtime > 0 && Math.abs(runtime / 1000 - duration) > 30) return [];
  const result: Segment[] = [];
  for (const kind of ["credits", "intro", "recap"] as const) {
    const ranges = raw[kind];
    if (!Array.isArray(ranges)) continue;
    for (const range of ranges) {
      if (!range || typeof range !== "object") continue;
      const { start_ms, end_ms } = range;
      const credits = kind === "credits";
      const start = start_ms === null && !credits ? 0 : start_ms;
      const end = end_ms === null && credits ? duration * 1000 : end_ms;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= end ||
          end > duration * 1000 + (credits ? 1000 : 0) || (credits && !start)) continue;
      result.push({ kind, start: start / 1000, end: end_ms === null ? null : Math.min(duration, end / 1000) });
    }
  }
  return result.sort((a, b) => a.start - b.start);
}

async function lookup(url: string, signal: AbortSignal, duration: number, external: boolean) {
  if (signal.aborted) return [];
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, external ? 4000 : 7000);
  signal.addEventListener("abort", abort);
  try {
    const options = { signal: controller.signal };
    // Never use the app's authenticated transport for a third-party URL.
    const response = external
      ? await fetch(url, { ...options, credentials: "omit", referrerPolicy: "no-referrer" })
      : await request(url, options);
    return response.ok ? readSegments(await response.json(), duration) : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}

export async function loadSegments(r: PlayRequest, duration: number, signal: AbortSignal,
  publish: (segments: Segment[]) => void) {
  if (!Number.isFinite(duration) || duration <= 0) return;
  const tv = r.mediaType === "tv";
  const episode = tv ? `season=${r.season}&episode=${r.episode}` : "";
  const primary = await lookup(`https://api.theintrodb.org/v4/media?tmdb_id=${r.id}&duration_ms=${Math.round(duration * 1000)}&details=true${tv ? "&" + episode : ""}`,
    signal, duration, true);
  if (signal.aborted) return;
  publish(primary);
  const has = (kind: Segment["kind"]) => primary.some(s => s.kind === kind);
  if (has("credits") && (!tv || has("intro"))) return;
  const extra = await lookup(`/api/segments/${r.mediaType}/${r.id}${tv ? "?" + episode : ""}`, signal, duration, false);
  if (signal.aborted) return;
  const missing = extra.filter(s => !has(s.kind) && !primary.some(p =>
    p.start < (s.end ?? duration) && s.start < (p.end ?? duration)));
  if (missing.length) publish([...primary, ...missing].sort((a, b) => a.start - b.start));
}
