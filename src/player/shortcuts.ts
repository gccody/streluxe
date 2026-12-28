import { SEEK } from "./gestures";

interface Controls {
  toggle(): void;
  skip(seconds: number): void;
  toggleMute(): void;
  showLevel(): void;
  toggleFullscreen(): Promise<void>;
  togglePictureInPicture(): Promise<void>;
  act(action: string): void;
  toggleSubtitles(): void;
  el(key: string): HTMLElement;
  togglePanel(name: "episodes" | "options"): void;
  changeVolume(by: number): void;
  seekTo(time: number): void;
  media: HTMLVideoElement | null;
  help(): void;
}

export function playerShortcuts(target: HTMLElement, key: string, controls: Controls) {
  const { toggle, skip, toggleMute, showLevel, toggleFullscreen, togglePictureInPicture, act,
    toggleSubtitles, el, togglePanel, changeVolume, seekTo, media, help } = controls;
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
    "?": help,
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
  return shortcuts;
}
