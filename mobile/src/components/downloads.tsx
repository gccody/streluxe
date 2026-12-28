import { File, Paths } from "expo-file-system";
import { useLayoutEffect, useRef, useState } from "react";
import { Alert, Modal, ScrollView, View } from "react-native";
import { PlayerView, type PlayerRef } from "streluxe-player";
import { viewer } from "#web/core/account";
import { fetchWatch } from "#web/core/api";
import type { TitleSummary } from "#shared/types";
import { clock } from "#web/player/progress";
import { session } from "@/core/session";
import { deviceRead, deviceWrite } from "@/core/platform";
import { Button, T } from "./ui";
import { tell } from "./notice";

interface Saved {
  file: string;
  label: string;
  position: number;
}
const index = () => "downloads-" + session()?.offlineAccount;
function library(): Saved[] {
  if (!session()?.cookie || !session()?.offlineAccount || viewer?.kids) return [];
  try {
    const saved: Saved[] = JSON.parse(deviceRead(index()) ?? "[]");
    return saved.filter(
      (row) => /^video-[0-9]+\.(mp4|mkv|webm)$/.test(row.file) && new File(Paths.document, row.file).exists,
    );
  } catch {
    return [];
  }
}

export function Download({
  item,
  season,
  episode,
}: {
  item: TitleSummary;
  season?: number | null;
  episode?: number | null;
}) {
  const [busy, setBusy] = useState(false);
  if (viewer?.kids || !session()?.offlineAccount) return null;
  const label = item.title + (item.mediaType === "tv" ? " · S" + (season ?? 1) + " E" + (episode ?? 1) : "");
  async function save() {
    const saved = session();
    if (!saved?.cookie) return;
    setBusy(true);
    const tmp = new File(Paths.document, "partial-" + Date.now());
    try {
      const { streams } = await fetchWatch(item.mediaType, item.id, {
        title: item.title,
        year: item.year,
        season,
        episode,
      });
      const stream = streams.find(
        (s) => ["mp4", "mkv", "webm"].includes(s.format) && s.playUrl.startsWith("/api/stream/"),
      );
      if (!stream) return tell("No downloadable video file for this title.");
      if (stream.size && stream.size > Paths.availableDiskSpace) return tell("Not enough free space.");
      await File.downloadFileAsync(saved.server + stream.playUrl, tmp, { headers: { Cookie: saved.cookie } });
      if (session() !== saved || !tmp.size || (stream.size && stream.size !== tmp.size)) throw Error();
      const file = "video-" + Date.now() + "." + stream.format;
      tmp.move(new File(Paths.document, file));
      deviceWrite(index(), JSON.stringify([{ file, label, position: 0 }, ...library()]));
      tell("Saved in Settings → Downloads.");
    } catch {
      if (tmp.exists) tmp.delete();
      tell("Download failed. Check storage and connection.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button
      small
      busy={busy}
      label={item.mediaType === "tv" ? "Download S" + (season ?? 1) + " E" + (episode ?? 1) : "Download"}
      onPress={() =>
        Alert.alert(
          "Download " + label + "?",
          "This may use several GB. Only save videos you have permission to download.",
          [{ text: "Cancel" }, { text: "Download", onPress: () => void save() }],
        )
      }
    />
  );
}

function OfflinePlayer({ row, close }: { row: Saved; close: () => void }) {
  const native = useRef<PlayerRef>(null);
  const [paused, pause] = useState(false);
  const [position, setPosition] = useState(row.position);
  const last = useRef(row.position);
  // Expo resolves view methods by native tag. A Modal can commit its React
  // children before UIKit has attached the player to its own view hierarchy.
  const [mounted, setMounted] = useState(false);
  useLayoutEffect(() => {
    if (!mounted) return;
    const player = native.current;
    let closed = false;
    void player
      ?.load({
        id: 1,
        uri: new File(Paths.document, row.file).uri,
        cookie: null,
        startAt: row.position,
        speed: 1,
        title: row.label,
        subtitle: "Offline",
        artwork: null,
      })
      .catch((error: Error) => {
        if (!closed) Alert.alert("Can’t open download", error.message);
      });
    return () => {
      closed = true;
      void player?.stop();
    };
  }, [row, mounted]);
  function save(at: number) {
    last.current = at;
    deviceWrite(index(), JSON.stringify(library().map((r) => (r.file === row.file ? { ...r, position: at } : r))));
  }
  return (
    <View onLayout={() => setMounted(true)} style={{ flex: 1, backgroundColor: "black", paddingVertical: 50 }}>
      <T kind="heading" style={{ paddingHorizontal: 20, paddingTop: 12 }}>{row.label}</T>
      <PlayerView
        ref={native}
        style={{ flex: 1 }}
        onStatus={(e) => pause(e.nativeEvent.paused)}
        onProgress={({ nativeEvent: e }) => {
          setPosition(e.position);
          if (Math.abs(last.current - e.position) >= 5) save(e.position);
        }}
        onFail={({ nativeEvent }) => Alert.alert("Can’t play this download", nativeEvent.message)}
        onEnd={() => {
          save(0);
          close();
        }}
      />
      <T style={{ paddingHorizontal: 20, paddingBottom: 8 }}>{clock(position)}</T>
      <View style={{ flexDirection: "row", justifyContent: "space-evenly", flexWrap: "wrap" }}>
        <Button small label="−10 s" onPress={() => void native.current?.seek(Math.max(0, position - 10))} />
        <Button
          small
          label={paused ? "Play" : "Pause"}
          onPress={() => void (paused ? native.current?.play() : native.current?.pause())}
        />
        <Button small label="+10 s" onPress={() => void native.current?.seek(position + 10)} />
        <Button
          small
          label="Back"
          onPress={() => {
            save(position);
            close();
          }}
        />
      </View>
    </View>
  );
}

export function Downloads() {
  const [open, setOpen] = useState(false);
  const [playing, play] = useState<Saved | null>(null);
  const [rows, setRows] = useState<Saved[]>([]);
  if (!session()?.cookie || !session()?.offlineAccount || viewer?.kids) return null;
  const close = () => {
    play(null);
    setRows(library());
  };
  return (
    <>
      <Button
        label="Downloads"
        onPress={() => {
          setRows(library());
          setOpen(true);
        }}
      />
      <Modal visible={open} onRequestClose={() => (playing ? close() : setOpen(false))}>
        {playing ? (
          <OfflinePlayer row={playing} close={close} />
        ) : (
          <ScrollView
            style={{ backgroundColor: "black" }}
            contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 70, gap: 16 }}
          >
            <Button label="Done" onPress={() => setOpen(false)} />
            <T kind="title">Downloads</T>
            {!rows.length && <T>Download a film or episode from its title page.</T>}
            {rows.map((row) => (
              <View key={row.file} style={{ gap: 8 }}>
                <Button icon="play" label={row.label + " · " + clock(row.position)} onPress={() => play(row)} />
                <Button
                  small
                  label="Remove"
                  onPress={() =>
                    Alert.alert("Remove " + row.label + "?", undefined, [
                      { text: "Cancel" },
                      {
                        text: "Remove",
                        style: "destructive",
                        onPress: () => {
                          new File(Paths.document, row.file).delete();
                          const remaining = library();
                          deviceWrite(index(), JSON.stringify(remaining));
                          setRows(remaining);
                        },
                      },
                    ])
                  }
                />
              </View>
            ))}
          </ScrollView>
        )}
      </Modal>
    </>
  );
}
