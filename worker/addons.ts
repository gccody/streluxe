import { fetchWithTimeout, getJson, type HeaderMap } from "./http";
import type { Candidate, Episode } from "./providers";

export const ADDON_NAMES = {
  masoko: "WebStreamr Masoko",
  fenixflix: "FenixFlix",
  kydra: "Kydra Web",
  plavio: "PlavioHD",
};
export type Addon = keyof typeof ADDON_NAMES;

const languages = encodeURIComponent(JSON.stringify({ multi: "on", en: "on", de: "on", tr: "on" }));
// Limit upstream fan-out. The unconfigured Plavio lookup often exceeds the Worker budget.
const plavioSources = encodeURIComponent(JSON.stringify({
  source_MoviesBazar: "on", source_MultiMovies: "on", source_Cinejoy: "on",
}));
const endpoints: Record<Addon, string> = {
  masoko: "https://mc.masoko.net/" + languages,
  fenixflix: "https://fenixflix.fenixhub.online",
  kydra: "https://kydra-addon.vercel.app",
  plavio: "https://hd.plavio.site/" + plavioSources,
};

interface Offer {
  url: string;
  title?: string;
  behaviorHints?: { bingeGroup?: string; filename?: string };
}

// These add-ons can include external links, subscription prompts and arbitrary
// request headers. Only use known media routes and locally defined headers.
export async function resolveAddon(source: Addon, tmdb: number, ep: Episode | null): Promise<Candidate[]> {
  const path = ep ? `series/tmdb:${tmdb}:${ep.season}:${ep.episode}` : `movie/tmdb:${tmdb}`;
  const data = await getJson<{ streams?: Offer[] }>(
    `${endpoints[source]}/stream/${path}.json`, {}, { retries: 1, timeoutMs: source === "plavio" ? 6_000 : 10_000 },
  );
  if (!Array.isArray(data?.streams)) return [];
  const offers = data.streams.filter(item => typeof item?.url === "string" && item.url.startsWith("https://"));
  const base = { source, provider: ADDON_NAMES[source] };
  const candidates: Candidate[] = [];
  function add(url: string, label: string, headers: HeaderMap = {}, hintQuality?: number, mp4 = false) {
    if (candidates.some(c => c.url === url || c.label === label)) return;
    candidates.push({ ...base, label, url, headers, formatHint: mp4 ? "mp4" : "hls", hintQuality });
  }

  if (source === "masoko") {
    for (const [group, label] of [
      ["allmovieland-allmovieland-en", "AllMovieLand · English"],
      ["filmizip-abstream-multi", "FilmiZip · AbStream"],
      ["allmovieland-allmovieland-hi", "AllMovieLand · Hindi"],
      ["allmovieland-allmovieland-ta", "AllMovieLand · Tamil"],
      ["allmovieland-allmovieland-te", "AllMovieLand · Telugu"],
    ] as const) {
      const relay = offers.find(item => item.behaviorHints?.bingeGroup === "webstreamr-" + group &&
        /^https:\/\/r\.masoko\.net\/hls\/[\w-]+\/[\w-]+\/playlist\.m3u8$/.test(item.url));
      if (relay) add(relay.url, label);
    }
    for (const { url, behaviorHints } of offers) {
      const group = behaviorHints?.bingeGroup;
      if (group === "webstreamr-fullhdfilmizlesene-rapidvid-tr" &&
          /^https:\/\/s\d+\.(?:cdnimg1399|cdnimgs9377)\.shop\/m\w\/[\w-]+$/.test(url)) {
        add(url, "RapidVid · Turkish", { Referer: "https://rapidvid.org/" });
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
      if (url === mp4) add(url, "Kratos · Portuguese", {}, quality(title), true);
      if (/^https:\/\/res\.good-videos\.net\/\d+\/\d+\/pt\/\d+\/\d+\/hls\/index\.m3u8$/.test(url)) {
        add(url, "Poseidon · Portuguese", {}, quality(title));
      }
      if (/^https:\/\/kydra-addon\.vercel\.app\/hls\/atena\/[\w.-]+\.m3u8$/.test(url)) {
        add(url, "Atena · Portuguese", {}, quality(title));
      }
    }
  } else if (source === "plavio") {
    for (const { url, title } of offers) {
      if (/^https:\/\/img1\.(?:hscow|fcxmb)\.com\/hls(?:_mps)?\/[a-f0-9]+\/\d+\/index_\d+\.m3u8(?:\?\S+)?$/.test(url)) {
        const language = typeof title === "string" && title.match(/ · (English|Hindi|Telugu|Tamil|Kannada|OST)$/)?.[1];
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
    return resolveFenix(offers);
  }
  return candidates;
}

function quality(text?: string): number | undefined {
  const height = typeof text === "string" && text.match(/\b(480|720|1080|2160)p\b/i);
  return height ? Number(height[1]) : undefined;
}

async function resolveFenix(offers: Offer[]): Promise<Candidate[]> {
  // Badger and Zeus returned the same files. Pick one copy per language.
  const selected = new Map<string, Offer>();
  for (const item of offers) {
    if (!/^https:\/\/stream\.fenixhub\.online\/ff\/r\/[\w-]+(?:\/m)?\?vid=(?:tmdb:|tt)\d+$/.test(item.url)) continue;
    const group = item.behaviorHints?.bingeGroup;
    if (typeof group !== "string" || typeof item.title !== "string") continue;
    if (group === "fenixflix-hollymovies-dub") selected.set("Hollymovies · Portuguese", item);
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
    const host = hls ? "embedplayer2.xyz" : label.startsWith("FenixHub")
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
