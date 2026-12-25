import type {
  HomeResponse,
  MediaType,
  SearchResponse,
  TitleDetail,
  TitleSummary,
} from "../shared/types";
import {
  fetchHome,
  fetchSearch,
  fetchTitle,
  inList,
  readList,
  summaryOf,
  toggleList,
} from "./api";
import { glowFor, keepLogoReadable, lightPage } from "./ambient";
import { createPlayer } from "./player";
import { createPreview } from "./preview";
import {
  emptyMarkup,
  escapeHtml,
  gridMarkup,
  heroMarkup,
  heroSlideMarkup,
  homeSkeletonMarkup,
  modalErrorMarkup,
  modalMarkup,
  rowMarkup,
  syncListButtons,
} from "./ui";

type View = "home" | "movies" | "tv" | "my-list" | "search";

interface SearchState {
  query: string;
  results: TitleSummary[];
  loading: boolean;
  error: string | null;
  source: "tmdb" | "demo" | null;
  notice: string | null;
}

interface ModalState {
  mediaType: MediaType;
  id: number;
  detail: TitleDetail | null;
  loading: boolean;
  error: string | null;
}

interface AppState {
  view: View;
  home: HomeResponse | null;
  homeLoading: boolean;
  homeError: string | null;
  heroIndex: number;
  genre: string | null;
  search: SearchState;
  modal: ModalState | null;
}

const state: AppState = {
  view: "home",
  home: null,
  homeLoading: false,
  homeError: null,
  heroIndex: 0,
  genre: null,
  search: { query: "", results: [], loading: false, error: null, source: null, notice: null },
  modal: null,
};

const heroEl = document.querySelector<HTMLElement>("#hero")!;
const contentEl = document.querySelector<HTMLElement>("#content")!;
const modalRoot = document.querySelector<HTMLElement>("#modal-root")!;
const playerRoot = document.querySelector<HTMLElement>("#player-root")!;
const player = createPlayer(playerRoot, syncLayers);
const preview = createPreview({
  find: findSummary,
  onClose: () => {
    if (listRowStale) syncListRow();
  },
});
const toastEl = document.querySelector<HTMLElement>("#toast")!;
const headerEl = document.querySelector<HTMLElement>("#site-header")!;
const mainEl = document.querySelector<HTMLElement>("#main")!;
const footerEl = document.querySelector<HTMLElement>(".site-footer")!;
const phone = window.matchMedia("(max-width: 720px)");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const navLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>(".main-nav a"));
const searchForm = document.querySelector<HTMLFormElement>("#search-form")!;
const searchInput = document.querySelector<HTMLInputElement>("#search-input")!;
const searchToggle = document.querySelector<HTMLButtonElement>("#search-toggle")!;
const listCountEl = document.querySelector<HTMLElement>("#list-count")!;

let heroHome: HomeResponse | null = null;
let heroSeq = 0;
let listRowStale = false;
let returnFocus: HTMLElement | null = null;
let toastTimer: number | undefined;
let searchTimer: number | undefined;
let searchAbort: AbortController | null = null;
let searchSeq = 0;
let modalSeq = 0;
let modalAbort: AbortController | null = null;

function setSearchOpen(open: boolean): void {
  searchForm.classList.toggle("is-open", open);
  searchToggle.setAttribute("aria-expanded", String(open));
}

/** Dialogs and the player cover the page: lock its scroll and keep focus out of it. */
function syncLayers(): void {
  const playing = player.isOpen();
  const covered = playing || Boolean(state.modal);
  document.body.classList.toggle("modal-open", covered);
  for (const el of [headerEl, mainEl, footerEl]) el.inert = covered;
  modalRoot.inert = playing;
}

function updateListCount(): void {
  const count = readList().length;
  listCountEl.textContent = String(count);
  listCountEl.hidden = count === 0;
}

function updateNav(): void {
  for (const link of navLinks) {
    const route = link.dataset.route ?? "";
    const active = route === state.view;
    link.classList.toggle("is-active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  document.body.dataset.view = state.view;
  updateHeader();
}

function updateHeader(): void {
  headerEl.classList.toggle("is-scrolled", window.scrollY > 24);
}

function showToast(message: string): void {
  toastEl.textContent = message;
  toastEl.classList.add("is-visible");
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove("is-visible"), 2600);
}

function parseRoute(): { view: View; query: string } {
  const path = location.pathname.replace(/\/+$/, "") || "/";
  if (path === "/movies") return { view: "movies", query: "" };
  if (path === "/tv" || path === "/tv-shows") return { view: "tv", query: "" };
  if (path === "/my-list") return { view: "my-list", query: "" };
  if (path === "/search") {
    return { view: "search", query: new URLSearchParams(location.search).get("q")?.trim() ?? "" };
  }
  return { view: "home", query: "" };
}

function navigate(view: View, query = "", replace = false): void {
  const path =
    view === "home"
      ? "/"
      : view === "search"
        ? query
          ? `/search?q=${encodeURIComponent(query)}`
          : "/search"
        : view === "movies"
          ? "/movies"
          : view === "tv"
            ? "/tv"
            : "/my-list";
  if (replace) history.replaceState({}, "", path);
  else history.pushState({}, "", path);
  applyRoute();
}

function applyRoute(): void {
  const route = parseRoute();
  preview.close();
  if (route.view !== state.view) state.genre = null;
  state.view = route.view;
  if (route.view === "search") {
    searchInput.value = route.query;
    setSearchOpen(true);
    if (route.query !== state.search.query) {
      state.search = {
        query: route.query,
        results: [],
        loading: Boolean(route.query),
        error: null,
        source: null,
        notice: null,
      };
      if (route.query) performSearch(route.query);
      else renderCurrentView();
    }
  } else {
    state.search.query = "";
    if (document.activeElement !== searchInput) setSearchOpen(false);
  }
  // Search suggests trending titles before anything is typed, so it needs the catalog too.
  if (route.view !== "my-list" && !state.home && !state.homeLoading && !state.homeError) loadHome();
  updateNav();
  renderCurrentView();
  window.scrollTo({ top: 0, behavior: "instant" });
}

function loadHome(): void {
  if (state.homeLoading) return;
  state.homeLoading = true;
  state.homeError = null;
  if (state.view !== "my-list") renderCurrentView();
  fetchHome()
    .then((home) => {
      state.home = home;
      state.homeLoading = false;
      state.heroIndex = 0;
      if (state.view !== "my-list") renderCurrentView();
    })
    .catch((error: unknown) => {
      state.homeLoading = false;
      state.homeError = error instanceof Error ? error.message : String(error);
      renderCurrentView();
    });
}

function performSearch(query: string): void {
  searchAbort?.abort();
  searchAbort = new AbortController();
  const seq = ++searchSeq;
  state.search = {
    query,
    results: state.search.results,
    loading: true,
    error: null,
    source: null,
    notice: null,
  };
  if (state.view === "search") renderCurrentView();
  fetchSearch(query, searchAbort.signal)
    .then((res: SearchResponse) => {
      if (seq !== searchSeq || state.view !== "search" || state.search.query !== query) return;
      state.search = {
        query,
        results: res.results,
        loading: false,
        error: null,
        source: res.source,
        notice: res.notice ?? null,
      };
      renderCurrentView();
    })
    .catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (seq !== searchSeq || state.view !== "search") return;
      state.search.loading = false;
      state.search.error = error instanceof Error ? error.message : String(error);
      renderCurrentView();
    });
}

function scheduleSearch(query: string): void {
  if (searchTimer) window.clearTimeout(searchTimer);
  if (!query) {
    searchAbort?.abort();
    searchSeq++;
    state.search = { query: "", results: [], loading: false, error: null, source: null, notice: null };
    if (state.view === "search") renderCurrentView();
    return;
  }
  state.search = {
    query,
    results: state.search.results,
    loading: true,
    error: null,
    source: null,
    notice: null,
  };
  if (state.view === "search") renderCurrentView();
  searchTimer = window.setTimeout(() => performSearch(query), 280);
}

function heroItems(): TitleSummary[] {
  return state.home?.hero ?? [];
}

/** Wait for an image to be paintable, but never hold up the slide for long. */
function imageReady(img: HTMLImageElement | null): Promise<unknown> {
  if (!img) return Promise.resolve();
  return Promise.race([
    img.decode().catch(() => {}),
    new Promise((resolve) => window.setTimeout(resolve, 1800)),
  ]);
}

/** Phones show the poster in the hero, larger screens the backdrop. */
function lightHero(item: TitleSummary): void {
  const { backdropPath, posterPath } = item;
  lightPage(phone.matches ? (posterPath ?? backdropPath) : (backdropPath ?? posterPath));
}

async function showHero(index: number): Promise<void> {
  const item = heroItems()[index];
  const slides = heroEl.querySelector<HTMLElement>(".hero-slides");
  if (!item || !slides) return;
  const seq = ++heroSeq;
  state.heroIndex = index;
  for (const pick of heroEl.querySelectorAll<HTMLElement>(".hero-pick")) {
    const active = Number(pick.dataset.index) === index;
    pick.classList.toggle("is-active", active);
    pick.setAttribute("aria-pressed", String(active));
  }

  const holder = document.createElement("div");
  holder.innerHTML = heroSlideMarkup(item);
  const slide = holder.firstElementChild as HTMLElement;
  const previous = Array.from(slides.children) as HTMLElement[];
  // The browser only picks a <picture> source once the slide is in the page.
  slide.classList.add("is-waiting");
  slide.inert = true;
  slides.append(slide);
  await imageReady(slide.querySelector<HTMLImageElement>(".hero-img"));
  if (seq !== heroSeq) {
    slide.remove();
    return;
  }
  slide.classList.remove("is-waiting");
  slide.inert = false;
  if (state.view === "home") lightHero(item);
  for (const old of previous) {
    old.inert = true;
    window.setTimeout(() => old.remove(), reducedMotion.matches ? 0 : 900);
  }
}

function mountHero(): void {
  heroEl.hidden = false;
  if (heroHome === state.home) {
    const item = heroItems()[state.heroIndex];
    if (item) lightHero(item);
    return;
  }
  heroHome = state.home;
  heroEl.innerHTML = heroMarkup(heroItems());
  void showHero(state.heroIndex);
}

/** Arrows only show when there is something to scroll to in that direction. */
function updateRowEdges(track: HTMLElement): void {
  const wrap = track.closest<HTMLElement>(".row-wrap");
  if (!wrap) return;
  wrap.toggleAttribute("data-at-start", track.scrollLeft < 8);
  wrap.toggleAttribute("data-at-end", track.scrollLeft + track.clientWidth > track.scrollWidth - 8);
}

function updateAllRowEdges(): void {
  for (const track of contentEl.querySelectorAll<HTMLElement>(".row-track")) updateRowEdges(track);
}

/** Refresh just the My List row, so other rows keep their scroll position. */
function syncListRow(): void {
  listRowStale = false;
  const rowsEl = contentEl.querySelector<HTMLElement>(".rows:not(.rows--loading)");
  if (state.view !== "home" || !rowsEl) return;
  const current = rowsEl.querySelector<HTMLElement>('[data-row-id="my-list"]');
  const items = readList();
  if (!items.length) {
    current?.remove();
    return;
  }
  const holder = document.createElement("div");
  holder.innerHTML = rowMarkup({ id: "my-list", title: "My List", items });
  const next = holder.firstElementChild as HTMLElement;
  if (current) current.replaceWith(next);
  else rowsEl.firstElementChild?.after(next);
  updateAllRowEdges();
}

function collectItems(): TitleSummary[] {
  if (!state.home) return [];
  const map = new Map<string, TitleSummary>();
  for (const row of state.home.rows) {
    for (const item of row.items) {
      map.set(`${item.mediaType}:${item.id}`, item);
    }
  }
  return [...map.values()];
}

function gridSkeleton(count = 18): string {
  return `<div class="grid">${'<div class="skeleton skeleton-card"></div>'.repeat(count)}</div>`;
}

function errorMarkup(title: string, message: string, retryAction: string): string {
  return emptyMarkup(
    title,
    message,
    `<button class="btn btn--primary" type="button" data-action="${retryAction}">Try again</button>`,
  );
}

function pageHead(title: string, sub: string | null, extra = ""): string {
  return `
    <div class="page-head">
      <h1>${escapeHtml(title)}</h1>
      ${sub ? `<p class="page-sub">${escapeHtml(sub)}</p>` : ""}
      ${extra}
    </div>`;
}

function noticeMarkup(notice: string | null): string {
  return notice ? `<p class="notice">${escapeHtml(notice)}</p>` : "";
}

/** The ten most common genres among `items`, as filter buttons. */
function genreFilterMarkup(items: TitleSummary[]): string {
  const counts = new Map<string, number>();
  for (const item of items) {
    for (const genre of item.genres ?? []) counts.set(genre, (counts.get(genre) ?? 0) + 1);
  }
  const genres = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([genre]) => genre);
  if (genres.length < 2) return "";
  const chip = (label: string, value: string): string =>
    `<button class="chip" type="button" data-action="filter-genre" data-genre="${escapeHtml(value)}" aria-pressed="${(state.genre ?? "") === value}">${escapeHtml(label)}</button>`;
  return `<div class="chips" role="group" aria-label="Filter by genre">${chip("All", "")}${genres.map((genre) => chip(genre, genre)).join("")}</div>`;
}

function browseItems(): TitleSummary[] {
  const mediaType: MediaType = state.view === "movies" ? "movie" : "tv";
  return collectItems()
    .filter((item) => item.mediaType === mediaType)
    .sort((a, b) => b.voteAverage - a.voteAverage || a.title.localeCompare(b.title));
}

function browseGrid(): string {
  const { genre } = state;
  return gridMarkup(browseItems().filter((item) => !genre || item.genres?.includes(genre)));
}

function noticeForHome(home: HomeResponse): string | null {
  if (home.notice) return home.notice;
  if (home.source === "demo") {
    return "Demo catalog — add a free TMDB API key (TMDB_READ_TOKEN or TMDB_API_KEY) to load live titles, posters, metadata and watch providers.";
  }
  return null;
}

function hideHero(): void {
  heroEl.hidden = true;
}

function renderHome(): void {
  const home = state.home;
  if (!home) {
    hideHero();
    lightPage(null);
    if (state.homeError) {
      contentEl.className = "content content--page";
      contentEl.innerHTML = errorMarkup("Couldn’t load the catalog", state.homeError, "retry-home");
    } else {
      contentEl.className = "content content--loading";
      contentEl.innerHTML = homeSkeletonMarkup();
    }
    return;
  }
  if (home.hero.length) mountHero();
  else hideHero();

  const watchlist = readList();
  let plainRows = 0;
  const rows = home.rows
    .map((row) => (row.id === "my-list" ? { ...row, items: watchlist } : row))
    .filter((row) => row.items.length > 0)
    .map((row) => {
      if (row.ranked || row.id === "my-list") return rowMarkup(row);
      // Alternate poster rows with landscape rows, when the row has landscape art.
      const wide = plainRows++ % 2 === 0 && row.items.every((item) => item.backdropPath);
      return rowMarkup(row, wide);
    });
  // The Worker drops empty rows, so the saved list usually has no slot of its own.
  if (watchlist.length && !home.rows.some((row) => row.id === "my-list")) {
    rows.splice(1, 0, rowMarkup({ id: "my-list", title: "My List", items: watchlist }));
  }
  contentEl.className = home.hero.length ? "content content--rows" : "content content--page";
  contentEl.innerHTML = `<div class="rows">${rows.join("")}</div>${noticeMarkup(noticeForHome(home))}`;
  updateAllRowEdges();
}

function searchMarkup(): string {
  const { query, results, loading, error, notice } = state.search;
  if (!query) {
    const trending = state.home?.rows.find((row) => row.ranked)?.items ?? [];
    const suggestions = trending.length
      ? `<h2 class="grid-title">Trending now</h2>${gridMarkup(trending)}`
      : state.homeLoading
        ? gridSkeleton()
        : "";
    return `${pageHead("Search", "Find films and TV shows by title, genre or keyword.")}${suggestions}`;
  }
  const count = `${results.length} result${results.length === 1 ? "" : "s"}`;
  const head = pageHead(`“${query}”`, loading ? "Searching…" : error ? null : count, noticeMarkup(notice));
  if (error) return `${head}${errorMarkup("Search didn’t go through", error, "retry-search")}`;
  if (loading) {
    return `${head}${results.length ? `<div class="is-stale">${gridMarkup(results)}</div>` : gridSkeleton()}`;
  }
  if (!results.length) {
    return `${head}${emptyMarkup(`No results for “${query}”`, "Try a different title, genre or keyword.")}`;
  }
  return `${head}${gridMarkup(results)}`;
}

function renderGridPage(): void {
  hideHero();
  contentEl.className = "content content--page";

  if (state.view === "search") {
    const first = state.search.results[0];
    lightPage(first?.backdropPath ?? first?.posterPath);
    contentEl.innerHTML = searchMarkup();
    return;
  }

  if (state.view === "my-list") {
    const list = readList();
    lightPage(list[0]?.backdropPath ?? list[0]?.posterPath);
    contentEl.innerHTML = list.length
      ? `${pageHead("My List", `${list.length} title${list.length === 1 ? "" : "s"} saved on this device.`)}${gridMarkup(list)}`
      : `${pageHead("My List", null)}${emptyMarkup("Nothing saved yet", "Add films and shows with the + button and they’ll wait for you here, in this browser.", `<button class="btn btn--primary" type="button" data-action="browse">Browse titles</button>`)}`;
    return;
  }

  const isMovie = state.view === "movies";
  const heading = isMovie ? "Movies" : "TV Shows";
  const sub = isMovie
    ? "Films from across the catalog, ranked by audience score."
    : "Series from across the catalog, ranked by audience score.";
  if (!state.home) {
    lightPage(null);
    contentEl.innerHTML = state.homeError
      ? `${pageHead(heading, null)}${errorMarkup("Couldn’t load the catalog", state.homeError, "retry-home")}`
      : `${pageHead(heading, sub)}${gridSkeleton()}`;
    return;
  }
  const items = browseItems();
  if (!items.length) {
    contentEl.innerHTML = `${pageHead(heading, null)}${emptyMarkup(`No ${isMovie ? "movies" : "TV shows"} found`, "The catalog is empty.")}`;
    return;
  }
  lightPage(items[0].backdropPath ?? items[0].posterPath);
  contentEl.innerHTML = `${pageHead(heading, sub, genreFilterMarkup(items))}<div id="browse-grid">${browseGrid()}</div>${noticeMarkup(noticeForHome(state.home))}`;
}

function renderCurrentView(): void {
  updateListCount();
  updateNav();
  if (state.view === "home") renderHome();
  else renderGridPage();
}

function findSummary(mediaType: MediaType, id: number): TitleSummary | null {
  const fromModal = state.modal?.detail;
  if (fromModal && fromModal.mediaType === mediaType && fromModal.id === id) return fromModal;
  for (const item of collectItems()) {
    if (item.mediaType === mediaType && item.id === id) return item;
  }
  for (const item of readList()) {
    if (item.mediaType === mediaType && item.id === id) return item;
  }
  for (const item of state.search.results) {
    if (item.mediaType === mediaType && item.id === id) return item;
  }
  return null;
}

/** Light the dialog from its own artwork, like the page behind it. */
function lightModal(item: TitleSummary): void {
  void glowFor(item.backdropPath ?? item.posterPath).then((glow) => {
    if (state.modal?.id !== item.id || state.modal.mediaType !== item.mediaType) return;
    modalRoot.querySelector<HTMLElement>(".modal")?.style.setProperty("--glow", glow);
  });
}

/** Fill in the loaded details without replaying the opening animation. */
function fillModal(detail: TitleDetail, animate: boolean): void {
  const markup = modalMarkup(detail, detail);
  const dialog = modalRoot.querySelector<HTMLElement>(".modal");
  if (animate || !dialog) {
    modalRoot.innerHTML = markup;
    modalRoot.querySelector<HTMLElement>(".modal")?.focus({ preventScroll: true });
  } else {
    const hadFocus = document.activeElement?.closest(".modal-hero-copy, .modal-body");
    const holder = document.createElement("div");
    holder.innerHTML = markup;
    const parts = [".modal-hero-copy", ".modal-body"];
    if (!modalRoot.querySelector(".modal-hero-img")) parts.unshift(".modal-hero-art");
    for (const part of parts) {
      const next = holder.querySelector(part);
      if (next) dialog.querySelector(part)?.replaceWith(next);
    }
    dialog.setAttribute("aria-busy", "false");
    if (hadFocus) dialog.focus({ preventScroll: true });
  }
  lightModal(detail);
}

function openModal(mediaType: MediaType, id: number, trigger: HTMLElement | null = null): void {
  const seq = ++modalSeq;
  modalAbort?.abort();
  modalAbort = new AbortController();
  const summary = findSummary(mediaType, id);
  const origin = trigger?.getBoundingClientRect();
  if (!state.modal) returnFocus = trigger?.closest<HTMLElement>(".preview") ? null : trigger;
  preview.close();
  state.modal = { mediaType, id, detail: null, loading: true, error: null };
  if (summary) {
    modalRoot.innerHTML = modalMarkup(summary, null);
    lightModal(summary);
  } else {
    modalRoot.innerHTML = "";
  }
  syncLayers();
  const dialog = modalRoot.querySelector<HTMLElement>(".modal");
  if (dialog && origin) {
    // Grow out of whatever was clicked.
    const box = dialog.getBoundingClientRect();
    dialog.style.transformOrigin = `${origin.left + origin.width / 2 - box.left}px ${origin.top + origin.height / 2 - box.top}px`;
  }
  dialog?.focus({ preventScroll: true });
  fetchTitle(mediaType, id, modalAbort.signal)
    .then((detail) => {
      if (seq !== modalSeq) return;
      state.modal = { mediaType, id, detail, loading: false, error: null };
      fillModal(detail, !summary);
    })
    .catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (seq !== modalSeq) return;
      const message = error instanceof Error ? error.message : String(error);
      state.modal = { mediaType, id, detail: null, loading: false, error: message };
      modalRoot.innerHTML = modalErrorMarkup(message);
      modalRoot.querySelector<HTMLElement>(".modal")?.focus({ preventScroll: true });
    });
}

function closeModal(): void {
  if (!state.modal) return;
  modalSeq++;
  modalAbort?.abort();
  modalAbort = null;
  state.modal = null;
  modalRoot.innerHTML = "";
  syncLayers();
  if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  returnFocus = null;
}

function handleListToggle(button: HTMLElement): void {
  const mediaType = button.dataset.mediaType as MediaType;
  const id = Number(button.dataset.titleId);
  const item = findSummary(mediaType, id);
  if (!item) return;
  const added = toggleList(summaryOf(item));
  syncListButtons(mediaType, id, added);
  showToast(added ? "Added to My List" : "Removed from My List");
  updateListCount();
  if (state.view === "my-list") {
    preview.close();
    renderCurrentView();
  } else if (preview.isOpen()) {
    // Adding or removing the row would move the card out from under its preview.
    listRowStale = true;
  } else {
    syncListRow();
  }
}

function handleAction(target: Element): boolean {
  const actionEl = target.closest<HTMLElement>("[data-action]");
  if (!actionEl) return false;
  const action = actionEl.dataset.action;
  if (action === "scroll-row") {
    const direction = Number(actionEl.dataset.direction ?? "1");
    const track = actionEl.closest(".row-wrap")?.querySelector<HTMLElement>(".row-track");
    if (track) track.scrollBy({ left: direction * track.clientWidth * 0.85, behavior: "smooth" });
    return true;
  }
  if (action === "hero-pick") {
    void showHero(Number(actionEl.dataset.index ?? "0"));
    return true;
  }
  if (action === "filter-genre") {
    state.genre = actionEl.dataset.genre || null;
    for (const chip of contentEl.querySelectorAll<HTMLElement>(".chip")) {
      chip.setAttribute("aria-pressed", String(chip === actionEl));
    }
    const grid = contentEl.querySelector<HTMLElement>("#browse-grid");
    if (grid) grid.innerHTML = browseGrid();
    return true;
  }
  if (action === "browse") {
    navigate("home");
    return true;
  }
  if (action === "close-modal") {
    closeModal();
    return true;
  }
  if (action === "modal-backdrop") {
    if (target === actionEl) closeModal();
    return true;
  }
  if (action === "retry-modal") {
    if (state.modal) openModal(state.modal.mediaType, state.modal.id);
    return true;
  }
  if (action === "play-title") {
    const mediaType = actionEl.dataset.mediaType;
    const id = Number(actionEl.dataset.titleId);
    if ((mediaType === "movie" || mediaType === "tv") && Number.isFinite(id)) {
      const runtimeRaw = Number(actionEl.dataset.runtime ?? "");
      const seasonRaw = Number(actionEl.dataset.season ?? "1");
      const episodeRaw = Number(actionEl.dataset.episode ?? "1");
      const summary = findSummary(mediaType, id);
      preview.close();
      player.open({
        art: summary?.backdropPath ?? null,
        mediaType,
        id,
        title: actionEl.dataset.title ?? "Untitled",
        year: actionEl.dataset.year || null,
        runtime:
          Number.isFinite(runtimeRaw) && runtimeRaw > 0 ? runtimeRaw : null,
        season:
          mediaType === "tv" && Number.isFinite(seasonRaw) ? seasonRaw : null,
        episode:
          mediaType === "tv" && Number.isFinite(episodeRaw) ? episodeRaw : null,
      });
    }
    return true;
  }
  if (action === "toggle-list") {
    handleListToggle(actionEl);
    return true;
  }
  if (action === "retry-home") {
    state.homeError = null;
    loadHome();
    return true;
  }
  if (action === "retry-search") {
    if (state.search.query) performSearch(state.search.query);
    return true;
  }
  return false;
}

document.addEventListener("click", (event) => {
  const target = event.target as Element;
  if (!(target instanceof Element)) return;

  const navLink = target.closest<HTMLAnchorElement>(".brand, .main-nav a");
  if (navLink) {
    const href = navLink.getAttribute("href");
    if (href) {
      event.preventDefault();
      if (player.isOpen()) player.close();
      if (state.modal) closeModal();
      setSearchOpen(false);
      if (document.activeElement === searchInput) searchInput.blur();
      navigate(hrefToView(href) ?? "home", "");
      return;
    }
  }

  if (target.closest(".modal-backdrop")) {
    if (handleAction(target)) return;
    return;
  }

  if (handleAction(target)) return;

  const trigger = target.closest<HTMLElement>("[data-title-id][data-media-type]");
  if (trigger) {
    const mediaType = trigger.dataset.mediaType;
    const id = Number(trigger.dataset.titleId);
    if ((mediaType === "movie" || mediaType === "tv") && Number.isFinite(id)) {
      openModal(mediaType, id, trigger);
    }
  }
});

function hrefToView(href: string): View | null {
  if (href === "/" || href === "") return "home";
  if (href.startsWith("/movies")) return "movies";
  if (href.startsWith("/tv")) return "tv";
  if (href.startsWith("/my-list")) return "my-list";
  if (href.startsWith("/search")) return "search";
  return null;
}

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (player.isOpen()) {
      player.close();
      return;
    }
    if (state.modal) {
      closeModal();
      return;
    }
    if (preview.isOpen()) {
      preview.close();
      return;
    }
    if (document.activeElement === searchInput) {
      if (searchInput.value) {
        searchInput.value = "";
        scheduleSearch("");
        if (state.view === "search") history.replaceState({}, "", "/search");
      } else {
        setSearchOpen(false);
        searchInput.blur();
        if (state.view === "search") navigate("home");
      }
    }
    return;
  }
  if ((event.key === "Enter" || event.key === " ") && document.activeElement) {
    const active = document.activeElement as HTMLElement;
    if (active.classList.contains("card") && active.dataset.titleId) {
      event.preventDefault();
      const mediaType = active.dataset.mediaType;
      const id = Number(active.dataset.titleId);
      if ((mediaType === "movie" || mediaType === "tv") && Number.isFinite(id)) {
        openModal(mediaType, id, active);
      }
    }
  }
});

searchToggle.addEventListener("click", () => {
  const open = !searchForm.classList.contains("is-open");
  setSearchOpen(open);
  if (open) {
    searchInput.focus();
  } else {
    searchInput.blur();
  }
});

searchInput.addEventListener("input", () => {
  const q = searchInput.value.trim();
  if (state.view !== "search") {
    state.view = "search";
    history.replaceState({}, "", q ? `/search?q=${encodeURIComponent(q)}` : "/search");
    updateNav();
  } else {
    history.replaceState({}, "", q ? `/search?q=${encodeURIComponent(q)}` : "/search");
  }
  scheduleSearch(q);
});

searchInput.addEventListener("focus", () => setSearchOpen(true));
searchInput.addEventListener("blur", () => {
  if (document.activeElement !== searchInput && !searchInput.value.trim() && state.view !== "search") {
    setSearchOpen(false);
  }
});

searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const q = searchInput.value.trim();
  if (searchTimer) window.clearTimeout(searchTimer);
  if (state.view !== "search") {
    state.view = "search";
    history.replaceState({}, "", q ? `/search?q=${encodeURIComponent(q)}` : "/search");
    updateNav();
  }
  if (q) performSearch(q);
  else {
    state.search = { query: "", results: [], loading: false, error: null, source: null, notice: null };
    renderCurrentView();
  }
  searchInput.blur();
});

// The progress bar under the active thumbnail is the timer. CSS pauses it while
// the hero is hovered or focused, or while something covers the page.
heroEl.addEventListener("animationend", (event) => {
  if (event.animationName !== "hero-progress" || reducedMotion.matches) return;
  const count = heroItems().length;
  if (state.view === "home" && count > 1) void showHero((state.heroIndex + 1) % count);
});

contentEl.addEventListener(
  "scroll",
  (event) => {
    const track = event.target;
    if (track instanceof HTMLElement && track.classList.contains("row-track")) updateRowEdges(track);
  },
  { capture: true, passive: true },
);
window.addEventListener("resize", updateAllRowEdges);

window.addEventListener("scroll", updateHeader, { passive: true });
window.addEventListener("popstate", () => {
  if (state.modal) closeModal();
  applyRoute();
});

document.addEventListener(
  "error",
  (event) => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement)) return;
    const art = img.closest<HTMLElement>(".art");
    if (art) art.classList.add("art--failed");
    img.closest(".title-art")?.classList.remove("has-logo");
    const providerLogo = img.closest<HTMLElement>(".provider-logo");
    if (providerLogo) providerLogo.classList.add("img-failed");
  },
  true,
);

document.addEventListener(
  "load",
  (event) => {
    const img = event.target;
    if (img instanceof HTMLImageElement && "logo" in img.dataset) keepLogoReadable(img);
  },
  true,
);

// Initial boot.
updateListCount();
applyRoute();
