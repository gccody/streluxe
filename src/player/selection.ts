import type { WatchStream } from "../../shared/types";
import { playbackOrder, type Track } from "./tracks";
import { client, deviceRead, deviceWrite } from "../core/platform";
import { accountRequest } from "../core/account";

interface Device {
  canPlay: (type: string) => boolean;
  series?: number;
  downlink?: number;
  saveData?: boolean;
}

interface Sample {
  source: string;
  starts: number;
  startup: number;
  failures: number;
  stalls: number;
}
const penalties = new Map<string, number>();
let nextUpdate = 0;
export function refreshRanking() {
  if (Date.now() < nextUpdate) return;
  nextUpdate = Date.now() + 1800000;
  void accountRequest<Sample[]>("ranking?platform=" + client)
    .then((samples) => {
      penalties.clear();
      for (const s of samples) {
        const failureRate = s.failures / (s.starts + s.failures);
        const cost = (s.startup / 3000 + s.stalls) / Math.max(1, s.starts);
        penalties.set(s.source, failureRate * 10 + Math.min(4, cost) - 1);
      }
    })
    .catch(() => {
      nextUpdate = Date.now() + 60000;
    });
}
interface Score {
  failures: number;
  startup?: number;
  stalls?: number;
  at: number;
}
const history = new Map<string, Score>();
const seriesFor = new WeakMap<WatchStream, number>();
const lastSuccess = new Map<number, string>();
let loaded = false;
function restore() {
  if (loaded) return;
  loaded = true;
  try {
    for (const [key, score] of JSON.parse(deviceRead("sources") ?? "[]")) history.set(key, score);
  } catch {
    /* Private browsing */
  }
}
function recentScore(key: string) {
  restore();
  const score = history.get(key);
  return score && Date.now() - score.at < (score.failures ? 30 * 60000 : 7 * 86400000) ? score : undefined;
}
function remember(key: string, score: Score) {
  history.delete(key);
  history.set(key, score);
  try {
    deviceWrite("sources", JSON.stringify([...history].slice(-100)));
  } catch {
    /* memory only */
  }
}
export function recordStall(stream: WatchStream) {
  const key = sourceKey(stream);
  const score = recentScore(key);
  if (score) remember(key, { ...score, stalls: (score.stalls ?? 0) + 1 });
}
const sourceKey = (s: WatchStream) => s.source + ":" + s.format;

export function recordPlayback(stream: WatchStream, startup?: number) {
  const key = sourceKey(stream);
  const previous = recentScore(key);
  const series = seriesFor.get(stream);
  if (series && startup !== undefined) lastSuccess.set(series, key);
  if (startup === undefined)
    remember(key, { ...previous, at: Date.now(), failures: (previous?.failures ?? 0) + 1 });
  else
    remember(key, {
      failures: 0,
      at: Date.now(),
      stalls: (previous?.stalls ?? 0) * 0.5,
      startup: ((previous?.startup ?? startup) + startup) / 2,
    });
}

export function patience(stream: WatchStream) {
  const previous = recentScore(sourceKey(stream));
  if (previous?.failures) return 6000;
  if (previous?.startup === undefined) return 8000;
  return Math.min(16000, Math.max(6000, previous.startup * 3));
}

export function selectStreams(streams: WatchStream[], audio: Track | null, best: boolean, device: Device) {
  if (device.series) for (const stream of streams) seriesFor.set(stream, device.series);
  const incompatible = new Set<WatchStream>();
  // Let HLS adapt its own bitrate. A master playlist advertises its highest variant.
  const score = (stream: WatchStream) => {
    const recent = recentScore(sourceKey(stream));
    let penalty = Math.min(3, recent?.failures ?? 0) * 10 + (penalties.get(stream.source) ?? 0);
    if (device.series && lastSuccess.get(device.series) === sourceKey(stream) && recent?.failures === 0) penalty -= 2;
    if (recent?.startup !== undefined)
      penalty += Math.min(6, recent.startup / 1500) - 3 + Math.min(6, recent.stalls ?? 0);
    if (stream.format !== "hls") {
      const type = stream.format === "mkv" ? "video/x-matroska" : "video/" + stream.format;
      // History should never make a known-incompatible format the first choice.
      const unsupported = stream.format !== "file" && !device.canPlay(type);
      const hevc = /\b(hevc|h[. ]?265|x265)\b/i.test(stream.label);
      if (unsupported || (hevc && !device.canPlay('video/mp4; codecs="hvc1.1.6.L93.B0"'))) incompatible.add(stream);
      const bitrate =
        stream.bandwidth || (stream.size && stream.duration ? (stream.size * 8) / stream.duration : 0);
      if (device.downlink && bitrate > device.downlink * 800_000) penalty += 5;
      if (device.saveData && stream.quality > 720) penalty += 4;
    }
    return penalty;
  };
  const ordered = best ? streams : streams
    .map((stream) => ({ stream, penalty: score(stream) }))
    .sort((a, b) => a.penalty - b.penalty)
    .map(({ stream }) => stream);
  const ranked = playbackOrder(ordered, audio);
  return ranked.sort((a, b) => Number(incompatible.has(a)) - Number(incompatible.has(b)));
}
