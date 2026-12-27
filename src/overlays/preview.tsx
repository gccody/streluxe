import type { MediaType, TitleDetail, TitleSummary } from "../../shared/types";
import { lightFocus } from "../app/ambient";
import { fetchTitle, loadedTitle } from "../core/api";
import { findTitle, rankOf } from "../core/catalog";
import { renderInto, dispose } from "../components/render";
import { Icon, identity, artStyle, ListButton, Rate, Score } from "../components/Title";
import { Progress } from "../components/Cards";
import { Match, Rank, lengthText } from "./Details";
import { titlePath } from "../core/router";
import { resumePoint } from "../core/store";
import { imgUrl, playLabel, playPath, mediaLabel, episodeCode, timeLeft } from "../components/ui";
const OPEN_DELAY = 420;
const EDGE = 12;

export interface Preview {
  close(): void;
  isOpen(): boolean;
  /** The card the open preview grew out of. */
  origin(): HTMLElement | null;
}

function PreviewContent({ item, detail }: { item: TitleSummary; detail: TitleDetail | null }) {
  const path = item.backdropPath ?? item.posterPath;
  const resume = resumePoint(item.mediaType, item.id);
  const label = playLabel(resume, true);
  const code =
    resume?.season != null && resume.episode != null ? episodeCode(resume.season, resume.episode) : "";
  return (
    <>
      <a
        href={titlePath(item)}
        draggable={false}
        className="preview-link"
        tabIndex={-1}
        aria-label={item.title}
        {...identity(item)}
      >
        <span
          className={item.backdropPath ? "preview-art art" : "preview-art art art--crop"}
          style={artStyle(item)}
        >
          {path && <img src={imgUrl(path, "w780")} alt="" decoding="async" draggable={false} />}
          <Progress point={resume} />
        </span>
      </a>
      <div className="preview-body">
        <div className="preview-actions">
          <a
            className="round-btn round-btn--play"
            href={playPath(item, resume)}
            data-play
            {...identity(item)}
            aria-label={label + " " + item.title}
            title={label}
          >
            <Icon name="play" />
          </a>
          <ListButton item={item} />
          <Rate item={item} value="up" />
          <a
            href={titlePath(item)}
            draggable={false}
            className="round-btn preview-more"
            aria-label="More info"
            title="More info"
            {...identity(item)}
          >
            <Icon name="chevronDown" />
          </a>
        </div>
        <p className="preview-title">{item.title}</p>
        <div className="meta preview-meta">
          <Match item={item} />
          <Score item={item} />
          {item.year && <span>{item.year}</span>}
          <span>{lengthText(detail) || mediaLabel(item.mediaType)}</span>
        </div>
        {resume?.position ? (
          <p className="preview-resume">{[code, timeLeft(resume)].filter(Boolean).join(", ")}</p>
        ) : rankOf(item.mediaType, item.id) ? (
          <p className="preview-resume">
            <Rank item={item} />
          </p>
        ) : null}
        <p className="preview-genres">{item.genres.slice(0, 3).join(", ")}</p>
      </div>
    </>
  );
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
    dispose(panel);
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
    const next = document.createElement("div");
    next.className = "preview";
    next.dataset.mediaType = mediaType;
    next.dataset.titleId = String(id);
    renderInto(next, <PreviewContent item={item} detail={loadedTitle(mediaType, id)} />);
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
          renderInto(next, <PreviewContent item={item} detail={detail} />);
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
