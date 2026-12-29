import { afterEach, expect, test } from "bun:test";
import { episodeKey, skipState } from "../src/player/episodes";
import { loadSegments, readSegments, type Segment } from "../src/player/segments";
import { setMarkers } from "../src/core/store";
import { fallbackSegments } from "../worker/segments";
import type { Env } from "../worker/env";

const original = globalThis.fetch;
afterEach(() => { globalThis.fetch = original; });
const tv = { mediaType: "tv", id: 4567, season: 1, episode: 2 } as const;
const movie = { mediaType: "movie", id: 1726, season: null, episode: null } as const;
const data = {
  intro: [{ start_ms: null, end_ms: 10500 }],
  credits: [{ start_ms: 70000, end_ms: 90000 }, { start_ms: 97000, end_ms: null }],
};

test("credit ranges preserve the scene, even within the usual next episode countdown", () => {
  const segments = readSegments(data, 100);
  const at = (time: number) => skipState(tv, time, 100, segments);
  expect(at(0).point).toEqual({ label: "Skip intro", to: 10.5 });
  expect(at(10.5).point).toBeNull();
  expect(at(70)).toEqual({ point: { label: "Skip credits", to: 90 }, offerNext: false });
  expect(at(93)).toEqual({ point: null, offerNext: false });
  expect(at(97)).toEqual({ point: { label: "Skip credits", to: 99.75 }, offerNext: true });
  expect(skipState(tv, 93, 100).offerNext).toBeTrue();
  expect(skipState(tv, 98, 100, segments.slice(0, 2)).offerNext).toBeFalse();
});

test("manual overrides stay scoped and preserve the end of each credits block", () => {
  const request = { ...tv, episode: 3 };
  const ranges = readSegments(data, 100);
  setMarkers(episodeKey(request), { start: 3, end: 15, credits: 75 });
  expect(skipState(request, 1, 100, ranges).point).toBeNull();
  expect(skipState(request, 5, 100, ranges).point?.to).toBe(15);
  expect(skipState(request, 72, 100, ranges).point).toBeNull();
  expect(skipState(request, 78, 100, ranges).point?.to).toBe(90);
  expect(skipState(request, 91, 100, ranges).point).toBeNull();
  expect(skipState(tv, 72, 100, ranges).point?.to).toBe(90);
});

test("rejects other cuts, malformed markers and non-finite runtimes", () => {
  expect(readSegments({ ...data, group_duration_ms: 300000 }, 100)).toEqual([]);
  expect(readSegments(data, Infinity)).toEqual([]);
  expect(readSegments({ credits: [null, {}, {start_ms: 12}, {start_ms: 0, end_ms: null},
    {start_ms: -1, end_ms: 500}, {start_ms: 400, end_ms: 300}, {start_ms: 20, end_ms: 700000}],
    intro: [{start_ms: "0", end_ms: 2000}], recap: [{start_ms: null, end_ms: null}] }, 100)).toEqual([]);
});

test("movie lookups are anonymous and use only the primary provider for a match", async () => {
  const calls: [string, RequestInit | undefined][] = [];
  globalThis.fetch = (async (input, init) => {
    calls.push([String(input), init]);
    return Response.json(data);
  }) as typeof fetch;
  const results: Segment[][] = [];
  await loadSegments(movie, 100.5, new AbortController().signal, ranges => results.push(ranges));
  expect(calls).toHaveLength(1);
  expect(calls[0][0]).toBe("https://api.theintrodb.org/v4/media?tmdb_id=1726&duration_ms=100500&details=true");
  expect(calls[0][1]?.credentials).toBe("omit");
  expect(results[0]).toHaveLength(3);
});

test("fallback supplies missing kinds only and skips conflicting ranges", async () => {
  globalThis.fetch = (async input => Response.json(String(input).startsWith("https:")
    ? { intro: data.intro }
    : { ...data, intro: [{start_ms: 0, end_ms: 30000}], recap: [{start_ms: 5000, end_ms: 15000}] })) as typeof fetch;
  const results: Segment[][] = [];
  await loadSegments(tv, 100, new AbortController().signal, ranges => results.push(ranges));
  expect(results.map(r => r.length)).toEqual([1, 3]);
  expect(results[1]).toEqual(readSegments(data, 100));
});

test("a late response after a source change cannot update the player", async () => {
  const controller = new AbortController();
  globalThis.fetch = (async () => {
    controller.abort();
    return Response.json(data);
  }) as typeof fetch;
  await loadSegments(tv, 100, controller.signal, () => { throw new Error("stale result"); });
});

test("provider errors leave normal playback intact", async () => {
  const calls: string[] = [];
  globalThis.fetch = (async input => { calls.push(String(input)); return new Response("", {status: 503}); }) as typeof fetch;
  await loadSegments(tv, 100, new AbortController().signal, ranges => expect(ranges).toEqual([]));
  expect(calls[1]).toBe("/api/segments/tv/4567?season=1&episode=2");
});

test("Worker translates TMDB identity and caps IntroDB credits before the post-credit scene", async () => {
  const calls: string[] = [];
  globalThis.fetch = (async input => {
    calls.push(String(input));
    return Response.json(calls.length === 1 ? { imdb_id: "tt0371746" } : {
      imdb_id: "tt0371746", is_movie: true, outro: { start_ms: 70000, end_ms: 100000 },
      post_credits: { start_ms: 90000, end_ms: 99000 }, intro: { start_ms: 90000, end_ms: 99000 },
    });
  }) as typeof fetch;
  const result = await fallbackSegments({ TMDB_READ_TOKEN: "test" } as Env, "movie", 1726, 0, 0);
  expect(new URL(calls[0]).pathname).toBe("/3/movie/1726/external_ids");
  expect(calls[1]).toBe("https://api.introdb.app/segments?imdb_id=tt0371746&is_movie=true");
  expect(result).toEqual({ credits: [{ start_ms: 70000, end_ms: 90000 }], intro: [], recap: [] });
});
