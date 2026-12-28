import type { CatalogRow, HomeResponse, MediaType, TitleDetail, TitleSummary } from "../../shared/types";
import type { SortId, TypeFilter } from "./router";
import { browsePath } from "./router";
import {
  continueWatching,
  collections, preferences, setPreferences,
  finishedTitles,
  ratingOf,
  readHistory,
  readList,
  readRatings,
  titleKey,
} from "./store";

/** The titles we know about, and everything worked out from them in the browser. */

let home: HomeResponse | null = null;
const known = new Map<string, TitleSummary>();

export function setHome(next: HomeResponse): void {
  home = next;
  remember(next.hero);
  for (const row of next.rows) remember(row.items);
}

export function currentHome(): HomeResponse | null {
  return home;
}

export function remember(items: TitleSummary[]): void {
  for (const item of items) known.set(titleKey(item.mediaType, item.id), item);
}

export function findTitle(mediaType: MediaType, id: number): TitleSummary | null {
  const key = titleKey(mediaType, id);
  const same = (item: TitleSummary): boolean => item.id === id && item.mediaType === mediaType;
  return known.get(key) ?? readList().find(same) ?? readHistory()[key]?.item ?? null;
}

/** Every title in the catalog once, in the order the rows present them. */
export function allTitles(): TitleSummary[] {
  const seen = new Map<string, TitleSummary>();
  for (const row of home?.rows ?? []) {
    for (const item of row.items) {
      const key = titleKey(item.mediaType, item.id);
      if (!seen.has(key)) seen.set(key, item);
    }
  }
  return [...seen.values()];
}

// ---------- Ranking ----------

const rankedRow = (): CatalogRow | undefined => home?.rows.find((row) => row.ranked);

/** Position in this week's trending list, if it made the top ten. */
export function rankOf(mediaType: MediaType, id: number): number | null {
  const items = rankedRow()?.items.slice(0, 10) ?? [];
  const index = items.findIndex((item) => item.id === id && item.mediaType === mediaType);
  return index < 0 ? null : index + 1;
}

export function topTen(): TitleSummary[] {
  return rankedRow()?.items.slice(0, 10) ?? [];
}

export function newReleases(): TitleSummary[] {
  const row = home?.rows.find((entry) => entry.id === "new-releases");
  return row?.items ?? sortTitles(allTitles(), "newest").slice(0, 20);
}

// ---------- Genres ----------

/** TV genres come in pairs ("Action & Adventure"); split them to compare with films. */
function genreParts(item: TitleSummary): string[] {
  const parts = (item.genres ?? []).flatMap((genre) => genre.split(" & "));
  return [...new Set(parts.map((part) => (part === "Kids" ? "Family" : part)))];
}

/** Names from most to least common, dropping the rarest. */
function byFrequency(names: string[], minimum: number): string[] {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts]
    .filter(([, count]) => count >= minimum)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name]) => name);
}

/** Genres as the catalog names them. */
export function genresOf(items: TitleSummary[], minimum = 1): string[] {
  return byFrequency(items.flatMap((item) => item.genres ?? []), minimum);
}

/** Genres shared by films and series. */
function genrePartsOf(items: TitleSummary[], minimum = 1): string[] {
  return byFrequency(items.flatMap(genreParts), minimum);
}

/** Titles in a genre someone typed: "horror", "sci fi", "comedies". */
export function genreMatch(query: string): { genre: string; items: TitleSummary[] } | null {
  const plain = (text: string): string => text.toLowerCase().replace(/[^a-z]/g, "");
  const wanted = plain(query).replace(/(movies|films|shows|series|tv)$/, "").replace(/ies$/, "y");
  if (wanted.length < 3) return null;
  const items = allTitles();
  const genre = genrePartsOf(items).find((part) => [plain(part), `${plain(part)}s`].includes(wanted));
  return genre ? { genre, items: genreRow(genre, items).items } : null;
}

// ---------- Sorting ----------

export function sortTitles(items: TitleSummary[], sort: SortId): TitleSummary[] {
  const list = [...items];
  if (sort === "rating") list.sort((a, b) => b.voteAverage - a.voteAverage);
  if (sort === "newest") list.sort((a, b) => Number(b.year ?? 0) - Number(a.year ?? 0));
  if (sort === "az") list.sort((a, b) => a.title.localeCompare(b.title));
  return list;
}

export function ofType(items: TitleSummary[], filter: TypeFilter): TitleSummary[] {
  return filter === "all" ? items : items.filter((item) => item.mediaType === filter);
}

// ---------- Taste ----------

interface Taste {
  weights: Map<string, number>;
  strongest: number;
  /** How many titles it was learned from. */
  signals: number;
}

const RATING_WEIGHT = { down: -2.5, up: 2, love: 3 } as const;

function taste(): Taste {
  const weights = new Map<string, number>();
  const counted = new Set<string>();
  const add = (item: TitleSummary, weight: number): void => {
    counted.add(titleKey(item.mediaType, item.id));
    for (const part of genreParts(item)) weights.set(part, (weights.get(part) ?? 0) + weight);
  };
  for (const item of [...readList(), ...Object.values(collections()).flatMap(list => list.items)]) if (!counted.has(titleKey(item.mediaType,item.id))) add(item, 1);
  for (const record of Object.values(readHistory())) {
    const days = Math.max(0, Date.now() - record.updatedAt) / 86400000;
    const completed = Object.values(record.parts).some(part => part.done);
    add(record.item, (completed ? 2 : 1) / (1 + days / 90));
  }
  for (const { item, rating } of Object.values(readRatings())) add(item, RATING_WEIGHT[rating]);
  return { weights, strongest: Math.max(0, ...weights.values()), signals: counted.size };
}

/** One look at the viewer's taste, to score any number of titles with. */
export function matcher(): (item: TitleSummary) => number | null {
  const profile = taste();
  return (item) => {
    // Two titles aren't a taste yet, and a thumbs-down needs no percentage.
    if (profile.signals < 3 || profile.strongest <= 0) return null;
    if (ratingOf(item.mediaType, item.id) === "down") return null;
    const fits = genreParts(item)
      .map((part) => (profile.weights.get(part) ?? 0) / profile.strongest)
      .sort((a, b) => b - a)
      .slice(0, 2);
    if (!fits.length) return null;
    const fit = Math.max(0, fits.reduce((sum, value) => sum + value, 0) / fits.length);
    const quality = Math.min(1, Math.max(0, (item.voteAverage - 5) / 4));
    return Math.round(52 + 32 * fit + 15 * quality);
  };
}

/** "Dune: Part Two" and "Dune: Prophecy" belong together. */
function franchise(title: string): string {
  return title.toLowerCase().split(/[:–—]| - | part /)[0]!.trim();
}

export function similarTo(item: TitleSummary, limit = 9): TitleSummary[] {
  const items = allTitles();
  const frequency = new Map<string, number>();
  for (const entry of items) {
    for (const part of genreParts(entry)) frequency.set(part, (frequency.get(part) ?? 0) + 1);
  }
  // Sharing "Western" says more than sharing "Drama".
  const rarity = (part: string): number => Math.log(1 + items.length / (frequency.get(part) ?? 1));
  const own = genreParts(item);
  const weigh = (parts: string[]): number => parts.reduce((sum, part) => sum + rarity(part), 0);
  const ownWeight = weigh(own);
  const series = franchise(item.title);
  return items
    .filter((entry) => entry.id !== item.id || entry.mediaType !== item.mediaType)
    .filter((entry) => ratingOf(entry.mediaType, entry.id) !== "down")
    .map((entry) => {
      const parts = genreParts(entry);
      const overlap = weigh(parts.filter((part) => own.includes(part)));
      const related = series.length > 3 && franchise(entry.title) === series;
      const score =
        (overlap ? overlap / Math.sqrt(ownWeight * weigh(parts)) : 0) +
        (overlap && entry.mediaType === item.mediaType ? 0.12 : 0) +
        (overlap ? entry.voteAverage / 100 : 0) +
        (related ? 1 : 0);
      return { entry, score };
    })
    .filter(({ score }) => score > 0.3)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ entry }) => entry);
}

// ---------- Rows ----------

export type RowStyle = "poster" | "wide" | "ranked" | "continue";

export interface PageRow {
  id: string;
  title: string;
  style: RowStyle;
  items: TitleSummary[];
  /** Where "See all" leads. */
  href: string | null;
}

/** Fewer than this and a row looks unfinished. */
const ROW_MINIMUM = 6;
const GENRE_ROWS = 4;

function becauseRow(): PageRow | null {
  const watched = Object.values(readHistory())
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((record) => ({ item: record.item, reason: "watched" }));
  const liked = Object.values(readRatings())
    .filter((entry) => entry.rating !== "down")
    .map((entry) => ({ item: entry.item, reason: "liked" }));
  for (const { item, reason } of [...watched, ...liked]) {
    if (ratingOf(item.mediaType, item.id) === "down") continue;
    const items = similarTo(item, 30).filter(t => !readHistory()[titleKey(t.mediaType,t.id)]).slice(0,18);
    if (items.length < ROW_MINIMUM) continue;
    return {
      id: "because",
      title: `Because you ${reason} ${item.title}`,
      style: "poster",
      items,
      href: "/browse/because",
    };
  }
  return null;
}

function picksRow(): PageRow | null {
  const match = matcher();
  const history = readHistory();
  const candidates = allTitles()
    .filter((item) => !history[titleKey(item.mediaType, item.id)])
    .map((item) => ({ item, score: match(item) ?? 0 }))
    .filter(({ score }) => score >= 70)
    .sort((a, b) => b.score - a.score)
    .map(({ item }) => item);
  // Keep related franchises together on their own page and vary the first screen.
  const items: TitleSummary[] = [];
  const seen = new Set<string>();
  for (const item of candidates) {
    const series = franchise(item.title);
    if (seen.has(series)) continue;
    seen.add(series);
    items.push(item);
    if (items.length === 20) break;
  }
  if (items.length < ROW_MINIMUM) return null;
  return { id: "picks", title: "Top Picks for You", style: "poster", items, href: "/browse/picks" };
}

function againRow(): PageRow | null {
  const items = finishedTitles().filter((item) => ratingOf(item.mediaType, item.id) !== "down");
  if (items.length < 3) return null;
  return { id: "again", title: "Watch It Again", style: "poster", items, href: "/browse/again" };
}

const plural: Record<string, string> = {
  Comedy: "Comedies",
  Documentary: "Documentaries",
  Drama: "Dramas",
  Mystery: "Mysteries",
  Romance: "Romances",
  Soap: "Soaps",
  Talk: "Talk Shows",
  Thriller: "Thrillers",
  Western: "Westerns",
};

export const genreTitle = (genre: string): string => plural[genre] ?? genre;

const genreId = (genre: string): string =>
  `genre-${genre.toLowerCase().replace(/[^a-z]+/g, "-")}`;

const genreRow = (genre: string, items: TitleSummary[]): PageRow => ({
  id: genreId(genre),
  title: genreTitle(genre),
  style: "poster",
  items: items.filter((item) => genreParts(item).includes(genre)),
  href: `/browse/${genreId(genre)}`,
});

/** Genre rows for the bottom of the home page, skipping what other rows already cover. */
function genreRows(): PageRow[] {
  const items = allTitles();
  const covered = (genre: string): boolean =>
    Boolean(home?.rows.some((row) => row.title.toLowerCase().includes(genre.toLowerCase())));
  return genrePartsOf(items, 9)
    .filter((genre) => genre !== "Drama" && !covered(genre))
    .slice(0, GENRE_ROWS)
    .map((genre) => genreRow(genre, items));
}

/** Alternate poster rows with landscape ones, where every title has a backdrop. */
function varied(rows: PageRow[]): PageRow[] {
  let plain = 0;
  return rows.map((row) => {
    if (row.style !== "poster" || row.id === "my-list") return row;
    const wide = plain++ % 2 === 0 && row.items.every((item) => item.backdropPath);
    return wide ? { ...row, style: "wide" } : row;
  });
}

const fromCatalog = (row: CatalogRow): PageRow => ({
  id: row.id,
  title: row.title,
  style: row.ranked ? "ranked" : "poster",
  items: row.ranked ? row.items.slice(0, 10) : row.items,
  href: row.ranked ? "/new?tab=top" : `/browse/${row.id}`,
});

export function homeRows(includeHidden = false): PageRow[] {
  if (!home) return [];
  const catalog = home.rows.filter((row) => row.id !== "my-list" && row.items.length).map(fromCatalog);
  const [first, ...others] = catalog;
  const list = readList();
  const rows: (PageRow | null | undefined)[] = [
    {
      id: "continue",
      title: "Continue Watching",
      style: "continue",
      items: continueWatching().map((entry) => entry.item),
      href: null,
    },
    first,
    ...Object.entries(collections()).map(([id,list]):PageRow => ({id:"list-"+id,title:list.name,items:list.items,style:"poster",href:"/my-list"})),
    picksRow(),
    { id: "my-list", title: "My List", style: "poster", items: list, href: "/my-list" },
    ...others.slice(0, 1),
    becauseRow(),
    ...others.slice(1),
    againRow(),
    ...genreRows(),
  ];
  const {rowOrder=[],hiddenRows=[]} = preferences();
  const rank = (id:string) => rowOrder.includes(id) ? rowOrder.indexOf(id) : rowOrder.length;
  return varied(rows.filter((row): row is PageRow => !!row?.items.length && (includeHidden || !hiddenRows.includes(row.id)))
    .sort((a,b) => rank(a.id)-rank(b.id)));
}

export function customizeRow(id:string, action:"up"|"down"|"toggle") {
  const order = homeRows(true).map(row => row.id);
  const index = order.indexOf(id);
  if (index < 0) return;
  const hidden = preferences().hiddenRows ?? [];
  if (action === "toggle") {
    setPreferences({hiddenRows:hidden.includes(id) ? hidden.filter(k => k!==id) : [...hidden,id]});
  } else {
    order.splice(index,1);
    order.splice(Math.max(0,index+(action==="up"?-1:1)),0,id);
    setPreferences({rowOrder:order});
  }
}

/** A row by its address, for "See all". Every genre has one, on the home page or not. */
export function findRow(id: string): PageRow | null {
  const row = homeRows(true).find((entry) => entry.id === id);
  if (row) return row;
  const items = allTitles();
  const genre = genrePartsOf(items).find((part) => genreId(part) === id);
  return genre ? genreRow(genre, items) : null;
}

/** Genres across films and series, with the address of the page that lists each. */
export function genreIndex(): { name: string; href: string }[] {
  return genrePartsOf(allTitles(), 4).map((genre) => ({
    name: genre,
    href: `/browse/${genreId(genre)}`,
  }));
}

/** The rows of the Movies and TV pages. */
export function browseRows(mediaType: MediaType): PageRow[] {
  if (!home) return [];
  const rows: PageRow[] = [];
  for (const row of home.rows) {
    const items = ofType(row.items, mediaType);
    if (row.id === "my-list" || items.length < ROW_MINIMUM) continue;
    const mixed = items.length !== row.items.length;
    rows.push({
      id: row.id,
      title: row.title,
      style: "poster",
      items,
      href: mixed ? null : `/browse/${row.id}`,
    });
  }
  const items = ofType(allTitles(), mediaType);
  for (const genre of genresOf(items, ROW_MINIMUM)) {
    rows.push({
      id: genreId(genre),
      title: genreTitle(genre),
      style: "poster",
      items: items.filter((item) => item.genres.includes(genre)),
      href: browsePath(mediaType, { genre }),
    });
  }
  return varied(rows);
}

/** Titles for the top of the Movies and TV pages. */
export function featured(mediaType: MediaType, genre: string | null): TitleSummary[] {
  const trending = rankedRow()?.items ?? [];
  const seen = new Set<string>();
  return [...trending, ...allTitles()]
    .filter((item) => item.mediaType === mediaType && item.backdropPath && item.overview)
    .filter((item) => !genre || item.genres.includes(genre))
    .filter((item) => {
      const key = titleKey(item.mediaType, item.id);
      return !seen.has(key) && seen.add(key);
    })
    .slice(0, 5);
}

/** Something to watch tonight: weighted towards the viewer's taste, never something already seen. */
export function surprise(): TitleSummary | null {
  const match = matcher();
  const history = readHistory();
  const pool = allTitles().filter(
    (item) =>
      item.backdropPath &&
      item.voteAverage >= 6.5 &&
      !history[titleKey(item.mediaType, item.id)] &&
      ratingOf(item.mediaType, item.id) !== "down",
  );
  const weights = pool.map((item) => ((match(item) ?? 70) / 100) ** 4);
  let pick = Math.random() * weights.reduce((sum, weight) => sum + weight, 0);
  for (const [index, weight] of weights.entries()) {
    pick -= weight;
    if (pick <= 0) return pool[index]!;
  }
  return pool.at(-1) ?? null;
}

/** Not out yet, going by its release date. */
export function comingDate(detail: TitleDetail | null): Date | null {
  if (!detail?.releaseDate) return null;
  const date = new Date(`${detail.releaseDate}T00:00:00`);
  return date.getTime() > Date.now() ? date : null;
}
