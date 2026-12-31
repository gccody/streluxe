import { audioCode, preferredAudio } from "#web/player/tracks";
import { requireNativeModule } from "expo";
import { DownloadTask, File, Paths, type DownloadTaskOptions } from "expo-file-system";
import { Platform } from "react-native";
import { viewer } from "#web/core/account";
import { fetchWatch } from "#web/core/api";
import { preferences, profiles, readHistory, saveProgress, titleKey } from "#web/core/store";
import { DownloadManager, BackgroundSaveError, videoKey, type DownloadIO, type DownloadRow, type Position } from "./downloads";
import { deviceRead, deviceWrite, warnSync } from "./platform";
import { onSessionChange, session } from "./session";

let manager: DownloadManager | null = null;
let connected = false;

onSessionChange(() => {
  manager?.close();
  manager = null;
  connected = false;
});

export const localFile = (name: string) => new File(Paths.document, name);

function device(index: string, server: string, cookie: string): DownloadIO {
  // URLSession's opaque resume data can contain the original Cookie header.
  // Keep it in memory only. Android's resume data is the on-disk byte count.
  const paused = new Map<string, string>();
  const fallback = "ios-foreground-downloads-v1";
  let foregroundOnly = Platform.OS === "ios" && deviceRead(fallback) === "1";
  return {
    save: (rows) => deviceWrite(index, JSON.stringify(rows)),
    resolve: async ({ item, season, episode }, signal) =>
      (await fetchWatch(item.mediaType, item.id, { language: audioCode(preferredAudio(preferences().audio)), title: item.title, year: item.year, season, episode, signal })).streams,
    free: () => Paths.availableDiskSpace,
    size: (name) => localFile(name).size || 0,
    remove(name) {
      paused.delete(name);
      const file = localFile(name);
      if (file.exists) file.delete();
    },
    move: (from, to) => localFile(from).move(localFile(to)),
    background(active) {
      if (Platform.OS !== "android" && Platform.OS !== "ios") return;
      const service = requireNativeModule<{ setDownloading(active: boolean): boolean }>("StreluxePlayer");
      if (!service.setDownloading(active) && active) warnSync("Keep Streluxe open. Background downloading is unavailable.");
    },
    transfer(row, signal, progress) {
      const name = row.file + ".part";
      const file = localFile(name);
      const url = server + "/api/stream/" + row.source;
      const foreground = Platform.OS === "ios" && (foregroundOnly || row.foreground);
      if (foreground) row.message = "Keep the app open until this download finishes.";
      const options: DownloadTaskOptions = {
        headers: { Cookie: cookie }, signal,
        sessionType: foreground ? "foreground" : "background", deferBackgroundSessionCompletion: !foreground,
        onProgress: ({ bytesWritten, totalBytes }) => progress(bytesWritten, totalBytes),
      };
      const offset = file.size || 0;
      const resumeData = Platform.OS === "android" && offset > 0 && (!row.total || offset < row.total)
        ? String(offset) : paused.get(name);
      paused.delete(name);
      const task = resumeData
        ? DownloadTask.fromSavable({ url, fileUri: file.uri, isDirectory: false, resumeData }, options)
        : new DownloadTask(url, file, options);
      return {
        async start() {
          const completed = await (resumeData ? task.resumeAsync() : task.downloadAsync()).catch((error) => {
            // Some iOS installations deny moving a background session's
            // temporary file. Don't spend another transfer without consent.
            if (Platform.OS === "ios" && !foreground && /Failed to move downloaded file/i.test(String(error))) {
              foregroundOnly = true;
              try { deviceWrite(fallback, "1"); } catch { /* still retry in this session */ }
              throw new BackgroundSaveError();
            }
            throw error;
          });
          if (!completed && !signal.aborted && Platform.OS === "ios") {
            const state = task.savable();
            if (state.resumeData) paused.set(name, state.resumeData);
            else row.bytes = 0;
          }
          // Cancellation may race with native creation of the destination.
          if (signal.aborted && file.exists) file.delete();
          return !!completed;
        },
        pause: () => task.pauseAsync(),
        cancel: () => task.cancel(),
        finish() {
          if (task.state === "completed") {
            void task.acknowledgeBackgroundCompletionAsync().catch(() => {}).finally(() => task.release());
          } else task.release();
        },
      };
    },
  };
}

export function library() {
  const saved = session();
  if (!saved?.cookie || !saved.offlineAccount || viewer?.kids || (viewer && viewer.id !== saved.offlineAccount)) return null;
  if (!manager) {
    const index = "downloads-" + saved.offlineAccount;
    try {
      const rows: DownloadRow[] = JSON.parse(deviceRead(index) ?? "[]");
      manager = new DownloadManager(device(index, saved.server, saved.cookie), rows);
    } catch {
      // Preserve an unreadable index instead of replacing it with the next download.
      return null;
    }
  }
  return manager;
}

const journal = () => "download-progress-" + session()?.offlineAccount;

function pending(): Record<string, Position> {
  return JSON.parse(deviceRead(journal()) ?? "{}");
}

/** A cold offline launch has no shared account store yet. Replay after a successful connect. */
export function syncDownloads() {
  if (!library()) return;
  connected = true;
  try {
    const edits = Object.values(pending());
    if (!edits.length) return;
    const ids = new Set(profiles().map((p) => p.id));
    for (const edit of edits) if (ids.has(edit.profileId)) saveProgress(edit);
    deviceWrite(journal(), null);
  } catch {
    warnSync("Couldn’t restore offline watch progress.");
  }
}

export function startPosition(row: DownloadRow) {
  const video = row.video;
  if (video && connected) {
    const record = readHistory(video.profileId)[titleKey(video.item.mediaType, video.item.id)];
    const point = record?.parts[video.season === null ? "film" : video.season + "x" + video.episode];
    if (point && (point.updatedAt ?? record.updatedAt) >= (row.updatedAt ?? 0)) return point.done ? 0 : point.position;
  }
  return row.position;
}

export function savePosition(owner: DownloadManager, row: DownloadRow, at: number, duration: number, ended = false) {
  if (library() !== owner || !owner.rows.includes(row) || !Number.isFinite(at) || at < 0) return;
  row.updatedAt = Date.now();
  row.position = ended ? 0 : at;
  row.duration = duration;
  owner.changed();
  if (!row.video || !Number.isFinite(duration) || duration <= 0) return;
  const edit: Position = { ...row.video, updatedAt: row.updatedAt, position: ended ? duration : at, duration };
  if (connected) {
    if (profiles().some((p) => p.id === edit.profileId)) saveProgress(edit);
    return;
  }
  try {
    deviceWrite(journal(), JSON.stringify({ ...pending(), [videoKey(edit)]: edit }));
  } catch {
    warnSync("Free some space to sync offline watch progress.");
  }
}
