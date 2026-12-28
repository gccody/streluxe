import { installRemote } from "./tv";
import type { MediaType, TitleSummary } from "../../shared/types";
import { keepLogoReadable, lightPage, NEUTRAL, shine } from "./ambient";
import { explain, fetchHome, fetchSearch, isAbort, loadedTitle } from "../core/api";
import { createRoot } from "react-dom/client";
import { App, type AppProps } from "./App";
import { typeNames } from "../components/Page";
import { pageView } from "./pageView";
import type { SearchState } from "../pages/Search";
import { Icon } from "../components/Title";
import { renderInto } from "../components/render";
import {
  currentHome,
  findRow,
  findTitle,
  newReleases,
  remember,
  setHome,
  surprise,
  topTen,
} from "../core/catalog";
import { createDialog } from "../overlays/dialog";

import { moveFocus } from "./keyboard";
import type { Player } from "../player/player";
import { syncNow, unlock, viewer } from "../core/account";
import { openProfileEditor, openShortcuts } from "../overlays/popups";
import { createPreview } from "../overlays/preview";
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
} from "../core/router";
import {
  activeProfile,
  clearData, continueWatching,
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
  toggleList,
  type Gel,
  type Rating,
} from "../core/store";
import { closeTrailer, openTrailer } from "../overlays/trailer";
import { transition } from "./transition";
import { episodeCode, markArtSeen } from "../components/ui";

const find = <T extends HTMLElement = HTMLElement>(selector: string): T =>
  document.querySelector<T>(selector)!;

const appEl = find("#app");
renderInto(appEl, <App layout="grid" />);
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

const dialog = createDialog(dialogRoot, { onSettled: updateTitle });
const preview = createPreview(mainEl, {
  onClose: () => {
    if (rowsStale) {
      rowsStale = false;
      commitPage();
    }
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
  playerLoading ??= import("../player/player").then(({ createPlayer }) => {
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
const waitingPlayer = (
  <div
    className="player-wait"
    role="dialog"
    aria-modal="true"
    aria-label="Player"
    aria-busy="true"
    tabIndex={-1}
  >
    <button className="control" type="button" data-action="leave-player" aria-label="Back" title="Back">
      <Icon name="back" />
    </button>
    <div className="spinner" aria-hidden="true"></div>
  </div>
);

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
  const probe = document.createElement("div");
  probe.className = "scrollbar-probe";
  probe.setAttribute("aria-hidden", "true");
  document.body.append(probe);
  new ResizeObserver(([entry]) => {
    const width = probe.offsetWidth - entry!.contentRect.width;
    document.documentElement.style.setProperty("--scrollbar", `${width}px`);
  }).observe(probe);
}

const toast = createRoot(toastEl);
let toastTimer: number | undefined;
function showToast(message: string, action?: { label: string; run: () => void }): void {
  const hide = () => toastEl.classList.remove("is-visible");
  toast.render(
    <>
      <span>{message}</span>
      {action && (
        <button
          type="button"
          onClick={() => {
            hide();
            action.run();
          }}
        >
          {action.label}
        </button>
      )}
    </>,
  );
  toastEl.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(hide, action ? 6000 : 2800);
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

function pageTitle(current: Page): string {
  switch (current.name) {
    case "browse":
      return current.genre
        ? `${current.genre} ${typeNames[current.mediaType]}`
        : typeNames[current.mediaType];
    case "new":
      return "New & Popular";
    case "library":
      return current.kind === "person" ? "Filmography" : "Collection";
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

function refreshRows() {
  rowsStale = false;
  if (contentEl.querySelector(".rows:not(.rows--loading)")) commitPage();
}

/** Changing a row while its card is previewed would pull the card out from under the mouse. */
function touchRows(): void {
  if (preview.isOpen()) rowsStale = true;
  else refreshRows();
}

// ---------- Pages ----------

const artOf = (item: TitleSummary | undefined): string | null =>
  item?.backdropPath ?? item?.posterPath ?? null;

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

function commitPage(): AppProps {
  const current: Page = asking ? { name: "profiles" } : page();
  const active = current.name === "browse" ? (current.mediaType === "movie" ? "movies" : "tv") : current.name;
  document.body.dataset.page = current.name;
  const view = pageView(current, { managing, homeError, homeLoading, search });
  renderInto(appEl, <App {...view} active={active} />);
  return view;
}

function renderPage(): void {
  preview.close();
  feedLight.disconnect();
  const scrolled = subheadEl.querySelector(".chips")?.scrollLeft ?? 0;
  const view = commitPage();
  if (view.subhead) settleGenres(scrolled);
  if (view.featured?.length) return;
  const current = page();
  if (asking || current.name === "profiles" || current.name === "settings") {
    shineGel(activeProfile().gel);
  } else if (current.name === "new") {
    lightPage(artOf((current.tab === "top" ? topTen() : newReleases())[0]));
    for (const entry of contentEl.querySelectorAll(".feed-item")) feedLight.observe(entry);
  } else if (current.name === "search") lightPage(artOf(search.results[0]));
  else lightPage(artOf(firstCardTitle()));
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
      search = { ...search, people: response.people, results: response.results, loading: false, notice: response.notice ?? null };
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
  const change: typeof transition = arrival === "load" ? (_kind, update) => update() : transition;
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
      change(
        "play",
        () => {
          preview.close();
          start(ready);
        },
        { from, to: () => ready.art() },
      );
    } else {
      preview.close();
      renderInto(playerRoot, waitingPlayer);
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
    renderInto(playerRoot, null);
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
    change(
      wasOpen ? "swap" : "open",
      () => {
        const animate = !wasOpen && arrival !== "load" && !document.startViewTransition;
        closePlayer();
        preview.close();
        syncLayers(true);
        dialog.show(overlay.mediaType, overlay.id, { animate });
      },
      { from, to: () => dialog.art() },
    );
    return;
  }

  if (!wasPlaying && !wasOpen) return;
  const back = trigger;
  trigger = null;
  change(
    "close",
    () => {
      closePlayer();
      dialog.hide();
      syncLayers();
      refreshRows();
      if (arrival !== "push") (homeFor(back) ?? contentEl).focus({ preventScroll: true });
    },
    {
      // The artwork only travels when it's in sight and there is a card to go back to.
      from: back && !wasPlaying && !dialogRoot.firstElementChild?.scrollTop ? dialog.art() : null,
      to: () => artIn(homeFor(back)),
    },
  );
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
        pendingPosition =
          positions.get(route.key) ?? (arrival === "pop" ? { y: 0, rows: {}, link: null } : null);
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
  touchRows();
  if (page().name === "my-list" || page().name === "new") renderPage();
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

async function openProfile(id: string) {
  if (viewer?.kids) {
    const field = document.querySelector<HTMLInputElement>("#parent-pin");
    const pin = viewer.kids===id ? "" : field?.value ?? "";
    if (field) field.value = "";
    try { await unlock(id,pin); } catch (error) { return showToast((error as Error).message); }
  }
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

const actions: Record<string, (element: HTMLElement, target: Element) => void> = {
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
  handoff: async () => {
    try {
      await syncNow();
      const last = continueWatching()[0];
      if (last) router.go(watchPath(last.item.mediaType,last.item.id,last.season,last.episode));
      else showToast("Nothing to resume yet.");
    } catch { showToast("Couldn’t check other devices."); }
  },
  "play-something": () => {
    const item = surprise();
    if (item) router.go(watchPath(item.mediaType,item.id,1,1));
    else showToast("Nothing new to play yet.");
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
  "add-profile": () => openProfileEditor(null, (saved) => redraw(`[data-profile="${saved?.id}"]`)),
  "edit-profile": (element) => {
    const profile = profiles().find((entry) => entry.id === element.dataset.profile);
    if (profile) {
      openProfileEditor(profile, () => redraw(`[data-profile="${profile.id}"]`));
    }
  },
  "clear-data": (element) => {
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
document.addEventListener(
  "pointerdown",
  (event) => {
    pressed = event.target;
  },
  true,
);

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

subheadEl.addEventListener("scroll", updateGenres, { capture: true, passive: true });
// A plain mouse wheel has no other way to reach the genres at the end of the bar.
subheadEl.addEventListener(
  "wheel",
  (event) => {
    const bar = (event.target as Element).closest<HTMLElement>(".chips");
    if (!bar || event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    if (!bar.hasAttribute(event.deltaY > 0 ? "data-after" : "data-before")) return;
    event.preventDefault();
    bar.scrollLeft += event.deltaY;
  },
  { passive: false },
);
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
        renderPage();
      }
    })
    .catch(() => {
      // The page keeps what it has.
    });
});

// The same list, history and profiles are shared by every open tab.
onStoreChange(() => {
  if (preview.isOpen()) rowsStale = true;
  else commitPage();
});

watchScrollbar();
installRemote(() => router.back());
router.start();
// Reaching this point means the page and its scripts match again.
window.setTimeout(() => {
  try {
    sessionStorage.removeItem(RELOADED_KEY);
  } catch {
    // Then nothing was remembered either.
  }
}, 10_000);
