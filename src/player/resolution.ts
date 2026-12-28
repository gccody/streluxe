import type { WatchResponse, WatchStream } from "../../shared/types";
import { fetchWatch, type WatchOptions } from "../core/api";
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

/** Yield the first playable selection, then append new sources without changing the active index. */
export async function* resolveSources(request: PlayRequest, options: WatchOptions & { signal: AbortSignal },
  media: HTMLVideoElement): AsyncGenerator<WatchResponse> {
  const { mediaType,id,season,episode } = request;
  const { signal } = options;
  const { bestQuality, audio } = preferences();
  const network = (navigator as Navigator & { connection?: { downlink?: number; saveData?: boolean } }).connection;
  const ordered = (list: WatchStream[]) => selectStreams(list, audio, bestQuality, {
    canPlay: type => !!media.canPlayType(type),
    series:mediaType==="tv"?id:undefined,
    downlink: network?.downlink,
    saveData: network?.saveData,
  });
  if (!bestQuality) refreshRanking();
  const first = await fetchWatch(mediaType, id, { ...options, season, episode, fast: !bestQuality && !audio });
  const streams = ordered(first.streams);
  yield { ...first, streams };
  if (!first.partial) return;
  for (const ms of [3000, 7000, 12000, 18000]) {
    if (signal.aborted) return;
    await delay(ms,signal);
    if (signal.aborted) return;
    const next = await fetchWatch(mediaType,id,{ season, episode, signal, snapshot:true }).catch(() => null);
    if (!next || signal.aborted) return;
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
