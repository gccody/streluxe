import { expect, test } from "bun:test";
import type { WatchStream } from "../../shared/types";
import { BackgroundSaveError, DownloadManager, progressText, type DownloadIO, type DownloadRow, type Video } from "../src/core/downloads";

const video: Video = {
  item: {
    mediaType: "tv", id: 2, title: "Fixture", overview: "", posterPath: null, backdropPath: null,
    year: null, voteAverage: 0, genres: [],
  },
  season: 1, episode: 4, profileId: "main", profileName: "Me",
};
const source: WatchStream = {
  id: 1, source: "source", provider: "Fixture", label: "", quality: 720, qualityLabel: "720p", format: "mkv",
  playUrl: "/api/stream/1", size: 1000, duration: null, bandwidth: null, width: null, height: null, checkedAt: 0,
};

function setup() {
  const disk = new Map<string, number>();
  const background: boolean[] = [];
  const written: DownloadRow[][] = [];
  const tasks: { write(n: number): void; finish(): void; fail(): void; signal: AbortSignal }[] = [];
  const io: DownloadIO = {
    save(rows) { written.push(structuredClone(rows)); },
    resolve: async () => [source],
    free: () => 100 * 1024 ** 2,
    size: (name) => disk.get(name) ?? 0,
    remove(name) { disk.delete(name); },
    move(from, to) {
      disk.set(to, disk.get(from)!);
      disk.delete(from);
    },
    background(active) { background.push(active); },
    transfer(row, signal, progress) {
      const { promise, resolve, reject } = Promise.withResolvers<boolean>();
      signal.addEventListener("abort", () => reject(new Error("Cancelled")));
      tasks.push({
        write(n) { disk.set(row.file + ".part", n); progress(n, row.total); },
        finish() { resolve(true); },
        fail() { reject(new Error("Disconnected")); },
        signal,
      });
      return {
        start: () => promise,
        pause: async () => resolve(false),
        cancel: () => reject(new Error("Cancelled")),
        finish() {},
      };
    },
  };
  const owner = new DownloadManager(io, []);
  return { owner, io, disk, background, written, tasks };
}

test("pause, resume after reopening, complete and delete", async () => {
  const { owner, io, written, disk, tasks, background } = setup();
  const first = owner.add(video);
  await Promise.resolve();
  const row = owner.find(video)!;
  tasks[0].write(345);
  expect(progressText(row)).toContain("34%");
  await owner.pause(row);
  await first;
  expect(row.state).toBe("paused");
  expect(disk.get(row.file + ".part")).toBe(345);
  owner.close();
  const reopened = new DownloadManager(io, written.at(-1)!);
  const restored = reopened.find(video)!;
  expect(restored.bytes).toBe(345);
  const next = reopened.run(restored);
  tasks[1].write(1000);
  tasks[1].finish();
  await next;
  expect(restored.state).toBe("ready");
  expect(disk.get(row.file)).toBe(1000);
  expect(background).toEqual([true, false, true, false]);
  reopened.remove(restored);
  expect(disk.size).toBe(0);
  expect(reopened.rows).toEqual([]);
});

test("session exit cancels active transfers and never writes into a successor's library", async () => {
  const { owner, written, tasks, background } = setup();
  const first = owner.add(video);
  const next = owner.add({ ...video, profileId: "alice" });
  await Promise.resolve();
  expect(owner.add(video)).toBeUndefined();
  expect(owner.rows).toHaveLength(2);
  tasks[0].write(128);
  owner.remove(owner.find(video)!);
  expect(tasks[0].signal.aborted).toBe(true);
  expect(background).toEqual([true]);
  owner.close();
  const count = written.length;
  await Promise.all([first, next]);
  expect(written).toHaveLength(count);
  expect(tasks[1].signal.aborted).toBe(true);
  expect(background).toEqual([true, false]);
});

test("cancelling during lookup prevents late results from starting a transfer", async () => {
  const { owner, tasks } = setup();
  const first = owner.add(video);
  owner.remove(owner.find(video)!);
  await first;
  expect(tasks).toHaveLength(0);
  expect(owner.rows).toHaveLength(0);
});

test("rejects playlists, external URLs and malformed stream paths", async () => {
  const { owner, io, tasks } = setup();
  io.resolve = async () => [
    { ...source, format: "hls" }, { ...source, playUrl: "https://example.test/video" },
    { ...source, playUrl: "/api/stream/1/../../account" },
  ];
  await owner.add(video);
  expect(tasks).toHaveLength(0);
  expect(owner.find(video)?.message).toContain("No downloadable");
});

test("low storage blocks new transfers and interrupts ones of unknown length", async () => {
  const { owner, io, tasks } = setup();
  io.free = () => 10;
  await owner.add(video);
  const row = owner.find(video)!;
  expect(row.message).toContain("space");
  expect(tasks).toHaveLength(0);
  io.free = () => 100 * 1024 ** 2;
  io.resolve = async () => [{ ...source, size: null }];
  const second = owner.run(row);
  await Promise.resolve();
  io.free = () => 1;
  tasks[0].write(10 * 1024 ** 2);
  await second;
  expect(row.state).toBe("failed");
  expect(row.message).toContain("space");
});

test("interruptions retain partial data, replacement sources and incorrect file sizes discard it", async () => {
  const { owner, io, disk, tasks } = setup();
  const first = owner.add(video);
  await Promise.resolve();
  tasks[0].write(100);
  tasks[0].fail();
  await first;
  const row = owner.find(video)!;
  expect(row.state).toBe("failed");
  expect(row.bytes).toBe(100);
  const original = row.file;
  io.resolve = async () => [{ ...source, id: 2, format: "mp4", playUrl: "/api/stream/2" }];
  const second = owner.run(row);
  await Promise.resolve();
  expect(disk.has(original + ".part")).toBe(false);
  tasks[1].write(900);
  tasks[1].finish();
  await second;
  expect(row.message).toContain("Incomplete");
  expect(disk.size).toBe(0);
});

test("iOS background save denial offers foreground retry without spending more data", async () => {
  const { owner, io } = setup();
  const attempts: boolean[] = [];
  io.transfer = row => ({
    async start() {
      attempts.push(!!row.foreground);
      if (!row.foreground) throw new BackgroundSaveError();
      return false;
    },
    cancel() {}, finish() {}, async pause() {},
  });
  await owner.add(video);
  const row = owner.find(video)!;
  expect(row.message).toContain("Retry with the app open");
  expect(attempts).toEqual([false]);
  await owner.run(row);
  expect(attempts).toEqual([false, true]);
});
