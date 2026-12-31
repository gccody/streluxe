import { archiveMovie, indexedArchive } from "./films";
import { fetchWithTimeout, getJson, sleep, type HeaderMap } from "./http";
import type { Candidate, CnoMetadata, Episode } from "./providers";

export const ADDON_NAMES = {
  masoko: "WebStreamr Masoko",
  fenixflix: "FenixFlix",
  kydra: "Kydra Web",
  plavio: "PlavioHD",
};
export type Addon = keyof typeof ADDON_NAMES;

const languages = encodeURIComponent(JSON.stringify({ multi: "on", en: "on", es: "on", de: "on", tr: "on" }));
// Limit upstream fan-out. The unconfigured Plavio lookup often exceeds the Worker budget.
const plavioSources = {
  source_MoviesBazar: "on", source_MultiMovies: "on", source_Cinejoy: "on",
};
const plavio = "https://hd.plavio.site/";
const plavioMovies = plavio + encodeURIComponent(JSON.stringify({ ...plavioSources, source_FrameXTV: "on" }));
const endpoints: Record<Addon, string> = {
  masoko: "https://mc.masoko.net/" + languages,
  fenixflix: "https://fenixflix.fenixhub.online",
  kydra: "https://kydra-addon.vercel.app",
  plavio: plavio + encodeURIComponent(JSON.stringify({ ...plavioSources, source_4KHDHub: "on" })),
};

// Only these episode relays returned seekable MKVs. Other workers.dev
// tenants are unrelated, even if their paths look like a HubCloud link.
const hubRelays = new Set([
  "delicate-grass-b270.terapiyo239.workers.dev",
  "lingering-shadow-83ae.naceral3284500.workers.dev",
  "spring-flower-340b.bajosa9590.workers.dev",
  "workers.telegramcdn.workers.dev",
]);

export function matchesEpisode(filename: string, ep: Episode): boolean {
  const match = filename.match(/\bS(\d+)E(\d+)\b/i);
  return !!match && Number(match[1]) === ep.season && Number(match[2]) === ep.episode;
}

function hubEpisode(url: string, ep: Episode): boolean {
  const relay = url.match(/^https:\/\/([\w.-]+)\/[a-f0-9]{96}::[a-f0-9]{32}\/\d{10}\/((?:[\w.()+\[\]-]|%20)+\.mkv)$/);
  return !!relay && hubRelays.has(relay[1]) && matchesEpisode(decodeURIComponent(relay[2]), ep);
}

interface Offer {
  url: string;
  name?: string;
  title?: string;
  behaviorHints?: { bingeGroup?: string; filename?: string };
}

// Most scrapers default to on. Request only the Internet Archive option.
const sootioConfig = encodeURIComponent(JSON.stringify({
  DebridServices: [{
    provider: "httpstreaming", http4khdhub: false, httpHDHub4u: false, httpMoviesDrive: false,
    httpMalluMv: false, httpCineDoze: false, httpVixSrc: false, httpAnimeFlix: false,
    http111477: false, httpPixeldrain: false, httpMkvBase: false, httpMkvDrama: false,
    httpVadapav: false, httpInternetArchive: true,
  }],
  DebridProvider: "httpstreaming",
}));

const archivePrefix = "https://sooti.info/resolve/httpstreaming/" + encodeURIComponent("https://archive.org/download/");

export async function resolveSootio(meta: CnoMetadata, provider: string): Promise<Candidate[]> {
  const { title, year, runtime } = meta;
  if (typeof title !== "string" || !title.trim() || !year || !Number.isInteger(year) ||
      !runtime || !Number.isFinite(runtime) || runtime <= 0) return [];
  const url = "https://sooti.info/" + sootioConfig + "/stream/movie/" + meta.imdbId + ".json";
  const search = (timeoutMs: number) => getJson<{ streams?: Offer[] }>(url, {}, { retries: 1, timeoutMs });
  const start = Date.now();
  let data = await search(8_000);
  // A cold search can return empty after ~6s while Sootio finishes filling
  // its cache. Allow one short recheck, leaving time for Archive metadata.
  if (data?.streams?.length === 0 && Date.now() - start >= 5_000) {
    await sleep(1_000);
    data = await search(1_500);
  }
  if (!Array.isArray(data?.streams)) return [];
  // Use only item IDs, never resolver redirects, filenames or supplied headers.
  const items = new Set<string>();
  for (const item of data.streams) {
    if (item?.behaviorHints?.bingeGroup !== "internetarchive-streams" || typeof item.url !== "string") continue;
    if (!item.url.startsWith(archivePrefix)) continue;
    const id = item.url.slice(archivePrefix.length).match(/^(\w[\w.-]*)%2F[^/?#]+\.mp4$/)?.[1];
    if (id && id !== indexedArchive(meta.id)) items.add(id);
    if (items.size === 3) break;
  }
  const results = await Promise.allSettled([...items].map(id =>
    archiveMovie(id, runtime, { source: "sootio", provider }, { title, year }),
  ));
  return results.flatMap(result => result.status === "fulfilled" ? result.value : []);
}

// These add-ons can include external links, subscription prompts and arbitrary
// request headers. Only use known media routes and locally defined headers.
export async function resolveAddon(source: Addon, tmdb: number, ep: Episode | null): Promise<Candidate[]> {
  const endpoint = source === "plavio" && !ep ? plavioMovies : endpoints[source];
  const path = ep ? `series/tmdb:${tmdb}:${ep.season}:${ep.episode}` : `movie/tmdb:${tmdb}`;
  const data = await getJson<{ streams?: Offer[] }>(
    `${endpoint}/stream/${path}.json`, {}, { retries: 1, timeoutMs: 10_000 },
  );
  if (!Array.isArray(data?.streams)) return [];
  const offers = data.streams.filter(item => typeof item?.url === "string" && item.url.startsWith("https://"));
  const base = { source, provider: ADDON_NAMES[source] };
  const candidates: Candidate[] = [];
  function add(url: string, label: string, headers: HeaderMap = {}, hintQuality?: number, formatHint: Candidate["formatHint"] = "hls") {
    if (candidates.some(c => c.url === url || c.label === label)) return;
    candidates.push({ ...base, label, url, headers, formatHint, hintQuality });
  }

  if (source === "masoko") {
    for (const [group, label] of [
      ["allmovieland-allmovieland-en", "AllMovieLand · English"],
      ["filmizip-abstream-multi", "FilmiZip · AbStream"],
      ["allmovieland-allmovieland-es", "AllMovieLand · Spanish"],
      ["allmovieland-allmovieland-hi", "AllMovieLand · Hindi"],
      ["allmovieland-allmovieland-ta", "AllMovieLand · Tamil"],
      ["allmovieland-allmovieland-te", "AllMovieLand · Telugu"],
    ] as const) {
      const relay = offers.find(item => item.behaviorHints?.bingeGroup === "webstreamr-" + group &&
        /^https:\/\/r\.masoko\.net\/hls\/[\w-]+\/[\w-]+\/playlist\.m3u8$/.test(item.url));
      if (relay) add(relay.url, label);
    }
    for (const { url, name, behaviorHints } of offers) {
      const group = behaviorHints?.bingeGroup;
      if (group === "webstreamr-fullhdfilmizlesene-rapidvid-tr" &&
          /^https:\/\/s\d+\.(?:cdnimg1399|cdnimg5891|cdnimg7021|cdnimgs5403|cdnimgs9087|cdnimgs9377)\.shop\/m\w\/[\w-]+$/.test(url)) {
        // Masoko can call cropped UHD "1440p". Prioritize these for probing.
        const hint = quality(name);
        add(url, "RapidVid · Turkish", { Referer: "https://rapidvid.org/" }, hint && hint >= 1440 ? hint : undefined);
      } else if ((group === "webstreamr-kinoking-vidsonic-de" || group === "webstreamr-filmpalast-vidsonic-de") &&
          /^https:\/\/fr-cdn-0-vs\.zfs-bucket\.online\/secure\/\d+\/[\w-]+\/master\.m3u8\?\S+$/.test(url)) {
        add(url, "Vidsonic · German", { Origin: "https://vidsonic.net" });
      } else if (group === "webstreamr-filmpalast-vidara-de" &&
          /^https:\/\/s\d+-s\d+\.97bf1\.com\/hls\/[\w-]+\/master\.m3u8\?\S+$/.test(url)) {
        add(url, "Vidara · German", { Origin: "https://vidaraa.cc" });
      }
    }
  } else if (source === "kydra") {
    const mp4 = ep
      ? `https://pub-1a58381da26d4f2c8f093296c23c8d8e.r2.dev/series/${tmdb}/t${ep.season}/e${ep.episode}.mp4`
      : `https://pub-85b144efe7c44f82b73f697fc8af4937.r2.dev/filmes/${tmdb}.mp4`;
    for (const { url, title } of offers) {
      if (url === mp4) add(url, "Kratos · Portuguese", {}, quality(title), "mp4");
      if (/^https:\/\/res\.good-videos\.net\/\d+\/\d+\/pt\/\d+\/\d+\/hls\/index\.m3u8$/.test(url)) {
        add(url, "Poseidon · Portuguese", {}, quality(title));
      }
      if (/^https:\/\/kydra-addon\.vercel\.app\/hls\/atena\/[\w.-]+\.m3u8$/.test(url)) {
        add(url, "Atena · Portuguese", {}, quality(title));
      }
    }
  } else if (source === "plavio") {
    for (const { url, title, name } of offers) {
      if (ep && typeof name === "string" && name.endsWith(" 4KHDHub 2160p") &&
          typeof title === "string" && /\bEnglish\b/i.test(title) && hubEpisode(url, ep)) {
        add(url, "4KHDHub", {}, 2160, "mkv");
        continue;
      }
      if (!ep && url.startsWith("https://api.framextv.app/api/proxy?")) {
        const params = new URL(url).searchParams;
        const target = params.get("url") ?? "";
        // Bind the nested relay target to this movie. Never forward arbitrary
        // proxy parameters or headers supplied by the add-on.
        const match = target.match(/^https:\/\/api\.rousav\.tech\/p\/[\w-]+\/d\/\d{2}\/movies\/\d{2}\/(\d+)\/v\/4k\/master\.m3u8$/);
        if (match?.[1] !== String(tmdb)) continue;
        const query = new URLSearchParams({ origin: "https://bingr.st", referer: "https://bingr.st/", url: target });
        add("https://api.framextv.app/api/proxy?" + query, "FrameXTV", {}, 2160);
        continue;
      }
      if (/^https:\/\/img1\.(?:hscow|fcxmb)\.com\/hls(?:_mps)?\/[a-f0-9]+\/\d+\/index_\d+\.m3u8(?:\?\S+)?$/.test(url)) {
        const language = typeof title === "string" && title.match(/ · (English|Spanish|Hindi|Telugu|Tamil|Kannada|OST)$/)?.[1];
        if (language) add(url, "MultiMovies · " + language, {
          Origin: "https://vidrock.to", Referer: "https://vidrock.to/",
        }, quality(title));
      }
      if (/^https:\/\/nebula\.bright67\.online\/hls\/[a-f0-9-]+\/master\.m3u8$/.test(url)) {
        add(url, "CineJoy · Nebula", { Origin: "https://cinejoy.pk", Referer: "https://cinejoy.pk/" });
      }
      // Both MoviesBazar entries use the same master with separate audio tracks.
      if (/^https:\/\/vz-3e1cd9de-c9b\.b-cdn\.net\/[a-f0-9-]+\/playlist\.m3u8(?:\?default_audio=English)?$/.test(url)) {
        add(url, "MoviesBazar · English / Hindi", { Referer: "https://www.moviesbazar.media/" });
      }
    }
  } else {
    return resolveFenix(offers, !ep);
  }
  return candidates;
}

function quality(text?: string): number | undefined {
  const height = typeof text === "string" && text.match(/\b(480|720|1080|1440|2160)p\b/i);
  return height ? Number(height[1]) : undefined;
}

export const ATLAS_HOST = "cdn.giripocapia.lat";

async function resolveFenix(offers: Offer[], movie: boolean): Promise<Candidate[]> {
  // Badger and Zeus returned the same files. Pick one copy per language.
  const selected = new Map<string, Offer>();
  for (const item of offers) {
    if (!/^https:\/\/stream\.fenixhub\.online\/ff\/r\/[\w-]+(?:\/m)?\?vid=(?:tmdb:|tt)\d+$/.test(item.url)) continue;
    const group = item.behaviorHints?.bingeGroup;
    if (typeof group !== "string" || typeof item.title !== "string") continue;
    if (movie && group === "fenixflix-atlas" && item.behaviorHints?.filename === "2160p" && item.title.includes("Dublado")) {
      selected.set("Atlas HEVC · Portuguese", item);
    } else if (group === "fenixflix-hollymovies-dub") selected.set("Hollymovies · Portuguese", item);
    else if (/^fenixflix-fenixhub-dub-(?:hd|720p|1080p)$/.test(group)) selected.set("FenixHub · Portuguese", item);
    else if (group === "fenixflix-zeus" || group === "fenixflix-badger") {
      const key = item.title.includes("Legendado") ? "Subtitled" : "Portuguese";
      if (!selected.has(key) || group === "fenixflix-zeus") selected.set(key, item);
    }
  }

  const results = await Promise.allSettled([...selected].map(async ([label, item]): Promise<Candidate> => {
    const res = await fetchWithTimeout(item.url, { redirect: "manual", timeoutMs: 4_000 });
    await res.body?.cancel();
    const url = new URL(res.headers.get("location") ?? "");
    const hls = label.startsWith("Hollymovies");
    const atlas = item.behaviorHints?.bingeGroup === "fenixflix-atlas";
    if (atlas) {
      // The relay advertises HTTP, but the same file supports HTTPS.
      if (url.protocol === "http:") url.protocol = "https:";
      if (!/^\/movie\/play\/[a-f0-9-]{36}\/\d+\.mp4$/.test(url.pathname) || url.search || url.hash)
        throw new Error("Unexpected Atlas path");
    }
    const host = atlas ? ATLAS_HOST : hls ? "embedplayer2.xyz" : label.startsWith("FenixHub")
      ? "passing-melinda-onomed1-d0cbec40.koyeb.app" : "shy-rain-0798.i3c2953iaijq.workers.dev";
    if (res.status !== 302 || url.origin !== "https://" + host || url.username || url.password ||
        (hls && !url.pathname.endsWith("/master.m3u8"))) throw new Error("Unexpected FenixFlix redirect");
    const server = item.behaviorHints?.bingeGroup === "fenixflix-zeus" ? "Zeus" : "Badger";
    return {
      source: "fenixflix", provider: ADDON_NAMES.fenixflix,
      label: label.includes(" · ") ? label : server + " · " + label,
      url: url.href, headers: {}, formatHint: hls ? "hls" : "mp4",
      hintQuality: hls ? undefined : quality(item.behaviorHints?.filename),
    };
  }));
  return results.flatMap(r => r.status === "fulfilled" ? [r.value] : []);
}
