import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import { skipPoint } from "../../src/player/episodes";
import { readSegments } from "../../src/player/segments";
import { recovery } from "../../src/player/resolution";
import type { WatchResponse, WatchStream } from "../../shared/types";
import { choosePicture, createController, sounds, type PlayerDeps } from "../src/player/controller";

const stream = (id: number, extra: Partial<WatchStream> = {}): WatchStream => ({
  id, source: "s" + id, provider: "Provider " + id, label: "", quality: 1080, qualityLabel: "1080p", format: "mkv",
  playUrl: "/api/stream/" + id, size: null, duration: null, bandwidth: null, width: null, height: null, checkedAt: 0, ...extra,
});
const response = (streams: WatchStream[], partial = false) => ({ streams, partial, errors: [] }) as unknown as WatchResponse;
const video = [{ id: 1, type: "video", selected: true, "demux-h": 1080 }, { id: 1, type: "audio", selected: true }];
const request = { mediaType: "movie", id: 1, season: null, episode: null } as const;
const settled = () => new Promise<void>((resolve) => process.nextTick(resolve));

function setup(options: { streams?: WatchStream[]; at?: number; partial?: boolean; refreshed?: WatchStream[] } = {}) {
  const calls: [string, ...unknown[]][] = [];
  const startups: number[] = [];
  const world = { online: true, now: 0, at: options.at ?? 0, resolved: 0 };
  const native = new Proxy({}, {
    get: (_, name: string) => (...args: unknown[]) => { calls.push([name, ...args]); return Promise.resolve(); },
  });
  const deps: PlayerDeps = {
    native: () => native as never,
    async *resolve(_, refresh) {
      world.resolved++;
      if (refresh && options.refreshed) yield response(options.refreshed);
      else yield response(options.streams ?? [stream(1), stream(2)], options.partial);
    },
    source: (s) => ({ uri: s.playUrl, cookie: null, speed: 1, title: "", subtitle: "", artwork: null }),
    startPosition: () => world.at, online: () => world.online, explain: () => "why", now: () => world.now, patience: () => 6000,
    recovery,
    metric: (s, event, ms) => {
      calls.push(["metric", s.id, event]);
      if (event === "started") startups.push(ms);
    },
    record: () => {}, save: () => void calls.push(["save"]),
    settle: () => {}, resumed: (at) => void calls.push(["resumed", at]), finished: () => void calls.push(["finished"]),
  };
  const player = createController(deps);
  const loads = () => calls.filter(([name]) => name === "load").map(([, source]) => source as { id: number; uri: string; startAt: number });
  const last = () => loads().at(-1)!;
  const ready = (tracks: unknown[] = video, duration = 3600) => player.ready({
    id: last().id, duration, position: last().startAt, width: 1920, height: 1080, container: "matroska",
    videoCodec: "hevc", audioCodec: "dts", decoder: "no", tracks: JSON.stringify(tracks),
  });
  const status = (patch: object) => player.status({ id: last().id, paused: false, buffering: false, ended: false, width: 0, height: 0, ...patch });
  return { player, calls, world, loads, last, ready, status, startups, names: () => calls.map(([name]) => name) };
}

beforeEach(() => void jest.useFakeTimers());
afterEach(() => void jest.useRealTimers());

describe("playback", () => {
  test("the native seek stops at the start of the scene between credit sections", async () => {
    const t = setup({ at: 3250 });
    await t.player.open(request);
    t.ready();
    const { position, duration } = t.player.getState();
    const segments = readSegments({ credits: [
      { start_ms: 3200000, end_ms: 3500500 }, { start_ms: 3550000, end_ms: null },
    ] }, duration);
    const point = skipPoint(request, position, duration, segments);
    expect(point?.label).toBe("Skip credits");
    t.player.seek(point!.to);
    expect(t.calls).toContainEqual(["seek", 3500.5]);
    expect(skipPoint(request, t.player.getState().position, duration, segments)).toBeNull();
    t.player.close();
  });
  test("background and PiP transitions save without restarting native playback",async()=>{
    const t=setup();
    await t.player.open(request);
    t.ready();
    t.calls.length=0;
    t.player.checkpoint();
    t.player.checkpoint();
    expect(t.names()).toEqual(["save","save"]);
    t.player.close();
    t.calls.length=0;
    t.player.checkpoint();
    expect(t.names()).toEqual([]);
  });
  test("audio interruption saves once and waits for a native resume",async()=>{
    const t=setup();
    await t.player.open(request);
    t.ready();
    const count=t.names().filter(n=>n==="save").length;
    t.status({paused:true});
    t.status({paused:true});
    jest.advanceTimersByTime(60000);
    expect(t.player.getState().paused).toBe(true);
    expect(t.names().filter(n=>n==="save")).toHaveLength(count+1);
    expect(t.names()).not.toContain("play");
    t.status({paused:false});
    expect(t.player.getState().paused).toBe(false);
    expect(t.loads()).toHaveLength(1);
    t.player.close();
  });
  test("plays the first source from where the viewer left off", async () => {
    const t = setup({ at: 120 });
    await t.player.open(request);
    expect(t.last()).toMatchObject({ uri: "/api/stream/1", startAt: 120 });
    t.ready();
    expect(t.player.getState()).toMatchObject({ phase: "ready", duration: 3600 });
    expect(t.calls).toContainEqual(["resumed", 120]);
    expect(t.calls).toContainEqual(["metric", 1, "started"]);
  });

  test("starts over when the source is shorter than the saved place", async () => {
    const t = setup({ at: 3598 });
    await t.player.open(request);
    t.ready();
    expect(t.calls).toContainEqual(["seek", 0]);
    expect(t.names()).not.toContain("resumed");
  });

  test("goes to the next source after a failure, keeping the place, then gives up", async () => {
    const t = setup();
    await t.player.open(request);
    const first = t.last().id;
    t.ready();
    t.player.progress({ id: first, position: 500, duration: 3600, buffered: 510 });
    t.player.failed({ id: first, message: "" });
    expect(t.last()).toMatchObject({ uri: "/api/stream/2", startAt: 500 });
    // The first one speaking up again changes nothing.
    t.player.failed({ id: first, message: "" });
    expect(t.loads()).toHaveLength(2);
    t.player.failed({ id: t.last().id, message: "" });
    expect(t.player.getState()).toMatchObject({ phase: "failed", title: "Playback stopped" });
  });

  test("a source that is too slow is left for the next", async () => {
    const t = setup();
    await t.player.open(request);
    jest.advanceTimersByTime(6001);
    expect(t.last().uri).toBe("/api/stream/2");
  });

  test("a failed early offer yields to fresh sources and the clock includes the first attempt", async () => {
    const t = setup({ streams: [stream(1)], partial: true, refreshed: [stream(1), stream(2)], at: 42 });
    await t.player.open(request);
    t.world.now = 6000;
    jest.advanceTimersByTime(6000);
    await settled();
    expect(t.last()).toMatchObject({ uri: "/api/stream/2", startAt: 42 });
    t.world.now = 7000;
    t.ready();
    t.ready();
    expect(t.startups).toEqual([7000]);
    expect(t.startups[0]).toBeLessThan(10_000);
    t.player.close();
  });

  test("only one automatic refresh, even if a second incomplete list fails", async () => {
    const t = setup({ streams: [stream(1)], partial: true });
    await t.player.open(request);
    t.ready();
    t.player.progress({ id: t.last().id, position: 19, duration: 3600, buffered: 20 });
    t.player.failed({ id: t.last().id, message: "" });
    await settled();
    expect(t.last().startAt).toBe(19);
    t.player.failed({ id: t.last().id, message: "" });
    await settled();
    expect(t.world.resolved).toBe(2);
    expect(t.player.getState().phase).toBe("failed");
  });

  test("a long offline stall resumes on reconnect, without penalizing the source", async () => {
    const t = setup();
    await t.player.open(request);
    t.ready();
    t.player.progress({ id: t.last().id, position: 85, duration: 3600, buffered: 86 });
    t.world.online = false;
    t.status({ buffering: true });
    jest.advanceTimersByTime(12_000);
    expect(t.player.getState().phase).toBe("offline");
    expect(t.calls.filter(([name]) => name === "metric")).toEqual([["metric", 1, "started"]]);
    t.world.online = true;
    t.player.reconnected();
    expect(t.last()).toMatchObject({ uri: "/api/stream/1", startAt: 85 });
    t.player.close();
  });

  test("a manually selected source reports a stalled connection without switching", async () => {
    const t = setup();
    await t.player.open(request);
    t.player.choose(0);
    t.ready();
    t.status({ buffering: true });
    jest.advanceTimersByTime(12_000);
    expect(t.player.getState().phase).toBe("failed");
    expect(t.last().uri).toBe("/api/stream/1");
  });

  test("sound without a picture counts as a failure", async () => {
    const t = setup();
    await t.player.open(request);
    t.ready([{ id: 1, type: "audio" }, { id: 1, type: "video", albumart: true }]);
    expect(t.last().uri).toBe("/api/stream/2");
  });

  test("a source chosen by hand isn't replaced", async () => {
    const t = setup();
    await t.player.open(request);
    t.ready();
    t.player.choose(0);
    t.player.failed({ id: t.last().id, message: "" });
    expect(t.player.getState()).toMatchObject({ phase: "failed", title: "This source won’t play" });
  });

  test("offline, it waits and goes on from the same place", async () => {
    const t = setup();
    await t.player.open(request);
    t.ready();
    t.player.progress({ id: t.last().id, position: 77, duration: 3600, buffered: 80 });
    t.world.online = false;
    t.player.failed({ id: t.last().id, message: "" });
    expect(t.player.getState().phase).toBe("offline");
    t.world.online = true;
    t.player.reconnected();
    expect(t.last()).toMatchObject({ uri: "/api/stream/1", startAt: 77 });
  });

  test("an end that comes too early is a broken connection", async () => {
    const t = setup();
    await t.player.open(request);
    t.ready();
    t.player.ended({ id: t.last().id, position: 900, duration: 3600 });
    expect(t.last()).toMatchObject({ uri: "/api/stream/2", startAt: 900 });
    t.ready();
    t.player.ended({ id: t.last().id, position: 3599, duration: 3600 });
    expect(t.player.getState().phase).toBe("ended");
    expect(t.names()).toContain("finished");
  });

  test("two stalls bring a smaller picture, a jump doesn't count", async () => {
    const t = setup();
    await t.player.open(request);
    t.ready([
      { id: 1, type: "video", "demux-h": 480 }, { id: 2, type: "video", "demux-h": 1080, selected: true },
      { id: 3, type: "video", "demux-h": 720 }, { id: 1, type: "audio" },
    ]);
    const stall = (now: number) => { t.world.now = now; t.status({ buffering: true }); t.status({ buffering: false }); };
    t.world.now = 1000;
    t.player.seek(100);
    stall(2000);
    stall(20_000);
    expect(t.names()).not.toContain("selectTrack");
    stall(40_000);
    expect(t.calls).toContainEqual(["selectTrack", "video", 3]);
  });

  test("a picture that stands still too long is given up, but not while paused", async () => {
    const t = setup();
    await t.player.open(request);
    t.ready();
    t.status({ buffering: true, paused: true });
    jest.advanceTimersByTime(20_000);
    expect(t.loads()).toHaveLength(1);
    t.status({ buffering: true });
    jest.advanceTimersByTime(12_001);
    expect(t.loads()).toHaveLength(2);
  });

  test("nothing found", async () => {
    const t = setup({ streams: [] });
    await t.player.open(request);
    await settled();
    expect(t.player.getState()).toMatchObject({ phase: "failed", title: "Nothing to play yet" });
  });

  test("closing stops the player and ignores what comes after", async () => {
    const t = setup();
    await t.player.open(request);
    const { id } = t.last();
    t.player.close();
    t.player.failed({ id, message: "" });
    expect(t.loads()).toHaveLength(1);
    expect(t.names().at(-1)).toBe("stop");
  });
});

describe("streams in several sizes", () => {
  const track = (id: number, type: "video" | "audio", program: number[], extra = {}) => ({ id, type, "program-ids": program, ...extra });
  const picked = (tracks: ReturnType<typeof track>[], picture: number) => {
    const calls: unknown[][] = [];
    const native = { selectTrack: (...args: unknown[]) => { calls.push(args); return Promise.resolve(); } };
    choosePicture(native, tracks, tracks.find((t) => t.type === "video" && t.id === picture)!);
    return calls;
  };

  test("the sound follows the picture when each size has its own", () => {
    const tracks = [
      track(1, "video", [0], { selected: true }), track(1, "audio", [0], { selected: true, lang: "en" }),
      track(2, "video", [1]), track(2, "audio", [1], { lang: "es" }), track(3, "audio", [1], { lang: "en" }),
    ];
    expect(sounds(tracks).map((t) => t.id)).toEqual([1]);
    expect(picked(tracks, 2)).toEqual([["video", 2], ["audio", 3]]);
  });

  test("shared sound stays as it is", () => {
    const tracks = [
      track(1, "video", [0], { selected: true }), track(2, "video", [1]),
      track(1, "audio", [0, 1], { lang: "en" }), track(2, "audio", [0, 1], { selected: true, lang: "es" }),
    ];
    expect(sounds(tracks)).toHaveLength(2);
    expect(picked(tracks, 2)).toEqual([["video", 2]]);
  });
});
