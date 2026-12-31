import type {
  CastMember,
  CatalogRow,
  HomeResponse,
  LibraryPage,
  MediaType,
  ProviderGroup,
  SearchResponse,
  SeasonSummary,
  TitleDetail,
  TitleSummary,
  WatchProviders,
} from "../shared/types";
import type { Env } from "./env";

const API_BASE = "https://api.themoviedb.org/3";

interface TmdbTitle {
  id: number;
  media_type?: string;
  title?: string;
  name?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  release_date?: string | null;
  first_air_date?: string | null;
  vote_average?: number;
  original_language?: string;
  adult?: boolean;
  genre_ids?: number[];
}

interface TmdbList {
  results?: TmdbTitle[];
}

interface TmdbProvider {
  provider_id: number;
  provider_name: string;
  logo_path?: string | null;
}

interface TmdbRegionProviders {
  link?: string;
  flatrate?: TmdbProvider[];
  free?: TmdbProvider[];
  ads?: TmdbProvider[];
  rent?: TmdbProvider[];
  buy?: TmdbProvider[];
}

interface TmdbCast {
  id: number;
  name?: string;
  character?: string;
  profile_path?: string | null;
}

interface TmdbSeason {
  season_number: number;
  name?: string;
  episode_count?: number;
  air_date?: string | null;
  poster_path?: string | null;
}

interface TmdbVideo {
  key?: string;
  site?: string;
  type?: string;
}

interface TmdbImage {
  file_path?: string;
  iso_639_1?: string | null;
  vote_average?: number;
}

interface TmdbImages {
  logos?: TmdbImage[];
  posters?: TmdbImage[];
}

interface TmdbDetail extends TmdbTitle {
  images?: TmdbImages;
  tagline?: string;
  status?: string;
  runtime?: number | null;
  episode_run_time?: number[];
  number_of_seasons?: number | null;
  genres?: { id: number; name: string }[];
  credits?: { cast?: TmdbCast[]; crew?: { id: number; name: string; job: string }[] };
  created_by?: { id: number; name: string }[];
  recommendations?: TmdbList;
  belongs_to_collection?: { id: number; name: string };
  next_episode_to_air?: { air_date?: string; episode_number: number; season_number: number; name?: string };
  last_episode_to_air?: { air_date?: string; episode_number: number; season_number: number; name?: string };
  seasons?: TmdbSeason[];
  videos?: { results?: TmdbVideo[] };
  "watch/providers"?: { results?: Record<string, TmdbRegionProviders> };
}

/** TMDB's fixed genre ids. List endpoints only return ids, so names are resolved here. */
const GENRE_NAMES: Record<number, string> = {
  12: "Adventure",
  14: "Fantasy",
  16: "Animation",
  18: "Drama",
  27: "Horror",
  28: "Action",
  35: "Comedy",
  36: "History",
  37: "Western",
  53: "Thriller",
  80: "Crime",
  99: "Documentary",
  878: "Sci-Fi",
  9648: "Mystery",
  10402: "Music",
  10749: "Romance",
  10751: "Family",
  10752: "War",
  10759: "Action & Adventure",
  10762: "Kids",
  10763: "News",
  10764: "Reality",
  10765: "Sci-Fi & Fantasy",
  10766: "Soap",
  10767: "Talk",
  10768: "War & Politics",
  10770: "TV Movie",
};

const LOGO_LANGUAGES = "en,null";

export function tmdbConfigured(env: Env): boolean {
  return Boolean(env.TMDB_READ_TOKEN || env.TMDB_API_KEY);
}

class TmdbError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function tmdbGet<T>(
  env: Env,
  path: string,
  params: Record<string, string> = {},
): Promise<T> {
  const url = new URL(`${API_BASE}${path}`);
  url.searchParams.set("language", "en-US");
  for (const [key, value] of Object.entries(params)) {
    if (value) url.searchParams.set(key, value);
  }
  const headers: Record<string, string> = { Accept: "application/json" };
  if (env.TMDB_READ_TOKEN) {
    headers.Authorization = `Bearer ${env.TMDB_READ_TOKEN}`;
  } else if (env.TMDB_API_KEY) {
    url.searchParams.set("api_key", env.TMDB_API_KEY);
  } else {
    throw new Error("TMDB is not configured");
  }
  const res = await fetch(url.toString(), { headers, cf: { cacheTtl: 300, cacheEverything: true } });
  if (!res.ok) {
    let detail = "";
    try {
      const body = (await res.json()) as { status_message?: string };
      detail = body.status_message ? `: ${body.status_message}` : "";
    } catch {
      // Ignore non-JSON error bodies.
    }
    throw new TmdbError(`TMDB ${path} returned HTTP ${res.status}${detail}`, res.status);
  }
  return (await res.json()) as T;
}

export async function tmdbImdbId(env: Env, type: MediaType, id: number) {
  const data = await tmdbGet<{ imdb_id?: string }>(env, `/${type}/${id}/external_ids`);
  return data.imdb_id;
}

function yearOf(raw: { release_date?: string | null; first_air_date?: string | null }): string | null {
  const date = raw.release_date || raw.first_air_date || "";
  return /^\d{4}/.test(date) ? date.slice(0, 4) : null;
}

export function normalizeSummary(
  raw: TmdbTitle,
  fallbackType?: MediaType,
): TitleSummary | null {
  const mediaType: MediaType | null =
    raw.media_type === "movie" || raw.media_type === "tv"
      ? raw.media_type
      : raw.media_type === "person"
        ? null
        : (fallbackType ?? null);
  if (!mediaType) return null;
  const title = raw.title || raw.name;
  if (!title) return null;
  return {
    id: raw.id,
    mediaType,
    title,
    overview: raw.overview ?? "",
    posterPath: raw.poster_path ?? null,
    backdropPath: raw.backdrop_path ?? null,
    language: raw.original_language,
    year: yearOf(raw),
    voteAverage: typeof raw.vote_average === "number" ? raw.vote_average : 0,
    genres: (raw.genre_ids ?? []).map((id) => GENRE_NAMES[id]).filter(Boolean),
  };
}

/** Best title logo: English first, then highest rated. SVGs are skipped (TMDB can't resize them). */
function pickLogo(images: TmdbImages | undefined): string | null {
  const logos = (images?.logos ?? []).filter(
    (logo) => logo.file_path && !logo.file_path.endsWith(".svg"),
  );
  logos.sort(
    (a, b) =>
      Number(b.iso_639_1 === "en") - Number(a.iso_639_1 === "en") ||
      (b.vote_average ?? 0) - (a.vote_average ?? 0),
  );
  return logos[0]?.file_path ?? null;
}

/** The best poster without words on it: TMDB files those under no language. */
function pickPlainPoster(images: TmdbImages): string | null {
  const posters = (images.posters ?? []).filter((poster) => poster.file_path && !poster.iso_639_1);
  posters.sort((a, b) => (b.vote_average ?? 0) - (a.vote_average ?? 0));
  return posters[0]?.file_path ?? null;
}

/** Logos are decoration, so a failed lookup falls back to the plain title. */
async function withLogo(env: Env, item: TitleSummary): Promise<TitleSummary> {
  try {
    const images = await tmdbGet<TmdbImages>(env, `/${item.mediaType}/${item.id}/images`, {
      include_image_language: LOGO_LANGUAGES,
    });
    return { ...item, logoPath: pickLogo(images), plainPosterPath: pickPlainPoster(images) };
  } catch {
    return item;
  }
}

function normalizeList(data: TmdbList, fallbackType?: MediaType): TitleSummary[] {
  const out: TitleSummary[] = [];
  const seen = new Set<string>();
  for (const item of data.results ?? []) {
    if (item.adult) continue;
    const normalized = normalizeSummary(item, fallbackType);
    if (!normalized) continue;
    const key = `${normalized.mediaType}:${normalized.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(normalized);
  }
  return out;
}

function interleave(a: TitleSummary[], b: TitleSummary[]): TitleSummary[] {
  const out: TitleSummary[] = [];
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i++) {
    if (a[i]) out.push(a[i]);
    if (b[i]) out.push(b[i]);
  }
  return out;
}

export async function tmdbHome(env: Env, region: string): Promise<HomeResponse> {
  const [trending, popularMovies, popularTv, topMovies, topTv, nowPlaying] = await Promise.all([
    tmdbGet<TmdbList>(env, "/trending/all/week"),
    tmdbGet<TmdbList>(env, "/movie/popular", { page: "1" }),
    tmdbGet<TmdbList>(env, "/tv/popular", { page: "1" }),
    tmdbGet<TmdbList>(env, "/movie/top_rated", { page: "1" }),
    tmdbGet<TmdbList>(env, "/tv/top_rated", { page: "1" }),
    tmdbGet<TmdbList>(env, "/movie/now_playing", { page: "1", region }),
  ]);

  const trendingItems = normalizeList(trending);
  const rows: CatalogRow[] = [
    { id: "trending", title: "Trending Now", items: trendingItems, ranked: true },
    { id: "my-list", title: "My List", items: [] },
    { id: "popular-movies", title: "Popular Movies", items: normalizeList(popularMovies, "movie") },
    { id: "popular-tv", title: "Popular TV Shows", items: normalizeList(popularTv, "tv") },
    { id: "top-rated", title: "Top Rated", items: interleave(normalizeList(topMovies, "movie"), normalizeList(topTv, "tv")) },
    { id: "new-releases", title: "New Releases", items: normalizeList(nowPlaying, "movie") },
  ].filter((row) => row.items.length > 0);

  const heroSeen = new Set<string>();
  const featured = trendingItems
    .filter((item) => {
      if (!item.backdropPath) return false;
      const key = `${item.mediaType}:${item.id}`;
      if (heroSeen.has(key)) return false;
      heroSeen.add(key);
      return true;
    })
    .slice(0, 5);
  const hero = await Promise.all(featured.map((item) => withLogo(env, item)));

  return { source: "tmdb", hero, rows };
}

export async function tmdbSearch(env: Env, query: string): Promise<SearchResponse> {
  const data = await tmdbGet<TmdbList>(env, "/search/multi", {
    query,
    include_adult: "false",
    page: "1",
  });
  const people = (data.results ?? []).filter(t => t.media_type === "person" && t.name && !t.adult)
    .map(t => ({ id: t.id, name: t.name! }));
  return { source: "tmdb", results: normalizeList(data).slice(0, 40), people };
}

function normalizeProviders(raw: TmdbRegionProviders | undefined): WatchProviders {
  const group = (items: TmdbProvider[] | undefined): ProviderGroup[] => {
    const out: ProviderGroup[] = [];
    const seen = new Set<number>();
    for (const item of items ?? []) {
      if (seen.has(item.provider_id)) continue;
      seen.add(item.provider_id);
      out.push({
        id: String(item.provider_id),
        name: item.provider_name,
        logoPath: item.logo_path ?? null,
      });
    }
    return out;
  };
  return {
    link: raw?.link ?? null,
    flatrate: group(raw?.flatrate),
    free: group(raw?.free),
    ads: group(raw?.ads),
    rent: group(raw?.rent),
    buy: group(raw?.buy),
  };
}

function pickTrailer(videos: TmdbVideo[] | undefined): string | null {
  const youtube = (videos ?? []).filter((v) => v.site === "YouTube" && v.key);
  const trailer =
    youtube.find((v) => v.type === "Trailer") ?? youtube.find((v) => v.type === "Teaser") ?? youtube[0];
  return trailer?.key ?? null;
}

export async function tmdbDetail(
  env: Env,
  mediaType: MediaType,
  id: number,
  region: string,
): Promise<TitleDetail | null> {
  let raw: TmdbDetail;
  try {
    raw = await tmdbGet<TmdbDetail>(env, `/${mediaType}/${id}`, {
      append_to_response: "credits,watch/providers,videos,images,recommendations",
      include_image_language: LOGO_LANGUAGES,
    });
  } catch (error) {
    if (error instanceof TmdbError && error.status === 404) return null;
    throw error;
  }
  const summary = normalizeSummary({ ...raw, media_type: mediaType }, mediaType);
  if (!summary) return null;
  const releaseDate = raw.release_date || raw.first_air_date || null;
  const cast: CastMember[] = (raw.credits?.cast ?? []).slice(0, 12).map((member) => ({
    id: member.id,
    name: member.name ?? "Unknown",
    character: member.character ?? "",
    profilePath: member.profile_path ?? null,
  }));
  const regionData = raw["watch/providers"]?.results?.[region];
  const seasons: SeasonSummary[] = (raw.seasons ?? [])
    .filter((season) => season.season_number > 0)
    .map((season) => ({
      seasonNumber: season.season_number,
      name: season.name ?? `Season ${season.season_number}`,
      episodeCount: season.episode_count ?? 0,
      airDate: season.air_date ?? null,
      posterPath: season.poster_path ?? null,
    }));
  return {
    ...summary,
    recommendations: normalizeList(raw.recommendations ?? {}, mediaType),
    collection: raw.belongs_to_collection ? { id: raw.belongs_to_collection.id, name: raw.belongs_to_collection.name } : undefined,
    directors: (mediaType === "tv" ? raw.created_by ?? [] : raw.credits?.crew?.filter(c => c.job === "Director") ?? [])
      .map(({ id, name }) => ({ id, name })),
    nextAir: raw.next_episode_to_air?.air_date ? {
      date: raw.next_episode_to_air.air_date, season: raw.next_episode_to_air.season_number,
      episode: raw.next_episode_to_air.episode_number, name: raw.next_episode_to_air.name ?? "",
    } : undefined,
    lastAir: raw.last_episode_to_air?.air_date ? {
      date: raw.last_episode_to_air.air_date, season: raw.last_episode_to_air.season_number,
      episode: raw.last_episode_to_air.episode_number, name: raw.last_episode_to_air.name ?? "",
    } : undefined,
    logoPath: pickLogo(raw.images),
    tagline: raw.tagline ?? "",
    status: raw.status ?? "",
    releaseDate,
    runtime: mediaType === "movie" ? (raw.runtime ?? null) : (raw.episode_run_time?.[0] ?? null),
    numberOfSeasons: mediaType === "tv" ? (raw.number_of_seasons ?? null) : null,
    genres: (raw.genres ?? []).map((g) => g.name),
    cast,
    providers: normalizeProviders(regionData),
    trailerKey: pickTrailer(raw.videos?.results),
    seasons: mediaType === "tv" ? seasons : [],
    source: "tmdb",
  };
}

export async function tmdbLibrary(env: Env, kind: "collection" | "person", id: number): Promise<LibraryPage> {
  if (kind === "collection") {
    const data = await tmdbGet<{ name: string; overview?: string; parts: TmdbTitle[] }>(env, "/collection/" + id);
    const parts = data.parts.sort((a, b) => (a.release_date || "9999").localeCompare(b.release_date || "9999"));
    return { name: data.name, description: data.overview ?? "", items: normalizeList({ results: parts }, "movie") };
  }
  const person = await tmdbGet<{
    name: string; biography?: string;
    combined_credits: { cast?: TmdbTitle[]; crew?: (TmdbTitle & { job: string })[] };
  }>(env, "/person/" + id, { append_to_response: "combined_credits" });
  const credits = person.combined_credits;
  const titles = [...(credits.cast ?? []), ...(credits.crew ?? []).filter(t => ["Director","Creator"].includes(t.job))];
  titles.sort((a, b) => (yearOf(b) ?? "").localeCompare(yearOf(a) ?? ""));
  return { name: person.name, description: person.biography ?? "", items: normalizeList({ results: titles }) };
}

export async function tmdbRuntime(env: Env, media: MediaType, id: number) {
  const raw = await tmdbGet<TmdbDetail>(env, "/" + media + "/" + id);
  return raw.runtime ?? raw.episode_run_time?.[0] ?? 0;
}
