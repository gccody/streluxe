import type { MediaType } from "../shared/types";
import {
  aesGcmDecrypt,
  aesGcmEncrypt,
  bytesToHex,
  bytesToText,
  derivePloyanKey,
  hexToBytes,
  randomBytes,
  textToBytes,
} from "./crypto";
import {
  CookieJar,
  fetchWithTimeout,
  getJson,
  getText,
  htmlDecode,
  parseJsonSafe,
  postForm,
  type HeaderMap,
} from "./http";
import type { Candidate, Episode } from "./providers";

export interface PloyanSite {
  id: string;
  name: string;
  home: string;
  player: string;
}

export const PLOYAN_SITES: PloyanSite[] = [
  { id: "fmoviess", name: "FMovies", home: "https://ww1.fmoviess.org/", player: "https://netoda.tech/" },
  { id: "soap2dayhd", name: "Soap2Day HD", home: "https://soap2dayhd.net/", player: "https://ployan.live/" },
  { id: "123moviesfree", name: "123MoviesFree", home: "https://ww9.123moviesfree.net/", player: "https://ployan.me/" },
  { id: "yesmovies", name: "YesMovies", home: "https://ww2.yesmovies.ag/", player: "https://ployan.me/" },
];

function normalizeTitle(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function formatFromUrl(url: string): Candidate["formatHint"] {
  const lower = url.toLowerCase().split("?")[0] ?? "";
  if (lower.endsWith(".m3u8") || lower.endsWith(".m3u") || lower.includes("/master.m3u8")) return "hls";
  if (lower.endsWith(".mkv")) return "mkv";
  if (lower.endsWith(".mp4") || lower.endsWith(".m4v") || lower.endsWith(".webm")) return "mp4";
  return "file";
}

async function ployanEncryptToken(plain: string): Promise<string> {
  const salt = randomBytes(8);
  const iv = randomBytes(12);
  const key = await derivePloyanKey(salt);
  const ciphertext = await aesGcmEncrypt(key, iv, textToBytes(plain));
  return `${bytesToHex(salt)}-${bytesToHex(iv)}-${bytesToHex(ciphertext)}`;
}

async function ployanDecryptToken(token: string): Promise<string> {
  const [saltHex, ivHex, ctHex] = token.split("-");
  if (!saltHex || !ivHex || !ctHex) throw new Error("ployan: bad token");
  const salt = hexToBytes(saltHex);
  const key = await derivePloyanKey(salt);
  const plain = await aesGcmDecrypt(key, hexToBytes(ivHex), hexToBytes(ctHex));
  return bytesToText(plain);
}

interface PloyanSearchItem {
  t?: string;
  s?: string;
  d?: string;
  e?: number;
  n?: number;
  y?: number;
}

async function ployanItemId(
  site: PloyanSite,
  title: string,
  year: string | null,
  mediaType: MediaType,
  ep: Episode | null,
): Promise<{ id: string; episode: number }> {
  const url = new URL("searching", site.home);
  url.searchParams.set("q", title);
  url.searchParams.set("limit", "30");
  url.searchParams.set("offset", "0");
  const data = await getJson<{ data?: PloyanSearchItem[] }>(url.toString());
  const wanted = normalizeTitle(title);
  const items = data.data ?? [];

  if (mediaType === "movie") {
    const candidates = items
      .filter((item) => item.d === "m" && item.s && normalizeTitle(item.t ?? "") === wanted)
      .sort((a, b) => {
        const ay = String(a.y ?? "");
        const by = String(b.y ?? "");
        return (year && by === year ? 1 : 0) - (year && ay === year ? 1 : 0);
      });
    const match = candidates[0];
    if (!match?.s) throw new Error(`${site.id}: no matching movie`);
    const id = match.s.match(/-(\d+)$/)?.[1];
    if (!id) throw new Error(`${site.id}: bad slug`);
    return { id, episode: 1 };
  }

  const wantedSeason = ep?.season ?? 1;
  const wantedEpisode = ep?.episode ?? 1;
  const season = items.find((item) => {
    if (item.d !== "s" || !item.s) return false;
    const name = item.t ?? "";
    const seasonMatch = name.match(/^(.*?)\s*-\s*season\s*(\d+)$/i);
    if (!seasonMatch) return false;
    if (normalizeTitle(seasonMatch[1] ?? "") !== wanted) return false;
    const n = item.n ?? Number(seasonMatch[2]);
    return n === wantedSeason;
  });
  if (!season?.s) throw new Error(`${site.id}: no matching season`);
  const id = season.s.match(/-(\d+)$/)?.[1];
  if (!id) throw new Error(`${site.id}: bad slug`);
  return { id, episode: wantedEpisode };
}

async function resolvePloyanSite(
  site: PloyanSite,
  title: string,
  year: string | null,
  mediaType: MediaType,
  ep: Episode | null,
): Promise<Candidate[]> {
  const { id, episode } = await ployanItemId(site, title, year, mediaType, ep);
  const now = Math.floor(Date.now() / 1000);
  const source = `ployan:${site.id}`;
  const providerName = `${site.name} (Ployan)`;

  const ask = async (server: number): Promise<{ mode: string; info: string }> => {
    const token = await ployanEncryptToken(`${id}+${episode}+${server}+${now}`);
    const data = await getJson<{ mode?: string; info?: string }>(
      new URL(`get/${token}`, site.player).toString(),
    );
    const info = data.info;
    if (typeof info !== "string" || !info) {
      throw new Error(`${site.id}: no stream (${JSON.stringify(data)})`);
    }
    return { mode: data.mode ?? "", info };
  };

  try {
    const first = await ask(1);
    if (first.mode === "direct") {
      return [
        {
          source,
          provider: providerName,
          label: "server 1",
          url: new URL(`hls/${first.info}/master.m3u8`, site.player).toString(),
          headers: {},
          formatHint: "hls",
          hintQuality: 1080,
        },
      ];
    }
  } catch {
    // Fall through to server 2 to identify the title's TMDB id.
  }

  // Server 2 returns an encrypted embed path naming the TMDB id. The shared
  // providers are resolved by the caller too, so return no duplicate stream
  // unless server 1 worked.
  try {
    const second = await ask(2);
    await ployanDecryptToken(second.info);
  } catch {
    // Ignore; caller reports the overall error if nothing else works.
  }
  throw new Error(`${site.id}: server 1 did not return a direct stream`);
}

export async function resolvePloyan(
  site: PloyanSite,
  title: string,
  year: string | null,
  mediaType: MediaType,
  ep: Episode | null,
): Promise<Candidate[]> {
  return resolvePloyanSite(site, title, year, mediaType, ep);
}

interface GoojaraSearchItem {
  id: string;
  title: string;
  meta: string;
}

function parseGoojaraSearch(html: string): GoojaraSearchItem[] {
  const items: GoojaraSearchItem[] = [];
  const re = /<a href="\/([me][A-Za-z0-9]+)"><div class="im"><strong>(.*?)<\/strong>\s*\(([^)]*)\)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html))) {
    items.push({
      id: match[1]!,
      title: htmlDecode(match[2]!.replace(/<[^>]+>/g, "")).trim(),
      meta: htmlDecode(match[3]!).trim(),
    });
  }
  return items;
}

async function goojaraFindItem(
  title: string,
  year: string | null,
  mediaType: MediaType,
  ep: Episode | null,
): Promise<string> {
  const home = "https://ww1.goojara.to/";
  const jar = new CookieJar();
  const initial = await fetchWithTimeout(home);
  jar.update(initial);
  const homeHtml = await initial.text();
  const ins = homeHtml.match(/id="shd"\s+data-ins="(\d+)"/)?.[1];
  const x = homeHtml.match(/&x=([a-f0-9]+)&q=/)?.[1] ?? "738cb591a7";
  if (!ins) throw new Error("goojara: no search token");

  const search = async (query: string): Promise<GoojaraSearchItem[]> => {
    const res = await postForm(
      `${home}xmre.php`,
      `z=${ins}&x=${x}&q=${encodeURIComponent(query)}`,
      jar.withHeaders({
        Referer: home,
        "X-Requested-With": "XMLHttpRequest",
      }),
    );
    jar.update(res);
    if (!res.ok) throw new Error(`goojara search: HTTP ${res.status}`);
    return parseGoojaraSearch(await res.text());
  };

  const wanted = normalizeTitle(title);
  const items = await search(title);
  if (mediaType === "movie") {
    const matches = items.filter(
      (item) => item.id.startsWith("m") && normalizeTitle(item.title) === wanted,
    );
    const chosen =
      (year ? matches.find((item) => item.meta === year) : undefined) ?? matches[0];
    if (!chosen) throw new Error("goojara: no matching movie");
    return chosen.id;
  }

  const wantedSeason = ep?.season ?? 1;
  const wantedEpisode = ep?.episode ?? 1;
  const episodePatterns = [
    new RegExp(`\\(S?${wantedSeason}[.,]\\s*(?:Ep\\s*)?${wantedEpisode}\\)`, "i"),
    new RegExp(`\\(S${wantedSeason}\\s*E${wantedEpisode}\\)`, "i"),
  ];
  const item = items.find(
    (candidate) =>
      candidate.id.startsWith("e") &&
      normalizeTitle(candidate.title) === wanted &&
      episodePatterns.some((re) => re.test(`(${candidate.meta})`)),
  );
  if (item) return item.id;
  // Some Goojara search results list only the show; try the explicit episode query.
  const query = `${title} S${String(wantedSeason).padStart(2, "0")}E${String(wantedEpisode).padStart(2, "0")}`;
  for (const alt of await search(query)) {
    if (
      alt.id.startsWith("e") &&
      normalizeTitle(alt.title) === wanted &&
      episodePatterns.some((re) => re.test(`(${alt.meta})`))
    ) {
      return alt.id;
    }
  }
  throw new Error("goojara: no matching episode");
}

async function resolveWootly(pageUrl: URL): Promise<Candidate> {
  const jar = new CookieJar();
  const pageRes = await fetchWithTimeout(pageUrl.toString(), {
    headers: jar.withHeaders(),
  });
  jar.update(pageRes);
  if (!pageRes.ok) throw new Error(`wootly: HTTP ${pageRes.status}`);
  const html = await pageRes.text();
  const iframe = html.match(/<iframe[^>]+src="(https:\/\/[^"]+)"/)?.[1];
  if (!iframe) throw new Error("wootly: no player iframe");
  const playerRes = await postForm(
    iframe,
    "qdfx=1",
    jar.withHeaders({ Referer: iframe }),
  );
  jar.update(playerRes);
  if (!playerRes.ok) throw new Error(`wootly: player HTTP ${playerRes.status}`);
  const player = await playerRes.text();
  const vd = player.match(/vd\s*=\s*"([^"]+)"/)?.[1];
  const tk = player.match(/tk\s*=\s*"([^"]+)"/)?.[1];
  if (!vd || !tk) throw new Error("wootly: no video token");
  const grab = new URL("https://web.wootly.ch/grabm");
  grab.searchParams.set("t", tk);
  grab.searchParams.set("id", vd);
  const sourceRes = await fetchWithTimeout(grab.toString(), {
    headers: jar.withHeaders({ Referer: iframe }),
  });
  jar.update(sourceRes);
  if (!sourceRes.ok) throw new Error(`wootly: grab HTTP ${sourceRes.status}`);
  const sourceText = (await sourceRes.text()).trim();
  if (!/^https?:\/\//i.test(sourceText)) throw new Error("wootly: bad source URL");
  // The shared candidate prober performs the Range check (and resolves redirects),
  // so no extra request is needed here.
  return {
    source: "goojara:wootly",
    provider: "Goojara (Wootly)",
    label: "wootly",
    url: sourceText,
    headers: {},
    formatHint: formatFromUrl(sourceText),
  };
}

async function resolveDood(link: URL): Promise<Candidate> {
  const embed = new URL(link.toString());
  embed.pathname = embed.pathname.replace("/d/", "/e/");
  const jar = new CookieJar();
  const pageRes = await fetchWithTimeout(embed.toString(), {
    headers: jar.withHeaders(),
  });
  jar.update(pageRes);
  if (!pageRes.ok) throw new Error(`dood: HTTP ${pageRes.status}`);
  const pageUrl = new URL(pageRes.url || embed.toString());
  const html = await pageRes.text();
  const pass = html.match(/\/pass_md5\/[^'"\s]+/)?.[0];
  const token = html.match(/[?&]token=([A-Za-z0-9]+)&expiry=/)?.[1];
  if (!pass) throw new Error("dood: no pass_md5");
  if (!token) throw new Error("dood: no token");
  const passRes = await fetchWithTimeout(new URL(pass, pageUrl).toString(), {
    headers: jar.withHeaders({ Referer: pageUrl.toString() }),
  });
  jar.update(passRes);
  if (!passRes.ok) throw new Error(`dood: pass HTTP ${passRes.status}`);
  const base = (await passRes.text()).trim();
  const nanos = (BigInt(Date.now()) * 1_000_000n).toString(16);
  const suffix = nanos.split("").reverse().slice(0, 10).join("");
  const streamUrl = `${base}${suffix}?token=${token}&expiry=${Date.now()}`;
  return {
    source: "goojara:dood",
    provider: "Goojara (DoodStream)",
    label: "dood",
    url: streamUrl,
    headers: { Referer: `${pageUrl.origin}/` },
    formatHint: formatFromUrl(streamUrl),
  };
}

export async function resolveGoojara(
  title: string,
  year: string | null,
  mediaType: MediaType,
  ep: Episode | null,
): Promise<Candidate[]> {
  const id = await goojaraFindItem(title, year, mediaType, ep);
  const home = "https://ww1.goojara.to/";
  const pageUrl = new URL(id, home);
  const jar = new CookieJar();
  let html = "";
  for (let attempt = 1; attempt <= 5; attempt++) {
    const res = await fetchWithTimeout(pageUrl.toString(), {
      headers: jar.withHeaders(),
      redirect: "follow",
    });
    jar.update(res);
    if (res.status === 429) {
      const retryAfter = Number(res.headers.get("retry-after") ?? 0);
      await res.body?.cancel();
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(30, retryAfter || 2 * attempt) * 1000),
      );
      continue;
    }
    if (!res.ok) throw new Error(`goojara: item HTTP ${res.status}`);
    html = await res.text();
    break;
  }
  if (!html) throw new Error("goojara: item page empty");

  const chk = html.match(/_3chk\('([^']+)','([^']+)'\)/);
  if (!chk) throw new Error("goojara: no cookie check");
  jar.set(chk[1]!, chk[2]!);

  const mirrors: { url: string; host: string }[] = [];
  const mirrorRe = /href="([^"]*go\.php\?url=[^"]+)"[^>]*>\s*([A-Za-z0-9]+)/g;
  let match: RegExpExecArray | null;
  while ((match = mirrorRe.exec(html))) {
    const host = match[2]!.toLowerCase();
    if (host === "wootly" || host === "dood") {
      mirrors.push({ url: htmlDecode(match[1]!), host });
    }
  }
  if (!mirrors.length) throw new Error("goojara: no Wootly/Dood mirror");

  const errors: string[] = [];
  const out: Candidate[] = [];
  for (const mirror of mirrors.slice(0, 3)) {
    try {
      const goUrl = new URL(mirror.url, pageUrl);
      const goRes = await fetchWithTimeout(goUrl.toString(), {
        headers: jar.withHeaders({ Referer: pageUrl.toString() }),
        redirect: "manual",
      });
      jar.update(goRes);
      const location = goRes.headers.get("location");
      await goRes.body?.cancel();
      if (!location) throw new Error(`go.php HTTP ${goRes.status} without redirect`);
      const target = new URL(location, goUrl);
      out.push(mirror.host === "wootly" ? await resolveWootly(target) : await resolveDood(target));
      // The first working mirror is enough; extra mirrors only burn subrequests.
      break;
    } catch (error) {
      errors.push(`${mirror.host}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (!out.length) throw new Error(`goojara: no working mirror (${errors.join("; ")})`);
  return out;
}
