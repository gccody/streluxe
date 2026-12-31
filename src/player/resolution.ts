import { preferredAudio, audioCode } from "./tracks";
import type { WatchResponse, WatchStream } from "../../shared/types";
import { fetchWatch, RequestError, type WatchOptions } from "../core/api";
import { preferences } from "../core/store";
import { refreshRanking, selectStreams } from "./selection";
import type { PlayRequest } from "./player";

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    }
    const timer = setTimeout(finish, ms);
    signal.addEventListener("abort", finish, { once: true });
  });
}

/** A stalled network request must eventually return control to the viewer. */
async function lookup(request: PlayRequest, options: WatchOptions & { signal: AbortSignal }) {
  const { mediaType, id, season, episode } = request;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (options.signal.aborted) cancel();
  else options.signal.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, options.snapshot ? 5_000 : 45_000);
  try {
    return await fetchWatch(mediaType, id, { ...options, season, episode, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted && !options.signal.aborted) throw new RequestError("Stream lookup timed out", 0);
    throw error;
  } finally {
    clearTimeout(timer);
    options.signal.removeEventListener("abort", cancel);
  }
}

/** Yield the first playable selection, then append new sources without changing the active index. */
export async function* resolveSources(request: PlayRequest, options: WatchOptions & { signal: AbortSignal },
  media: HTMLVideoElement): AsyncGenerator<WatchResponse> {
  const { mediaType, id } = request;
  const { signal } = options;
  const { bestQuality, audio: saved } = preferences();
  const audio = preferredAudio(saved);
  const language = audioCode(audio);
  const network = (navigator as Navigator & { connection?: { downlink?: number; saveData?: boolean } }).connection;
  const ordered = (list: WatchStream[]) => selectStreams(list, audio, bestQuality, {
    canPlay: type => !!media.canPlayType(type),
    series:mediaType==="tv"?id:undefined,
    downlink: network?.downlink,
    saveData: network?.saveData,
  });
  if (!bestQuality) refreshRanking();
  const first = await lookup(request, { ...options, language, fast: !bestQuality && !saved && (!language || language === "en") });
  const streams = ordered(first.streams);
  yield { ...first, streams };
  if (!first.partial) return;
  for (const ms of [3000, 7000, 12000, 18000]) {
    if (signal.aborted) return;
    await delay(ms,signal);
    if (signal.aborted) return;
    const next = await lookup(request, { signal, snapshot: true, language }).catch(() => null);
    if (signal.aborted) return;
    if (!next) continue;
    streams.push(...ordered(next.streams).filter(s => !streams.some(current => current.id === s.id)));
    yield { ...next, streams };
    if (!next.partial) return;
  }
}

export type Recovery = "offline" | "manual" | "next" | "refresh" | "interrupted" | "exhausted";

export function recovery(online: boolean, automatic: boolean, more: boolean, partial: boolean, played: boolean): Recovery {
  if (!online) return "offline";
  if (!automatic) return "manual";
  if (more) return "next";
  if (partial) return "refresh";
  return played ? "interrupted" : "exhausted";
}
