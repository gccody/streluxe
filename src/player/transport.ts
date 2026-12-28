import Hls from "hls.js";
import type { WatchStream } from "../../shared/types";

interface Transport {
  attach(instance: Hls): void;
  active(instance: Hls): boolean;
  within(duration: number): boolean;
  preferSound(): void;
  dropTrack(instance: Hls, part: string): boolean;
  giveUp(): void;
  play(): void;
  manifest(): void;
  ready(): boolean;
  stuck(): number;
}

export function attachStream(media: HTMLVideoElement, stream: WatchStream, at: number, callbacks: Transport) {
  const { within, attach, active, preferSound, dropTrack, giveUp, play, manifest, ready, stuck } = callbacks;
  const url = stream.playUrl;
  if (stream.format === "hls") {
    // Prefer hls.js whenever MSE is available. Some Chromium builds report
    // native HLS support via canPlayType but fail to demux it.
    if (Hls.isSupported()) {
      const instance = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        startPosition: at > 0 ? at : -1,
        enableInterstitialPlayback: false,
        // Which subtitles are on is up to the viewer: a group that isn't there keeps the stream out of it.
        subtitlePreference: { groupId: "" },
        captionsTextTrack1Label: "Closed captions",
        captionsTextTrack1LanguageCode: "",
        captionsTextTrack2Label: "Closed captions",
        captionsTextTrack2LanguageCode: "",
      });
      attach(instance);
      instance.subtitleDisplay = false;
      instance.on(Hls.Events.AUDIO_TRACKS_UPDATED, preferSound);
      instance.loadSource(url);
      instance.attachMedia(media);
      instance.once(Hls.Events.LEVEL_LOADED, (_event, { details }) => {
        if (at > 0 && !within(details.totalduration)) instance.startLoad(0);
      });
      instance.on(Hls.Events.MANIFEST_PARSED, () => {
        if (!active(instance)) return;
        play();
        manifest();
      });
      instance.on(Hls.Events.ERROR, (_event, data) => {
        if (!active(instance)) return;
        if (data.fatal && dropTrack(instance, data.frag?.type ?? data.context?.type ?? "")) return;
        const network = data.type === Hls.ErrorTypes.NETWORK_ERROR;
        // What has arrived still plays; the rest is fetched once the connection is back.
        if (ready() && network && !navigator.onLine) return;
        // hls.js goes on trying for half a minute: too long while the picture stands still.
        const still = stuck() > 0 && !media.paused ? performance.now() - stuck() : 0;
        if (data.fatal) giveUp();
        else if (network && still > 4000) giveUp();
      });
      return;
    }
    if (!media.canPlayType("application/vnd.apple.mpegurl")) {
      giveUp();
      return;
    }
  }
  media.src = url;
  media.load();
  play();
}
