import type { SubtitleOffer, WatchStream } from "../../shared/types";

export interface Ticket {
  url: string;
  expires: number;
}

// Send only an expiring Worker URL. Never forward a session cookie, an upstream
// URL, a blob URL or the user's viewing history to a receiver.
export function receiverURL(ticket: Ticket, origin: string) {
  const url = new URL(ticket.url);
  if (url.origin !== origin || url.username || url.password || url.search || url.hash ||
      !/^\/api\/cast\/[\w-]{43}\/video\.(mp4|webm|m3u8)$/.test(url.pathname) ||
      !Number.isFinite(ticket.expires) || ticket.expires * 1000 <= Date.now()) {
    throw Error("Invalid receiver link");
  }
  return url.href;
}

export function castType(stream: Pick<WatchStream, "playUrl" | "id" | "format">) {
  if (!(stream.id > 0) || stream.playUrl !== "/api/stream/" + stream.id) return null;
  switch (stream.format) {
    case "mp4": return "video/mp4";
    case "webm": return "video/webm";
    case "hls": return "application/x-mpegURL";
    default: return null;
  }
}

export interface AirVideo extends HTMLVideoElement {
  webkitShowPlaybackTargetPicker?(): void;
  webkitCurrentPlaybackTargetIsWireless?: boolean;
}

interface CastMedia {
  playerState: string;
  idleReason?: string;
  media: { contentId: string; duration?: number } | null;
  getEstimatedTime(): number;
  play(request: null, success: () => void, error: () => void): void;
  pause(request: null, success: () => void, error: () => void): void;
  seek(request: { currentTime: number }, success: () => void, error: () => void): void;
}

interface Session {
  loadMedia(request: LoadRequest): Promise<string | null>;
  getCastDevice(): { friendlyName: string };
  getMediaSession(): CastMedia | null;
  endSession(stop: boolean): void;
}

interface LoadRequest {
  activeTrackIds?: number[];
  currentTime: number;
  autoplay: boolean;
}

interface Context {
  setOptions(options: { receiverApplicationId: string; autoJoinPolicy: string; resumeSavedSession: boolean }): void;
  requestSession(): Promise<string | null>;
  getCurrentSession(): Session | null;
}

interface Sender {
  AutoJoinPolicy: { PAGE_SCOPED: string };
  media: {
    DEFAULT_MEDIA_RECEIVER_APP_ID: string;
    MediaInfo: new (url: string, type: string) => { tracks?: object[] };
    Track: new (id: number, type: string) => object;
    LoadRequest: new (info: object) => LoadRequest;
    SeekRequest: new () => { currentTime: number };
  };
}

type SenderWindow = Window & {
  __onGCastApiAvailable?: (available: boolean) => void;
  cast?: { framework?: { CastContext: { getInstance(): Context } } };
  chrome?: { cast?: Sender };
};

let loading: Promise<void> | undefined;

// Loading the SDK contacts Google, so wait until the viewer asks for Google Cast.
function loadSDK(w: SenderWindow) {
  if (loading) return loading;
  loading = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    const timer = window.setTimeout(() => done(false), 12000);
    function done(available: boolean) {
      clearTimeout(timer);
      delete w.__onGCastApiAvailable;
      if (available) resolve();
      else {
        loading = undefined;
        script.remove();
        reject(Error("Google Cast unavailable"));
      }
    }
    w.__onGCastApiAvailable = done;
    script.onerror = () => done(false);
    script.referrerPolicy = "no-referrer";
    script.src = "https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1";
    document.head.appendChild(script);
  });
  return loading;
}

export interface CastCaptions { tracks: SubtitleOffer[]; selected: number }

export function captionURL(video: string, track: SubtitleOffer) {
  return new URL("subtitles/" + track.file + ".vtt", video).href;
}

let configured: Context | undefined;
export async function googleCast(ticket: () => Promise<string>, type: string, at: number, signal: AbortSignal, captions?: CastCaptions) {
  const w = window as SenderWindow;
  if (!w.cast?.framework) await loadSDK(w);
  signal.throwIfAborted();
  const sdk = w.chrome?.cast;
  const context = w.cast?.framework?.CastContext.getInstance();
  if (!context || !sdk) throw Error("Google Cast unavailable");
  if (context !== configured) {
    context.setOptions({
      receiverApplicationId: sdk.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
      autoJoinPolicy: sdk.AutoJoinPolicy.PAGE_SCOPED,
      resumeSavedSession: false,
    });
    configured = context;
  }
  if (await context.requestSession()) throw Error("No receiver selected");
  signal.throwIfAborted();
  const session = context.getCurrentSession();
  if (!session) throw Error("No receiver connected");
  const url = await ticket();
  signal.throwIfAborted();
  const info = new sdk.media.MediaInfo(url, type);
  if (captions?.tracks.length) {
    info.tracks = captions.tracks.map((track, index) => Object.assign(new sdk.media.Track(index + 1, "TEXT"), {
      trackContentId: captionURL(url, track), trackContentType: "text/vtt",
      subtype: "SUBTITLES", name: track.label, language: track.language,
    }));
  }
  const request = new sdk.media.LoadRequest(info);
  if (captions && captions.selected >= 0) request.activeTrackIds = [captions.selected + 1];
  request.currentTime = at;
  request.autoplay = true;
  // Once a load is pending, cancel it on navigation. Never stop someone
  // else's media if the receiver has already moved on to a different title.
  signal.addEventListener("abort", () => {
    const media = session.getMediaSession();
    if (context.getCurrentSession() === session && (!media || media.media?.contentId === url)) session.endSession(true);
  }, { once: true });
  if (await session.loadMedia(request)) throw Error("Receiver rejected the source");
  signal.throwIfAborted();
  return {
    name: session.getCastDevice().friendlyName || "Google Cast",
    media() {
      if (context.getCurrentSession() !== session) return null;
      const media = session.getMediaSession();
      return media?.media?.contentId === url ? media : null;
    },
    seek(media: CastMedia, position: number, failed: () => void) {
      const seek = new sdk.media.SeekRequest();
      seek.currentTime = position;
      media.seek(seek, () => {}, failed);
    },
  };
}
