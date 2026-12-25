import { describe, expect, test } from "bun:test";
import { demoDetail, demoHome, demoSearch } from "../worker/demo";
import { normalizeSummary } from "../worker/tmdb";

describe("demo catalog", () => {
  test("home has a hero and non-empty rows", () => {
    const home = demoHome();
    expect(home.source).toBe("demo");
    expect(home.hero.length).toBeGreaterThanOrEqual(3);
    expect(home.hero.every((item) => item.backdropPath)).toBe(true);
    expect(home.rows.length).toBeGreaterThanOrEqual(5);
    expect(home.rows.find((row) => row.id === "trending")?.ranked).toBe(true);
    expect(home.rows.every((row) => row.items.length > 0 || row.id === "my-list")).toBe(true);
  });

  test("search matches title and genre", () => {
    const dune = demoSearch("dune");
    expect(dune.results.length).toBeGreaterThanOrEqual(2);
    expect(dune.results.every((item) => item.title.toLowerCase().includes("dune"))).toBe(true);

    const scifi = demoSearch("sci-fi");
    expect(scifi.results.length).toBeGreaterThan(3);

    expect(demoSearch("").results).toEqual([]);
    expect(demoSearch("zzzzzz").results).toEqual([]);
  });

  test("detail has metadata, cast and providers", () => {
    const movie = demoDetail("movie", 693134);
    expect(movie).not.toBeNull();
    expect(movie?.title).toBe("Dune: Part Two");
    expect(movie?.runtime).toBe(166);
    expect(movie?.providers.flatrate.map((p) => p.name)).toContain("Max");
    expect(movie?.providers.link).toContain("themoviedb.org");
    expect(movie?.cast.length).toBeGreaterThan(0);

    const show = demoDetail("tv", 1396);
    expect(show?.numberOfSeasons).toBe(5);
    expect(show?.seasons).toHaveLength(5);
    expect(demoDetail("movie", 999999999)).toBeNull();
  });
});

describe("TMDB normalization", () => {
  test("normalizes movies, shows and skips people", () => {
    const movie = normalizeSummary(
      {
        id: 550,
        title: "Fight Club",
        overview: "First rule",
        poster_path: "/poster.jpg",
        backdrop_path: "/backdrop.jpg",
        release_date: "1999-10-15",
        vote_average: 8.4,
      },
      "movie",
    );
    expect(movie).toEqual({
      id: 550,
      mediaType: "movie",
      title: "Fight Club",
      overview: "First rule",
      posterPath: "/poster.jpg",
      backdropPath: "/backdrop.jpg",
      year: "1999",
      voteAverage: 8.4,
      genres: [],
    });

    const show = normalizeSummary(
      {
        id: 1396,
        media_type: "tv",
        name: "Breaking Bad",
        first_air_date: "2008-01-20",
        vote_average: 8.9,
      },
      undefined,
    );
    expect(show?.mediaType).toBe("tv");
    expect(show?.year).toBe("2008");

    expect(normalizeSummary({ id: 1, media_type: "person", name: "Someone" })).toBeNull();
  });
});
