import { episodeKey, parseMarkers, prepareNext, skipPoint, skipState } from "./episodes";
import { activeProfile, markers, saveProgress, setMarkers } from "../core/store";
import { castType, type AirVideo } from "./cast";
import { loadSegments, type Segment } from "./segments";
import { CastDialog } from "./CastDialog";
import { playerShortcuts } from "./shortcuts";
import { createPlayback } from "./playback";
import type Hls from "hls.js";
import { connectGestures, SEEK } from "./gestures";
import { panelContent } from "./panels";
import { clock, spokenTime, watchProgress } from "./progress";
import type { MediaType, TitleDetail, TitleSummary, WatchResponse, WatchStream } from "../../shared/types";
import { explain, fetchTitle, isAbort, loadedTitle } from "../core/api";
import type { ReactNode } from "react";
import { StillWatching, NextCard, EndScreen, episodeText } from "./UpNext";
import { Icon, TitleArt } from "../components/Title";
import { renderInto } from "../components/render";
import { PlayerShell, type PlayerView, PANELS } from "./PlayerShell";
import { findTitle, remember } from "../core/catalog";
import { boardFor, Board, type BoardView } from "../components/episodes";

import {
  nextEpisode,
  preferences,
  releasedSeasons,
  setPreferences,
  type Episode,
  type SubtitleSize,
} from "../core/store";
import { connectSubtitles, type Subtitles } from "./subtitles";
import { resolveSources } from "./resolution";
import { freshOffers, type Continuation } from "../../shared/recovery";
import { preferredAudio, closest, trackNames, type Track } from "./tracks";
import { imgUrl } from "../components/ui";

/** The full-screen player: finds the streams of a title and plays the best one that works. */

export interface PlayRequest {
  mediaType: MediaType;
  id: number;
  season: number | null;
  episode: number | null;
}

export interface PlayerHost {
  /** Move on to another episode of what is playing. */
  onEpisode(episode: Episode): void;
  /** The details of what is playing have arrived. */
  onDetails(): void;
  onExit(): void;
  onHelp(): void;
  /** Show a short message, if need be with something to do about it. */
  tell(message: string, action?: { label: string; run: () => void }): void;
}

export interface Player {
  open(request: PlayRequest): void;
  close(): void;
  isOpen(): boolean;
  art(): HTMLElement | null;
}

const AWAKE = 3200;
const REST = 6000;
/** Episodes that may follow each other untouched before we ask. */
const UNATTENDED_LIMIT = 3;

type Panel = keyof typeof PANELS;

/** What only Safari has: a list of the sound tracks, and on iPhones full screen for the video alone. */
type SafariVideo = HTMLVideoElement & {
  audioTracks?: EventTarget & ArrayLike<Track & { enabled: boolean }>;
  webkitEnterFullscreen?: () => void;
};

function volumeIcon(level: number): ReactNode {
  return level === 0 ? (
    <Icon name="volumeOff" />
  ) : level < 0.5 ? (
    <Icon name="volumeLow" />
  ) : (
    <Icon name="volumeHigh" />
  );
}

export function createPlayer(root: HTMLElement, host: PlayerHost): Player {
  let view: PlayerView = {};
  function paint(patch: PlayerView) {
    view = { ...view, ...patch };
    renderInto(root, <PlayerShell view={view} />);
  }
  let request: PlayRequest | null = null;
  let item: TitleSummary | null = null;
  let detail: TitleDetail | null = null;
  let response: WatchResponse | null = null;
  let streams: WatchStream[] = [];
  let sequence = 0;
  let abort: AbortController | null = null;
  let segments: Segment[] = [];
  let lookup: AbortController | undefined;
  let lookupKey = "";
  function resetSegments() {
    lookup?.abort();
    lookupKey = "";
    segments = [];
  }
  let scrubbing = false;
  let panel: Panel | null = null;
  let subtitles: Subtitles | null = null;
  /** Sound tracks of the current source that couldn't be loaded. */
  const silent = new Set<number>();
  let boardView: BoardView | null = null;
  let cardDismissed = false;
  let unattended = 0;
  let wentFullscreen = false;
  let sleepTimer: number | undefined;
  let restTimer: number | undefined;
  let bezelTimer: number | undefined;

  const player = (): HTMLElement | null => root.querySelector<HTMLElement>(".player");
  const video = (): HTMLVideoElement | null => root.querySelector("video");
  const el = <T extends HTMLElement = HTMLElement>(name: string): T =>
    root.querySelector<T>(`[data-el="${name}"]`)!;
  const isOpen = (): boolean => player() !== null;
  const mark = (name: string, on: boolean): void => {
    player()?.classList.toggle(name, on);
  };

  // ---------- Where we are in the title ----------

  function episodeNow(): Episode | null {
    return request?.season != null && request.episode != null
      ? { season: request.season, episode: request.episode }
      : null;
  }

  function episodeAfter(): Episode | null {
    const now = episodeNow();
    return now && detail ? nextEpisode(releasedSeasons(detail), now) : null;
  }

  const playback = createPlayback({
    host, video, el, mark, paint, wake, paintTime, paintPlaying, seekTo, preferSound, dropTrack,
    save: () => progress.save(),
    streams: () => streams,
    partial: () => !!response?.partial,
    refresh: (retry) => { if (request) void load(request, true, retry); },
    clearTracks: () => { silent.clear(); subtitles?.clear(); },
    loadTracks: id => subtitles?.load(id),
    updateOptions: () => {
      const current = streams[playback.activeIndex];
      el("cast").hidden = !window.isSecureContext || !current || !castType(current);
      if (panel === "options") renderPanel();
    },
  });
  const { start, stop, begin, say, fail, awaitConnection, setBuffering } = playback;
  const progress = watchProgress(() => ({ ready: playback.ready, media: video(), request, item, detail }));
  const { save, startPosition } = progress;

  function describe(): void {
    const episode = episodeNow();
    const name = item?.title ?? "";
    el("title").textContent = name;
    el("sub").textContent = episode ? episodeText(episode) : (item?.year ?? "");
    player()?.setAttribute("aria-label", name ? `Playing ${name}` : "Player");
    const art = item?.backdropPath ?? item?.posterPath;
    const src = art ? imgUrl(art, "w1280") : "";
    el("episodesButton").hidden = !(detail && boardFor(detail));
    el("nextButton").hidden = !episodeAfter();
    const shown = detail ?? item;
    paint({
      art: src ? <img src={src} alt="" draggable={false} /> : null,
      rest: shown ? (
        <>
          <p>You’re watching</p>
          <TitleArt item={shown} as="p" />
          {episode && <p className="player-rest-episode">{episodeText(episode)}</p>}
          <p className="player-rest-text">{shown.overview}</p>
        </>
      ) : null,
    });
    if ("mediaSession" in navigator && item) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: episode ? `${name}, ${episodeText(episode)}` : name,
        artist: "Streluxe",
        artwork: item.posterPath
          ? [{ src: imgUrl(item.posterPath, "w500"), sizes: "500x750", type: "image/jpeg" }]
          : [],
      });
      const next = episodeAfter();
      navigator.mediaSession.setActionHandler("nexttrack", next ? () => host.onEpisode(next) : null);
    }
  }

  /** Bring the controls up; they leave again when nothing happens for a while. */
  function wake(): void {
    if (!isOpen()) return;
    mark("is-awake", true);
    mark("is-resting", false);
    window.clearTimeout(sleepTimer);
    window.clearTimeout(restTimer);
    sleepTimer = window.setTimeout(() => {
      const media = video();
      if (media && !media.paused && playback.ready && !panel && !scrubbing) mark("is-awake", false);
    }, AWAKE);
    restTimer = window.setTimeout(() => {
      const free = !panel && el("end").hidden && el("curtain").classList.contains("is-hidden");
      if (video()?.paused && playback.ready && free) mark("is-resting", true);
    }, REST);
  }

  /** A brief sign in the middle of the picture for what a key or tap just did. */
  function bezel(icon: ReactNode, side: "left" | "right" | "" = ""): void {
    const element = el("bezel");
    element.className = "player-bezel";
    paint({ bezel: icon });
    void element.offsetWidth; // Restart the animation.
    element.classList.add("is-shown");
    if (side) element.classList.add(`player-bezel--${side}`);
    window.clearTimeout(bezelTimer);
    bezelTimer = window.setTimeout(() => element.classList.remove("is-shown"), 600);
  }

  /** The same for what a key has set, with the new value. */
  function showValue(icon: ReactNode, value: string): void {
    const element = el("bezel");
    element.className = "player-bezel is-value";
    paint({
      bezel: (
        <>
          {icon}
          <span>{value}</span>
        </>
      ),
    });
    window.clearTimeout(bezelTimer);
    bezelTimer = window.setTimeout(() => element.classList.remove("is-value"), 900);
  }

  /** The keyboard changes the volume with the slider out of sight. */
  function showLevel(): void {
    const level = levelNow();
    showValue(volumeIcon(level), `${Math.round(level * 100)}%`);
  }

  function paintPlaying(): void {
    const media = video();
    if (!media) return;
    const playing = !media.paused && !media.ended;
    mark("is-playing", playing);
    const button = el("toggle");
    paint({ toggle: playing ? <Icon name="pause" /> : <Icon name="play" /> });
    button.setAttribute("aria-label", playing ? "Pause" : "Play");
    button.title = playing ? "Pause" : "Play";
  }

  function paintTime(at = video()?.currentTime ?? 0): void {
    const media = video();
    if (!media) return;
    const duration = Number.isFinite(media.duration) ? media.duration : 0;
    const seek = el<HTMLInputElement>("seek");
    seek.max = String(duration || 1);
    seek.disabled = !duration;
    if (!scrubbing) seek.value = String(at);
    seek.setAttribute("aria-valuetext", `${spokenTime(at)} of ${spokenTime(duration)}`);
    const { buffered } = media;
    let loadedTo = 0;
    for (let i = 0; i < buffered.length; i++) {
      if (buffered.start(i) <= at + 1) loadedTo = Math.max(loadedTo, buffered.end(i));
    }
    const share = (value: number): string => (duration ? String(Math.min(1, value / duration)) : "0");
    seek.style.setProperty("--at", share(at));
    seek.style.setProperty("--loaded", share(loadedTo));
    el("time").textContent = duration ? `-${clock(duration - at)}` : clock(at);
  }

  /** Lock screens and media keys show the same position. */
  function tellSystem(): void {
    const media = video();
    if (!media || !Number.isFinite(media.duration) || media.duration <= 0) return;
    navigator.mediaSession?.setPositionState?.({
      duration: media.duration,
      playbackRate: media.playbackRate || 1,
      position: Math.min(media.currentTime, media.duration),
    });
  }

  function levelNow(): number {
    const media = video();
    return !media || media.muted ? 0 : media.volume;
  }

  function paintVolume(): void {
    const level = levelNow();
    const range = el<HTMLInputElement>("volume");
    range.value = String(level);
    range.style.setProperty("--at", String(level));
    const button = el("mute");
    paint({ mute: volumeIcon(level) });
    button.setAttribute("aria-label", level === 0 ? "Unmute" : "Mute");
    button.title = level === 0 ? "Unmute" : "Mute";
  }

  // ---------- Playback ----------

  async function load(next: PlayRequest, refresh = false, retry?: Continuation): Promise<void> {
    if (view.cast) paint({ cast: null });
    save();
    playback.reset(!!retry);
    const now = ++sequence;
    abort?.abort();
    abort = new AbortController();
    const { signal } = abort;
    const { mediaType, id, episode } = next;
    resetSegments();
    el("skip-marker").hidden = true;
    request = next;
    response = null;
    streams = [];
    cardDismissed = false;
    boardView = null;
    detail = loadedTitle(mediaType, id);
    item = detail ?? findTitle(mediaType, id);
    togglePanel(null);
    dismiss("card");
    dismiss("end");
    say("Finding the best stream…");
    describe();
    wake();

    const details = fetchTitle(mediaType, id)
      .then((loaded) => {
        if (now !== sequence) return;
        remember([loaded]);
        detail = loaded;
        item = loaded;
        describe();
        host.onDetails();
      })
      .catch(() => {
        // The streams matter more; play without the extras.
      });
    // Without even a name, the details have to come first.
    if (!item) await details;
    if (now !== sequence) return;
    try {
      const results = resolveSources(next, { title: item?.title, year: item?.year,
        runtime: detail?.runtime, refresh, signal }, video()!);
      for await (const found of results) {
        if (now !== sequence) return;
        const first = response === null;
        response = found;
        streams = freshOffers(found.streams, retry);
        if (!streams.length) {
          fail("Nothing to play yet", `No source has ${episode ? "this episode" : "this title"} at the moment. It may turn up later.`);
          return;
        }
        if (first) {
          playback.resume(retry?.at ?? startPosition());
        } else if (panel === "options") renderPanel();
      }
    } catch (error) {
      if (now !== sequence || isAbort(error)) return;
      if (navigator.onLine) fail("Couldn’t look for streams", explain(error));
      else awaitConnection(() => void load(next, refresh, retry));
    }
  }

  // ---------- Controls ----------

  function toggle(): void {
    const media = video();
    if (!media || !playback.ready) return;
    if (media.paused) begin(media);
    else media.pause();
  }

  function seekTo(time: number): void {
    const media = video();
    if (!media || !playback.ready || !Number.isFinite(media.duration)) return;
    media.currentTime = Math.min(media.duration, Math.max(0, time));
    paintTime(media.currentTime);
    dismiss("end");
  }

  function skip(seconds: number, side: "left" | "right" | "" = ""): void {
    const media = video();
    if (!media || !playback.ready) return;
    seekTo(media.currentTime + seconds);
    bezel(seconds < 0 ? <Icon name="back10" /> : <Icon name="forward10" />, side);
  }

  function setVolume(level: number): void {
    const media = video();
    if (!media) return;
    media.volume = Math.min(1, Math.max(0, level));
    media.muted = media.volume === 0;
    setPreferences({ volume: media.volume || 0.5, muted: media.muted });
  }

  function changeVolume(by: number): void {
    // Muted is as quiet as it gets.
    if (by > 0 || !video()?.muted) setVolume(levelNow() + by);
    showLevel();
  }

  function toggleMute(): void {
    const media = video();
    if (!media) return;
    media.muted = !media.muted;
    if (!media.muted && media.volume === 0) media.volume = 0.5;
    setPreferences({ muted: media.muted });
  }

  function setSpeed(speed: number): void {
    const media = video();
    if (media) media.playbackRate = speed;
    setPreferences({ speed });
    if (panel === "options") renderPanel();
  }

  async function toggleFullscreen(): Promise<void> {
    const media = video() as SafariVideo | null;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      if (!document.documentElement.requestFullscreen) {
        media?.webkitEnterFullscreen?.();
        return;
      }
      await document.documentElement.requestFullscreen({ navigationUI: "hide" });
      wentFullscreen = true;
      // Android can turn the picture with it; elsewhere this is refused.
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (to: string) => Promise<void>;
      };
      await orientation?.lock?.("landscape");
    } catch {
      // Not allowed here: the player already fills the window.
    }
  }

  async function togglePictureInPicture(): Promise<void> {
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await video()?.requestPictureInPicture();
    } catch {
      // The browser said no; nothing changed.
    }
  }

  function openCast() {
    const media = video() as AirVideo | null;
    const index = playback.activeIndex;
    const stream = streams[index];
    const type = stream && castType(stream);
    if (!type || !media || !playback.ready || !request || view.cast) return;
    const playing = !media.paused;
    const now = sequence;
    const title = item;
    const { season, episode } = request;
    const seasons = detail ? releasedSeasons(detail) : [];
    const profileId = activeProfile().id;
    let connected = false;
    media.pause();
    paint({
      cast: (
        <CastDialog
          stream={stream.id}
          captions={subtitles?.external()}
          skip={(at, duration) => request && skipPoint(request, at, duration, segments)}
          type={type}
          at={media.currentTime}
          duration={Number.isFinite(media.duration) ? media.duration : 0}
          title={title?.title ?? stream.label}
          airPlay={!!media.webkitShowPlaybackTargetPicker && !!media.canPlayType(type)}
          onConnect={() => {
            connected = true;
            stop();
          }}
          onProgress={(position, duration) => {
            if (title) saveProgress({ item: title, profileId, season, episode, position, duration, seasons });
          }}
          onClose={(at, ended) => {
            if (now !== sequence) return;
            paint({ cast: null });
            if (ended) finish();
            else if (connected) start(index, { fallback: true, at });
            else if (playing && playback.ready) begin(media);
            wake();
          }}
        />
      ),
    });
  }

  // ---------- Languages ----------

  /** The sound tracks: hls.js keeps its own list, and so does Safari when it plays by itself. */
  function sound(): { tracks: Track[]; chosen: number; choose: (index: number) => void } {
    if (playback.hls) {
      const instance = playback.hls;
      return {
        tracks: instance.audioTracks.map(({ name, lang = "" }) => ({ label: name, language: lang })),
        chosen: instance.audioTrack,
        choose: (index) => {
          instance.audioTrack = index;
        },
      };
    }
    const tracks = Array.from((video() as SafariVideo | null)?.audioTracks ?? []);
    return {
      tracks,
      chosen: tracks.findIndex(({ enabled }) => enabled),
      choose: (index) => tracks.forEach((track, i) => (track.enabled = i === index)),
    };
  }

  /** The language picked before; the stream decides if it doesn't have that one. */
  function preferSound(): void {
    const { tracks, chosen, choose } = sound();
    const index = closest(tracks, preferredAudio(preferences().audio));
    if (index >= 0 && index !== chosen && !silent.has(index)) choose(index);
    paintLanguages();
  }

  /** The button is there when there is something to choose. */
  function paintLanguages(): void {
    if (!isOpen()) return;
    el("languagesButton").hidden = sound().tracks.length < 2 && !subtitles?.tracks().length;
    if (panel === "languages") renderPanel();
  }

  /** A track that can't be loaded shouldn't stop the film: go on without it, if there is a way. */
  function dropTrack(instance: Hls, part: string): boolean {
    if (part.startsWith("subtitle")) {
      subtitles?.drop();
      host.tell("These subtitles couldn’t be loaded.");
    } else if (part.startsWith("audio")) {
      const { tracks, chosen, choose } = sound();
      silent.add(chosen);
      const next = tracks.findIndex((_, index) => !silent.has(index));
      if (next < 0) return false;
      const names = trackNames(tracks);
      host.tell(`${names[chosen]} couldn’t be loaded. Playing ${names[next]} instead.`);
      choose(next);
    } else {
      return false;
    }
    instance.startLoad();
    paintLanguages();
    return true;
  }

  function toggleSubtitles(): void {
    if (!subtitles?.tracks().length) return;
    subtitles.toggle();
    showValue(<Icon name="subtitles" />, subtitles.chosen() < 0 ? "Off" : "On");
  }

  function setSubtitleSize(size: SubtitleSize): void {
    setPreferences({ subtitleSize: size });
    player()!.dataset.subtitleSize = size;
    renderPanel();
  }

  // ---------- Side panel ----------

  function renderPanel() {
    if (!panel) return;
    let content: ReactNode;
    if (panel === "episodes" && detail) {
      const now = episodeNow();
      boardView ??= boardFor(detail, now);
      content = boardView && (
        <Board
          detail={detail}
          view={boardView}
          onViewChange={(next) => {
            boardView = next;
            renderPanel();
          }}
          mark={now && { ...now, label: "Playing" }}
        />
      );
    } else {
      content = panelContent({ panel, hls: playback.hls, subtitles, response, streams, activeIndex: playback.activeIndex, sound });
    }
    paint({
      panel: (
        <>
          <div className="panel-head">
            <h3>{PANELS[panel]}</h3>
            <button className="control" type="button" data-do="close-panel" aria-label="Close" title="Close">
              <Icon name="close" />
            </button>
          </div>
          {content}
        </>
      ),
    });
  }

  function togglePanel(next: typeof panel): void {
    const closing = panel;
    panel = next === panel ? null : next;
    const element = el("panel");
    element.hidden = panel === null;
    mark("has-panel", panel !== null);
    for (const name of Object.keys(PANELS)) {
      el(`${name}Button`).setAttribute("aria-expanded", String(panel === name));
    }
    if (panel) {
      boardView = null;
      renderPanel();
      element.setAttribute("aria-label", PANELS[panel]);
      element.scrollTop = 0;
      element.querySelector<HTMLElement>("button, select, a")?.focus({ preventScroll: true });
      element.querySelector(".is-current")?.scrollIntoView({ block: "center" });
    } else if (closing) {
      const button = el(`${closing}Button`);
      (button.hidden ? player() : button)?.focus({ preventScroll: true });
    }
    wake();
  }

  // ---------- What comes after ----------

  /** Take the card or the end screen away; the keyboard goes back to the player if it was there. */
  function dismiss(name: "card" | "end"): void {
    const element = el(name);
    const focused = element.contains(document.activeElement);
    element.hidden = true;
    if (name === "end") mark("is-ended", false);
    if (focused) player()?.focus({ preventScroll: true });
  }

  function openEnd(children: ReactNode): void {
    const end = el("end");
    paint({ end: <div className="player-end-inner">{children}</div> });
    end.hidden = false;
    mark("is-ended", true);
    end.querySelector<HTMLElement>(".btn")?.focus({ preventScroll: true });
    wake();
  }

  function paintCard(offerNext: boolean): void {
    const media = video();
    const next = episodeAfter();
    if (!media || !next || cardDismissed || !playback.ready || !Number.isFinite(media.duration)) return;
    const left = media.duration - media.currentTime;
    const card = el("card");
    if (!offerNext || media.ended) {
      if (!card.hidden) dismiss("card");
      return;
    }
    const auto = preferences().autoplayNext;
    if (card.hidden) {
      paint({ card: <NextCard next={next} /> });
      card.hidden = false;
    }
    el("countdown").textContent = auto
      ? `Season ${next.season}, starts in ${Math.max(1, Math.ceil(left / (media.playbackRate || 1)))}`
      : `Season ${next.season}`;
  }

  function finish(): void {
    save();
    paintPlaying();
    dismiss("card");
    const next = episodeAfter();
    if (!next || cardDismissed || !preferences().autoplayNext) {
      openEnd(<EndScreen item={item} next={next} />);
    } else if (++unattended > UNATTENDED_LIMIT) {
      openEnd(<StillWatching item={item} next={next} />);
    } else {
      host.onEpisode(next);
    }
  }

  // ---------- Events ----------

  function act(action: string): void {
    switch (action) {
      case "cast":
        return openCast();
      case "markers": {
        if (!request || !playback.ready) return;
        const key = episodeKey(request);
        const old = markers(key);
        const text = prompt("Seconds for this episode or film: intro start, intro end, credits start. Use 0 for automatic times.",old ? [old.start,old.end,old.credits].join(", ") : "0, 0, 0");
        if (text === null) return;
        const value = parseMarkers(text,video()!.duration);
        if (!value) return host.tell("Enter three times in seconds within this video.");
        setMarkers(key,value);
        updateSkip(video()!);
        return;
      }
      case "skip-marker": {
        const media = video()!;
        const point = request && skipPoint(request, media.currentTime, media.duration, segments);
        if (point) seekTo(point.to);
        return;
      }
      case "exit":
        return host.onExit();
      case "toggle":
        return toggle();
      case "back":
        return skip(-SEEK);
      case "forward":
        return skip(SEEK);
      case "mute":
        return toggleMute();
      case "fullscreen":
        return void toggleFullscreen();
      case "pip":
        return void togglePictureInPicture();
      case "episodes":
      case "languages":
      case "options":
        return togglePanel(action);
      case "close-panel":
        return togglePanel(null);
      case "next": {
        const next = episodeAfter();
        if (next) host.onEpisode(next);
        return;
      }
      case "replay": {
        if (!playback.ready) return start(playback.activeIndex, { fallback: true, at: 0 });
        const media = video();
        seekTo(0);
        if (media) begin(media);
        return;
      }
      case "dismiss-card":
        cardDismissed = true;
        return dismiss("card");
      case "retry":
        if (request) void load(request, true);
    }
  }

  root.addEventListener("click", (event) => {
    const target = event.target as Element;
    const button = target.closest<HTMLElement>("[data-do]");
    if (button) {
      act(button.dataset.do!);
      return;
    }
    const source = target.closest<HTMLElement>("[data-stream]");
    if (source) {
      const media = video();
      const at = playback.ready && media ? media.currentTime : startPosition();
      start(Number(source.dataset.stream), { fallback: false, at });
      return;
    }
    const speed = target.closest<HTMLElement>("[data-speed]");
    if (speed) setSpeed(Number(speed.dataset.speed));
    const voice = target.closest<HTMLElement>("[data-sound]");
    if (voice) {
      const { tracks, choose } = sound();
      const index = Number(voice.dataset.sound);
      const { label = "", language = "" } = tracks[index] ?? {};
      setPreferences({ audio: { label, language } });
      choose(index);
      paintLanguages();
    }
    const text = target.closest<HTMLElement>("[data-subtitles]");
    if (text) subtitles?.choose(Number(text.dataset.subtitles));
    const size = target.closest<HTMLElement>("[data-size]");
    if (size) setSubtitleSize(size.dataset.size as SubtitleSize);
    const level = target.closest<HTMLElement>("[data-level]");
    if (level && playback.hls) {
      playback.hls.currentLevel = Number(level.dataset.level);
      renderPanel();
    }
  });

  for (const type of ["pointermove", "pointerdown", "focusin"] as const) {
    root.addEventListener(type, (event) => {
      if (type === "pointerdown") unattended = 0;
      // A touch on the picture shows or hides the controls itself.
      if (event instanceof PointerEvent && event.pointerType === "touch") {
        if ((event.target as Element).closest(".player-tap")) return;
      }
      wake();
    });
  }

  function updateSkip(media: HTMLVideoElement) {
    if (media !== video()) return;
    const button = el("skip-marker");
    if (!request || !playback.ready || !Number.isFinite(media.duration) || media.duration <= 0) {
      button.hidden = true;
      if (!el("card").hidden) dismiss("card");
      return;
    }
    const key = playback.activeIndex + ":" + Math.round(media.duration);
    if (key !== lookupKey) {
      resetSegments();
      lookupKey = key;
      lookup = new AbortController();
      void loadSegments(request, media.duration, lookup.signal, ranges => {
        segments = ranges;
        updateSkip(media);
      });
    }
    const { point, offerNext } = skipState(request, media.currentTime, media.duration, segments);
    paintCard(offerNext);
    button.hidden = !point || (offerNext && !!episodeAfter());
    if (point && button.textContent !== point.label) button.textContent = point.label;
  }

  function connectPicture(): void {
    connectGestures({
      el, skip, player, video, wake, mark, bezel, toggle, toggleFullscreen, paintTime, seekTo, setVolume,
      ready: () => playback.ready, closePanel: () => { if (!panel) return false; togglePanel(null); return true; },
      scrub: value => { scrubbing = value; }, scrubbing: () => scrubbing,
    });
    const media = video()!;
    subtitles = connectSubtitles(media, el("subtitlesTop"), el("subtitles"), paintLanguages,
      () => host.tell("These subtitles couldn’t be loaded."));
    const { audioTracks } = media as SafariVideo;
    audioTracks?.addEventListener("addtrack", preferSound);
    audioTracks?.addEventListener("change", paintLanguages);
    // Subtitles stay within the picture, whatever its shape.
    media.addEventListener("resize", () => {
      if (media.videoWidth) {
        player()?.style.setProperty("--ratio", String(media.videoWidth / media.videoHeight));
      }
    });
    media.addEventListener("timeupdate", () => {
      if (!player()) return;
      updateSkip(media);
      if (request && !cardDismissed && !media.paused) prepareNext(request.id,episodeAfter(),media.duration-media.currentTime);
      if (!scrubbing) paintTime();
      if (!media.paused) { progress.tick(); playback.stats.tick(); }
    });
    media.addEventListener("progress", () => !scrubbing && paintTime());
    media.addEventListener("durationchange", () => { paintTime(); updateSkip(media); });
    media.addEventListener("playing", () => updateSkip(media));
    media.addEventListener("play", () => {
      dismiss("end");
      paintPlaying();
      wake();
    });
    media.addEventListener("pause", () => {
      playback.stats.pause();
      setBuffering(false);
      paintPlaying();
      wake();
      save();
    });
    media.addEventListener("ended", finish);
    media.addEventListener("waiting", () => {
      playback.waiting(media);
    });
    media.addEventListener("seeking", () => setBuffering(playback.ready));
    for (const type of ["playing", "canplay", "seeked"] as const) {
      media.addEventListener(type, () => setBuffering(false));
    }
    media.addEventListener("volumechange", paintVolume);
    for (const type of ["durationchange", "seeked", "playing", "ratechange"] as const) {
      media.addEventListener(type, tellSystem);
    }
  }

  function onKey(event: KeyboardEvent): void {
    if (!isOpen() || event.ctrlKey || event.metaKey || event.altKey) return;
    if (document.querySelector("dialog[open]")) return;
    const target = event.target as HTMLElement;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    unattended = 0;
    if (key === "Escape") {
      event.preventDefault();
      if (event.repeat) return;
      if (panel) togglePanel(null);
      else host.onExit();
      return;
    }
    if (target.closest("select")) return;
    // Space and Enter press the focused button; everything else is a shortcut.
    if ((key === " " || key === "Enter") && target.closest("button, a, summary")) {
      wake();
      return;
    }
    const media = video();
    const shortcuts = playerShortcuts(target, key, {
      toggle, skip, toggleMute, showLevel, toggleFullscreen, togglePictureInPicture, act,
      toggleSubtitles, el, togglePanel, changeVolume, seekTo, media, help: host.onHelp,
    });
    const shortcut = shortcuts[key];
    if (!shortcut) return;
    event.preventDefault();
    // Held down, only seeking and the volume go on.
    if (event.repeat && !/^(Arrow|[jl]$)/.test(key)) return;
    shortcut();
    wake();
  }

  document.addEventListener("keydown", onKey);
  document.addEventListener("fullscreenchange", () => {
    if (!isOpen()) return;
    const full = Boolean(document.fullscreenElement);
    paint({ fullscreen: full ? <Icon name="fullscreenExit" /> : <Icon name="fullscreen" /> });
    el("fullscreen").setAttribute("aria-label", full ? "Exit full screen" : "Full screen");
    el("fullscreen").title = full ? "Exit full screen" : "Full screen";
    if (!full) wentFullscreen = false;
  });
  window.addEventListener("offline", () => mark("is-offline", true));
  window.addEventListener("online", () => {
    mark("is-offline", false);
    playback.reconnect();
  });
  window.addEventListener("pagehide", save);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) save();
  });

  function mount(): void {
    view = {};
    paint({});
    connectPicture();
    const media = video()!;
    const { volume, muted, subtitleSize } = preferences();
    player()!.dataset.subtitleSize = subtitleSize;
    media.volume = volume;
    media.muted = muted;
    media.load(); // Inside the click, so Safari lets it start with sound later.
    paintVolume();
    mark("is-offline", !navigator.onLine);
    el("pip").hidden = !document.pictureInPictureEnabled;
    if ("mediaSession" in navigator) {
      const session = navigator.mediaSession;
      session.setActionHandler("play", () => video()?.paused && toggle());
      session.setActionHandler("pause", () => video()?.pause());
      session.setActionHandler("seekbackward", () => skip(-SEEK));
      session.setActionHandler("seekforward", () => skip(SEEK));
      session.setActionHandler("seekto", (details) => seekTo(details.seekTime ?? 0));
    }
    player()?.focus({ preventScroll: true });
  }

  return {
    open(next) {
      if (!isOpen()) {
        unattended = 0;
        mount();
      }
      void load(next);
    },
    close() {
      if (!isOpen()) return;
      save();
      sequence++;
      abort?.abort();
      abort = null;
      resetSegments();
      for (const timer of [sleepTimer, restTimer, bezelTimer]) window.clearTimeout(timer);
      if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
      if (wentFullscreen && document.fullscreenElement) document.exitFullscreen().catch(() => {});
      wentFullscreen = false;
      stop();
      renderInto(root, null);
      view = {};
      request = item = detail = response = null;
      streams = [];
      panel = subtitles = null;
      if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
    },
    isOpen,
    art: () => root.querySelector<HTMLElement>(".player-art"),
  };
}
