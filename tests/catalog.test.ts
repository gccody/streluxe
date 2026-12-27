import { beforeEach, describe, expect, test } from "bun:test";
import type { TitleSummary } from "../shared/types";
import {
  allTitles,
  browseRows,
  comingDate,
  featured,
  findRow,
  genreMatch,
  homeRows,
  matcher,
  newReleases,
  rankOf,
  setHome,
  similarTo,
  sortTitles,
  surprise,
} from "../src/core/catalog";
import { rate, saveProfile, saveProgress, selectProfile, toggleList } from "../src/core/store";
import { demoDetail, demoHome } from "../worker/demo";

const title = (id: number, name: string, genres: string[], more: Partial<TitleSummary> = {}): TitleSummary => ({
  id,
  mediaType: "movie",
  title: name,
  overview: "Something happens.",
  posterPath: `/p${id}.jpg`,
  backdropPath: `/b${id}.jpg`,
  year: String(2000 + (id % 25)),
  voteAverage: 5 + (id % 5),
  genres,
  ...more,
});

const scifi = Array.from({ length: 12 }, (_, i) => title(i + 1, `Star ${i + 1}`, ["Sci-Fi", "Adventure"]));
const horror = Array.from({ length: 12 }, (_, i) => title(i + 101, `Dark ${i + 1}`, ["Horror"]));
const series = Array.from({ length: 8 }, (_, i) =>
  title(i + 201, `Series ${i + 1}`, ["Sci-Fi & Fantasy", "Drama"], { mediaType: "tv" }),
);

const catalog = () =>
  setHome({
    source: "tmdb",
    hero: scifi.slice(0, 3),
    rows: [
      { id: "trending", title: "Trending Now", ranked: true, items: [...scifi.slice(0, 6), ...series.slice(0, 6)] },
      { id: "new-releases", title: "New Releases", items: horror.slice(0, 8) },
      { id: "popular-movies", title: "Popular Movies", items: [...scifi, ...horror] },
      { id: "popular-tv", title: "Popular TV Shows", items: series },
    ],
  });

const watched = (item: TitleSummary, position: number) =>
  saveProgress({ item, season: null, episode: null, position, duration: 3000 });

beforeEach(() => {
  selectProfile(saveProfile({ name: "Test", gel: "blue" }).id);
  catalog();
});

describe("home page", () => {
  test("every title once, in the order of the rows", () => {
    const all = allTitles();
    expect(all).toHaveLength(32);
    expect(all[0]!.title).toBe("Star 1");
  });

  test("a new viewer gets the catalog and its genres", () => {
    const ids = homeRows().map((row) => row.id);
    expect(ids.slice(0, 2)).toEqual(["trending", "new-releases"]);
    expect(ids).toContain("genre-horror");
    for (const absent of ["continue", "my-list", "picks", "because", "again"]) expect(ids).not.toContain(absent);
  });

  test("a returning viewer's own rows appear, in place", () => {
    watched(scifi[0]!, 900);
    toggleList(scifi[1]!);
    rate(scifi[2]!, "love");
    const rows = homeRows();
    const ids = rows.map((row) => row.id);
    expect(ids[0]).toBe("continue");
    expect(ids.indexOf("trending")).toBe(1);
    expect(ids).toContain("my-list");
    const picks = rows.find((row) => row.id === "picks")!;
    expect(picks.items.every((item) => item.genres.some((genre) => genre.startsWith("Sci-Fi")))).toBe(true);
    expect(picks.items).not.toContain(scifi[0]);
    expect(rows.find((row) => row.id === "because")?.title).toBe("Because you watched Star 1");
  });

  test("films seen to the end can be watched again", () => {
    for (const item of horror.slice(0, 3)) watched(item, 2990);
    const row = homeRows().find((entry) => entry.id === "again");
    expect(row?.items).toHaveLength(3);
    expect(homeRows().some((entry) => entry.id === "continue")).toBe(false);
  });

  test("every See all address leads to its row", () => {
    for (const row of homeRows()) {
      const id = /^\/browse\/(.+)$/.exec(row.href ?? "")?.[1];
      if (id) expect(findRow(id)?.items).toEqual(row.items);
    }
    expect(findRow("no-such-row")).toBeNull();
  });
});

describe("browsing", () => {
  test("Movies and TV pages keep to their own kind", () => {
    for (const type of ["movie", "tv"] as const) {
      const rows = browseRows(type);
      expect(rows.length).toBeGreaterThan(1);
      expect(rows.flatMap((row) => row.items).every((item) => item.mediaType === type)).toBe(true);
      expect(featured(type, null).every((item) => item.mediaType === type)).toBe(true);
    }
    expect(featured("movie", "Horror").every((item) => item.genres.includes("Horror"))).toBe(true);
  });

  test("ranks come from the trending row", () => {
    expect(rankOf("movie", 1)).toBe(1);
    expect(rankOf("tv", 201)).toBe(7);
    // Eleventh and later aren't in the Top 10.
    expect(rankOf("tv", 205)).toBeNull();
    expect(rankOf("tv", 1)).toBeNull();
  });

  test("sorting leaves the original alone", () => {
    const before = [...scifi];
    expect(sortTitles(scifi, "rating")[0]!.voteAverage).toBe(9);
    expect(sortTitles(scifi, "newest")[0]!.year).toBe("2012");
    expect(sortTitles(scifi, "az").at(-1)!.title).toBe("Star 9");
    expect(scifi).toEqual(before);
    expect(newReleases()).toHaveLength(8);
  });

  test("genres by the names people type", () => {
    for (const query of ["horror", "Horror movies", "sci fi", "Sci-Fi"]) {
      expect(genreMatch(query)?.items.length).toBeGreaterThan(5);
    }
    // Films and series together: "Sci-Fi & Fantasy" counts as both.
    expect(genreMatch("sci-fi")!.items.some((item) => item.mediaType === "tv")).toBe(true);
    for (const query of ["", "ho", "dune", "horrible"]) expect(genreMatch(query)).toBeNull();
  });
});

describe("taste", () => {
  test("no percentage until there is something to go on", () => {
    expect(matcher()(scifi[5]!)).toBeNull();
    for (const item of scifi.slice(0, 3)) toggleList(item);
    const match = matcher();
    expect(match(scifi[5]!)!).toBeGreaterThan(match(horror[5]!)!);
    expect(match(scifi[5]!)!).toBeLessThanOrEqual(99);
  });

  test("a thumbs-down hides its number and keeps it out of suggestions", () => {
    for (const item of scifi.slice(0, 3)) toggleList(item);
    rate(scifi[5]!, "down");
    expect(matcher()(scifi[5]!)).toBeNull();
    expect(similarTo(scifi[0]!, 30)).not.toContain(scifi[5]);
  });

  test("more like this shares genres, and never offers the title itself", () => {
    const items = similarTo(scifi[0]!, 5);
    expect(items).toHaveLength(5);
    expect(items).not.toContain(scifi[0]);
    expect(items.every((item) => item.genres[0]!.startsWith("Sci-Fi"))).toBe(true);
  });

  test("surprises are good, and new to the viewer", () => {
    for (const item of allTitles().slice(0, 20)) watched(item, 900);
    for (let n = 0; n < 50; n++) {
      const pick = surprise()!;
      expect(pick.voteAverage).toBeGreaterThanOrEqual(6.5);
      expect(allTitles().indexOf(pick)).toBeGreaterThanOrEqual(20);
    }
  });
});

describe("the demo catalog", () => {
  test("fills the home page as well", () => {
    setHome(demoHome());
    expect(homeRows().length).toBeGreaterThan(4);
    expect(browseRows("tv").length).toBeGreaterThan(0);
    const dune = demoDetail("movie", 693134)!;
    expect(similarTo(dune).length).toBeGreaterThan(2);
    expect(comingDate(dune)).toBeNull();
    expect(comingDate({ ...dune, releaseDate: "2999-01-01" })?.getFullYear()).toBe(2999);
  });
});
