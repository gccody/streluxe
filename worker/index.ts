import { subtitleList, subtitleFile } from "./subtitles";
import { languageCode, orderByAudio } from "../shared/languages";
import { fallbackSegments } from "./segments";
import { receiver } from "./cast";
import { resolutionMetric } from "./metrics";
import { accountApi, currentAccount, sessionHash } from "./accounts";
import type { MediaType, TitleDetail } from "../shared/types";
import type { Env } from "./env";
import { demoDetail, demoHome, demoSearch, demoTitleExists } from "./demo";
import {
  deleteListSource,
  getListSourceRow,
  listListSources,
  refreshAllListSources,
  refreshListSource,
  upsertListSource,
  type ListSourceInput,
} from "./lists";
import { timingSafeEqual } from "./crypto";
import {
  handleProbePayload,
  handleStreamProxy,
  listProviders,
  parseProbePayload,
  probeSignature,
  resolveWatch,
} from "./streams";
import { tmdbConfigured, tmdbDetail, tmdbHome, tmdbLibrary, tmdbRuntime, tmdbSearch } from "./tmdb";

const DEFAULT_REGION = "US";

function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(JSON.stringify(data), { ...init, headers });
}

function logError(label: string, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`${label}: ${message}`);
  return message;
}

async function cached<T>(
  ctx: ExecutionContext,
  key: string,
  ttlSeconds: number,
  producer: () => Promise<T>,
): Promise<T> {
  const cache = typeof caches === "undefined" ? null : caches.default;
  if (!cache) return producer();
  const cacheKey = new Request(`https://streluxe.cache/${encodeURIComponent(key)}`, {
    method: "GET",
  });
  try {
    const hit = await cache.match(cacheKey);
    if (hit) return (await hit.json()) as T;
  } catch (error) {
    console.warn("cache read failed", error);
  }
  const value = await producer();
  try {
    const stored = json(value, {
      headers: { "Cache-Control": `public, max-age=${ttlSeconds}` },
    });
    ctx.waitUntil(cache.put(cacheKey, stored));
  } catch (error) {
    console.warn("cache write failed", error);
  }
  return value;
}

function regionFor(request: Request, env: Env): string {
  const fromQuery = new URL(request.url).searchParams.get("region")?.toUpperCase();
  if (fromQuery && /^[A-Z]{2}$/.test(fromQuery)) return fromQuery;
  const cf = request.cf as { country?: string } | undefined;
  if (cf?.country && /^[A-Z]{2}$/.test(cf.country)) return cf.country;
  const fallback = env.TMDB_REGION?.toUpperCase();
  if (fallback && /^[A-Z]{2}$/.test(fallback)) return fallback;
  return DEFAULT_REGION;
}

async function handleApi(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return json(
      { error: "Method not allowed" },
      { status: 405, headers: { Allow: "GET, HEAD" } },
    );
  }
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const region = regionFor(request, env);
  const live = tmdbConfigured(env);

  if (path === "/api/config") {
    return json(
      {
        configured: live,
        source: live ? "tmdb" : "demo",
        region,
        providers: await listProviders(env),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  if (path === "/api/providers") {
    return json({ providers: await listProviders(env) });
  }

  const segments = /^\/api\/segments\/(movie|tv)\/(\d+)$/.exec(path);
  if (segments) {
    const type = segments[1] as MediaType;
    const id = Number(segments[2]);
    const season = Number(url.searchParams.get("season"));
    const episode = Number(url.searchParams.get("episode"));
    if (![id, ...(type === "tv" ? [season, episode] : [])].every(n => Number.isSafeInteger(n) && n > 0)) {
      return json({ error: "Invalid title or episode" }, { status: 400 });
    }
    const data = await fallbackSegments(env, type, id, season, episode).catch(() => ({}));
    return json(data, { headers: { "Cache-Control": "no-store" } });
  }

  const watchMatch = /^\/api\/watch\/(movie|tv)\/(\d+)$/.exec(path);
  if (watchMatch) {
    const mediaType = watchMatch[1] as MediaType;
    const id = Number(watchMatch[2]);
    const seasonRaw = url.searchParams.get("season");
    const episodeRaw = url.searchParams.get("episode");
    let ep = null as { season: number; episode: number } | null;
    if (mediaType === "tv" || seasonRaw || episodeRaw) {
      const season = Number(seasonRaw ?? 1);
      const episode = Number(episodeRaw ?? 1);
      if (
        !Number.isInteger(season) ||
        !Number.isInteger(episode) ||
        season < 0 ||
        episode < 0
      ) {
        return json({ error: "Invalid season/episode" }, { status: 400 });
      }
      ep = { season, episode };
    }
    const runtimeRaw = Number(url.searchParams.get("runtime") ?? "");
    const started = Date.now();
    const language = languageCode(url.searchParams.get("language"));
    const data = await resolveWatch(env, {
      mediaType,
      tmdb: id,
      ep,
      title: url.searchParams.get("title"),
      year: url.searchParams.get("year"),
      runtime: Number.isFinite(runtimeRaw) && runtimeRaw > 0 ? runtimeRaw : null,
      fast: url.searchParams.get("fast") === "1" && (!language || language === "en"),
      language,
      snapshot: url.searchParams.get("snapshot") === "1",
      force: url.searchParams.get("refresh") === "1",
      origin: url.origin,
      ctx,
    });
    if (language) data.streams = orderByAudio(data.streams, language);
    if (!url.searchParams.has("snapshot")) {
      ctx.waitUntil(resolutionMetric(env.DB, data.cached, !!data.streams.length, Date.now() - started)
        .catch(() => console.warn("Could not record lookup")));
    }
    return json(data, { headers: { "Cache-Control": "no-store" } });
  }

  if (path === "/api/home") {
    const data = live
      ? await cached(ctx, `home:${region}`, 600, async () => {
          try {
            return await tmdbHome(env, region);
          } catch (error) {
            const message = logError("home", error);
            return {
              ...demoHome(),
              notice: `Live TMDB data is unavailable (${message}); showing the built-in demo catalog.`,
            };
          }
        })
      : demoHome();
    return json(data, { headers: { "Cache-Control": "public, max-age=60" } });
  }

  if (path === "/api/search") {
    const query = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
    if (!query) {
      return json({ results: [], source: live ? "tmdb" : "demo" });
    }
    const data = live
      ? await cached(ctx, `search:${region}:${query.toLowerCase()}`, 300, async () => {
          try {
            return await tmdbSearch(env, query);
          } catch (error) {
            const message = logError("search", error);
            return {
              ...demoSearch(query),
              notice: `Live TMDB data is unavailable (${message}); showing demo results.`,
            };
          }
        })
      : demoSearch(query);
    return json(data, { headers: { "Cache-Control": "public, max-age=60" } });
  }

  const runtime = /^\/api\/runtime\/(movie|tv)\/(\d+)$/.exec(path);
  if (runtime) {
    const media = runtime[1] as MediaType;
    const id = Number(runtime[2]);
    return json(live ? await cached(ctx, path, 86400, () => tmdbRuntime(env, media, id))
      : demoDetail(media, id)?.runtime ?? 0);
  }
  const library = /^\/api\/(collection|person)\/(\d+)$/.exec(path);
  if (library && live) {
    const data = await cached(ctx, "library:" + path, 3600,
      () => tmdbLibrary(env, library[1] as "collection" | "person", Number(library[2])));
    return json(data);
  }

  const titleMatch = /^\/api\/title\/(movie|tv)\/(\d+)$/.exec(path);
  if (titleMatch) {
    const mediaType = titleMatch[1] as MediaType;
    const id = Number(titleMatch[2]);
    if (live) {
      try {
        const detail = await cached(ctx, `title:v2:${region}:${mediaType}:${id}`, 3600, async () => {
          try {
            const fromTmdb = await tmdbDetail(env, mediaType, id, region);
            if (fromTmdb) return fromTmdb;
            const fallback = demoDetail(mediaType, id);
            if (fallback) {
              return {
                ...fallback,
                notice: `Title ${mediaType}/${id} was not found on TMDB; showing demo data.`,
              };
            }
            return null;
          } catch (error) {
            const message = logError(`title ${mediaType}/${id}`, error);
            const fallback = demoDetail(mediaType, id);
            if (fallback) {
              return {
                ...fallback,
                notice: `Live TMDB data is unavailable (${message}); showing demo data.`,
              };
            }
            throw error;
          }
        });
        if (!detail) {
          return json({ error: "Title not found" }, { status: 404 });
        }
        return json(detail, { headers: { "Cache-Control": "public, max-age=300" } });
      } catch (error) {
        const message = logError(`title ${mediaType}/${id}`, error);
        return json(
          { error: `Could not load title (${message})` },
          { status: 502, headers: { "Cache-Control": "no-store" } },
        );
      }
    }
    const detail: TitleDetail | null = demoDetail(mediaType, id);
    if (!detail) {
      return json({ error: "Title not found" }, { status: 404 });
    }
    return json(detail, { headers: { "Cache-Control": "public, max-age=300" } });
  }

  return json({ error: "Not found" }, { status: 404 });
}

function checkAdmin(request: Request, env: Env): Response | null {
  if (!env.ADMIN_TOKEN) return json({ error: "Source administration disabled" }, { status: 403 });
  const auth = request.headers.get("authorization") ?? "";
  if (auth !== `Bearer ${env.ADMIN_TOKEN}`) {
    return json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}

async function handleSources(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  url: URL,
  path: string,
): Promise<Response> {
  // Reads need the token too: sources include upstream URLs and request headers (credentials).
  const denied = checkAdmin(request, env);
  if (denied) return denied;
  if (request.method === "GET" || request.method === "HEAD") {
    return json({ sources: await listListSources(env) }, { headers: { "Cache-Control": "no-store" } });
  }
  if (request.method === "POST" || request.method === "PUT") {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json({ error: "Invalid JSON body" }, { status: 400 });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "Expected a JSON object" }, { status: 400 });
    }
    const raw = body as Record<string, unknown>;
    const input: ListSourceInput = {
      name: typeof raw.name === "string" ? raw.name : "",
      type: (raw.type as ListSourceInput["type"]) ?? "index",
      url: typeof raw.url === "string" ? raw.url : null,
      headers:
        raw.headers && typeof raw.headers === "object" && !Array.isArray(raw.headers)
          ? (raw.headers as Record<string, string>)
          : {},
      maxDepth:
        typeof raw.maxDepth === "number"
          ? raw.maxDepth
          : typeof raw.max_depth === "number"
            ? raw.max_depth
            : 4,
      config:
        raw.config && typeof raw.config === "object" && !Array.isArray(raw.config)
          ? (raw.config as Record<string, unknown>)
          : {},
      enabled: raw.enabled !== false,
    };
    try {
      const source = await upsertListSource(env, input);
      const row = await getListSourceRow(env, source.id);
      if (row && row.enabled) {
        ctx.waitUntil(
          refreshListSource(env, row).catch((error: unknown) => {
            console.error(
              `initial scan failed for ${source.name}:`,
              error instanceof Error ? error.message : String(error),
            );
          }),
        );
      }
      return json({ source }, { status: 201 });
    } catch (error) {
      return json(
        { error: error instanceof Error ? error.message : String(error) },
        { status: 400 },
      );
    }
  }
  if (request.method === "DELETE") {
    const idFromPath = /^\/api\/sources\/(\d+)$/.exec(path)?.[1];
    const id = Number(idFromPath ?? url.searchParams.get("id") ?? "");
    if (!Number.isInteger(id) || id <= 0) {
      return json({ error: "Missing source id" }, { status: 400 });
    }
    const removed = await deleteListSource(env, id);
    return removed ? json({ ok: true }) : json({ error: "Not found" }, { status: 404 });
  }
  return json(
    { error: "Method not allowed" },
    { status: 405, headers: { Allow: "GET, HEAD, POST, PUT, DELETE" } },
  );
}

async function handleSourceRefresh(
  request: Request,
  env: Env,
  id: number,
): Promise<Response> {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, { status: 405, headers: { Allow: "POST" } });
  }
  const denied = checkAdmin(request, env);
  if (denied) return denied;
  const source = await getListSourceRow(env, id);
  if (!source) return json({ error: "Not found" }, { status: 404 });
  try {
    const items = await refreshListSource(env, source);
    return json({ ok: true, itemCount: items.length });
  } catch (error) {
    return json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 502 },
    );
  }
}

async function handleInternalProbe(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, { status: 405, headers: { Allow: "POST" } });
  }
  const raw = await request.text();
  if (raw.length > 512_000) {
    return json({ error: "Payload too large" }, { status: 413 });
  }
  const sig = request.headers.get("x-streluxe-probe") ?? "";
  const expected = await probeSignature(env, raw);
  if (!sig || !(await timingSafeEqual(sig, expected))) {
    return json({ error: "Forbidden" }, { status: 403 });
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid JSON body" }, { status: 400 });
  }
  try {
    const payload = parseProbePayload(body);
    const result = await handleProbePayload(env, payload);
    return json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 400 },
    );
  }
}

export default {
  async scheduled(
    _controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(env.DB.prepare("DELETE FROM playback_metrics WHERE day < date('now','-6 days')").run());
    ctx.waitUntil(env.DB.prepare("DELETE FROM playback_samples WHERE day < date('now','-6 days')").run());
    ctx.waitUntil(env.DB.prepare("DELETE FROM sessions WHERE expires <= unixepoch()").run());
    const task = refreshAllListSources(env)
      .then((result) => {
        console.log(`scheduled list scan: ${result.scanned} scanned, ${result.failed} failed`);
      })
      .catch((error: unknown) => {
        console.error(
          "scheduled list scan failed:",
          error instanceof Error ? error.message : String(error),
        );
      });
    ctx.waitUntil(task);
  },

  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        const path = url.pathname.replace(/\/+$/, "") || "/";
        if (path.startsWith("/api/cast/")) return await receiver(request, env, path);
        if (path.startsWith("/api/account/")) return await accountApi(request, env, path.slice(13));
        if (path === "/api/internal/probe") {
          if (!env.STREAM_PROXY_SECRET) return json({ error: "Disabled" }, { status: 403 });
          return await handleInternalProbe(request, env);
        }
        const refreshMatch = /^\/api\/sources\/(\d+)\/refresh$/.exec(path);
        if (refreshMatch) {
          return await handleSourceRefresh(request, env, Number(refreshMatch[1]));
        }
        if (path === "/api/sources" || /^\/api\/sources\/\d+$/.test(path)) {
          return await handleSources(request, env, ctx, url, path);
        }
        const account = await currentAccount(request, env);
        if (!account) {
          return json({ error: "Sign in to continue." }, { status: 401, headers: { "Cache-Control": "no-store" } });
        }
        const stream = /^\/api\/stream\/(\d+)(?:\/subtitles(?:\.json|\/([\w.-]+)))?$/.exec(path);
        const watch = /^\/api\/watch\/(movie|tv)\/(\d+)$/.exec(path);
        if (account.kids && !account.adult && (watch || stream)) {
          const key = watch ? watch[1]+":"+Number(watch[2]) :
            await env.DB.prepare("SELECT media_type || ':' || tmdb_id AS title FROM streams WHERE id=?").bind(Number(stream![1])).first<string>("title");
          const allowed = await env.DB.prepare("SELECT allowed FROM family WHERE account_id=?").bind(account.id).first<string>("allowed");
          if (!key || !allowed || !JSON.parse(allowed).includes(key)) return json({error:"This title needs parental approval."},{status:403});
        }
        if (stream && path.includes("/subtitles")) {
          if (request.method !== "GET") return json({ error: "GET required" }, { status: 405 });
          const session = (await sessionHash(request))!;
          const id = Number(stream[1]);
          const result = stream[2] ? await subtitleFile(session, id, stream[2])
            : await subtitleList(env, session, id, (key, load) => cached(ctx, key, 3600, load));
          result.headers.set("Cache-Control", "private, no-store");
          result.headers.set("X-Content-Type-Options", "nosniff");
          return result;
        }
        // Without a configured proxy secret, bind playlist signatures to this session.
        const streamEnv = stream && !env.STREAM_PROXY_SECRET
          ? { ...env, STREAM_PROXY_SECRET: (await sessionHash(request))! } : env;
        const response = stream
          ? await handleStreamProxy(request, streamEnv, Number(stream[1]))
          : await handleApi(request, env, ctx);
        response.headers.set("Cache-Control", "private, no-store");
        response.headers.delete("Access-Control-Allow-Origin");
        response.headers.set("X-Content-Type-Options", "nosniff");
        if (stream) response.headers.set("Content-Security-Policy", "sandbox; default-src 'none'");
        return response;
      } catch (error) {
        console.error("unhandled API error", error);
        return json({ error: "Internal server error" }, { status: 500 });
      }
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;

// Keep tree-shaking from dropping the helper used by tests/edge cases.
export { demoTitleExists };
