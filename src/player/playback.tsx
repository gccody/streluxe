import type Hls from "hls.js";
import type { WatchStream } from "../../shared/types";
import type { Continuation } from "../../shared/recovery";
import { Icon } from "../components/Title";
import { health } from "./health";
import { preferences } from "../core/store";
import type { PlayerHost } from "./player";
import { OFFLINE, type PlayerView } from "./PlayerShell";
import { clock } from "./progress";
import { recovery } from "./resolution";
import { patience, recordPlayback } from "./selection";
import { attachStream } from "./transport";

interface Controls {
  host: PlayerHost;
  video(): HTMLVideoElement | null;
  el(key: string): HTMLElement;
  mark(key: string, value: boolean): void;
  paint(view: PlayerView): void;
  wake(): void;
  paintTime(): void;
  paintPlaying(): void;
  seekTo(seconds: number): void;
  preferSound(): void;
  dropTrack(instance: Hls, part: string): boolean;
  save(): void;
  streams(): WatchStream[];
  partial(): boolean;
  refresh(retry: Continuation): void;
  clearTracks(): void;
  loadTracks(stream: number): void;
  updateOptions(): void;
}

/** How long a source may take to answer before the next one gets its turn. */
const PATIENCE = 12_000;

/** One controller owns the playback attempt, timers, transport, and recovery decisions. */
export function createPlayback(controls: Controls) {
  const { host, video, el, mark, paint, wake, paintTime, paintPlaying, seekTo, preferSound,
    dropTrack, save, streams, partial, refresh, clearTracks, updateOptions } = controls;
  let activeIndex = 0;
  let requestedAt = 0;
  let hls: Hls | null = null;

  let ready = false;
  /** Counts the attempts at playing something: what belongs to an earlier one is out of date. */
  let attempt = 0;
  /** Goes to the next source, as long as there is one. */
  let moveOn: (() => void) | null = null;
  /** Whether any of the sources has played, so that a later failure isn't blamed on them. */
  let played = false;
  let continuing = false;
  let measured = false;
  /** What to do once the connection is back, if that is all that's missing. */
  let goOn: (() => void) | null = null;
  /** Where playback picks up, until the viewer has been told about it. */
  let resumedAt = 0;
  let slowTimer: number | undefined;
  let stuckTimer: number | undefined;
  /** Since when the picture has stood still for want of data. */
  let stuckSince = 0;

  const stats = health();
  function metric(event: "started" | "failed" | "interrupted" | "stall", ms = 0) {
    const stream = streams()[activeIndex];
    if (stream) stats.metric(stream,event,ms);
  }

  function say(text: string, busy = true): void {
    el("curtain").classList.remove("is-hidden");
    el("searching").hidden = !busy;
    paint({ message: <p>{text}</p> });
  }

  function fail(title: string, text: string): void {
    stop();
    el("curtain").classList.remove("is-hidden");
    el("searching").hidden = true;
    paint({
      message: (
        <>
          <h3>{title}</h3>
          <p>{text}</p>
          <div className="actions">
            <button className="btn btn--primary" type="button" data-do="retry">
              <Icon name="replay" />
              <span>Try again</span>
            </button>
            {streams().length > 1 && (
              <button className="btn btn--secondary" type="button" data-do="options">
                <span>Choose a source</span>
              </button>
            )}
          </div>
        </>
      ),
    });
    wake();
  }

  /** Without a connection no source is to blame: wait for it, and go on from there. */
  function awaitConnection(then: () => void): void {
    stop();
    goOn = then;
    say(OFFLINE);
  }

  function stop(): void {
    stats.pause();
    attempt++;
    ready = false;
    goOn = moveOn = null;
    window.clearTimeout(slowTimer);
    mark("is-ready", false);
    setBuffering(false);
    clearTracks();
    hls?.destroy();
    hls = null;
    const media = video();
    if (!media) return;
    media.oncanplay = media.onplay = media.onpause = media.onplaying = media.onerror = media.onloadedmetadata = null;
    media.pause();
    media.removeAttribute("src");
    media.load();
  }

  /** The picture stands still for want of data. A source that takes too long over it is left for the next. */
  function setBuffering(on: boolean): void {
    mark("is-buffering", on);
    if (!on) {
      window.clearTimeout(stuckTimer);
      stuckTimer = undefined;
      stuckSince = 0;
      return;
    }
    // Multiple waiting events can arrive for one stall. Keep the original deadline.
    if (stuckTimer !== undefined) return;
    stuckSince = performance.now();
    stuckTimer = window.setTimeout(() => {
      stuckTimer = undefined;
      if (!video()?.paused) moveOn?.();
    }, PATIENCE);
  }

  function begin(media: HTMLVideoElement, refused?: () => void): void {
    const mine = attempt;
    media.play().catch((error: unknown) => {
      if (mine !== attempt) return;
      if (error instanceof DOMException && error.name === "NotAllowedError") refused?.();
      paintPlaying();
      wake();
    });
  }

  function start(index: number, options: { fallback: boolean; at: number }): void {
    const stream = streams()[index];
    const media = video();
    if (!stream || !media) return;
    stop();
    if (!options.fallback) stats.reset();
    const mine = attempt;
    const another = () => options.fallback && index + 1 < streams().length;
    let startedAt = performance.now();
    measured = false;
    activeIndex = index;
    updateOptions();
    const loading = `Loading ${stream.qualityLabel} from ${stream.provider}…`;
    say(loading);

    const giveUp = (): void => {
      if (mine !== attempt) return;
      const at = measured ? media.currentTime : options.at;
      save();
      if (navigator.onLine) {
        recordPlayback(stream);
        metric(measured ? "interrupted" : "failed");
      }
      switch (recovery(navigator.onLine, options.fallback, another(), partial() && !continuing, played)) {
        case "offline": return awaitConnection(() => start(index, { ...options, at }));
        case "next": stats.fallback(); return start(index + 1, { fallback: true, at });
        case "refresh":
          stats.fallback();
          return refresh({ at, tried: streams() });
        case "manual": return fail("This source won’t play", `${stream.provider} didn’t work here. Choose another source, or try again.`);
        case "interrupted": return fail("Playback stopped", "No sources are responding. Check your connection and try again.");
        case "exhausted": return fail("This source won’t play", "None of the available sources plays in this browser.");
      }
    };
    moveOn = giveUp;
    const arm = () => {
      window.clearTimeout(slowTimer);
      slowTimer = window.setTimeout(giveUp, another() || partial() ? patience(stream) : 20_000);
    };
    arm();

    let refused = false;
    let blockedAt: number | undefined;
    const setReady = (): void => {
      ready = true;
      mark("is-ready", true);
      el("curtain").classList.toggle("is-hidden", !refused);
    };
    const show = (): void => {
      setReady();
      paintTime();
      paintPlaying();
      if (resumedAt > 0 && inPlace) {
        host.tell(`Resumed at ${clock(resumedAt)}`, { label: "Start over", run: () => seekTo(0) });
      }
      resumedAt = 0;
    };
    /** Opened by its address, browsers want a press before they let out any sound. Some load nothing until then. */
    const askForPress = (): void => {
      if (mine !== attempt) return;
      refused = true;
      blockedAt = performance.now();
      window.clearTimeout(slowTimer);
      setReady();
      el("searching").hidden = true;
      paint({
        message: (
          <button className="player-start" type="button" data-do="toggle" aria-label="Play">
            <Icon name="play" />
          </button>
        ),
      });
    };

    /** A source shorter than the place that was saved starts from the beginning. */
    const within = (duration: number): boolean => options.at > 0 && options.at < duration - 5;
    let inPlace = false;
    media.onloadedmetadata = () => {
      controls.loadTracks(stream.id);
      media.playbackRate = preferences().speed;
      inPlace = within(media.duration);
      if (inPlace) media.currentTime = options.at;
    };
    media.oncanplay = show;
    media.onpause = () => {
      if (measured || !media.paused || !ready || blockedAt !== undefined) return;
      blockedAt = performance.now();
      window.clearTimeout(slowTimer);
    };
    media.onplay = () => {
      if (blockedAt !== undefined) {
        const waiting = performance.now() - blockedAt;
        startedAt += waiting;
        requestedAt += waiting;
        blockedAt = undefined;
        arm();
        if (refused && media.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) say(loading);
      }
    };
    media.onplaying = () => {
      // canplay only describes the buffer. Wait for actual playback before disarming.
      window.clearTimeout(slowTimer);
      if (!measured) {
        measured = true;
        metric("started", performance.now() - (played ? startedAt : requestedAt));
        recordPlayback(stream, performance.now() - startedAt);
        if (!played) performance.measure("streluxe:play-to-playing", { start: requestedAt });
      }
      stats.play();
      refused = false;
      played = true;
      show();
    };
    media.onerror = giveUp;

    attachStream(media, stream, options.at, {
      within, preferSound, dropTrack, giveUp,
      attach: instance => { hls = instance; },
      active: instance => hls === instance,
      ready: () => ready,
      stuck: () => stuckSince,
      play: () => begin(media, askForPress),
      manifest: updateOptions,
    });
  }

  function reconnect() {
    const stuck = ready && stuckSince > 0;
    if (goOn) goOn();
    else if (hls) hls.startLoad();
    else if (stuck) start(activeIndex, { fallback: true, at: video()!.currentTime });
  }

  function reset(retry = false) {
    stop();
    continuing = retry;
    if (!retry) {
      stats.reset();
      requestedAt = performance.now();
      played = false;
    }
    resumedAt = 0;
    slowTimer = window.setTimeout(() => {
      if (!ready && !streams().length) say("Still looking. The first time can take a little longer.");
    }, 9000);
  }

  return {
    stats, start, stop, begin, say, fail, awaitConnection, setBuffering, reset, reconnect,
    get ready() { return ready; },
    get activeIndex() { return activeIndex; },
    get hls() { return hls; },
    resume(at: number) {
      resumedAt = played ? 0 : at;
      start(0, { fallback: true, at });
    },
    waiting(media: HTMLVideoElement) {
      if (!ready || media.paused) return;
      if (measured && !media.seeking && stuckTimer === undefined && navigator.onLine) metric("stall");
      setBuffering(true);
    },
  };
}
