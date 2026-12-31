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
  const config = encodeURIComponent(JSON.stringify({ multi: "on", en: "on", es: "on", de: "on", tr: "on" }));
  expect(urls).toEqual([
    `https://mc.masoko.net/${config}/stream/movie/tmdb:27205.json`,
    `https://mc.masoko.net/${config}/stream/series/tmdb:1396:2:3.json`,
  ]);
  respond({ streams: [item("webstreamr-vidrock-vidrock-en", relay)] });
  expect(await resolveProvider("masoko", 550, null)).toEqual([]);
});

test("FrameXTV accepts only the requested movie's UHD master and builds its own proxy parameters", async () => {
  const base = "https://api.framextv.app/api/proxy?";
  const master = "https://api.rousav.tech/p/abc-123/d/06/movies/34/693134/v/4k/master.m3u8";
  const offer = (url: string) => ({
    url: base + new URLSearchParams({ url, origin: "https://untrusted.test", extra: "bad" }),
    behaviorHints: { proxyHeaders: { request: { Cookie: "untrusted" } } },
  });
  const calls = respond({ streams: [
    offer(master.replace("693134", "299534")), offer(master.replace("4k", "1080p")),
    offer(master.replace("api.rousav.tech", "api.rousav.tech.evil")),
    offer(master + "?next=other"), { url: offer(master).url.replace(".app/", ".app.evil/") },
    offer(master), offer(master),
  ] });
  const episode = { season: 1, episode: 1 };
  expect(await resolveProvider("plavio", 693134, episode)).toEqual([]);
  const streams = await resolveProvider("plavio", 693134, null);
  expect(calls).toHaveLength(2);
  expect(decodeURIComponent(calls[0]!)).not.toContain("source_FrameXTV");
  expect(decodeURIComponent(calls[1]!)).toContain('"source_FrameXTV":"on"}/stream/movie/tmdb:693134.json');
  expect(streams).toMatchObject([{
    url: base + new URLSearchParams({ origin: "https://bingr.st", referer: "https://bingr.st/", url: master }),
    label: "FrameXTV", hintQuality: 2160, headers: {}, formatHint: "hls",
  }]);
  expect(await resolveProvider("plavio", 550, null)).toEqual([]);
});

test("Punkflix prioritizes English UHD HLS and checks the top rendition's audio group", async () => {
  const stream = { remux: "https://example.org/movie.mkv", hls: "https://example.org/master.m3u8" };
  const data = { stream, quality: { resolution: "3840x1600" }, audio: [{ language: "hin" }, { language: "eng" }] };
  respond(data);
  const offers = await resolveProvider("punkflix", 27205, null);
  expect(offers).toMatchObject([
    { url: stream.hls, hintQuality: 2160 }, { url: stream.remux, hintQuality: 2160, audioLanguages: ["hi", "en"] },
  ]);
  const master = `#EXTM3U
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",LANGUAGE="en",URI="en.vtt"
#EXT-X-MEDIA:GROUP-ID="audio",TYPE=AUDIO,LANGUAGE="en-US",URI="en.m3u8"
#EXT-X-STREAM-INF:RESOLUTION=1920x1080,AUDIO="audio"
hd.m3u8
#EXT-X-STREAM-INF:RESOLUTION=3840x1600,AUDIO="other",SUBTITLES="subs"
uhd.m3u8`;
  let playlist = master;
  globalThis.fetch = (async () => new Response(playlist)) as typeof fetch;
  expect((await probeCandidate(offers[0]!)).label).not.toContain("English");
  playlist = master.replace('"other"', '"audio"');
  expect(await probeCandidate(offers[0]!)).toMatchObject({ label: "HLS · English", quality: 2160 });
  playlist = playlist.replace("3840x1600", "1920x1080");
  expect((await probeCandidate(offers[0]!)).quality).toBe(1080);
  respond({ ...data, audio: [{ language: "hin" }] });
  expect((await resolveProvider("punkflix", 27205, null)).every(c => !c.hintQuality && !c.label.includes("English"))).toBe(true);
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

test("Sootio uses the movie IMDb ID and checks only distinct, unindexed Archive items", async () => {
  const ep = { season: 1, episode: 1 };
  expect(providersForTitle({}, 961, ep)).not.toContain("sootio");
  expect(providersForTitle({}, 961, null)).toContain("sootio");
  const prefix = "https://sooti.info/resolve/httpstreaming/";
  const offer = (id: string) => ({
    url: prefix + encodeURIComponent("https://archive.org/download/" + id + "/video.mp4"),
    behaviorHints: { bingeGroup: "internetarchive-streams", proxyHeaders: { request: { Cookie: "bad" } } },
  });
  const urls: string[] = [];
  globalThis.fetch = (async input => {
    const url = String(input);
    urls.push(url);
    if (url === "https://cno.to/api/movie/961") return Response.json({
      id: 961, type: "movie", imdbId: "tt0017925", title: "The General", year: 1926, runtime: 75,
    });
    if (url.startsWith("https://sooti.info/")) return Response.json({ streams: [
      null, { externalUrl: "https://example.org" }, offer("The_General_Buster_Keaton"),
      { url: offer("other").url }, offer(".."), { ...offer("bad"), url: offer("bad").url.replace("archive.org", "archive.org.evil") },
      offer("down"), offer("good"), offer("good"), offer("wrong"), offer("over-limit"),
    ] });
    if (url.endsWith("/down")) return new Response(null, { status: 404 });
    return Response.json({
      metadata: { title: "The General (1926)", date: url.endsWith("/wrong") ? "1950" : "1926-12-31", mediatype: "movies" },
      files: [{ name: "Film #1.mp4", height: "720", length: "4500" }],
    });
  }) as typeof fetch;
  expect(await resolveProvider("sootio", 961, ep)).toEqual([]);
  expect(urls).toHaveLength(0);
  const streams = await resolveProvider("sootio", 961, null);
  expect(urls[1]).toEndWith("/stream/movie/tt0017925.json");
  expect(decodeURIComponent(urls[1]!)).toContain('"httpInternetArchive":true');
  expect(urls.slice(2)).toEqual(["down", "good", "wrong"].map(id => "https://archive.org/metadata/" + id));
  expect(streams).toMatchObject([{
    source: "sootio", provider: "Sootio HTTP", label: "Internet Archive · good", formatHint: "mp4", hintQuality: 720,
    url: "https://archive.org/download/good/Film%20%231.mp4",
  }]);
  expect(streams[0]?.headers.Cookie).toBeUndefined();
  globalThis.fetch = (async () => new Response("no real file", {
    status: 206, headers: { "Content-Range": "bytes 0-11/1000000" },
  })) as typeof fetch;
  await expect(probeCandidate(streams[0]!)).rejects.toThrow("not an MP4");
});

test("Sootio rejects titles with mismatched metadata, private files and clips", async () => {
  const meta = { id: 19, type: "movie", imdbId: "tt0017136", title: "Metropolis", year: 1927, runtime: 148 };
  const offer = {
    url: "https://sooti.info/resolve/httpstreaming/" + encodeURIComponent("https://archive.org/download/test/movie.mp4"),
    behaviorHints: { bingeGroup: "internetarchive-streams" },
  };
  const file = { name: "movie.mp4", height: "720", length: "8900" };
  const metadata = { title: meta.title, year: "1927", mediatype: "movies" };
  for (const item of [
    { metadata: { ...metadata, title: "Berlin: Symphony of a Metropolis" }, files: [file] },
    { metadata: { ...metadata, "access-restricted-item": "true" }, files: [file] },
    { metadata, files: [{ ...file, private: "true" }, { ...file, length: "600" }] },
  ]) {
    globalThis.fetch = (async input => Response.json(String(input).includes("cno.to/") ? meta :
      String(input).includes("sooti.info/") ? { streams: [offer] } : item)) as typeof fetch;
    expect(await resolveProvider("sootio", 19, null)).toEqual([]);
  }
});

test("Blender chooses the highest video in the official channel on its own host", async () => {
  const fileUrl = "https://video.blender.org/object-storage/web_videos/abc-1080.mp4";
  const channel = { name: "blender_open_movies" };
  const urls = respond({ channel, files: [
    { hasVideo: true, height: 2160, fileUrl: "https://example.org/4k.mp4" },
    { hasVideo: true, height: 720, fileUrl: fileUrl.replace("1080", "720") },
    { hasVideo: true, height: 1080, fileUrl },
  ] });
  const sunflower = {
    url: "https://distribution.bbb3d.renderfarming.net/video/mp4/bbb_sunflower_2160p_30fps_normal.mp4",
    hintQuality: 2160, formatHint: "mp4",
  };
  expect(await resolveProvider("blender", 10378, null)).toMatchObject([
    sunflower,
    { hintQuality: 1080, url: fileUrl, formatHint: "mp4" },
  ]);
  expect(urls).toEqual(["https://video.blender.org/api/v1/videos/56"]);
  channel.name = "other";
  expect(await resolveProvider("blender", 10378, null)).toMatchObject([sunflower]);
  expect(await resolveProvider("blender", 45745, null)).toEqual([]);
  globalThis.fetch = (async () => new Response(null, { status: 503 })) as typeof fetch;
  expect(await resolveProvider("blender", 10378, null)).toMatchObject([sunflower]);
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

test("Atlas selects only the UHD movie relay and upgrades its approved MP4 path to HTTPS", async () => {
  const relay = "https://stream.fenixhub.online/ff/r/";
  const path = "/movie/play/12345678-abcd-1234-abcd-123456789012/123.mp4";
  const host = "cdn.giripocapia.lat";
  let location = "http://" + host + path;
  const calls: string[] = [];
  globalThis.fetch = (async input => {
    const url = String(input);
    if (!url.startsWith(relay)) return Response.json({ streams: ["2160p", "1080p"].map(filename => ({
      url: relay + filename + "?vid=tt0816692", title: "Dublado",
      behaviorHints: { bingeGroup: "fenixflix-atlas", filename },
    })) });
    calls.push(url);
    return Response.redirect(location);
  }) as typeof fetch;
  expect(await resolveProvider("fenixflix", 157336, null)).toMatchObject([{
    url: "https://" + host + path, hintQuality: 2160, label: "Atlas HEVC · Portuguese",
  }]);
  expect(await resolveProvider("fenixflix", 157336, { season: 1, episode: 1 })).toEqual([]);
  expect(calls).toEqual([relay + "2160p?vid=tt0816692"]);
  for (location of ["https://" + host + ".invalid" + path, "https://" + host + "/other.mp4",
    "https://user@" + host + path, "https://" + host + path + "?extra"]) {
    expect(await resolveProvider("fenixflix", 157336, null)).toEqual([]);
  }
});

test("Atlas measures HEVC dimensions before assigning the 4K badge", async () => {
  const candidate = {
    source: "fenixflix", provider: "FenixFlix", label: "Atlas HEVC · Portuguese",
    url: "https://cdn.giripocapia.lat/movie/play/abc/1.mp4", headers: {}, hintQuality: 2160,
  };
  const bytes = new Uint8Array(1024);
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode("ftyp"), 4);
  bytes.set(new TextEncoder().encode("stsd"), 441);
  bytes.set(new TextEncoder().encode("hev1"), 457);
  view.setUint16(485, 3840);
  view.setUint16(487, 1600);
  globalThis.fetch = (async (_, init) => {
    expect(new Headers(init?.headers).get("Range")).toBe("bytes=0-1023");
    return new Response(bytes, { status: 206, headers: { "Content-Range": "bytes 0-1023/6700000000" } });
  }) as typeof fetch;
  expect(await probeCandidate(candidate)).toMatchObject({ width: 3840, height: 1600, qualityLabel: "4K" });
  view.setUint16(485, 3592);
  expect((await probeCandidate(candidate)).qualityLabel).not.toBe("4K");
  bytes.fill(0, 457, 461);
  await expect(probeCandidate(candidate)).rejects.toThrow("HEVC sample description");
});

test("RapidVid prioritizes high resolution offers on known CDN hosts", async () => {
  const url = "https://s1.cdnimg5891.shop/mh/video";
  const item = { name: "Masoko 2160p", behaviorHints: { bingeGroup: "webstreamr-fullhdfilmizlesene-rapidvid-tr" } };
  respond({ streams: [{ ...item, url: url.replace(".shop", ".shop.invalid") }, { ...item, url }] });
  const streams = await resolveProvider("masoko", 19995, null);
  expect(streams).toMatchObject([{
    url, headers: { Referer: "https://rapidvid.org/" }, hintQuality: 2160,
  }]);
  const playlist = '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio0",LANGUAGE="en",URI="en.m3u8"';
  globalThis.fetch = (async () => new Response(playlist)) as typeof fetch;
  expect((await probeCandidate(streams[0]!)).label).toBe("RapidVid · Turkish / English");
  globalThis.fetch = (async () => new Response(playlist.replace("TYPE=AUDIO", "TYPE=SUBTITLES"))) as typeof fetch;
  expect((await probeCandidate(streams[0]!)).label).toBe("RapidVid · Turkish");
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

test("4KHDHub accepts only matching TV episodes on approved file routes", async () => {
  const ep = { season: 2, episode: 3 };
  const relay = "https://workers.telegramcdn.workers.dev/" + "a".repeat(96) + "::" +
    "b".repeat(32) + "/1234567890/Show%20S02E03%202160p.mkv";
  const item = { name: "Show 2020 4KHDHub 2160p", title: "Show S02E03 · English", url: relay,
    behaviorHints: { proxyHeaders: { request: { Cookie: "untrusted" } } } };
  const calls = respond({ streams: [
    { ...item, url: relay + "?redirect=elsewhere" }, { ...item, url: "https://pixeldrain.com/api/file/abcd1234" },
    { ...item, url: relay.replace("telegramcdn", "other") }, { ...item, title: "S02E03 Hindi" },
    { ...item, url: relay.replace("S02E03", "S02E04") }, { ...item, name: "Show 4KHDHub 1080p" },
  ] });
  expect(await resolveProvider("plavio", 123, ep)).toEqual([]);
  expect(decodeURIComponent(calls[0]!)).toContain('"source_4KHDHub":"on"');
  respond({ streams: [item, item] });
  expect(await resolveProvider("plavio", 123, ep)).toMatchObject([
    { url: relay, headers: {}, hintQuality: 2160, formatHint: "mkv" },
  ]);
  expect(await resolveProvider("plavio", 123, null)).toEqual([]);
});

test("CinemaOS gives English UHD remuxes probe priority only for TV episodes", async () => {
  const ordinary = { source: "4K CINEJOY", url: "https://example.org/Show.S01E02.2160p.mkv" };
  const remux = { ...ordinary, url: "https://example.org/Show%20S01E02%20REMUX%20English.mkv" };
  const other = { ...ordinary, url: "https://example.org/Show.S01E02.REMUX.Hindi.mkv?lang=English" };
  respond({ links: [ordinary, other, remux] });
  const shows = await resolveProvider("cinemaos", 123, { season: 1, episode: 2 });
  expect(shows.map(s => s.url)).toEqual([remux.url, ordinary.url, other.url]);
  expect(shows[0]?.label).toBe("4K CINEJOY");
  expect((await resolveProvider("cinemaos", 123, null))[0]?.url).toBe(ordinary.url);
});

test("UHD MKV probes verify episode, resolution and English audio in the file header", async () => {
  const candidate = { source: "plavio", provider: "PlavioHD", label: "4KHDHub", headers: {},
    url: "https://example.org/show.mkv", formatHint: "mkv" as const, hintQuality: 2160 };
  const probe = () => probeCandidate(candidate, null, { season: 1, episode: 2 });
  const element = (id: number, value: string | number[]) => {
    const bytes = typeof value === "string" ? [...new TextEncoder().encode(value)] : value;
    return [...Buffer.from(id.toString(16), "hex"), 0x80 + bytes.length, ...bytes];
  };
  function mock(language: string, width = 3840, episode = "S01E02") {
    const tracks = element(0x1654ae6b, [
      ...element(0xae, [...element(0x83, [1]), ...element(0x86, "V_MPEGH/ISO/HEVC"),
        ...element(0xe0, [...element(0xb0, [width >> 8, width & 255]), ...element(0xba, [6, 96])])]),
      ...element(0xae, [...element(0x83, [17]), ...element(0x22b59d, "en")]),
      ...element(0xae, [...element(0x83, [2]), ...element(0x86, "A_AC3"),
        ...element(0x22b59c, "eng"), ...element(0x22b59d, language)]),
    ]);
    const prefix = new Uint8Array(16384);
    prefix.set([...element(0x1a45dfa3, []), ...element(0x18538067, tracks)]);
    globalThis.fetch = (async (_, init) => {
      expect(init?.redirect).toBe("error");
      expect(new Headers(init?.headers).get("range")).toBe("bytes=0-16383");
      return new Response(prefix, { status: 206, headers: {
        "Content-Type": "video/x-matroska", "Content-Length": "16384",
        "Content-Range": "bytes 0-16383/5000000000",
        "Content-Disposition": "attachment; filename=Show%20" + episode + ".mkv",
      } });
    }) as typeof fetch;
  }
  mock("en-US");
  expect(await probe()).toMatchObject({ width: 3840, height: 1632, qualityLabel: "4K",
    label: "4KHDHub HEVC · English audio available", size: 5000000000 });
  const remux = { ...candidate, source: "cinemaos", label: "4K CINEJOY",
    url: "https://example.org/Show.S01E02.REMUX.English.mkv" };
  expect((await probeCandidate(remux, null, { season: 1, episode: 2 })).label)
    .toBe("4K CINEJOY HEVC · English audio available");
  mock("hi");
  await expect(probe()).rejects.toThrow("English audio");
  mock("en", 1920);
  await expect(probe()).rejects.toThrow("UHD");
  mock("en", 3840, "S01E03");
  await expect(probe()).rejects.toThrow("requested episode");
  globalThis.fetch = (async () => new Response("not a video")) as typeof fetch;
  await expect(probe()).rejects.toThrow("seekable MKV");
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
