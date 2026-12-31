import { describe, expect, test } from "bun:test";
import worker from "../worker/index";
import type { Env } from "../worker/env";

function memberRequest(url: string, init: RequestInit = {}) {
  return new Request(url, { ...init, headers: { Cookie: "__Host-session=" + "a".repeat(43) } });
}

const env = {
  DB: { prepare: () => ({ bind: () => ({ first: async () => ({ id: "member", name: "Member" }) }) }) },
  ASSETS: {
    fetch: async () => new Response("asset", { status: 200 }),
  },
} as unknown as Env;

const ctx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

async function get(path: string): Promise<Response> {
  return worker.fetch(memberRequest(`https://streluxe.test${path}`), env, ctx);
}

describe("Worker API (demo mode)", () => {
  test("config reports demo mode", async () => {
    const res = await get("/api/config");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { configured: boolean; source: string; region: string };
    expect(body.configured).toBe(false);
    expect(body.source).toBe("demo");
    expect(body.region).toMatch(/^[A-Z]{2}$/);
  });

  test("home returns hero and rows", async () => {
    const res = await get("/api/home");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    const body = (await res.json()) as {
      source: string;
      hero: unknown[];
      rows: { items: unknown[] }[];
    };
    expect(body.source).toBe("demo");
    expect(body.hero.length).toBeGreaterThan(0);
    expect(body.rows.length).toBeGreaterThan(0);
  });

  test("search returns matching titles", async () => {
    const res = await get("/api/search?q=breaking");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { results: { title: string }[] };
    expect(body.results.some((item) => item.title === "Breaking Bad")).toBe(true);
  });

  test("title detail, missing title, bad route and method", async () => {
    const ok = await get("/api/title/movie/693134");
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { title: string; source: string };
    expect(body.title).toBe("Dune: Part Two");
    expect(body.source).toBe("demo");

    expect((await get("/api/title/movie/42")).status).toBe(404);
    expect((await get("/api/nope")).status).toBe(404);

    const post = await worker.fetch(
      memberRequest("https://streluxe.test/api/home", { method: "POST" }),
      env,
      ctx,
    );
    expect(post.status).toBe(405);
    expect(post.headers.get("allow")).toBe("GET, HEAD");
  });

  test("non-api requests fall through to static assets", async () => {
    const res = await worker.fetch(memberRequest("https://streluxe.test/movies"), env, ctx);
    expect(await res.text()).toBe("asset");
  });
});

describe("Worker API (live TMDB mode)", () => {
  const liveEnv = { ...env, TMDB_API_KEY: "test-key", TMDB_REGION: "GB" } as Env;

  test("proxies TMDB lists, search and details with normalized shapes", async () => {
    const originalFetch = globalThis.fetch;
    const requested: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      requested.push(url.pathname + url.search);
      const path = url.pathname.replace(/^\/3/, "");
      const ok = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });
      if (path === "/trending/all/week") {
        return ok({
          results: [
            {
              id: 550,
              media_type: "movie",
              title: "Fight Club",
              overview: "First rule",
              poster_path: "/p.jpg",
              backdrop_path: "/b.jpg",
              release_date: "1999-10-15",
              vote_average: 8.4,
              genre_ids: [18, 53, 424242],
            },
            { id: 1, media_type: "person", name: "Someone" },
          ],
        });
      }
      if (path === "/movie/popular") {
        return ok({ results: [{ id: 27205, title: "Inception", release_date: "2010-07-15", vote_average: 8.4 }] });
      }
      if (path === "/tv/popular") {
        return ok({ results: [{ id: 1396, name: "Breaking Bad", first_air_date: "2008-01-20", vote_average: 8.9 }] });
      }
      if (path === "/movie/top_rated" || path === "/tv/top_rated" || path === "/movie/now_playing") {
        return ok({ results: [] });
      }
      if (path === "/search/multi") {
        return ok({
          results: [
            {
              id: 1396,
              media_type: "tv",
              name: "Breaking Bad",
              first_air_date: "2008-01-20",
              vote_average: 8.9,
            },
          ],
        });
      }
      if (path === "/movie/550/images") {
        return ok({
          posters: [
            { file_path: "/printed.jpg", iso_639_1: "en", vote_average: 9 },
            { file_path: "/plain-worse.jpg", iso_639_1: null, vote_average: 4 },
            { file_path: "/plain.jpg", iso_639_1: null, vote_average: 6 },
          ],
          logos: [
            { file_path: "/vector.svg", iso_639_1: "en", vote_average: 9 },
            { file_path: "/textless.png", iso_639_1: null, vote_average: 8 },
            { file_path: "/logo.png", iso_639_1: "en", vote_average: 5 },
          ],
        });
      }
      if (path === "/movie/550") {
        return ok({
          id: 550,
          title: "Fight Club",
          tagline: "Mischief",
          status: "Released",
          runtime: 139,
          release_date: "1999-10-15",
          vote_average: 8.4,
          genres: [{ id: 1, name: "Drama" }],
          credits: { cast: [{ id: 2, name: "Brad Pitt", character: "Tyler", profile_path: "/a.jpg" }] },
          videos: { results: [{ key: "abc123", site: "YouTube", type: "Trailer" }] },
          "watch/providers": {
            results: {
              GB: {
                link: "https://www.themoviedb.org/movie/550/watch?locale=GB",
                flatrate: [{ provider_id: 8, provider_name: "Netflix", logo_path: "/n.jpg" }],
              },
            },
          },
        });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    try {
      const homeRes = await worker.fetch(memberRequest("https://streluxe.test/api/home?region=GB"), liveEnv, ctx);
      expect(homeRes.status).toBe(200);
      const home = (await homeRes.json()) as {
        source: string;
        hero: { id: number; genres: string[]; logoPath?: string | null; plainPosterPath?: string | null }[];
        rows: { id: string; items: unknown[] }[];
      };
      expect(home.source).toBe("tmdb");
      expect(home.hero.map((item) => item.id)).toEqual([550]);
      expect(home.hero[0].genres).toEqual(["Drama", "Thriller"]);
      expect(home.hero[0].logoPath).toBe("/logo.png");
      expect(home.hero[0].plainPosterPath).toBe("/plain.jpg");
      expect(home.rows.some((row) => row.id === "popular-tv" && row.items.length === 1)).toBe(true);
      expect(requested.every((u) => u.includes("api_key=test-key"))).toBe(true);

      const searchRes = await worker.fetch(
        memberRequest("https://streluxe.test/api/search?q=breaking&region=GB"),
        liveEnv,
        ctx,
      );
      const search = (await searchRes.json()) as { source: string; results: { title: string }[] };
      expect(search.source).toBe("tmdb");
      expect(search.results[0].title).toBe("Breaking Bad");

      const detailRes = await worker.fetch(
        memberRequest("https://streluxe.test/api/title/movie/550?region=GB"),
        liveEnv,
        ctx,
      );
      expect(detailRes.status).toBe(200);
      const detail = (await detailRes.json()) as {
        title: string;
        genres: string[];
        cast: { name: string }[];
        trailerKey: string;
        providers: { flatrate: { name: string }[]; link: string };
      };
      expect(detail.title).toBe("Fight Club");
      expect(detail.genres).toEqual(["Drama"]);
      expect(detail.cast[0].name).toBe("Brad Pitt");
      expect(detail.trailerKey).toBe("abc123");
      expect(detail.providers.flatrate[0].name).toBe("Netflix");
      expect(detail.providers.link).toContain("locale=GB");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("falls back to the demo catalog when TMDB fails", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ status_message: "Invalid API key" }), { status: 401 })) as typeof fetch;
    try {
      const res = await worker.fetch(memberRequest("https://streluxe.test/api/home"), liveEnv, ctx);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { source: string; notice?: string; rows: unknown[] };
      expect(body.source).toBe("demo");
      expect(body.notice).toContain("Invalid API key");
      expect(body.rows.length).toBeGreaterThan(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test.each([
    [404, 404],
    [500, 502],
  ])("maps TMDB HTTP %i for an unknown title to %i", async (upstream, expected) => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response("{}", { status: upstream })) as unknown as typeof fetch;
    try {
      const res = await worker.fetch(memberRequest("https://streluxe.test/api/title/movie/999999999"), liveEnv, ctx);
      expect(res.status).toBe(expected);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("Sources API with ADMIN_TOKEN", () => {
  const source = {
    id: 1,
    name: "private",
    type: "index",
    url: "https://files.example.com/",
    headers: '{"Authorization":"Basic c2VjcmV0"}',
    max_depth: 4,
    config: "{}",
    enabled: 1,
  };
  const adminEnv = {
    ...env,
    ADMIN_TOKEN: "test-admin-token",
    DB: { prepare: () => ({ all: async () => ({ results: [source] }) }) },
  } as unknown as Env;

  function sources(method: string, token?: string): Promise<Response> | Response {
    const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
    return worker.fetch(
      new Request("https://streluxe.test/api/sources", { method, headers }),
      adminEnv,
      ctx,
    );
  }

  test("listing without a valid token is rejected and leaks nothing", async () => {
    for (const token of [undefined, "wrong"]) {
      const res = await sources("GET", token);
      expect(res.status).toBe(401);
      expect(await res.text()).not.toContain("files.example.com");
      expect((await sources("HEAD", token)).status).toBe(401);
    }
  });

  test("listing with the token returns the sources", async () => {
    const res = await sources("GET", "test-admin-token");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { sources: { name: string }[] };
    expect(body.sources.map((s) => s.name)).toEqual(["private"]);
  });
});
