import type { MediaType } from "../../shared/types";

/**
 * URLs. A route is a page, optionally with an overlay (the title dialog or the
 * player) on top of it, so every title and episode has its own address and the
 * browser's Back button closes whatever was opened last.
 */

export type SortId = "suggested" | "rating" | "newest" | "az";
export type TypeFilter = "all" | MediaType;
export type FeedTab = "releases" | "top" | "upcoming";

export type Page =
  | { name: "home" }
  | { name: "library"; kind: "collection" | "person"; id: number }
  | { name: "browse"; mediaType: MediaType; genre: string | null; sort: SortId }
  | { name: "new"; tab: FeedTab }
  | { name: "row"; id: string }
  | { name: "my-list"; filter: TypeFilter; sort: SortId }
  | { name: "search"; query: string; filter: TypeFilter }
  | { name: "profiles" }
  | { name: "settings" }
  | { name: "not-found" };

export type Overlay =
  | { name: "title"; mediaType: MediaType; id: number }
  | {
      name: "watch";
      mediaType: MediaType;
      id: number;
      season: number | null;
      episode: number | null;
    };

export interface Route {
  /** Names this visit to the page, to find its scroll position again. */
  key: string;
  /** The page's own path, without any overlay. */
  path: string;
  page: Page;
  overlay: Overlay | null;
}

const SORTS: SortId[] = ["suggested", "rating", "newest", "az"];

function sortFrom(params: URLSearchParams): SortId {
  const value = params.get("sort") as SortId | null;
  return value && SORTS.includes(value) ? value : "suggested";
}

function filterFrom(params: URLSearchParams): TypeFilter {
  const value = params.get("type");
  return value === "movie" || value === "tv" ? value : "all";
}

function split(url: string): { path: string; params: URLSearchParams } {
  const [path = "/", query = ""] = url.split("#")[0]!.split("?");
  return { path: path.replace(/\/+$/, "") || "/", params: new URLSearchParams(query) };
}

export function parsePage(url: string): Page {
  const { path, params } = split(url);
  switch (path) {
    case "/":
      return { name: "home" };
    case "/movies":
    case "/tv":
    case "/tv-shows":
      return {
        name: "browse",
        mediaType: path === "/movies" ? "movie" : "tv",
        genre: params.get("genre")?.trim() || null,
        sort: sortFrom(params),
      };
    case "/new":
      return { name: "new", tab: params.get("tab") === "upcoming" ? "upcoming" : params.get("tab") === "top" ? "top" : "releases" };
    case "/my-list":
      return { name: "my-list", filter: filterFrom(params), sort: sortFrom(params) };
    case "/search":
      return { name: "search", query: params.get("q")?.trim() ?? "", filter: filterFrom(params) };
    case "/profiles":
      return { name: "profiles" };
    case "/settings":
      return { name: "settings" };
  }
  const library = /^\/(person|collection)\/(\d+)$/.exec(path);
  if (library) return { name: "library", kind: library[1] as "collection" | "person", id: Number(library[2]) };
  const row = /^\/browse\/([\w-]+)$/.exec(path);
  if (row) return { name: "row", id: row[1]! };
  return { name: "not-found" };
}

export function parseOverlay(url: string): Overlay | null {
  const { path } = split(url);
  // The slug after the id is only there to make shared links readable.
  const title = /^\/title\/(movie|tv)\/(\d+)(?:-[^/]*)?$/.exec(path);
  if (title) return { name: "title", mediaType: title[1] as MediaType, id: Number(title[2]) };
  const watch = /^\/watch\/(movie|tv)\/(\d+)(?:\/(\d+)\/(\d+))?$/.exec(path);
  if (watch) {
    const tv = watch[1] === "tv";
    return {
      name: "watch",
      mediaType: watch[1] as MediaType,
      id: Number(watch[2]),
      season: tv && watch[3] ? Number(watch[3]) : null,
      episode: tv && watch[4] ? Number(watch[4]) : null,
    };
  }
  return null;
}

function slug(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 60)
    .replace(/^-+|-+$/g, "");
}

export function titlePath(item: { mediaType: MediaType; id: number; title?: string }): string {
  const name = slug(item.title ?? "");
  return `/title/${item.mediaType}/${item.id}${name ? `-${name}` : ""}`;
}

export function watchPath(
  mediaType: MediaType,
  id: number,
  season?: number | null,
  episode?: number | null,
): string {
  const part = mediaType === "tv" && season != null && episode != null ? `/${season}/${episode}` : "";
  return `/watch/${mediaType}/${id}${part}`;
}

/** Add query parameters, leaving out empty ones and defaults. */
function withQuery(path: string, values: Record<string, string | null>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value) params.set(key, value);
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

const unless = (value: string, fallback: string): string | null => (value === fallback ? null : value);

export function browsePath(
  mediaType: MediaType,
  options: { genre?: string | null; sort?: SortId } = {},
): string {
  return withQuery(mediaType === "movie" ? "/movies" : "/tv", {
    genre: options.genre ?? null,
    sort: unless(options.sort ?? "suggested", "suggested"),
  });
}

export function searchPath(query: string, filter: TypeFilter = "all"): string {
  return withQuery("/search", { q: query, type: unless(filter, "all") });
}

export function listPath(filter: TypeFilter = "all", sort: SortId = "suggested"): string {
  return withQuery("/my-list", { type: unless(filter, "all"), sort: unless(sort, "suggested") });
}

export function feedPath(tab: FeedTab): string {
  return withQuery("/new", { tab: unless(tab, "releases") });
}

/** What we keep on each history entry. */
interface Entry {
  /** How far into this visit, to know whether there is anything to go back to. */
  index: number;
  /** Shared by a page and the overlays on it. */
  key: string;
  /** The page underneath any overlay. */
  base: string;
  /** How many overlays have been stacked on that page. */
  depth: number;
}

const isEntry = (value: unknown): value is Entry =>
  typeof value === "object" && value !== null && "key" in value && "base" in value;

const newKey = (): string => Math.random().toString(36).slice(2, 10);

export type Arrival = "load" | "push" | "replace" | "pop";

export interface Router {
  start(): void;
  go(url: string, options?: { replace?: boolean }): void;
  /** Change the address of the current page without rendering anything. */
  rewrite(url: string): void;
  /** Close every overlay and return to the page underneath. */
  closeOverlays(): void;
  /** Close only the top overlay. */
  back(): void;
  route(): Route;
}

export function createRouter(options: {
  /** Called before a route is left, while its page is still on screen. */
  onLeave: (route: Route) => void;
  onArrive: (route: Route, arrival: Arrival) => void;
}): Router {
  let entry: Entry = { index: 0, key: newKey(), base: "/", depth: 0 };
  let current: Route = { key: entry.key, path: "/", page: { name: "home" }, overlay: null };
  /** When we last asked the browser to go back. That takes it a moment to do. */
  let leaving = -Infinity;

  const here = (): string => location.pathname + location.search;

  function read(): Route {
    const { key, base } = entry;
    return { key, path: base, page: parsePage(base), overlay: parseOverlay(here()) };
  }

  function arrive(arrival: Arrival): void {
    current = read();
    options.onArrive(current, arrival);
  }

  function push(url: string, overlay: boolean): void {
    entry = overlay
      ? { ...entry, index: entry.index + 1, depth: entry.depth + 1 }
      : { index: entry.index + 1, key: newKey(), base: url, depth: 0 };
    history.pushState(entry, "", url);
  }

  function go(url: string, { replace = false } = {}): void {
    const overlay = parseOverlay(url) !== null;
    options.onLeave(current);
    if (replace) {
      if (!overlay) entry = { ...entry, base: url, depth: 0 };
      history.replaceState(entry, "", url);
    } else if (url !== here()) {
      push(url, overlay);
    }
    arrive(replace ? "replace" : "push");
  }

  function rewrite(url: string): void {
    entry = { ...entry, base: url };
    history.replaceState(entry, "", url);
    current = read();
  }

  /** A double click, or a second press of Esc, shouldn't go back twice as far. */
  function goBack(steps: number): void {
    const now = performance.now();
    if (now - leaving < 500) return;
    leaving = now;
    history.go(-steps);
  }

  function closeOverlays(): void {
    if (!current.overlay) return;
    if (entry.depth > 0) goBack(entry.depth);
    else go(entry.base, { replace: true });
  }

  function back(): void {
    if (entry.index > 0) goBack(1);
    else go(entry.depth > 0 ? entry.base : "/", { replace: true });
  }

  function start(): void {
    history.scrollRestoration = "manual";
    if (isEntry(history.state)) {
      entry = history.state;
    } else {
      const url = here();
      const overlay = parseOverlay(url);
      entry = { ...entry, base: overlay ? "/" : url };
      history.replaceState(entry, "", entry.base);
      // Opened straight from a link: put the pages it would normally be reached
      // through underneath, so closing it leads somewhere sensible.
      if (overlay?.name === "watch") push(titlePath(overlay), true);
      if (overlay) push(url, true);
    }
    arrive("load");
  }

  window.addEventListener("popstate", (event) => {
    leaving = -Infinity;
    options.onLeave(current);
    entry = isEntry(event.state) ? event.state : { index: 0, key: newKey(), base: here(), depth: 0 };
    arrive("pop");
  });

  return { start, go, rewrite, closeOverlays, back, route: () => current };
}
