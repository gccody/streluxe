export type MediaType = "movie" | "tv";

export interface TitleSummary {
  id: number;
  mediaType: MediaType;
  title: string;
  overview: string;
  posterPath: string | null;
  backdropPath: string | null;
  /** Transparent title artwork. Only resolved for featured titles and details. */
  logoPath?: string | null;
  /** A poster without the title on it, to put that logo on. Only resolved for featured titles. */
  plainPosterPath?: string | null;
  language?: string;
  year: string | null;
  voteAverage: number;
  genres: string[];
}

export interface CatalogRow {
  id: string;
  title: string;
  items: TitleSummary[];
  ranked?: boolean;
}

export interface HomeResponse {
  source: "tmdb" | "demo";
  notice?: string;
  hero: TitleSummary[];
  rows: CatalogRow[];
}

export interface LibraryPage {
  name: string;
  description: string;
  items: TitleSummary[];
}

export interface SearchResponse {
  people?: { id: number; name: string }[];
  results: TitleSummary[];
  source: "tmdb" | "demo";
  notice?: string;
}

export interface ProviderGroup {
  id: string;
  name: string;
  logoPath: string | null;
}

export interface WatchProviders {
  link: string | null;
  flatrate: ProviderGroup[];
  free: ProviderGroup[];
  ads: ProviderGroup[];
  rent: ProviderGroup[];
  buy: ProviderGroup[];
}

export interface CastMember {
  id: number;
  name: string;
  character: string;
  profilePath: string | null;
}

export interface SeasonSummary {
  seasonNumber: number;
  name: string;
  episodeCount: number;
  airDate: string | null;
  posterPath: string | null;
}

export interface TitleDetail extends TitleSummary {
  collection?: { id: number; name: string };
  directors?: { id: number; name: string }[];
  recommendations?: TitleSummary[];
  nextAir?: { date: string; season: number; episode: number; name: string };
  lastAir?: { date: string; season: number; episode: number; name: string };
  tagline: string;
  status: string;
  releaseDate: string | null;
  runtime: number | null;
  numberOfSeasons: number | null;
  genres: string[];
  cast: CastMember[];
  providers: WatchProviders;
  trailerKey: string | null;
  seasons: SeasonSummary[];
  source: "tmdb" | "demo";
  notice?: string;
}

export type StreamFormat = "hls" | "mp4" | "webm" | "mkv" | "file";

export interface WatchStream {
  audioLanguages?: string[];
  id: number;
  source: string;
  provider: string;
  label: string;
  quality: number;
  qualityLabel: string;
  format: StreamFormat;
  playUrl: string;
  size: number | null;
  duration: number | null;
  bandwidth: number | null;
  width: number | null;
  height: number | null;
  checkedAt: number;
}

export interface SourceError {
  source: string;
  message: string;
}

export interface WatchResponse {
  mediaType: MediaType;
  id: number;
  season: number | null;
  episode: number | null;
  title: string | null;
  streams: WatchStream[];
  partial?: boolean;
  errors: SourceError[];
  cached: boolean;
  resolvedAt: number;
  expiresAt: number;
}

export interface ListSource {
  id: number;
  name: string;
  type: "index" | "m3u" | "static" | "html";
  url: string | null;
  headers: Record<string, string>;
  maxDepth: number;
  config: Record<string, unknown>;
  enabled: boolean;
  itemCount: number;
  scannedAt: number | null;
  scanError: string | null;
}

export interface ApiError {
  error: string;
}

export interface SubtitleOffer {
  language: string;
  iso3: string;
  label: string;
  /** Signed basename on this stream, without a file extension. */
  file: string;
}
