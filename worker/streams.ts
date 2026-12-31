import { audioCodes, languageCode, offerLanguages } from "../shared/languages";
import type {
  MediaType,
  SourceError,
  StreamFormat,
  WatchResponse,
  WatchStream,
} from "../shared/types";
import { qualityHeight } from "../shared/quality";
import { ATLAS_HOST, matchesEpisode } from "./addons";
import { englishUhdTracks } from "./matroska";
import {
  base64UrlDecode,
  base64UrlEncode,
  hmacSha256Base64Url,
  textToBytes,
  bytesToText,
  timingSafeEqual,
} from "./crypto";
import { demoDetail } from "./demo";
import type { Env } from "./env";
import { absoluteUrl, fetchWithTimeout, type HeaderMap } from "./http";
import { resolveListCandidates } from "./lists";
import {
  cnoMetadata,
  enabledProviders,
  englishRemux,
  formatFromUrl,
  providersForTitle,
  parseQualityNumber,
  PROVIDER_NAMES,
  qualityFromUrl,
  qualityLabel,
  resolveProvider,
  type Candidate,
  type Episode,
} from "./providers";
import { resolveGoojara, resolvePloyan, PLOYAN_SITES } from "./sites";
import { tmdbConfigured, tmdbDetail } from "./tmdb";

export interface ProbedStream extends Candidate {
  quality: number;
  qualityLabel: string;
  format: StreamFormat;
  size: number | null;
  duration: number | null;
  bandwidth: number | null;
  width: number | null;
  height: number | null;
}

interface StreamRow {
  id: number;
  audio_languages: string;
  media_key: string;
  media_type: MediaType;
  tmdb_id: number;
  season: number | null;
  episode: number | null;
  source: string;
  provider: string;
  label: string;
  quality: number;
  quality_label: string;
  format: StreamFormat;
  url: string;
  headers: string;
  size: number | null;
  duration: number | null;
  bandwidth: number | null;
  width: number | null;
  height: number | null;
  checked_at: number;
  created_at: number;
  updated_at: number;
}

interface ResolveStateRow {
  media_key: string;
  resolved_at: number;
  expires_at: number;
  status: string;
  errors: string;
}

export function mediaKey(mediaType: MediaType, tmdb: number, ep?: Episode | null): string {
  return ep ? `tv:${tmdb}:${ep.season}:${ep.episode}` : `movie:${tmdb}`;
}

function guessFormat(candidate: Candidate): StreamFormat {
  return candidate.formatHint ?? formatFromUrl(candidate.url);
}

export function parsePlaylistInfo(
  text: string,
  url: string,
  label: string,
  hintQuality = 0,
): {
  quality: number;
  height: number | null;
  width: number | null;
  bandwidth: number | null;
  duration: number | null;
  englishAudio: boolean;
  audioLanguages: string[];
} {
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  const variants: { height: number; width: number; quality: number; bandwidth: number; audio?: string }[] = [];
  const audio = new Map<string, string[]>();
  let duration = 0;
  let hasMediaSegments = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.startsWith("#EXT-X-STREAM-INF:")) {
      const attrs = line.slice("#EXT-X-STREAM-INF:".length);
      const resolution = attrs.match(/RESOLUTION=(\d+)x(\d+)/i);
      const bandwidth = attrs.match(/BANDWIDTH=(\d+)/i);
      const width = Number(resolution?.[1] ?? 0);
      const height = Number(resolution?.[2] ?? 0) || parseQualityNumber(attrs);
      variants.push({
        width, height, quality: qualityHeight(width, height),
        bandwidth: Number(bandwidth?.[1] ?? 0),
        audio: attrs.match(/(?:^|,)AUDIO="([^"]+)"/)?.[1],
      });
    } else if (line.startsWith("#EXT-X-MEDIA:") && /[:,]TYPE=AUDIO(?:,|$)/.test(line)) {
      const group = line.match(/[:,]GROUP-ID="([^"]+)"/)?.[1];
      const code = languageCode(line.match(/[:,]LANGUAGE="([^"]+)"/)?.[1])
        || languageCode(line.match(/[:,]NAME="([^"]+)"/)?.[1]);
      if (group && code) {
        if (!audio.has(group)) audio.set(group, []);
        audio.get(group)!.push(code);
      }
    } else if (line.startsWith("#EXTINF:")) {
      hasMediaSegments = true;
      const value = Number.parseFloat(line.slice("#EXTINF:".length));
      if (Number.isFinite(value)) duration += value;
    }
  }
  variants.sort((a, b) => b.quality - a.quality || b.height - a.height || b.bandwidth - a.bandwidth);
  const best = variants[0];
  const audioLanguages = audioCodes(best ? audio.get(best.audio ?? "") ?? [] : [...audio.values()].flat());
  // Prefer actual rendition dimensions over the add-on's advertised quality.
  const quality = best?.width ? best.quality :
    Math.max(best?.quality ?? 0, hintQuality, qualityFromUrl(url), parseQualityNumber(label));
  return {
    quality,
    height: best?.height || null,
    width: best?.width || null,
    bandwidth: best?.bandwidth || null,
    duration: hasMediaSegments && duration > 0 ? duration : null,
    englishAudio: audioLanguages.includes("en"),
    audioLanguages,
  };
}

function isPreview(duration: number | null, runtimeMinutes: number | null): boolean {
  if (!duration || !runtimeMinutes || runtimeMinutes <= 0) return false;
  return duration < runtimeMinutes * 60 * 0.6;
}

export async function probeCandidate(
  candidate: Candidate,
  runtimeMinutes?: number | null,
  ep?: Episode | null,
): Promise<ProbedStream> {
  const formatHint = guessFormat(candidate);
  if (formatHint === "hls") {
    const res = await fetchWithTimeout(candidate.url, {
      headers: { ...candidate.headers },
      timeoutMs: 8_000,
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`HTTP ${res.status}`);
    }
    const text = await res.text();
    if (!/^\s*#EXTM3U/.test(text)) throw new Error("not an HLS playlist");
    const finalUrl = res.url || candidate.url;
    const info = parsePlaylistInfo(text, finalUrl, candidate.label, candidate.hintQuality ?? 0);
    // Vidsonic can return a different film with a similar name. Check the
    // first rendition because its master carries no duration.
    if (candidate.source === "masoko" && new URL(finalUrl).hostname === "fr-cdn-0-vs.zfs-bucket.online") {
      if (!runtimeMinutes) throw new Error("cannot verify runtime");
      if (info.duration === null) {
        const variant = text.split(/\r?\n/).map(s => s.trim()).find(s => s && !s.startsWith("#"));
        if (!variant) throw new Error("missing video rendition");
        const url = new URL(variant, finalUrl);
        if (url.origin !== new URL(finalUrl).origin) throw new Error("unexpected video host");
        const media = await fetchWithTimeout(url.href, { headers: candidate.headers, timeoutMs: 4_000, redirect: "error" });
        if (!media.ok) {
          await media.body?.cancel();
          throw new Error("rendition HTTP " + media.status);
        }
        info.duration = parsePlaylistInfo(await media.text(), url.href, "").duration;
      }
      if (!info.duration || Math.abs(info.duration / (runtimeMinutes * 60) - 1) > 0.05) {
        throw new Error("rendition duration does not match title");
      }
    }
    if (isPreview(info.duration, runtimeMinutes ?? null)) {
      throw new Error(`only ${Math.round((info.duration ?? 0) / 60)} min long (a preview?)`);
    }
    let label = candidate.label;
    if (info.englishAudio) {
      if (candidate.source === "masoko" && label === "RapidVid · Turkish") label += " / English";
      if (candidate.source === "punkflix") label = "HLS · English";
    }
    return {
      ...candidate,
      label,
      audioLanguages: info.audioLanguages.length ? info.audioLanguages : offerLanguages(candidate),
      url: finalUrl,
      quality: info.quality,
      qualityLabel:
        info.quality > 0
          ? qualityLabel(info.quality)
          : candidate.hintQualityLabel || "HLS",
      format: "hls",
      size: null,
      duration: info.duration,
      bandwidth: info.bandwidth,
      width: info.width,
      height: info.height,
    };
  }

  // Some add-on mirrors omit Content-Type or serve HTML and JSON errors at
  // video URLs. Require a seekable MP4 with an actual file type box.
  const verifyMp4 = formatHint === "mp4" && ["kydra", "fenixflix", "sootio"].includes(candidate.source);
  const atlas = candidate.source === "fenixflix" && new URL(candidate.url).hostname === ATLAS_HOST;
  const verifyMkv = (candidate.source === "plavio" && formatHint === "mkv") || (ep && englishRemux(candidate));
  const rangeEnd = verifyMkv ? 16383 : atlas ? 1023 : verifyMp4 ? 11 : 0;
  let width = null, height = null;
  let audioLanguages = offerLanguages(candidate);
  const res = await fetchWithTimeout(candidate.url, {
    headers: { ...candidate.headers, Range: `bytes=0-${rangeEnd}` },
    redirect: atlas || verifyMkv ? "error" : "follow",
    timeoutMs: 8_000,
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`HTTP ${res.status}`);
  }
  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.toLowerCase().includes("text/html")) {
    await res.body?.cancel();
    throw new Error("returned an HTML page");
  }
  if (verifyMkv) {
    const filename = res.headers.get("content-disposition")?.replaceAll("%20", " ");
    const range = res.headers.get("content-range")?.match(/^bytes 0-(\d+)\/(\d+)$/);
    if (!ep || !filename || !matchesEpisode(filename, ep) || res.status !== 206 ||
        Number(range?.[1]) !== rangeEnd || Number(range?.[2]) <= rangeEnd + 1 ||
        Number(res.headers.get("content-length")) !== rangeEnd + 1 ||
        !/^video\/(?:x-)?matroska\b/i.test(contentType)) {
      await res.body?.cancel();
      throw new Error("Missing seekable MKV for the requested episode");
    }
    ({ width, height, audioLanguages } = englishUhdTracks(await res.arrayBuffer()));
  } else if (verifyMp4) {
    const range = res.headers.get("content-range")?.match(/^bytes 0-(\d+)\/\d+$/);
    if (res.status !== 206 || Number(range?.[1]) !== rangeEnd) {
      await res.body?.cancel();
      throw new Error("MP4 range unavailable");
    }
    const prefix = await res.arrayBuffer();
    if (new TextDecoder().decode(prefix.slice(4, 8)) !== "ftyp") throw new Error("not an MP4");
    if (atlas) {
      // Atlas fast-start MP4s put the video's sample description first.
      // Some "2160p" offers are cropped below UHD width as well.
      const view = new DataView(prefix);
      const boxes = new TextDecoder("latin1").decode(prefix);
      const stsd = boxes.indexOf("stsd");
      if (stsd < 0 || stsd + 48 > view.byteLength ||
          !["hvc1", "hev1"].includes(boxes.slice(stsd + 16, stsd + 20))) {
        throw new Error("Missing Atlas HEVC sample description");
      }
      width = view.getUint16(stsd + 44);
      height = view.getUint16(stsd + 46);
      if (!width || !height) throw new Error("Invalid Atlas dimensions");
    }
  }
  // Some providers hide an HLS playlist behind an extension-less URL (for
  // example Braflix's /v/<id>/stream), detected only by its content type.
  if (contentType.toLowerCase().includes("mpegurl")) {
    const text = await res.text();
    if (!/^\s*#EXTM3U/.test(text)) throw new Error("not an HLS playlist");
    const finalUrl = res.url || candidate.url;
    const info = parsePlaylistInfo(text, finalUrl, candidate.label, candidate.hintQuality ?? 0);
    if (isPreview(info.duration, runtimeMinutes ?? null)) {
      throw new Error(`only ${Math.round((info.duration ?? 0) / 60)} min long (a preview?)`);
    }
    return {
      ...candidate,
      audioLanguages: info.audioLanguages.length ? info.audioLanguages : offerLanguages(candidate),
      url: finalUrl,
      quality: info.quality,
      qualityLabel:
        info.quality > 0
          ? qualityLabel(info.quality)
          : candidate.hintQualityLabel || "HLS",
      format: "hls",
      size: null,
      duration: info.duration,
      bandwidth: info.bandwidth,
      width: info.width,
      height: info.height,
    };
  }
  const contentRange = res.headers.get("content-range") ?? "";
  const rangeMatch = contentRange.match(/\/(\d+)\s*$/);
  const contentLength = Number(res.headers.get("content-length") ?? 0);
  const size = rangeMatch ? Number(rangeMatch[1]) : contentLength > 0 ? contentLength : null;
  const finalUrl = res.url || candidate.url;
  if (!res.bodyUsed) await res.body?.cancel();
  const quality = width && height ? qualityHeight(width, height) : Math.max(
    candidate.hintQuality ?? 0,
    parseQualityNumber(candidate.label),
    qualityFromUrl(finalUrl),
  );
  let format = formatHint;
  if (format === "file") {
    const ct = contentType.toLowerCase();
    if (ct.includes("matroska")) format = "mkv";
    else if (ct.includes("webm")) format = "webm";
    else if (ct.includes("mp4")) format = "mp4";
  }
  return {
    ...candidate,
    audioLanguages,
    label: verifyMkv ? candidate.label + " HEVC · English audio available" : candidate.label,
    url: finalUrl,
    format,
    quality,
    qualityLabel: quality > 0 ? qualityLabel(quality) : candidate.hintQualityLabel || "Direct",
    size: Number.isFinite(size ?? NaN) ? size : null,
    duration: null,
    bandwidth: null,
    width,
    height,
  };
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      try {
        results[index] = { status: "fulfilled", value: await fn(items[index]!) };
      } catch (reason) {
        results[index] = { status: "rejected", reason };
      }
    }
  });
  await Promise.all(workers);
  return results;
}

interface CollectResult {
  candidates: Candidate[];
  errors: SourceError[];
}

interface MediaRef {
  key: string;
  mediaType: MediaType;
  tmdb: number;
  ep: Episode | null;
}

const MAX_PROBE_CANDIDATES = 36;
const LOCAL_PROBE_LIMIT = 10;

async function collectAllCandidates(
  env: Env,
  mediaType: MediaType,
  tmdb: number,
  ep: Episode | null,
  title: string | null,
  year: string | null,
  onOffer?: (offers: Candidate[]) => void,
): Promise<CollectResult> {
  const candidates: Candidate[] = [];
  const errors: SourceError[] = [];

  const collect = async (
    source: string,
    fn: () => Promise<Candidate[]>,
  ): Promise<void> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = ["vidcore", "vidnest", "viduki"].includes(source) ? 27_000 : 15_000;
    try {
      const found = await Promise.race([
        fn(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("timed out")), limit);
        }),
      ]);
      if (!found.length) errors.push({ source, message: "nothing offered" });
      candidates.push(...found);
      onOffer?.(found);
    } catch (error) {
      errors.push({
        source,
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const tasks: Promise<void>[] = [];
  // Share one IMDb mapping between CineJoy and Sootio per title lookup.
  let metadata: ReturnType<typeof cnoMetadata> | undefined;
  const lookup = () => metadata ??= cnoMetadata(mediaType, tmdb);
  for (const provider of providersForTitle(env, tmdb, ep)) {
    tasks.push(
      collect(provider, () => resolveProvider(provider, tmdb, ep, env, lookup)),
    );
  }
  if (title) {
    for (const site of PLOYAN_SITES) {
      tasks.push(
        collect(`ployan:${site.id}`, () =>
          resolvePloyan(site, title, year, mediaType, ep),
        ),
      );
    }
    tasks.push(collect("goojara", () => resolveGoojara(title, year, mediaType, ep)));
  }
  if (env.DB) {
    tasks.push(
      (async () => {
        try {
          const list = await resolveListCandidates(
            env,
            title ?? "",
            year,
            mediaType,
            ep,
            { scan: false },
          );
          candidates.push(...list.candidates);
          errors.push(...list.errors);
        } catch (error) {
          errors.push({
            source: "list",
            message: error instanceof Error ? error.message : String(error),
          });
        }
      })(),
    );
  }
  await Promise.all(tasks);

  // Deduplicate candidate URLs while keeping the first source that offered one.
  const seen = new Set<string>();
  const unique: Candidate[] = [];
  for (const candidate of candidates) {
    const key = candidate.url;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(candidate);
  }

  return { candidates: unique, errors };
}

/**
 * Pick candidates for probing with fair coverage across sources: sort each
 * source's offers by hinted quality, then take one per source per round.
 */
function selectProbeCandidates(candidates: Candidate[], limit: number, preferred = ""): Candidate[] {
  if (candidates.length <= limit) return candidates;
  const matches = (offer: Candidate) => Number(!!preferred && offerLanguages(offer).includes(preferred));
  const priority = (a: Candidate, b: Candidate) =>
    matches(b) - matches(a) || (b.hintQuality ?? 0) - (a.hintQuality ?? 0);
  const groups = new Map<string, Candidate[]>();
  for (const candidate of candidates) {
    const group = groups.get(candidate.source);
    if (group) group.push(candidate);
    else groups.set(candidate.source, [candidate]);
  }
  const ordered = [...groups.entries()]
    .map(([source, items]) => ({
      source,
      items: items.sort(priority),
    }))
    .sort(
      (a, b) =>
        priority(a.items[0]!, b.items[0]!) ||
        a.source.localeCompare(b.source),
    );
  const out: Candidate[] = [];
  let round = 0;
  while (out.length < limit) {
    let added = false;
    for (const group of ordered) {
      const candidate = group.items[round];
      if (!candidate) continue;
      out.push(candidate);
      added = true;
      if (out.length >= limit) break;
    }
    if (!added) break;
    round++;
  }
  return out;
}

async function probeCandidates(
  candidates: Candidate[],
  runtime: number | null,
  ep: Episode | null,
  prior?: Map<string, Promise<ProbedStream>>,
): Promise<{ probed: ProbedStream[]; errors: SourceError[] }> {
  const selected = selectProbeCandidates(candidates, MAX_PROBE_CANDIDATES);
  const settled = await mapLimit(selected, 12, (candidate) =>
    prior?.get(candidate.url) ?? probeCandidate(candidate, runtime, ep),
  );
  const probed: ProbedStream[] = [];
  const errors: SourceError[] = [];
  settled.forEach((result, index) => {
    const candidate = selected[index]!;
    if (result.status === "fulfilled") {
      probed.push(result.value);
    } else {
      errors.push({
        source: candidate.source,
        message: `${candidate.label || "stream"}: ${
          result.reason instanceof Error ? result.reason.message : String(result.reason)
        }`,
      });
    }
  });
  probed.sort(
    (a, b) =>
      b.quality - a.quality ||
      (b.height ?? 0) - (a.height ?? 0) ||
      (b.bandwidth ?? 0) - (a.bandwidth ?? 0) ||
      a.source.localeCompare(b.source),
  );
  return { probed, errors };
}

async function titleMetadata(
  env: Env,
  mediaType: MediaType,
  tmdb: number,
  titleHint: string | null,
  yearHint: string | null,
  runtimeHint: number | null,
): Promise<{ title: string | null; year: string | null; runtime: number | null }> {
  let title = titleHint?.trim() || null;
  let year = yearHint?.trim() || null;
  let runtime = runtimeHint;
  if ((!title || runtime === null) && tmdbConfigured(env)) {
    try {
      const region = env.TMDB_REGION?.toUpperCase() || "US";
      const detail = await tmdbDetail(env, mediaType, tmdb, region);
      if (detail) {
        title ??= detail.title;
        year ??= detail.year;
        runtime ??= detail.runtime;
      }
    } catch {
      // Demo fallback or hints still work without TMDB.
    }
  }
  if (!title) {
    const demo = demoDetail(mediaType, tmdb);
    if (demo) {
      title = demo.title;
      year ??= demo.year;
      runtime ??= demo.runtime;
    }
  }
  return { title, year, runtime };
}

function rowToWatchStream(row: StreamRow): WatchStream {
  return {
    id: row.id,
    audioLanguages: offerLanguages({ label: row.label, audioLanguages: JSON.parse(row.audio_languages ?? "[]") }),
    source: row.source,
    provider: row.provider,
    label: row.label,
    quality: row.quality,
    qualityLabel: row.quality_label,
    format: row.format,
    playUrl: `/api/stream/${row.id}`,
    size: row.size,
    duration: row.duration,
    bandwidth: row.bandwidth,
    width: row.width,
    height: row.height,
    checkedAt: row.checked_at,
  };
}

function parseErrors(raw: string | null | undefined): SourceError[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as SourceError[]) : [];
  } catch {
    return [];
  }
}

async function selectStreams(env: Env, key: string): Promise<StreamRow[]> {
  const result = await env.DB.prepare(
    "SELECT * FROM streams WHERE media_key = ? ORDER BY quality DESC, id",
  )
    .bind(key)
    .all<StreamRow>();
  return result.results ?? [];
}

async function storeResolvedStreams(
  env: Env,
  media: {
    key: string;
    mediaType: MediaType;
    tmdb: number;
    ep: Episode | null;
  },
  streams: ProbedStream[],
  errors: SourceError[],
  resolvedAt: number,
  ttlSeconds: number,
): Promise<void> {
  const now = resolvedAt;
  const expiresAt = now + ttlSeconds;
  const existing = await selectStreams(env, media.key);
  const keepUrls = new Set(streams.map((stream) => stream.url));
  const statements: D1PreparedStatement[] = [];
  for (const stream of streams) {
    // Upsert rather than DELETE + INSERT so stream IDs already handed to a
    // playing client stay valid while a background refresh updates the row.
    statements.push(
      env.DB.prepare(
        `INSERT INTO streams
          (media_key, media_type, tmdb_id, season, episode, source, provider, label,
           quality, quality_label, format, url, headers, size, duration, bandwidth,
           width, height, checked_at, created_at, updated_at, audio_languages)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(media_key, source, url) DO UPDATE SET
           provider = excluded.provider,
           label = excluded.label,
           audio_languages = excluded.audio_languages,
           quality = excluded.quality,
           quality_label = excluded.quality_label,
           format = excluded.format,
           headers = excluded.headers,
           size = excluded.size,
           duration = excluded.duration,
           bandwidth = excluded.bandwidth,
           width = excluded.width,
           height = excluded.height,
           checked_at = excluded.checked_at,
           updated_at = excluded.updated_at`,
      ).bind(
        media.key,
        media.mediaType,
        media.tmdb,
        media.ep?.season ?? null,
        media.ep?.episode ?? null,
        stream.source,
        stream.provider,
        stream.label,
        stream.quality,
        stream.qualityLabel,
        stream.format,
        stream.url,
        JSON.stringify(stream.headers ?? {}),
        stream.size,
        stream.duration,
        stream.bandwidth,
        stream.width,
        stream.height,
        now,
        now,
        now,
        JSON.stringify(offerLanguages(stream)),
      ),
    );
  }
  for (const row of existing) {
    // Keep rows whose URL is still offered so live playback IDs stay valid;
    // drop entries whose link is gone.
    if (!keepUrls.has(row.url) && row.created_at < resolvedAt) {
      statements.push(env.DB.prepare("DELETE FROM streams WHERE id = ?").bind(row.id));
    }
  }
  statements.push(
    env.DB.prepare(
      `INSERT INTO resolve_state (media_key, resolved_at, expires_at, status, errors)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(media_key) DO UPDATE SET
         resolved_at = excluded.resolved_at,
         expires_at = excluded.expires_at,
         status = excluded.status,
         errors = excluded.errors`,
    ).bind(
      media.key,
      now,
      expiresAt,
      streams.length ? "ready" : "empty",
      JSON.stringify(errors.slice(0, 40)),
    ),
  );
  for (let i = 0; i < statements.length; i += 25) {
    await env.DB.batch(statements.slice(i, i + 25));
  }
}

interface FinalizeResult {
  streams: WatchStream[];
  errors: SourceError[];
  expiresAt: number;
}

async function finalizeResolution(
  env: Env,
  media: MediaRef,
  probed: ProbedStream[],
  errors: SourceError[],
  resolvedAt: number,
  ttlSeconds: number,
): Promise<FinalizeResult> {
  if (probed.length > 0) {
    await storeResolvedStreams(env, media, probed, errors, resolvedAt, ttlSeconds);
    const rows = await selectStreams(env, media.key);
    return {
      streams: rows.map(rowToWatchStream),
      errors,
      expiresAt: resolvedAt + ttlSeconds,
    };
  }

  // Nothing found: keep any previous stream rows in case they still play, but
  // mark the lookup as empty briefly so we do not hammer every provider.
  const existing = await selectStreams(env, media.key);
  const shortTtl = 300;
  if (existing.length === 0) {
    await env.DB.prepare("DELETE FROM streams WHERE media_key = ?").bind(media.key).run();
  }
  await env.DB.prepare(
    `INSERT INTO resolve_state (media_key, resolved_at, expires_at, status, errors)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(media_key) DO UPDATE SET
       resolved_at = excluded.resolved_at,
       expires_at = excluded.expires_at,
       status = excluded.status,
       errors = excluded.errors`,
  )
    .bind(
      media.key,
      resolvedAt,
      resolvedAt + shortTtl,
      "empty",
      JSON.stringify(errors.slice(0, 40)),
    )
    .run();
  return {
    streams: existing.map(rowToWatchStream),
    errors,
    expiresAt: resolvedAt + shortTtl,
  };
}

export interface ProbePayload {
  key: string;
  mediaType: MediaType;
  tmdb: number;
  ep: Episode | null;
  runtime: number | null;
  candidates: Candidate[];
  errors: SourceError[];
  resolvedAt: number;
  ttlSeconds: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function parseProbePayload(body: unknown): ProbePayload {
  const raw = asRecord(body);
  if (!raw) throw new Error("probe payload must be an object");
  const key = raw.key;
  const mediaType = raw.mediaType;
  const tmdb = raw.tmdb;
  if (typeof key !== "string" || !key) throw new Error("probe payload: bad key");
  if (mediaType !== "movie" && mediaType !== "tv") {
    throw new Error("probe payload: bad mediaType");
  }
  if (typeof tmdb !== "number" || !Number.isInteger(tmdb) || tmdb <= 0) {
    throw new Error("probe payload: bad tmdb id");
  }
  let ep: Episode | null = null;
  if (raw.ep !== null && raw.ep !== undefined) {
    const epRaw = asRecord(raw.ep);
    if (
      !epRaw ||
      typeof epRaw.season !== "number" ||
      typeof epRaw.episode !== "number" ||
      !Number.isInteger(epRaw.season) ||
      !Number.isInteger(epRaw.episode)
    ) {
      throw new Error("probe payload: bad episode");
    }
    ep = { season: epRaw.season, episode: epRaw.episode };
  }
  const runtime =
    typeof raw.runtime === "number" && Number.isFinite(raw.runtime)
      ? raw.runtime
      : null;
  const resolvedAt =
    typeof raw.resolvedAt === "number" && Number.isFinite(raw.resolvedAt)
      ? Math.floor(raw.resolvedAt)
      : 0;
  const ttlSeconds =
    typeof raw.ttlSeconds === "number" && Number.isFinite(raw.ttlSeconds)
      ? Math.max(1, Math.min(86_400, Math.floor(raw.ttlSeconds)))
      : 86_400;
  if (resolvedAt <= 0) throw new Error("probe payload: bad timestamp");
  if (!Array.isArray(raw.candidates) || raw.candidates.length > 200) {
    throw new Error("probe payload: bad candidates");
  }
  const candidates: Candidate[] = [];
  for (const entry of raw.candidates) {
    const item = asRecord(entry);
    if (
      !item ||
      typeof item.source !== "string" ||
      typeof item.provider !== "string" ||
      typeof item.label !== "string" ||
      typeof item.url !== "string" ||
      !/^https?:\/\//i.test(item.url)
    ) {
      throw new Error("probe payload: bad candidate");
    }
    const headers: Record<string, string> = {};
    const headersRaw = asRecord(item.headers);
    if (headersRaw) {
      for (const [name, value] of Object.entries(headersRaw)) {
        if (typeof value === "string") headers[name] = value;
      }
    }
    const formatHint =
      item.formatHint === "hls" ||
      item.formatHint === "mp4" ||
      item.formatHint === "webm" ||
      item.formatHint === "mkv" ||
      item.formatHint === "file"
        ? item.formatHint
        : undefined;
    const candidate: Candidate = {
      source: item.source,
      provider: item.provider,
      label: item.label,
      url: item.url,
      headers,
    };
    if (Array.isArray(item.audioLanguages)) candidate.audioLanguages = audioCodes(item.audioLanguages);
    if (formatHint) candidate.formatHint = formatHint;
    if (typeof item.hintQuality === "number" && Number.isFinite(item.hintQuality)) {
      candidate.hintQuality = item.hintQuality;
    }
    if (typeof item.hintQualityLabel === "string") {
      candidate.hintQualityLabel = item.hintQualityLabel;
    }
    candidates.push(candidate);
  }
  const errors: SourceError[] = [];
  if (Array.isArray(raw.errors)) {
    for (const entry of raw.errors) {
      const item = asRecord(entry);
      if (item && typeof item.source === "string" && typeof item.message === "string") {
        errors.push({ source: item.source, message: item.message });
      }
    }
  }
  return {
    key,
    mediaType,
    tmdb,
    ep,
    runtime,
    candidates,
    errors,
    resolvedAt,
    ttlSeconds,
  };
}

export function probeSecret(env: Env): string {
  return `${proxySecret(env)}:probe`;
}

export async function probeSignature(env: Env, body: string): Promise<string> {
  return hmacSha256Base64Url(probeSecret(env), `probe:${body}`);
}

export async function handleProbePayload(
  env: Env,
  payload: ProbePayload,
): Promise<FinalizeResult> {
  const { probed, errors: probeErrors } = await probeCandidates(
    payload.candidates,
    payload.runtime,
    payload.ep,
  );
  const media: MediaRef = {
    key: payload.key,
    mediaType: payload.mediaType,
    tmdb: payload.tmdb,
    ep: payload.ep,
  };
  return finalizeResolution(
    env,
    media,
    probed,
    [...payload.errors, ...probeErrors],
    payload.resolvedAt,
    payload.ttlSeconds,
  );
}

async function callRemoteProbe(
  env: Env,
  origin: string | null,
  payload: ProbePayload,
): Promise<FinalizeResult | null> {
  if (!origin || !env.STREAM_PROXY_SECRET) return null;
  const body = JSON.stringify(payload);
  const sig = await probeSignature(env, body);
  try {
    const res = await fetchWithTimeout(`${origin}/api/internal/probe`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-streluxe-probe": sig,
      },
      body,
      timeoutMs: 45_000,
    });
    if (!res.ok) {
      await res.body?.cancel();
      console.warn(`probe worker returned HTTP ${res.status}`);
      return null;
    }
    const data = (await res.json()) as Partial<FinalizeResult>;
    if (
      !data ||
      !Array.isArray(data.streams) ||
      !Array.isArray(data.errors) ||
      typeof data.expiresAt !== "number"
    ) {
      return null;
    }
    return {
      streams: data.streams,
      errors: data.errors,
      expiresAt: data.expiresAt,
    };
  } catch (error) {
    console.warn(
      "probe worker fetch failed",
      error instanceof Error ? error.message : String(error),
    );
    return null;
  }
}

function resolveTtl(env: Env): number {
  const defaultTtl = Number.parseInt(env.STREAM_CACHE_TTL_SECONDS ?? "", 10);
  return Number.isFinite(defaultTtl) && defaultTtl > 0
    ? Math.min(86_400, Math.floor(defaultTtl))
    : 86_400;
}

async function storeCatalogStreams(
  env: Env,
  media: MediaRef,
  candidates: Candidate[],
  now: number,
): Promise<void> {
  const statements: D1PreparedStatement[] = [];
  for (const candidate of candidates) {
    const format = guessFormat(candidate);
    const quality = Math.max(
      candidate.hintQuality ?? 0,
      parseQualityNumber(candidate.label),
      qualityFromUrl(candidate.url),
    );
    const label =
      quality > 0 ? qualityLabel(quality) : candidate.hintQualityLabel || "Direct";
    statements.push(
      env.DB.prepare(
        `INSERT OR IGNORE INTO streams
          (media_key, media_type, tmdb_id, season, episode, source, provider, label,
           quality, quality_label, format, url, headers, size, duration, bandwidth,
           width, height, checked_at, created_at, updated_at, audio_languages)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        media.key,
        media.mediaType,
        media.tmdb,
        media.ep?.season ?? null,
        media.ep?.episode ?? null,
        candidate.source,
        candidate.provider,
        candidate.label,
        quality,
        label,
        format,
        candidate.url,
        JSON.stringify(candidate.headers ?? {}),
        null,
        null,
        null,
        null,
        null,
        now,
        now,
        now,
        JSON.stringify(offerLanguages(candidate)),
      ),
    );
  }
  for (let i = 0; i < statements.length; i += 25) {
    await env.DB.batch(statements.slice(i, i + 25));
  }
}

interface BackgroundParams {
  mediaType: MediaType;
  tmdb: number;
  ep: Episode | null;
  title: string | null;
  year: string | null;
  runtime: number | null;
  origin?: string | null;
}

const backgroundTasks = new Map<string, Promise<void>>();

async function resolveInBackground(
  env: Env,
  media: MediaRef,
  params: BackgroundParams,
): Promise<void> {
  const resolvedAt = Math.floor(Date.now() / 1000);
  const ttl = resolveTtl(env);
  const collected = await collectAllCandidates(
    env,
    params.mediaType,
    params.tmdb,
    params.ep,
    params.title,
    params.year,
  );
  if (collected.candidates.length === 0) return;
  const payload: ProbePayload = {
    key: media.key,
    mediaType: params.mediaType,
    tmdb: params.tmdb,
    ep: params.ep,
    runtime: params.runtime,
    candidates: collected.candidates,
    errors: collected.errors,
    resolvedAt,
    ttlSeconds: ttl,
  };
  const remote = await callRemoteProbe(env, params.origin ?? null, payload);
  if (remote) return;
  const localCandidates = selectProbeCandidates(collected.candidates, LOCAL_PROBE_LIMIT);
  const { probed, errors: probeErrors } = await probeCandidates(
    localCandidates,
    params.runtime,
    params.ep,
  );
  await finalizeResolution(
    env,
    media,
    probed,
    [...collected.errors, ...probeErrors],
    resolvedAt,
    ttl,
  );
}

function scheduleBackgroundResolution(
  env: Env,
  ctx: ExecutionContext | undefined,
  media: MediaRef,
  params: BackgroundParams,
): void {
  if (backgroundTasks.has(media.key)) return;
  const task = resolveInBackground(env, media, params)
    .catch((error: unknown) => {
      console.error(
        `background stream refresh failed for ${media.key}:`,
        error instanceof Error ? error.message : String(error),
      );
    })
    .finally(() => {
      backgroundTasks.delete(media.key);
    });
  backgroundTasks.set(media.key, task);
  if (ctx?.waitUntil) ctx.waitUntil(task);
  else void task;
}

async function catalogListCandidates(
  env: Env,
  title: string | null,
  year: string | null,
  mediaType: MediaType,
  ep: Episode | null,
): Promise<CollectResult> {
  if (!env.DB || !title) return { candidates: [], errors: [] };
  try {
    return await resolveListCandidates(env, title, year, mediaType, ep, { scan: false });
  } catch (error) {
    return {
      candidates: [],
      errors: [
        {
          source: "list",
          message: error instanceof Error ? error.message : String(error),
        },
      ],
    };
  }
}

export async function resolveWatch(
  env: Env,
  params: {
    mediaType: MediaType;
    tmdb: number;
    ep: Episode | null;
    title?: string | null;
    year?: string | null;
    runtime?: number | null;
    force?: boolean;
    language?: string;
    fast?: boolean;
    snapshot?: boolean;
    origin?: string | null;
    ctx?: ExecutionContext;
  },
): Promise<WatchResponse> {
  const key = mediaKey(params.mediaType, params.tmdb, params.ep);
  const media: MediaRef = {
    key,
    mediaType: params.mediaType,
    tmdb: params.tmdb,
    ep: params.ep,
  };
  const now = Math.floor(Date.now() / 1000);
  const stateRow = await env.DB.prepare("SELECT * FROM resolve_state WHERE media_key = ?")
    .bind(key)
    .first<ResolveStateRow>();
  const existing = await selectStreams(env, key);
  const fresh =
    !params.force &&
    stateRow &&
    stateRow.expires_at > now &&
    (existing.length > 0 || stateRow.status === "empty");

  let title = params.title?.trim() || null;
  let year = params.year?.trim() || null;
  let runtime = params.runtime ?? null;
  if (!params.snapshot && !fresh && (!title || runtime === null)) {
    const meta = await titleMetadata(
      env,
      params.mediaType,
      params.tmdb,
      title,
      year,
      runtime,
    );
    title = meta.title;
    year = meta.year;
    runtime = meta.runtime;
  }
  if (fresh || params.snapshot) {
    return {
      mediaType: params.mediaType,
      id: params.tmdb,
      season: params.ep?.season ?? null,
      episode: params.ep?.episode ?? null,
      title,
      streams: existing.map(rowToWatchStream),
      errors: parseErrors(stateRow?.errors),
      cached: true,
      partial: !fresh,
      resolvedAt: stateRow?.resolved_at ?? now,
      expiresAt: stateRow?.expires_at ?? now,
    };
  }

  const ttl = resolveTtl(env);
  const resolvedAt = now;
  const backgroundParams: BackgroundParams = {
    mediaType: params.mediaType,
    tmdb: params.tmdb,
    ep: params.ep,
    title,
    year,
    runtime,
    origin: params.origin ?? null,
  };

  // Catalog titles stored in D1 start immediately: return their scanned items
  // as playable streams without probing, then verify quality/dead links (and
  // add provider streams) in the background for the next request.
  const catalog = await catalogListCandidates(
    env,
    title,
    year,
    params.mediaType,
    params.ep,
  );
  const preferred = params.language && params.language !== "en" ? params.language : "";
  if (catalog.candidates.length > 0 && !params.force &&
      (!preferred || catalog.candidates.some(c => offerLanguages(c).includes(preferred)))) {
    await storeCatalogStreams(env, media, catalog.candidates, now);
    const catalogKeys = new Set(
      catalog.candidates.map((candidate) => `${candidate.source}\u0000${candidate.url}`),
    );
    const rows = (await selectStreams(env, key)).filter((row) =>
      catalogKeys.has(`${row.source}\u0000${row.url}`),
    );
    scheduleBackgroundResolution(env, params.ctx, media, backgroundParams);
    return {
      mediaType: params.mediaType,
      id: params.tmdb,
      season: params.ep?.season ?? null,
      episode: params.ep?.episode ?? null,
      title,
      streams: rows.map(rowToWatchStream),
      errors: catalog.errors,
      cached: true,
      resolvedAt: now,
      expiresAt: now + ttl,
    };
  }

  // Stale resolved rows can still be tried immediately; refresh in background.
  if (existing.length > 0 && !params.force && (!preferred || existing.some(row =>
      rowToWatchStream(row).audioLanguages?.includes(preferred)))) {
    scheduleBackgroundResolution(env, params.ctx, media, backgroundParams);
    return {
      mediaType: params.mediaType,
      id: params.tmdb,
      season: params.ep?.season ?? null,
      episode: params.ep?.episode ?? null,
      title,
      streams: existing.map(rowToWatchStream),
      errors: parseErrors(stateRow?.errors),
      cached: true,
      resolvedAt: stateRow?.resolved_at ?? now,
      expiresAt: stateRow?.expires_at ?? now + ttl,
    };
  }

  // Probe at most two early offers while slower providers are still resolving.
  // A forced retry always waits for the complete list, including dubbed alternatives.
  const fast = params.fast && params.ctx && !params.force;
  let publish!: (response: WatchResponse) => void;
  const first = new Promise<WatchResponse>(resolve => { publish = resolve; });
  const early: Promise<void>[] = [];
  const probes = new Map<string, Promise<ProbedStream>>();
  let started = false;
  function offer(offers: Candidate[]) {
    if (!fast || started || early.length >= 2) return;
    const candidate = offers.find(c => !["masoko", "fenixflix", "kydra", "plavio", "sootio"].includes(c.source)
      && ["hls", "mp4", "webm"].includes(guessFormat(c)));
    if (!candidate || probes.has(candidate.url)) return;
    const probe = probeCandidate(candidate, runtime);
    probes.set(candidate.url, probe);
    early.push(probe.then(async stream => {
      if (started) return;
      started = true;
      await storeCatalogStreams(env, media, [{ ...stream, formatHint: stream.format, hintQuality: stream.quality }], now);
      const row = (await selectStreams(env, key)).find(r => r.source === stream.source && r.url === stream.url);
      if (row) publish({
        mediaType: media.mediaType, id: media.tmdb, season: media.ep?.season ?? null,
        episode: media.ep?.episode ?? null, title, streams: [rowToWatchStream(row)],
        partial: true, cached: false, errors: [], resolvedAt, expiresAt: now,
      });
    }).catch(() => { /* The full probe reports errors and tries the other offers. */ }));
  }

  const complete = async (): Promise<WatchResponse> => {
    const collected = await collectAllCandidates(env, params.mediaType, params.tmdb, params.ep, title, year, offer);
    await Promise.all(early);
    let result: FinalizeResult | null = null;
    if (collected.candidates.length > 0) {
      const payload: ProbePayload = {
        key,
        mediaType: params.mediaType,
        tmdb: params.tmdb,
        ep: params.ep,
        runtime,
        candidates: selectProbeCandidates(collected.candidates, MAX_PROBE_CANDIDATES, preferred),
        errors: collected.errors,
        resolvedAt,
        ttlSeconds: ttl,
      };
      // Probing runs in a second Worker invocation when possible, so source
      // resolution and candidate probing each stay within the free-plan
      // subrequest budget while every source is still queried and checked.
      result = await callRemoteProbe(env, params.origin ?? null, payload);
      if (!result) {
        const localCandidates = selectProbeCandidates(
          collected.candidates,
          LOCAL_PROBE_LIMIT, preferred,
        );
        const { probed, errors: probeErrors } = await probeCandidates(
          localCandidates,
          runtime,
          params.ep,
          probes,
        );
        result = await finalizeResolution(
          env,
          media,
          probed,
          [...collected.errors, ...probeErrors],
          resolvedAt,
          ttl,
        );
      }
    } else {
      result = await finalizeResolution(
        env,
        media,
        [],
        collected.errors,
        resolvedAt,
        ttl,
      );
    }

    return {
      mediaType: params.mediaType,
      id: params.tmdb,
      season: params.ep?.season ?? null,
      episode: params.ep?.episode ?? null,
      title,
      streams: result.streams,
      errors: result.errors,
      cached: false,
      resolvedAt,
      expiresAt: result.expiresAt,
    };
  };
  const all = complete();
  if (!fast) return all;
  params.ctx!.waitUntil(all.catch(() => console.warn("Background source lookup failed", key)));
  return Promise.race([first, all]);
}

// ---------- Stream proxy ----------

function proxySecret(env: Env): string {
  if (!env.STREAM_PROXY_SECRET) throw new Error("Missing stream signing key");
  return env.STREAM_PROXY_SECRET;
}

async function streamProxyUrl(
  env: Env,
  streamId: number,
  upstreamUrl: string,
  route: string,
): Promise<string> {
  const encoded = base64UrlEncode(textToBytes(upstreamUrl));
  const sig = await hmacSha256Base64Url(proxySecret(env), `${streamId}:${upstreamUrl}`);
  return `${route}?u=${encodeURIComponent(encoded)}&s=${encodeURIComponent(sig)}`;
}

export async function rewritePlaylist(
  env: Env,
  streamId: number,
  playlist: string,
  baseUrl: string,
  route = "/api/stream/" + streamId,
): Promise<string> {
  const lines = playlist.split(/\r?\n/);
  const out: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      out.push("");
      continue;
    }
    if (line.startsWith("#")) {
      // Rewrite URI="..." attributes (keys, init maps, alternate renditions).
      let rewritten = line;
      const uriRe = /URI="([^"]+)"/g;
      const matches = [...line.matchAll(uriRe)];
      if (matches.length) {
        for (const match of matches) {
          const uri = match[1]!;
          let absolute: string;
          try {
            absolute = absoluteUrl(baseUrl, uri);
          } catch {
            continue;
          }
          const proxied = await streamProxyUrl(env, streamId, absolute, route);
          rewritten = rewritten.replace(`URI="${uri}"`, `URI="${proxied}"`);
        }
      }
      out.push(rewritten);
    } else {
      let absolute: string;
      try {
        absolute = absoluteUrl(baseUrl, line);
      } catch {
        out.push(line);
        continue;
      }
      out.push(await streamProxyUrl(env, streamId, absolute, route));
    }
  }
  return `${out.join("\n")}\n`;
}

async function getStreamRow(env: Env, id: number): Promise<StreamRow | null> {
  return env.DB.prepare("SELECT * FROM streams WHERE id = ?").bind(id).first<StreamRow>();
}

function parseStoredHeaders(raw: string): HeaderMap {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as HeaderMap)
      : {};
  } catch {
    return {};
  }
}

/**
 * Some HLS providers wrap MPEG-TS segments in a tiny animated PNG whose `tsDa`
 * chunk contains the real transport stream. Browsers reject the PNG bytes as
 * video, so extract the TS payload before serving the segment.
 */
export function extractTsFromPng(buffer: ArrayBuffer): Uint8Array | null {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 24) return null;
  const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < pngSignature.length; i++) {
    if (bytes[i] !== pngSignature[i]) return null;
  }
  const view = new DataView(buffer);
  let pos = 8;
  while (pos + 12 <= bytes.length) {
    const length = view.getUint32(pos);
    const type = String.fromCharCode(
      bytes[pos + 4]!,
      bytes[pos + 5]!,
      bytes[pos + 6]!,
      bytes[pos + 7]!,
    );
    const dataStart = pos + 8;
    if (type === "tsDa") {
      if (length > 0 && dataStart + length <= bytes.length) {
        return bytes.subarray(dataStart, dataStart + length);
      }
      break;
    }
    if (type === "IEND") break;
    const next = dataStart + length + 4;
    if (length > bytes.length || next <= pos) break;
    pos = next;
  }
  // Fallback: find a run of 188-byte-aligned TS sync bytes near the start.
  const limit = Math.min(1024, bytes.length - 188 * 3);
  for (let i = 0; i < limit; i++) {
    if (
      bytes[i] === 0x47 &&
      bytes[i + 188] === 0x47 &&
      bytes[i + 376] === 0x47
    ) {
      return bytes.subarray(i);
    }
  }
  return null;
}

export async function handleStreamProxy(
  request: Request,
  env: Env,
  streamId: number,
  route?: string,
): Promise<Response> {
  const row = await getStreamRow(env, streamId);
  if (!row) return new Response("Stream not found", { status: 404 });
  const url = new URL(request.url);
  const encoded = url.searchParams.get("u");
  let upstreamUrl = row.url;
  if (encoded) {
    try {
      const candidate = bytesToText(base64UrlDecode(encoded));
      if (!/^https?:\/\//i.test(candidate)) throw new Error("bad URL");
      const sig = url.searchParams.get("s") ?? "";
      const expected = await hmacSha256Base64Url(
        proxySecret(env),
        `${streamId}:${candidate}`,
      );
      if (!(await timingSafeEqual(sig, expected))) {
        return new Response("Bad stream signature", { status: 403 });
      }
      upstreamUrl = candidate;
    } catch {
      return new Response("Bad stream URL", { status: 400 });
    }
  }

  const baseHeaders = parseStoredHeaders(row.headers);
  const range = request.headers.get("range");
  const headers: HeaderMap = { ...baseHeaders };
  // HLS playlists/segments are small and may be PNG-polyglot wrappers, so only
  // direct files need Range forwarding (for seeking).
  if (range && row.format !== "hls") headers.Range = range;
  const method = request.method === "HEAD" ? "HEAD" : "GET";

  let upstream: Response;
  try {
    upstream = await fetchWithTimeout(upstreamUrl, {
      headers,
      method,
      redirect: row.source === "plavio" && row.format === "mkv" ? "error" : "follow",
      timeoutMs: 25_000,
    });
  } catch (error) {
    return new Response(`Upstream error: ${error instanceof Error ? error.message : String(error)}`, {
      status: 502,
    });
  }

  const finalUrl = upstream.url || upstreamUrl;
  const contentType = upstream.headers.get("content-type") ?? "";
  const contentTypeLower = contentType.toLowerCase();
  const lowerPath = new URL(finalUrl).pathname.toLowerCase();
  const initialRequest = !encoded;
  const looksLikePlaylist =
    lowerPath.endsWith(".m3u8") ||
    lowerPath.endsWith(".m3u") ||
    (row.source === "plavio" && lowerPath.endsWith("/playlist.jpg")) ||
    contentTypeLower.includes("mpegurl");
  const isPlaylist =
    row.format === "hls"
      ? initialRequest || looksLikePlaylist
      : looksLikePlaylist;

  if (isPlaylist && upstream.ok) {
    const text = await upstream.text();
    if (/^\s*#EXTM3U/.test(text)) {
      const rewritten = await rewritePlaylist(env, streamId, text, finalUrl, route);
      return new Response(method === "HEAD" ? null : rewritten, {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.apple.mpegurl; charset=utf-8",
          "Cache-Control": "public, max-age=30",
          "Access-Control-Allow-Origin": "*",
        },
      });
    }
    return new Response(method === "HEAD" ? null : text, {
      status: upstream.status,
      headers: {
        "Content-Type": contentType || "application/octet-stream",
        "Cache-Control": "public, max-age=60",
        "Access-Control-Allow-Origin": "*",
      },
    });
  }

  // Some HLS providers serve MPEG-TS segments with an image content-type,
  // either raw or wrapped in a PNG polyglot. Extract the TS bytes for browsers.
  if (row.format === "hls" && upstream.ok && contentType.toLowerCase().startsWith("image/")) {
    const buffer = await upstream.arrayBuffer();
    // Nebula also uses image suffixes for fMP4 fragments. Keep MP4 boxes
    // intact even if their payload happens to contain TS sync bytes.
    const box = new TextDecoder().decode(buffer.slice(4, 8));
    const mp4 = box === "styp" || box === "moof" || box === "ftyp";
    const ts = mp4 ? null : extractTsFromPng(buffer);
    if (ts) {
      const body = ts.buffer.slice(ts.byteOffset, ts.byteOffset + ts.byteLength) as ArrayBuffer;
      return new Response(method === "HEAD" ? null : body, {
        status: 200,
        headers: {
          "Content-Type": "video/mp2t",
          "Content-Length": String(body.byteLength),
          "Cache-Control": "public, max-age=600",
          "Access-Control-Allow-Origin": "*",
        },
      });
    }
    return new Response(method === "HEAD" ? null : buffer, {
      status: upstream.status,
      headers: {
        "Content-Type": mp4 ? "video/mp4" : "video/mp2t",
        "Content-Length": String(buffer.byteLength),
        "Cache-Control": "public, max-age=600",
        "Access-Control-Allow-Origin": "*",
      },
    });
  }

  const responseHeaders = new Headers();
  for (const name of [
    "content-type",
    "content-length",
    "content-range",
    "accept-ranges",
    "last-modified",
    "etag",
  ]) {
    const value = upstream.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  if (row.source === "kydra" && row.format === "mp4" && upstream.ok && !contentType) {
    responseHeaders.set("content-type", "video/mp4");
  }
  if (row.source === "masoko" && row.format === "hls" && contentTypeLower.includes("javascript")) {
    responseHeaders.set("content-type", "video/mp2t");
  }
  if (!responseHeaders.has("cache-control")) {
    responseHeaders.set(
      "cache-control",
      row.format === "hls" ? "public, max-age=600" : "public, max-age=60",
    );
  }
  responseHeaders.set("access-control-allow-origin", "*");
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

export async function listProviders(env: Env): Promise<{ id: string; name: string }[]> {
  return enabledProviders(env).map((id) => ({ id, name: PROVIDER_NAMES[id] }));
}
