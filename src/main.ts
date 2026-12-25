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
import { createPlayer } from "./player";
import {
  cardMarkup,
  escapeHtml,
  gridMarkup,
  heroMarkup,
  homeSkeletonMarkup,
  icons,
  modalErrorMarkup,
  modalLoadingMarkup,
  modalMarkup,
  rowMarkup,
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
  search: SearchState;
  modal: ModalState | null;
}

const state: AppState = {
  view: "home",
  home: null,
  homeLoading: false,
  homeError: null,
  heroIndex: 0,
  search: { query: "", results: [], loading: false, error: null, source: null, notice: null },
  modal: null,
};

const heroEl = document.querySelector<HTMLElement>("#hero")!;
const contentEl = document.querySelector<HTMLElement>("#content")!;
const modalRoot = document.querySelector<HTMLElement>("#modal-root")!;
const playerRoot = document.querySelector<HTMLElement>("#player-root")!;
const player = createPlayer(playerRoot);
const toastEl = document.querySelector<HTMLElement>("#toast")!;
const headerEl = document.querySelector<HTMLElement>("#site-header")!;
const navLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>(".main-nav a"));
const searchForm = document.querySelector<HTMLFormElement>("#search-form")!;
const searchInput = document.querySelector<HTMLInputElement>("#search-input")!;
const searchToggle = document.querySelector<HTMLButtonElement>("#search-toggle")!;
const listCountEl = document.querySelector<HTMLElement>("#list-count")!;

let heroTimer: number | undefined;
let heroPaused = false;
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

function updateListCount(): void {
  const count = readList().length;
  listCountEl.textContent = String(count);
  listCountEl.hidden = count === 0;
}

function updateNav(): void {
  for (const link of navLinks) {
    const route = link.dataset.route ?? "";
    const active =
      route === state.view || (route === "tv" && state.view === "tv");
    link.classList.toggle("is-active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  document.body.dataset.view = state.view;
  updateHeader();
}

function updateHeader(): void {
  const solid = state.view !== "home" || window.scrollY > 24;
  headerEl.classList.toggle("is-scrolled", solid);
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
    if (route.view === "home" || route.view === "movies" || route.view === "tv") {
      if (!state.home && !state.homeLoading && !state.homeError) loadHome();
    }
  }
  updateNav();
  renderCurrentView();
  window.scrollTo({ top: 0, behavior: "auto" });
}

function loadHome(): void {
  if (state.homeLoading) return;
  state.homeLoading = true;
  state.homeError = null;
  if (state.view === "home" || state.view === "movies" || state.view === "tv") {
    renderCurrentView();
  }
  fetchHome()
    .then((home) => {
      state.home = home;
      state.homeLoading = false;
      state.heroIndex = 0;
      if (state.view === "home" || state.view === "movies" || state.view === "tv") {
        renderCurrentView();
      }
      startHeroTimer();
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
    results: [],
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
    results: [],
    loading: true,
    error: null,
    source: null,
    notice: null,
  };
  if (state.view === "search") renderCurrentView();
  searchTimer = window.setTimeout(() => performSearch(query), 280);
}

function clearHeroTimer(): void {
  if (heroTimer) {
    window.clearInterval(heroTimer);
    heroTimer = undefined;
  }
}

function startHeroTimer(): void {
  clearHeroTimer();
  const hero = state.home?.hero ?? [];
  const multi = state.view === "home" && hero.length > 1;
  if (multi) {
    heroTimer = window.setInterval(() => {
      if (heroPaused || state.view !== "home" || !state.home) return;
      state.heroIndex = (state.heroIndex + 1) % state.home.hero.length;
      renderHeroOnly();
    }, 9000);
  }
  if (state.view !== "home") clearHeroTimer();
}

function renderHeroOnly(): void {
  const home = state.home;
  if (!home || !home.hero.length) return;
  heroEl.innerHTML = heroMarkup(home.hero, state.heroIndex, home.source === "demo");
  heroEl.hidden = false;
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

function gridSkeleton(count = 12): string {
  return `<div class="grid">${'<div class="skeleton-card skeleton-card--grid"></div>'.repeat(count)}</div>`;
}

function errorMarkup(message: string, retryAction = "retry-home"): string {
  return `<div class="empty-state"><div class="empty-icon">${icons.info}</div><h2>Couldn’t load the catalog</h2><p>${escapeHtml(message)}</p><button class="btn btn--primary" type="button" data-action="${retryAction}">Try again</button></div>`;
}

function pageHead(kicker: string, title: string, sub: string | null, notice?: string | null): string {
  return `
    <div class="page-head">
      <p class="page-kicker">${escapeHtml(kicker)}</p>
      <h1>${escapeHtml(title)}</h1>
      ${sub ? `<p class="page-sub">${escapeHtml(sub)}</p>` : ""}
      ${notice ? `<div class="notice">${escapeHtml(notice)}</div>` : ""}
    </div>`;
}

function noticeForHome(home: HomeResponse): string | null {
  if (home.notice) return home.notice;
  if (home.source === "demo") {
    return "Demo catalog — add a free TMDB API key (TMDB_READ_TOKEN or TMDB_API_KEY) to load live titles, posters, metadata and watch providers.";
  }
  return null;
}

function renderHome(): void {
  clearHeroTimer();
  if (state.homeLoading && !state.home) {
    heroEl.hidden = true;
    heroEl.innerHTML = "";
    contentEl.className = "content content--loading";
    contentEl.innerHTML = homeSkeletonMarkup();
    return;
  }
  if (state.homeError && !state.home) {
    heroEl.hidden = true;
    heroEl.innerHTML = "";
    contentEl.className = "content content--page";
    contentEl.innerHTML = `<div class="page-head"><h1>Home</h1></div>${errorMarkup(state.homeError)}`;
    return;
  }
  const home = state.home;
  if (!home) {
    heroEl.hidden = true;
    contentEl.className = "content content--page";
    contentEl.innerHTML = "";
    return;
  }
  if (home.hero.length) {
    heroEl.hidden = false;
    if (state.heroIndex >= home.hero.length) state.heroIndex = 0;
    renderHeroOnly();
  } else {
    heroEl.hidden = true;
    heroEl.innerHTML = "";
  }

  const watchlist = readList();
  const rows = home.rows
    .map((row) => (row.id === "my-list" ? { ...row, items: watchlist } : row))
    .filter((row) => row.id !== "my-list" || row.items.length > 0);
  const notice = noticeForHome(home);
  const noticeHtml = notice ? `<div class="notice-wrap"><div class="notice">${escapeHtml(notice)}</div></div>` : "";
  contentEl.className = home.hero.length ? "content content--rows" : "content content--page";
  contentEl.innerHTML = `${noticeHtml}<div class="rows">${rows.map((row) => rowMarkup(row)).join("")}</div>`;
  startHeroTimer();
}

function renderGridPage(): void {
  clearHeroTimer();
  heroEl.hidden = true;
  heroEl.innerHTML = "";
  contentEl.className = "content content--page";

  if (state.view === "search") {
    const q = state.search.query;
    if (!q) {
      contentEl.innerHTML = `${pageHead("Search", "Search Streluxe", "Find films and TV shows by title, genre or keyword.")}${gridMarkup([], "Start typing to search", "Search the catalog by title, genre or keyword.")}`;
      return;
    }
    const notice = state.search.notice;
    const sub = state.search.loading
      ? "Searching…"
      : state.search.error
        ? "Search failed"
        : `${state.search.results.length} result${state.search.results.length === 1 ? "" : "s"}`;
    const head = pageHead("Search results", `“${q}”`, sub, notice);
    if (state.search.loading) {
      contentEl.innerHTML = `${head}${gridSkeleton(10)}`;
    } else if (state.search.error) {
      contentEl.innerHTML = `${head}${errorMarkup(state.search.error, "retry-search")}`;
    } else if (!state.search.results.length) {
      contentEl.innerHTML = `${head}${gridMarkup([], `No results for “${q}”`, "Try a different title, genre or keyword.")}`;
    } else {
      contentEl.innerHTML = `${head}${gridMarkup(state.search.results, "", "")}`;
    }
    return;
  }

  if (state.view === "my-list") {
    const list = readList();
    const sub = list.length
      ? `${list.length} title${list.length === 1 ? "" : "s"} saved on this device.`
      : "Titles you add are saved in this browser.";
    const body = list.length
      ? gridMarkup(list, "", "")
      : gridMarkup([], "Your list is empty", "Select a title and choose “Add to My List” to keep it here.");
    contentEl.innerHTML = `${pageHead("Your library", "My List", sub)}${body}`;
    return;
  }

  const isMovie = state.view === "movies";
  const heading = isMovie ? "Movies" : "TV Shows";
  const sub = isMovie
    ? "Films from across the catalog, ranked by audience score."
    : "Series from across the catalog, ranked by audience score.";
  const head = pageHead("Browse", heading, sub);
  if (!state.home) {
    if (state.homeError) {
      contentEl.innerHTML = `${head}${errorMarkup(state.homeError)}`;
    } else {
      contentEl.innerHTML = `${head}${gridSkeleton(12)}`;
      if (!state.homeLoading) loadHome();
    }
    return;
  }
  const items = collectItems()
    .filter((item) => item.mediaType === (isMovie ? "movie" : "tv"))
    .sort((a, b) => b.voteAverage - a.voteAverage || a.title.localeCompare(b.title));
  const notice = state.home.notice ?? (state.home.source === "demo" ? "Demo catalog — add a TMDB key for live titles." : null);
  contentEl.innerHTML = `${pageHead("Browse", heading, sub, notice)}${gridMarkup(items, `No ${heading.toLowerCase()} found`, "The catalog is empty.")}`;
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

function openModal(mediaType: MediaType, id: number): void {
  const seq = ++modalSeq;
  modalAbort?.abort();
  modalAbort = new AbortController();
  const summary = findSummary(mediaType, id);
  state.modal = { mediaType, id, detail: null, loading: true, error: null };
  modalRoot.innerHTML = modalLoadingMarkup(summary);
  document.body.classList.add("modal-open");
  fetchTitle(mediaType, id, modalAbort.signal)
    .then((detail) => {
      if (seq !== modalSeq) return;
      state.modal = { mediaType, id, detail, loading: false, error: null };
      modalRoot.innerHTML = modalMarkup(detail);
    })
    .catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (seq !== modalSeq) return;
      const message = error instanceof Error ? error.message : String(error);
      state.modal = { mediaType, id, detail: null, loading: false, error: message };
      modalRoot.innerHTML = modalErrorMarkup(message);
    });
}

function closeModal(): void {
  if (!state.modal) return;
  modalSeq++;
  modalAbort?.abort();
  modalAbort = null;
  state.modal = null;
  modalRoot.innerHTML = "";
  document.body.classList.remove("modal-open");
  if (player.isOpen()) document.body.classList.add("modal-open");
  renderCurrentView();
}

function handleModalToggle(button: HTMLElement): void {
  const detail = state.modal?.detail;
  const mediaType = button.dataset.mediaType as MediaType | undefined;
  const id = Number(button.dataset.titleId);
  const item = detail ?? findSummary(mediaType ?? "movie", id);
  if (!item || (mediaType && mediaType !== item.mediaType)) return;
  const added = toggleList(summaryOf(item));
  const label = added ? "In My List" : "Add to My List";
  button.innerHTML = `${added ? icons.check : icons.plus}<span>${label}</span>`;
  button.setAttribute("aria-pressed", String(added));
  showToast(added ? "Added to My List" : "Removed from My List");
  updateListCount();
  renderCurrentView();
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
  if (action === "hero-dot") {
    const index = Number(actionEl.dataset.index ?? "0");
    state.heroIndex = index;
    renderHeroOnly();
    startHeroTimer();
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
      player.open({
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
    handleModalToggle(actionEl);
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
  if (trigger && !trigger.closest(".modal")) {
    const mediaType = trigger.dataset.mediaType;
    const id = Number(trigger.dataset.titleId);
    if ((mediaType === "movie" || mediaType === "tv") && Number.isFinite(id)) {
      openModal(mediaType, id);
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
        openModal(mediaType, id);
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

heroEl.addEventListener("mouseenter", () => {
  heroPaused = true;
});
heroEl.addEventListener("mouseleave", () => {
  heroPaused = false;
});
heroEl.addEventListener("focusin", () => {
  heroPaused = true;
});
heroEl.addEventListener("focusout", () => {
  heroPaused = false;
});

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
    const providerLogo = img.closest<HTMLElement>(".provider-logo");
    if (providerLogo) providerLogo.classList.add("img-failed");
  },
  true,
);

// Initial boot.
updateListCount();
applyRoute();
