import type {
  ApiError,
  HomeResponse,
  MediaType,
  SearchResponse,
  TitleDetail,
  WatchResponse,
} from "../../shared/types";
import { online, request, restart } from "./platform";
import { titleKey } from "./store";

export class RequestError extends Error {
  constructor(
    message: string,
    /** HTTP status, or 0 when the server couldn't be reached at all. */
    readonly status: number,
  ) {
    super(message);
  }
}

export function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

/** What went wrong, for the person looking at the page. */
export function explain(error: unknown): string {
  if (!online()) return "You’re offline. Check your connection, then try again.";
  if (error instanceof RequestError) {
    if (error.status === 0) return "Streluxe couldn’t be reached. Check your connection, then try again.";
    if (error.status === 404) return "It may have been removed, or the link is wrong.";
    if (error.status === 429) return "Too many requests at once. Wait a moment, then try again.";
  }
  return "The catalog didn’t answer as expected. Try again in a moment.";
}

export async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await request(url, { signal, headers: { Accept: "application/json" } });
  } catch (error) {
    if (isAbort(error)) throw error;
    throw new RequestError(error instanceof Error ? error.message : String(error), 0);
  }
  if (res.status === 401) restart();
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as ApiError;
      if (body.error) message = body.error;
    } catch {
      // Ignore parse errors and keep the generic message.
    }
    throw new RequestError(message, res.status);
  }
  return (await res.json()) as T;
}

export function fetchHome(signal?: AbortSignal): Promise<HomeResponse> {
  return getJson<HomeResponse>("/api/home", signal);
}

export function fetchSearch(query: string, signal?: AbortSignal): Promise<SearchResponse> {
  return getJson<SearchResponse>(`/api/search?q=${encodeURIComponent(query)}`, signal);
}

/**
 * Title details are asked for early (a resting mouse, the slide coming up) and
 * then again when they are needed, so they are kept for the rest of the visit.
 */
const loaded = new Map<string, TitleDetail>();
const expires = new Map<string, number>();
const loading = new Map<string, Promise<TitleDetail>>();

export function fetchTitle(mediaType: MediaType, id: number): Promise<TitleDetail> {
  const key = titleKey(mediaType, id);
  const known = loaded.get(key);
  if (known && (expires.get(key) ?? 0)>Date.now()) return Promise.resolve(known);
  const pending = loading.get(key);
  if (pending) return pending;
  const request = getJson<TitleDetail>(`/api/title/${mediaType}/${id}`)
    .then((detail) => {
      // List endpoints say "Sci-Fi"; keep one name for it everywhere.
      detail.genres = detail.genres.map((genre) => (genre === "Science Fiction" ? "Sci-Fi" : genre));
      loaded.set(key, detail);
      expires.set(key, Date.now()+3600000);
      return detail;
    })
    .finally(() => loading.delete(key));
  loading.set(key, request);
  return request;
}

/** Details we already have, without waiting. */
export function loadedTitle(mediaType: MediaType, id: number): TitleDetail | null {
  return loaded.get(titleKey(mediaType, id)) ?? null;
}

export interface WatchOptions {
  title?: string | null;
  year?: string | null;
  runtime?: number | null;
  season?: number | null;
  episode?: number | null;
  refresh?: boolean;
  language?: string;
  fast?: boolean;
  snapshot?: boolean;
  signal?: AbortSignal;
}

export function fetchWatch(
  mediaType: MediaType,
  id: number,
  options: WatchOptions = {},
): Promise<WatchResponse> {
  const params = new URLSearchParams();
  if (options.title) params.set("title", options.title);
  if (options.year) params.set("year", options.year);
  if (typeof options.runtime === "number" && options.runtime > 0) {
    params.set("runtime", String(options.runtime));
  }
  if (mediaType === "tv") {
    params.set("season", String(options.season ?? 1));
    params.set("episode", String(options.episode ?? 1));
  }
  if (options.language) params.set("language", options.language);
  if (options.fast) params.set("fast", "1");
  if (options.snapshot) params.set("snapshot", "1");
  if (options.refresh) params.set("refresh", "1");
  const query = params.toString();
  return getJson<WatchResponse>(
    `/api/watch/${mediaType}/${id}${query ? `?${query}` : ""}`,
    options.signal,
  );
}
