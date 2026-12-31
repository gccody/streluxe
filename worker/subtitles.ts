import { bibliographic, languageCode, languageNames } from "../shared/languages";
import type { MediaType, SubtitleOffer } from "../shared/types";
import { hmacSha256Base64Url, timingSafeEqual } from "./crypto";
import type { Env } from "./env";
import { cnoImdbId } from "./providers";
import { tmdbConfigured, tmdbImdbId } from "./tmdb";

interface Title {
  media_type: MediaType;
  tmdb_id: number;
  season: number | null;
  episode: number | null;
}

const download = "https://subs5.strem.io/en/download/subencoding-stremio-utf8/src-api/file/";

// Neither the directory nor a client can supply an arbitrary proxy target.
async function read(url: string): Promise<string> {
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(5500) });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw Error("Subtitles unavailable");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0, text = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return text + decoder.decode();
    bytes += value.length;
    if (bytes > 2_000_000) {
      await reader.cancel();
      throw Error("Subtitle response too large");
    }
    text += decoder.decode(value, { stream: true });
  }
}

export async function subtitleDirectory(env: Env, title: Title): Promise<SubtitleOffer[]> {
  const { media_type: type, tmdb_id: id, season, episode } = title;
  const imdb = (tmdbConfigured(env) ? await tmdbImdbId(env, type, id).catch(() => null) : null)
    || await cnoImdbId(type, id);
  if (!imdb || !/^tt\d{7,9}$/.test(imdb)) return [];
  const path = type === "movie" ? "movie/" + imdb : `series/${imdb}:${season}:${episode}`;
  const data = JSON.parse(await read("https://opensubtitles-v3.strem.io/subtitles/" + path + ".json"));
  const tracks = new Map<string, SubtitleOffer>();
  if (!Array.isArray(data?.subtitles)) return [];
  // Keep the first release per language in the provider's order.
  for (const item of data.subtitles) {
    if (type === "tv" && (item?.season !== season || item?.episode !== episode)) continue;
    if (type === "movie" && (item?.season || item?.episode)) continue;
    if (typeof item?.url !== "string" || !item.url.startsWith(download)) continue;
    const file = item.url.slice(download.length);
    const language = languageCode(item.lang);
    if (!/^\d{1,15}$/.test(file) || !language || tracks.has(language)) continue;
    tracks.set(language, {
      language, label: languageNames[language]! + " · OpenSubtitles", file,
      iso3: bibliographic.get(language) ?? language,
    });
  }
  return [...tracks.values()].sort((a, b) => a.label.localeCompare(b.label));
}

const signature = (session: string, stream: number, file: string) =>
  hmacSha256Base64Url(session, `subtitle:${stream}:${file}`);

/** Cache only the public directory. Issue file references for this session and stream. */
export async function subtitleList(env: Env, session: string, stream: number,
  cached: (key: string, load: () => Promise<SubtitleOffer[]>) => Promise<SubtitleOffer[]>) {
  const title = await env.DB.prepare("SELECT media_type,tmdb_id,season,episode FROM streams WHERE id=?")
    .bind(stream).first<Title>();
  if (!title) return new Response(null, { status: 404 });
  const key = ["subtitles", title.media_type, title.tmdb_id, title.season, title.episode].join(":");
  const offers = await cached(key, () => subtitleDirectory(env, title)).catch(() => []);
  const tracks = await Promise.all(offers.map(async track => ({
    ...track, file: track.file + "-" + await signature(session, stream, track.file),
  })));
  return Response.json({ tracks });
}

function seconds(time: string) {
  const [h, m, s] = time.split(":").map(Number);
  return h * 3600 + m * 60 + s;
}

/** Rebuild well-formed cues only. Discard file headers, positioning and embedded markup. */
export function subtitleCues(text: string) {
  const cues = [];
  for (const block of text.replace(/\r\n?/g, "\n").split(/\n[ \t]*\n+/)) {
    const match = /^(\d{2,3}:[0-5]\d:[0-5]\d[,.]\d{3})[ \t]*-->[ \t]*(\d{2,3}:[0-5]\d:[0-5]\d[,.]\d{3})[^\n]*\n([\s\S]+)/m.exec(block);
    if (!match) continue;
    const from = match[1].replace(",", "."), to = match[2].replace(",", ".");
    const start = seconds(from), end = seconds(to);
    const body = match[3].replace(/<[^<>\n]*>|\{\\[^{}\n]*\}|\0/g, "").trim();
    if (body && end > start) cues.push({ start, end, text: body, from, to });
  }
  return cues.sort((a, b) => a.start - b.start);
}

export async function subtitleFile(session: string, stream: number, name: string) {
  const match = /^(\d{1,15})-([\w-]{43})\.(vtt|srt|json)$/.exec(name);
  if (!match || !await timingSafeEqual(match[2], await signature(session, stream, match[1]))) {
    return new Response(null, { status: 404 });
  }
  const cues = await read(download + match[1]).then(subtitleCues).catch(() => []);
  if (!cues.length) return new Response(null, { status: 404 });
  if (match[3] === "json") return Response.json(cues.map(({ start, end, text }) => ({ start, end, text })));
  const srt = match[3] === "srt";
  const body = cues.map(({ from, to, text }, index) => {
    const timing = from + " --> " + to;
    if (srt) return `${index + 1}\n${timing.replaceAll(".", ",")}\n${text}\n\n`;
    return timing + "\n" + text.replaceAll("<", "&lt;").replaceAll(">", "&gt;") + "\n\n";
  }).join("");
  return new Response(srt ? body : "WEBVTT\n\n" + body, {
    headers: { "Content-Type": (srt ? "application/x-subrip" : "text/vtt") + "; charset=utf-8" },
  });
}
