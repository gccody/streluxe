import type { MediaType, TitleDetail, TitleSummary } from "../shared/types";
import { lightFocus } from "./ambient";
import { fetchTitle, loadedTitle } from "./api";
import { findTitle, matcher, rankOf } from "./catalog";
import { icons } from "./icons";
import { resumePoint } from "./store";
import {
  detailsLink,
  episodeCode,
  escapeHtml,
  likeButtonMarkup,
  listButtonMarkup,
  matchMarkup,
  mediaLabel,
  parseMarkup,
  pictureMarkup,
  playLabel,
  playPath,
  plural,
  progressMarkup,
  rankMarkup,
  ratingMarkup,
  runtimeText,
  timeLeft,
  tint,
  titleData,
} from "./ui";

const OPEN_DELAY = 420;
const EDGE = 12;

export interface Preview {
  close(): void;
  isOpen(): boolean;
  /** The card the open preview grew out of. */
  origin(): HTMLElement | null;
}

function lengthText(detail: TitleDetail | null): string {
  if (!detail) return "";
  if (detail.mediaType === "tv") {
    return detail.numberOfSeasons ? plural(detail.numberOfSeasons, "season") : "";
  }
  return detail.runtime ? runtimeText(detail.runtime) : "";
}

function metaMarkup(item: TitleSummary, detail: TitleDetail | null): string {
  const length = lengthText(detail);
  return `<div class="meta preview-meta">
    ${matchMarkup(matcher()(item))}
    ${ratingMarkup(item)}
    ${item.year ? `<span>${escapeHtml(item.year)}</span>` : ""}
    <span>${length || mediaLabel(item.mediaType)}</span>
  </div>`;
}

function previewMarkup(item: TitleSummary): string {
  const path = item.backdropPath ?? item.posterPath;
  const image = path ? pictureMarkup(path, { size: "w780", eager: true }) : "";
  const crop = item.backdropPath ? "" : " art--crop";
  const resume = resumePoint(item.mediaType, item.id);
  const label = `${playLabel(resume, true)} ${item.title}`;
  const code =
    resume?.season != null && resume.episode != null ? episodeCode(resume.season, resume.episode) : "";
  const place = resume?.position
    ? `<p class="preview-resume">${[code, timeLeft(resume)].filter(Boolean).join(", ")}</p>`
    : "";
  const rank = rankOf(item.mediaType, item.id);
  return `
    <div class="preview" ${titleData(item)}>
      ${detailsLink(item, `<span class="preview-art art${crop}" style="${tint(item)}">${image}${progressMarkup(resume)}</span>`, { class: "preview-link", tabindex: -1, "aria-label": item.title })}
      <div class="preview-body">
        <div class="preview-actions">
          <a class="round-btn round-btn--play" href="${playPath(item, resume)}" data-play ${titleData(item)} aria-label="${escapeHtml(label)}" title="${playLabel(resume, true)}">${icons.play}</a>
          ${listButtonMarkup(item, "icon")}
          ${likeButtonMarkup(item)}
          ${detailsLink(item, icons.chevronDown, { class: "round-btn preview-more", "aria-label": "More info", title: "More info" })}
        </div>
        <p class="preview-title">${escapeHtml(item.title)}</p>
        ${metaMarkup(item, loadedTitle(item.mediaType, item.id))}
        ${place || (rank ? `<p class="preview-resume">${rankMarkup(rank, true)}</p>` : "")}
        <p class="preview-genres">${escapeHtml(item.genres.slice(0, 3).join(", "))}</p>
      </div>
    </div>`;
}

/**
 * Netflix-style hover preview: resting the mouse on a card grows it into a
 * landscape panel with quick actions, and lends its light to the page. Mouse
 * only; touch and keyboard users open the full details directly.
 */
export function createPreview(root: HTMLElement, options: { onClose: () => void }): Preview {
  const canHover = window.matchMedia("(hover: hover) and (pointer: fine)");
  let timer: number | undefined;
  let candidate: HTMLElement | null = null;
  let source: HTMLElement | null = null;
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
    source = null;
    lightFocus(null);
    options.onClose();
  }

  function open(card: HTMLElement): void {
    close();
    const mediaType = card.dataset.mediaType as MediaType;
    const id = Number(card.dataset.titleId);
    const item = findTitle(mediaType, id);
    if (!item || !card.matches(":hover") || document.body.classList.contains("is-covered")) return;

    const from = card.getBoundingClientRect();
    const viewport = document.documentElement.clientWidth;
    const width = Math.min(Math.max(from.width * 1.4, 330), 440, viewport - EDGE * 2);
    const next = parseMarkup(previewMarkup(item));
    next.style.width = `${width}px`;
    root.append(next);
    panel = next;
    source = card;

    const centerX = from.left + from.width / 2;
    const centerY = from.top + from.height / 2;
    const height = next.offsetHeight;
    const left = Math.min(Math.max(centerX - width / 2, EDGE), viewport - width - EDGE);
    const top = Math.max(Math.min(centerY - height / 2, window.innerHeight - height - EDGE), EDGE);
    next.style.left = `${left + window.scrollX}px`;
    next.style.top = `${top + window.scrollY}px`;
    next.style.setProperty("--from", String(Math.min(1, from.width / width)));
    next.style.transformOrigin = `${centerX - left}px ${centerY - top}px`;
    next.classList.add("is-open");
    next.addEventListener("pointerleave", close);
    lightFocus(item.backdropPath ?? item.posterPath);

    // Fills in the running time, and makes the dialog open complete if it's next.
    void fetchTitle(mediaType, id)
      .then((detail) => {
        if (panel === next) {
          next.querySelector(".preview-meta")?.replaceWith(parseMarkup(metaMarkup(item, detail)));
        }
      })
      .catch(() => {});
  }

  document.addEventListener("pointerover", (event) => {
    if (event.pointerType !== "mouse" || !canHover.matches) return;
    const target = event.target as Element;
    // A quick mouse can be gone before the browser saw it on the panel, which then never "leaves" it.
    if (panel && !panel.contains(target) && !source?.contains(target)) close();
    const card = target.closest?.<HTMLElement>("[data-preview]") ?? null;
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

  return { close, isOpen: () => panel !== null, origin: () => source };
}
