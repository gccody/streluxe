import { applyProgress, partKey, resumeFrom, summaryOf, titleKey, type ProgressEdit,
  type PartProgress, type ResumePoint, type SeasonLength, type WatchRecord } from "../../shared/history";
export { isFinished, nextEpisode, summaryOf, titleKey, type Episode, type PartProgress,
  type ResumePoint, type WatchRecord } from "../../shared/history";
import { viewer, persist, savedValue } from "./account";
import { onStorage } from "./platform";
import type { MediaType, SeasonSummary, TitleSummary, TitleDetail } from "../../shared/types";
import type { Track } from "../player/tracks";

/**
 * Everything Streluxe remembers about a viewer: their list, what they have
 * watched, ratings, searches and preferences. Account data syncs per profile. The active profile stays on this device.
 */

const PREFIX = "streluxe:";
const PROFILES_KEY = `${PREFIX}profiles`;
const ACTIVE_KEY = `${PREFIX}active-profile`;
const CHOSEN_KEY = `${PREFIX}profile-chosen`;
const MAIN_PROFILE = "main";
const MAX_SEARCHES = 8;

export const MAX_PROFILES = 5;

// ---------- Storage ----------

const memory = new Map<string, unknown>();
const listeners = new Set<() => void>();

const subscribers = new Set<() => void>();
export function subscribe(listener: () => void) {
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}
function notify() {
  for (const listener of subscribers) listener();
}

export function invalidateFields(fields: string[]) {
  for (const field of fields) memory.delete(PREFIX + field);
  notify();
  for (const listener of listeners) listener();
}

function load<T>(key: string, parse: (raw: unknown) => T): T {
  if (memory.has(key)) return memory.get(key) as T;
  let raw: unknown = null;
  try {
    raw = JSON.parse(viewer ? (key === ACTIVE_KEY ? sessionStorage.getItem(key + viewer.id) ?? "null" :
      savedValue(key.slice(PREFIX.length))) : localStorage.getItem(key) ?? "null");
  } catch {
    // Unreadable or blocked storage counts as empty.
  }
  const value = parse(raw);
  memory.set(key, value);
  return value;
}

function save(key: string, value: unknown): void {
  memory.set(key, value);
  notify();
  try {
    if (!viewer) localStorage.setItem(key, JSON.stringify(value));
    else if (key === ACTIVE_KEY) sessionStorage.setItem(key + viewer.id, JSON.stringify(value));
    else persist(key.slice(PREFIX.length), value);
  } catch {
    // Private mode or storage full: it still works for this visit.
  }
}

function remove(key: string): void {
  memory.delete(key);
  try {
    if (viewer) persist(key.slice(PREFIX.length), null);
    else localStorage.removeItem(key);
  } catch {
    // Nothing was stored in the first place.
  }
  notify();
}

/** Hear about changes made in another tab. */
export function onStoreChange(listener: () => void): void {
  listeners.add(listener);
}

onStorage((key) => {
  if (viewer) return;
  if (key === null) memory.clear();
  else if (key.startsWith(PREFIX)) memory.delete(key);
  else return;
  notify();
  for (const listener of listeners) listener();
});

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isType = (value: unknown): value is MediaType => value === "movie" || value === "tv";

const count = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;

function isSummary(value: unknown): value is TitleSummary {
  return (
    isObject(value) &&
    typeof value.id === "number" &&
    typeof value.title === "string" &&
    isType(value.mediaType)
  );
}

// ---------- Profiles ----------

/** Named after the colour gels that go in front of stage lights. */
export const GELS = ["amber", "fire", "pink", "violet", "blue", "steel", "moss"] as const;
export type Gel = (typeof GELS)[number];

export interface Profile {
  id: string;
  name: string;
  gel: Gel;
}

const defaultProfile = (): Profile => ({ id: MAIN_PROFILE, name: "Me", gel: "amber" });

export function profiles(): Profile[] {
  return load(PROFILES_KEY, (raw) => {
    const list = Array.isArray(raw) ? raw : [];
    const valid = list.filter(
      (p): p is Profile =>
        isObject(p) && typeof p.id === "string" && typeof p.name === "string" && GELS.includes(p.gel as Gel),
    );
    return valid.length ? valid : [defaultProfile()];
  });
}

export function activeProfile(): Profile {
  const id = load(ACTIVE_KEY, (raw) => (typeof raw === "string" ? raw : MAIN_PROFILE));
  const all = profiles();
  return all.find((profile) => profile.id === id) ?? all[0]!;
}

/** With several profiles, each new visit starts by asking who is watching. */
let chosen = false;
export function needsProfileChoice(): boolean {
  if (viewer?.kids) return !chosen;
  if (chosen) return false;
  if (profiles().length < 2) return false;
  try {
    return sessionStorage.getItem(CHOSEN_KEY + (viewer?.id ?? "")) === null;
  } catch {
    return true;
  }
}

export function selectProfile(id: string): void {
  chosen = true;
  save(ACTIVE_KEY, id);
  try {
    sessionStorage.setItem(CHOSEN_KEY + (viewer?.id ?? ""), "1");
  } catch {
    // Without session storage the question simply isn't asked.
  }
}

export function saveProfile(input: { id?: string; name: string; gel: Gel }): Profile {
  const name = input.name.trim().slice(0, 20) || "Guest";
  const all = profiles();
  const profile: Profile = {
    id: input.id ?? Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name,
    gel: input.gel,
  };
  const exists = all.some((p) => p.id === profile.id);
  save(PROFILES_KEY, exists ? all.map((p) => (p.id === profile.id ? profile : p)) : [...all, profile]);
  return profile;
}

const PROFILE_DATA = ["my-list", "progress", "ratings", "searches", "prefs", "library", "markers", "notices"] as const;
type ProfileData = (typeof PROFILE_DATA)[number];

/** The first profile keeps the original key names, so older saved lists carry over. */
function profileKey(data: ProfileData, id = activeProfile().id): string {
  return id === MAIN_PROFILE ? PREFIX + data : `${PREFIX}${id}:${data}`;
}

export function deleteProfile(id: string): void {
  const left = profiles().filter((profile) => profile.id !== id);
  if (!left.length) return;
  for (const data of PROFILE_DATA) remove(profileKey(data, id));
  save(PROFILES_KEY, left);
}

// ---------- My List ----------

export function readList(): TitleSummary[] {
  return load(profileKey("my-list"), (raw) => (Array.isArray(raw) ? raw.filter(isSummary) : []));
}

export function inList(mediaType: MediaType, id: number): boolean {
  return readList().some((item) => item.id === id && item.mediaType === mediaType);
}

/** Add or remove a title; says whether it is now in the list. */
export function toggleList(item: TitleSummary, position = 0): boolean {
  const list = readList();
  const rest = list.filter((entry) => entry.id !== item.id || entry.mediaType !== item.mediaType);
  const added = rest.length === list.length;
  if (added) rest.splice(position, 0, summaryOf(item));
  save(profileKey("my-list"), rest);
  return added;
}

export function listPosition(mediaType: MediaType, id: number): number {
  return readList().findIndex((item) => item.id === id && item.mediaType === mediaType);
}

// ---------- Ratings ----------

export type Rating = "down" | "up" | "love";

interface RatedTitle {
  rating: Rating;
  item: TitleSummary;
}

export function readRatings(): Record<string, RatedTitle> {
  return load(profileKey("ratings"), (raw) => {
    if (!isObject(raw)) return {};
    return Object.fromEntries(
      Object.entries(raw).filter(
        ([, value]) =>
          isObject(value) &&
          (value.rating === "down" || value.rating === "up" || value.rating === "love") &&
          isSummary(value.item),
      ),
    ) as unknown as Record<string, RatedTitle>;
  });
}

export function ratingOf(mediaType: MediaType, id: number): Rating | null {
  return readRatings()[titleKey(mediaType, id)]?.rating ?? null;
}

export function rate(item: TitleSummary, rating: Rating | null): void {
  const ratings = { ...readRatings() };
  const key = titleKey(item.mediaType, item.id);
  if (rating) ratings[key] = { rating, item: summaryOf(item) };
  else delete ratings[key];
  save(profileKey("ratings"), ratings);
}

// ---------- Watch progress ----------

export function readHistory(profileId?: string): Record<string, WatchRecord> {
  return load(profileKey("progress", profileId), (raw) => {
    const out: Record<string, WatchRecord> = {};
    if (!isObject(raw)) return out;
    for (const [key, value] of Object.entries(raw)) {
      if (!isObject(value) || !isSummary(value.item) || !isObject(value.parts)) continue;
      const parts: Record<string, PartProgress> = {};
      for (const [name, part] of Object.entries(value.parts)) {
        if (!isObject(part)) continue;
        parts[name] = {
          ...(count(part.updatedAt) ? { updatedAt: count(part.updatedAt) } : {}),
          position: count(part.position),
          duration: count(part.duration),
          done: part.done === true,
        };
      }
      out[key] = {
        item: value.item,
        updatedAt: count(value.updatedAt),
        season: typeof value.season === "number" ? value.season : null,
        episode: typeof value.episode === "number" ? value.episode : null,
        parts,
        seasons: (Array.isArray(value.seasons) ? value.seasons : [])
          .filter(isObject)
          .map((season) => ({ number: count(season.number), episodes: count(season.episodes) })),
      };
    }
    return out;
  });
}

export function seasonLengths(seasons: SeasonSummary[]): SeasonLength[] {
  return seasons
    .filter((season) => season.episodeCount > 0)
    .map((season) => ({ number: season.seasonNumber, episodes: season.episodeCount }))
    .sort((a, b) => a.number - b.number);
}

/** Exclude scheduled episodes until the air date, including later seasons. */
export function releasedSeasons(detail: TitleDetail): SeasonLength[] {
  const seasons = seasonLengths(detail.seasons);
  const next = detail.nextAir;
  if (!next || new Date(next.date + "T00:00:00").getTime() <= Date.now()) return seasons;
  return seasons.filter(s => s.number <= next.season)
    .map(s => s.number === next.season ? { ...s, episodes: Math.min(s.episodes, next.episode - 1) } : s)
    .filter(s => s.episodes > 0);
}

export function saveProgress(input: ProgressEdit): void {
  const next = applyProgress(readHistory(input.profileId), input);
  if (next) save(profileKey("progress", input.profileId), next);
}

export function forgetProgress(mediaType: MediaType, id: number): WatchRecord | null {
  const history = { ...readHistory() };
  const key = titleKey(mediaType, id);
  const record = history[key] ?? null;
  delete history[key];
  save(profileKey("progress"), history);
  return record;
}

/** Put back a record that was just removed. */
export function restoreProgress(record: WatchRecord): void {
  const key = titleKey(record.item.mediaType, record.item.id);
  save(profileKey("progress"), { ...readHistory(), [key]: record });
}

export function partProgress(
  mediaType: MediaType,
  id: number,
  season: number | null = null,
  episode: number | null = null,
): PartProgress | null {
  return readHistory()[titleKey(mediaType, id)]?.parts[partKey(season, episode)] ?? null;
}

/** Where to pick a title up again, or null when there is nothing left to resume. */
export function resumePoint(mediaType: MediaType, id: number): ResumePoint | null {
  const record = readHistory()[titleKey(mediaType, id)];
  return record ? resumeFrom(record) : null;
}

export interface ContinueItem extends ResumePoint {
  item: TitleSummary;
}

export function continueWatching(): ContinueItem[] {
  return Object.values(readHistory())
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .flatMap((record) => {
      const point = resumeFrom(record);
      return point ? [{ ...point, item: record.item }] : [];
    });
}

/** Titles seen to the end, most recent first. */
export function finishedTitles(): TitleSummary[] {
  return Object.values(readHistory())
    .filter((record) => !resumeFrom(record))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((record) => record.item);
}

// ---------- Searches ----------

export function recentSearches(): string[] {
  return load(profileKey("searches"), (raw) =>
    Array.isArray(raw) ? raw.filter((q): q is string => typeof q === "string") : [],
  );
}

export function rememberSearch(query: string): void {
  const clean = query.trim();
  if (clean.length < 2) return;
  const others = recentSearches().filter((q) => q.toLowerCase() !== clean.toLowerCase());
  save(profileKey("searches"), [clean, ...others].slice(0, MAX_SEARCHES));
}

export function forgetSearch(query: string): void {
  save(
    profileKey("searches"),
    recentSearches().filter((q) => q !== query),
  );
}

// ---------- Preferences ----------

export interface Preferences {
  rowOrder?: string[];
  hiddenRows?: string[];
  /** Go straight on to the next episode when one ends. */
  autoplayNext: boolean;
  bestQuality: boolean;
  zoomToFill: boolean;
  volume: number;
  muted: boolean;
  speed: number;
  /** The sound and the subtitles picked last; other titles follow as far as they have them. */
  audio: Track | null;
  subtitles: Track | null;
  subtitlesOn: boolean;
  subtitleSize: SubtitleSize;
}

export const SUBTITLE_SIZES = ["small", "medium", "large"] as const;
export type SubtitleSize = (typeof SUBTITLE_SIZES)[number];

export function preferences(): Preferences {
  return load(profileKey("prefs"), (raw) => {
    const saved = isObject(raw) ? raw : {};
    const between = (value: unknown, min: number, max: number, fallback: number): number =>
      typeof value === "number" && value >= min && value <= max ? value : fallback;
    const track = (value: unknown): Track | null =>
      isObject(value) && typeof value.label === "string" && typeof value.language === "string"
        ? { label: value.label, language: value.language }
        : null;
    return {
      rowOrder: Array.isArray(saved.rowOrder) ? saved.rowOrder : [],
      hiddenRows: Array.isArray(saved.hiddenRows) ? saved.hiddenRows : [],
      bestQuality: saved.bestQuality === true,
      zoomToFill: saved.zoomToFill === true,
      autoplayNext: saved.autoplayNext !== false,
      volume: between(saved.volume, 0, 1, 1),
      muted: saved.muted === true,
      speed: between(saved.speed, 0.25, 4, 1),
      audio: track(saved.audio),
      subtitles: track(saved.subtitles),
      subtitlesOn: saved.subtitlesOn === true,
      subtitleSize: SUBTITLE_SIZES.find((size) => size === saved.subtitleSize) ?? "medium",
    };
  });
}

export function setPreferences(changes: Partial<Preferences>): void {
  save(profileKey("prefs"), { ...preferences(), ...changes });
}

// ---------- Clearing ----------

export function clearData(data: "progress" | "searches" | "ratings" | "my-list"): void {
  remove(profileKey(data));
}

interface Collection { name:string; items:TitleSummary[] }
export function collections(): Record<string,Collection> {
  return load(profileKey("library"),raw => {
    const result: Record<string,Collection> = {};
    if (isObject(raw)) for (const [id,value] of Object.entries(raw)) {
      if (/^[a-z0-9]+$/.test(id) && isObject(value) && typeof value.name === "string" && Array.isArray(value.items))
        result[id] = {name:value.name, items:value.items.filter(isSummary)};
    }
    return result;
  });
}
export function nameList(name:string,id=Date.now().toString(36)) {
  const clean = name.trim().slice(0,40);
  if (!clean) return;
  save(profileKey("library"),{...collections(),[id]:{name:clean,items:collections()[id]?.items ?? []}});
  return id;
}
export function deleteList(id:string) {
  const lists = {...collections()};
  delete lists[id];
  save(profileKey("library"),lists);
}
export function toggleCollection(id:string,item:TitleSummary) {
  const list = collections()[id];
  if (!list) return;
  const items = list.items.filter(t => t.mediaType !== item.mediaType || t.id !== item.id);
  if (items.length === list.items.length) items.unshift(summaryOf(item));
  save(profileKey("library"),{...collections(),[id]:{...list,items}});
}

export interface Markers { start:number; end:number; credits:number }
export function markers(key: string, profileId?: string): Markers | undefined {
  return load<Record<string,Markers>>(profileKey("markers", profileId),raw => isObject(raw) ? raw as Record<string,Markers> : {})[key];
}
export function setMarkers(key:string, value:Markers) {
  const data = load(profileKey("markers"),raw => isObject(raw) ? raw : {});
  save(profileKey("markers"),{...data,[key]:value});
}
export function dismissedEpisode(id:number) {
  return load(profileKey("notices"),raw => isObject(raw) ? raw : {})[id];
}
export function dismissEpisode(id:number,code:string) {
  save(profileKey("notices"),{...load(profileKey("notices"),raw => isObject(raw) ? raw : {}),[id]:code});
}
