import type { MediaType, TitleSummary } from "./types";

const MAX_HISTORY = 200;

export function titleKey(mediaType: MediaType, id: number): string {
  return `${mediaType}:${id}`;
}

/** Only what a card needs, however much detail came with the title. */
export function summaryOf(item: TitleSummary): TitleSummary {
  return {
    id: item.id,
    mediaType: item.mediaType,
    title: item.title,
    overview: item.overview ?? "",
    posterPath: item.posterPath ?? null,
    backdropPath: item.backdropPath ?? null,
    year: item.year ?? null,
    voteAverage: item.voteAverage ?? 0,
    genres: item.genres ?? [],
  };
}

export interface PartProgress {
  /** Older clients stored only a title timestamp. */
  updatedAt?: number;
  position: number;
  duration: number;
  done: boolean;
}

export interface SeasonLength {
  number: number;
  episodes: number;
}

export interface WatchRecord {
  item: TitleSummary;
  updatedAt: number;
  /** The episode watched last; null for films. */
  season: number | null;
  episode: number | null;
  parts: Record<string, PartProgress>;
  /** Season lengths, so the next episode is known without asking the API. */
  seasons: SeasonLength[];
}

export interface Episode {
  season: number;
  episode: number;
}

export const partKey = (season: number | null, episode: number | null): string =>
  season === null || episode === null ? "film" : `${season}x${episode}`;

/** Below this it was only a glance: it isn't worth resuming, and doesn't move the viewer's place. */
const STARTED_SECONDS = 30;

/** Finished once only the credits are left. */
export function isFinished(position: number, duration: number): boolean {
  if (duration <= 0) return false;
  return duration - position <= Math.min(Math.max(45, duration * 0.05), duration * 0.1);
}

export function nextEpisode(seasons: SeasonLength[], current: Episode): Episode | null {
  const season = seasons.find((entry) => entry.number === current.season);
  if (season && current.episode < season.episodes) {
    return { season: current.season, episode: current.episode + 1 };
  }
  const following = seasons.find((entry) => entry.number > current.season);
  return following ? { season: following.number, episode: 1 } : null;
}

export interface ProgressEdit {
  profileId?: string;
  updatedAt?: number;
  item: TitleSummary;
  season: number | null;
  episode: number | null;
  position: number;
  duration: number;
  seasons?: SeasonLength[];
}

export function applyProgress(history: Record<string, WatchRecord>, input: ProgressEdit) {
  const { item, season, episode, position, duration } = input;
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(position)) return;
  const updatedAt = input.updatedAt ?? Date.now();
  if (!Number.isSafeInteger(updatedAt) || updatedAt <= 0) return;
  const key = titleKey(item.mediaType, item.id);
  const record = history[key];
  const part = partKey(season, episode);
  const place = record && partKey(record.season, record.episode);
  const previous = record?.parts[part];
  if (previous && (previous.updatedAt ?? record!.updatedAt) > updatedAt) return;
  const keepLatest = record && record.updatedAt > updatedAt;
  const underway = place === part && !record?.parts[part]?.done;
  if (!underway && position < STARTED_SECONDS && !isFinished(position, duration)) return;
  const next: Record<string, WatchRecord> = {
    ...history,
    [key]: {
      item: summaryOf(item),
      updatedAt: keepLatest ? record.updatedAt : updatedAt,
      season: keepLatest ? record.season : season,
      episode: keepLatest ? record.episode : episode,
      parts: {
        ...record?.parts,
        [part]: {
          updatedAt,
          position: Math.floor(position),
          duration: Math.floor(duration),
          done: isFinished(position, duration),
        },
      },
      seasons: input.seasons?.length ? input.seasons : (record?.seasons ?? []),
    },
  };
  const keys = Object.keys(next);
  if (keys.length > MAX_HISTORY) {
    keys.sort((a, b) => next[a]!.updatedAt - next[b]!.updatedAt);
    for (const old of keys.slice(0, keys.length - MAX_HISTORY)) delete next[old];
  }
  return next;
}

export interface ResumePoint {
  season: number | null;
  episode: number | null;
  /** Seconds in; 0 for an episode that hasn't been started. */
  position: number;
  duration: number;
}

export function resumeFrom(record: WatchRecord): ResumePoint | null {
  const part = record.parts[partKey(record.season, record.episode)];
  if (part && !part.done) {
    return {
      season: record.season,
      episode: record.episode,
      position: part.position,
      duration: part.duration,
    };
  }
  if (record.season === null || record.episode === null) return null;
  const next = nextEpisode(record.seasons, { season: record.season, episode: record.episode });
  if (!next) return null;
  const started = record.parts[partKey(next.season, next.episode)];
  return {
    ...next,
    position: started && !started.done ? started.position : 0,
    duration: started?.duration ?? 0,
  };
}
