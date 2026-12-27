import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import {
  browsePath,
  createRouter,
  feedPath,
  listPath,
  parseOverlay,
  parsePage,
  searchPath,
  titlePath,
  watchPath,
  type Arrival,
  type Route,
} from "../src/core/router";

describe("addresses", () => {
  test("pages", () => {
    expect(parsePage("/")).toEqual({ name: "home" });
    expect(parsePage("/movies/")).toEqual({ name: "browse", mediaType: "movie", genre: null, sort: "suggested" });
    expect(parsePage("/tv-shows?genre=Sci-Fi+%26+Fantasy&sort=newest")).toEqual({
      name: "browse",
      mediaType: "tv",
      genre: "Sci-Fi & Fantasy",
      sort: "newest",
    });
    expect(parsePage("/new?tab=top")).toEqual({ name: "new", tab: "top" });
    expect(parsePage("/browse/genre-sci-fi")).toEqual({ name: "row", id: "genre-sci-fi" });
    expect(parsePage("/search?q=%20dune%20&type=tv")).toEqual({ name: "search", query: "dune", filter: "tv" });
  });

  test("nonsense falls back to something safe", () => {
    expect(parsePage("/nope")).toEqual({ name: "not-found" });
    expect(parsePage("/browse/a/b")).toEqual({ name: "not-found" });
    expect(parsePage("/my-list?sort=evil&type=book")).toEqual({ name: "my-list", filter: "all", sort: "suggested" });
    expect(parseOverlay("/title/book/1")).toBeNull();
    expect(parseOverlay("/watch/tv/abc")).toBeNull();
  });

  test("titles and episodes", () => {
    expect(parseOverlay("/title/movie/693134-dune-part-two")).toEqual({ name: "title", mediaType: "movie", id: 693134 });
    expect(parseOverlay("/watch/tv/1396/2/3")).toEqual({ name: "watch", mediaType: "tv", id: 1396, season: 2, episode: 3 });
    expect(parseOverlay("/watch/tv/1396")).toMatchObject({ season: null, episode: null });
  });

  test("links lead back to what they were made from", () => {
    const item = { mediaType: "movie" as const, id: 7, title: "Amélie & l’Été: 2 / 3" };
    expect(titlePath(item)).toBe("/title/movie/7-amelie-lete-2-3");
    expect(parseOverlay(titlePath(item))).toMatchObject({ id: 7 });
    expect(titlePath({ mediaType: "tv", id: 9, title: "日本" })).toBe("/title/tv/9");
    expect(watchPath("tv", 1, 2, 3)).toBe("/watch/tv/1/2/3");
    expect(watchPath("movie", 1, 2, 3)).toBe("/watch/movie/1");
    expect(parsePage(searchPath('100% & "more"'))).toMatchObject({ query: '100% & "more"' });
    expect(parsePage(browsePath("tv", { genre: "Action & Adventure", sort: "az" }))).toMatchObject({
      genre: "Action & Adventure",
      sort: "az",
    });
  });

  test("defaults stay out of the address", () => {
    expect(browsePath("movie", { genre: null, sort: "suggested" })).toBe("/movies");
    expect(listPath("all", "suggested")).toBe("/my-list");
    expect(searchPath("", "all")).toBe("/search");
    expect(feedPath("releases")).toBe("/new");
  });
});

/** Just enough of a browser tab: a stack of entries, and an address. */
class Tab {
  entries: { url: string; state: unknown }[];
  at = 0;
  /** Browsers take a moment to go back; hold it up to act in the meantime. */
  held: (() => void)[] | null = null;
  listeners: ((event: { state: unknown }) => void)[] = [];

  constructor(url: string) {
    this.entries = [{ url, state: null }];
    Object.assign(globalThis, {
      window: { addEventListener: (_: string, run: (event: { state: unknown }) => void) => this.listeners.push(run) },
      history: {
        scrollRestoration: "auto",
        pushState: (state: unknown, _: string, to: string) => {
          this.entries = [...this.entries.slice(0, ++this.at), { url: to, state }];
        },
        replaceState: (state: unknown, _: string, to: string) => {
          this.entries[this.at] = { url: to, state };
        },
        back: () => this.go(-1),
        go: (steps: number) => this.go(steps),
      },
    });
    const tab = this;
    Object.defineProperty(globalThis.history, "state", { get: () => tab.entries[tab.at]!.state });
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      get: () => new URL(tab.entries[tab.at]!.url, "https://example.test"),
    });
  }

  go(steps: number): void {
    if (this.held) {
      this.held.push(() => this.travel(steps));
      return;
    }
    this.travel(steps);
  }

  travel(steps: number): void {
    this.at += steps;
    for (const run of this.listeners) run({ state: this.entries[this.at]!.state });
  }

  urls(): string[] {
    return this.entries.map((entry) => entry.url);
  }
}

describe("history", () => {
  let seen: { route: Route; arrival: Arrival }[];
  let left: Route[];
  const openTab = (url: string) => {
    seen = [];
    left = [];
    const tab = new Tab(url);
    const router = createRouter({
      onLeave: (route) => left.push(route),
      onArrive: (route, arrival) => seen.push({ route, arrival }),
    });
    router.start();
    return { tab, router };
  };
  beforeEach(() => {
    seen = [];
  });
  // Other test files run in the same process.
  afterAll(() => {
    for (const name of ["window", "history", "location"]) Reflect.deleteProperty(globalThis, name);
  });

  test("a title keeps the page it was opened on underneath", () => {
    const { tab, router } = openTab("/movies");
    router.go("/title/movie/1-one");
    expect(router.route()).toMatchObject({ path: "/movies", overlay: { name: "title", id: 1 } });
    router.go("/title/movie/2-two");
    router.go("/watch/movie/2");
    router.back();
    expect(router.route().overlay).toMatchObject({ name: "title", id: 2 });
    router.closeOverlays();
    expect(router.route()).toMatchObject({ path: "/movies", overlay: null });
    expect(tab.at).toBe(0);
  });

  test("opened from a link, closing leads to the details and then home", () => {
    const { tab, router } = openTab("/watch/tv/1396/2/3");
    expect(tab.urls()).toEqual(["/", "/title/tv/1396", "/watch/tv/1396/2/3"]);
    expect(seen).toHaveLength(1);
    router.back();
    expect(router.route()).toMatchObject({ path: "/", overlay: { name: "title", id: 1396 } });
    router.closeOverlays();
    expect(router.route()).toMatchObject({ path: "/", overlay: null });
  });

  test("closing twice before the browser has gone back closes once", () => {
    const { tab, router } = openTab("/movies");
    router.go("/");
    router.go("/title/tv/5");
    tab.held = [];
    router.closeOverlays();
    router.closeOverlays();
    router.back();
    expect(tab.held).toHaveLength(1);
    tab.held.pop()!();
    tab.held = null;
    expect(router.route()).toMatchObject({ path: "/", overlay: null });
    // And once it's closed there is nothing left to close.
    const arrivals = seen.length;
    router.closeOverlays();
    expect(seen).toHaveLength(arrivals);
    router.back();
    expect(router.route().path).toBe("/movies");
  });

  test("the next episode takes the place of the last one", () => {
    const { tab, router } = openTab("/");
    router.go("/title/tv/5");
    router.go("/watch/tv/5/1/1");
    router.go("/watch/tv/5/1/2", { replace: true });
    router.go("/watch/tv/5/1/3", { replace: true });
    expect(tab.urls()).toEqual(["/", "/title/tv/5", "/watch/tv/5/1/3"]);
    router.back();
    expect(router.route().overlay).toMatchObject({ name: "title" });
  });

  test("every visit to a page has its own key, shared with what is opened on it", () => {
    const { router } = openTab("/");
    const home = router.route().key;
    router.go("/title/tv/5");
    expect(router.route().key).toBe(home);
    router.closeOverlays();
    router.go("/movies");
    const movies = router.route().key;
    expect(movies).not.toBe(home);
    router.go("/");
    expect(router.route().key).not.toBe(home);
    router.back();
    expect(router.route().key).toBe(movies);
  });

  test("leaving reports the page that was on screen, not the one being opened", () => {
    const { router } = openTab("/");
    router.go("/movies");
    router.back();
    expect(left.map((route) => route.path)).toEqual(["/", "/movies"]);
    expect(seen.map(({ arrival }) => arrival)).toEqual(["load", "push", "pop"]);
  });

  test("with nowhere to go back to, back means home", () => {
    const { tab, router } = openTab("/search?q=dune");
    router.back();
    expect(router.route()).toMatchObject({ path: "/", page: { name: "home" } });
    expect(tab.urls()).toEqual(["/"]);
  });
});
