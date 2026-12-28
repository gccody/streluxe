import { expect, test } from "bun:test";
import { castType, googleCast, receiverURL } from "../src/player/cast";
import { mediaAction } from "../src/app/tv";

const origin = "https://example.test";
const url = origin + "/api/cast/" + "a".repeat(43) + "/video.mp4";
const expires = Math.floor(Date.now() / 1000) + 300;

test("cast only accepts playable Worker streams and fresh receiver URLs on the same site", () => {
  const stream = { id: 2, playUrl: "/api/stream/2" };
  expect(castType({ ...stream, format: "mp4" })).toBe("video/mp4");
  expect(castType({ ...stream, format: "webm" })).toBe("video/webm");
  expect(castType({ ...stream, format: "hls" })).toBe("application/x-mpegURL");
  expect(castType({ ...stream, format: "mkv" })).toBeNull();
  expect(castType({ ...stream, format: "mp4", playUrl: "https://other.test/movie.mp4" })).toBeNull();
  expect(receiverURL({ url, expires }, origin)).toBe(url);
  for (const other of [url + "?private=1", url + "#details", url.replace(origin, "https://elsewhere.test"),
    url.replace("https://", "https://user@"), origin + stream.playUrl, origin + "/api/cast/abc/video.mp4"]) {
    expect(() => receiverURL({ url: other, expires }, origin)).toThrow();
  }
  expect(() => receiverURL({ url, expires: 1 }, origin)).toThrow();
});

test("Cast waits for device selection, resumes at the playhead, and stops only our media", async () => {
  let choice: string | null = "cancel";
  const loads: unknown[] = [];
  const stops: boolean[] = [];
  const info = { contentId: url };
  let tickets = 0;
  const ticket = async () => {
    tickets++;
    return url;
  };
  const session = {
    loadMedia: async (request: object) => { loads.push(request); },
    getCastDevice: () => ({ friendlyName: "Office" }),
    getMediaSession: () => ({ media: info }),
    endSession: (stop: boolean) => stops.push(stop),
  };
  const context = {
    setOptions: (opts: object) => expect(opts).toMatchObject({ autoJoinPolicy: "page", resumeSavedSession: false }),
    requestSession: async () => choice,
    getCurrentSession: () => session,
  };
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    cast: { framework: { CastContext: { getInstance: () => context } } },
    chrome: { cast: {
      AutoJoinPolicy: { PAGE_SCOPED: "page" },
      media: {
        DEFAULT_MEDIA_RECEIVER_APP_ID: "default",
        MediaInfo: class { constructor(public contentId: string, public contentType: string) {} },
        LoadRequest: class { constructor(public media: object) {} },
      },
    } },
  } });
  try {
    const controller = new AbortController();
    const connect = (signal: AbortSignal) => googleCast(ticket, "video/mp4", 83, signal);
    await expect(connect(controller.signal)).rejects.toThrow();
    expect(tickets).toBe(0);
    choice = null;
    const cast = await connect(controller.signal);
    expect(loads).toEqual([{ media: { contentId: url, contentType: "video/mp4" }, currentTime: 83, autoplay: true }]);
    expect(cast.name).toBe("Office");
    controller.abort();
    expect(stops).toEqual([true]);
    const next = new AbortController();
    const second = await connect(next.signal);
    info.contentId = "someone else's movie";
    expect(second.media()).toBeNull();
    next.abort();
    expect(stops).toEqual([true]);
  } finally {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("TV remotes support named and legacy media buttons, including idempotent play and pause", () => {
  expect(mediaAction("MediaPlay", 0, false)).toBeNull();
  expect(mediaAction("MediaPause", 0, true)).toBeNull();
  expect(mediaAction("MediaPlayPause", 0, false)).toBe("toggle");
  expect(mediaAction("Unidentified", 415, true)).toBe("toggle");
  expect(mediaAction("", 19, false)).toBe("toggle");
  expect(mediaAction("", 412, true)).toBe("back");
  expect(mediaAction("", 417, true)).toBe("forward");
  expect(mediaAction("", 413, true)).toBe("exit");
  expect(mediaAction("MediaTrackNext", 0, false)).toBe("next");
  expect(mediaAction("ArrowLeft", 37, false)).toBeUndefined();
});
