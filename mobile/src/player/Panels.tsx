import { sourceLabel } from "#shared/languages";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { NativeTrack } from "streluxe-player";
import type { SubtitleOffer, TitleDetail } from "#shared/types";
import { preferences, SUBTITLE_SIZES, type Episode, type SubtitleSize } from "#web/core/store";
import { trackNames } from "#web/player/tracks";
import { plural } from "#web/components/ui";
import { Episodes } from "@/components/episodes";
import { useStore } from "@/components/hooks";
import { Chip, Icon, RoundButton, T } from "@/components/ui";
import { color, PAD, RADIUS } from "@/theme";
import { pictures, sounds, type PlayerState } from "./controller";
import { describeTrack } from "./settings";

export type PanelName = "episodes" | "languages" | "options";
const TITLES: Record<PanelName, string> = { episodes: "Episodes", languages: "Audio & subtitles", options: "Playback" };
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export interface PanelActions {
  close(): void;
  episode(episode: Episode): void;
  source(index: number): void;
  search(): void;
  speed(speed: number): void;
  audio(track: NativeTrack): void;
  external: { choose(offer: SubtitleOffer): void; offers: SubtitleOffer[] };
  subtitles(track: NativeTrack | null): void;
  subtitleSize(size: SubtitleSize): void;
  picture(track: NativeTrack): void;
}

function Choice({ label, note, active, onPress }: { label: string; note?: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio" accessibilityState={{ checked: active }} onPress={onPress}
      style={({ pressed }) => [styles.choice, pressed && { opacity: 0.6 }]}
    >
      <View style={styles.check}>{active && <Icon name="check" />}</View>
      <T tint={active ? color.white : color.soft} style={styles.flex} numberOfLines={2}>{label}</T>
      {note ? <T kind="small">{note}</T> : null}
    </Pressable>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <View style={styles.section}><T kind="label">{title}</T>{children}</View>;
}

const CHANNELS: Record<number, string> = { 1: "Mono", 2: "Stereo", 6: "5.1", 8: "7.1" };
const codecNote = (track: NativeTrack): string =>
  [track.codec?.toUpperCase().replace("EAC3", "E-AC3"), CHANNELS[track["demux-channel-count"] ?? 0]].filter(Boolean).join(" ");

export function Panel({ name, state, detail, playing, actions }: {
  name: PanelName; state: PlayerState; detail: TitleDetail | null; playing: Episode | null; actions: PanelActions;
}) {
  const { top, bottom, right } = useSafeAreaInsets();
  const prefs = useStore(preferences);
  const audio = sounds(state.tracks);
  const texts = state.tracks.filter((track) => track.type === "sub");
  const sizes = pictures(state.tracks);
  const { info, response, streams } = state;
  const missing = response?.errors.length ?? 0;
  return (
    <View style={[styles.panel, { paddingTop: top, paddingRight: right }]} accessibilityViewIsModal>
      <View style={styles.head}>
        <T kind="heading" style={styles.flex}>{TITLES[name]}</T>
        <RoundButton plain icon="close" label="Close" onPress={actions.close} />
      </View>
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: bottom + PAD }]}>
        {name === "episodes" && detail && <View style={styles.wide}><Episodes detail={detail} playing={playing} onPlay={actions.episode} /></View>}
        {name === "languages" && (
          <>
            {audio.length > 0 && (
              <Section title="Audio">
                {trackNames(audio.map(describeTrack)).map((label, index) => {
                  const track = audio[index]!;
                  return <Choice key={track.id} label={label} note={codecNote(track)} active={!!track.selected} onPress={() => actions.audio(track)} />;
                })}
              </Section>
            )}
            <Section title="Subtitles">
              <Choice label="Off" active={!texts.some((track) => track.selected)} onPress={() => actions.subtitles(null)} />
              {trackNames(texts.map(describeTrack)).map((label, index) => {
                const track = texts[index]!;
                return <Choice key={track.id} label={label} active={!!track.selected} onPress={() => actions.subtitles(track)} />;
              })}
              {actions.external.offers.map(offer => (
                <Choice key={offer.file} label={offer.label} active={false} onPress={() => actions.external.choose(offer)} />
              ))}
            </Section>
            {texts.length > 0 && (
              <Section title="Subtitle size">
                <View style={styles.chips}>
                  {SUBTITLE_SIZES.map((size) => (
                    <Chip key={size} label={size[0]!.toUpperCase() + size.slice(1)} active={size === prefs.subtitleSize} onPress={() => actions.subtitleSize(size)} />
                  ))}
                </View>
              </Section>
            )}
          </>
        )}
        {name === "options" && (
          <>
            <Section title="Speed">
              <View style={styles.chips}>
                {SPEEDS.map((speed) => <Chip key={speed} label={speed === 1 ? "Normal" : `${speed}x`} active={speed === prefs.speed} onPress={() => actions.speed(speed)} />)}
              </View>
            </Section>
            {sizes.length > 1 && (
              <Section title="Quality">
                <View style={styles.chips}>
                  {sizes.map((track) => (
                    <Chip
                      key={track.id} active={!!track.selected} onPress={() => actions.picture(track)}
                      label={track["demux-h"] ? `${track["demux-h"]}p` : `${Math.round((track["hls-bitrate"] ?? 0) / 1000)} kbps`}
                    />
                  ))}
                </View>
              </Section>
            )}
            <Section title="Source">
              {streams.length > 0 && <T kind="small">Switching sources keeps your place.</T>}
              {streams.map((stream, index) => (
                <Pressable
                  key={`${stream.id}-${index}`} accessibilityRole="radio" accessibilityState={{ checked: index === state.active }}
                  onPress={() => actions.source(index)}
                  style={({ pressed }) => [styles.source, index === state.active && styles.current, pressed && { opacity: 0.6 }]}
                >
                  <T kind="label" style={styles.quality}>{stream.qualityLabel}</T>
                  <View style={styles.flex}>
                    <T kind="label" numberOfLines={1}>{stream.provider}</T>
                    {sourceLabel(stream) !== "" && <T kind="small" numberOfLines={2}>{sourceLabel(stream)}</T>}
                  </View>
                  <T kind="small">{stream.format.toUpperCase()}</T>
                </Pressable>
              ))}
              <T tint={color.white} accessibilityRole="button" style={styles.link} onPress={actions.search}>Look for sources again</T>
              {missing > 0 && <T kind="small">{plural(missing, "source")} didn’t have it.</T>}
            </Section>
            {info && (
              <Section title="Now playing">
                <T kind="small">
                  {[
                    info.container?.split(",")[0]?.toUpperCase(), state.width && `${state.width}×${state.height}`, info.videoCodec, info.audioCodec,
                    info.decoder === "no" ? "software decoding" : `hardware decoding (${info.decoder})`,
                  ].filter(Boolean).join("\n")}
                </T>
              </Section>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  panel: { position: "absolute", top: 0, right: 0, bottom: 0, width: "52%", minWidth: 330, maxWidth: 460, backgroundColor: "rgba(18,18,18,0.97)" },
  head: { flexDirection: "row", alignItems: "center", paddingLeft: PAD, paddingVertical: 6 },
  body: { paddingHorizontal: PAD, gap: 24 },
  wide: { marginHorizontal: -PAD },
  section: { gap: 8 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  choice: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 },
  check: { width: 26 },
  source: {
    flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingHorizontal: 12, paddingVertical: 8, borderRadius: RADIUS,
    backgroundColor: color.wash, borderWidth: 1, borderColor: "transparent",
  },
  current: { borderColor: color.white },
  quality: { minWidth: 52 },
  link: { textDecorationLine: "underline", paddingVertical: 10 },
});
