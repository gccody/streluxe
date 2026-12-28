import type { WatchStream } from "./types";

/** A complete lookup after an early offer fails is still the same playback request. */
export interface Continuation {
  at: number;
  tried: WatchStream[];
}

export function freshOffers(streams: WatchStream[], retry?: Continuation): WatchStream[] {
  if (!retry) return streams;
  const tried = new Set(retry.tried.map((s) => s.id));
  const fresh = streams.filter((s) => !tried.has(s.id));
  // A renewed URL can keep the same stream ID. Try it only if nothing else turned up.
  return fresh.length ? fresh : streams;
}
