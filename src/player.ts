import Hls from "hls.js";
import type { MediaType, TitleDetail, TitleSummary, WatchResponse, WatchStream } from "../shared/types";
import { explain, fetchTitle, fetchWatch, isAbort, loadedTitle } from "./api";
import { cardMarkup } from "./cards";
import { findTitle, remember, similarTo } from "./catalog";
import { boardFor, boardMarkup, type BoardView } from "./episodes";
import { icons } from "./icons";
import {
  nextEpisode,
  partProgress,
  preferences,
  saveProgress,
  seasonLengths,
  setPreferences,
  SUBTITLE_SIZES,
  type Episode,
  type SubtitleSize,
} from "./store";
import { connectSubtitles, type Subtitles } from "./subtitles";
import { closest, playbackOrder, trackNames, type Track } from "./tracks";
import { attrs, escapeHtml, imgUrl, plural, titleArtMarkup } from "./ui";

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

const SEEK = 10;
const AWAKE = 3200;
const REST = 6000;
const SAVE_EVERY = 5000;
/** How long a source may take to answer before the next one gets its turn. */
const PATIENCE = 20_000;
/** The same for one that keeps failing while the picture stands still. */
const STUCK = 4000;
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const SIZE_NAMES: Record<SubtitleSize, string> = { small: "Small", medium: "Medium", large: "Large" };
/** Episodes that may follow each other untouched before we ask. */
const UNATTENDED_LIMIT = 3;

const PANELS = {
  episodes: "Episodes",
  languages: "Audio and subtitles",
  options: "Speed and source",
} as const;
type Panel = keyof typeof PANELS;

/** What only Safari has: a list of the sound tracks, and on iPhones full screen for the video alone. */
type SafariVideo = HTMLVideoElement & {
  audioTracks?: EventTarget & ArrayLike<Track & { enabled: boolean }>;
  webkitEnterFullscreen?: () => void;
};

function clock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const pad = (value: number): string => String(value).padStart(2, "0");
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return hours ? `${hours}:${pad(minutes)}:${pad(total % 60)}` : `${minutes}:${pad(total % 60)}`;
}

function spokenTime(seconds: number): string {
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return [
    hours ? plural(hours, "hour") : "",
    minutes ? plural(minutes, "minute") : "",
    plural(total % 60, "second"),
  ]
    .filter(Boolean)
    .join(" ");
}

function volumeIcon(level: number): string {
  return level === 0 ? icons.volumeOff : level < 0.5 ? icons.volumeLow : icons.volumeHigh;
}

function control(action: string, label: string, icon: string, extra: Record<string, string | boolean> = {}): string {
  return `<button ${attrs({ class: "control", type: "button", "data-do": action, "aria-label": label, title: label, ...extra })}>${icon}</button>`;
}

const panelHead = (name: Panel): string =>
  `<div class="panel-head"><h3>${PANELS[name]}</h3>${control("close-panel", "Close", icons.close)}</div>`;

const OFFLINE = "You’re offline. Playback goes on by itself once you’re connected again.";

const shellMarkup = `
  <div class="player" role="dialog" aria-modal="true" aria-label="Player" tabindex="-1">
    <video class="player-video" playsinline></video>
    <div class="player-curtain" data-el="curtain">
      <div class="player-art" data-el="art"></div>
      <div class="spinner" data-el="searching" aria-hidden="true"></div>
      <div class="player-message" data-el="message" role="status"></div>
    </div>
    <div class="player-subtitles player-subtitles--top" data-el="subtitlesTop"></div>
    <div class="player-subtitles" data-el="subtitles"></div>
    <div class="player-tap" data-el="tap"></div>
    <div class="player-bezel" data-el="bezel" aria-hidden="true"></div>
    <div class="spinner player-buffering" aria-hidden="true"></div>
    <p class="player-offline">${OFFLINE}</p>
    <div class="player-rest" data-el="rest"></div>
    <div class="player-top">
      ${control("exit", "Back", icons.back)}
      <div class="player-heading"><h2 data-el="title"></h2><p data-el="sub"></p></div>
    </div>
    <div class="player-bottom">
      <div class="player-scrub">
        <output class="player-tip" data-el="tip" hidden></output>
        <input class="player-seek" data-el="seek" type="range" min="0" max="1" step="any" value="0" aria-label="Position">
        <span class="player-time" data-el="time">0:00</span>
      </div>
      <div class="player-controls">
        ${control("toggle", "Play", icons.play, { "data-el": "toggle" })}
        ${control("back", "Back 10 seconds", icons.back10)}
        ${control("forward", "Forward 10 seconds", icons.forward10)}
        <div class="player-volume">
          ${control("mute", "Mute", icons.volumeHigh, { "data-el": "mute" })}
          <input data-el="volume" type="range" min="0" max="1" step="0.01" aria-label="Volume">
        </div>
        <span class="player-gap"></span>
        ${control("next", "Next episode", icons.next, { "data-el": "nextButton", hidden: true })}
        ${control("episodes", PANELS.episodes, icons.episodes, { "data-el": "episodesButton", hidden: true, "aria-expanded": "false" })}
        ${control("languages", PANELS.languages, icons.subtitles, { "data-el": "languagesButton", hidden: true, "aria-expanded": "false" })}
        ${control("options", PANELS.options, icons.tune, { "data-el": "optionsButton", "aria-expanded": "false" })}
        ${control("pip", "Picture in picture", icons.pictureInPicture, { "data-el": "pip", hidden: true })}
        ${control("fullscreen", "Full screen", icons.fullscreen, { "data-el": "fullscreen" })}
      </div>
    </div>
    <div class="player-card" data-el="card" hidden></div>
    <div class="player-end" data-el="end" hidden></div>
    <aside class="player-panel" data-el="panel" hidden></aside>
  </div>`;

export function createPlayer(root: HTMLElement, host: PlayerHost): Player {
  let request: PlayRequest | null = null;
  let item: TitleSummary | null = null;
  let detail: TitleDetail | null = null;
  let response: WatchResponse | null = null;
  let streams: WatchStream[] = [];
  let activeIndex = 0;
  let sequence = 0;
  let abort: AbortController | null = null;
  let hls: Hls | null = null;

  let ready = false;
  /** Counts the attempts at playing something: what belongs to an earlier one is out of date. */
  let attempt = 0;
  /** Goes to the next source, as long as there is one. */
  let moveOn: (() => void) | null = null;
  /** Whether any of the sources has played, so that a later failure isn't blamed on them. */
  let played = false;
  /** What to do once the connection is back, if that is all that's missing. */
  let goOn: (() => void) | null = null;
  /** Where playback picks up, until the viewer has been told about it. */
  let resumedAt = 0;
  let scrubbing = false;
  let panel: Panel | null = null;
  let subtitles: Subtitles | null = null;
  /** Sound tracks of the current source that couldn't be loaded. */
  let silent = new Set<number>();
  let boardView: BoardView | null = null;
  let cardDismissed = false;
  let unattended = 0;
  let wentFullscreen = false;
  let savedAt = 0;
  let sleepTimer: number | undefined;
  let restTimer: number | undefined;
  let slowTimer: number | undefined;
  let stuckTimer: number | undefined;
  /** Since when the picture has stood still for want of data. */
  let stuckSince = 0;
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
    return now && detail ? nextEpisode(seasonLengths(detail.seasons), now) : null;
  }

  const episodeText = (episode: Episode): string =>
    `Season ${episode.season}, Episode ${episode.episode}`;

  function save(): void {
    const media = video();
    if (!ready || !media || !request || !item) return;
    savedAt = Date.now();
    saveProgress({
      item,
      season: request.season,
      episode: request.episode,
      position: media.currentTime,
      duration: media.duration,
      seasons: detail ? seasonLengths(detail.seasons) : [],
    });
  }

  function startPosition(): number {
    if (!request) return 0;
    const part = partProgress(request.mediaType, request.id, request.season, request.episode);
    return part && !part.done ? part.position : 0;
  }

  // ---------- Screen states ----------

  function say(text: string, busy = true): void {
    el("curtain").classList.remove("is-hidden");
    el("searching").hidden = !busy;
    el("message").innerHTML = `<p>${escapeHtml(text)}</p>`;
  }

  function fail(title: string, text: string): void {
    stop();
    el("curtain").classList.remove("is-hidden");
    el("searching").hidden = true;
    const choose =
      streams.length > 1
        ? `<button class="btn btn--secondary" type="button" data-do="options"><span>Choose a source</span></button>`
        : "";
    el("message").innerHTML = `
      <h3>${escapeHtml(title)}</h3>
      <p>${escapeHtml(text)}</p>
      <div class="actions"><button class="btn btn--primary" type="button" data-do="retry">${icons.replay}<span>Try again</span></button>${choose}</div>`;
    wake();
  }

  /** Without a connection no source is to blame: wait for it, and go on from there. */
  function awaitConnection(then: () => void): void {
    stop();
    goOn = then;
    say(OFFLINE);
  }

  function describe(): void {
    const episode = episodeNow();
    const name = item?.title ?? "";
    el("title").textContent = name;
    el("sub").textContent = episode ? episodeText(episode) : (item?.year ?? "");
    player()?.setAttribute("aria-label", name ? `Playing ${name}` : "Player");
    const art = item?.backdropPath ?? item?.posterPath;
    const src = art ? imgUrl(art, "w1280") : "";
    const image = el("art").querySelector("img");
    if (src && image?.src !== src) {
      el("art").innerHTML = `<img src="${escapeHtml(src)}" alt="" draggable="false">`;
    }
    el("episodesButton").hidden = !(detail && boardFor(detail));
    el("nextButton").hidden = !episodeAfter();
    const shown = detail ?? item;
    el("rest").innerHTML = shown
      ? `<p>You’re watching</p>${titleArtMarkup(shown, "p")}${episode ? `<p class="player-rest-episode">${episodeText(episode)}</p>` : ""}<p class="player-rest-text">${escapeHtml(shown.overview)}</p>`
      : "";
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
      if (media && !media.paused && ready && !panel && !scrubbing) mark("is-awake", false);
    }, AWAKE);
    restTimer = window.setTimeout(() => {
      const free = !panel && el("end").hidden && el("curtain").classList.contains("is-hidden");
      if (video()?.paused && ready && free) mark("is-resting", true);
    }, REST);
  }

  /** A brief sign in the middle of the picture for what a key or tap just did. */
  function bezel(icon: string, side: "left" | "right" | "" = ""): void {
    const element = el("bezel");
    element.className = "player-bezel";
    element.innerHTML = icon;
    void element.offsetWidth; // Restart the animation.
    element.classList.add("is-shown");
    if (side) element.classList.add(`player-bezel--${side}`);
    window.clearTimeout(bezelTimer);
    bezelTimer = window.setTimeout(() => element.classList.remove("is-shown"), 600);
  }

  /** The same for what a key has set, with the new value. */
  function showValue(icon: string, value: string): void {
    const element = el("bezel");
    element.className = "player-bezel is-value";
    element.innerHTML = `${icon}<span>${value}</span>`;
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
    button.innerHTML = playing ? icons.pause : icons.play;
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
    button.innerHTML = volumeIcon(level);
    button.setAttribute("aria-label", level === 0 ? "Unmute" : "Mute");
    button.title = level === 0 ? "Unmute" : "Mute";
  }

  // ---------- Playback ----------

  function stop(): void {
    attempt++;
    ready = false;
    goOn = moveOn = null;
    window.clearTimeout(slowTimer);
    mark("is-ready", false);
    setBuffering(false);
    hls?.destroy();
    hls = null;
    const media = video();
    if (!media) return;
    media.oncanplay = media.onplay = media.onplaying = media.onerror = media.onloadedmetadata = null;
    media.pause();
    media.removeAttribute("src");
    media.load();
  }

  /** The picture stands still for want of data. A source that takes too long over it is left for the next. */
  function setBuffering(on: boolean): void {
    mark("is-buffering", on);
    window.clearTimeout(stuckTimer);
    if (!on) {
      stuckSince = 0;
      return;
    }
    stuckSince ||= performance.now();
    stuckTimer = window.setTimeout(() => {
      if (navigator.onLine && !video()?.paused) moveOn?.();
    }, PATIENCE);
  }

  function begin(media: HTMLVideoElement, refused?: () => void): void {
    media.play().catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "NotAllowedError") refused?.();
      paintPlaying();
      wake();
    });
  }

  function start(index: number, options: { fallback: boolean; at: number }): void {
    const stream = streams[index];
    const media = video();
    if (!stream || !media) return;
    stop();
    const mine = attempt;
    const another = options.fallback && index + 1 < streams.length;
    silent = new Set();
    activeIndex = index;
    if (panel === "options") renderPanel();
    const loading = `Loading ${stream.qualityLabel} from ${stream.provider}…`;
    say(loading);

    const giveUp = (): void => {
      if (mine !== attempt) return;
      const at = ready ? media.currentTime : options.at;
      save();
      if (!navigator.onLine) {
        awaitConnection(() => start(index, { ...options, at }));
      } else if (another) {
        start(index + 1, { fallback: true, at });
      } else if (!options.fallback) {
        fail(
          "This source won’t play",
          `${stream.provider} didn’t work here. Choose another source, or try again.`,
        );
      } else if (played) {
        fail(
          "Playback stopped",
          "None of the sources answers any more. Check your connection, then try again.",
        );
      } else {
        fail(
          "This source won’t play",
          "Every source we found was tried, and none of them plays in this browser.",
        );
      }
    };
    if (another) moveOn = giveUp;
    slowTimer = window.setTimeout(
      () => (another ? giveUp() : say("Still loading. This source is slow to answer.")),
      PATIENCE,
    );

    let refused = false;
    const setReady = (): void => {
      ready = true;
      window.clearTimeout(slowTimer);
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
      setReady();
      el("searching").hidden = true;
      el("message").innerHTML = `<button class="player-start" type="button" data-do="toggle" aria-label="Play">${icons.play}</button>`;
    };

    /** A source shorter than the place that was saved starts from the beginning. */
    const within = (duration: number): boolean => options.at > 0 && options.at < duration - 5;
    let inPlace = false;
    media.onloadedmetadata = () => {
      media.playbackRate = preferences().speed;
      inPlace = within(media.duration);
      if (inPlace) media.currentTime = options.at;
    };
    media.oncanplay = show;
    media.onplay = () => {
      if (refused && media.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) say(loading);
    };
    media.onplaying = () => {
      refused = false;
      played = true;
      show();
    };
    media.onerror = giveUp;

    const url = stream.playUrl;
    if (stream.format === "hls") {
      // Prefer hls.js whenever MSE is available. Some Chromium builds report
      // native HLS support via canPlayType but fail to demux it.
      if (Hls.isSupported()) {
        const instance = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          startPosition: options.at > 0 ? options.at : -1,
          enableInterstitialPlayback: false,
          // Which subtitles are on is up to the viewer: a group that isn't there keeps the stream out of it.
          subtitlePreference: { groupId: "" },
          captionsTextTrack1Label: "Closed captions",
          captionsTextTrack1LanguageCode: "",
          captionsTextTrack2Label: "Closed captions",
          captionsTextTrack2LanguageCode: "",
        });
        hls = instance;
        instance.subtitleDisplay = false;
        instance.on(Hls.Events.AUDIO_TRACKS_UPDATED, preferSound);
        instance.loadSource(url);
        instance.attachMedia(media);
        instance.once(Hls.Events.LEVEL_LOADED, (_event, { details }) => {
          if (options.at > 0 && !within(details.totalduration)) instance.startLoad(0);
        });
        instance.on(Hls.Events.MANIFEST_PARSED, () => {
          if (hls !== instance) return;
          begin(media, askForPress);
          if (panel === "options") renderPanel();
        });
        instance.on(Hls.Events.ERROR, (_event, data) => {
          if (hls !== instance) return;
          if (data.fatal && dropTrack(instance, data.frag?.type ?? data.context?.type ?? "")) return;
          const network = data.type === Hls.ErrorTypes.NETWORK_ERROR;
          // What has arrived still plays; the rest is fetched once the connection is back.
          if (ready && network && !navigator.onLine) return;
          // hls.js goes on trying for half a minute: too long while the picture stands still.
          const still = stuckSince > 0 && !media.paused ? performance.now() - stuckSince : 0;
          if (data.fatal) giveUp();
          else if (network && still > STUCK) moveOn?.();
        });
        return;
      }
      if (!media.canPlayType("application/vnd.apple.mpegurl")) {
        giveUp();
        return;
      }
    }
    media.src = url;
    media.load();
    begin(media, askForPress);
  }

  async function load(next: PlayRequest, refresh = false): Promise<void> {
    save();
    stop();
    const now = ++sequence;
    abort?.abort();
    abort = new AbortController();
    const { signal } = abort;
    const { mediaType, id, season, episode } = next;
    request = next;
    response = null;
    streams = [];
    played = false;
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
    slowTimer = window.setTimeout(() => {
      if (now === sequence && !ready && !streams.length) {
        say("Still looking. The first time can take a little longer.");
      }
    }, 9000);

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
      const found = await fetchWatch(mediaType, id, {
        title: item?.title,
        year: item?.year,
        runtime: detail?.runtime,
        season,
        episode,
        refresh,
        signal,
      });
      if (now !== sequence) return;
      response = found;
      streams = playbackOrder(found.streams, preferences().audio);
      if (!streams.length) {
        fail(
          "Nothing to play yet",
          `No source has ${episode ? "this episode" : "this title"} at the moment. It may turn up later.`,
        );
        return;
      }
      resumedAt = startPosition();
      start(0, { fallback: true, at: resumedAt });
    } catch (error) {
      if (now !== sequence || isAbort(error)) return;
      if (navigator.onLine) fail("Couldn’t look for streams", explain(error));
      else awaitConnection(() => void load(next, refresh));
    }
  }

  // ---------- Controls ----------

  function toggle(): void {
    const media = video();
    if (!media || !ready) return;
    if (media.paused) begin(media);
    else media.pause();
  }

  function seekTo(time: number): void {
    const media = video();
    if (!media || !ready || !Number.isFinite(media.duration)) return;
    media.currentTime = Math.min(media.duration, Math.max(0, time));
    paintTime(media.currentTime);
    dismiss("end");
  }

  function skip(seconds: number, side: "left" | "right" | "" = ""): void {
    const media = video();
    if (!media || !ready) return;
    seekTo(media.currentTime + seconds);
    bezel(seconds < 0 ? icons.back10 : icons.forward10, side);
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

  // ---------- Languages ----------

  /** The sound tracks: hls.js keeps its own list, and so does Safari when it plays by itself. */
  function sound(): { tracks: Track[]; chosen: number; choose: (index: number) => void } {
    if (hls) {
      const instance = hls;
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
    const index = closest(tracks, preferences().audio);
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
    showValue(icons.subtitles, subtitles.chosen() < 0 ? "Off" : "On");
  }

  function setSubtitleSize(size: SubtitleSize): void {
    setPreferences({ subtitleSize: size });
    player()!.dataset.subtitleSize = size;
    renderPanel();
  }

  // ---------- Side panel ----------

  function sourcesMarkup(): string {
    const rows = streams.map((stream, index) => {
      const active = index === activeIndex;
      return `<button ${attrs({ class: `source${active ? " is-active" : ""}`, type: "button", "data-stream": index, "aria-pressed": String(active) })}>
        <span class="quality${stream.quality >= 2160 ? " quality--4k" : ""}">${escapeHtml(stream.qualityLabel)}</span>
        <span class="source-name"><b>${escapeHtml(stream.provider)}</b><span>${escapeHtml(stream.label)}</span></span>
        <span class="source-format">${escapeHtml(stream.format.toUpperCase())}</span>
      </button>`;
    });
    const errors = response?.errors ?? [];
    const missing = errors.length
      ? `<details class="source-errors"><summary>${plural(errors.length, "source")} didn’t have it</summary><ul>${errors
          .slice(0, 20)
          .map((error) => `<li><b>${escapeHtml(error.source)}</b> ${escapeHtml(error.message)}</li>`)
          .join("")}</ul></details>`
      : "";
    return `
      <section><h4>Source</h4>${streams.length ? `<p class="panel-note">Best quality first. Switching keeps your place.</p>` : ""}
      <div class="sources">${rows.join("")}</div>
      <button class="text-link" type="button" data-do="retry">Look for sources again</button>${missing}</section>`;
  }

  function qualityMarkup(): string {
    const levels = hls?.levels ?? [];
    if (levels.length < 2) return "";
    const chosen = hls!.autoLevelEnabled ? -1 : hls!.currentLevel;
    const options = levels
      .map((level, index) => ({ index, label: level.height ? `${level.height}p` : `${Math.round(level.bitrate / 1000)} kbps` }))
      .reverse();
    return `<section><h4>Quality</h4><div class="chips">${[{ index: -1, label: "Auto" }, ...options]
      .map(
        ({ index, label }) =>
          `<button class="chip" type="button" data-level="${index}" aria-pressed="${index === chosen}">${label}</button>`,
      )
      .join("")}</div></section>`;
  }

  /** A list to pick one from. */
  function choicesMarkup(heading: string, key: string, names: [value: number, name: string][], chosen: number): string {
    const rows = names.map(
      ([value, name]) =>
        `<button ${attrs({ class: "choice", type: "button", [`data-${key}`]: value, "aria-pressed": String(value === chosen) })}>${icons.check}<span>${escapeHtml(name)}</span></button>`,
    );
    return `<section><h4>${heading}</h4><div class="choices">${rows.join("")}</div></section>`;
  }

  function languagesMarkup(): string {
    const { tracks, chosen } = sound();
    const texts = subtitles?.tracks() ?? [];
    const size = preferences().subtitleSize;
    return [
      tracks.length > 1 ? choicesMarkup("Audio", "sound", [...trackNames(tracks).entries()], chosen) : "",
      texts.length
        ? `${choicesMarkup("Subtitles", "subtitles", [[-1, "Off"], ...trackNames(texts).entries()], subtitles!.chosen())}
          <section><h4>Subtitle size</h4><div class="chips">${SUBTITLE_SIZES.map((value) => `<button class="chip" type="button" data-size="${value}" aria-pressed="${value === size}">${SIZE_NAMES[value]}</button>`).join("")}</div></section>`
        : "",
    ].join("");
  }

  function renderPanel(): void {
    const element = el("panel");
    // The button that was just pressed is replaced as well; the keyboard stays on it.
    const stops = (): HTMLElement[] => [...element.querySelectorAll<HTMLElement>("button, select, a, summary")];
    const at = stops().indexOf(document.activeElement as HTMLElement);
    fillPanel(element);
    if (at >= 0) stops()[at]?.focus({ preventScroll: true });
  }

  function fillPanel(element: HTMLElement): void {
    if (panel === "episodes" && detail) {
      const now = episodeNow();
      boardView ??= boardFor(detail, now);
      const board = boardView && boardMarkup(detail, boardView, now && { ...now, label: "Playing" });
      element.innerHTML = `${panelHead(panel)}${board ?? ""}`;
    } else if (panel === "languages") {
      element.innerHTML = `${panelHead(panel)}${languagesMarkup()}`;
    } else if (panel === "options") {
      const speed = preferences().speed;
      element.innerHTML = `${panelHead(panel)}
        <section><h4>Speed</h4><div class="chips">${SPEEDS.map((value) => `<button class="chip" type="button" data-speed="${value}" aria-pressed="${value === speed}">${value === 1 ? "Normal" : `${value}x`}</button>`).join("")}</div></section>
        ${qualityMarkup()}
        ${sourcesMarkup()}`;
    }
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

  function openEnd(markup: string): void {
    const end = el("end");
    end.innerHTML = `<div class="player-end-inner">${markup}</div>`;
    end.hidden = false;
    mark("is-ended", true);
    end.querySelector<HTMLElement>(".btn")?.focus({ preventScroll: true });
    wake();
  }

  /** How long before the end the next episode is offered. */
  const lead = (duration: number): number => Math.min(40, Math.max(12, duration * 0.02));

  function paintCard(): void {
    const media = video();
    const next = episodeAfter();
    if (!media || !next || cardDismissed || !ready || !Number.isFinite(media.duration)) return;
    const left = media.duration - media.currentTime;
    const card = el("card");
    if (left > lead(media.duration) || media.ended) {
      if (!card.hidden) dismiss("card");
      return;
    }
    const auto = preferences().autoplayNext;
    if (card.hidden) {
      card.innerHTML = `
        <span class="player-card-number" aria-hidden="true">${next.episode}</span>
        <div><p class="player-card-title">Next episode</p><p data-el="countdown"></p>
        <div class="actions"><button class="btn btn--primary btn--small" type="button" data-do="next">${icons.play}<span>Play now</span></button>
        <button class="btn btn--secondary btn--small" type="button" data-do="dismiss-card"><span>Watch credits</span></button></div></div>`;
      card.hidden = false;
    }
    el("countdown").textContent = auto
      ? `Season ${next.season}, starts in ${Math.max(1, Math.ceil(left / (media.playbackRate || 1)))}`
      : `Season ${next.season}`;
  }

  function showEnd(): void {
    const next = episodeAfter();
    const ideas = item ? similarTo(item, 4) : [];
    const lead = next
      ? `<button class="btn btn--primary" type="button" data-do="next">${icons.play}<span>Next episode</span></button>`
      : "";
    openEnd(`
      <h3>${next ? "Up next" : "That’s the end"}</h3>
      <p>${next ? episodeText(next) : escapeHtml(item?.title ?? "")}</p>
      <div class="actions">${lead}
        <button class="btn ${next ? "btn--secondary" : "btn--primary"}" type="button" data-do="replay">${icons.replay}<span>Watch again</span></button>
        <button class="btn btn--secondary" type="button" data-do="exit"><span>Leave player</span></button>
      </div>
      ${ideas.length && !next ? `<h4>More like this</h4><ul class="player-ideas">${ideas.map((idea) => `<li>${cardMarkup(idea)}</li>`).join("")}</ul>` : ""}`);
  }

  function askStillWatching(next: Episode): void {
    openEnd(`
      <h3>Still watching ${escapeHtml(item?.title ?? "this")}?</h3>
      <p>${episodeText(next)} is next.</p>
      <div class="actions">
        <button class="btn btn--primary" type="button" data-do="next">${icons.play}<span>Keep watching</span></button>
        <button class="btn btn--secondary" type="button" data-do="exit"><span>Leave player</span></button>
      </div>`);
  }

  function finish(): void {
    save();
    paintPlaying();
    dismiss("card");
    const next = episodeAfter();
    if (!next || cardDismissed || !preferences().autoplayNext) {
      showEnd();
    } else if (++unattended > UNATTENDED_LIMIT) {
      askStillWatching(next);
    } else {
      host.onEpisode(next);
    }
  }

  // ---------- Events ----------

  function act(action: string): void {
    switch (action) {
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
      const at = ready && media ? media.currentTime : startPosition();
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
    if (level && hls) {
      hls.currentLevel = Number(level.dataset.level);
      renderPanel();
    }
    const page = target.closest<HTMLElement>('[data-action="board-page"]');
    if (page && boardView) {
      boardView = { ...boardView, page: Number(page.dataset.page) };
      renderPanel();
    }
  });

  root.addEventListener("change", (event) => {
    const select = event.target as HTMLSelectElement;
    if (select.dataset.change === "season") {
      boardView = { season: Number(select.value), page: 0 };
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

  let lastPointer = "mouse";
  let lastTap = { time: 0, side: "" };
  function connectPicture(): void {
    const tap = el("tap");
    tap.addEventListener("pointerup", (event) => {
      lastPointer = event.pointerType;
      if (event.pointerType !== "touch") return;
      const share = event.clientX / tap.clientWidth;
      const side = share < 0.35 ? "left" : share > 0.65 ? "right" : "";
      const quick = event.timeStamp - lastTap.time < 320 && lastTap.side === side;
      lastTap = { time: event.timeStamp, side };
      if (side && quick) {
        skip(side === "left" ? -SEEK : SEEK, side);
      } else if (player()?.classList.contains("is-awake") && ready && !video()?.paused) {
        mark("is-awake", false);
      } else {
        wake();
      }
    });
    tap.addEventListener("click", () => {
      if (lastPointer === "touch") return;
      if (panel) {
        togglePanel(null);
        return;
      }
      if (!ready) return;
      bezel(video()?.paused ? icons.play : icons.pause);
      toggle();
    });
    tap.addEventListener("dblclick", () => {
      if (lastPointer !== "touch") void toggleFullscreen();
    });

    const seek = el<HTMLInputElement>("seek");
    const tip = el("tip");
    const showTip = (time: number): void => {
      const duration = Number(seek.max);
      tip.hidden = false;
      tip.textContent = clock(time);
      tip.style.setProperty("--at", String(duration ? time / duration : 0));
    };
    seek.addEventListener("input", () => {
      scrubbing = true;
      paintTime(Number(seek.value));
      showTip(Number(seek.value));
    });
    seek.addEventListener("change", () => {
      seekTo(Number(seek.value));
      scrubbing = false;
      tip.hidden = true;
    });
    seek.addEventListener("pointermove", (event) => {
      if (scrubbing || event.pointerType === "touch" || seek.disabled) return;
      const box = seek.getBoundingClientRect();
      const share = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
      showTip(share * Number(seek.max));
    });
    seek.addEventListener("pointerleave", () => {
      if (!scrubbing) tip.hidden = true;
    });
    const volume = el<HTMLInputElement>("volume");
    volume.addEventListener("input", () => setVolume(Number(volume.value)));

    const media = video()!;
    subtitles = connectSubtitles(media, el("subtitlesTop"), el("subtitles"), paintLanguages);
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
      if (!scrubbing) paintTime();
      paintCard();
      if (Date.now() - savedAt > SAVE_EVERY && !media.paused) save();
    });
    media.addEventListener("progress", () => !scrubbing && paintTime());
    media.addEventListener("durationchange", () => paintTime());
    media.addEventListener("play", () => {
      dismiss("end");
      paintPlaying();
      wake();
    });
    media.addEventListener("pause", () => {
      paintPlaying();
      wake();
      save();
    });
    media.addEventListener("ended", finish);
    media.addEventListener("waiting", () => setBuffering(ready));
    media.addEventListener("seeking", () => setBuffering(ready));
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
    const inPanel = Boolean(target.closest(".player-panel, .player-end"));
    const shortcuts: Record<string, () => void> = {
      " ": toggle,
      k: toggle,
      j: () => skip(-SEEK),
      l: () => skip(SEEK),
      m: () => {
        toggleMute();
        showLevel();
      },
      f: () => void toggleFullscreen(),
      p: () => void togglePictureInPicture(),
      n: () => act("next"),
      c: toggleSubtitles,
      e: () => !el("episodesButton").hidden && togglePanel("episodes"),
      s: () => togglePanel("options"),
      "?": () => host.onHelp(),
    };
    if (!inPanel) {
      const louder = (): void => changeVolume(0.1);
      const quieter = (): void => changeVolume(-0.1);
      // On the volume slider the sideways arrows are for the volume as well.
      const onVolume = target === el("volume");
      shortcuts.ArrowLeft = onVolume ? quieter : () => skip(-SEEK);
      shortcuts.ArrowRight = onVolume ? louder : () => skip(SEEK);
      shortcuts.ArrowUp = louder;
      shortcuts.ArrowDown = quieter;
      shortcuts.Home = () => seekTo(0);
    }
    if (/^\d$/.test(key) && media?.duration) {
      shortcuts[key] = () => seekTo((media.duration * Number(key)) / 10);
    }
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
    el("fullscreen").innerHTML = full ? icons.fullscreenExit : icons.fullscreen;
    el("fullscreen").setAttribute("aria-label", full ? "Exit full screen" : "Full screen");
    el("fullscreen").title = full ? "Exit full screen" : "Full screen";
    if (!full) wentFullscreen = false;
  });
  window.addEventListener("offline", () => mark("is-offline", true));
  window.addEventListener("online", () => {
    mark("is-offline", false);
    const stuck = ready && player()?.classList.contains("is-buffering");
    if (goOn) goOn();
    else if (hls) hls.startLoad();
    else if (stuck) start(activeIndex, { fallback: true, at: video()!.currentTime });
  });
  window.addEventListener("pagehide", save);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) save();
  });

  function mount(): void {
    root.innerHTML = shellMarkup;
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
      for (const timer of [sleepTimer, restTimer, bezelTimer]) window.clearTimeout(timer);
      if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
      if (wentFullscreen && document.fullscreenElement) document.exitFullscreen().catch(() => {});
      wentFullscreen = false;
      stop();
      root.innerHTML = "";
      request = item = detail = response = null;
      streams = [];
      panel = subtitles = null;
      if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
    },
    isOpen,
    art: () => root.querySelector<HTMLElement>(".player-art"),
  };
}
