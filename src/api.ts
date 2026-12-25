import type {
  ApiError,
  HomeResponse,
  MediaType,
  SearchResponse,
  TitleDetail,
  TitleSummary,
  WatchResponse,
} from "../shared/types";

const LIST_KEY = "streluxe:my-list";

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as ApiError;
      if (body.error) message = body.error;
    } catch {
      // Ignore parse errors and keep the generic message.
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export function fetchHome(): Promise<HomeResponse> {
  return getJson<HomeResponse>("/api/home");
}

export function fetchSearch(query: string, signal?: AbortSignal): Promise<SearchResponse> {
  return getJson<SearchResponse>(`/api/search?q=${encodeURIComponent(query)}`, signal);
}

export function fetchTitle(
  mediaType: MediaType,
  id: number,
  signal?: AbortSignal,
): Promise<TitleDetail> {
  return getJson<TitleDetail>(`/api/title/${mediaType}/${id}`, signal);
}

export interface WatchOptions {
  title?: string | null;
  year?: string | null;
  runtime?: number | null;
  season?: number | null;
  episode?: number | null;
  refresh?: boolean;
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
  if (options.refresh) params.set("refresh", "1");
  const query = params.toString();
  return getJson<WatchResponse>(
    `/api/watch/${mediaType}/${id}${query ? `?${query}` : ""}`,
    options.signal,
  );
}

export function readList(): TitleSummary[] {
  try {
    const raw = localStorage.getItem(LIST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is TitleSummary =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as TitleSummary).id === "number" &&
        typeof (item as TitleSummary).title === "string" &&
        ((item as TitleSummary).mediaType === "movie" || (item as TitleSummary).mediaType === "tv"),
    );
  } catch {
    return [];
  }
}

export function writeList(items: TitleSummary[]): void {
  try {
    localStorage.setItem(LIST_KEY, JSON.stringify(items));
  } catch {
    // Private mode or storage full: the list still works for this page view.
  }
}

export function listKey(mediaType: MediaType, id: number): string {
  return `${mediaType}:${id}`;
}

export function inList(mediaType: MediaType, id: number): boolean {
  return readList().some((item) => item.mediaType === mediaType && item.id === id);
}

export function toggleList(item: TitleSummary): boolean {
  const key = listKey(item.mediaType, item.id);
  const list = readList();
  const exists = list.some((entry) => listKey(entry.mediaType, entry.id) === key);
  const next = exists
    ? list.filter((entry) => listKey(entry.mediaType, entry.id) !== key)
    : [summaryOf(item), ...list];
  writeList(next);
  return !exists;
}

export function summaryOf(item: TitleSummary): TitleSummary {
  return {
    id: item.id,
    mediaType: item.mediaType,
    title: item.title,
    overview: item.overview,
    posterPath: item.posterPath,
    backdropPath: item.backdropPath,
    year: item.year,
    voteAverage: item.voteAverage,
    genres: item.genres ?? [],
  };
}
