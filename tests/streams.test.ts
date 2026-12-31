import { describe, expect, test } from "bun:test";
import {
  bytesToHex,
  sha256Sync,
  solvePow,
  textToBytes,
} from "../worker/crypto";
import type { Env } from "../worker/env";
import {
  enabledProviders,
  parseQualityNumber,
  qualityFromUrl,
  qualityLabel,
  resolveProvider,
} from "../worker/providers";
import {
  extractTsFromPng,
  parsePlaylistInfo,
  parseProbePayload,
  rewritePlaylist,
} from "../worker/streams";

describe("crypto helpers", () => {
  test("sha256Sync matches the standard SHA-256 vector", () => {
    expect(bytesToHex(sha256Sync(textToBytes("abc")))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(bytesToHex(sha256Sync(new Uint8Array()))).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
  });

  test("solvePow finds a nonce with the requested leading zero bits", () => {
    const nonce = solvePow("abc123", 12);
    const digest = sha256Sync(textToBytes(`abc123${nonce}`));
    expect(digest[0]).toBe(0);
    expect(digest[1]! < 0x10).toBe(true);
  });
});

describe("quality detection and ordering", () => {
  test("parses 4K vs lower HLS variants", () => {
    const master = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080
1080/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=29000000,RESOLUTION=3840x2160
2160/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1280x720
720/index.m3u8`;
    const info = parsePlaylistInfo(master, "https://cdn.example.com/master.m3u8", "hls");
    expect(info.quality).toBe(2160);
    expect(info.height).toBe(2160);
    expect(info.width).toBe(3840);
    expect(qualityLabel(info.quality)).toBe("4K");
  });

  test("widescreen 4K keeps its actual dimensions and outranks taller QHD", () => {
    const master = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=8000000,RESOLUTION=2560x1800
qhd.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=6000000,RESOLUTION=3840x1600
scope.m3u8`;
    const url = "https://example.com/master.m3u8";
    expect(parsePlaylistInfo(master, url, "", 1440)).toMatchObject({
      quality: 2160, width: 3840, height: 1600, bandwidth: 6000000,
    });
    expect(parsePlaylistInfo(master.replace("3840", "2560"), url, "", 2160).quality).toBe(1800);
  });

  test("quality numbers and labels", () => {
    expect(parseQualityNumber("4K CINEJOY [FSLv2]")).toBe(2160);
    expect(parseQualityNumber("1080p")).toBe(1080);
    expect(parseQualityNumber("720")).toBe(720);
    expect(qualityLabel(2160)).toBe("4K");
    expect(qualityLabel(1080)).toBe("1080p");
    expect(qualityLabel(720)).toBe("720p");
  });

  test("URL quality ignores random query strings", () => {
    expect(
      qualityFromUrl(
        "https://img1.hscow.com/myhls/Dune/Hindi_720/index_287.m3u8?Signature=abc4k1080p",
      ),
    ).toBe(720);
    expect(qualityFromUrl("https://cdn.example.com/movie/2160p/file.mkv")).toBe(2160);
  });
});

describe("stream helpers", () => {
  test("extracts MPEG-TS data from the tsDa chunk of a PNG polyglot segment", () => {
    const ts = new Uint8Array([0x47, 0x40, 0x00, 0x10, 0x01, 0x02, 0x03]);
    const png = new Uint8Array(8 + 8 + 4 + ts.length + 4);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    png.set([0, 0, 0, ts.length], 8);
    png.set([0x74, 0x73, 0x44, 0x61], 12); // "tsDa"
    png.set(ts, 16);
    const extracted = extractTsFromPng(png.buffer);
    expect(extracted).not.toBeNull();
    expect(Array.from(extracted!)).toEqual(Array.from(ts));
    expect(extractTsFromPng(new Uint8Array([1, 2, 3, 4]).buffer)).toBeNull();
  });

  test("validates the internal probe payload", () => {
    const payload = parseProbePayload({
      key: "movie:1",
      mediaType: "movie",
      tmdb: 1,
      ep: null,
      runtime: 100,
      candidates: [
        {
          source: "test",
          provider: "Test",
          label: "4K",
          url: "https://example.com/master.m3u8",
          headers: { Referer: "https://example.com/" },
          formatHint: "hls",
          hintQuality: 2160,
        },
      ],
      errors: [{ source: "other", message: "nothing offered" }],
      resolvedAt: 123,
      ttlSeconds: 300,
    });
    expect(payload.candidates).toHaveLength(1);
    expect(payload.candidates[0]!.headers.Referer).toBe("https://example.com/");
    expect(payload.ttlSeconds).toBe(300);
    expect(() => parseProbePayload({ ...payload, candidates: [{}] })).toThrow();
  });
});

describe("HLS playlist proxy rewriting", () => {
  const env = { STREAM_PROXY_SECRET: "test-secret" } as unknown as Env;

  test("rewrites variant lines and URI attributes through the stream proxy", async () => {
    const playlist = `#EXTM3U
#EXT-X-KEY:METHOD=AES-128,URI="key.bin"
#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080
../1080/index.m3u8
#EXTINF:6.0,
seg-1.jpg`;
    const rewritten = await rewritePlaylist(
      env,
      42,
      playlist,
      "https://cdn.example.com/hls/720/master.m3u8",
    );
    expect(rewritten).toContain('#EXT-X-KEY:METHOD=AES-128,URI="/api/stream/42?u=');
    expect(rewritten).toContain("/api/stream/42?u=");
    expect(rewritten).not.toContain("../1080/index.m3u8");
    expect(rewritten).not.toContain("seg-1.jpg\n");
    expect(rewritten).toContain("&s=");
  });
});

describe("VixSrc", () => {
  test("signs root-relative key URLs against the playlist origin", async () => {
    const rewritten = await rewritePlaylist(
      { STREAM_PROXY_SECRET: "test-secret" } as Env,
      42,
      '#EXT-X-KEY:METHOD=AES-128,URI="/storage/enc.key"',
      "https://cdn.example.com/hls/720/index.m3u8",
    );
    const key = new URL(rewritten.split('"')[1]!, "https://app.example.com");
    expect(key.pathname).toBe("/api/stream/42");
    expect(key.searchParams.get("s")).toBeTruthy();
    expect(Buffer.from(key.searchParams.get("u")!, "base64url").toString()).toBe(
      "https://cdn.example.com/storage/enc.key",
    );
  });

  test("selects the active TV stream and rejects missing playlist credentials", async () => {
    const original = globalThis.fetch;
    const calls: Request[] = [];
    let params = "'token': 'a+b', 'expires': '1803445540',";
    globalThis.fetch = (async (input, init) => {
      const request = new Request(input, init);
      calls.push(request);
      if (request.url.includes("/api/")) return Response.json({ src: "/embed/123" });
      return new Response(`
        window.streams = [{"active":false,"url":"https://example.com/unused"},
          {"active":true,"url":"https://vixsrc.to/playlist/123?cf=1"}];
        window.masterPlaylist = { params: { ${params} }, }
      `);
    }) as typeof fetch;
    try {
      const ep = { season: 1, episode: 2 };
      const referer = "https://vixsrc.to/tv/1396/1/2";
      const [candidate] = await resolveProvider("vixsrc", 1396, ep);
      expect(calls.map((r) => r.url)).toEqual([
        "https://vixsrc.to/api/tv/1396/1/2",
        "https://vixsrc.to/embed/123",
      ]);
      expect(calls[1]!.headers.get("Referer")).toBe(referer);
      expect(candidate).toMatchObject({
        source: "vixsrc",
        headers: { Referer: referer },
        formatHint: "hls",
        url: "https://vixsrc.to/playlist/123?cf=1&token=a%2Bb&expires=1803445540&lang=en",
      });
      params = "";
      expect(await resolveProvider("vixsrc", 550, null)).toEqual([]);
      expect(calls[2]!.url).toBe("https://vixsrc.to/api/movie/550");
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("VidSrc.buzz", () => {
  test("prefers English HLS and rejects external URLs and mislabeled files", async () => {
    const original = globalThis.fetch;
    const calls: Request[] = [];
    const config = { t: "a+b", ssr: { servers: [
      { ref: "other" }, { ref: "en", lang: "English" },
    ] } };
    let play = { url: "/_stream?id=123", type: "hls" };
    globalThis.fetch = (async (input, init) => {
      const req = new Request(input, init);
      calls.push(req);
      return req.url.includes("/embed/")
        ? new Response(`<script>var Q = ${JSON.stringify(config)};</script>`)
        : Response.json(play);
    }) as typeof fetch;
    try {
      const [stream] = await resolveProvider("vidsrcbuzz", 550, null);
      expect(calls[0]!.url).toBe("https://vidsrc.buzz/embed/movie/550?b=2embed");
      expect(calls[1]!.url).toBe("https://vidsrc.buzz/pl/api.php?a=play&ref=en&t=a%2Bb");
      expect(stream?.url).toBe("https://vidsrc.buzz/_stream?id=123");
      expect(stream?.headers.Referer).toBe("https://vidsrc.buzz/");
      expect(stream?.formatHint).toBe("hls");
      play.url = "//external.example/_stream?id=123";
      expect(await resolveProvider("vidsrcbuzz", 550, null)).toEqual([]);
      play = { url: "/episode.mkv", type: "mp4" };
      expect(await resolveProvider("vidsrcbuzz", 1396, { season: 1, episode: 1 })).toEqual([]);
      expect(calls[4]!.url).toBe("https://vidsrc.buzz/embed/tv/1396/1/1?b=2embed");
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("optional browser providers", () => {
  const config = { BROWSER_RESOLVER_URL: "https://resolver.test/", BROWSER_TOKEN: "secret" };
  for (const [id, playlist, origin, wrongPath] of [
    ["vidcore", "https://moon.goldenkite.top/vd/abc/master.m3u8?s=signed", "https://vidcore.to",
      "https://example.org/vd/abc/master.m3u8"],
    ["vidnest", "https://ss-cf.ehgfdas.workers.dev/hls/abc/master.m3u8?s=signed", "https://vidnest.fun",
      "https://example.org/hls/abc/master.m3u8"],
    ["viduki", "https://cdn2.ngcloud.app/movie/abc/bigtits.m3u8", "https://www.viduki.net",
      "https://cdn2.ngcloud.app/movie/abc/master.m3u8"],
  ] as const) {
    test(id + " requires configuration and limits returned URLs", async () => {
      expect(enabledProviders({})).not.toContain(id);
      expect(enabledProviders(config)).toContain(id);
      expect(await resolveProvider(id, 550, null)).toEqual([]);
      const original = globalThis.fetch;
      let body = playlist;
      const paths: string[] = [];
      globalThis.fetch = (async (url, options) => {
        paths.push(String(url));
        expect(options.redirect).toBe("error");
        expect(new Headers(options.headers).get("Authorization")).toBe("Bearer secret");
        return new Response(body);
      }) as typeof fetch;
      try {
        const [candidate] = await resolveProvider(id, 1396, { season: 1, episode: 1 }, config);
        expect(candidate?.url).toBe(playlist);
        expect(candidate?.formatHint).toBe("hls");
        expect(candidate?.headers).toEqual({ Origin: origin, Referer: origin + "/" });
        body = wrongPath;
        expect(await resolveProvider(id, 550, null, config)).toEqual([]);
        expect(paths).toEqual([
          config.BROWSER_RESOLVER_URL + id + "/tv/1396/1/1",
          config.BROWSER_RESOLVER_URL + id + "/movie/550",
        ]);
      } finally {
        globalThis.fetch = original;
      }
    });
  }

  test("viduki accepts the browser-measured height and rejects malformed JSON", async () => {
    const original = globalThis.fetch;
    let body = JSON.stringify({
      url: "https://cdn2.ngcloud.app/tv/abc/bigtits.m3u8",
      height: 480,
    });
    globalThis.fetch = (async () => new Response(body)) as typeof fetch;
    try {
      const [candidate] = await resolveProvider("viduki", 1396, { season: 1, episode: 1 }, config);
      expect(candidate?.url).toBe("https://cdn2.ngcloud.app/tv/abc/bigtits.m3u8");
      expect(candidate?.hintQuality).toBe(480);
      body = JSON.stringify({ height: 480 });
      expect(await resolveProvider("viduki", 1396, { season: 1, episode: 1 }, config)).toEqual([]);
    } finally {
      globalThis.fetch = original;
    }
  });
});

test("audio languages exclude subtitle renditions and unrelated audio groups", () => {
  const playlist = `#EXTM3U
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="a",LANGUAGE="it"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",LANGUAGE="eng"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",LANGUAGE="es-419"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="Español"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="orphan",LANGUAGE="fr"
#EXT-X-STREAM-INF:RESOLUTION=1920x1080,AUDIO="a"
video.m3u8`;
  expect(parsePlaylistInfo(playlist, "https://example.test/master.m3u8", "").audioLanguages).toEqual(["en", "es"]);
});
