import type { MediaType, TitleSummary } from "../shared/types";
import { previewMarkup } from "./ui";

const OPEN_DELAY = 420;
const EDGE = 12;

export interface PreviewController {
  close(): void;
  isOpen(): boolean;
}

/**
 * Netflix-style hover preview: resting the mouse on a card grows it into a
 * landscape panel with quick actions. Mouse only; touch and keyboard users
 * open the full details directly.
 */
export function createPreview(options: {
  find: (mediaType: MediaType, id: number) => TitleSummary | null;
  onClose: () => void;
}): PreviewController {
  const canHover = window.matchMedia("(hover: hover) and (pointer: fine)");
  let timer: number | undefined;
  let candidate: HTMLElement | null = null;
  let panel: HTMLElement | null = null;

  function cancel(): void {
    window.clearTimeout(timer);
    candidate = null;
  }

  function wait(card: HTMLElement): void {
    window.clearTimeout(timer);
    candidate = card;
    timer = window.setTimeout(() => open(card), OPEN_DELAY);
  }

  function close(): void {
    cancel();
    if (!panel) return;
    panel.remove();
    panel = null;
    options.onClose();
  }

  function open(card: HTMLElement): void {
    close();
    const mediaType = card.dataset.mediaType as MediaType;
    const item = options.find(mediaType, Number(card.dataset.titleId));
    if (!item || !card.matches(":hover") || document.body.classList.contains("modal-open")) return;

    const from = card.getBoundingClientRect();
    const viewport = document.documentElement.clientWidth;
    const width = Math.min(Math.max(from.width * 1.4, 330), 440, viewport - EDGE * 2);
    const holder = document.createElement("div");
    holder.innerHTML = previewMarkup(item);
    panel = holder.firstElementChild as HTMLElement;
    panel.style.width = `${width}px`;
    document.body.append(panel);

    const centerX = from.left + from.width / 2;
    const centerY = from.top + from.height / 2;
    const height = panel.offsetHeight;
    const left = Math.min(Math.max(centerX - width / 2, EDGE), viewport - width - EDGE);
    const top = Math.max(centerY - height / 2, EDGE);
    panel.style.left = `${left + window.scrollX}px`;
    panel.style.top = `${top + window.scrollY}px`;
    panel.style.setProperty("--from", String(Math.min(1, from.width / width)));
    panel.style.transformOrigin = `${centerX - left}px ${centerY - top}px`;
    panel.classList.add("is-open");
    panel.addEventListener("pointerleave", close);
  }

  document.addEventListener("pointerover", (event) => {
    if (event.pointerType !== "mouse" || !canHover.matches) return;
    const target = event.target as Element;
    const card = target.closest?.<HTMLElement>(".card") ?? null;
    if (card === candidate) return;
    cancel();
    if (card) wait(card);
  });
  document.addEventListener("pointerdown", cancel);
  document.documentElement.addEventListener("pointerleave", close);
  // Scrolling moves cards under the pointer: start counting again once it settles.
  document.addEventListener(
    "scroll",
    (event) => {
      if (candidate) wait(candidate);
      else if (event.target !== document) close();
    },
    { capture: true, passive: true },
  );
  window.addEventListener("resize", close);

  return { close, isOpen: () => panel !== null };
}
