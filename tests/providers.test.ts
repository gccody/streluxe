import { afterEach, expect, test } from "bun:test";
import { formatFromUrl, providersForTitle, resolveProvider } from "../worker/providers";
import { handleStreamProxy, probeCandidate } from "../worker/streams";

const original = globalThis.fetch;
afterEach(() => { globalThis.fetch = original; });

function respond(data: unknown): string[] {
  const urls: string[] = [];
  globalThis.fetch = (async input => {
    urls.push(String(input));
    return Response.json(data);
  }) as typeof fetch;
  return urls;
}

test("Masoko resolves both hosts once per title and limits relay URLs and headers", async () => {
  const english = "webstreamr-allmovieland-allmovieland-en";
  const abstream = "webstreamr-filmizip-abstream-multi";
  const hindi = "webstreamr-allmovieland-allmovieland-hi";
  const relay = "https://r.masoko.net/hls/abc-123/def_456/playlist.m3u8";
  const item = (bingeGroup: string, url: string) => ({
    url, behaviorHints: { bingeGroup, proxyHeaders: { request: { Cookie: "untrusted" } } },
  });
  const urls = respond({ streams: [
    null, {}, item(english, relay.replace("net/", "net.evil/")),
    item(abstream, relay.replace("hls/", "other/")), item(english, "http://127.0.0.1/"),
    item(hindi, relay + "?external"), item("webstreamr-vidrock-vidrock-en", relay),
    item(hindi, relay.replace("abc", "hi")), item(abstream, relay.replace("abc", "ab")),
    item("webstreamr-allmovieland-allmovieland-te", relay.replace("abc", "te")),
    item("webstreamr-allmovieland-allmovieland-ta", relay.replace("abc", "ta")),
    item(english, relay), item(english, relay),
  ] });
  const results = await resolveProvider("masoko", 27205, null);
  expect(results.map(c => c.label)).toEqual([
    "AllMovieLand · English", "FilmiZip · AbStream", "AllMovieLand · Hindi",
    "AllMovieLand · Tamil", "AllMovieLand · Telugu",
  ]);
  expect(results[0]).toMatchObject({ url: relay, formatHint: "hls", headers: {} });
  expect(results[1]?.url).toBe(relay.replace("abc", "ab"));
  expect(results[2]?.url).toBe(relay.replace("abc", "hi"));
  await resolveProvider("masoko", 1396, { season: 2, episode: 3 });
  const config = encodeURIComponent(JSON.stringify({ multi: "on", en: "on", de: "on", tr: "on" }));
  expect(urls).toEqual([
    `https://mc.masoko.net/${config}/stream/movie/tmdb:27205.json`,
    `https://mc.masoko.net/${config}/stream/series/tmdb:1396:2:3.json`,
  ]);
  respond({ streams: [item("webstreamr-vidrock-vidrock-en", relay)] });
  expect(await resolveProvider("masoko", 550, null)).toEqual([]);
});

test("movie-only providers incur no requests or errors on unlisted titles and episodes", async () => {
  const urls = respond({});
  const episode = { season: 1, episode: 1 };
  for (const id of ["archive", "commons", "blender"] as const) {
    expect(providersForTitle({}, 10378, episode)).not.toContain(id);
    expect(providersForTitle({}, 550, null)).not.toContain(id);
    expect(await resolveProvider(id, 10378, episode)).toEqual([]);
    expect(await resolveProvider(id, 550, null)).toEqual([]);
  }
  expect(urls).toEqual([]);
});

test("Commons requests one indexed full film and preserves the WebM format", async () => {
  const url = "https://upload.wikimedia.org/wikipedia/commons/a/ab/The_General_1926_720p.webm?x=1";
  const file = { url, height: 720 };
  const calls = respond({ query: { pages: [{ videoinfo: [file] }] } });
  const [candidate] = await resolveProvider("commons", 961, null);
  expect(new URL(calls[0]!).searchParams.get("titles")).toBe("File:The General 1926 720p.webm");
  expect(candidate).toMatchObject({ url, hintQuality: 720, formatHint: "webm" });
  expect(formatFromUrl(url)).toBe("webm");
  file.url = url.replace("upload.wikimedia.org", "untrusted.example");
  expect(await resolveProvider("commons", 961, null)).toEqual([]);
  globalThis.fetch = (async () => new Response(null, {
    status: 206, headers: { "content-type": "video/webm", "content-range": "bytes 0-0/12345" },
  })) as typeof fetch;
  expect(await probeCandidate({ ...candidate!, url: "https://example.com/video", formatHint: "file" }))
    .toMatchObject({ format: "webm", size: 12345 });
});

test("Archive requires a public single MP4 with matching duration", async () => {
  const file = { name: "The General #1.mp4", height: "480", length: "4714.31" };
  const urls = respond({ files: [
    { ...file, height: "1080", length: "1200" }, { ...file, height: "720", private: "true" },
    { ...file, height: "720", name: "../movie.mp4" }, { ...file, height: "240" }, file,
  ] });
  const [stream] = await resolveProvider("archive", 961, null);
  expect(urls[0]).toStartWith("https://archive.org/metadata/");
  expect(stream?.url).toBe(urls[0]!.replace("/metadata/", "/download/") + "/The%20General%20%231.mp4");
  expect(stream?.hintQuality).toBe(480);
  respond({ metadata: { "access-restricted-item": "true" }, files: [file] });
  expect(await resolveProvider("archive", 961, null)).toEqual([]);
});

test("Blender chooses the highest video in the official channel on its own host", async () => {
  const fileUrl = "https://video.blender.org/object-storage/web_videos/abc-1080.mp4";
  const channel = { name: "blender_open_movies" };
  const urls = respond({ channel, files: [
    { hasVideo: true, height: 2160, fileUrl: "https://example.org/4k.mp4" },
    { hasVideo: true, height: 720, fileUrl: fileUrl.replace("1080", "720") },
    { hasVideo: true, height: 1080, fileUrl },
  ] });
  expect(await resolveProvider("blender", 10378, null)).toMatchObject([
    { hintQuality: 1080, url: fileUrl, formatHint: "mp4" },
  ]);
  expect(urls).toEqual(["https://video.blender.org/api/v1/videos/56"]);
  channel.name = "other";
  expect(await resolveProvider("blender", 10378, null)).toEqual([]);
});

test("CineJoy uses the correct IMDb identity and episode coordinates", async () => {
  const meta = { id: 1396, type: "tv", imdbId: "tt0903747" };
  const calls = respond(meta);
  const [tv] = await resolveProvider("cinejoy", 1396, { season: 2, episode: 4 });
  expect(calls).toEqual(["https://cno.to/api/tv/1396"]);
  expect(tv?.url).toBe("https://vedge.cursed.st/tv/tt0903747/2/4/master.m3u8");
  expect(tv?.headers.Origin).toBe("https://cinejoy.pk");
  expect(await resolveProvider("cinejoy", 1396, null)).toEqual([]);
  meta.type = "movie";
  meta.id = 27205;
  meta.imdbId = "tt1375666";
  expect((await resolveProvider("cinejoy", 27205, null))[0]?.url)
    .toBe("https://vedge.cursed.st/movie/tt1375666/master.m3u8");
  meta.imdbId = "tt12/other";
  expect(await resolveProvider("cinejoy", 27205, null)).toEqual([]);
});

test("FenixFlix checks the relay and redirect, isolates bad mirrors and avoids duplicate MP4s", async () => {
  const offer = (host: string, key: string) => ({
    title: "Legendado", url: "https://stream.fenixhub.online/ff/r/" + key + "?vid=tmdb:550",
    behaviorHints: { bingeGroup: "fenixflix-" + host, filename: "1080p" },
  });
  const calls: string[] = [];
  globalThis.fetch = (async (url, init) => {
    calls.push(String(url));
    if (calls.length === 1) return Response.json({ streams: [
      offer("badger", "same"), offer("zeus", "good"), offer("hollymovies-dub", "wrong"),
      offer("black", "other"), { ...offer("zeus", "evil"), url: "https://untrusted.test/" },
    ] });
    if (init?.redirect !== "manual") throw new Error("unexpected redirect mode");
    return Response.redirect(String(url).includes("/good?") ?
      "https://shy-rain-0798.i3c2953iaijq.workers.dev/v/item" : "https://untrusted.test/master.m3u8");
  }) as typeof fetch;
  const result = await resolveProvider("fenixflix", 550, null);
  expect(result).toHaveLength(1);
  expect(result[0]).toMatchObject({ label: "Zeus · Subtitled", hintQuality: 1080, formatHint: "mp4" });
  expect(calls).toHaveLength(3);
});

test("Kydra binds direct files to the requested episode, skips unknown hosts and limits renditions", async () => {
  const base = "https://pub-1a58381da26d4f2c8f093296c23c8d8e.r2.dev/series/1399/t1/";
  const atena = "https://kydra-addon.vercel.app/hls/atena/a.b.m3u8";
  const calls = respond({ streams: [
    { url: base + "e2.mp4" }, { url: base + "e1.mp4", title: "1080p · Dublado" },
    { url: "https://res.good-videos.net/20260629/1224/pt/2157453/720/hls/index.m3u8" },
    { url: atena, title: "720p" }, { url: atena.replace("a.b", "a.c"), title: "480p" },
    { url: "https://untrusted.test/series/1399/t1/e1.mp4" },
  ] });
  const streams = await resolveProvider("kydra", 1399, { season: 1, episode: 1 });
  expect(calls).toEqual(["https://kydra-addon.vercel.app/stream/series/tmdb:1399:1:1.json"]);
  expect(streams.map(s => s.formatHint)).toEqual(["mp4", "hls", "hls"]);
  expect(streams[0]?.url).toBe(base + "e1.mp4");
  expect(streams[2]?.url).toBe(atena);
});

test("PlavioHD requests selected sources, rejects other hosts and ignores supplied headers", async () => {
  const url = "https://img1.hscow.com/hls_mps/123/720/index_287.m3u8?test=1";
  const item = { url, title: "720p · English", behaviorHints: { proxyHeaders: { request: { Cookie: "bad" } } } };
  const calls = respond({ streams: [
    item, { ...item, url: url.replace("hscow.com", "hscow.com.evil") },
    { url: "https://nebula.bright67.online/hls/abcd-1234/master.m3u8" },
    { url: "https://vz-3e1cd9de-c9b.b-cdn.net/abcd-1234/playlist.m3u8" },
  ] });
  const streams = await resolveProvider("plavio", 27205, null);
  expect(decodeURIComponent(calls[0]!)).toContain('"source_MultiMovies":"on"');
  expect(streams).toHaveLength(3);
  expect(streams[0]?.headers).toEqual({ Origin: "https://vidrock.to", Referer: "https://vidrock.to/" });
  expect(streams[1]?.label).toBe("CineJoy · Nebula");
});

test("Vidsonic checks actual rendition duration and rejects mismatched films", async () => {
  const url = "https://fr-cdn-0-vs.zfs-bucket.online/secure/98/abc/master.m3u8?test=1";
  respond({ streams: [{ url, behaviorHints: { bingeGroup: "webstreamr-kinoking-vidsonic-de" } }] });
  const [stream] = await resolveProvider("masoko", 603, null);
  expect(stream?.headers.Origin).toBe("https://vidsonic.net");
  globalThis.fetch = (async input => new Response(String(input) === url ?
    "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=123\nvideo.m3u8" :
    "#EXTM3U\n#EXTINF:8878,\nvideo.ts")) as typeof fetch;
  await expect(probeCandidate(stream!, 136)).rejects.toThrow("duration does not match");
  expect((await probeCandidate(stream!, 148)).duration).toBe(8878);
});

test("Nebula rewrites nested image-named playlists and keeps fMP4 segments intact", async () => {
  const url = "https://nebula.bright67.online/hls/abcd/master.m3u8";
  const row = { url, format: "hls", source: "plavio", headers: "{}" };
  const env = { STREAM_PROXY_SECRET: "test-secret", DB: { prepare: () => ({ bind: () => ({ first: async () => row }) }) } } as any;
  const mp4 = new Uint8Array([0, 0, 0, 8, 115, 116, 121, 112]);
  globalThis.fetch = (async input => new Response(
    String(input) === url ? "#EXTM3U\n720/playlist.jpg" :
    String(input).endsWith("playlist.jpg") ? '#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n1.jpg' : mp4,
    { headers: { "Content-Type": "image/jpeg" } },
  )) as typeof fetch;
  const get = (path: string) => handleStreamProxy(new Request("http://localhost" + path), env, 10);
  const master = await (await get("/api/stream/10")).text();
  const media = await (await get(master.split("\n")[1]!)).text();
  expect(media).toContain('URI="/api/stream/10?u=');
  const segment = await get(media.split("\n")[2]!);
  expect(segment.headers.get("Content-Type")).toBe("video/mp4");
  expect(new Uint8Array(await segment.arrayBuffer())).toEqual(mp4);
});
