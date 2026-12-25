import type { MediaType, StreamFormat } from "../shared/types";
import {
  aesGcmDecrypt,
  base64UrlDecode,
  bytesToText,
  hexToBytes,
  solvePow,
} from "./crypto";
import {
  absoluteUrl,
  browserHeaders,
  CookieJar,
  fetchWithTimeout,
  getJson,
  getText,
  htmlDecode,
  parseJsonSafe,
  postJson,
  sleep,
  type HeaderMap,
} from "./http";

export interface Episode {
  season: number;
  episode: number;
}

export interface Candidate {
  source: string;
  provider: string;
  label: string;
  url: string;
  headers: HeaderMap;
  formatHint?: StreamFormat;
  hintQuality?: number;
  hintQualityLabel?: string;
}

export type ProviderId =
  | "cno"
  | "mapple"
  | "punkflix"
  | "vidrock"
  | "vidrift"
  | "braflix"
  | "cinemaos";

export const ALL_PROVIDERS: ProviderId[] = [
  "cno",
  "mapple",
  "punkflix",
  "vidrock",
  "vidrift",
  "braflix",
  "cinemaos",
];

export const PROVIDER_NAMES: Record<ProviderId, string> = {
  cno: "Cno.to",
  mapple: "Mapple",
  punkflix: "Punkflix",
  vidrock: "Vidrock",
  vidrift: "Vidrift",
  braflix: "Braflix",
  cinemaos: "CinemaOS",
};

export function tmdbPath(tmdb: number, ep?: Episode | null): string {
  return ep ? `tv/${tmdb}/${ep.season}/${ep.episode}` : `movie/${tmdb}`;
}

function formatFromUrl(url: string): StreamFormat {
  const lower = url.toLowerCase().split("?")[0] ?? "";
  if (lower.endsWith(".m3u8") || lower.endsWith(".m3u")) return "hls";
  if (lower.endsWith(".mkv")) return "mkv";
  if (lower.endsWith(".mp4") || lower.endsWith(".m4v") || lower.endsWith(".webm")) return "mp4";
  return "file";
}

export async function resolveProvider(
  provider: ProviderId,
  tmdb: number,
  ep: Episode | null,
): Promise<Candidate[]> {
  switch (provider) {
    case "cno":
      return resolveCno(tmdb, ep);
    case "punkflix":
      return resolvePunkflix(tmdb, ep);
    case "vidrock":
      return resolveVidrock(tmdb, ep);
    case "vidrift":
      return resolveVidrift(tmdb, ep);
    case "braflix":
      return resolveBraflix(tmdb, ep);
    case "cinemaos":
      return resolveCinemaos(tmdb, ep);
    case "mapple":
      return resolveMapple(tmdb, ep);
  }
}

function resolveCno(tmdb: number, ep: Episode | null): Promise<Candidate[]> {
  return Promise.resolve([
    {
      source: "cno",
      provider: PROVIDER_NAMES.cno,
      label: "server 21",
      url: `https://cno.to/api/s/21/${tmdbPath(tmdb, ep)}?v=3`,
      headers: {},
      formatHint: "hls",
    },
  ]);
}

async function resolvePunkflix(tmdb: number, ep: Episode | null): Promise<Candidate[]> {
  const referer = "https://player.cinezo.live/";
  const data = await getJson<{ stream?: { remux?: string; hls?: string } }>(
    `https://punkflix.net/${tmdbPath(tmdb, ep)}.json`,
    { Referer: referer },
  );
  const out: Candidate[] = [];
  for (const key of ["remux", "hls"] as const) {
    const url = data.stream?.[key];
    if (typeof url === "string" && url) {
      out.push({
        source: "punkflix",
        provider: PROVIDER_NAMES.punkflix,
        label: key,
        url,
        headers: { Referer: referer },
        formatHint: key === "remux" ? formatFromUrl(url) : "hls",
      });
    }
  }
  return out;
}

const VIDROCK_KEY =
  "7f3e9c2a8b5d1f4e6a9c3b7d2e5f8a1c4b6d9e2f5a8c1b4d7e9f2a5c8b1d4e7f";

async function vidrockDecrypt(enc: string): Promise<string> {
  const data = base64UrlDecode(enc.trimEnd().replace(/=+$/, ""));
  if (data.length < 12 + 16) throw new Error("vidrock ciphertext too short");
  const plain = await aesGcmDecrypt(
    hexToBytes(VIDROCK_KEY),
    data.slice(0, 12),
    data.slice(12),
  );
  return bytesToText(plain);
}

async function resolveVidrock(tmdb: number, ep: Episode | null): Promise<Candidate[]> {
  const referer = "https://vidrock.net/";
  const data = await getJson<Record<string, { url?: string; language?: string }>>(
    `https://vidrock.net/api/${tmdbPath(tmdb, ep)}`,
    { Referer: referer },
  );
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("vidrock: unexpected response");
  }
  const out: { english: boolean; candidate: Candidate }[] = [];
  for (const [name, server] of Object.entries(data)) {
    if (!server || typeof server.url !== "string" || !server.url) continue;
    let plain: string;
    try {
      plain = await vidrockDecrypt(server.url);
    } catch {
      continue;
    }
    if (!/^https?:\/\//i.test(plain)) continue;
    out.push({
      english: (server.language ?? "").toLowerCase() === "english",
      candidate: {
        source: "vidrock",
        provider: PROVIDER_NAMES.vidrock,
        label: name,
        url: plain,
        headers: { Referer: referer, Origin: "https://vidrock.net" },
        formatHint: "hls",
      },
    });
  }
  out.sort((a, b) => Number(b.english) - Number(a.english));
  return out.map((item) => item.candidate);
}

function extractAssignedJson(text: string, marker: string): unknown {
  const markerIndex = text.indexOf(marker);
  if (markerIndex < 0) throw new Error(`missing ${marker}`);
  const eq = text.indexOf("=", markerIndex + marker.length);
  if (eq < 0) throw new Error(`missing = after ${marker}`);
  let i = eq + 1;
  while (i < text.length && /\s/.test(text[i] ?? "")) i++;
  if (text[i] !== "{") throw new Error(`${marker} is not an object`);
  const start = i;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
    } else if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) return JSON.parse(text.slice(start, i + 1));
    }
  }
  throw new Error(`${marker} object was not closed`);
}

async function resolveVidrift(tmdb: number, ep: Episode | null): Promise<Candidate[]> {
  const path = tmdbPath(tmdb, ep);
  const embed = `https://embed.vidrift.net/embed/${path}`;
  const pageHeaders = {
    ...browserHeaders("iframe", "navigate", "cross-site"),
    Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
  };
  const html = await getText(embed, pageHeaders);
  const meta = extractAssignedJson(html, "embedMeta") as {
    playbackToken?: string;
    parent?: string;
    off?: string[];
  };
  const token = meta.playbackToken;
  if (!token) throw new Error("vidrift: no playbackToken");
  const parent = meta.parent ?? "";
  const off = Array.isArray(meta.off) ? meta.off : [];
  const apiHeaders = {
    ...browserHeaders("empty", "cors", "same-origin"),
    Referer: embed,
    Accept: "*/*",
  };
  const out: Candidate[] = [];
  const seen = new Set<string>();
  for (const provider of ["titan", "vela", "atlas"]) {
    if (off.includes(provider)) continue;
    const url = new URL(`https://embed.vidrift.net/api/source/${path}`);
    url.searchParams.set("token", token);
    url.searchParams.set("provider", provider);
    url.searchParams.set("parent", parent);
    let data: {
      success?: boolean;
      maxRes?: number;
      quality?: string;
      streams?: { url?: string; proxyUrl?: string; name?: string }[];
    };
    try {
      data = await getJson(url.toString(), apiHeaders);
    } catch {
      continue;
    }
    const hint =
      typeof data.maxRes === "number" && data.maxRes > 0
        ? data.maxRes
        : parseQualityNumber(data.quality ?? "");
    for (const stream of data.streams ?? []) {
      const streamUrl = stream.url || stream.proxyUrl;
      if (!streamUrl || seen.has(streamUrl)) continue;
      seen.add(streamUrl);
      const label = stream.name ? `${provider} · ${stream.name}` : provider;
      out.push({
        source: "vidrift",
        provider: PROVIDER_NAMES.vidrift,
        label,
        url: streamUrl,
        headers: {},
        formatHint: "hls",
        hintQuality: hint || undefined,
      });
    }
  }
  return out;
}

async function resolveBraflix(tmdb: number, ep: Episode | null): Promise<Candidate[]> {
  let data = await getJson<{
    status?: string;
    jobId?: string;
    job?: { id?: string };
    error?: string;
    message?: string;
    result?: { file?: { stream?: string }; source?: { quality?: string } };
  }>(`https://braflix.dev/api/play/${tmdbPath(tmdb, ep)}?async=1&wait=1`, undefined, {
    timeoutMs: 7_000,
    retries: 1,
  });
  const deadline = Date.now() + 9_000;
  for (let i = 0; i < 4; i++) {
    if (data.status !== "running") break;
    const job = data.jobId ?? data.job?.id;
    if (!job) throw new Error("braflix: running job has no id");
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await sleep(Math.min(700, remaining));
    data = await getJson(`https://braflix.dev/api/jobs/${job}?wait=1`, undefined, {
      timeoutMs: Math.min(6_000, Math.max(1_500, deadline - Date.now())),
      retries: 1,
    });
  }
  const stream = data.result?.file?.stream;
  if (typeof stream !== "string" || !stream) {
    throw new Error(`braflix: ${data.error ?? data.status ?? "no source"}`);
  }
  const proxied = new URL(stream, "https://braflix.dev/");
  const directParam = proxied.searchParams.get("url");
  const direct = directParam && /^https?:\/\//i.test(directParam) ? directParam : proxied.toString();
  const quality = data.result?.source?.quality ?? "";
  const hint = parseQualityNumber(quality);
  return [
    {
      source: "braflix",
      provider: PROVIDER_NAMES.braflix,
      label: quality || "mp4",
      url: direct,
      headers: {},
      formatHint: formatFromUrl(direct),
      hintQuality: hint || undefined,
      hintQualityLabel: hint ? qualityLabel(hint) : quality || undefined,
    },
  ];
}

async function resolveCinemaos(tmdb: number, ep: Episode | null): Promise<Candidate[]> {
  const query = ep
    ? `type=tv&id=${tmdb}&season=${ep.season}&episode=${ep.episode}`
    : `type=movie&id=${tmdb}`;
  const data = await getJson<{
    links?: { url?: string; quality?: number | string; source?: string; name?: string }[];
  }>(`https://cinemaos.live/api/download?${query}`, undefined, {
    timeoutMs: 9_000,
    retries: 1,
  });
  const out: Candidate[] = [];
  for (const link of data.links ?? []) {
    if (typeof link.url !== "string") continue;
    let url: URL;
    try {
      url = new URL(link.url);
    } catch {
      continue;
    }
    if ((url.hostname ?? "").endsWith("111477.xyz")) continue;
    const hint = parseQualityNumber(String(link.quality ?? link.source ?? link.name ?? ""));
    const label = (link.source || link.name || (hint ? qualityLabel(hint) : "download")).slice(0, 80);
    out.push({
      source: "cinemaos",
      provider: PROVIDER_NAMES.cinemaos,
      label,
      url: url.toString(),
      headers: {},
      formatHint: formatFromUrl(url.toString()),
      hintQuality: hint || undefined,
      hintQualityLabel: hint ? qualityLabel(hint) : undefined,
    });
  }
  return out;
}

const MAPPLE = "https://mapple.fun";

async function mappleVisit(jar: CookieJar, page: string): Promise<void> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetchWithTimeout(page, {
        headers: jar.withHeaders({ Accept: "text/html,*/*;q=0.8" }),
        timeoutMs: 15_000,
      });
      jar.update(res);
      if (!res.ok) {
        await res.body?.cancel();
        const error = new Error(`GET ${page}: HTTP ${res.status}`);
        // 403/404 will not change on retry; save subrequests.
        if (res.status < 500 && res.status !== 429) throw error;
        lastError = error;
        if (attempt < 3) await sleep(500 * attempt);
        continue;
      }
      await res.text();
      return;
    } catch (error) {
      lastError = error;
      if (error instanceof Error && /: HTTP 4\d\d$/.test(error.message) && !error.message.endsWith("429")) {
        break;
      }
      if (attempt < 3) await sleep(500 * attempt);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

async function mapplePost(
  jar: CookieJar,
  referer: string,
  path: string,
  body: unknown,
): Promise<Record<string, unknown>> {
  const res = await fetchWithTimeout(`${MAPPLE}${path}`, {
    method: "POST",
    headers: jar.withHeaders({
      Origin: MAPPLE,
      Referer: referer,
      Accept: "application/json",
      "Content-Type": "application/json",
    }),
    body: JSON.stringify(body),
    timeoutMs: 15_000,
  });
  jar.update(res);
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`POST mapple ${path}: HTTP ${res.status}: ${text.slice(0, 120)}`);
  }
  const parsed = parseJsonSafe(text) as Record<string, unknown> | null;
  if (!parsed || typeof parsed !== "object") throw new Error(`mapple ${path}: not JSON`);
  return parsed;
}

async function resolveMapple(tmdb: number, ep: Episode | null): Promise<Candidate[]> {
  const jar = new CookieJar();
  const kind = ep ? "tv" : "movie";
  const slug = ep ? `${ep.season}-${ep.episode}` : "";
  const page = ep
    ? `${MAPPLE}/watch/tv/${tmdb}/${ep.season}-${ep.episode}`
    : `${MAPPLE}/watch/movie/${tmdb}`;
  await mappleVisit(jar, page);
  const session = await mapplePost(jar, page, "/api/ui/bootstrap", {});
  const token = session.token;
  if (typeof token !== "string" || !token) throw new Error("mapple: no session token");

  const mediaBody: Record<string, unknown> = {
    mediaId: tmdb,
    mediaType: kind,
    tv_slug: slug,
    requestToken: token,
  };
  let media = await mapplePost(jar, page, "/api/media-session", mediaBody);
  if (media.requiresPow === true) {
    const pow = (media.pow ?? {}) as {
      challenge?: string;
      difficulty?: number;
      challengeId?: unknown;
    };
    const nonce = solvePow(pow.challenge ?? "", Number(pow.difficulty ?? 0));
    mediaBody.pow = { challengeId: pow.challengeId, nonce: String(nonce) };
    media = await mapplePost(jar, page, "/api/media-session", mediaBody);
  }
  const streamToken = media.token;
  if (typeof streamToken !== "string" || !streamToken) throw new Error("mapple: no media session");

  const enc = await mapplePost(jar, page, "/api/media/prepare", {
    data: { mediaId: tmdb, mediaType: kind, tv_slug: slug, source: "mapple" },
    endpoint: "stream-encrypted",
    requestToken: token,
  });
  if (typeof enc.url !== "string" || !enc.url) throw new Error("mapple: no stream URL");
  const streamUrl = new URL(enc.url, MAPPLE);
  streamUrl.searchParams.set("requestToken", token);
  streamUrl.searchParams.set("token", streamToken);
  const res = await fetchWithTimeout(streamUrl.toString(), {
    headers: jar.withHeaders({
      Origin: MAPPLE,
      Referer: page,
      Accept: "application/json",
    }),
    timeoutMs: 15_000,
  });
  jar.update(res);
  const text = await res.text();
  if (!res.ok) throw new Error(`mapple stream: HTTP ${res.status}`);
  const data = parseJsonSafe(text) as {
    data?: { stream_url?: string };
  } | null;
  const url = data?.data?.stream_url;
  if (!url) throw new Error("mapple: no stream in response");
  return [
    {
      source: "mapple",
      provider: PROVIDER_NAMES.mapple,
      label: "mapple",
      url,
      headers: { Referer: `${MAPPLE}/` },
      formatHint: "hls",
      hintQuality: 1080,
    },
  ];
}

export function parseQualityNumber(value: string | number | null | undefined): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    if (value >= 100) return Math.round(value);
    return 0;
  }
  const text = String(value ?? "").toLowerCase();
  if (!text) return 0;
  if (/\b(2160|4k|uhd)\b/.test(text) || text.includes("2160p")) return 2160;
  if (/\b(1440|2k)\b/.test(text) || text.includes("1440p")) return 1440;
  if (/\b1080\b/.test(text) || text.includes("1080p") || text.includes("fhd")) return 1080;
  if (/\b720\b/.test(text) || text.includes("720p")) return 720;
  if (/\b576\b/.test(text) || text.includes("576p")) return 576;
  if (/\b480\b/.test(text) || text.includes("480p")) return 480;
  if (/\b360\b/.test(text) || text.includes("360p")) return 360;
  const match = text.match(/(\d{3,4})p/);
  if (match) return Number(match[1]);
  return 0;
}

/** Quality from a URL's path only (never from random base64 signatures in the query). */
export function qualityFromUrl(url: string): number {
  try {
    const pathname = new URL(url).pathname;
    const text = decodeURIComponent(pathname).replace(/[^a-zA-Z0-9]+/g, " ").toLowerCase();
    return parseQualityNumber(text);
  } catch {
    return 0;
  }
}

export function qualityLabel(height: number): string {
  if (height >= 2160) return "4K";
  if (height >= 1440) return "1440p";
  if (height >= 1080) return "1080p";
  if (height >= 720) return "720p";
  if (height >= 576) return "576p";
  if (height >= 480) return "480p";
  if (height >= 360) return "360p";
  if (height > 0) return `${height}p`;
  return "SD";
}

export { htmlDecode, absoluteUrl };
