import type { WatchResponse, WatchStream } from "#shared/types";
import { freshOffers, type Continuation } from "../../../shared/recovery";
import type { NativeTrack, PlayerRef, ProgressEvent, ReadyEvent, Source, StatusEvent } from "streluxe-player";

/**
 * One controller owns what is playing: which source, where in it, and what happens when it fails.
 * It knows nothing of React or the phone, so all of that can be tested.
 */

export interface PlayRequest {
  mediaType: "movie" | "tv";
  id: number;
  season: number | null;
  episode: number | null;
}

export type Phase =
  | "finding" // Looking for sources.
  | "loading" // A source is chosen, but there's no picture yet.
  | "ready"
  | "offline"
  | "failed"
  | "ended";

export interface PlayerState {
  phase: Phase;
  /** What to tell the viewer while there's no picture. */
  title: string;
  message: string;
  streams: WatchStream[];
  response: WatchResponse | null;
  active: number;
  position: number;
  duration: number;
  buffered: number;
  paused: boolean;
  buffering: boolean;
  width: number;
  height: number;
  tracks: NativeTrack[];
  info: ReadyEvent | null;
}

type Metric = "started" | "failed" | "interrupted" | "stall";

export interface PlayerDeps {
  native(): PlayerRef | null;
  resolve(request: PlayRequest, refresh: boolean, signal: AbortSignal): AsyncIterable<WatchResponse>;
  source(stream: WatchStream): Omit<Source, "id" | "startAt">;
  startPosition(): number;
  online(): boolean;
  explain(error: unknown): string;
  stats?: { fallback():void; reset():void; pause():void; play():void; tick():void };
  metric(stream: WatchStream, event: Metric, ms: number): void;
  /** Remember how a source did, for the next time there's a choice. */
  record(stream: WatchStream, startup?: number): void;
  patience(stream: WatchStream): number;
  recovery(online: boolean, automatic: boolean, more: boolean, partial: boolean, played: boolean):
    "offline" | "manual" | "next" | "refresh" | "interrupted" | "exhausted";
  save(): void;
  /** Take the viewer's languages and picture size, once the tracks are known. */
  settle(state: PlayerState): void;
  resumed(position: number): void;
  finished(): void;
  now(): number;
}

/** How long the picture may stand still before the next source gets its turn. */
const PATIENCE = 12_000;
/** Two stalls within this time, and a smaller picture is the better one. */
const STALLS_WITHIN = 90_000;

const EMPTY: PlayerState = {
  phase: "finding", title: "", message: "", streams: [], response: null, active: 0, position: 0, duration: 0,
  buffered: 0, paused: false, buffering: false, width: 0, height: 0, tracks: [], info: null,
};

export const parseTracks = (json: string): NativeTrack[] => {
  try {
    const list = JSON.parse(json) as unknown;
    return Array.isArray(list) ? (list as NativeTrack[]) : [];
  } catch {
    return [];
  }
};

/** The sizes a stream comes in, best first. A cover picture isn't one. */
export const pictures = (tracks: NativeTrack[]): NativeTrack[] =>
  tracks
    .filter((track) => track.type === "video" && !track.image && !track.albumart)
    .sort((a, b) => (b["demux-h"] ?? 0) - (a["demux-h"] ?? 0) || (b["hls-bitrate"] ?? 0) - (a["hls-bitrate"] ?? 0));

const programs = (track: NativeTrack | undefined): number[] => track?.["program-ids"] ?? [];

/** The sound that belongs to a picture: in some streams every size comes with its own copy. */
export function sounds(tracks: NativeTrack[], picture = pictures(tracks).find((track) => track.selected)): NativeTrack[] {
  const audio = tracks.filter((track) => track.type === "audio");
  const own = audio.filter((track) => programs(track).some((id) => programs(picture).includes(id)));
  return own.length ? own : audio;
}

/** Another size, with the sound that goes with it, so that only one version is being downloaded. */
export function choosePicture(native: Pick<PlayerRef, "selectTrack"> | null | undefined, tracks: NativeTrack[], picture: NativeTrack): void {
  void native?.selectTrack("video", picture.id);
  const audio = tracks.filter((track) => track.type === "audio");
  const playing = audio.find((track) => track.selected);
  const fitting = sounds(tracks, picture);
  if (!playing || fitting.includes(playing)) return;
  const same = fitting.find((track) => track.lang === playing.lang && track.title === playing.title)
    ?? fitting.find((track) => track.lang === playing.lang) ?? fitting[0];
  if (same) void native?.selectTrack("audio", same.id);
}

export function createController(deps: PlayerDeps) {
  let state = EMPTY;
  const listeners = new Set<() => void>();
  let request: PlayRequest | null = null;
  let abort: AbortController | null = null;
  /** Counts the attempts at playing something: what belongs to an earlier one is out of date. */
  let attempt = 0;
  let requestedAt = 0;
  let startedAt = 0;
  let measured = false;
  /** Whether any source has played, so that a later failure isn't blamed on them. */
  let played = false;
  let continuing = false;
  let automatic = true;
  let startAt = 0;
  let announce = false;
  let seekingUntil = 0;
  let stalls: number[] = [];
  let goOn: (() => void) | null = null;
  let slowTimer: ReturnType<typeof setTimeout> | undefined;
  let stuckTimer: ReturnType<typeof setTimeout> | undefined;

  function set(patch: Partial<PlayerState>): void {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  }

  const current = (): WatchStream | undefined => state.streams[state.active];
  const mine = (event: { id: number }): boolean => event.id === attempt;

  function halt(): void {
    deps.stats?.pause();
    attempt++;
    goOn = null;
    clearTimeout(slowTimer);
    clearTimeout(stuckTimer);
    stuckTimer = undefined;
    void deps.native()?.stop();
  }

  function fail(title: string, message: string): void {
    halt();
    set({ phase: "failed", title, message, buffering: false });
  }

  /** Without a connection no source is to blame: wait for it, and go on from there. */
  function awaitConnection(then: () => void): void {
    halt();
    goOn = then;
    set({ phase: "offline", title: "", message: "You’re offline. Playback goes on when you’re back.", buffering: false });
  }

  function start(index: number, options: { automatic: boolean; at: number }): void {
    const stream = state.streams[index];
    if (!stream) return;
    halt();
    automatic = options.automatic;
    if (!automatic) deps.stats?.reset();
    startAt = options.at;
    measured = false;
    seekingUntil = -1;
    stalls = [];
    startedAt = deps.now();
    set({
      phase: "loading", title: "", message: `Loading ${stream.qualityLabel} from ${stream.provider}…`, active: index,
      position: options.at, buffered: 0, buffering: false, paused: false, tracks: [], info: null, width: 0, height: 0,
    });
    const id = attempt;
    const more = automatic && (index + 1 < state.streams.length || !!state.response?.partial);
    slowTimer = setTimeout(() => id === attempt && giveUp(), more ? deps.patience(stream) : 20_000);
    deps.native()?.load({ ...deps.source(stream), id, startAt: options.at }).catch(() => {
      if (id === attempt) giveUp();
    });
  }

  /** This source won't do: on to the next one, or tell the viewer. */
  function giveUp(): void {
    const stream = current();
    if (!stream) return;
    const index = state.active;
    const at = state.phase === "ready" ? state.position : startAt;
    deps.save();
    const online = deps.online();
    if (online) {
      deps.record(stream);
      deps.metric(stream, measured ? "interrupted" : "failed", 0);
    }
    const more = automatic && index + 1 < state.streams.length;
    switch (deps.recovery(online, automatic, more, !!state.response?.partial && !continuing, played)) {
      case "offline": return awaitConnection(() => start(index, { automatic, at }));
      case "next": deps.stats?.fallback(); return start(index + 1, { automatic: true, at });
      case "refresh":
        deps.stats?.fallback();
        return void open(request!, true, { at, tried: state.streams });
      case "manual":
        return fail("This source won’t play", `${stream.provider} didn’t work here. Choose another source, or try again.`);
      case "interrupted":
        return fail("Playback stopped", "No sources are responding. Check your connection and try again.");
      case "exhausted":
        return fail("This title won’t play", "None of the available sources plays at the moment.");
    }
  }

  async function open(next: PlayRequest, refresh = false, retry?: Continuation): Promise<void> {
    if (request) deps.save();
    halt();
    abort?.abort();
    abort = new AbortController();
    const { signal } = abort;
    continuing = !!retry;
    if (!retry) {
      deps.stats?.reset();
      requestedAt = deps.now();
      played = false;
    }
    request = next;
    state = EMPTY;
    set({ phase: "finding", message: "Finding the best stream…" });
    slowTimer = setTimeout(() => {
      if (!signal.aborted && state.phase === "finding") {
        set({ message: "Still looking. The first time can take a little longer." });
      }
    }, 9000);
    try {
      let first = true;
      for await (const response of deps.resolve(next, refresh, signal)) {
        if (signal.aborted) return;
        const streams = freshOffers(response.streams, retry);
        set({ response, streams });
        if (!streams.length) {
          const what = next.episode === null ? "this title" : "this episode";
          return fail("Nothing to play yet", `No source has ${what} at the moment. It may turn up later.`);
        }
        if (first) {
          first = false;
          const at = retry?.at ?? deps.startPosition();
          announce = at > 0 && !played;
          start(0, { automatic: true, at });
        }
      }
    } catch (error) {
      if (signal.aborted) return;
      // What was found already goes on playing.
      if (state.streams.length) return;
      if (deps.online()) fail("Couldn’t look for streams", deps.explain(error));
      else awaitConnection(() => void open(next, refresh, retry));
    }
  }

  function buffering(on: boolean): void {
    if (!on) {
      clearTimeout(stuckTimer);
      stuckTimer = undefined;
      return;
    }
    if (stuckTimer !== undefined) return;
    const id = attempt;
    stuckTimer = setTimeout(() => {
      stuckTimer = undefined;
      if (id === attempt && !state.paused) giveUp();
    }, PATIENCE);
  }

  /** The connection can't keep up: go one size down, if the stream has one. */
  function stalled(): void {
    const stream = current();
    if (stream) deps.metric(stream, "stall", 0);
    const now = deps.now();
    stalls = [...stalls.filter((at) => now - at < STALLS_WITHIN), now];
    if (stalls.length < 2) return;
    stalls = [];
    const sizes = pictures(state.tracks);
    const at = sizes.findIndex((track) => track.selected);
    const smaller = at < 0 ? undefined : sizes[at + 1];
    if (smaller) choosePicture(deps.native(), state.tracks, smaller);
  }

  function seek(seconds: number): void {
    if (state.phase !== "ready" && state.phase !== "ended") return;
    const to = Math.max(0, state.duration > 0 ? Math.min(state.duration, seconds) : seconds);
    seekingUntil = deps.now() + 5000;
    set({ position: to, phase: "ready" });
    void deps.native()?.seek(to);
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    open,
    /** A source the viewer picked: no other one takes its place without asking. */
    choose(index: number) {
      start(index, { automatic: false, at: state.position || deps.startPosition() });
    },
    retry() {
      if (request) void open(request, true);
    },
    reconnected() {
      const then = goOn;
      goOn = null;
      then?.();
    },
    // Native playback owns audio focus and PiP. Only checkpoint here, so entering
    // the system window never forces a pause or starts another source.
    checkpoint() {
      if (request && state.phase === "ready") deps.save();
    },
    close() {
      deps.save();
      abort?.abort();
      halt();
      request = null;
    },
    seek,
    skip: (seconds: number) => seek(state.position + seconds),
    toggle() {
      if (state.phase === "ended") {
        seek(0);
        void deps.native()?.play();
      } else if (state.phase === "ready") {
        void (state.paused ? deps.native()?.play() : deps.native()?.pause());
      }
    },
    replay() {
      seek(0);
      void deps.native()?.play();
    },

    // ---------- What the player reports ----------

    ready(event: ReadyEvent) {
      if (!mine(event) || state.phase !== "loading") return;
      const tracks = parseTracks(event.tracks);
      // Sound alone isn't what anyone came for.
      if (!pictures(tracks).length || !event.videoCodec) return giveUp();
      clearTimeout(slowTimer);
      const stream = current()!;
      measured = true;
      deps.record(stream, deps.now() - startedAt);
      deps.metric(stream, "started", deps.now() - (played ? startedAt : requestedAt));
      played = true;
      set({
        phase: "ready", message: "", duration: event.duration, position: event.position, width: event.width,
        height: event.height, tracks, info: event,
      });
      deps.settle(state);
      // A source shorter than the place that was saved starts from the beginning.
      if (startAt > 0 && event.duration > 0 && startAt >= event.duration - 5) seek(0);
      else if (announce && startAt > 0) deps.resumed(startAt);
      announce = false;
    },
    progress(event: ProgressEvent) {
      if (!mine(event) || state.phase !== "ready") return;
      deps.stats?.tick();
      set({
        position: event.position, buffered: event.buffered, duration: event.duration || state.duration,
      });
    },
    status(event: StatusEvent) {
      if (!mine(event) || (state.phase !== "ready" && state.phase !== "ended")) return;
      const stopped = event.buffering && (!state.buffering || state.paused);
      const countStall = !event.paused && !event.ended && deps.online() && deps.now() > seekingUntil;
      if (event.paused || event.ended || (event.buffering && !countStall)) deps.stats?.pause();
      else if (!event.buffering) deps.stats?.play();
      if (event.paused && !state.paused) deps.save();
      set({
        paused: event.paused, buffering: event.buffering,
        width: event.width || state.width, height: event.height || state.height,
        phase: state.phase === "ended" && !event.ended ? "ready" : state.phase,
      });
      buffering(event.buffering && !event.paused && !event.ended);
      // Waiting after a jump is normal; waiting in the middle of a scene isn't.
      if (stopped && countStall) stalled();
    },
    tracks(event: { id: number; tracks: string }) {
      if (mine(event) && state.phase !== "loading") set({ tracks: parseTracks(event.tracks) });
    },
    ended(event: { id: number; position: number; duration: number }) {
      if (!mine(event) || state.phase === "ended") return;
      clearTimeout(stuckTimer);
      stuckTimer = undefined;
      // A connection that breaks off looks like the end, only too early.
      if (event.duration > 0 && event.position < event.duration - Math.max(15, event.duration * 0.02)) {
        set({ position: event.position });
        return giveUp();
      }
      deps.stats?.pause();
      set({ phase: "ended", position: event.duration || event.position, buffering: false });
      deps.save();
      deps.finished();
    },
    failed(event: { id: number; message: string }) {
      if (mine(event)) giveUp();
    },
  };
}

export type Controller = ReturnType<typeof createController>;
