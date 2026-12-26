import type { MediaType, TitleSummary } from "../shared/types";
import { keepLogoReadable, lightPage, NEUTRAL, shine } from "./ambient";
import { explain, fetchHome, fetchSearch, isAbort, loadedTitle } from "./api";
import { gridSkeleton, rowMarkup, rowsSkeleton } from "./cards";
import {
  allTitles,
  browseRows,
  currentHome,
  featured,
  findRow,
  findTitle,
  homeRows,
  newReleases,
  ofType,
  remember,
  setHome,
  surprise,
  topTen,
  type PageRow,
} from "./catalog";
import { createDialog } from "./dialog";
import { createHero } from "./hero";
import { icons } from "./icons";
import { moveFocus } from "./keyboard";
import {
  browseGrid,
  browseTitle,
  feedPage,
  gelMarkup,
  listPage,
  notFoundPage,
  noticeMarkup,
  pageHead,
  profileMenuMarkup,
  profilesPage,
  rowPage,
  rowPageSkeleton,
  searchPage,
  settingsPage,
  subheadMarkup,
  surpriseMarkup,
  type SearchState,
} from "./pages";
import type { Player } from "./player";
import { openProfileEditor, openShortcuts } from "./popups";
import { createPreview } from "./preview";
import {
  browsePath,
  createRouter,
  listPath,
  parseOverlay,
  searchPath,
  titlePath,
  watchPath,
  type Arrival,
  type Overlay,
  type Page,
  type Route,
  type SortId,
} from "./router";
import {
  activeProfile,
  clearData,
  forgetProgress,
  forgetSearch,
  inList,
  listPosition,
  needsProfileChoice,
  onStoreChange,
  profiles,
  rate,
  ratingOf,
  rememberSearch,
  restoreProgress,
  resumePoint,
  selectProfile,
  setPreferences,
  toggleList,
  type Gel,
  type Rating,
} from "./store";
import { closeTrailer, openTrailer } from "./trailer";
import { transition } from "./transition";
import {
  emptyMarkup,
  episodeCode,
  errorMarkup,
  escapeHtml,
  markArtSeen,
  parseMarkup,
  syncButtons,
} from "./ui";

const find = <T extends HTMLElement = HTMLElement>(selector: string): T =>
  document.querySelector<T>(selector)!;

const appEl = find("#app");
const headerEl = find("#site-header");
const mainEl = find("#main");
const subheadEl = find("#subhead");
const contentEl = find("#content");
const dialogRoot = find("#dialog-root");
const playerRoot = find("#player-root");
const toastEl = find("#toast");
const menuEl = find("#profile-menu");
const searchForm = find<HTMLFormElement>("#search-form");
const searchInput = find<HTMLInputElement>("#search-input");
const searchToggle = find<HTMLButtonElement>("#search-toggle");
const navLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>(".main-nav a"));

const hero = createHero(find("#hero"));
const dialog = createDialog(dialogRoot, { onSettled: updateTitle });
const preview = createPreview(mainEl, {
  onClose: () => {
    if (rowsStale) refreshRows();
  },
});

// ---------- Page state ----------

let homeLoading = false;
let homeError: string | null = null;
let homeLoadedAt = 0;
let shownPath = "";
let managing = false;
/** Whether the "Who's watching?" question stands in front of the page. */
let asking = needsProfileChoice();
let rowsStale = false;
let search: SearchState = { query: "", results: [], loading: false, error: null, notice: null };
let searchTimer: number | undefined;
let searchAbort: AbortController | null = null;

/** What opened the overlays on this page: focus returns to it. */
let trigger: HTMLElement | null = null;
/** The link that was just followed: artwork travels from it. */
let followed: HTMLElement | null = null;

const page = (): Page => router.route().page;

// ---------- Player, loaded when first needed ----------

let player: Player | null = null;
let playerLoading: Promise<Player> | null = null;

function loadPlayer(): Promise<Player> {
  playerLoading ??= import("./player").then(({ createPlayer }) => {
    player = createPlayer(playerRoot, {
      onEpisode: ({ season, episode }) => {
        const overlay = router.route().overlay;
        if (overlay) router.go(watchPath("tv", overlay.id, season, episode), { replace: true });
      },
      onDetails: updateTitle,
      onExit: () => {
        if (router.route().overlay?.name === "watch") router.back();
      },
      onHelp: openShortcuts,
      tell: showToast,
    });
    return player;
  });
  playerLoading.catch(() => {
    playerLoading = null;
  });
  return playerLoading;
}

const playing = (): boolean => playerRoot.childElementCount > 0;

/** Stands in for the player until its code has arrived. */
const waitMarkup = `
  <div class="player-wait" role="dialog" aria-modal="true" aria-label="Player" aria-busy="true" tabindex="-1">
    <button class="control" type="button" data-action="leave-player" aria-label="Back" title="Back">${icons.back}</button>
    <div class="spinner" aria-hidden="true"></div>
  </div>`;

const waiting = (): HTMLElement | null => playerRoot.querySelector(".player-wait");

// ---------- Layers ----------

/**
 * Dialogs and the player cover the page: lock its scroll and keep focus out of it.
 * Whatever is about to open says so before it takes the focus. In the other order
 * Chromium gives up the transition, because the page's scrollbar goes too late.
 */
function syncLayers(covered = playing() || dialog.isOpen()): void {
  document.body.classList.toggle("is-covered", covered);
  document.documentElement.classList.toggle("is-playing", playing());
  appEl.inert = covered;
  dialogRoot.inert = playing();
}

/** Tells the stylesheet how much room a scrollbar takes: nothing where it floats over the page. */
function watchScrollbar(): void {
  const probe = parseMarkup(`<div class="scrollbar-probe" aria-hidden="true"></div>`);
  document.body.append(probe);
  new ResizeObserver(([entry]) => {
    const width = probe.offsetWidth - entry!.contentRect.width;
    document.documentElement.style.setProperty("--scrollbar", `${width}px`);
  }).observe(probe);
}

let toastTimer: number | undefined;

function showToast(message: string, action?: { label: string; run: () => void }): void {
  toastEl.innerHTML = `<span>${escapeHtml(message)}</span>${action ? `<button type="button">${escapeHtml(action.label)}</button>` : ""}`;
  toastEl.querySelector("button")?.addEventListener("click", () => {
    toastEl.classList.remove("is-visible");
    action?.run();
  });
  toastEl.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(
    () => toastEl.classList.remove("is-visible"),
    action ? 6000 : 2800,
  );
}

function closeMenu(): void {
  try {
    menuEl.hidePopover();
  } catch {
    // It wasn't open, or this browser has no popovers.
  }
}

function updateHeader(): void {
  headerEl.classList.toggle("is-scrolled", window.scrollY > 24);
}

function updateChrome(): void {
  const current = page();
  const name =
    current.name === "browse" ? (current.mediaType === "movie" ? "movies" : "tv") : current.name;
  for (const link of navLinks) {
    if (link.dataset.route === name && !asking) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  document.body.dataset.page = asking ? "profiles" : current.name;
  find("#profile-button").innerHTML = gelMarkup(activeProfile());
  find("#profile-button").setAttribute("aria-label", `Profile: ${activeProfile().name}`);
  menuEl.innerHTML = profileMenuMarkup();
}

function pageTitle(current: Page): string {
  switch (current.name) {
    case "browse":
      return current.genre
        ? `${current.genre} ${browseTitle(current.mediaType)}`
        : browseTitle(current.mediaType);
    case "new":
      return "New & Popular";
    case "row":
      return findRow(current.id)?.title ?? "";
    case "my-list":
      return "My List";
    case "search":
      return current.query ? `“${current.query}”` : "Search";
    case "profiles":
      return "Profiles";
    case "settings":
      return "Settings";
    case "not-found":
      return "Not found";
    case "home":
      return "";
  }
}

function updateTitle(): void {
  const { page: current, overlay } = router.route();
  let title = pageTitle(current);
  if (asking) title = "Who’s watching?";
  else if (overlay) {
    title = findTitle(overlay.mediaType, overlay.id)?.title ?? (dialog.isMissing() ? "Not found" : "");
    if (overlay.name === "watch" && overlay.season !== null && overlay.episode !== null) {
      title += ` ${episodeCode(overlay.season, overlay.episode)}`;
    }
  }
  document.title = title.trim() ? `${title.trim()} - Streluxe` : "Streluxe: Movies & TV Shows";
}

// ---------- Rows ----------

/** Arrows and page marks only show what there is to scroll to. */
function updateRowEdges(tracks: Element[]): void {
  // Measure them all before changing any: the browser would have to lay the page out again for each.
  const sizes = tracks.map(({ scrollLeft, clientWidth, scrollWidth }) => ({ scrollLeft, clientWidth, scrollWidth }));
  for (const [nth, track] of tracks.entries()) {
    const { scrollLeft, clientWidth, scrollWidth } = sizes[nth]!;
    const wrap = track.parentElement;
    const marks = track.closest(".row")?.querySelector(".row-pages");
    if (!wrap || !marks) continue;
    wrap.toggleAttribute("data-at-start", scrollLeft < 8);
    wrap.toggleAttribute("data-at-end", scrollLeft + clientWidth > scrollWidth - 8);
    const pages = clientWidth ? Math.ceil((scrollWidth - 8) / clientWidth) : 0;
    const count = pages > 1 ? pages : 0;
    if (marks.childElementCount !== count) marks.innerHTML = "<i></i>".repeat(count);
    const last = scrollWidth - clientWidth;
    const at = last > 0 ? Math.round((scrollLeft / last) * (count - 1)) : 0;
    for (const [index, mark] of Array.from(marks.children).entries()) {
      mark.classList.toggle("is-current", index === at);
    }
  }
}

/** Reports rows when they are new and when the window changes, once the browser knows their size. */
const rowSizes = new ResizeObserver((entries) => updateRowEdges(entries.map((entry) => entry.target)));

const rowSource = new WeakMap<Element, string>();

/** Bring the rows up to date, leaving those that didn't change (and their scroll) alone. */
function renderRows(holder: HTMLElement, rows: PageRow[]): void {
  const old = new Map(
    Array.from(holder.children as HTMLCollectionOf<HTMLElement>, (row) => [row.dataset.rowId, row]),
  );
  let previous: Element | null = null;
  for (const row of rows) {
    const markup = rowMarkup(row);
    // Pictures that have loaded since are no reason to draw a row again.
    const source = markup.replaceAll('class="is-loaded" ', "");
    let element = old.get(row.id);
    if (!element || rowSource.get(element) !== source) {
      const fresh = parseMarkup(markup);
      rowSource.set(fresh, source);
      rowSizes.observe(fresh.querySelector(".row-track")!);
      const scrolled = element?.querySelector(".row-track")?.scrollLeft ?? 0;
      element?.replaceWith(fresh);
      element = fresh;
      if (scrolled) {
        requestAnimationFrame(() => {
          fresh.querySelector(".row-track")?.scrollTo({ left: scrolled, behavior: "instant" });
        });
      }
    }
    old.delete(row.id);
    const place: Element | null = previous ? previous.nextElementSibling : holder.firstElementChild;
    if (place !== element) {
      if (previous) previous.after(element);
      else holder.prepend(element);
    }
    previous = element;
  }
  for (const gone of old.values()) gone.remove();
}

function rowsForPage(): PageRow[] | null {
  const current = page();
  if (current.name === "home") return homeRows();
  if (current.name === "browse" && !current.genre && current.sort === "suggested") {
    return browseRows(current.mediaType);
  }
  return null;
}

/** After a change to lists, ratings or progress. */
function refreshRows(): void {
  rowsStale = false;
  const holder = contentEl.querySelector<HTMLElement>(".rows:not(.rows--loading)");
  const rows = rowsForPage();
  if (holder && rows) renderRows(holder, rows);
}

/** Changing a row while its card is previewed would pull the card out from under the mouse. */
function touchRows(): void {
  if (preview.isOpen()) rowsStale = true;
  else refreshRows();
}

// ---------- Pages ----------

const noticeForHome = (): string | null => {
  const home = currentHome();
  if (home?.notice) return home.notice;
  if (home?.source === "demo") {
    return "Demo catalog: add a free TMDB API key (TMDB_READ_TOKEN or TMDB_API_KEY) to load live titles, posters, metadata and watch providers.";
  }
  return null;
};

const artOf = (item: TitleSummary | undefined): string | null =>
  item?.backdropPath ?? item?.posterPath ?? null;

function layout(name: "rows" | "grid", markup: string): void {
  contentEl.className = `content content--${name}`;
  contentEl.innerHTML = markup;
}

/** Shown instead of a page that needs the catalog while there is none. */
function renderCatalogState(title: string): void {
  if (homeError) {
    layout("grid", pageHead(title) + errorMarkup("Couldn’t load the catalog", homeError, "retry-home"));
  } else {
    layout("grid", pageHead(title) + gridSkeleton());
  }
  lightPage(null);
}

function renderRowsPage(rows: PageRow[], end = ""): void {
  layout("rows", `<div class="rows"></div>${end}`);
  renderRows(contentEl.querySelector<HTMLElement>(".rows")!, rows);
}

/** The same for pages that open with a hero, in the places everything will have. */
function renderHeroState(title: string): void {
  if (homeError) {
    hero.hide();
    subheadEl.hidden = true;
    renderCatalogState(title);
    return;
  }
  hero.reserve();
  lightPage(null);
  if (rowsForPage()) layout("rows", rowsSkeleton());
  else layout("grid", gridSkeleton());
}

function renderHome(): void {
  const home = currentHome();
  if (!home) {
    renderHeroState("Home");
    return;
  }
  const rows = homeRows();
  if (home.hero.length) hero.show(home.hero);
  else hero.hide();
  if (!rows.length) {
    layout("grid", pageHead("Home") + emptyMarkup("The catalog is empty", "There’s nothing to show yet. Check back soon."));
    return;
  }
  renderRowsPage(rows, `<h1 class="visually-hidden">Streluxe</h1>${surpriseMarkup()}${noticeMarkup(noticeForHome())}`);
  if (!home.hero.length) contentEl.className = "content content--grid content--bare";
}

/** Keep the genre bar where it was, unless the current genre would be out of sight. */
function settleGenres(scrolled: number): void {
  const bar = subheadEl.querySelector<HTMLElement>(".chips")!;
  bar.scrollLeft = scrolled;
  const current = bar.querySelector("[aria-current]")?.getBoundingClientRect();
  const box = bar.getBoundingClientRect();
  if (current && (current.left < box.left || current.right > box.right)) {
    bar.scrollLeft += current.left + current.width / 2 - (box.left + box.width / 2);
  }
  updateGenres();
}

/** The genre bar fades out on the sides where there is more of it. */
function updateGenres(): void {
  const bar = subheadEl.querySelector<HTMLElement>(".chips");
  if (!bar) return;
  bar.toggleAttribute("data-before", bar.scrollLeft > 8);
  bar.toggleAttribute("data-after", bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 8);
}

function renderBrowse(current: Extract<Page, { name: "browse" }>): void {
  const { mediaType, genre, sort } = current;
  const items = ofType(allTitles(), mediaType);
  const scrolled = subheadEl.querySelector(".chips")?.scrollLeft ?? 0;
  subheadEl.innerHTML = subheadMarkup(mediaType, items, genre, sort);
  subheadEl.hidden = false;
  settleGenres(scrolled);
  if (!currentHome()) {
    renderHeroState(browseTitle(mediaType));
    return;
  }
  const titles = featured(mediaType, genre);
  if (titles.length) hero.show(titles);
  else hero.hide();
  const rows = rowsForPage();
  if (rows?.length) renderRowsPage(rows, noticeMarkup(noticeForHome()));
  else layout("grid", browseGrid(mediaType, items, genre, sort));
}

/** Whichever title last crossed the middle of the window is lit, and lights the page. */
const feedLight = new IntersectionObserver(
  (entries) => {
    const target = entries.filter((entry) => entry.isIntersecting).at(-1)?.target as HTMLElement | undefined;
    if (!target) return;
    contentEl.querySelector(".feed-item.is-current")?.classList.remove("is-current");
    target.classList.add("is-current");
    const { mediaType, titleId } = target.dataset;
    lightPage(artOf(findTitle(mediaType as MediaType, Number(titleId)) ?? undefined));
  },
  { rootMargin: "-50% 0px -50% 0px" },
);

function renderPage(): void {
  const current = page();
  preview.close();
  feedLight.disconnect();
  if (asking || current.name === "profiles") {
    subheadEl.hidden = true;
    hero.hide();
    shineGel(activeProfile().gel);
    layout("grid", profilesPage(managing));
    updateChrome();
    return;
  }
  if (current.name !== "browse") subheadEl.hidden = true;
  if (current.name !== "browse" && current.name !== "home") hero.hide();
  switch (current.name) {
    case "home":
      renderHome();
      break;
    case "browse":
      renderBrowse(current);
      break;
    case "new":
      if (!currentHome()) {
        renderCatalogState("New & Popular");
        break;
      }
      layout("grid", feedPage(current.tab));
      lightPage(artOf((current.tab === "top" ? topTen() : newReleases())[0]));
      for (const entry of contentEl.querySelectorAll(".feed-item")) feedLight.observe(entry);
      break;
    case "row": {
      const row = findRow(current.id);
      if (row) {
        lightPage(artOf(row.items[0]));
        layout("grid", rowPage(row));
      } else if (homeLoading) {
        lightPage(null);
        layout("grid", rowPageSkeleton());
      } else if (homeError) {
        renderCatalogState("Titles");
      } else {
        lightPage(null);
        layout("grid", notFoundPage());
      }
      break;
    }
    case "my-list":
      renderList(current);
      break;
    case "search":
      lightPage(artOf(search.results[0]));
      layout("grid", searchPage(search, current.filter, homeLoading));
      break;
    case "settings":
      shineGel(activeProfile().gel);
      layout("grid", settingsPage());
      break;
    case "not-found":
      lightPage(null);
      layout("grid", notFoundPage());
      break;
  }
  updateChrome();
}

function renderList({ filter, sort }: Extract<Page, { name: "my-list" }>): void {
  const popular = currentHome()?.rows.find((row) => !row.ranked && row.items.length)?.items ?? [];
  layout("grid", listPage(filter, sort, homeLoading ? null : popular.slice(0, 12)));
  lightPage(contentEl.querySelector(".card") ? artOf(firstCardTitle()) : null);
}

function firstCardTitle(): TitleSummary | undefined {
  const card = contentEl.querySelector<HTMLElement>(".card");
  return (card && findTitle(card.dataset.mediaType as MediaType, Number(card.dataset.titleId))) ?? undefined;
}

/** Profile pages are lit by the profile's own colour. */
function shineGel(gel: Gel): void {
  lightPage(null);
  const probe = document.createElement("span");
  probe.className = "gel";
  probe.dataset.gel = gel;
  probe.hidden = true;
  document.body.append(probe);
  const light = getComputedStyle(probe).getPropertyValue("--gel-room").trim();
  probe.remove();
  // After lightPage's neutral, which arrives a moment later.
  queueMicrotask(() => queueMicrotask(() => shine(light || NEUTRAL)));
}

// ---------- Loading the catalog ----------

function loadHome(): void {
  if (homeLoading) return;
  homeLoading = true;
  homeError = null;
  fetchHome()
    .then((home) => {
      setHome(home);
      homeLoadedAt = Date.now();
    })
    .catch((error: unknown) => {
      homeError = explain(error);
    })
    .finally(() => {
      homeLoading = false;
      const typing = document.activeElement === searchInput;
      // The gate and pages that don't need the catalog are complete already.
      if (!asking && !["profiles", "settings", "not-found"].includes(page().name)) {
        renderPage();
        restorePosition();
      }
      if (typing) searchInput.focus();
      updateTitle();
    });
}

// ---------- Search ----------

function setSearchOpen(open: boolean): void {
  searchForm.classList.toggle("is-open", open);
  headerEl.classList.toggle("is-searching", open);
  searchToggle.setAttribute("aria-expanded", String(open));
}

function renderSearch(): void {
  if (page().name === "search" && !asking) renderPage();
}

function runSearch(query: string): void {
  window.clearTimeout(searchTimer);
  searchAbort?.abort();
  searchAbort = new AbortController();
  // Keep the previous results up, dimmed, until the new ones replace them.
  search = { query, results: search.results, loading: true, error: null, notice: null };
  renderSearch();
  fetchSearch(query, searchAbort.signal)
    .then((response) => {
      if (search.query !== query) return;
      remember(response.results);
      search = { ...search, results: response.results, loading: false, notice: response.notice ?? null };
      renderSearch();
      updateTitle();
    })
    .catch((error: unknown) => {
      if (isAbort(error) || search.query !== query) return;
      search = { ...search, results: [], loading: false, error: explain(error) };
      renderSearch();
    });
}

function clearSearch(): void {
  window.clearTimeout(searchTimer);
  searchAbort?.abort();
  search = { query: "", results: [], loading: false, error: null, notice: null };
}

function onSearchInput(): void {
  const query = searchInput.value.trim();
  const path = searchPath(query);
  if (page().name === "search") {
    router.rewrite(path);
    shownPath = path;
  } else {
    clearSearch();
    router.go(path);
    // Opening the page starts the search at once, so there is nothing left to do.
    return;
  }
  window.scrollTo({ top: 0, behavior: "instant" });
  if (!query) {
    clearSearch();
    renderSearch();
    updateTitle();
    return;
  }
  window.clearTimeout(searchTimer);
  searchAbort?.abort();
  search = { query, results: search.results, loading: true, error: null, notice: null };
  renderSearch();
  updateTitle();
  searchTimer = window.setTimeout(() => runSearch(query), 280);
}

// ---------- Routing ----------

interface Position {
  y: number;
  rows: Record<string, number>;
  /** Finds the link the page was left through, so the keyboard can go on from there. */
  link: string | null;
}

const POSITIONS_KEY = "streluxe:positions";
const MAX_POSITIONS = 60;
let positions = new Map<string, Position>();
try {
  positions = new Map(JSON.parse(sessionStorage.getItem(POSITIONS_KEY) ?? "[]"));
} catch {
  // Pages just start at the top.
}
let pendingPosition: Position | null = null;
/** Where the focus belongs once the page has been drawn again. */
let refocus: string | null = null;

/** Finds a link again after its row has been drawn anew. */
function addressOf(link: HTMLElement): string {
  const row = link.closest<HTMLElement>(".row")?.dataset.rowId;
  const { mediaType, titleId } = link.dataset;
  const own = titleId
    ? `a[data-media-type="${mediaType}"][data-title-id="${titleId}"]`
    : `a[href="${CSS.escape(link.getAttribute("href") ?? "")}"]`;
  return row ? `[data-row-id="${CSS.escape(row)}"] ${own}` : own;
}

function rememberPosition({ key, overlay }: Route): void {
  // A page under an overlay was remembered when that opened.
  if (overlay || asking) return;
  const rows: Record<string, number> = {};
  for (const track of contentEl.querySelectorAll<HTMLElement>(".row-track")) {
    const id = track.closest<HTMLElement>(".row")?.dataset.rowId;
    if (id && track.scrollLeft > 0) rows[id] = track.scrollLeft;
  }
  const link = document.activeElement?.closest<HTMLElement>("#content a[href]");
  positions.delete(key);
  positions.set(key, { y: window.scrollY, rows, link: link ? addressOf(link) : null });
}

/** Put a page back where it was left. While the catalog is loading there is nothing to scroll yet. */
function restorePosition(): void {
  if (!pendingPosition) return;
  const { y, rows, link } = pendingPosition;
  for (const [id, left] of Object.entries(rows)) {
    contentEl
      .querySelector(`[data-row-id="${CSS.escape(id)}"] .row-track`)
      ?.scrollTo({ left, behavior: "instant" });
  }
  window.scrollTo({ top: y, behavior: "instant" });
  if (!currentHome()) return;
  if (link && !focused()) contentEl.querySelector<HTMLElement>(link)?.focus({ preventScroll: true });
  pendingPosition = null;
}

/** What has the focus, unless it was lost along with a part of the page. */
function focused(): Element | null {
  const active = document.activeElement;
  return active === document.body || active === contentEl ? null : active;
}

/** Redraw the page after a control on it was used, leaving the focus on that control if it's still there. */
function redraw(control?: string): void {
  renderPage();
  const place = control ? contentEl.querySelector<HTMLElement>(control) : null;
  (place ?? contentEl).focus({ preventScroll: true });
}

function artIn(element: HTMLElement | null): HTMLElement | null {
  if (!element?.isConnected) return null;
  const box = element.closest<HTMLElement>(".card, .preview, .similar, .feed-item, .hero-slide, .dialog");
  return box?.querySelector<HTMLElement>(".card-art, .preview-art, .feed-art, .hero-bg, .dialog-art") ?? null;
}

const RELOADED_KEY = "streluxe:reloaded";

/** Whether the page hasn't just been reloaded. If the browser can't remember that, it isn't worth the risk. */
function firstReload(): boolean {
  try {
    if (sessionStorage.getItem(RELOADED_KEY)) return false;
    sessionStorage.setItem(RELOADED_KEY, "1");
    return true;
  } catch {
    return false;
  }
}

function showOverlay(overlay: Overlay | null, arrival: Arrival): void {
  const wasPlaying = playing();
  const wasOpen = dialog.isOpen();
  const from = arrival === "pop" ? null : artIn(followed);
  // Opened by its address, there is no page yet to come from.
  const change: typeof transition =
    arrival === "load" ? (_kind, update) => update() : transition;
  followed = null;
  closeTrailer();

  if (overlay?.name === "watch") {
    if (overlay.mediaType === "tv" && overlay.season === null) {
      const resume = resumePoint("tv", overlay.id);
      const path = watchPath("tv", overlay.id, resume?.season ?? 1, resume?.episode ?? 1);
      router.go(path, { replace: true });
      return;
    }
    const start = (loaded: Player): void => {
      if (router.route().overlay !== overlay) return;
      syncLayers(true);
      loaded.open(overlay);
      syncLayers();
    };
    if (player && wasPlaying) {
      start(player);
    } else if (player) {
      const ready = player;
      change("play", () => {
        preview.close();
        start(ready);
      }, { from, to: () => ready.art() });
    } else {
      preview.close();
      playerRoot.innerHTML = waitMarkup;
      syncLayers();
      waiting()?.focus({ preventScroll: true });
      loadPlayer().then(start, () => {
        if (router.route().overlay !== overlay) return;
        // Usually a new version was published since this page was opened.
        if (navigator.onLine && firstReload()) {
          location.reload();
          return;
        }
        router.back();
        showToast("The player couldn’t be loaded. Check your connection.");
      });
    }
    return;
  }

  const closePlayer = (): void => {
    player?.close();
    playerRoot.innerHTML = "";
  };

  if (overlay) {
    if (wasPlaying && dialog.shows(overlay.mediaType, overlay.id)) {
      change("close", () => {
        closePlayer();
        dialog.refresh();
        refreshRows();
        syncLayers();
        dialogRoot.querySelector<HTMLElement>(".btn--primary")?.focus({ preventScroll: true });
      });
      return;
    }
    change(wasOpen ? "swap" : "open", () => {
      const animate = !wasOpen && arrival !== "load" && !document.startViewTransition;
      closePlayer();
      preview.close();
      syncLayers(true);
      dialog.show(overlay.mediaType, overlay.id, { animate });
    }, { from, to: () => dialog.art() });
    return;
  }

  if (!wasPlaying && !wasOpen) return;
  const back = trigger;
  trigger = null;
  change("close", () => {
    closePlayer();
    dialog.hide();
    syncLayers();
    refreshRows();
    if (arrival !== "push") (homeFor(back) ?? contentEl).focus({ preventScroll: true });
  }, {
    // The artwork only travels when it's in sight and there is a card to go back to.
    from: back && !wasPlaying && !dialogRoot.firstElementChild?.scrollTop ? dialog.art() : null,
    to: () => artIn(homeFor(back)),
  });
}

/** Refreshing the rows may have replaced the card something was opened from; find its successor. */
function homeFor(element: HTMLElement | null): HTMLElement | null {
  if (!element || element.isConnected) return element;
  return contentEl.querySelector<HTMLElement>(addressOf(element));
}

function arrive(route: Route, arrival: Arrival): void {
  const changed = route.path !== shownPath;
  const { overlay } = route;
  closeMenu();

  if (route.page.name === "search") {
    if (document.activeElement !== searchInput) searchInput.value = route.page.query;
    setSearchOpen(true);
    if (route.page.query !== search.query) {
      if (route.page.query) runSearch(route.page.query);
      else clearSearch();
    }
  } else if (changed) {
    searchInput.value = "";
    if (document.activeElement !== searchInput) setSearchOpen(false);
  }

  if (route.page.name !== "profiles") managing = false;
  if (!currentHome() && !homeLoading && !homeError) loadHome();

  if (changed || (arrival !== "pop" && !overlay)) {
    // Filters change a page in place; anything else starts at its top.
    const sameKind = arrival === "replace" && shownPath.split("?")[0] === route.path.split("?")[0];
    const show = (): void => {
      renderPage();
      const control = refocus && mainEl.querySelector<HTMLElement>(refocus);
      refocus = null;
      if (control) control.focus({ preventScroll: true });
      if (arrival === "pop" || arrival === "load") {
        // A page that has just been opened is at its top already.
        pendingPosition = positions.get(route.key) ?? (arrival === "pop" ? { y: 0, rows: {}, link: null } : null);
        restorePosition();
      } else if (!sameKind) {
        pendingPosition = null;
        window.scrollTo({ top: 0, behavior: "instant" });
      } else {
        window.scrollTo({ top: Math.min(window.scrollY, gridTop()), behavior: "instant" });
      }
      // The link that led here went with its page: go on from the top of this one.
      if (arrival !== "load" && !overlay && !focused()) contentEl.focus({ preventScroll: true });
    };
    const plain = arrival === "load" || overlay || dialog.isOpen() || playing() || page().name === "search";
    shownPath = route.path;
    if (plain) show();
    else transition("page", show);
  }
  showOverlay(asking ? null : overlay, arrival);
  updateTitle();
}

/** Where the grid starts, below a hero that may be scrolled away. */
function gridTop(): number {
  return contentEl.getBoundingClientRect().top + window.scrollY - headerEl.offsetHeight * 2;
}

const router = createRouter({ onLeave: rememberPosition, onArrive: arrive });

// ---------- Actions ----------

const titleOf = (element: HTMLElement): { mediaType: MediaType; id: number } => ({
  mediaType: element.dataset.mediaType as MediaType,
  id: Number(element.dataset.titleId),
});

const summaryFor = (mediaType: MediaType, id: number): TitleSummary | null =>
  loadedTitle(mediaType, id) ?? findTitle(mediaType, id);

function changeList(item: TitleSummary, position = 0): boolean {
  const added = toggleList(item, position);
  syncButtons();
  touchRows();
  if (page().name === "my-list") renderPage();
  return added;
}

function toggleInList(button: HTMLElement): void {
  const { mediaType, id } = titleOf(button);
  const item = summaryFor(mediaType, id);
  if (!item) return;
  const position = listPosition(mediaType, id);
  if (changeList(item)) {
    showToast("Added to My List");
  } else {
    showToast("Removed from My List", {
      label: "Undo",
      run: () => {
        if (!inList(mediaType, id)) changeList(item, position);
      },
    });
  }
}

const RATED: Record<Rating, string> = {
  down: "Noted. You’ll see less like this.",
  up: "Noted. You’ll see more like this.",
  love: "Loved. You’ll see much more like this.",
};

function rateTitle(button: HTMLElement): void {
  const { mediaType, id } = titleOf(button);
  const item = summaryFor(mediaType, id);
  const rating = button.dataset.rating as Rating;
  if (!item) return;
  const cleared = ratingOf(mediaType, id) === rating;
  rate(item, cleared ? null : rating);
  syncButtons();
  touchRows();
  showToast(cleared ? "Rating removed" : RATED[rating]);
}

function forgetTitle(button: HTMLElement): void {
  const { mediaType, id } = titleOf(button);
  const record = forgetProgress(mediaType, id);
  refreshRows();
  if (!record) return;
  showToast("Removed from Continue Watching", {
    label: "Undo",
    run: () => {
      restoreProgress(record);
      refreshRows();
    },
  });
}

async function shareTitle(button: HTMLElement): Promise<void> {
  const { mediaType, id } = titleOf(button);
  const title = summaryFor(mediaType, id)?.title ?? "Streluxe";
  const url = new URL(titlePath({ mediaType, id, title }), location.href).href;
  const touch = window.matchMedia("(pointer: coarse)").matches;
  try {
    if (touch && navigator.share) {
      await navigator.share({ title, url });
      return;
    }
    await navigator.clipboard.writeText(url);
    showToast("Link copied");
  } catch (error) {
    if (!isAbort(error)) showToast("The link couldn’t be copied. Copy it from the address bar.");
  }
}

function openProfile(id: string): void {
  selectProfile(id);
  asking = false;
  managing = false;
  closeMenu();
  showToast(`Profile: ${activeProfile().name}`);
  const { page: current } = router.route();
  shownPath = "";
  if (current.name === "profiles" || current.name === "settings") router.go("/");
  else arrive(router.route(), "load");
}

function scrollRow(button: HTMLElement): void {
  const track = button.parentElement?.querySelector<HTMLElement>(".row-track");
  if (!track) return;
  const pad = parseFloat(getComputedStyle(track).paddingLeft);
  track.scrollBy({
    left: Number(button.dataset.direction) * (track.clientWidth - pad * 2),
    behavior: "smooth",
  });
}

const actions: Record<string, (element: HTMLElement, target: Element) => void> = {
  "scroll-row": scrollRow,
  "toggle-list": toggleInList,
  rate: rateTitle,
  forget: forgetTitle,
  share: (element) => void shareTitle(element),
  trailer: (element) => openTrailer(element.dataset.key!, element.dataset.name ?? ""),
  "close-dialog": () => router.closeOverlays(),
  "leave-player": () => router.back(),
  "dialog-backdrop": (element, target) => {
    // Selecting text and letting go outside also ends in a click there.
    if (target === element && pressed === element) router.closeOverlays();
  },
  "retry-dialog": () => dialog.retry(),
  "retry-home": () => {
    loadHome();
    renderPage();
  },
  "retry-search": () => runSearch(search.query),
  "clear-searches": () => {
    clearData("searches");
    redraw();
  },
  "forget-search": (element) => {
    forgetSearch(element.dataset.query!);
    redraw('[data-action="forget-search"]');
  },
  surprise: (element) => {
    const item = surprise();
    if (item) {
      trigger = element;
      router.go(titlePath(item));
    } else {
      showToast("You’ve seen everything we have. Impressive.");
    }
  },
  shortcuts: () => {
    closeMenu();
    openShortcuts();
  },
  "choose-profile": (element) => openProfile(element.dataset.profile!),
  "manage-profiles": (element) => {
    managing = element.dataset.managing !== "true";
    redraw('[data-action="manage-profiles"]');
  },
  "add-profile": () =>
    openProfileEditor(null, (saved) => redraw(`[data-profile="${saved?.id}"]`)),
  "edit-profile": (element) => {
    const profile = profiles().find((entry) => entry.id === element.dataset.profile);
    if (profile) {
      openProfileEditor(profile, () => redraw(`[data-profile="${profile.id}"]`));
    }
  },
  "clear-data": (element) => {
    // The page says it can't be undone, so ask for a second press.
    if (!element.dataset.sure) {
      element.dataset.sure = "true";
      element.classList.add("btn--danger");
      element.textContent = "Clear for good";
      return;
    }
    clearData(element.dataset.kind as Parameters<typeof clearData>[0]);
    showToast("Cleared");
    redraw();
  },
};

// ---------- Events ----------

/** Our own links change the page without loading it again. */
function followLink(event: MouseEvent, link: HTMLAnchorElement): void {
  const href = link.getAttribute("href");
  if (href === "#content") {
    // A plain jump would add a history entry the router knows nothing about.
    event.preventDefault();
    contentEl.focus();
    return;
  }
  if (!href?.startsWith("/") || link.target) return;
  // Leave new tabs and windows to the browser.
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  const overlay = parseOverlay(href);
  if (overlay) {
    // From a preview the artwork comes from the panel, but focus goes back to the card.
    followed = link;
    if (!dialog.isOpen() && !playing()) trigger = link;
    if (playing()) {
      // Another episode, or a title from the end screen: going back shouldn't replay this one.
      router.go(href, { replace: true });
      return;
    }
    if (page().name === "search" && !dialog.isOpen()) rememberSearch(search.query);
  } else if (document.activeElement === searchInput) {
    searchInput.blur();
  }
  const origin = preview.origin();
  const inPreview = link.closest(".preview");
  // Filters on the page we're on replace it rather than adding a step to go back through.
  const filter = Boolean(link.closest(".chips") && link.closest("#subhead, .tools"));
  if (filter) refocus = ".chips [aria-current]";
  router.go(href, { replace: filter });
  if (inPreview && origin) trigger = origin;
}

/** Where the mouse or finger went down last. */
let pressed: EventTarget | null = null;
document.addEventListener("pointerdown", (event) => {
  pressed = event.target;
}, true);

document.addEventListener("click", (event) => {
  const target = event.target as Element;
  if (!(target instanceof Element)) return;
  const link = target.closest<HTMLAnchorElement>("a[href]");
  if (link) {
    followLink(event, link);
    return;
  }
  const button = target.closest<HTMLElement>("[data-action]");
  if (button) actions[button.dataset.action!]?.(button, target);
});

document.addEventListener("change", (event) => {
  const control = event.target as HTMLInputElement | HTMLSelectElement;
  const current = page();
  if (control.dataset.change === "autoplay-next") {
    setPreferences({ autoplayNext: (control as HTMLInputElement).checked });
  }
  if (control.dataset.change === "sort") {
    const sort = control.value as SortId;
    refocus = '[data-change="sort"]';
    if (current.name === "browse") {
      router.go(browsePath(current.mediaType, { genre: current.genre, sort }), { replace: true });
    } else if (current.name === "my-list") {
      router.go(listPath(current.filter, sort), { replace: true });
    }
  }
});

document.addEventListener("keydown", (event) => {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === "Escape" && !event.repeat && waiting()) router.back();
  // The player and native dialogs look after their own keys.
  if (playing() || document.querySelector("dialog[open]")) return;
  const typing = (event.target as HTMLElement).closest?.("input, select, textarea");
  if (event.key === "Escape") {
    if (event.repeat) return;
    if (dialog.isOpen()) router.closeOverlays();
    else if (preview.isOpen()) preview.close();
    else if (document.activeElement === searchInput) leaveSearch();
    return;
  }
  if (typing) return;
  if (event.key.startsWith("Arrow")) {
    const scope = dialog.isOpen() ? dialogRoot : mainEl;
    if (moveFocus(event.key, scope)) event.preventDefault();
    return;
  }
  if (event.key === "?") openShortcuts();
  if (event.key === "/" && !dialog.isOpen()) {
    event.preventDefault();
    setSearchOpen(true);
    searchInput.focus();
    searchInput.select();
  }
});

/** Escape clears the search first, and leaves it the second time. */
function leaveSearch(): void {
  if (searchInput.value) {
    searchInput.value = "";
    onSearchInput();
    return;
  }
  searchInput.blur();
  setSearchOpen(false);
  if (page().name === "search") router.back();
}

// Pressing the icon would take the focus away, which closes an empty field, and then open it again.
searchToggle.addEventListener("mousedown", (event) => event.preventDefault());
searchToggle.addEventListener("click", () => {
  if (document.activeElement !== searchInput) {
    setSearchOpen(true);
    searchInput.focus();
  } else if (searchInput.value.trim()) {
    searchForm.requestSubmit();
  } else {
    searchInput.blur();
  }
});
searchInput.addEventListener("input", onSearchInput);
searchInput.addEventListener("focus", () => setSearchOpen(true));
searchInput.addEventListener("blur", () => {
  if (!searchInput.value.trim() && page().name !== "search") setSearchOpen(false);
});
searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const query = searchInput.value.trim();
  if (query) {
    rememberSearch(query);
    if (search.query !== query || search.error) runSearch(query);
  } else if (page().name !== "search") {
    router.go("/search");
  }
  searchInput.blur();
});

contentEl.addEventListener(
  "scroll",
  (event) => {
    const track = event.target;
    if (track instanceof HTMLElement && track.classList.contains("row-track")) updateRowEdges([track]);
  },
  { capture: true, passive: true },
);
subheadEl.addEventListener("scroll", updateGenres, { capture: true, passive: true });
// A plain mouse wheel has no other way to reach the genres at the end of the bar.
subheadEl.addEventListener("wheel", (event) => {
  const bar = (event.target as Element).closest<HTMLElement>(".chips");
  if (!bar || event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
  if (!bar.hasAttribute(event.deltaY > 0 ? "data-after" : "data-before")) return;
  event.preventDefault();
  bar.scrollLeft += event.deltaY;
}, { passive: false });
window.addEventListener("resize", updateGenres);
window.addEventListener("scroll", updateHeader, { passive: true });

// On the profile page, the room takes the colour of whoever is being pointed at.
for (const type of ["pointerover", "focusin"] as const) {
  contentEl.addEventListener(type, (event) => {
    const tile = (event.target as Element).closest<HTMLElement>(".gate-tile[data-gel]");
    if (tile) shineGel(tile.dataset.gel as Gel);
  });
}

// Have the player ready by the time someone presses Play.
for (const type of ["pointerover", "focusin"] as const) {
  document.addEventListener(type, (event) => {
    if ((event.target as Element).closest?.("[data-play]")) void loadPlayer().catch(() => {});
  });
}

document.addEventListener(
  "load",
  (event) => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement)) return;
    img.classList.add("is-loaded");
    markArtSeen(img.currentSrc);
    if ("logo" in img.dataset) keepLogoReadable(img);
  },
  true,
);
document.addEventListener(
  "error",
  (event) => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement)) return;
    img.closest(".art")?.classList.add("art--failed");
    img.closest(".title-art")?.classList.remove("has-logo");
  },
  true,
);

window.addEventListener("offline", () => showToast("You’re offline"));
window.addEventListener("online", () => {
  if (homeError) actions["retry-home"]!(contentEl, contentEl);
  if (search.error) runSearch(search.query);
  showToast("Back online");
});
window.addEventListener("pagehide", () => {
  rememberPosition(router.route());
  try {
    sessionStorage.setItem(POSITIONS_KEY, JSON.stringify([...positions].slice(-MAX_POSITIONS)));
  } catch {
    // Reloading then starts at the top.
  }
});

/** A tab left open overnight gets today's catalog when it's looked at again. */
document.addEventListener("visibilitychange", () => {
  const stale = homeLoadedAt > 0 && Date.now() - homeLoadedAt > 60 * 60 * 1000;
  if (document.hidden || !stale || homeLoading) return;
  homeLoadedAt = Date.now();
  fetchHome()
    .then((home) => {
      setHome(home);
      if (page().name === "home" && !asking) {
        if (home.hero.length) hero.show(home.hero);
        refreshRows();
      }
    })
    .catch(() => {
      // The page keeps what it has.
    });
});

// The same list, history and profiles are shared by every open tab.
onStoreChange(() => {
  updateChrome();
  hero.refresh();
  syncButtons();
  touchRows();
  if (page().name === "my-list") renderPage();
});

watchScrollbar();
router.start();
// Reaching this point means the page and its scripts match again.
window.setTimeout(() => {
  try {
    sessionStorage.removeItem(RELOADED_KEY);
  } catch {
    // Then nothing was remembered either.
  }
}, 10_000);
