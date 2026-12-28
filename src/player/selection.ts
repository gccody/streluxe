import type { WatchStream } from "../../shared/types";
import { playbackOrder, type Track } from "./tracks";

interface Device {
  canPlay: (type: string) => boolean;
  downlink?: number;
  saveData?: boolean;
}

const history = new Map<string, { failures: number; startup?: number }>();
const sourceKey = (s: WatchStream) => s.source + ":" + s.format;

export function recordPlayback(stream: WatchStream, startup?: number) {
  const key = sourceKey(stream);
  const previous = history.get(key);
  if (startup === undefined) history.set(key, { ...previous, failures: (previous?.failures ?? 0) + 1 });
  else history.set(key, { failures: 0, startup });
}

export function patience(stream: WatchStream) {
  const previous = history.get(sourceKey(stream));
  if (previous?.failures) return 6000;
  return Math.min(16000, Math.max(6000, (previous?.startup ?? 3000) * 3));
}

export function selectStreams(streams: WatchStream[], audio: Track | null, best: boolean, device: Device) {
  // Let HLS adapt its own bitrate. A master playlist advertises its highest variant.
  const score = (stream: WatchStream) => {
    const recent = history.get(sourceKey(stream));
    let penalty = Math.min(3, recent?.failures ?? 0) * 10;
    if (stream.format !== "hls") {
      const type = stream.format === "mkv" ? "video/x-matroska" : "video/" + stream.format;
      if (stream.format !== "file" && !device.canPlay(type)) penalty += 20;
      if (/\b(hevc|h[. ]?265|x265)\b/i.test(stream.label) &&
        !device.canPlay('video/mp4; codecs="hvc1.1.6.L93.B0"')) penalty += 20;
      const bitrate = stream.bandwidth || (stream.size && stream.duration ? stream.size * 8 / stream.duration : 0);
      if (device.downlink && bitrate > device.downlink * 800_000) penalty += 5;
      if (device.saveData && stream.quality > 720) penalty += 4;
    }
    return penalty;
  };
  const ordered = best ? streams : streams.slice().sort((a,b) => score(a) - score(b));
  return playbackOrder(ordered, audio);
}
