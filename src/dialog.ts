import type { MediaType, ProviderGroup, TitleDetail, TitleSummary } from "../shared/types";
import { glowFor } from "./ambient";
import { explain, fetchTitle, loadedTitle, RequestError } from "./api";
import { similarMarkup } from "./cards";
import { allTitles, comingDate, findTitle, genresOf, matcher, ofType, rankOf, remember, similarTo } from "./catalog";
import { boardFor, boardMarkup, type BoardMark, type BoardView } from "./episodes";
import { icons } from "./icons";
import { browsePath } from "./router";
import { resumePoint } from "./store";
import {
  attrs,
  emptyMarkup,
  episodeCode,
  errorMarkup,
  escapeHtml,
  imgUrl,
  listButtonMarkup,
  longDate,
  matchMarkup,
  mediaLabel,
  parseMarkup,
  pictureMarkup,
  playButtonMarkup,
  plural,
  progressMarkup,
  rankMarkup,
  rateMarkup,
  ratingMarkup,
  runtimeText,
  seenCopy,
  timeLeft,
  tint,
  titleArtMarkup,
  titleData,
} from "./ui";

/** Everything about one title, in a dialog over the page. */

export interface TitleDialog {
  show(mediaType: MediaType, id: number, options?: { animate?: boolean }): void;
  hide(): void;
  isOpen(): boolean;
  shows(mediaType: MediaType, id: number): boolean;
  /** The artwork at the top, for transitions into and out of the dialog. */
  art(): HTMLElement | null;
  /** Whether the title turned out not to exist. */
  isMissing(): boolean;
  /** Redraw what depends on watch progress. */
  refresh(): void;
  retry(): void;
}

// ---------- Markup ----------

function resumeMarkup(item: TitleSummary): string {
  const resume = resumePoint(item.mediaType, item.id);
  if (!resume?.position || !resume.duration) return "";
  const code =
    resume.season !== null && resume.episode !== null
      ? `${episodeCode(resume.season, resume.episode)}, `
      : "";
  return `<div class="dialog-resume">${progressMarkup(resume)}<span>${code}${timeLeft(resume)}</span></div>`;
}

function copyMarkup(item: TitleSummary, detail: TitleDetail | null): string {
  const trailer = detail?.trailerKey
    ? `<button ${attrs({ class: "btn btn--secondary", type: "button", "data-action": "trailer", "data-key": detail.trailerKey, "data-name": item.title })}>${icons.trailer}<span>Trailer</span></button>`
    : "";
  return `
    <div class="dialog-copy">
      ${titleArtMarkup(item, "h2", "dialog-title")}
      ${resumeMarkup(item)}
      <div class="actions">
        ${playButtonMarkup(item, true)}
        ${listButtonMarkup(item, "label")}
        ${trailer}
        <div class="dialog-icons">
          ${rateMarkup(item)}
          <button class="round-btn" type="button" data-action="share" ${titleData(item)} aria-label="Share" title="Share">${icons.share}</button>
        </div>
      </div>
    </div>`;
}

function heroMarkup(item: TitleSummary, detail: TitleDetail | null): string {
  const { backdropPath: backdrop, posterPath: poster } = item;
  const path = backdrop ?? poster;
  const art = path ? pictureMarkup(path, { size: backdrop ? "w1280" : "w342", eager: true }) : "";
  const copy = path && seenCopy(path);
  const underlay = copy ? `;background-image:url('${copy}')` : "";
  // No backdrop: the poster lights the room and also stands in it.
  const standing =
    !backdrop && poster
      ? `<span class="dialog-poster art"><img src="${escapeHtml(imgUrl(poster, "w500"))}" alt="" decoding="async" draggable="false"></span>`
      : "";
  return `
    <div class="dialog-hero${backdrop ? "" : " dialog-hero--poster"}">
      <div class="dialog-art art" style="${escapeHtml(tint(item) + underlay)}">${art}</div>
      ${standing}
      ${copyMarkup(item, detail)}
    </div>`;
}

function lengthText(detail: TitleDetail): string {
  if (detail.mediaType === "tv") {
    return detail.numberOfSeasons ? plural(detail.numberOfSeasons, "season") : "";
  }
  return detail.runtime ? runtimeText(detail.runtime) : "";
}

function aboutMarkup(item: TitleSummary, detail: TitleDetail | null): string {
  const coming = comingDate(detail);
  const length = detail ? lengthText(detail) : "";
  const text = (value: string): string => (value ? `<span>${escapeHtml(value)}</span>` : "");
  return `
    <div>
      <div class="meta">
        ${matchMarkup(matcher()(item))}
        ${ratingMarkup(item)}
        ${text(item.year ?? "")}
        ${text(length)}
        ${text(mediaLabel(item.mediaType))}
        ${rankMarkup(rankOf(item.mediaType, item.id), true)}
      </div>
      ${coming ? `<p class="dialog-coming">Coming ${longDate(coming)}</p>` : ""}
      ${detail?.tagline ? `<p class="dialog-tagline">${escapeHtml(detail.tagline)}</p>` : ""}
      <p class="dialog-overview">${escapeHtml(item.overview || "No description yet.")}</p>
    </div>`;
}

function genreLinks(detail: TitleDetail): string {
  const browsable = new Set(genresOf(ofType(allTitles(), detail.mediaType)));
  return detail.genres
    .map((genre) =>
      browsable.has(genre)
        ? `<a class="text-link" href="${escapeHtml(browsePath(detail.mediaType, { genre }))}">${escapeHtml(genre)}</a>`
        : escapeHtml(genre),
    )
    .join(", ");
}

function factsMarkup(detail: TitleDetail): string {
  const released = detail.releaseDate ? new Date(`${detail.releaseDate}T00:00:00`) : null;
  const facts: [label: string, value: string][] = [
    ["Starring", escapeHtml(detail.cast.slice(0, 3).map((member) => member.name).join(", "))],
    ["Genres", genreLinks(detail)],
    [
      detail.mediaType === "tv" ? "First aired" : "Released",
      released && !comingDate(detail) && detail.source === "tmdb" ? longDate(released) : "",
    ],
    ["Status", escapeHtml(detail.status === "Released" ? "" : detail.status)],
  ];
  return `<dl class="dialog-facts">${facts
    .filter(([, value]) => value)
    .map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`)
    .join("")}</dl>`;
}

function upNext(detail: TitleDetail): BoardMark | null {
  const resume = resumePoint("tv", detail.id);
  if (resume?.season != null && resume.episode != null) {
    return { season: resume.season, episode: resume.episode, label: "Up next" };
  }
  return null;
}

function episodesMarkup(detail: TitleDetail, view: BoardView | null): string {
  if (!view) return "";
  const season = detail.seasons.find((entry) => entry.seasonNumber === view.season);
  const poster = season?.posterPath ?? detail.posterPath;
  const art = poster
    ? `<div class="season-art art" style="${tint(detail)}"><img src="${escapeHtml(imgUrl(poster, "w342"))}" alt="" decoding="async" draggable="false"></div>`
    : "";
  return `
    <section class="dialog-section dialog-episodes" aria-label="Episodes">
      <h3>Episodes</h3>
      <div class="season-layout">${art}${boardMarkup(detail, view, upNext(detail))}</div>
    </section>`;
}

function similarSection(detail: TitleDetail): string {
  const items = similarTo(detail);
  if (items.length < 3) return "";
  return `<section class="dialog-section" aria-label="More like this"><h3>More like this</h3><ul class="similar-grid">${items.map(similarMarkup).join("")}</ul></section>`;
}

function initials(name: string): string {
  const letters = name.replace(/[^A-Za-z0-9]/g, "");
  return (letters.slice(0, 2) || "TV").toUpperCase();
}

function providerMarkup(provider: ProviderGroup, link: string | null): string {
  const logo = provider.logoPath
    ? `<img src="${escapeHtml(imgUrl(provider.logoPath, "w92"))}" alt="" loading="lazy">`
    : "";
  const inner = `<span class="provider-logo art" style="${tint({ title: provider.name, id: 0 })}"><span class="provider-initial">${escapeHtml(initials(provider.name))}</span>${logo}</span><span class="provider-name">${escapeHtml(provider.name)}</span>`;
  return link
    ? `<a class="provider" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${inner}</a>`
    : `<span class="provider">${inner}</span>`;
}

function providersMarkup(detail: TitleDetail): string {
  const { link, flatrate, free, ads, rent, buy } = detail.providers;
  const groups: [label: string, providers: ProviderGroup[]][] = [
    ["Stream", flatrate],
    ["Free", free],
    ["With ads", ads],
    ["Rent", rent],
    ["Buy", buy],
  ];
  const blocks = groups
    .filter(([, providers]) => providers.length)
    .map(
      ([label, providers]) =>
        `<div class="provider-group"><h4>${label}</h4><div class="providers">${providers.map((provider) => providerMarkup(provider, link)).join("")}</div></div>`,
    )
    .join("");
  if (!blocks) return "";
  const more = link
    ? `<a class="text-link" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">All watch options</a>`
    : "";
  return `<section class="dialog-section" aria-label="Where to watch"><div class="dialog-section-head"><h3>Where to watch</h3>${more}</div>${blocks}</section>`;
}

function castMarkup(detail: TitleDetail): string {
  if (!detail.cast.length) return "";
  const photos = detail.cast.some((member) => member.profilePath);
  const cards = detail.cast
    .map((member) => {
      const photo = member.profilePath
        ? `<img src="${escapeHtml(imgUrl(member.profilePath, "w185"))}" alt="" loading="lazy" draggable="false">`
        : "";
      const avatar = photos
        ? `<div class="cast-photo art" style="${tint({ title: member.name, id: 0 })}"><span class="cast-initial">${escapeHtml(member.name.slice(0, 1))}</span>${photo}</div>`
        : "";
      return `<li class="cast-member">${avatar}<span class="cast-name">${escapeHtml(member.name)}</span><span class="cast-role">${escapeHtml(member.character)}</span></li>`;
    })
    .join("");
  return `<section class="dialog-section" aria-label="Cast"><h3>Cast</h3><ul class="cast${photos ? "" : " cast--text"}" tabindex="0">${cards}</ul></section>`;
}

function bodyMarkup(item: TitleSummary, detail: TitleDetail | null, view: BoardView | null): string {
  const rest = detail
    ? [
        detail.mediaType === "tv" ? episodesMarkup(detail, view) : "",
        similarSection(detail),
        providersMarkup(detail),
        castMarkup(detail),
      ].join("")
    : `<div class="dialog-section" aria-hidden="true"><div class="skeleton skeleton-line skeleton-line--sm"></div><div class="skeleton skeleton-line skeleton-line--block"></div></div>`;
  return `
    <div class="dialog-body">
      ${detail?.notice ? `<p class="notice">${escapeHtml(detail.notice)}</p>` : ""}
      <div class="dialog-about">${aboutMarkup(item, detail)}${detail ? factsMarkup(detail) : ""}</div>
      ${rest}
    </div>`;
}

const closeButton = `<div class="dialog-close"><button type="button" data-action="close-dialog" aria-label="Close" title="Close">${icons.close}</button></div>`;

function frame(content: string, attributes: Record<string, string | boolean>): string {
  return `
    <div class="dialog-scroll" data-action="dialog-backdrop">
      <div ${attrs({ class: "dialog", role: "dialog", "aria-modal": "true", tabindex: -1, ...attributes })}>${closeButton}${content}</div>
    </div>`;
}

const waitingMarkup = `
  <div class="dialog-hero"><div class="dialog-art skeleton"></div></div>
  <div class="dialog-body" aria-hidden="true">
    <div class="skeleton skeleton-line skeleton-line--md"></div>
    <div class="skeleton skeleton-line skeleton-line--block"></div>
  </div>`;

// ---------- Behaviour ----------

export function createDialog(
  root: HTMLElement,
  options: {
    /** The details of the title have arrived, or won't. */
    onSettled: () => void;
  },
): TitleDialog {
  let current: { mediaType: MediaType; id: number } | null = null;
  let missing = false;
  let view: BoardView | null = null;
  let turn = 0;

  const dialogEl = (): HTMLElement | null => root.querySelector<HTMLElement>(".dialog");
  const detailNow = (): TitleDetail | null =>
    current && loadedTitle(current.mediaType, current.id);

  /** Light the dialog from its own artwork, like the page behind it. */
  function light(item: TitleSummary): void {
    const dialog = dialogEl();
    void glowFor(item.backdropPath ?? item.posterPath).then((glow) => {
      dialog?.style.setProperty("--glow", glow);
      dialog?.classList.add("is-lit");
    });
  }

  function render(item: TitleSummary, detail: TitleDetail | null): void {
    view = detail && detail.mediaType === "tv" ? boardFor(detail) : null;
    root.innerHTML = frame(heroMarkup(item, detail) + bodyMarkup(item, detail, view), {
      "aria-labelledby": "dialog-title",
      "aria-busy": String(!detail),
    });
    light(item);
  }

  /**
   * Fill in the loaded details without disturbing what is already on screen. The
   * artwork and the block over it may still be on their way in, and have to stay
   * the same elements: a view transition ends when one of its elements goes.
   */
  function fill(detail: TitleDetail): void {
    const dialog = dialogEl();
    const copy = dialog?.querySelector(".dialog-copy");
    if (!dialog || !copy) {
      render(detail, detail);
      dialogEl()?.focus({ preventScroll: true });
      return;
    }
    view = detail.mediaType === "tv" ? boardFor(detail) : null;
    const next = parseMarkup(`<div>${heroMarkup(detail, detail)}${bodyMarkup(detail, detail, view)}</div>`);
    const art = dialog.querySelector<HTMLElement>(".dialog-art")!;
    if (!art.querySelector("img")) {
      const fresh = next.querySelector<HTMLElement>(".dialog-art")!;
      const poster = next.querySelector(".dialog-poster");
      art.parentElement!.className = fresh.parentElement!.className;
      art.style.cssText = fresh.style.cssText;
      art.replaceChildren(...fresh.childNodes);
      if (poster) art.after(poster);
    }
    copy.querySelector(".title-art")!.replaceWith(next.querySelector(".title-art")!);
    const trailer = next.querySelector('[data-action="trailer"]');
    if (trailer) copy.querySelector('[data-action="toggle-list"]')!.after(trailer);
    const body = next.querySelector(".dialog-body")!;
    body.classList.add("is-arriving");
    dialog.querySelector(".dialog-body")!.replaceWith(body);
    dialog.setAttribute("aria-busy", "false");
    light(detail);
  }

  function fail(error: unknown): void {
    missing = error instanceof RequestError && error.status === 404;
    root.innerHTML = frame(
      missing
        ? emptyMarkup(
            "This title isn’t in the catalog",
            explain(error),
            `<a class="btn btn--primary" href="/search"><span>Search</span></a>`,
          )
        : errorMarkup("Couldn’t load this title", explain(error), "retry-dialog"),
      { class: "dialog dialog--error", "aria-label": "Something went wrong" },
    );
    dialogEl()?.focus({ preventScroll: true });
  }

  function show(mediaType: MediaType, id: number, { animate = false } = {}): void {
    const now = ++turn;
    current = { mediaType, id };
    missing = false;
    const detail = loadedTitle(mediaType, id);
    const item = detail ?? findTitle(mediaType, id);
    if (item) render(item, detail);
    else root.innerHTML = frame(waitingMarkup, { "aria-label": "Loading", "aria-busy": "true" });
    root.firstElementChild?.classList.toggle("is-entering", animate);
    dialogEl()?.focus({ preventScroll: true });
    if (detail) return;
    fetchTitle(mediaType, id)
      .then((loaded) => {
        remember([loaded]);
        if (now === turn) fill(loaded);
      })
      .catch((error: unknown) => {
        if (now === turn) fail(error);
      })
      .finally(() => {
        if (now === turn) options.onSettled();
      });
  }

  /** Redraw the episodes, keeping keyboard focus on the control that asked for it. */
  function redrawBoard(focus?: string): void {
    const detail = detailNow();
    if (!detail || !view) return;
    const section = root.querySelector(".dialog-episodes");
    section?.replaceWith(parseMarkup(episodesMarkup(detail, view)));
    if (focus) root.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
  }

  root.addEventListener("change", (event) => {
    const select = event.target as HTMLSelectElement;
    if (select.dataset.change !== "season") return;
    view = { season: Number(select.value), page: 0 };
    redrawBoard('[data-change="season"]');
  });

  root.addEventListener("click", (event) => {
    const page = (event.target as Element).closest<HTMLElement>('[data-action="board-page"]');
    if (!page || !view) return;
    view = { ...view, page: Number(page.dataset.page) };
    redrawBoard(`[data-page="${page.dataset.page}"]`);
  });

  return {
    show,
    hide() {
      turn++;
      current = null;
      root.innerHTML = "";
    },
    isOpen: () => current !== null,
    isMissing: () => current !== null && missing,
    shows: (mediaType, id) => current?.mediaType === mediaType && current.id === id,
    art: () => root.querySelector<HTMLElement>(".dialog-art"),
    refresh() {
      const detail = detailNow();
      if (!detail || !root.querySelector(".dialog-copy")) return;
      root.querySelector(".dialog-copy")!.replaceWith(parseMarkup(copyMarkup(detail, detail)));
      if (detail.mediaType === "tv") {
        view = boardFor(detail);
        redrawBoard();
      }
    },
    retry() {
      if (current) show(current.mediaType, current.id);
    },
  };
}
