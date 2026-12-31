import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import type { WatchStream } from "../shared/types";
import { playbackSummary } from "../src/pages/Monitoring";
import { createPlayback } from "../src/player/playback";
import { resolveSources } from "../src/player/resolution";
import { patience, recordPlayback, selectStreams } from "../src/player/selection";

const stream = (id: number) => ({
  id, label: "", source: "fixture-" + id, provider: "Test", format: "webm", playUrl: "/api/stream/" + id,
}) as WatchStream;

const original = { fetch: globalThis.fetch, navigator: globalThis.navigator, window: Object.getOwnPropertyDescriptor(globalThis, "window") };
const events: string[] = [];

beforeEach(() => {
  jest.useFakeTimers();
  events.length = 0;
  Object.assign(globalThis, {
    window: globalThis,
    navigator: { onLine: true },
    fetch: async (_url: string, options: RequestInit) => {
      events.push(JSON.parse(String(options.body)).event);
      return Response.json({});
    },
  });
});

afterEach(() => {
  Object.assign(globalThis, { fetch: original.fetch, navigator: original.navigator });
  if (original.window) Object.defineProperty(globalThis, "window", original.window);
  else Reflect.deleteProperty(globalThis, "window");
  jest.useRealTimers();
});

function browser(id: number) {
  const noop = () => {};
  const media = {
    paused: false, currentTime: 0, seeking: false, play: async () => {}, pause: noop, removeAttribute: noop, load: noop,
  } as unknown as HTMLVideoElement;
  const streams = [stream(id), stream(id + 1)];
  const playback = createPlayback({
    host: { tell: noop, onEpisode: noop, onExit: noop, onDetails: noop, onHelp: noop },
    video: () => media,
    el: () => ({ classList: { remove: noop, toggle: noop } }) as unknown as HTMLElement,
    streams: () => streams,
    mark: noop, paint: noop, wake: noop, paintTime: noop, paintPlaying: noop, seekTo: noop, preferSound: noop,
    dropTrack: () => false, save: noop, partial: () => false, refresh: noop, clearTracks: noop, loadTracks: noop, updateOptions: noop,
  });
  playback.reset();
  playback.resume(0);
  return { playback, media };
}

describe("browser playback", () => {
  test("canplay without playing still reaches fallback within eight seconds", () => {
    const { playback, media } = browser(10);
    media.oncanplay!(new Event("canplay"));
    jest.advanceTimersByTime(7999);
    expect(playback.activeIndex).toBe(0);
    jest.advanceTimersByTime(1);
    expect(playback.activeIndex).toBe(1);
    media.onplaying!(new Event("playing"));
    jest.advanceTimersByTime(21_000);
    expect(events).toEqual(["failed", "fallback", "started", "recovered"]);
    playback.stop();
  });

  test("duplicate waiting events neither inflate stall counts nor reset the deadline", () => {
    const { playback, media } = browser(12);
    media.onplaying!(new Event("playing"));
    playback.waiting(media);
    jest.advanceTimersByTime(8000);
    playback.waiting(media);
    jest.advanceTimersByTime(4000);
    expect(playback.activeIndex).toBe(1);
    expect(events.filter((e) => e === "stall")).toHaveLength(1);
    expect(events).toContain("interrupted");
    playback.stop();
  });

  test("pausing before the first frame suspends the deadline until play resumes", () => {
    const { playback, media } = browser(16);
    media.oncanplay!(new Event("canplay"));
    Object.assign(media, { paused: true });
    media.onpause!(new Event("pause"));
    jest.advanceTimersByTime(30_000);
    expect(playback.activeIndex).toBe(0);
    Object.assign(media, { paused: false });
    media.onplay!(new Event("play"));
    jest.advanceTimersByTime(8000);
    expect(playback.activeIndex).toBe(1);
    playback.stop();
  });

  test("a noisy device history cannot put an unsupported container ahead of a playable one", () => {
    const playable = stream(14);
    const unsupported = { ...stream(15), format: "mkv" } as WatchStream;
    for (let i = 0; i < 3; i++) recordPlayback(playable);
    expect(patience(playable)).toBe(6000);
    const device = { canPlay: (type: string) => type === "video/webm" };
    expect(selectStreams([unsupported, playable], null, false, device)[0]).toBe(playable);
    expect(selectStreams([unsupported, playable], null, true, device)[0]).toBe(unsupported);
    unsupported.audioLanguages = ["es"];
    const spanish = { label: "", language: "es-MX" };
    expect(selectStreams([unsupported, playable], spanish, false, device)[0]).toBe(playable);
  });
});

describe("shared stream lookup", () => {
  const request = { id: 1, mediaType: "movie", season: null, episode: null } as const;
  const media = { canPlayType: () => "probably" } as HTMLVideoElement;
  const tick = () => new Promise<void>((done) => process.nextTick(done));

  test("a hung lookup fails cleanly, while closing the player silently cancels it", async () => {
    globalThis.fetch = (async (url: string, options: RequestInit) => {
      if (url.includes("ranking")) return Response.json([]);
      return new Promise<Response>((_, reject) => {
        options.signal!.addEventListener("abort", () => reject(new DOMException("", "AbortError")));
      });
    }) as typeof fetch;
    for (const close of [true, false]) {
      const controller = new AbortController();
      const first = resolveSources(request, { signal: controller.signal }, media).next();
      await tick();
      if (close) controller.abort();
      else jest.advanceTimersByTime(45_000);
      await expect(first).rejects.toMatchObject(close ? { name: "AbortError" } : { status: 0 });
    }
  });

  test("a transient snapshot failure still discovers backup streams without moving the first offer", async () => {
    let snapshots = 0;
    globalThis.fetch = (async (url: string) => {
      if (url.includes("ranking")) return Response.json([]);
      if (!url.includes("snapshot")) return Response.json({ partial: true, streams: [stream(20)] });
      if (++snapshots === 1) return new Response(null, { status: 503 });
      return Response.json({ partial: false, streams: [stream(21), stream(20)] });
    }) as typeof fetch;
    const results = resolveSources(request, { signal: new AbortController().signal }, media);
    expect((await results.next()).value.streams).toHaveLength(1);
    const next = results.next();
    await tick();
    jest.advanceTimersByTime(3000);
    await tick();
    jest.advanceTimersByTime(7000);
    expect((await next).value.streams.map((s: WatchStream) => s.id)).toEqual([20, 21]);
    expect((await results.next()).done).toBe(true);
  });
});

test("the same targets apply independently to web, iOS and Android with minimum sample counts", () => {
  for (const platform of ["web", "ios", "android"]) {
    const sample = (event: string, count: number, ms = 0, bucket = 0) =>
      ({ event, count, ms, bucket, day: "2026-12-28", platform, source: "test" });
    const sparse = [sample("failed", 3), sample("fallback", 3), sample("started", 1, 12_000, 12_000)];
    expect(playbackSummary(sparse).missed).toEqual([]);
    const measurements = [
      sample("started", 18, 18_000, 1000), sample("started", 2, 20_000, 10_000),
      sample("watched", 60, 3_600_000), sample("buffered", 1, 30_000), sample("fallback", 5), sample("recovered", 4),
    ];
    expect(playbackSummary(measurements)).toMatchObject({ median: 1000, p95: 10_000, buffering: 30, missed: [] });
    const poor = [...measurements, ...sparse, sample("started", 2, 24_000, 12_000), sample("buffered", 1, 500)];
    expect(playbackSummary(poor).missed).toHaveLength(4);
    expect(playbackSummary([sample("started", 20, 3000, -1)]).p95).toBeNull();
  }
});
