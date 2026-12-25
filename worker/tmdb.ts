import type {
  CastMember,
  CatalogRow,
  HomeResponse,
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

interface TmdbDetail extends TmdbTitle {
  tagline?: string;
  status?: string;
  runtime?: number | null;
  episode_run_time?: number[];
  number_of_seasons?: number | null;
  genres?: { id: number; name: string }[];
  credits?: { cast?: TmdbCast[] };
  seasons?: TmdbSeason[];
  videos?: { results?: TmdbVideo[] };
  "watch/providers"?: { results?: Record<string, TmdbRegionProviders> };
}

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
    year: yearOf(raw),
    voteAverage: typeof raw.vote_average === "number" ? raw.vote_average : 0,
    genres: [],
  };
}

function normalizeList(data: TmdbList, fallbackType?: MediaType): TitleSummary[] {
  const out: TitleSummary[] = [];
  const seen = new Set<string>();
  for (const item of data.results ?? []) {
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
  const hero = trendingItems
    .filter((item) => {
      if (!item.backdropPath) return false;
      const key = `${item.mediaType}:${item.id}`;
      if (heroSeen.has(key)) return false;
      heroSeen.add(key);
      return true;
    })
    .slice(0, 5);

  return { source: "tmdb", hero, rows };
}

export async function tmdbSearch(env: Env, query: string): Promise<SearchResponse> {
  const data = await tmdbGet<TmdbList>(env, "/search/multi", {
    query,
    include_adult: "false",
    page: "1",
  });
  return { source: "tmdb", results: normalizeList(data).slice(0, 40) };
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
      append_to_response: "credits,watch/providers,videos",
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
