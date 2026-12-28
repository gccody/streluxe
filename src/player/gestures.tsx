import type { ReactNode } from "react";
import { Icon } from "../components/Title";
import { clock } from "./progress";

export const SEEK = 10;

interface Gestures {
  el<T extends HTMLElement = HTMLElement>(key: string): T;
  skip(seconds: number, side: "left" | "right"): void;
  player(): HTMLElement | null;
  video(): HTMLVideoElement | null;
  ready(): boolean;
  wake(): void;
  mark(name: string, on: boolean): void;
  closePanel(): boolean;
  bezel(icon: ReactNode): void;
  toggle(): void;
  toggleFullscreen(): Promise<void>;
  paintTime(time: number): void;
  seekTo(time: number): void;
  setVolume(volume: number): void;
  scrubbing(): boolean;
  scrub(value: boolean): void;
}

export function connectGestures(controls: Gestures) {
  const { el, skip, player, video, wake, mark, bezel, toggle, toggleFullscreen, paintTime,
    seekTo, setVolume, ready, closePanel, scrub, scrubbing } = controls;
  let lastPointer = "mouse";
  let lastTap = { time: 0, side: "" };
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
    } else if (player()?.classList.contains("is-awake") && ready() && !video()?.paused) {
      mark("is-awake", false);
    } else {
      wake();
    }
  });
  tap.addEventListener("click", () => {
    if (lastPointer === "touch") return;
    if (closePanel()) return;
    if (!ready()) return;
    bezel(video()?.paused ? <Icon name="play" /> : <Icon name="pause" />);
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
    scrub(true);
    paintTime(Number(seek.value));
    showTip(Number(seek.value));
  });
  seek.addEventListener("change", () => {
    seekTo(Number(seek.value));
    scrub(false);
    tip.hidden = true;
  });
  seek.addEventListener("pointermove", (event) => {
    if (scrubbing() || event.pointerType === "touch" || seek.disabled) return;
    const box = seek.getBoundingClientRect();
    const share = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    showTip(share * Number(seek.max));
  });
  seek.addEventListener("pointerleave", () => {
    if (!scrubbing()) tip.hidden = true;
  });
  const volume = el<HTMLInputElement>("volume");
  volume.addEventListener("input", () => setVolume(Number(volume.value)));

}
