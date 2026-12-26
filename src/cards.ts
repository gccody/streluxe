import type { TitleSummary } from "../shared/types";
import { rankOf, type PageRow } from "./catalog";
import { icons } from "./icons";
import { continueWatching, resumePoint, type ContinueItem } from "./store";
import {
  detailsLink,
  episodeCode,
  escapeHtml,
  imgUrl,
  listButtonMarkup,
  mediaLabel,
  pictureMarkup,
  playButtonMarkup,
  playPath,
  progressMarkup,
  rankMarkup,
  ratingMarkup,
  timeLeft,
  tint,
  titleArtMarkup,
  titleData,
} from "./ui";

/** Titles as cards, and the rows, grids and feeds they are laid out in. */

function posterImage(path: string): string {
  return pictureMarkup(path, {
    size: "w500",
    set: [
      ["w185", 185],
      ["w342", 342],
      ["w500", 500],
    ],
    sizes: "(max-width: 720px) 34vw, 15vw",
  });
}

function wideImage(path: string): string {
  return pictureMarkup(path, {
    size: "w780",
    set: [
      ["w300", 300],
      ["w780", 780],
    ],
    sizes: "(max-width: 720px) 60vw, 22vw",
  });
}

/** Landscape artwork with the title set on it; the poster fills in for a missing backdrop. */
function wideArt(item: TitleSummary, extra = ""): string {
  const path = item.backdropPath ?? item.posterPath;
  const crop = item.backdropPath ? "" : " art--crop";
  return `<span class="card-art card-art--wide art${crop}" style="${tint(item)}">${path ? wideImage(path) : ""}<span class="card-title">${escapeHtml(item.title)}</span>${extra}</span>`;
}

function posterArt(item: TitleSummary, rank: number | null): string {
  const tag = rank ? `<span class="top-ten card-tag"></span>` : "";
  const image = item.posterPath ? posterImage(item.posterPath) : "";
  const progress = progressMarkup(resumePoint(item.mediaType, item.id));
  return `<span class="card-art art" style="${tint(item)}"><span class="art-fallback">${escapeHtml(item.title)}</span>${image}${tag}${progress}</span>`;
}

export function cardMarkup(
  item: TitleSummary,
  options: { wide?: boolean; badge?: boolean } = {},
): string {
  const wide = options.wide && item.backdropPath;
  const rank = wide || options.badge === false ? null : rankOf(item.mediaType, item.id);
  return detailsLink(item, wide ? wideArt(item) : posterArt(item, rank), {
    class: `card${wide ? " card--wide" : ""}`,
    "aria-label": [item.title, item.year, rank && "Top 10"].filter(Boolean).join(", "),
    "data-preview": true,
  });
}

/** Picks up where it was left: the card itself plays, with details and removal beside it. */
function continueMarkup(entry: ContinueItem): string {
  const { item, season, episode } = entry;
  const code = season !== null && episode !== null ? episodeCode(season, episode) : "";
  const left = entry.position > 0 && entry.duration > 0 ? timeLeft(entry) : "Up next";
  const label = [entry.position > 0 ? "Resume" : "Play", item.title, code].filter(Boolean).join(" ");
  const extra = `<span class="card-play">${icons.play}</span>${progressMarkup(entry)}`;
  return `
    <div class="card card--wide card--continue" ${titleData(item)}>
      <a class="card-link" href="${playPath(item, entry)}" data-play ${titleData(item)} aria-label="${escapeHtml(label)}" draggable="false">${wideArt(item, extra)}</a>
      <div class="card-caption">
        <span class="card-caption-text">${code ? `<b>${code}</b> ` : ""}${left}</span>
        ${detailsLink(item, icons.info, { class: "mini-btn", "aria-label": `Details for ${item.title}`, title: "Details" })}
        <button class="mini-btn" type="button" data-action="forget" ${titleData(item)} aria-label="Remove ${escapeHtml(item.title)} from Continue Watching" title="Remove from this row">${icons.close}</button>
      </div>
    </div>`;
}

/** The hint to see the whole row stays with the last word, also when the title takes two lines. */
function rowLink(row: PageRow, href: string): string {
  const [, start = "", last = ""] = /^(.*?)(\S*)$/.exec(row.title) ?? [];
  return `<a href="${escapeHtml(href)}">${escapeHtml(start)}<span class="row-last">${escapeHtml(last)}<span class="row-more"><span>See all</span>${icons.chevronRight}</span></span></a>`;
}

export function rowMarkup(row: PageRow): string {
  const title = escapeHtml(row.title);
  const heading = row.href ? rowLink(row, row.href) : title;
  const cells =
    row.style === "continue"
      ? continueWatching().map((entry) => `<li>${continueMarkup(entry)}</li>`)
      : row.items.map((item, index) =>
          row.style === "ranked"
            ? `<li class="ranked-item"><span class="rank" aria-hidden="true">${index + 1}</span>${cardMarkup(item, { badge: false })}</li>`
            : `<li>${cardMarkup(item, { wide: row.style === "wide" })}</li>`,
        );
  return `
    <section class="row row--${row.style}" data-row-id="${escapeHtml(row.id)}" aria-label="${title}">
      <div class="row-head"><h2 class="row-title">${heading}</h2><span class="row-pages" aria-hidden="true"></span></div>
      <div class="row-wrap" data-at-start data-at-end>
        <button class="row-arrow row-arrow--left" type="button" tabindex="-1" data-action="scroll-row" data-direction="-1" aria-label="Scroll ${title} back">${icons.chevronLeft}</button>
        <ul class="row-track">${cells.join("")}</ul>
        <button class="row-arrow row-arrow--right" type="button" tabindex="-1" data-action="scroll-row" data-direction="1" aria-label="Scroll ${title} forward">${icons.chevronRight}</button>
      </div>
    </section>`;
}

export function gridMarkup(items: TitleSummary[], options: { badge?: boolean } = {}): string {
  return `<ul class="grid">${items.map((item) => `<li>${cardMarkup(item, options)}</li>`).join("")}</ul>`;
}

/** Card for "More like this", with enough text to decide on. */
export function similarMarkup(item: TitleSummary): string {
  return `
    <li class="similar">
      ${detailsLink(item, wideArt(item), { class: "similar-link", "aria-label": item.title })}
      <div class="similar-body">
        <div class="similar-head">
          <div class="meta">${ratingMarkup(item)}${item.year ? `<span>${escapeHtml(item.year)}</span>` : ""}<span>${mediaLabel(item.mediaType)}</span></div>
          ${listButtonMarkup(item, "icon")}
        </div>
        <p class="similar-text">${escapeHtml(item.overview || "No description yet.")}</p>
      </div>
    </li>`;
}

/** One title in the New & Popular feed. The page takes its light from whichever is in view. */
export function feedMarkup(item: TitleSummary, position: number | null): string {
  const path = item.backdropPath ?? item.posterPath;
  const image = path
    ? pictureMarkup(path, {
        size: "w1280",
        set: [
          ["w780", 780],
          ["w1280", 1280],
        ],
        sizes: "(max-width: 720px) 100vw, 62vw",
      })
    : "";
  return `
    <article class="feed-item${position ? " feed-item--ranked" : ""}" ${titleData(item)}>
      ${position ? `<span class="feed-rank" aria-hidden="true">${position}</span>` : ""}
      ${detailsLink(item, image, {
        class: `feed-art art${item.backdropPath ? "" : " art--crop"}`,
        style: tint(item),
        "aria-label": item.title,
        tabindex: -1,
      })}
      <div class="feed-text">
        ${titleArtMarkup(item, "h2")}
        <div class="meta">${position ? "" : rankMarkup(rankOf(item.mediaType, item.id))}${ratingMarkup(item)}${item.year ? `<span>${escapeHtml(item.year)}</span>` : ""}<span>${mediaLabel(item.mediaType)}</span><span>${escapeHtml(item.genres.slice(0, 3).join(", "))}</span></div>
        <p class="feed-overview">${escapeHtml(item.overview)}</p>
        <div class="actions">
          ${playButtonMarkup(item)}
          ${detailsLink(item, `${icons.info}<span>More Info</span>`, { class: "btn btn--secondary" })}
          ${listButtonMarkup(item, "icon")}
        </div>
      </div>
    </article>`;
}

// ---------- While loading ----------

const block = (className: string): string => `<div class="skeleton ${className}"></div>`;

export function gridSkeleton(count = 18): string {
  return `<div class="grid" aria-hidden="true">${block("skeleton-card").repeat(count)}</div>`;
}

export function rowsSkeleton(count = 3): string {
  const row = `<div class="skeleton-row">${block("skeleton-title")}<div class="skeleton-track">${block("skeleton-card").repeat(9)}</div></div>`;
  return `<div class="rows rows--loading" aria-hidden="true">${row.repeat(count)}</div>`;
}

export function thumbnail(path: string): string {
  return `<img src="${escapeHtml(imgUrl(path, "w300"))}" alt="" decoding="async" draggable="false">`;
}
