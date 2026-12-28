import { expect, test } from "bun:test";
import { mergeField } from "../src/core/merge";
import { parseMarkers, skipPoint, episodeKey } from "../src/player/episodes";
import { setMarkers } from "../src/core/store";

function merge(field: string, base: unknown, local: unknown, remote: unknown) {
  return JSON.parse(mergeField(field, JSON.stringify(base), JSON.stringify(local), JSON.stringify(remote)));
}

test("offline changes preserve other devices' additions and deletions", () => {
  const a = { mediaType: "movie", id: 1 },
    b = { mediaType: "tv", id: 1 },
    c = { mediaType: "movie", id: 2 };
  expect(merge("abc:my-list", [a], [a, b], [c])).toEqual([b, c]);
  expect(merge("ratings", { a: 1, b: 1 }, { b: 1 }, { a: 1, b: 2 })).toEqual({ b: 2 });
  expect(
    merge(
      "library",
      { x: { name: "Old", items: [a] } },
      { x: { name: "New", items: [a, b] } },
      { x: { name: "Old", items: [a, c] } },
    ),
  ).toEqual({ x: { name: "New", items: [a, b, c] } });
});

test("progress merges by title and episode, preserving a newer rewind", () => {
  const old = { updatedAt: 1, parts: { a: 20, b: 40 } };
  const newer = { updatedAt: 3, parts: { a: 10, b: 40 } };
  const other = { updatedAt: 2, parts: { a: 20, b: 60 } };
  expect(merge("progress", { x: old }, { x: other }, { x: newer, y: old })).toEqual({
    x: { updatedAt: 3, parts: { a: 10, b: 60 } },
    y: old,
  });
});

test("skip times are scoped to each episode and constrained to the video", () => {
  const episode = { mediaType: "tv", id: 991, season: 2, episode: 1 } as const;
  expect(parseMarkers("40,10,90", 120)).toBeNull();
  expect(parseMarkers("0,20,200", 120)).toBeNull();
  setMarkers(episodeKey(episode), parseMarkers("5, 20, 90", 120)!);
  expect(skipPoint(episode, 4, 120)).toBeNull();
  expect(skipPoint(episode, 5, 120)?.to).toBe(20);
  expect(skipPoint(episode, 20, 120)).toBeNull();
  expect(skipPoint(episode, 90, 120)?.label).toBe("Skip credits");
  expect(skipPoint({ ...episode, episode: 2 }, 5, 120)).toBeNull();
});

test("watching another episode later does not override a more recent rewind", () => {
  const progress = (episode: number, updatedAt: number, a: number, time: number) => ({
    show: { episode, updatedAt, parts: {
      "1x1": { position: a, updatedAt: time },
      ...(episode === 2 ? { "1x2": { position: 50, updatedAt } } : {}),
    } },
  });
  const base = progress(1, 100, 100, 100);
  const a = progress(2, 400, 200, 200);
  const b = progress(1, 300, 90, 300);
  for (const [local, remote] of [[a, b], [b, a]]) {
    expect(merge("guest:progress", base, local, remote)).toEqual(progress(2, 400, 90, 300));
  }
});
