import { beforeEach, describe, expect, test } from "bun:test";
import type { TitleSummary } from "../shared/types";
import {
  activeProfile,
  clearData,
  continueWatching,
  deleteProfile,
  finishedTitles,
  forgetProgress,
  inList,
  isFinished,
  listPosition,
  nextEpisode,
  partProgress,
  preferences,
  profiles,
  rate,
  ratingOf,
  readList,
  readHistory,
  recentSearches,
  rememberSearch,
  restoreProgress,
  resumePoint,
  saveProfile,
  saveProgress,
  seasonLengths,
  selectProfile,
  setPreferences,
  toggleList,
} from "../src/core/store";

const title = (id: number, mediaType: "movie" | "tv" = "movie"): TitleSummary => ({
  id,
  mediaType,
  title: `Title ${id}`,
  overview: "",
  posterPath: null,
  backdropPath: null,
  year: "2024",
  voteAverage: 7,
  genres: ["Drama"],
});

const seasons = [
  { number: 1, episodes: 2 },
  { number: 2, episodes: 3 },
];
const watch = (item: TitleSummary, season: number | null, episode: number | null, position: number, duration = 3000) =>
  saveProgress({ item, season, episode, position, duration, seasons: item.mediaType === "tv" ? seasons : [] });

// Every test gets a viewer of its own.
beforeEach(() => selectProfile(saveProfile({ name: "Test", gel: "blue" }).id));

describe("watch progress", () => {
  test("a peek isn't remembered, a start is", () => {
    watch(title(1), null, null, 10);
    expect(resumePoint("movie", 1)).toBeNull();
    watch(title(1), null, null, 600);
    expect(resumePoint("movie", 1)).toMatchObject({ position: 600, duration: 3000 });
  });

  test("late offline events update only the original profile and episode", () => {
    const profileId = activeProfile().id;
    const write = (episode: number, position: number, updatedAt: number) =>
      saveProgress({ profileId, item: title(5, "tv"), season: 1, episode, position, duration: 3000, updatedAt });
    write(1, 800, 100);
    write(2, 200, 400);
    selectProfile("main");
    write(1, 400, 300);
    write(1, 600, 200);
    expect(readHistory(profileId)["tv:5"]).toMatchObject({
      episode: 2, updatedAt: 400,
      parts: { "1x1": { position: 400, updatedAt: 300 }, "1x2": { position: 200, updatedAt: 400 } },
    });
    expect(readHistory()["tv:5"]).toBeUndefined();
  });

  test("credits count as the end", () => {
    expect(isFinished(2900, 3000)).toBe(true);
    expect(isFinished(2700, 3000)).toBe(false);
    // Short clips have short credits.
    expect(isFinished(100, 120)).toBe(false);
    expect(isFinished(0, 0)).toBe(false);
  });

  test("a finished film leaves Continue Watching for the ones to watch again", () => {
    watch(title(1), null, null, 600);
    watch(title(2), null, null, 2990);
    expect(continueWatching().map((entry) => entry.item.id)).toEqual([1]);
    expect(finishedTitles().map((item) => item.id)).toEqual([2]);
  });

  test("a finished episode leads to the next, across seasons, until the last", () => {
    const show = title(5, "tv");
    watch(show, 1, 1, 2990);
    expect(resumePoint("tv", 5)).toMatchObject({ season: 1, episode: 2, position: 0 });
    watch(show, 1, 2, 2990);
    expect(resumePoint("tv", 5)).toMatchObject({ season: 2, episode: 1 });
    watch(show, 2, 3, 2990);
    expect(resumePoint("tv", 5)).toBeNull();
    expect(nextEpisode(seasons, { season: 2, episode: 3 })).toBeNull();
  });

  test("an episode started earlier is picked up where it was", () => {
    const show = title(5, "tv");
    watch(show, 1, 2, 700);
    watch(show, 1, 1, 2990);
    expect(resumePoint("tv", 5)).toMatchObject({ season: 1, episode: 2, position: 700 });
  });

  test("a glance at another episode doesn't move the viewer's place", () => {
    const show = title(5, "tv");
    watch(show, 1, 1, 2990);
    watch(show, 2, 1, 900);
    watch(show, 2, 3, 12);
    expect(resumePoint("tv", 5)).toMatchObject({ season: 2, episode: 1, position: 900 });
    // Nor does it make a watched episode unwatched.
    watch(show, 1, 1, 12);
    expect(partProgress("tv", 5, 1, 1)?.done).toBe(true);
    watch(show, 2, 3, 40);
    expect(resumePoint("tv", 5)).toMatchObject({ season: 2, episode: 3, position: 40 });
    // Starting over does count.
    watch(show, 2, 3, 4);
    expect(resumePoint("tv", 5)?.position).toBe(4);
  });

  test("removing can be undone", () => {
    watch(title(1), null, null, 600);
    const record = forgetProgress("movie", 1)!;
    expect(continueWatching()).toEqual([]);
    restoreProgress(record);
    expect(resumePoint("movie", 1)?.position).toBe(600);
  });

  test("seasons without episodes don't count", () => {
    const season = (seasonNumber: number, episodeCount: number) => ({
      seasonNumber,
      episodeCount,
      name: "",
      airDate: null,
      posterPath: null,
    });
    expect(seasonLengths([season(2, 8), season(1, 6), season(3, 0)])).toEqual([
      { number: 1, episodes: 6 },
      { number: 2, episodes: 8 },
    ]);
  });
});

describe("lists, ratings and searches", () => {
  test("newest first, and back into place", () => {
    for (const id of [1, 2, 3]) toggleList(title(id));
    expect(readList().map((item) => item.id)).toEqual([3, 2, 1]);
    const position = listPosition("movie", 2);
    expect(toggleList(title(2))).toBe(false);
    expect(inList("movie", 2)).toBe(false);
    toggleList(title(2), position);
    expect(readList().map((item) => item.id)).toEqual([3, 2, 1]);
  });

  test("a film and a series may share an id", () => {
    toggleList(title(1));
    expect(inList("tv", 1)).toBe(false);
    rate(title(1), "love");
    expect(ratingOf("movie", 1)).toBe("love");
    expect(ratingOf("tv", 1)).toBeNull();
    rate(title(1), null);
    expect(ratingOf("movie", 1)).toBeNull();
  });

  test("searches: latest first, once each, eight at most", () => {
    for (const query of ["dune", "x", "alien", "Dune"]) rememberSearch(query);
    expect(recentSearches()).toEqual(["Dune", "alien"]);
    for (let n = 0; n < 12; n++) rememberSearch(`search ${n}`);
    expect(recentSearches()).toHaveLength(8);
    clearData("searches");
    expect(recentSearches()).toEqual([]);
  });
});

describe("profiles", () => {
  test("each has its own list, history and settings", () => {
    toggleList(title(1));
    setPreferences({ autoplayNext: false, speed: 1.5, zoomToFill: true });
    const first = activeProfile().id;
    selectProfile(saveProfile({ name: "Other", gel: "pink" }).id);
    expect(readList()).toEqual([]);
    expect(preferences()).toMatchObject({ autoplayNext: true, speed: 1, zoomToFill: false });
    selectProfile(first);
    expect(readList()).toHaveLength(1);
    expect(preferences()).toMatchObject({ autoplayNext: false, speed: 1.5, zoomToFill: true });
  });

  test("deleting one takes its data along", () => {
    const { id } = activeProfile();
    toggleList(title(1));
    deleteProfile(id);
    expect(profiles().some((profile) => profile.id === id)).toBe(false);
    expect(activeProfile().id).not.toBe(id);
  });

  test("names are trimmed and never empty", () => {
    expect(saveProfile({ name: "  Kim  ", gel: "moss" }).name).toBe("Kim");
    expect(saveProfile({ name: "   ", gel: "moss" }).name).toBe("Guest");
  });
});

describe("preferences", () => {
  test("fit the whole picture by default and remember the zoom choice across other settings", () => {
    expect(preferences().zoomToFill).toBe(false);
    setPreferences({ zoomToFill: true });
    setPreferences({ speed: 1.5 });
    expect(preferences().zoomToFill).toBe(true);
    setPreferences({ zoomToFill: false });
    expect(preferences()).toMatchObject({ zoomToFill: false, speed: 1.5 });
  });

  test("change one at a time", () => {
    setPreferences({ subtitles: { label: "English", language: "en" }, subtitlesOn: true });
    setPreferences({ subtitleSize: "large" });
    expect(preferences()).toEqual({
      bestQuality: false,
      hiddenRows: [], rowOrder: [],
      zoomToFill: false,
      autoplayNext: true,
      volume: 1,
      muted: false,
      speed: 1,
      audio: null,
      subtitles: { label: "English", language: "en" },
      subtitlesOn: true,
      subtitleSize: "large",
    });
  });

  test("fall back to the defaults where what was saved makes no sense", () => {
    const saved = { zoomToFill: "true", volume: 7, speed: "fast", audio: "en", subtitles: { label: 3 }, subtitlesOn: 1, subtitleSize: "huge" };
    Object.assign(globalThis, { localStorage: { getItem: () => JSON.stringify(saved) } });
    const found = preferences();
    Reflect.deleteProperty(globalThis, "localStorage");
    expect(found).toEqual({
      bestQuality: false,
      hiddenRows: [], rowOrder: [],
      zoomToFill: false,
      autoplayNext: true,
      volume: 1,
      muted: false,
      speed: 1,
      audio: null,
      subtitles: null,
      subtitlesOn: false,
      subtitleSize: "medium",
    });
  });
});
