import Hls from "hls.js/light";
import type { MediaType, WatchResponse, WatchStream } from "../shared/types";
import { fetchWatch, type WatchOptions } from "./api";
import { escapeHtml, icons, imgUrl } from "./ui";

export interface PlayerOpenOptions extends WatchOptions {
  mediaType: MediaType;
  id: number;
  title: string;
  /** Backdrop shown behind the loading message. */
  art?: string | null;
}

export interface PlayerController {
  open(options: PlayerOpenOptions): void;
  close(): boolean;
  isOpen(): boolean;
}

export function createPlayer(root: HTMLElement, onToggle: () => void): PlayerController {
  let activeOptions: PlayerOpenOptions | null = null;
  let response: WatchResponse | null = null;
  let streams: WatchStream[] = [];
  let activeIndex = 0;
  let sequence = 0;
  let abort: AbortController | null = null;
  let hls: Hls | null = null;
  let returnFocus: HTMLElement | null = null;

  function cleanupHls(): void {
    if (hls) {
      hls.destroy();
      hls = null;
    }
  }

  function videoElement(): HTMLVideoElement | null {
    return root.querySelector<HTMLVideoElement>("#player-video");
  }

  function setOverlay(text: string, spinner: boolean, hidden = false): void {
    const overlay = root.querySelector<HTMLElement>("#player-overlay");
    if (!overlay) return;
    overlay.classList.toggle("is-hidden", hidden);
    const spinnerEl = overlay.querySelector<HTMLElement>(".player-spinner");
    if (spinnerEl) spinnerEl.hidden = !spinner;
    const textEl = overlay.querySelector<HTMLElement>("#player-overlay-text");
    if (textEl) textEl.textContent = text;
  }

  function subtitleFor(options: PlayerOpenOptions): string {
    const bits: string[] = [];
    if (options.mediaType === "tv") {
      bits.push(`S${options.season ?? 1} E${options.episode ?? 1}`);
    }
    if (options.year) bits.push(options.year);
    return bits.join(", ");
  }

  function shellMarkup(options: PlayerOpenOptions, body: string): string {
    const title = escapeHtml(options.title);
    const sub = escapeHtml(subtitleFor(options));
    return `
      <div class="player-backdrop" data-player-backdrop>
        <div class="player-shell" role="dialog" aria-modal="true" aria-label="${title}">
          <div class="player-head">
            <button class="player-close" type="button" data-player-close aria-label="Close player" title="Close player">${icons.back}</button>
            <div class="player-heading">
              <h2 class="player-title">${title}</h2>
              ${sub ? `<p class="player-sub">${sub}</p>` : ""}
            </div>
          </div>
          ${body}
        </div>
      </div>`;
  }

  function stageMarkup(options: PlayerOpenOptions): string {
    const art = options.art
      ? `<img class="player-art" src="${escapeHtml(imgUrl(options.art, "w1280"))}" alt="">`
      : "";
    return `
      <div class="player-stage">
        <video class="player-video" id="player-video" controls playsinline preload="metadata"></video>
        <div class="player-overlay" id="player-overlay">
          ${art}
          <div class="player-spinner" aria-hidden="true"></div>
          <p id="player-overlay-text">Finding the best stream…</p>
        </div>
      </div>
      <div class="player-info" id="player-info"></div>`;
  }

  function renderLoading(options: PlayerOpenOptions): void {
    render(options, stageMarkup(options));
  }

  function render(options: PlayerOpenOptions, body: string): void {
    const opening = !isOpen();
    if (opening) returnFocus = document.activeElement as HTMLElement | null;
    root.innerHTML = shellMarkup(options, body);
    root.firstElementChild?.classList.toggle("is-opening", opening);
    onToggle();
    root.querySelector<HTMLElement>("[data-player-close]")?.focus({ preventScroll: true });
  }

  function updateInfo(): void {
    const info = root.querySelector<HTMLElement>("#player-info");
    if (!info || !response) return;
    const active = streams[activeIndex];
    const errorList = response.errors.length
      ? `<details class="player-errors"><summary>${response.errors.length} source${response.errors.length === 1 ? "" : "s"} didn't return a stream</summary><ul>${response.errors
          .slice(0, 20)
          .map(
            (err) =>
              `<li><strong>${escapeHtml(err.source)}</strong> ${escapeHtml(err.message)}</li>`,
          )
          .join("")}</ul></details>`
      : "";
    if (!streams.length) {
      info.innerHTML = `
        <div class="player-empty">
          <h3>No playable stream found</h3>
          <p>Every configured provider, site and list source was tried. You can retry or use the watch options link.</p>
          <button class="btn btn--primary" type="button" data-player-refresh>Try again</button>
        </div>
        ${errorList}`;
      return;
    }
    const activeLine = active
      ? `<span class="quality-badge${active.quality >= 2160 ? " quality-badge--4k" : ""}">${escapeHtml(active.qualityLabel)}</span>
         <strong>${escapeHtml(active.provider)}</strong>
         <span class="player-active-meta">${escapeHtml(active.label)}, ${escapeHtml(active.format.toUpperCase())}</span>`
      : "";
    const list = streams
      .map((stream, index) => {
        const selected = index === activeIndex;
        return `<button class="player-source${selected ? " is-active" : ""}" type="button" data-stream-index="${index}" aria-pressed="${selected}">
          <span class="quality-badge${stream.quality >= 2160 ? " quality-badge--4k" : ""}">${escapeHtml(stream.qualityLabel)}</span>
          <span class="player-source-main"><span class="player-source-provider">${escapeHtml(stream.provider)}</span><span class="player-source-label">${escapeHtml(stream.label)}</span></span>
          <span class="player-source-format">${escapeHtml(stream.format.toUpperCase())}</span>
        </button>`;
      })
      .join("");
    info.innerHTML = `
      <div class="player-active">${activeLine}</div>
      <p class="player-hint">${streams.length} stream${streams.length === 1 ? "" : "s"}, best quality first</p>
      <div class="player-source-list">${list}</div>
      ${errorList}`;
  }

  function loadStream(index: number, allowFallback = false): void {
    const stream = streams[index];
    const video = videoElement();
    if (!stream || !video) return;
    activeIndex = index;
    cleanupHls();
    updateInfo();
    setOverlay(`Loading ${stream.qualityLabel} from ${stream.provider}…`, true);
    video.pause();
    video.removeAttribute("src");
    video.load();

    const canFallback = allowFallback && index + 1 < streams.length;
    let failed = false;
    const fail = (message: string): void => {
      if (failed) return;
      failed = true;
      cleanupHls();
      if (canFallback) {
        loadStream(index + 1, true);
        return;
      }
      setOverlay(message, false);
    };

    const onPlaying = () => setOverlay("", false, true);
    video.oncanplay = onPlaying;
    video.onplaying = onPlaying;
    video.onerror = () => {
      const code = video.error?.code;
      fail(
        `Playback failed for ${stream.provider} (${stream.qualityLabel})${code ? ` (code ${code})` : ""}. Try another source.`,
      );
    };

    const url = stream.playUrl;
    if (stream.format === "hls") {
      // Prefer hls.js whenever MSE is available. Some Chromium builds report
      // native HLS support via canPlayType but fail to demux it.
      if (Hls.isSupported()) {
        const instance = new Hls({ enableWorker: true, lowLatencyMode: false });
        hls = instance;
        instance.loadSource(url);
        instance.attachMedia(video);
        instance.on(Hls.Events.MANIFEST_PARSED, () => {
          if (hls !== instance) return;
          video.play().catch(() => {});
        });
        instance.on(Hls.Events.ERROR, (_event, data) => {
          if (hls !== instance || !data.fatal) return;
          fail(
            `HLS playback failed for ${stream.provider} (${data.details ?? data.type}). Try another source.`,
          );
        });
      } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = url;
        video.load();
        video.play().catch(() => {});
      } else {
        fail("HLS playback is not supported in this browser.");
      }
    } else {
      video.src = url;
      video.load();
      video.play().catch(() => {});
    }
  }

  function renderLoaded(res: WatchResponse, options: PlayerOpenOptions): void {
    response = res;
    streams = res.streams;
    activeIndex = 0;
    renderLoading(options);
    if (!streams.length) {
      setOverlay("", false);
    }
    updateInfo();
    if (streams.length) loadStream(0, true);
  }

  function renderError(message: string, options: PlayerOpenOptions): void {
    render(
      options,
      `<div class="player-error-panel"><h3>Couldn’t find streams</h3><p>${escapeHtml(message)}</p><button class="btn btn--primary" type="button" data-player-refresh>Try again</button></div>`,
    );
  }

  function request(options: PlayerOpenOptions): void {
    activeOptions = options;
    const seq = ++sequence;
    abort?.abort();
    abort = new AbortController();
    renderLoading(options);
    fetchWatch(options.mediaType, options.id, {
      title: options.title,
      year: options.year,
      runtime: options.runtime,
      season: options.season,
      episode: options.episode,
      refresh: options.refresh,
      signal: abort.signal,
    })
      .then((res) => {
        if (seq !== sequence) return;
        renderLoaded(res, options);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        if (seq !== sequence) return;
        renderError(error instanceof Error ? error.message : String(error), options);
      });
  }

  root.addEventListener("click", (event) => {
    const target = event.target as Element;
    if (!(target instanceof Element)) return;
    if (target.closest("[data-player-close]")) {
      close();
      return;
    }
    if (target.classList.contains("player-backdrop")) {
      close();
      return;
    }
    const refresh = target.closest<HTMLElement>("[data-player-refresh]");
    if (refresh && activeOptions) {
      request({ ...activeOptions, refresh: true });
      return;
    }
    const sourceButton = target.closest<HTMLElement>("[data-stream-index]");
    if (sourceButton) {
      const index = Number(sourceButton.dataset.streamIndex);
      if (Number.isInteger(index) && index >= 0 && index < streams.length) {
        loadStream(index);
      }
    }
  });

  function close(): boolean {
    if (!root.firstElementChild) return false;
    sequence++;
    abort?.abort();
    abort = null;
    cleanupHls();
    const video = videoElement();
    if (video) {
      video.pause();
      video.removeAttribute("src");
      video.load();
    }
    root.innerHTML = "";
    response = null;
    streams = [];
    activeOptions = null;
    onToggle();
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    returnFocus = null;
    return true;
  }

  function open(options: PlayerOpenOptions): void {
    request(options);
  }

  function isOpen(): boolean {
    return Boolean(root.firstElementChild);
  }

  return { open, close, isOpen };
}
