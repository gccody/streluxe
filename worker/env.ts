export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  TMDB_READ_TOKEN?: string;
  TMDB_API_KEY?: string;
  TMDB_REGION?: string;
  STREAM_PROXY_SECRET?: string;
  STREAM_CACHE_TTL_SECONDS?: string;
  BROWSER_RESOLVER_URL?: string;
  BROWSER_TOKEN?: string;
  ADMIN_TOKEN?: string;
}
