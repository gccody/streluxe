import { Paths } from "expo-file-system";
import { useEffect, useMemo, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Alert, Modal, Platform, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PlayerView, type PlayerRef } from "streluxe-player";
import { useSegments } from "@/player/segments";
import { skipState } from "#web/player/episodes";
import { activeProfile, nextEpisode, releasedSeasons, summaryOf } from "#web/core/store";
import type { TitleDetail, TitleSummary } from "#shared/types";
import { clock } from "#web/player/progress";
import { progressText, sizeText, type DownloadManager, type DownloadRow, type Video } from "@/core/downloads";
import { library, localFile, savePosition, startPosition } from "@/core/library";
import { color, PAD, RADIUS } from "@/theme";
import { Button, Chip, Progress, T } from "./ui";
import { useStore } from "./hooks";
import { tell } from "./notice";

function videoOf(item: TitleSummary, season?: number | null, episode?: number | null): Video {
  const profile = activeProfile();
  return {
    item: summaryOf(item),
    profileId: profile.id,
    profileName: profile.name,
    season: item.mediaType === "tv" ? season ?? 1 : null,
    episode: item.mediaType === "tv" ? episode ?? 1 : null,
    seasons: "seasons" in item ? releasedSeasons(item as TitleDetail) : undefined,
  };
}

export function offerDownload(item: TitleSummary, season?: number | null, episode?: number | null) {
  const owner = library();
  if (!owner) return;
  const video = videoOf(item, season, episode);
  if (owner.find(video)) return tell("Already in Settings → Downloads.");
  const episodeLabel = video.season == null ? "" : " · S" + video.season + " E" + video.episode;
  Alert.alert("Download " + item.title + episodeLabel + "?",
    "This may use several GB. Only save videos you have permission to download.", [
      { text: "Cancel", style: "cancel" },
      { text: "Download", onPress: () => {
        if (library() !== owner) return;
        void owner.add(video);
        tell("Manage transfers in Settings → Downloads.");
      } },
    ]);
}

export function Download({ item, season, episode }: {
  item: TitleSummary; season?: number | null; episode?: number | null;
}) {
  const owner = library();
  return owner && <Entry owner={owner} video={videoOf(item, season, episode)} detail={item} />;
}

function Entry({ owner, video, detail }: { owner: DownloadManager; video: Video; detail: TitleSummary }) {
  useSyncExternalStore(owner.subscribe, owner.snapshot);
  const row = owner.find(video);
  const label = row ? row.state === "ready" ? "Downloaded" : row.state === "failed" ? "Retry download" : progressText(row)
    : video.season === null ? "Download" : "Download S" + video.season + " E" + video.episode;
  return (
    <>
      <Button small label={label} onPress={() => {
        if (!row) offerDownload(detail, video.season, video.episode);
        else if (row.state === "failed" || row.state === "paused") void owner.run(row);
        else tell("Manage transfers in Settings → Downloads.");
      }} />
      {row?.message && <T kind="small">{row.message}</T>}
      {owner.warning && <T kind="small">{owner.warning}</T>}
    </>
  );
}

function OfflinePlayer({ owner, row, close, play }: {
  owner: DownloadManager; row: DownloadRow; close: () => void; play: (row: DownloadRow) => void;
}) {
  const native = useRef<PlayerRef>(null);
  const [paused, pause] = useState(false);
  const [initial] = useState(() => startPosition(row));
  const [position, setPosition] = useState(initial);
  const [duration, setDuration] = useState(0);
  const video = row.video;
  const request = useMemo(() => video && ({
    mediaType: video.item.mediaType, id: video.item.id, season: video.season, episode: video.episode,
  }) || null, [video]);
  const ranges = useSegments(request, duration, row.file);
  useEffect(() => {
    // Keep the last successful match with this file for offline playback.
    if (ranges?.length) {
      row.segments = ranges;
      owner.changed();
    }
  }, [ranges, owner, row]);
  const skip = request && skipState(request, position, duration, ranges?.length ? ranges : row.segments, video?.profileId);
  const next = video && video.season != null && video.episode != null && skip?.offerNext
    ? nextEpisode(video.seasons ?? [], { season: video.season, episode: video.episode }) : null;
  const following = video && next && owner.find({ ...video, ...next });
  const current = useRef({ position: initial, duration: 0, last: initial, ended: false });
  const safe = useSafeAreaInsets();
  // A Modal can commit its children before UIKit attaches the native player.
  const [mounted, setMounted] = useState(false);
  useLayoutEffect(() => {
    if (!mounted) return;
    const player = native.current;
    let closed = false;
    // mpv reports local files by path on Android. The native event filter
    // compares that path to the load request to ignore stale source events.
    const file = localFile(row.file);
    const uri = Platform.OS === "android" ? decodeURIComponent(file.uri.replace(/^file:\/\//, "")) : file.uri;
    void player?.load({
      id: 1, uri, cookie: null, startAt: initial,
      speed: 1, title: row.label, subtitle: "Offline", artwork: null,
    }).catch((error: Error) => {
      if (!closed) Alert.alert("Can’t open download", error.message);
    });
    return () => {
      closed = true;
      const p = current.current;
      if (!p.ended && p.position !== p.last) savePosition(owner, row, p.position, p.duration);
      void player?.stop();
    };
  }, [owner, row, mounted, initial]);
  return (
    <View onLayout={() => setMounted(true)} style={[styles.page, {
      paddingTop: safe.top + 12, paddingBottom: safe.bottom + 12, paddingHorizontal: Math.max(safe.left, safe.right),
    }]}>
      <T kind="heading" style={styles.heading}>{row.label}</T>
      <PlayerView
        ref={native} style={styles.flex}
        onStatus={(e) => pause(e.nativeEvent.paused)}
        onProgress={({ nativeEvent: e }) => {
          const p = current.current;
          if (p.ended) return;
          p.position = e.position;
          p.duration = e.duration;
          setPosition(e.position);
          setDuration(e.duration);
          if (Math.abs(p.last - e.position) >= 5) {
            p.last = e.position;
            savePosition(owner, row, e.position, e.duration);
          }
        }}
        onFail={({ nativeEvent }) => Alert.alert("Can’t play this download", nativeEvent.message)}
        onEnd={({ nativeEvent }) => {
          current.current.ended = true;
          savePosition(owner, row, nativeEvent.position, nativeEvent.duration || current.current.duration, true);
          close();
        }}
      />
      {following?.state === "ready" ? (
        <Button small kind="primary" label="Next episode" onPress={() => {
          current.current.ended = true;
          savePosition(owner, row, duration, duration, true);
          play(following);
        }} />
      ) : skip?.point && (
        <Button small kind="primary" label={skip.point.label} onPress={() => void native.current?.seek(skip.point!.to)} />
      )}
      <T style={styles.heading}>{clock(position)}</T>
      <View style={styles.controls}>
        <Button small label="−10 s" onPress={() => void native.current?.seek(Math.max(0, position - 10))} />
        <Button small label={paused ? "Play" : "Pause"} onPress={() => void (paused ? native.current?.play() : native.current?.pause())} />
        <Button small label="+10 s" onPress={() => void native.current?.seek(position + 10)} />
        <Button small label="Back" onPress={close} />
      </View>
    </View>
  );
}

function remove(owner: DownloadManager, rows: DownloadRow[], action: string) {
  Alert.alert(action + (rows.length === 1 ? " " + rows[0].label : " all " + rows.length + " downloads") + "?",
    "This deletes the files on this device. Your watch history stays in your profile.", [
      { text: "Keep", style: "cancel" },
      { text: action, style: "destructive", onPress: () => rows.forEach((row) => owner.remove(row)) },
    ]);
}

function DownloadList({ owner, profile, close, play }: {
  owner: DownloadManager; profile?: string; close: () => void; play: (row: DownloadRow) => void;
}) {
  useSyncExternalStore(owner.subscribe, owner.snapshot);
  const safe = useSafeAreaInsets();
  const [selected, choose] = useState("");
  const names = new Map(owner.rows.map(({ video }) => [video?.profileId ?? "main", video?.profileName ?? "Me"]));
  const filter = profile ?? (names.has(selected) ? selected : names.keys().next().value);
  const rows = owner.rows.filter(({ video }) => (video?.profileId ?? "main") === filter);
  const used = rows.reduce((n, row) => n + row.bytes, 0);
  return (
    <ScrollView style={styles.page} contentContainerStyle={{
      paddingTop: safe.top + PAD, paddingBottom: safe.bottom + PAD, paddingHorizontal: Math.max(safe.left, safe.right) + PAD, gap: PAD,
    }}>
      <View style={styles.header}>
        <T kind="title">Downloads</T>
        <Button small label="Done" onPress={close} />
      </View>
      {!profile && names.size > 0 && <View style={styles.actions}>
        {Array.from(names, ([id, name]) => <Chip key={id} active={id === filter} label={name} onPress={() => choose(id)} />)}
      </View>}
      <T>{sizeText(used)} in downloads · {sizeText(Paths.availableDiskSpace)} free</T>
      {!!owner.warning && <T accessibilityRole="alert">{owner.warning}</T>}
      {!rows.length && <T>Download a film or episode from its title page.</T>}
      {rows.map((row) => {
        const ready = row.state === "ready";
        const action = ready ? "Remove" : "Cancel";
        const at = ready ? startPosition(row) : 0;
        return (
          <View key={row.file} style={styles.row}>
            <T kind="heading">{row.label}</T>
            {row.state === "active" && row.message && <T kind="small">{row.message}</T>}
            <T kind="small">{progressText(row)}{!ready && row.total > 0 ? " · " + sizeText(row.bytes) + " of " + sizeText(row.total) : ""}</T>
            {!ready && <Progress point={{ position: row.bytes, duration: row.total }} />}
            <View style={styles.actions}>
              {ready && <Button small icon="play" kind="primary" label={at ? "Resume · " + clock(at) : "Play"} onPress={() => play(row)} />}
              {(row.state === "active" || row.state === "pausing") &&
                <Button small disabled={row.state === "pausing"} label="Pause" onPress={() => void owner.pause(row)} />}
              {(row.state === "paused" || row.state === "failed") &&
                <Button small label={row.state === "paused" ? "Resume" : "Retry"} onPress={() => void owner.run(row)} />}
              <Button small label={action} onPress={() => remove(owner, [row], action)} />
            </View>
          </View>
        );
      })}
      {rows.length > 1 && <Button label="Remove all downloads" onPress={() => remove(owner, rows, "Remove")} />}
    </ScrollView>
  );
}

export function Downloads({ offline = false }: { offline?: boolean }) {
  const [open, setOpen] = useState(false);
  const [playing, play] = useState<DownloadRow | null>(null);
  const profile = useStore(() => offline ? undefined : activeProfile().id);
  const owner = library();
  if (!owner) return null;
  const close = () => playing ? play(null) : setOpen(false);
  return (
    <>
      <Button label="Downloads" onPress={() => setOpen(true)} />
      <Modal visible={open} onRequestClose={close}>
        {playing ? <OfflinePlayer key={playing.file} owner={owner} row={playing} close={close} play={play} /> :
          <DownloadList owner={owner} profile={profile} close={close} play={play} />}
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { flex: 1, backgroundColor: color.black },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 },
  heading: { paddingHorizontal: PAD, paddingVertical: 8 },
  row: { gap: 10, padding: PAD, borderRadius: RADIUS, backgroundColor: color.surface },
  controls: { flexDirection: "row", justifyContent: "space-evenly", flexWrap: "wrap", gap: 4 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
