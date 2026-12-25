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
  volumeOff: `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M16.5 12A4.5 4.5 0 0 0 14 8v2.2l2.5 2.5zM19 12a7 7 0 0 0-1.4-4.2l-1.4 1.4A5 5 0 0 1 17 12zM3 9v6h4l5 5V4L7 9z"/></svg>`,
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

function metaText(item: TitleSummary): string {
  const bits: string[] = [];
  if (item.year) bits.push(item.year);
  if (item.voteAverage > 0) bits.push(`${ratingPercent(item.voteAverage)}% match`);
  bits.push(mediaLabel(item.mediaType));
  return bits.join(" · ");
}

function artMarkup(
  path: string | null,
  title: string,
  size: string,
  extraClass = "",
  alt = "",
): string {
  const hue = hueFor(title);
  const img = path
    ? `<img src="${escapeHtml(imgUrl(path, size))}" alt="${escapeHtml(alt)}" loading="lazy" decoding="async">`
    : "";
  return `<span class="art ${extraClass}" style="--h:${hue}"><span class="art-fallback">${escapeHtml(title)}</span>${img}</span>`;
}

function providerInitial(name: string): string {
  const letters = name.replace(/[^A-Za-z0-9]/g, "");
  return (letters.slice(0, 2) || "TV").toUpperCase();
}

export function cardMarkup(
  item: TitleSummary,
  options: { rank?: number; grid?: boolean } = {},
): string {
  const saved = inList(item.mediaType, item.id);
  const hue = hueFor(item.title + item.id);
  const img = item.posterPath
    ? `<img src="${escapeHtml(imgUrl(item.posterPath, "w500"))}" alt="${escapeHtml(item.title)} poster" loading="lazy" decoding="async">`
    : "";
  const overlay = `
    <div class="card-overlay">
      <div class="card-overlay-top">
        <span class="mini-badge">${item.mediaType === "tv" ? "TV" : "FILM"}</span>
        ${saved ? `<span class="mini-badge mini-badge--list">My List</span>` : ""}
      </div>
      <div class="card-overlay-bottom">
        <h3 class="card-overlay-title">${escapeHtml(item.title)}</h3>
        <p class="card-overlay-meta">${escapeHtml(metaText(item))}</p>
      </div>
    </div>`;
  const card = `
    <article class="card${options.grid ? " card--grid" : ""}" data-title-id="${item.id}" data-media-type="${item.mediaType}" tabindex="0" role="button" aria-label="${escapeHtml(item.title)}">
      <div class="card-art art" style="--h:${hue}">
        <span class="art-fallback">${escapeHtml(item.title)}</span>
        ${img}
        ${overlay}
      </div>
      <div class="card-caption">
        <span class="card-caption-title">${escapeHtml(item.title)}</span>
        <span class="card-caption-meta">${escapeHtml(item.year ?? mediaLabel(item.mediaType))}</span>
      </div>
    </article>`;
  if (options.rank) {
    return `<div class="ranked-item"><span class="rank" aria-hidden="true">${options.rank}</span>${card}</div>`;
  }
  return card;
}

export function rowMarkup(row: CatalogRow): string {
  const cards = row.items
    .map((item, index) => cardMarkup(item, { rank: row.ranked ? index + 1 : undefined }))
    .join("");
  const side = row.ranked ? " ranked-row" : "";
  return `
    <section class="row${side}" data-row-id="${escapeHtml(row.id)}">
      <h2 class="row-title">${escapeHtml(row.title)}</h2>
      <div class="row-wrap">
        <button class="row-arrow row-arrow--left" type="button" data-action="scroll-row" data-direction="-1" aria-label="Scroll ${escapeHtml(row.title)} left">${icons.chevronLeft}</button>
        <div class="row-track" role="list">${cards}</div>
        <button class="row-arrow row-arrow--right" type="button" data-action="scroll-row" data-direction="1" aria-label="Scroll ${escapeHtml(row.title)} right">${icons.chevronRight}</button>
      </div>
    </section>`;
}

export function heroMarkup(
  items: TitleSummary[],
  index: number,
  demo: boolean,
): string {
  const item = items[index];
  if (!item) return "";
  const title = escapeHtml(item.title);
  const backdrop = item.backdropPath
    ? `<img class="hero-img" src="${escapeHtml(imgUrl(item.backdropPath, "original"))}" alt="" decoding="async">`
    : "";
  const genres = item.genres.slice(0, 3).join(" · ");
  const dots = items
    .map(
      (_, i) =>
        `<button class="hero-dot${i === index ? " is-active" : ""}" type="button" data-action="hero-dot" data-index="${i}" aria-label="Show featured title ${i + 1}" aria-current="${i === index ? "true" : "false"}"></button>`,
    )
    .join("");
  return `
    <div class="hero-slide" style="--h:${hueFor(item.title + item.id)}">
      <div class="hero-bg art">
        <span class="art-fallback hero-fallback"></span>
        ${backdrop}
      </div>
      <div class="hero-shade"></div>
      <div class="hero-content">
        <p class="hero-kicker"><span class="mini-brand">S</span> Featured${demo ? " · Demo Catalog" : ""}</p>
        <h1 class="hero-title">${title}</h1>
        <div class="hero-meta">
          ${item.voteAverage > 0 ? `<span class="match">${ratingPercent(item.voteAverage)}% Match</span>` : ""}
          ${item.year ? `<span>${escapeHtml(item.year)}</span>` : ""}
          <span class="age-badge">16+</span>
          <span>${mediaLabel(item.mediaType)}</span>
          ${genres ? `<span class="hero-genres">${escapeHtml(genres)}</span>` : ""}
        </div>
        <p class="hero-overview">${escapeHtml(item.overview)}</p>
        <div class="hero-actions">
          <button class="btn btn--primary" type="button" data-action="play-title" data-title-id="${item.id}" data-media-type="${item.mediaType}" data-title="${title}" data-year="${escapeHtml(item.year ?? "")}">${icons.play}<span>Play</span></button>
          <button class="btn btn--secondary" type="button" data-title-id="${item.id}" data-media-type="${item.mediaType}" data-open-title>${icons.info}<span>More Info</span></button>
        </div>
      </div>
      <div class="hero-controls">
        <button class="icon-round" type="button" aria-label="Muted" disabled>${icons.volumeOff}</button>
        <div class="hero-dots">${dots}</div>
      </div>
    </div>`;
}

export function gridMarkup(
  items: TitleSummary[],
  emptyTitle: string,
  emptyText: string,
): string {
  if (!items.length) {
    return `<div class="empty-state"><div class="empty-icon">${icons.list}</div><h2>${escapeHtml(emptyTitle)}</h2><p>${escapeHtml(emptyText)}</p></div>`;
  }
  return `<div class="grid">${items.map((item) => cardMarkup(item, { grid: true })).join("")}</div>`;
}

export function homeSkeletonMarkup(): string {
  const card = `<div class="skeleton-card"></div>`;
  const row = `<div class="skeleton-row"><div class="skeleton-title"></div><div class="skeleton-track">${card.repeat(7)}</div></div>`;
  return `
    <div class="hero-skeleton">
      <div class="hero-skeleton-content">
        <div class="skeleton-line skeleton-line--sm"></div>
        <div class="skeleton-line skeleton-line--lg"></div>
        <div class="skeleton-line skeleton-line--md"></div>
        <div class="skeleton-line skeleton-line--sm"></div>
      </div>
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

function primaryAction(detail: TitleDetail): string {
  const season = detail.mediaType === "tv" ? "1" : "";
  const episode = detail.mediaType === "tv" ? "1" : "";
  return `<button class="btn btn--primary" type="button" data-action="play-title" data-title-id="${detail.id}" data-media-type="${detail.mediaType}" data-title="${escapeHtml(detail.title)}" data-year="${escapeHtml(detail.year ?? "")}" data-runtime="${detail.runtime ?? ""}" data-season="${season}" data-episode="${episode}">${icons.play}<span>Play${detail.mediaType === "tv" ? " S1 E1" : ""}</span></button>`;
}

function watchOptionsAction(detail: TitleDetail): string {
  const link = detail.providers.link;
  if (!link) return "";
  return `<a class="btn btn--secondary" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${icons.info}<span>Watch options</span></a>`;
}

export function modalLoadingMarkup(summary: TitleSummary | null): string {
  const title = summary ? escapeHtml(summary.title) : "Loading";
  return `
    <div class="modal-backdrop" data-action="modal-backdrop">
      <div class="modal" role="dialog" aria-modal="true" aria-label="${title}">
        <button class="modal-close" type="button" data-action="close-modal" aria-label="Close">${icons.close}</button>
        <div class="modal-hero skeleton-hero"></div>
        <div class="modal-body">
          <div class="skeleton-line skeleton-line--md"></div>
          <div class="skeleton-line skeleton-line--sm"></div>
          <div class="skeleton-line skeleton-line--lg"></div>
          <div class="skeleton-line"></div>
        </div>
      </div>
    </div>`;
}

export function modalErrorMarkup(message: string): string {
  return `
    <div class="modal-backdrop" data-action="modal-backdrop">
      <div class="modal modal--error" role="dialog" aria-modal="true" aria-label="Error">
        <button class="modal-close" type="button" data-action="close-modal" aria-label="Close">${icons.close}</button>
        <div class="modal-body">
          <h2>Something went wrong</h2>
          <p class="modal-overview">${escapeHtml(message)}</p>
          <div class="modal-actions"><button class="btn btn--primary" type="button" data-action="retry-modal">Try again</button></div>
        </div>
      </div>
    </div>`;
}

export function modalMarkup(detail: TitleDetail): string {
  const saved = inList(detail.mediaType, detail.id);
  const title = escapeHtml(detail.title);
  const backdropPath = detail.backdropPath ?? detail.posterPath ?? null;
  const heroImg = backdropPath
    ? `<img class="modal-hero-img" src="${escapeHtml(imgUrl(backdropPath, "original"))}" alt="" decoding="async">`
    : "";
  const runtime =
    detail.mediaType === "tv"
      ? detail.numberOfSeasons
        ? `${detail.numberOfSeasons} Season${detail.numberOfSeasons === 1 ? "" : "s"}`
        : ""
      : detail.runtime
        ? `${Math.floor(detail.runtime / 60)}h ${detail.runtime % 60}m`
        : "";
  const metaBits = [
    detail.year,
    detail.voteAverage > 0 ? `${ratingPercent(detail.voteAverage)}% Match` : null,
    runtime || null,
    detail.mediaType === "tv" ? "TV Series" : "Film",
    detail.status || null,
  ].filter(Boolean);
  const cast = detail.cast.length
    ? `<section class="modal-section"><h3>Cast</h3><div class="cast-list">${detail.cast
        .map((member) => {
          const profile = member.profilePath
            ? `<img src="${escapeHtml(imgUrl(member.profilePath, "w185"))}" alt="" loading="lazy">`
            : "";
          return `<div class="cast-card"><div class="cast-avatar art" style="--h:${hueFor(member.name)}"><span class="art-fallback">${escapeHtml(member.name.slice(0, 1))}</span>${profile}</div><div class="cast-name">${escapeHtml(member.name)}</div><div class="cast-role">${escapeHtml(member.character)}</div></div>`;
        })
        .join("")}</div></section>`
    : "";
  const providers = detail.providers;
  const providerBlocks = [
    providerSection("Stream", providers.flatrate, providers.link),
    providerSection("Free", providers.free, providers.link),
    providerSection("With Ads", providers.ads, providers.link),
    providerSection("Rent", providers.rent, providers.link),
    providerSection("Buy", providers.buy, providers.link),
  ].join("");
  const providersHtml = providerBlocks
    ? `<section class="modal-section"><h3>Where to watch</h3>${providerBlocks}</section>`
    : `<section class="modal-section"><h3>Where to watch</h3><p class="provider-none">No streaming availability found for your region yet.</p></section>`;
  const seasons =
    detail.mediaType === "tv" && detail.seasons.length
      ? `<section class="modal-section"><h3>Seasons</h3><div class="seasons">${detail.seasons
          .map(
            (season) =>
              `<button class="season-chip" type="button" data-action="play-title" data-title-id="${detail.id}" data-media-type="tv" data-title="${title}" data-year="${escapeHtml(detail.year ?? "")}" data-season="${season.seasonNumber}" data-episode="1" aria-label="Play ${escapeHtml(season.name)} episode 1"><span class="season-number">S${season.seasonNumber} E1</span><span>${escapeHtml(season.name)}</span><span class="season-eps">${season.episodeCount} episodes</span></button>`,
          )
          .join("")}</div></section>`
      : "";
  const trailer = detail.trailerKey
    ? `<a class="btn btn--secondary" href="https://www.youtube.com/watch?v=${encodeURIComponent(detail.trailerKey)}" target="_blank" rel="noopener noreferrer">${icons.play}<span>Trailer</span></a>`
    : "";
  const notice = detail.notice
    ? `<div class="notice notice--modal">${escapeHtml(detail.notice)}</div>`
    : "";
  const genres = detail.genres.length
    ? `<div class="modal-genres">${detail.genres.map((g) => `<span class="genre-pill">${escapeHtml(g)}</span>`).join("")}</div>`
    : "";
  return `
    <div class="modal-backdrop" data-action="modal-backdrop">
      <div class="modal" role="dialog" aria-modal="true" aria-label="${title}">
        <button class="modal-close" type="button" data-action="close-modal" aria-label="Close">${icons.close}</button>
        <div class="modal-hero art" style="--h:${hueFor(detail.title + detail.id)}">
          <span class="art-fallback modal-fallback">${title}</span>
          ${heroImg}
          <div class="modal-hero-shade"></div>
        </div>
        <div class="modal-body">
          ${notice}
          ${detail.tagline ? `<p class="modal-tagline">${escapeHtml(detail.tagline)}</p>` : ""}
          <h2 class="modal-title">${title}</h2>
          <div class="modal-meta">${metaBits.map((bit) => `<span>${escapeHtml(String(bit))}</span>`).join("")}</div>
          ${genres}
          <div class="modal-actions">
            ${primaryAction(detail)}
            ${watchOptionsAction(detail)}
            <button class="btn btn--secondary" type="button" data-action="toggle-list" data-title-id="${detail.id}" data-media-type="${detail.mediaType}">${saved ? icons.check : icons.plus}<span>${saved ? "In My List" : "Add to My List"}</span></button>
            ${trailer}
          </div>
          <p class="modal-overview">${escapeHtml(detail.overview || "No overview available.")}</p>
          ${providersHtml}
          ${seasons}
          ${cast}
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
