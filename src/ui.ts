import type {
  CatalogRow,
  ProviderGroup,
  TitleDetail,
  TitleSummary,
} from "../shared/types";
import { inList, listKey } from "./api";

export const icons = {
  play: `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M8 5v14l11-7z"/></svg>`,
  info: `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M11 7h2v2h-2zm0 4h2v6h-2zm1-9a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16z"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z"/></svg>`,
  check: `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="m9 16.2-3.5-3.5-1.4 1.4L9 19 20.3 7.7l-1.4-1.4z"/></svg>`,
  close: `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="currentColor" d="M18.3 5.7 12 12l6.3 6.3-1.4 1.4L10.6 13.4 4.3 19.7 2.9 18.3 9.2 12 2.9 5.7 4.3 4.3l6.3 6.3 6.3-6.3z"/></svg>`,
  chevronLeft: `<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path fill="currentColor" d="M15.4 7.4 14 6l-6 6 6 6 1.4-1.4L10.8 12z"/></svg>`,
  chevronRight: `<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path fill="currentColor" d="M8.6 16.6 10 18l6-6-6-6-1.4 1.4L13.2 12z"/></svg>`,
  search: `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M15.5 14h-.8l-.3-.3A6.5 6.5 0 1 0 13 15.2l.3.3v.8l5 5 1.5-1.5-5-5zm-6 0A4.5 4.5 0 1 1 14 9.5 4.5 4.5 0 0 1 9.5 14z"/></svg>`,
  list: `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M3 6h18v2H3zm0 5h18v2H3zm0 5h12v2H3z"/></svg>`,
  chevronDown: `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M7.4 8.6 12 13.2l4.6-4.6L18 10l-6 6-6-6z"/></svg>`,
  back: `<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path fill="currentColor" d="M20 11H7.8l5.6-5.6L12 4l-8 8 8 8 1.4-1.4L7.8 13H20z"/></svg>`,
};

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function imgUrl(path: string, size: string): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  return `https://image.tmdb.org/t/p/${size}${clean}`;
}

export function hueFor(value: string | number): number {
  const text = String(value);
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = (hash * 31 + text.charCodeAt(i)) % 360;
  }
  return hash;
}

export function ratingPercent(vote: number): number {
  return Math.round(vote * 10);
}

function mediaLabel(mediaType: "movie" | "tv"): string {
  return mediaType === "tv" ? "TV Series" : "Film";
}

function matchMarkup(vote: number): string {
  return vote > 0 ? `<span class="match">${ratingPercent(vote)}% Match</span>` : "";
}

function genreText(item: TitleSummary, count = 3): string {
  return (item.genres ?? []).slice(0, count).join(", ");
}

function imgMarkup(
  path: string,
  sizes: { src: string; srcset: [size: string, width: number][]; sizes: string },
  attributes = `loading="lazy"`,
): string {
  const srcset = sizes.srcset.map(([size, width]) => `${imgUrl(path, size)} ${width}w`).join(", ");
  return `<img src="${escapeHtml(imgUrl(path, sizes.src))}" srcset="${escapeHtml(srcset)}" sizes="${sizes.sizes}" alt="" decoding="async" ${attributes}>`;
}

/** The title's own logo when TMDB has one, otherwise its name in poster lettering. */
function titleArtMarkup(item: TitleSummary, tag: "h1" | "h2", id = ""): string {
  const logo = item.logoPath
    ? `<img src="${escapeHtml(imgUrl(item.logoPath, "w500"))}" alt="" crossorigin="anonymous" data-logo>`
    : "";
  const length = item.title.length > 26 ? " title-art--long" : item.title.length > 14 ? " title-art--medium" : "";
  return `<${tag} class="title-art${length}${logo ? " has-logo" : ""}"${id ? ` id="${id}"` : ""}>${logo}<span>${escapeHtml(item.title)}</span></${tag}>`;
}

function playAttributes(item: TitleSummary, extra: Record<string, string | number> = {}): string {
  const data: Record<string, string | number> = {
    action: "play-title",
    "title-id": item.id,
    "media-type": item.mediaType,
    title: item.title,
    year: item.year ?? "",
    ...extra,
  };
  return Object.entries(data)
    .map(([key, value]) => `data-${key}="${escapeHtml(String(value))}"`)
    .join(" ");
}

type ListButtonVariant = "icon" | "label";

function listButtonContent(saved: boolean, variant: ListButtonVariant): string {
  const icon = saved ? icons.check : icons.plus;
  return variant === "icon" ? icon : `${icon}<span>My List</span>`;
}

function listButtonLabel(saved: boolean): string {
  return saved ? "Remove from My List" : "Add to My List";
}

function listButtonMarkup(item: TitleSummary, variant: ListButtonVariant): string {
  const saved = inList(item.mediaType, item.id);
  const style = variant === "icon" ? "round-btn" : "btn btn--secondary";
  const label = listButtonLabel(saved);
  return `<button class="${style}" type="button" data-action="toggle-list" data-variant="${variant}" data-title-id="${item.id}" data-media-type="${item.mediaType}" aria-label="${label}" title="${label}">${listButtonContent(saved, variant)}</button>`;
}

/** Bring every My List button for one title in line with its saved state. */
export function syncListButtons(mediaType: string, id: number, saved: boolean): void {
  const buttons = document.querySelectorAll<HTMLElement>(
    `[data-action="toggle-list"][data-media-type="${mediaType}"][data-title-id="${id}"]`,
  );
  for (const button of buttons) {
    button.innerHTML = listButtonContent(saved, button.dataset.variant as ListButtonVariant);
    button.setAttribute("aria-label", listButtonLabel(saved));
    button.title = listButtonLabel(saved);
  }
}

function providerInitial(name: string): string {
  const letters = name.replace(/[^A-Za-z0-9]/g, "");
  return (letters.slice(0, 2) || "TV").toUpperCase();
}

export function cardMarkup(
  item: TitleSummary,
  options: { rank?: number; wide?: boolean } = {},
): string {
  const wide = Boolean(options.wide && item.backdropPath);
  const path = wide ? item.backdropPath : item.posterPath;
  const img = path
    ? wide
      ? imgMarkup(path, {
          src: "w780",
          srcset: [["w300", 300], ["w780", 780]],
          sizes: "(max-width: 720px) 60vw, 22vw",
        })
      : imgMarkup(path, {
          src: "w500",
          srcset: [["w185", 185], ["w342", 342], ["w500", 500]],
          sizes: "(max-width: 720px) 34vw, 15vw",
        })
    : "";
  const label = item.year ? `${item.title}, ${item.year}` : item.title;
  const card = `
    <article class="card${wide ? " card--wide" : ""}" data-title-id="${item.id}" data-media-type="${item.mediaType}" tabindex="0" role="button" aria-label="${escapeHtml(label)}">
      <div class="card-art art" style="--h:${hueFor(item.title + item.id)}">
        <span class="art-fallback">${escapeHtml(item.title)}</span>
        ${img}
        ${wide ? `<span class="card-title">${escapeHtml(item.title)}</span>` : ""}
      </div>
    </article>`;
  if (options.rank) {
    return `<div class="ranked-item"><span class="rank" aria-hidden="true">${options.rank}</span>${card}</div>`;
  }
  return card;
}

export function rowMarkup(row: CatalogRow, wide = false): string {
  const items = row.ranked ? row.items.slice(0, 10) : row.items;
  const cards = items
    .map((item, index) => cardMarkup(item, { rank: row.ranked ? index + 1 : undefined, wide }))
    .join("");
  const title = escapeHtml(row.title);
  return `
    <section class="row${row.ranked ? " row--ranked" : ""}${wide ? " row--wide" : ""}" data-row-id="${escapeHtml(row.id)}" aria-label="${title}">
      <h2 class="row-title">${title}</h2>
      <div class="row-wrap" data-at-start data-at-end>
        <button class="row-arrow row-arrow--left" type="button" data-action="scroll-row" data-direction="-1" aria-label="Scroll ${title} left">${icons.chevronLeft}</button>
        <div class="row-track">${cards}</div>
        <button class="row-arrow row-arrow--right" type="button" data-action="scroll-row" data-direction="1" aria-label="Scroll ${title} right">${icons.chevronRight}</button>
      </div>
    </section>`;
}

/** Hero frame: slides are swapped in by main.ts, the picker stays put. */
export function heroMarkup(items: TitleSummary[]): string {
  const picker =
    items.length > 1
      ? `<div class="hero-picker" role="group" aria-label="Featured titles">${items
          .map((item, index) => {
            const path = item.backdropPath ?? item.posterPath;
            const thumb = path ? `<img src="${escapeHtml(imgUrl(path, "w300"))}" alt="" decoding="async">` : "";
            return `<button class="hero-pick" type="button" data-action="hero-pick" data-index="${index}" aria-label="Show ${escapeHtml(item.title)}"><span class="hero-pick-art art" style="--h:${hueFor(item.title + item.id)}">${thumb}</span><span class="hero-pick-bar"><span></span></span></button>`;
          })
          .join("")}</div>`
      : "";
  return `<div class="hero-slides"></div>${picker}`;
}

export function heroSlideMarkup(item: TitleSummary): string {
  const backdrop = item.backdropPath ?? item.posterPath;
  const poster = item.posterPath
    ? `<source media="(max-width: 720px)" srcset="${escapeHtml(imgUrl(item.posterPath, "w780"))}">`
    : "";
  const image = backdrop
    ? `<picture>${poster}<img class="hero-img" src="${escapeHtml(imgUrl(backdrop, "w1280"))}" srcset="${escapeHtml(`${imgUrl(backdrop, "w1280")} 1280w, ${imgUrl(backdrop, "w1920_and_h1080_multi_faces")} 1920w, ${imgUrl(backdrop, "original")} 3840w`)}" sizes="100vw" alt="" decoding="async" fetchpriority="high"></picture>`
    : "";
  const genres = genreText(item);
  return `
    <article class="hero-slide${item.posterPath ? " has-poster" : ""}">
      <div class="hero-bg art" style="--h:${hueFor(item.title + item.id)}">${image}</div>
      <div class="hero-shade"></div>
      <div class="hero-content">
        ${titleArtMarkup(item, "h1")}
        <div class="meta">
          ${matchMarkup(item.voteAverage)}
          ${item.year ? `<span>${escapeHtml(item.year)}</span>` : ""}
          <span>${mediaLabel(item.mediaType)}</span>
          ${genres ? `<span class="meta-genres">${escapeHtml(genres)}</span>` : ""}
        </div>
        <p class="hero-overview">${escapeHtml(item.overview)}</p>
        <div class="hero-actions">
          <button class="btn btn--primary" type="button" ${playAttributes(item)}>${icons.play}<span>Play</span></button>
          <button class="btn btn--secondary hero-more" type="button" data-title-id="${item.id}" data-media-type="${item.mediaType}">${icons.info}<span>More Info</span></button>
          ${listButtonMarkup(item, "icon")}
        </div>
      </div>
    </article>`;
}

/** The panel a card grows into while the mouse rests on it. */
export function previewMarkup(item: TitleSummary): string {
  const path = item.backdropPath ?? item.posterPath;
  const img = path ? `<img src="${escapeHtml(imgUrl(path, "w780"))}" alt="" decoding="async">` : "";
  const genres = genreText(item);
  return `
    <div class="preview" data-title-id="${item.id}" data-media-type="${item.mediaType}">
      <div class="preview-art art${item.backdropPath ? "" : " preview-art--poster"}" style="--h:${hueFor(item.title + item.id)}">${img}</div>
      <div class="preview-body">
        <div class="preview-actions">
          <button class="round-btn round-btn--play" type="button" ${playAttributes(item)} aria-label="Play ${escapeHtml(item.title)}" title="Play">${icons.play}</button>
          ${listButtonMarkup(item, "icon")}
          <button class="round-btn preview-more" type="button" data-title-id="${item.id}" data-media-type="${item.mediaType}" aria-label="More info" title="More info">${icons.chevronDown}</button>
        </div>
        <p class="preview-title">${escapeHtml(item.title)}</p>
        <div class="meta">
          ${matchMarkup(item.voteAverage)}
          ${item.year ? `<span>${escapeHtml(item.year)}</span>` : ""}
          <span>${mediaLabel(item.mediaType)}</span>
        </div>
        ${genres ? `<p class="preview-genres">${escapeHtml(genres)}</p>` : ""}
      </div>
    </div>`;
}

export function gridMarkup(items: TitleSummary[]): string {
  return `<div class="grid">${items.map((item) => cardMarkup(item)).join("")}</div>`;
}

export function emptyMarkup(title: string, text: string, action = ""): string {
  return `<div class="empty-state"><h2>${escapeHtml(title)}</h2><p>${escapeHtml(text)}</p>${action}</div>`;
}

export function homeSkeletonMarkup(): string {
  const row = `<div class="skeleton-row"><div class="skeleton skeleton-title"></div><div class="skeleton-track">${`<div class="skeleton skeleton-card"></div>`.repeat(9)}</div></div>`;
  return `
    <div class="hero-skeleton">
      <div class="skeleton skeleton-line skeleton-line--logo"></div>
      <div class="skeleton skeleton-line skeleton-line--md"></div>
      <div class="skeleton skeleton-line"></div>
      <div class="skeleton skeleton-line skeleton-line--btn"></div>
    </div>
    <div class="rows rows--loading">${row.repeat(3)}</div>`;
}

function providerChip(provider: ProviderGroup, link: string | null): string {
  const logo = provider.logoPath
    ? `<span class="provider-logo art"><img src="${escapeHtml(imgUrl(provider.logoPath, "w92"))}" alt="" loading="lazy"><span class="provider-initial">${escapeHtml(providerInitial(provider.name))}</span></span>`
    : `<span class="provider-logo provider-logo--initial" style="--h:${hueFor(provider.name)}">${escapeHtml(providerInitial(provider.name))}</span>`;
  const inner = `${logo}<span class="provider-name">${escapeHtml(provider.name)}</span>`;
  if (link) {
    return `<a class="provider-chip" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${inner}</a>`;
  }
  return `<span class="provider-chip provider-chip--static">${inner}</span>`;
}

function providerSection(label: string, providers: ProviderGroup[], link: string | null): string {
  if (!providers.length) return "";
  return `<div class="provider-section"><h4>${escapeHtml(label)}</h4><div class="providers">${providers
    .map((p) => providerChip(p, link))
    .join("")}</div></div>`;
}

export function modalErrorMarkup(message: string): string {
  return `
    <div class="modal-backdrop" data-action="modal-backdrop">
      <div class="modal modal--error" role="dialog" aria-modal="true" aria-label="Error" tabindex="-1">
        <button class="modal-close" type="button" data-action="close-modal" aria-label="Close">${icons.close}</button>
        <div class="modal-body">
          <h2>Couldn’t load this title</h2>
          <p class="modal-overview">${escapeHtml(message)}</p>
          <button class="btn btn--primary" type="button" data-action="retry-modal">Try again</button>
        </div>
      </div>
    </div>`;
}

function runtimeText(detail: TitleDetail): string {
  if (detail.mediaType === "tv") {
    const count = detail.numberOfSeasons;
    return count ? `${count} Season${count === 1 ? "" : "s"}` : "";
  }
  if (!detail.runtime) return "";
  const hours = Math.floor(detail.runtime / 60);
  return `${hours ? `${hours}h ` : ""}${detail.runtime % 60}m`;
}

function castMarkup(detail: TitleDetail): string {
  if (!detail.cast.length) return "";
  const photos = detail.cast.some((member) => member.profilePath);
  const cards = detail.cast
    .map((member) => {
      const profile = member.profilePath
        ? `<img src="${escapeHtml(imgUrl(member.profilePath, "w185"))}" alt="" loading="lazy">`
        : "";
      const avatar = photos
        ? `<div class="cast-avatar art" style="--h:${hueFor(member.name)}"><span class="art-fallback">${escapeHtml(member.name.slice(0, 1))}</span>${profile}</div>`
        : "";
      return `<li class="cast-card">${avatar}<span class="cast-name">${escapeHtml(member.name)}</span><span class="cast-role">${escapeHtml(member.character)}</span></li>`;
    })
    .join("");
  return `<section class="modal-section"><h3>Cast</h3><ul class="cast-list${photos ? "" : " cast-list--text"}">${cards}</ul></section>`;
}

function providersMarkup(detail: TitleDetail): string {
  const { link, flatrate, free, ads, rent, buy } = detail.providers;
  const blocks = [
    providerSection("Stream", flatrate, link),
    providerSection("Free", free, link),
    providerSection("With ads", ads, link),
    providerSection("Rent", rent, link),
    providerSection("Buy", buy, link),
  ].join("");
  const more = link
    ? `<a class="text-link" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">All watch options</a>`
    : "";
  return `<section class="modal-section"><div class="modal-section-head"><h3>Where to watch</h3>${more}</div>${
    blocks || `<p class="provider-none">No streaming availability found for your region yet.</p>`
  }</section>`;
}

function seasonsMarkup(detail: TitleDetail): string {
  if (detail.mediaType !== "tv" || !detail.seasons.length) return "";
  const cards = detail.seasons
    .map((season) => {
      const poster = season.posterPath
        ? `<img src="${escapeHtml(imgUrl(season.posterPath, "w185"))}" alt="" loading="lazy">`
        : "";
      const count = `${season.episodeCount} episode${season.episodeCount === 1 ? "" : "s"}`;
      return `<button class="season" type="button" ${playAttributes(detail, { season: season.seasonNumber, episode: 1 })} aria-label="Play ${escapeHtml(season.name)} episode 1"><span class="season-art art" style="--h:${hueFor(detail.title + season.seasonNumber)}">${poster}<span class="season-play">${icons.play}</span></span><span class="season-name">${escapeHtml(season.name)}</span><span class="season-eps">${count}</span></button>`;
    })
    .join("");
  return `<section class="modal-section"><h3>Seasons</h3><div class="seasons">${cards}</div></section>`;
}

function factsMarkup(detail: TitleDetail): string {
  const facts: [string, string][] = [
    ["Genres", detail.genres.join(", ")],
    ["Starring", detail.cast.slice(0, 3).map((member) => member.name).join(", ")],
    ["Status", detail.status],
  ];
  return `<dl class="modal-facts">${facts
    .filter(([, value]) => value)
    .map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`)
    .join("")}</dl>`;
}

/**
 * Details dialog. Rendered from the card's summary straight away, then again
 * with `detail` once it has loaded.
 */
export function modalMarkup(item: TitleSummary, detail: TitleDetail | null): string {
  const isTv = item.mediaType === "tv";
  const backdrop = item.backdropPath;
  const poster = item.posterPath;
  const art = backdrop
    ? `<img class="modal-hero-img" src="${escapeHtml(imgUrl(backdrop, "w1280"))}" alt="" decoding="async">`
    : poster
      ? `<img class="modal-hero-img" src="${escapeHtml(imgUrl(poster, "w342"))}" alt="" decoding="async">`
      : "";
  const sideArt =
    !backdrop && poster
      ? `<span class="modal-poster art"><img src="${escapeHtml(imgUrl(poster, "w500"))}" alt="" decoding="async"></span>`
      : "";
  const play = playAttributes(item, {
    runtime: detail?.runtime ?? "",
    ...(isTv ? { season: 1, episode: 1 } : {}),
  });
  const trailer = detail?.trailerKey
    ? `<a class="btn btn--secondary" href="https://www.youtube.com/watch?v=${encodeURIComponent(detail.trailerKey)}" target="_blank" rel="noopener noreferrer"><span>Trailer</span></a>`
    : "";
  const runtime = detail ? runtimeText(detail) : "";
  const notice = detail?.notice ? `<p class="notice">${escapeHtml(detail.notice)}</p>` : "";
  const rest = detail
    ? `${seasonsMarkup(detail)}${providersMarkup(detail)}${castMarkup(detail)}`
    : `<div class="modal-section" aria-hidden="true"><div class="skeleton skeleton-line skeleton-line--sm"></div><div class="skeleton skeleton-line skeleton-line--block"></div></div>`;
  return `
    <div class="modal-backdrop" data-action="modal-backdrop">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" aria-busy="${!detail}" tabindex="-1">
        <button class="modal-close" type="button" data-action="close-modal" aria-label="Close">${icons.close}</button>
        <div class="modal-hero${backdrop ? "" : " modal-hero--poster"}">
          <div class="modal-hero-art art" style="--h:${hueFor(item.title + item.id)}">${art}</div>
          ${sideArt}
          <div class="modal-hero-copy">
            ${titleArtMarkup(item, "h2", "modal-title")}
            <div class="modal-actions">
              <button class="btn btn--primary" type="button" ${play}>${icons.play}<span>Play${isTv ? " S1 E1" : ""}</span></button>
              ${listButtonMarkup(item, "label")}
              ${trailer}
            </div>
          </div>
        </div>
        <div class="modal-body">
          ${notice}
          <div class="modal-cols">
            <div>
              <div class="meta">
                ${matchMarkup(item.voteAverage)}
                ${item.year ? `<span>${escapeHtml(item.year)}</span>` : ""}
                ${runtime ? `<span>${runtime}</span>` : ""}
                <span>${mediaLabel(item.mediaType)}</span>
              </div>
              ${detail?.tagline ? `<p class="modal-tagline">${escapeHtml(detail.tagline)}</p>` : ""}
              <p class="modal-overview">${escapeHtml(item.overview || "No overview available.")}</p>
            </div>
            ${detail ? factsMarkup(detail) : ""}
          </div>
          ${rest}
        </div>
      </div>
    </div>`;
}

export function providerCountLabel(detail: TitleDetail): string {
  const p = detail.providers;
  const count =
    p.flatrate.length + p.free.length + p.ads.length + p.rent.length + p.buy.length;
  if (!count) return "Not streaming";
  const names = [...p.flatrate, ...p.free, ...p.ads].map((item) => item.name);
  if (names.length) return names.slice(0, 2).join(", ");
  return count === 1 ? "1 provider" : `${count} providers`;
}

export function titleInList(item: TitleSummary): boolean {
  return inList(item.mediaType, item.id);
}

export function keyOf(item: TitleSummary): string {
  return listKey(item.mediaType, item.id);
}
