import { describe, expect, test } from "bun:test";
import {
  bytesToHex,
  sha256Sync,
  solvePow,
  textToBytes,
} from "../worker/crypto";
import type { Env } from "../worker/env";
import {
  parseQualityNumber,
  qualityFromUrl,
  qualityLabel,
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
