import { cnoImdbId } from "./providers";
import type { MediaType } from "../shared/types";
import type { Env } from "./env";
import { getJson } from "./http";
import { tmdbConfigured, tmdbImdbId } from "./tmdb";

interface Range { start_ms: number; end_ms: number | null }
interface ResponseData {
  imdb_id: string;
  is_movie: boolean;
  season: number;
  episode: number;
  intro?: Range;
  recap?: Range;
  outro?: Range;
  post_credits?: Range;
}

// IntroDB requires an IMDb ID and doesn't allow cross-origin reads from our player.
// Return the same millisecond ranges as the device's TheIntroDB lookup.
export async function fallbackSegments(env: Env, type: MediaType, id: number, season: number, episode: number) {
  const options = { retries: 1, timeoutMs: 3000 };
  const imdb = tmdbConfigured(env) ? await tmdbImdbId(env, type, id) : await cnoImdbId(type, id);
  if (!imdb || !/^tt\d{7,8}$/.test(imdb)) return {};
  const movie = type === "movie";
  const query = movie ? "is_movie=true" : `season=${season}&episode=${episode}`;
  const data = await getJson<ResponseData>(
    `https://api.introdb.app/segments?imdb_id=${imdb}&${query}`, {}, options);
  if (data?.imdb_id !== imdb || data.is_movie !== movie ||
      (!movie && (data.season !== season || data.episode !== episode))) return {};

  const scene = data.post_credits?.start_ms;
  const beforeScene = typeof scene === "number" && Number.isFinite(scene) ? scene : Infinity;
  const credits: Range[] = [];
  const outro = data.outro;
  if (outro && Number.isFinite(outro.start_ms) && outro.start_ms > 0 &&
      (outro.end_ms === null || Number.isFinite(outro.end_ms))) {
    const end = Math.min(outro.end_ms ?? Infinity, beforeScene);
    if (end > outro.start_ms) credits.push({ start_ms: outro.start_ms, end_ms: Number.isFinite(end) ? end : null });
  }
  // Reject stray "intro" submissions inside a film's closing scene.
  const limit = credits[0]?.start_ms ?? beforeScene;
  const opening = (r?: Range) => r && Number.isFinite(r.start_ms) && r.end_ms !== null &&
    Number.isFinite(r.end_ms) && r.end_ms <= limit ? [{ start_ms: r.start_ms, end_ms: r.end_ms }] : [];
  return { intro: opening(data.intro), recap: opening(data.recap), credits };
}
