import type { SubtitleOffer } from "../../shared/types";
import { externalSubtitles } from "./external";
import { preferences, setPreferences } from "../core/store";
import { closest } from "./tracks";

/**
 * The subtitles of whatever the player has loaded. Both hls.js and Safari list them as the
 * video's text tracks. We draw them ourselves, so that they look the same in every browser
 * and make way for the controls.
 */

export interface Subtitles {
  tracks(): TextTrack[];
  load(stream: number): void;
  clear(): void;
  external(): { tracks: SubtitleOffer[]; selected: number };
  /** Which of them is on; -1 for none. */
  chosen(): number;
  /** Turn one of them on and remember that; -1 turns them off. */
  choose(index: number): void;
  /** Off, or back on in the language that was used last. */
  toggle(): void;
  /** Go on without them, just for now. */
  drop(): void;
}

/** Files converted from other formats carry codes along, such as {\an8} for "at the top". */
function clean(cue: VTTCue): void {
  if (!cue.text.includes("{\\")) return;
  if (cue.text.includes("{\\an8}")) cue.line = 0;
  cue.text = cue.text.replace(/\{\\[^}]*\}/g, "");
}

/** The place is a line counted from the top, or a share of the height. */
function isHigh({ line, snapToLines }: VTTCue): boolean {
  if (typeof line !== "number") return false;
  return snapToLines ? line >= 0 && line < 7 : line < 50;
}

export function connectSubtitles(
  media: HTMLVideoElement,
  top: HTMLElement,
  bottom: HTMLElement,
  onChange: () => void,
  onError: () => void,
): Subtitles {
  let current: TextTrack | undefined;
  /** Set while something else shows the picture: the iPhone's own player, or a floating window. */
  let elsewhere = false;

  const tracks = (): TextTrack[] =>
    Array.from(media.textTracks).filter(({ kind }) => kind === "subtitles" || kind === "captions");
  const chosen = (): number => (current ? tracks().indexOf(current) : -1);
  const showing = (): number => tracks().findIndex(({ mode }) => mode === "showing");

  function draw(): void {
    const high: HTMLElement[] = [];
    const low: HTMLElement[] = [];
    for (const cue of elsewhere ? [] : (Array.from(current?.activeCues ?? []) as VTTCue[])) {
      clean(cue);
      const line = document.createElement("p");
      line.append(cue.getCueAsHTML());
      (isHigh(cue) ? high : low).push(line);
    }
    top.replaceChildren(...high);
    bottom.replaceChildren(...low);
  }

  function turnOn(index: number): void {
    const list = tracks();
    current = list[index];
    for (const track of list) {
      const mode = track !== current ? "disabled" : elsewhere ? "showing" : "hidden";
      if (track.mode !== mode) track.mode = mode;
      track.oncuechange = track === current ? draw : null;
    }
    draw();
    onChange();
  }

  /** What the viewer picked last counts for every title that has it. */
  function apply(): void {
    const { subtitles, subtitlesOn } = preferences();
    turnOn(subtitlesOn ? closest(tracks(), subtitles) : -1);
  }

  function choose(index: number): void {
    const track = tracks()[index];
    if (track) setPreferences({ subtitles: { label: track.label, language: track.language } });
    setPreferences({ subtitlesOn: Boolean(track) });
    turnOn(index);
  }

  function toggle(): void {
    if (chosen() >= 0) {
      choose(-1);
      return;
    }
    const likely = [preferences().subtitles, { label: "", language: navigator.language }];
    choose(likely.map((track) => closest(tracks(), track)).find((index) => index >= 0) ?? 0);
  }

  for (const type of ["addtrack", "removetrack"] as const) {
    media.textTracks.addEventListener(type, apply);
  }
  // The browser turns one on by itself when the system's settings ask for captions.
  media.textTracks.addEventListener("change", () => {
    if (!elsewhere && showing() >= 0) turnOn(showing());
  });
  // Where our page isn't, only the browser can draw them.
  for (const type of ["webkitbeginfullscreen", "enterpictureinpicture"]) {
    media.addEventListener(type, () => {
      elsewhere = true;
      turnOn(chosen());
    });
  }
  for (const type of ["webkitendfullscreen", "leavepictureinpicture"]) {
    media.addEventListener(type, () => {
      // The iPhone's own player has a subtitle menu too.
      const now = showing();
      elsewhere = false;
      if (now === chosen()) turnOn(now);
      else choose(now);
    });
  }

  let lookup: AbortController | undefined;
  const added = new Map<HTMLTrackElement, SubtitleOffer>();
  function clear() {
    lookup?.abort();
    lookup = undefined;
    for (const element of added.keys()) element.remove();
    added.clear();
    turnOn(-1);
  }

  function load(stream: number) {
    if (lookup) return;
    lookup = new AbortController();
    const { signal } = lookup;
    void externalSubtitles(stream, signal).then(offers => {
      if (signal.aborted) return;
      for (const offer of offers) {
        const element = document.createElement("track");
        element.kind = "subtitles";
        element.label = offer.label;
        element.srclang = offer.language;
        element.src = `/api/stream/${stream}/subtitles/${offer.file}.vtt`;
        element.onerror = () => {
          if (signal.aborted) return;
          if (current === element.track) onError();
          added.delete(element);
          element.remove();
        };
        added.set(element, offer);
        media.append(element);
      }
    }).catch(() => { /* Embedded tracks still work without a directory. */ });
  }

  function external() {
    return { tracks: [...added.values()], selected: [...added.keys()].findIndex(el => el.track === current) };
  }

  return { tracks, chosen, choose, toggle, load, clear, external, drop: () => turnOn(-1) };
}
