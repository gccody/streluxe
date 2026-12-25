import type { ListSource, MediaType, StreamFormat } from "../shared/types";
import type { Env } from "./env";
import { absoluteUrl, getText, type HeaderMap } from "./http";
import { parseQualityNumber, qualityFromUrl, type Candidate, type Episode } from "./providers";

export type ListSourceType = "index" | "m3u" | "static" | "html";

interface SourceRow {
  id: number;
  name: string;
  type: ListSourceType;
  url: string | null;
  headers: string;
  max_depth: number;
  config: string;
  enabled: number;
  created_at: number;
  updated_at: number;
  item_count?: number | null;
  scanned_at?: number | null;
  scan_error?: string | null;
}

interface ItemRow {
  id: number;
  source_id: number;
  name: string;
  url: string;
  headers: string;
  quality: number;
}

interface ScanItem {
  name: string;
  url: string;
  headers: HeaderMap;
  quality: number;
}

export interface ListSourceInput {
  name: string;
  type?: ListSourceType;
  url?: string | null;
  headers?: HeaderMap;
  maxDepth?: number;
  config?: Record<string, unknown>;
  enabled?: boolean;
}

const VIDEO_EXTENSIONS = /\.(mp4|m4v|mkv|webm|mov|avi|ts|m3u8|m3u)(?:$|[?#])/i;
const SCAN_TTL_SECONDS = 6 * 60 * 60;
const WATCH_SCAN_FETCH_BUDGET = 10;
const REFRESH_SCAN_FETCH_BUDGET = 35;

interface ScanBudget {
  remaining: number;
}

function takeFetch(budget?: ScanBudget): boolean {
  if (!budget) return true;
  if (budget.remaining <= 0) return false;
  budget.remaining--;
  return true;
}

function safeHeaders(raw: string): HeaderMap {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: HeaderMap = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "string") out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

function safeConfig(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export async function listListSources(env: Env): Promise<ListSource[]> {
  const result = await env.DB.prepare(
    `SELECT s.*, COALESCE(sc.item_count, 0) AS item_count, sc.scanned_at AS scanned_at,
            sc.error AS scan_error
       FROM list_sources s
       LEFT JOIN list_scans sc ON sc.source_id = s.id
      ORDER BY s.name COLLATE NOCASE`,
  ).all<SourceRow>();
  return (result.results ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    type: row.type,
    url: row.url,
    headers: safeHeaders(row.headers),
    maxDepth: row.max_depth,
    config: safeConfig(row.config),
    enabled: Boolean(row.enabled),
    itemCount: row.item_count ?? 0,
    scannedAt: row.scanned_at ?? null,
    scanError: row.scan_error ?? null,
  }));
}

export async function getListSourceRow(env: Env, id: number): Promise<SourceRow | null> {
  return env.DB.prepare("SELECT * FROM list_sources WHERE id = ?").bind(id).first<SourceRow>();
}

export async function upsertListSource(env: Env, input: ListSourceInput): Promise<ListSource> {
  const name = input.name.trim();
  if (!name) throw new Error("source name is required");
  const type = input.type ?? "index";
  if (!["index", "m3u", "static", "html"].includes(type)) {
    throw new Error(`unknown source type ${type}`);
  }
  if (type !== "static" && !input.url) {
    throw new Error(`source type ${type} needs a url`);
  }
  const now = Math.floor(Date.now() / 1000);
  const headers = JSON.stringify(input.headers ?? {});
  const config = JSON.stringify(input.config ?? {});
  const maxDepth = Math.max(0, Math.min(10, Math.trunc(input.maxDepth ?? 4)));
  const enabled = input.enabled === false ? 0 : 1;
  await env.DB.prepare(
    `INSERT INTO list_sources (name, type, url, headers, max_depth, config, enabled, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(name) DO UPDATE SET
       type = excluded.type,
       url = excluded.url,
       headers = excluded.headers,
       max_depth = excluded.max_depth,
       config = excluded.config,
       enabled = excluded.enabled,
       updated_at = excluded.updated_at`,
  )
    .bind(name, type, input.url ?? null, headers, maxDepth, config, enabled, now, now)
    .run();
  const row = await env.DB.prepare("SELECT * FROM list_sources WHERE name = ?")
    .bind(name)
    .first<SourceRow>();
  if (!row) throw new Error("failed to save source");
  // Force a fresh scan after an edit.
  await env.DB.prepare("DELETE FROM list_scans WHERE source_id = ?").bind(row.id).run();
  const all = await listListSources(env);
  return all.find((s) => s.id === row.id)!;
}

export async function deleteListSource(env: Env, id: number): Promise<boolean> {
  const res = await env.DB.prepare("DELETE FROM list_sources WHERE id = ?").bind(id).run();
  return (res.meta?.changes ?? 0) > 0;
}

function parseIndexLinks(html: string, pageUrl: URL, rootPath: string, rootOrigin: string): {
  files: { name: string; url: string }[];
  dirs: string[];
} {
  const files: { name: string; url: string }[] = [];
  const dirs: string[] = [];
  const seen = new Set<string>();
  const re = /<a\s+[^>]*href\s*=\s*["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html))) {
    const href = match[1]!.trim();
    if (!href || href.startsWith("#") || href.startsWith("?") || href.startsWith("mailto:") || href.startsWith("javascript:")) continue;
    if (href === "../" || href === ".." || href.startsWith("../")) continue;
    let url: URL;
    try {
      url = new URL(href, pageUrl);
    } catch {
      continue;
    }
    if (url.origin !== rootOrigin) continue;
    if (!url.pathname.startsWith(rootPath)) continue;
    url.hash = "";
    const key = url.toString();
    if (seen.has(key)) continue;
    seen.add(key);
    const relative = decodeURIComponent(url.pathname.slice(rootPath.length));
    const leaf = url.pathname.split("/").filter(Boolean).pop() ?? "";
    if (href.endsWith("/") || !leaf.includes(".")) {
      dirs.push(key);
      continue;
    }
    if (VIDEO_EXTENSIONS.test(url.pathname)) {
      files.push({ name: relative || leaf, url: key });
    }
  }
  return { files, dirs };
}

async function scanIndex(source: SourceRow, budget?: ScanBudget): Promise<ScanItem[]> {
  if (!source.url) throw new Error("index source has no url");
  const start = new URL(source.url);
  if (!start.pathname.endsWith("/")) start.pathname += "/";
  const rootPath = start.pathname;
  const rootOrigin = start.origin;
  const headers = safeHeaders(source.headers);
  const maxDepth = source.max_depth;
  const queue: { url: string; depth: number }[] = [{ url: start.toString(), depth: 0 }];
  const visited = new Set<string>();
  const items: ScanItem[] = [];
  const seenUrls = new Set<string>();

  while (queue.length && visited.size < 120 && items.length < 1500) {
    if (budget && !takeFetch(budget)) break;
    const current = queue.shift()!;
    if (visited.has(current.url)) continue;
    visited.add(current.url);
    const html = await getText(current.url, headers, { timeoutMs: 15_000 });
    const { files, dirs } = parseIndexLinks(html, new URL(current.url), rootPath, rootOrigin);
    for (const file of files) {
      if (seenUrls.has(file.url) || items.length >= 1500) continue;
      seenUrls.add(file.url);
      items.push({
        name: file.name,
        url: file.url,
        headers,
        quality: Math.max(parseQualityNumber(file.name), qualityFromUrl(file.url)),
      });
    }
    if (current.depth < maxDepth) {
      for (const dir of dirs) {
        if (!visited.has(dir) && queue.length < 500) {
          queue.push({ url: dir, depth: current.depth + 1 });
        }
      }
    }
  }
  if (!items.length && !visited.size) throw new Error("index listing has no files");
  return items;
}

function parseM3u(text: string, playlistUrl: URL): ScanItem[] {
  const items: ScanItem[] = [];
  const lines = text.split(/\r?\n/);
  let pending: { title: string; group: string } | null = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#EXTINF")) {
      const title = line.includes(",") ? line.slice(line.lastIndexOf(",") + 1).trim() : "";
      const group = line.match(/group-title="([^"]*)"/i)?.[1] ?? "";
      pending = { title, group };
      continue;
    }
    if (line.startsWith("#")) continue;
    let url: string;
    try {
      url = absoluteUrl(playlistUrl.toString(), line);
    } catch {
      pending = null;
      continue;
    }
    const parsed = new URL(url);
    const filename = decodeURIComponent(parsed.pathname.split("/").filter(Boolean).pop() ?? url);
    const name = pending?.title || filename;
    const display = pending?.group ? `${pending.group}/${name}` : name;
    items.push({
      name: display,
      url,
      headers: {},
      quality: Math.max(parseQualityNumber(display), qualityFromUrl(url)),
    });
    pending = null;
  }
  return items;
}

function parseStatic(config: Record<string, unknown>): ScanItem[] {
  const items = Array.isArray(config.items) ? config.items : [];
  const out: ScanItem[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as { title?: unknown; name?: unknown; url?: unknown; quality?: unknown };
    if (typeof item.url !== "string" || !item.url) continue;
    const name = typeof item.title === "string" ? item.title : typeof item.name === "string" ? item.name : item.url;
    const quality =
      typeof item.quality === "number"
        ? item.quality
        : Math.max(
            parseQualityNumber(`${name} ${String(item.quality ?? "")}`),
            qualityFromUrl(item.url),
          );
    out.push({ name, url: item.url, headers: {}, quality });
  }
  return out;
}

interface DomElement {
  getAttribute(name: string): string | null;
  textContent: string | null;
  querySelector(selector: string): DomElement | null;
}

interface DomDocument {
  querySelectorAll(selector: string): ArrayLike<DomElement>;
  querySelector(selector: string): DomElement | null;
}

async function scanHtml(source: SourceRow, budget?: ScanBudget): Promise<ScanItem[]> {
  const config = safeConfig(source.config);
  const baseUrl = source.url ?? (typeof config.url === "string" ? config.url : null);
  const pages = Array.isArray(config.pages)
    ? config.pages.filter((p): p is string => typeof p === "string")
    : baseUrl
      ? [baseUrl]
      : [];
  if (!pages.length) throw new Error("html source has no pages");
  const headers = safeHeaders(source.headers);
  const { parseHTML } = await import("linkedom");
  const itemSelector =
    typeof config.item_selector === "string" ? config.item_selector : "a[href]";
  const itemAttr = typeof config.item_attr === "string" ? config.item_attr : "href";
  const titleSelector =
    typeof config.title_selector === "string" ? config.title_selector : null;
  const titleFrom = typeof config.title_from === "string" ? config.title_from : "text";
  const follow = config.follow === true;
  const mediaSelector =
    typeof config.media_selector === "string" ? config.media_selector : "video source[src]";
  const mediaAttr = typeof config.media_attr === "string" ? config.media_attr : "src";
  const mediaRegex =
    typeof config.media_regex === "string" ? new RegExp(config.media_regex) : null;
  const nextSelector =
    typeof config.next_page_selector === "string" ? config.next_page_selector : null;
  const maxPages =
    typeof config.max_pages === "number" && config.max_pages > 0
      ? Math.trunc(config.max_pages)
      : 5;
  const out: ScanItem[] = [];
  const seen = new Set<string>();
  const queue: string[] = [...pages];
  const visited = new Set<string>();
  while (queue.length && visited.size < maxPages && out.length < 1500) {
    if (budget && !takeFetch(budget)) break;
    const pageUrl = queue.shift()!;
    if (visited.has(pageUrl)) continue;
    visited.add(pageUrl);
    const html = await getText(pageUrl, headers, { timeoutMs: 15_000 });
    const document = (parseHTML(html) as unknown as { document: DomDocument }).document;
    for (const item of Array.from(document.querySelectorAll(itemSelector))) {
      const link = item.getAttribute(itemAttr);
      if (!link) continue;
      let itemUrl: string;
      try {
        itemUrl = absoluteUrl(pageUrl, link);
      } catch {
        continue;
      }
      let name = "";
      if (titleSelector) {
        name = item.querySelector(titleSelector)?.textContent?.trim() ?? "";
      }
      if (!name) {
        if (titleFrom === "url") {
          name = decodeURIComponent(new URL(itemUrl).pathname.split("/").filter(Boolean).pop() ?? "");
        } else if (titleFrom.startsWith("attr:")) {
          name = item.getAttribute(titleFrom.slice(5)) ?? "";
        } else {
          name = item.textContent?.trim() ?? "";
        }
      }
      name = name.replace(/\s+/g, " ").trim();
      let mediaUrl = itemUrl;
      if (follow) {
        if (budget && !takeFetch(budget)) break;
        try {
          const detailHtml = await getText(itemUrl, headers, { timeoutMs: 15_000 });
          const detailDoc = (parseHTML(detailHtml) as unknown as { document: DomDocument }).document;
          const found = detailDoc.querySelector(mediaSelector)?.getAttribute(mediaAttr);
          if (found) {
            mediaUrl = absoluteUrl(itemUrl, found);
          } else if (mediaRegex) {
            const match = detailHtml.match(mediaRegex);
            if (match?.[1] || match?.[0]) mediaUrl = absoluteUrl(itemUrl, match[1] ?? match[0]);
          } else {
            continue;
          }
        } catch {
          continue;
        }
      }
      if (!mediaUrl || seen.has(mediaUrl)) continue;
      seen.add(mediaUrl);
      out.push({
        name: name || mediaUrl,
        url: mediaUrl,
        headers,
        quality: Math.max(parseQualityNumber(name), qualityFromUrl(mediaUrl)),
      });
    }
    if (nextSelector) {
      const nextHref = document.querySelector(nextSelector)?.getAttribute("href");
      if (nextHref) {
        const nextUrl = absoluteUrl(pageUrl, nextHref);
        if (!visited.has(nextUrl)) queue.push(nextUrl);
      }
    }
  }
  return out;
}

async function scanSource(source: SourceRow, budget?: ScanBudget): Promise<ScanItem[]> {
  switch (source.type) {
    case "index":
      return scanIndex(source, budget);
    case "m3u": {
      if (!source.url) throw new Error("m3u source has no url");
      if (budget && !takeFetch(budget)) throw new Error("scan fetch budget exhausted");
      const text = await getText(source.url, safeHeaders(source.headers), { timeoutMs: 20_000 });
      return parseM3u(text, new URL(source.url));
    }
    case "static":
      return parseStatic(safeConfig(source.config));
    case "html":
      return scanHtml(source, budget);
    default:
      throw new Error(`unknown source type ${source.type}`);
  }
}

async function replaceItems(env: Env, sourceId: number, items: ScanItem[]): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const statements = [
    env.DB.prepare("DELETE FROM list_items WHERE source_id = ?").bind(sourceId),
    env.DB.prepare(
      `INSERT INTO list_scans (source_id, scanned_at, item_count, error)
       VALUES (?, ?, ?, NULL)
       ON CONFLICT(source_id) DO UPDATE SET
         scanned_at = excluded.scanned_at,
         item_count = excluded.item_count,
         error = NULL`,
    ).bind(sourceId, now, items.length),
  ];
  for (const item of items) {
    statements.push(
      env.DB.prepare(
        "INSERT OR REPLACE INTO list_items (source_id, name, url, headers, quality, scanned_at) VALUES (?, ?, ?, ?, ?, ?)",
      ).bind(sourceId, item.name, item.url, JSON.stringify(item.headers), item.quality, now),
    );
  }
  // Keep batches modest for D1 limits.
  for (let i = 0; i < statements.length; i += 50) {
    await env.DB.batch(statements.slice(i, i + 50));
  }
}

export async function refreshListSource(
  env: Env,
  source: SourceRow,
  budget?: ScanBudget,
): Promise<ItemRow[]> {
  const now = Math.floor(Date.now() / 1000);
  const scanBudget = budget ?? { remaining: REFRESH_SCAN_FETCH_BUDGET };
  try {
    const items = await scanSource(source, scanBudget);
    await replaceItems(env, source.id, items);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await env.DB.prepare(
      `INSERT INTO list_scans (source_id, scanned_at, item_count, error)
       VALUES (?, ?, 0, ?)
       ON CONFLICT(source_id) DO UPDATE SET scanned_at = excluded.scanned_at, error = excluded.error`,
    )
      .bind(source.id, now, message)
      .run();
    throw error;
  }
  const result = await env.DB.prepare("SELECT * FROM list_items WHERE source_id = ?")
    .bind(source.id)
    .all<ItemRow>();
  return result.results ?? [];
}

async function readItems(env: Env, sourceId: number): Promise<ItemRow[]> {
  const result = await env.DB.prepare("SELECT * FROM list_items WHERE source_id = ?")
    .bind(sourceId)
    .all<ItemRow>();
  return result.results ?? [];
}

async function ensureScanned(
  env: Env,
  source: SourceRow,
  budget?: ScanBudget,
): Promise<ItemRow[]> {
  const scan = await env.DB.prepare("SELECT * FROM list_scans WHERE source_id = ?")
    .bind(source.id)
    .first<{ scanned_at: number; item_count: number; error: string | null }>();
  const now = Math.floor(Date.now() / 1000);
  if (scan && now - scan.scanned_at < SCAN_TTL_SECONDS) {
    return readItems(env, source.id);
  }
  return refreshListSource(env, source, budget);
}

export interface RefreshAllResult {
  scanned: number;
  failed: number;
}

/** Rescan every enabled list source. Used by the Cron Trigger and admin tools. */
export async function refreshAllListSources(env: Env): Promise<RefreshAllResult> {
  const result = await env.DB.prepare(
    "SELECT * FROM list_sources WHERE enabled = 1 ORDER BY id",
  ).all<SourceRow>();
  const sources = result.results ?? [];
  let scanned = 0;
  let failed = 0;
  for (const source of sources) {
    try {
      await refreshListSource(env, source, { remaining: REFRESH_SCAN_FETCH_BUDGET });
      scanned++;
    } catch (error) {
      failed++;
      console.error(
        `scheduled scan failed for ${source.name}:`,
        error instanceof Error ? error.message : String(error),
      );
    }
  }
  return { scanned, failed };
}

function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function listFormat(url: string): StreamFormat {
  const lower = url.toLowerCase().split("?")[0] ?? "";
  if (lower.endsWith(".m3u8") || lower.endsWith(".m3u")) return "hls";
  if (lower.endsWith(".mkv")) return "mkv";
  if (lower.endsWith(".mp4") || lower.endsWith(".m4v") || lower.endsWith(".webm")) return "mp4";
  return "file";
}

function parseEpisodeMarker(name: string): { season: number; episode: number } | null {
  const sxe = name.match(/s(\d{1,2})[\s._-]*e(\d{1,3})/i);
  if (sxe) return { season: Number(sxe[1]), episode: Number(sxe[2]) };
  const x = name.match(/\b(\d{1,2})x(\d{1,3})\b/i);
  if (x) return { season: Number(x[1]), episode: Number(x[2]) };
  const words = name.match(/season[\s._-]*(\d{1,2}).*?episode[\s._-]*(\d{1,3})/i);
  if (words) return { season: Number(words[1]), episode: Number(words[2]) };
  return null;
}

function matchesItem(
  itemName: string,
  title: string,
  year: string | null,
  mediaType: MediaType,
  ep: Episode | null,
): boolean {
  const wanted = normalizeName(title);
  const normalized = normalizeName(itemName);
  if (!wanted || !normalized.includes(wanted)) return false;
  if (year && new RegExp(`\\b${year}\\b`).test(normalized)) {
    // Year agrees with the title; no conflict.
  }
  if (mediaType === "tv") {
    const marker = parseEpisodeMarker(itemName);
    const wantedSeason = ep?.season ?? 1;
    const wantedEpisode = ep?.episode ?? 1;
    if (!marker) return false;
    return marker.season === wantedSeason && marker.episode === wantedEpisode;
  }
  return true;
}

export interface ResolveListOptions {
  /** Crawl stale/unscanned sources now instead of reading the D1 catalog only. */
  scan?: boolean;
  budget?: ScanBudget;
}

export async function resolveListCandidates(
  env: Env,
  title: string,
  year: string | null,
  mediaType: MediaType,
  ep: Episode | null,
  options: ResolveListOptions = {},
): Promise<{ candidates: Candidate[]; errors: { source: string; message: string }[] }> {
  const result = await env.DB.prepare(
    "SELECT * FROM list_sources WHERE enabled = 1 ORDER BY id",
  ).all<SourceRow>();
  const sources = result.results ?? [];
  const candidates: Candidate[] = [];
  const errors: { source: string; message: string }[] = [];
  const scanBudget: ScanBudget = options.budget ?? { remaining: WATCH_SCAN_FETCH_BUDGET };
  const shouldScan = options.scan === true;
  await Promise.all(
    sources.map(async (source) => {
      try {
        const items = shouldScan
          ? await ensureScanned(env, source, scanBudget)
          : await readItems(env, source.id);
        const matched = items
          .filter((item) => matchesItem(item.name, title, year, mediaType, ep))
          .sort((a, b) => b.quality - a.quality || a.name.localeCompare(b.name))
          .slice(0, 12);
        for (const item of matched) {
          const sourceHeaders = safeHeaders(source.headers);
          const itemHeaders = safeHeaders(item.headers);
          const hint = Math.max(item.quality, parseQualityNumber(item.name), qualityFromUrl(item.url));
          candidates.push({
            source: `list:${source.name}`,
            provider: `${source.name} (${source.type})`,
            label: item.name.slice(0, 90),
            url: item.url,
            headers: { ...sourceHeaders, ...itemHeaders },
            formatHint: listFormat(item.url),
            hintQuality: hint || undefined,
          });
        }
      } catch (error) {
        errors.push({
          source: `list:${source.name}`,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }),
  );
  return { candidates, errors };
}
