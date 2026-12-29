import type { Segment } from "#web/player/segments";
import type { TitleSummary, WatchStream } from "#shared/types";

export interface Video {
  item: TitleSummary;
  season: number | null;
  episode: number | null;
  profileId: string;
  profileName: string;
  seasons?: { number: number; episodes: number }[];
}

export function videoKey({ profileId, item, season, episode }: Video) {
  return [profileId, item.mediaType, item.id, season, episode].join(":");
}

export interface DownloadRow {
  file: string;
  label: string;
  // Downloads from the first version had no profile or title identifiers.
  video?: Video;
  source?: number;
  segments?: Segment[];
  state: "finding" | "active" | "pausing" | "paused" | "failed" | "ready";
  bytes: number;
  total: number;
  message?: string;
  foreground?: boolean;
  position: number;
  duration?: number;
  updatedAt?: number;
}

export type Position = Video & { position: number; duration: number; updatedAt: number };

export class BackgroundSaveError extends Error {}

export interface Transfer {
  start(): Promise<boolean>;
  pause(): Promise<void>;
  cancel(): void;
  finish(): void;
}

export interface DownloadIO {
  save(rows: DownloadRow[]): void;
  resolve(video: Video, signal: AbortSignal): Promise<WatchStream[]>;
  free(): number;
  size(file: string): number;
  remove(file: string): void;
  move(file: string, destination: string): void;
  transfer(row: DownloadRow, signal: AbortSignal, progress: (bytes: number, total: number) => void): Transfer;
  background(active: boolean): void;
}

export function sizeText(bytes: number) {
  if (bytes < 1024) return Math.floor(bytes) + " B";
  if (bytes < 1024 ** 2) return Math.ceil(bytes / 1024) + " KB";
  if (bytes < 1024 ** 3) return (bytes / 1024 ** 2).toFixed(1) + " MB";
  return (bytes / 1024 ** 3).toFixed(2) + " GB";
}

export function progressText(row: DownloadRow) {
  if (row.state === "finding") return "Looking for a file…";
  if (row.state === "pausing") return "Pausing…";
  if (row.state === "failed") return row.message ?? "Transfer interrupted";
  if (row.state === "ready") return sizeText(row.bytes);
  const label = row.state === "paused" ? "Paused" : "Downloading";
  return label + " · " + (row.total > 0 ? Math.min(100, Math.floor(100 * row.bytes / row.total)) + "%" : sizeText(row.bytes));
}

// Keep enough room to save the index and the account's sync journal.
const reserve = 16 * 1024 ** 2;
const validFile = /^video-\d+(?:-[a-z0-9]+)?\.(mp4|mkv|webm)$/;
const partial = (row: DownloadRow) => row.file + ".part";

/** Transfers belong to the signed-in session and keep going when the title screen closes. */
export class DownloadManager {
  private readonly active = new Map<DownloadRow, { abort: AbortController; task?: Transfer }>();
  private readonly listeners = new Set<() => void>();
  private version = 0;
  private closed = false;
  rows: DownloadRow[] = [];
  warning = "";

  constructor(private readonly io: DownloadIO, saved: DownloadRow[]) {
    for (const row of saved) {
      if (!row || !validFile.test(row.file) || typeof row.label !== "string") continue;
      const bytes = io.size(row.file);
      if (bytes > 0 && (!row.total || bytes === row.total)) {
        this.rows.push({ ...row, bytes, total: bytes, state: "ready" });
      } else if (row.video && row.state !== "ready") {
        // A process restart loses native task handles. Never play a partial file.
        this.rows.push({ ...row, state: "paused", bytes: io.size(partial(row)), message: undefined });
      }
    }
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  snapshot = () => this.version;

  changed(persist = true) {
    if (this.closed) return;
    if (persist) {
      try {
        this.io.save(this.rows);
        this.warning = "";
      } catch {
        this.warning = "Couldn’t save the download list. Free some space and try again.";
      }
    }
    this.version++;
    for (const listener of this.listeners) listener();
  }

  find(video: Video) {
    return this.rows.find((row) => row.video && videoKey(row.video) === videoKey(video));
  }

  add(video: Video) {
    if (this.closed || this.find(video)) return;
    const row: DownloadRow = {
      video,
      file: "video-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10) + ".mp4",
      label: video.item.title + (video.season === null ? "" : " · S" + video.season + " E" + video.episode),
      state: "finding", bytes: 0, total: 0, position: 0,
    };
    this.rows.unshift(row);
    return this.run(row);
  }

  async run(row: DownloadRow) {
    if (this.closed || !this.rows.includes(row) || !row.video || row.state === "ready" || this.active.has(row)) return;
    const abort = new AbortController();
    const job: { abort: AbortController; task?: Transfer } = { abort };
    if (!this.active.size) this.io.background(true);
    this.active.set(row, job);
    let issue = "";
    try {
      const resume = row.state === "paused" && row.source;
      row.message = undefined;
      if (!resume) {
        row.state = "finding";
        this.changed();
        const streams = await this.io.resolve(row.video, abort.signal);
        if (abort.signal.aborted) return;
        const eligible = streams.filter((s) => ["mp4", "mkv", "webm"].includes(s.format) &&
          Number.isSafeInteger(s.id) && s.id > 0 && s.playUrl === "/api/stream/" + s.id);
        const source = eligible.find((s) => s.id === row.source) ?? eligible[0];
        if (!source) {
          issue = "No downloadable file available.";
          return;
        }
        if (source.id !== row.source || (source.size && row.total && row.total !== source.size)) {
          this.io.remove(partial(row));
          row.bytes = 0;
        }
        row.file = row.file.replace(/\.[^.]+$/, "." + source.format);
        row.source = source.id;
        row.total = source.size ?? 0;
      }
      if (!Number.isSafeInteger(row.source) || !row.source || row.source < 1) throw Error();
      if (this.io.free() < reserve + Math.max(0, row.total - row.bytes)) {
        issue = "Not enough free space.";
        return;
      }
      row.state = "active";
      this.changed();
      if (this.warning) throw Error();
      let checked = 0;
      job.task = this.io.transfer(row, abort.signal, (bytes, total) => {
        if (abort.signal.aborted || row.state !== "active") return;
        row.bytes = bytes;
        if (!row.total && total > 0) row.total = total;
        if (bytes - checked >= 8 * 1024 ** 2) {
          checked = bytes;
          if (this.io.free() < reserve) {
            issue = "Not enough free space.";
            job.task?.cancel();
          }
        }
        this.changed(false);
      });
      const complete = await job.task.start();
      if (abort.signal.aborted || issue) return;
      if (!complete) {
        row.state = "paused";
        return;
      }
      const actual = this.io.size(partial(row));
      if (!actual || (row.total > 0 && row.total !== actual)) {
        this.io.remove(partial(row));
        row.bytes = 0;
        issue = "Incomplete file. Try again.";
        return;
      }
      this.io.move(partial(row), row.file);
      row.state = "ready";
      row.message = undefined;
      row.bytes = row.total = actual;
    } catch (error) {
      if (error instanceof BackgroundSaveError) {
        row.foreground = true;
        issue = "iOS couldn’t save the background transfer. Retry with the app open.";
      }
      issue ||= "Interrupted. Check storage and connection.";
    } finally {
      if (this.active.get(row) === job) {
        this.active.delete(row);
        if (!this.active.size) this.io.background(false);
        if (issue) {
          row.state = "failed";
          row.message = issue;
          row.bytes = this.io.size(partial(row));
        }
        this.changed();
      }
      job.task?.finish();
    }
  }

  async pause(row: DownloadRow) {
    const task = this.active.get(row)?.task;
    if (!task || row.state !== "active") return;
    row.state = "pausing";
    this.changed(false);
    try {
      await task.pause();
    } catch {
      if (row.state === "pausing") {
        row.state = "active";
        this.changed(false);
      }
    }
  }

  remove(row: DownloadRow) {
    if (this.closed || !this.rows.includes(row)) return;
    const job = this.active.get(row);
    this.active.delete(row);
    job?.abort.abort();
    if (job && !this.active.size) this.io.background(false);
    try {
      this.io.remove(partial(row));
      this.io.remove(row.file);
      this.rows = this.rows.filter((r) => r !== row);
      this.changed();
    } catch {
      if (job) row.state = "paused";
      this.warning = "Couldn’t remove file. Try again.";
      this.changed(false);
    }
  }

  close() {
    this.closed = true;
    for (const job of this.active.values()) job.abort.abort();
    if (this.active.size) this.io.background(false);
    this.active.clear();
    this.listeners.clear();
  }
}
