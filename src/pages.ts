import type { MediaType, TitleSummary } from "../shared/types";
import { feedMarkup, gridMarkup, gridSkeleton } from "./cards";
import {
  genreIndex,
  genreMatch,
  genresOf,
  genreTitle,
  newReleases,
  ofType,
  similarTo,
  sortTitles,
  topTen,
  type PageRow,
} from "./catalog";
import { icons } from "./icons";
import { browsePath, feedPath, listPath, searchPath, type FeedTab, type SortId, type TypeFilter } from "./router";
import {
  activeProfile,
  MAX_PROFILES,
  preferences,
  profiles,
  readHistory,
  readList,
  readRatings,
  recentSearches,
  type Profile,
} from "./store";
import { attrs, emptyMarkup, errorMarkup, escapeHtml, plural } from "./ui";

/** Markup of each page below the header, apart from the home page's rows. */

// ---------- Shared pieces ----------

export function pageHead(title: string, sub = "", tools = ""): string {
  return `
    <div class="page-head">
      <h1>${escapeHtml(title)}</h1>
      ${sub ? `<p class="page-sub">${escapeHtml(sub)}</p>` : ""}
      ${tools ? `<div class="tools">${tools}</div>` : ""}
    </div>`;
}

export function noticeMarkup(notice: string | null | undefined): string {
  return notice ? `<p class="notice">${escapeHtml(notice)}</p>` : "";
}

function chip(label: string, href: string, current: boolean): string {
  return `<a ${attrs({ class: "chip", href, "aria-current": current && "true" })}>${escapeHtml(label)}</a>`;
}

function chips(label: string, items: string[]): string {
  return `<nav class="chips" aria-label="${escapeHtml(label)}">${items.join("")}</nav>`;
}

const SORT_NAMES: Record<SortId, string> = {
  suggested: "Suggested",
  rating: "Highest rated",
  newest: "Newest",
  az: "A to Z",
};

function sortSelect(current: SortId, names: Partial<Record<SortId, string>> = {}): string {
  const options = (Object.keys(SORT_NAMES) as SortId[]).map(
    (sort) =>
      `<option ${attrs({ value: sort, selected: sort === current })}>${names[sort] ?? SORT_NAMES[sort]}</option>`,
  );
  return `<label class="select"><span class="visually-hidden">Sort by</span><select data-change="sort">${options.join("")}</select></label>`;
}

const typeName = (type: TypeFilter): string =>
  type === "movie" ? "Movies" : type === "tv" ? "TV Shows" : "All";

/** All / Movies / TV Shows, when there is something of each. */
function typeChips(
  items: TitleSummary[],
  current: TypeFilter,
  href: (type: TypeFilter) => string,
): string {
  const types: TypeFilter[] = ["all", "movie", "tv"];
  if (!types.every((type) => ofType(items, type).length)) return "";
  return chips(
    "Show",
    types.map((type) => chip(typeName(type), href(type), type === current)),
  );
}

// ---------- Movies and TV Shows ----------

export function browseTitle(mediaType: MediaType): string {
  return mediaType === "movie" ? "Movies" : "TV Shows";
}

/** The bar under the header with the genres; it stays put while the page scrolls. */
export function subheadMarkup(
  mediaType: MediaType,
  items: TitleSummary[],
  genre: string | null,
  sort: SortId,
): string {
  const genres = genresOf(items, 2).slice(0, 12);
  if (genre && !genres.includes(genre)) genres.push(genre);
  return `
    <h1 class="subhead-title">${browseTitle(mediaType)}</h1>
    ${chips("Genres", [
      chip("All", browsePath(mediaType, { sort }), !genre),
      ...genres.map((name) => chip(name, browsePath(mediaType, { genre: name, sort }), name === genre)),
    ])}
    ${sortSelect(sort)}`;
}

export function browseGrid(
  mediaType: MediaType,
  all: TitleSummary[],
  genre: string | null,
  sort: SortId,
): string {
  const items = sortTitles(genre ? all.filter((item) => item.genres.includes(genre)) : all, sort);
  if (!items.length) {
    return emptyMarkup(
      `Nothing in ${genre ?? browseTitle(mediaType)} right now`,
      "Pick another genre, or look through everything.",
      `<a class="btn btn--primary" href="${browsePath(mediaType)}"><span>All ${browseTitle(mediaType)}</span></a>`,
    );
  }
  const heading = genre ? genreTitle(genre) : `All ${browseTitle(mediaType)}`;
  return `
    <div class="grid-head"><h2>${escapeHtml(heading)}</h2><span>${plural(items.length, "title")}</span></div>
    ${gridMarkup(items)}`;
}

// ---------- See all ----------

/** Which row it is only shows once the catalog is here. */
export function rowPageSkeleton(): string {
  return `
    <div class="page-head" aria-hidden="true">
      <div class="skeleton skeleton-line skeleton-line--title"></div>
      <div class="skeleton skeleton-line skeleton-line--sm"></div>
    </div>
    ${gridSkeleton()}`;
}

export function rowPage(row: PageRow): string {
  return `${pageHead(row.title, plural(row.items.length, "title"))}${gridMarkup(row.items)}`;
}

// ---------- New & Popular ----------

export function feedPage(tab: FeedTab): string {
  const items = tab === "top" ? topTen() : newReleases();
  const tabs = chips("New and popular", [
    chip("New releases", feedPath("releases"), tab === "releases"),
    chip("Top 10 this week", feedPath("top"), tab === "top"),
  ]);
  const entries = items
    .map((item, index) => feedMarkup(item, tab === "top" ? index + 1 : null))
    .join("");
  return `${pageHead("New & Popular", "", tabs)}<div class="feed">${entries}</div>`;
}

// ---------- My List ----------

/** Without suggestions yet (null), their place is kept. */
export function listPage(filter: TypeFilter, sort: SortId, suggestions: TitleSummary[] | null): string {
  const list = readList();
  if (!list.length) {
    const ideas =
      !suggestions || suggestions.length
        ? `<h2 class="grid-title">Popular right now</h2>${suggestions ? gridMarkup(suggestions) : gridSkeleton(12)}`
        : "";
    return `${pageHead("My List")}${emptyMarkup("Nothing saved yet", "Add films and shows with the + button and they’ll wait for you here, in this browser.")}${ideas}`;
  }
  const shown = sortTitles(ofType(list, filter), sort);
  const tools =
    typeChips(list, filter, (type) => listPath(type, sort)) +
    (list.length > 3 ? sortSelect(sort, { suggested: "Recently added" }) : "");
  return `${pageHead("My List", `${plural(list.length, "title")} saved in this browser`, tools)}${
    shown.length
      ? gridMarkup(shown)
      : emptyMarkup(`No ${typeName(filter).toLowerCase()} in your list`, "Show everything to see the rest.")
  }`;
}

// ---------- Search ----------

export interface SearchState {
  query: string;
  results: TitleSummary[];
  loading: boolean;
  error: string | null;
  notice: string | null;
}

function searchStart(catalogLoading: boolean): string {
  const recent = recentSearches();
  const recentMarkup = recent.length
    ? `<section class="search-section"><div class="grid-head"><h2>Recent searches</h2><button class="text-link" type="button" data-action="clear-searches">Clear</button></div>
        <ul class="recent">${recent
          .map(
            (query) =>
              `<li><a href="${escapeHtml(searchPath(query))}">${icons.recent}<span>${escapeHtml(query)}</span></a><button class="mini-btn" type="button" data-action="forget-search" data-query="${escapeHtml(query)}" aria-label="Remove ${escapeHtml(query)}">${icons.close}</button></li>`,
          )
          .join("")}</ul></section>`
    : "";
  const genres = genreIndex();
  const genreMarkup = genres.length
    ? `<section class="search-section"><div class="grid-head"><h2>Genres</h2></div><nav class="chips" aria-label="Genres">${genres
        .map(({ name, href }) => chip(name, href, false))
        .join("")}</nav></section>`
    : "";
  const trending = topTen();
  const trendingMarkup = trending.length
    ? `<h2 class="grid-title">Trending now</h2>${gridMarkup(trending, { badge: false })}`
    : catalogLoading
      ? gridSkeleton()
      : "";
  return `${pageHead("Search", "Find films and TV shows by title or genre.")}${recentMarkup}${genreMarkup}${trendingMarkup}`;
}

export function searchPage(state: SearchState, filter: TypeFilter, catalogLoading: boolean): string {
  const { query, results, loading, error } = state;
  if (!query) return searchStart(catalogLoading);
  const genre = genreMatch(query);
  const genreMarkup = genre
    ? `<section class="search-section"><div class="grid-head"><h2>${escapeHtml(genreTitle(genre.genre))} in the catalog</h2><span>${plural(genre.items.length, "title")}</span></div>${gridMarkup(genre.items)}</section>`
    : "";
  const status = loading ? "Searching…" : error ? "" : plural(results.length, "result");
  const head = pageHead(
    `“${query}”`,
    status,
    typeChips(results, filter, (type) => searchPath(query, type)),
  );
  if (error) return `${head}${errorMarkup("Search didn’t go through", error, "retry-search")}`;
  if (loading && !results.length) return `${head}${genreMarkup || gridSkeleton()}`;
  const shown = ofType(results, filter);
  if (!shown.length) {
    const ideas = topTen();
    return `${head}${
      genreMarkup ||
      emptyMarkup(
        `Nothing called “${query}”`,
        "Check the spelling, or try part of the title. Searching for people isn’t possible yet.",
      ) + (ideas.length ? `<h2 class="grid-title">Trending now</h2>${gridMarkup(ideas, { badge: false })}` : "")
    }`;
  }
  const seen = new Set(results.map((item) => `${item.mediaType}:${item.id}`));
  const related = loading
    ? []
    : similarTo(results[0]!, 14).filter((item) => !seen.has(`${item.mediaType}:${item.id}`));
  const relatedMarkup =
    related.length > 5
      ? `<h2 class="grid-title">More like ${escapeHtml(results[0]!.title)}</h2>${gridMarkup(related)}`
      : "";
  const grid = `<div class="${loading ? "is-stale" : ""}">${gridMarkup(shown)}</div>`;
  return genre
    ? `${head}${genreMarkup}<h2 class="grid-title">Titles with “${escapeHtml(query)}”</h2>${grid}`
    : `${head}${grid}${relatedMarkup}`;
}

// ---------- Profiles ----------

export function gelMarkup(profile: Pick<Profile, "name" | "gel">): string {
  const letter = Array.from(profile.name.trim())[0]?.toUpperCase() ?? "?";
  return `<span class="gel" data-gel="${profile.gel}" aria-hidden="true">${escapeHtml(letter)}</span>`;
}

export function profilesPage(managing: boolean): string {
  const all = profiles();
  const tiles = all.map(
    (profile) => `
      <li><button class="gate-tile" type="button" data-action="${managing ? "edit-profile" : "choose-profile"}" data-profile="${escapeHtml(profile.id)}" data-gel="${profile.gel}"${managing ? ` aria-label="Edit ${escapeHtml(profile.name)}"` : ""}>
        <span class="gate-art">${gelMarkup(profile)}${managing ? `<span class="gate-edit">${icons.edit}</span>` : ""}</span>
        <span class="gate-name">${escapeHtml(profile.name)}</span>
      </button></li>`,
  );
  if (all.length < MAX_PROFILES) {
    tiles.push(
      `<li><button class="gate-tile gate-tile--add" type="button" data-action="add-profile"><span class="gate-art">${icons.plus}</span><span class="gate-name">Add profile</span></button></li>`,
    );
  }
  return `
    <div class="gate">
      <h1>${managing ? "Manage profiles" : "Who’s watching?"}</h1>
      <ul class="gate-tiles">${tiles.join("")}</ul>
      <button class="btn ${managing ? "btn--primary" : "btn--secondary"}" type="button" data-action="manage-profiles" data-managing="${managing}">${managing ? "Done" : "Manage profiles"}</button>
    </div>`;
}

export function profileMenuMarkup(): string {
  const active = activeProfile();
  const others = profiles().filter((profile) => profile.id !== active.id);
  return `
    <p class="menu-who">${gelMarkup(active)}<span>${escapeHtml(active.name)}</span></p>
    ${others
      .map(
        (profile) =>
          `<button class="menu-item" type="button" data-action="choose-profile" data-profile="${escapeHtml(profile.id)}">${gelMarkup(profile)}<span>${escapeHtml(profile.name)}</span></button>`,
      )
      .join("")}
    <a class="menu-item" href="/profiles">${icons.edit}<span>${others.length ? "Manage profiles" : "Profiles"}</span></a>
    <a class="menu-item" href="/settings">${icons.tune}<span>Settings</span></a>
    <button class="menu-item menu-item--keys" type="button" data-action="shortcuts">${icons.info}<span>Keyboard shortcuts</span></button>`;
}

// ---------- Settings ----------

export function settingsPage(): string {
  const { autoplayNext } = preferences();
  const clearRow = (label: string, amount: number, data: string, unit = "title", units = "titles"): string => `
    <div class="setting">
      <div><h3>${label}</h3><p>${amount ? plural(amount, unit, units) : "Nothing saved"}</p></div>
      <button ${attrs({ class: "btn btn--secondary btn--small", type: "button", "data-action": "clear-data", "data-kind": data, disabled: !amount })}>Clear</button>
    </div>`;
  return `
    ${pageHead("Settings", profiles().length > 1 ? `Profile: ${activeProfile().name}` : "")}
    <div class="settings">
      <section>
        <h2>Playback</h2>
        <label class="setting">
          <span><b>Play the next episode</b><span>Goes on by itself when an episode ends.</span></span>
          <input class="switch" type="checkbox" role="switch" data-change="autoplay-next"${autoplayNext ? " checked" : ""}>
        </label>
      </section>
      <section>
        <h2>Your data</h2>
        <p class="settings-note">Streluxe has no accounts. What you save stays in this browser, and clearing it can’t be undone.</p>
        ${clearRow("Watch history", Object.keys(readHistory()).length, "progress")}
        ${clearRow("Ratings", Object.keys(readRatings()).length, "ratings")}
        ${clearRow("My List", readList().length, "my-list")}
        ${clearRow("Recent searches", recentSearches().length, "searches", "search", "searches")}
      </section>
    </div>`;
}

// ---------- Nothing there ----------

/** Film editors cut in a card with these words wherever footage is missing. */
export function notFoundPage(): string {
  return `
    <div class="missing">
      <h1>Scene missing</h1>
      <p>There’s nothing at this address. The link may be old, or mistyped.</p>
      <div class="actions"><a class="btn btn--primary" href="/"><span>Go home</span></a><a class="btn btn--secondary" href="/search"><span>Search</span></a></div>
    </div>`;
}

/** The last thing on the home page, for when nothing above it appealed. */
export function surpriseMarkup(): string {
  return `
    <section class="surprise" aria-label="Surprise me">
      <h2>Still deciding?</h2>
      <p>We’ll pick something good that you haven’t watched here.</p>
      <button class="btn btn--secondary" type="button" data-action="surprise">${icons.dice}<span>Surprise me</span></button>
    </section>`;
}
