import { useEffect, useRef, useState, type RefObject } from "react";
import { File, Paths } from "expo-file-system";
import type { PlayerRef } from "streluxe-player";
import type { SubtitleOffer } from "#shared/types";
import { externalSubtitles } from "#web/player/external";
import { closest } from "#web/player/tracks";
import { preferences, setPreferences } from "#web/core/store";
import { request } from "@/core/platform";
import { tell } from "@/components/notice";
import type { PlayerState } from "./controller";
import { describeTrack } from "./settings";

/** mpv opens just the chosen file. Keep the session cookie in the app's HTTP client. */
export function useSubtitles(native: RefObject<PlayerRef | null>, state: PlayerState) {
  const [offers, setOffers] = useState<SubtitleOffer[]>([]);
  const pending = useRef<AbortController | null>(null);
  const files = useRef<File[]>([]);
  const attempt = state.info?.id;
  const stream = state.streams[state.active]?.id;

  function cancel() {
    pending.current?.abort();
    pending.current = null;
  }

  async function choose(offer: SubtitleOffer) {
    if (!stream || !attempt) return;
    cancel();
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    try {
      const response = await request(`/api/stream/${stream}/subtitles/${offer.file}.vtt`, { signal });
      if (!response.ok) throw Error();
      const text = await response.text();
      if (signal.aborted || !native.current) return;
      if (!text.startsWith("WEBVTT")) throw Error();
      const file = new File(Paths.cache, `captions-${attempt}-${offer.file}.vtt`);
      file.write(text);
      files.current.push(file);
      await native.current.addSubtitle(attempt, decodeURIComponent(file.uri.slice("file://".length)), offer.label, offer.language);
      if (!signal.aborted) setPreferences({ subtitlesOn: true, subtitles: { language: offer.language, label: offer.label } });
    } catch {
      if (!signal.aborted) tell("These subtitles couldn’t be loaded.");
    }
  }

  useEffect(() => {
    setOffers([]);
    if (!stream || !attempt) return;
    const lookup = new AbortController();
    const embedded = state.tracks.filter(track => track.type === "sub").map(describeTrack);
    void externalSubtitles(stream, lookup.signal).then(list => {
      if (lookup.signal.aborted) return;
      setOffers(list);
      const { subtitles, subtitlesOn } = preferences();
      if (!subtitlesOn || pending.current) return;
      const index = closest([...embedded, ...list], subtitles) - embedded.length;
      if (index >= 0) void choose(list[index]!);
    }).catch(() => {});
    return () => {
      lookup.abort();
      cancel();
      for (const file of files.current.splice(0)) {
        try { if (file.exists) file.delete(); } catch { /* The system can evict cache files. */ }
      }
    };
  }, [attempt, stream]);

  return { choose, cancel, offers: offers.filter(offer =>
    !state.tracks.some(track => track.type === "sub" && track.title === offer.label)) };
}
