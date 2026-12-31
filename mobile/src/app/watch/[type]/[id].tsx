import { useSubtitles } from "@/player/subtitles";
import { NavigationBar } from "expo-navigation-bar";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as ScreenOrientation from "expo-screen-orientation";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ActivityIndicator, Alert, AppState, BackHandler, Platform, Pressable, StyleSheet, useWindowDimensions, View, type GestureResponderEvent,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PlayerView, supportsPictureInPicture, type PlayerRef } from "streluxe-player";
import type { TitleDetail, TitleSummary } from "#shared/types";
import { useSegments } from "@/player/segments";
import { episodeKey, prepareNext, skipState } from "#web/player/episodes";
import { markers, setMarkers } from "#web/core/store";
import { health } from "#web/player/health";
import { explain, fetchTitle, loadedTitle } from "#web/core/api";
import { findTitle, remember, similarTo } from "#web/core/catalog";
import { nextEpisode, preferences, releasedSeasons, setPreferences, type Episode } from "#web/core/store";
import { clock, watchProgress } from "#web/player/progress";
import { recovery, resolveSources } from "#web/player/resolution";
import { patience, recordPlayback } from "#web/player/selection";
import { Card, keyOf } from "@/components/cards";
import { boardSeasons } from "@/components/episodes";
import { useStore } from "@/components/hooks";
import { tell } from "@/components/notice";
import { Art, Button, GlassBackground, Icon, RoundButton, T } from "@/components/ui";
import { onReconnect, online } from "@/core/platform";
import { choosePicture, createController, type PlayRequest } from "@/player/controller";
import { Panel, type PanelActions, type PanelName } from "@/player/Panels";
import { Scrubber } from "@/player/Scrubber";
import { describeTrack, SCALE, settle, sourceFor } from "@/player/settings";
import { color, PAD } from "@/theme";

const AWAKE = 3500;
/** Episodes that may follow each other untouched before we ask. */
const UNATTENDED_LIMIT = 3;
const episodeText = (episode: Episode): string => `Season ${episode.season}, Episode ${episode.episode}`;
/** mpv plays every format a source may have, so none of them has to go last. */
const anyFormat = { canPlayType: () => "probably" } as unknown as HTMLVideoElement;

type Params = { type: string; id: string; season?: string; episode?: string };

/** Another title starts afresh; another episode goes on in the same player. */
export default function Watch() {
  const params = useLocalSearchParams<Params>();
  return <Player key={`${params.type}/${params.id}`} params={params} />;
}

function Player({ params }: { params: Params }) {
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const id = Number.parseInt(params.id, 10);
  const tv = params.type === "tv";
  const season = tv ? Number(params.season ?? 1) : null;
  const episode = tv ? Number(params.episode ?? 1) : null;
  const request = useMemo<PlayRequest>(() => ({ mediaType: tv ? "tv" : "movie", id, season, episode }), [tv, id, season, episode]);

  const [detail, setDetail] = useState<TitleDetail | null>(() => loadedTitle(request.mediaType, id));
  const item: TitleSummary | null = detail ?? findTitle(request.mediaType, id);
  const [panel, setPanel] = useState<PanelName | null>(null);
  const [awake, setAwake] = useState(true);
  const [held, setHeld] = useState(false);
  const fill = useStore(preferences).zoomToFill;
  // An unfolded iPhone can be wider than a tablet.
  const iphone = Platform.OS === "ios" && !Platform.isPad;
  const [asking, setAsking] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [bezel, setBezel] = useState<"back10" | "forward10" | null>(null);

  const native = useRef<PlayerRef>(null);
  const unattended = useRef(0);
  const now = useRef({ request, item, detail, dismissed, subtitle: "" });
  const subtitle = season !== null && episode !== null ? episodeText({ season, episode }) : item?.year ?? "";
  now.current = { request, item, detail, dismissed, subtitle };

  const following = (): Episode | null => {
    const { request: at, detail: known } = now.current;
    return at.season !== null && at.episode !== null && known ? nextEpisode(releasedSeasons(known), { season: at.season, episode: at.episode }) : null;
  };
  const goTo = useCallback((next: Episode) => {
    setPanel(null);
    router.setParams({ season: String(next.season), episode: String(next.episode) });
  }, [router]);

  const finish = useRef(() => {});
  const { player, progress } = useMemo(() => {
    const progress = watchProgress(() => {
      const { phase, position, duration } = player.getState();
      return {
        ready: phase === "ready" || phase === "ended", media: { currentTime: position, duration } as HTMLVideoElement,
        item: now.current.item, detail: now.current.detail, request: now.current.request,
      };
    });
    const stats = health();
    const player = createController({
      native: () => native.current,
      resolve: (wanted, refresh, signal) => resolveSources(wanted, {
        title: now.current.item?.title, year: now.current.item?.year, runtime: now.current.detail?.runtime, refresh, signal,
      }, anyFormat),
      source: (stream) => sourceFor(stream, now.current.item, now.current.subtitle),
      startPosition: progress.startPosition,
      online, explain, patience, recovery,
      stats, metric: stats.metric,
      record: recordPlayback,
      save: progress.save,
      settle: (state) => settle(native.current, state),
      resumed: (at) => tell(`Resumed at ${clock(at)}`, { label: "Start over", run: () => player.seek(0) }),
      finished: () => finish.current(),
      now: () => performance.now(),
    });
    return { player, progress };
  }, []);
  const state = useSyncExternalStore(player.subscribe, player.getState);
  const { phase, position, duration, paused } = state;
  const external = useSubtitles(native, state);
  const next = following();
  const markKey = episodeKey(request);
  const times = useStore(()=>markers(markKey));
  const segments = useSegments(request, phase === "ready" ? duration : 0, state.active);
  const { point, offerNext } = skipState(request, position, duration, segments);
  const mark = (part:"start"|"end"|"credits") => {
    const value = {...(times ?? {start:0,end:0,credits:0}),[part]:Math.floor(position)};
    setMarkers(markKey,value);
    tell("Skip time saved at "+clock(position));
  };
  useEffect(()=>{
    if (phase==="ready" && !dismissed && !paused) prepareNext(id,next,duration-position);
  },[phase,dismissed,paused,id,next,duration,position]);

  finish.current = () => {
    if (!next || dismissed || !preferences().autoplayNext) return;
    if (++unattended.current > UNATTENDED_LIMIT) setAsking(true);
    else goTo(next);
  };

  // ---------- Coming and going ----------

  // Before the view goes: afterwards there is nothing left to stop.
  useLayoutEffect(() => () => player.close(), [player]);

  useEffect(() => {
    // mpv applies panscan to the current video output, which only exists once a source is ready.
    if (state.info) void native.current?.setFill(fill);
  }, [fill, state.info]);

  useEffect(() => {
    const phone = iphone || (Platform.OS === "android" && Math.min(width, height) < 600);
    if (phone) void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => {});
    const links = [
      onReconnect(player.reconnected),
      (() => { const link = AppState.addEventListener("change", (to) => { if (to !== "active") player.checkpoint(); }); return () => link.remove(); })(),
    ];
    return () => {
      for (const unlink of links) unlink();
      if (phone) void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    };
    // Keep one orientation request and one set of listeners across display changes.
  }, []);

  useEffect(() => {
    let stopped = false;
    setDismissed(false);
    setAsking(false);
    const details = fetchTitle(request.mediaType, request.id)
      .then((loaded) => { remember([loaded]); now.current.detail = loaded; now.current.item = loaded; if (!stopped) setDetail(loaded); })
      .catch(() => {}); // The streams matter more; play without the extras.
    // Without even a name, the details have to come first.
    void (now.current.item ? Promise.resolve() : details).then(() => { if (!stopped) void player.open(request); });
    return () => { stopped = true; };
  }, [player, request]);

  const exit = useCallback(() => (router.canGoBack() ? router.back() : router.replace("/")), [router]);
  useEffect(() => {
    const link = BackHandler.addEventListener("hardwareBackPress", () => {
      if (panel) setPanel(null);
      else exit();
      return true;
    });
    return () => link.remove();
  }, [panel, exit]);

  // ---------- Controls ----------

  const playing = phase === "ready" && !paused;
  const [touched, setTouched] = useState(0);
  const wake = useCallback(() => {
    unattended.current = 0;
    setAwake(true);
    setTouched((count) => count + 1);
  }, []);
  // It can also be paused from outside: the small window, headphones, a phone call.
  useEffect(() => {
    if (paused) wake();
  }, [paused, wake]);
  useEffect(() => {
    if (!awake || !playing || panel || held) return;
    const timer = setTimeout(() => setAwake(false), AWAKE);
    return () => clearTimeout(timer);
  }, [awake, playing, panel, held, touched]);

  const taps = useRef<{ at: number; side: number; timer?: ReturnType<typeof setTimeout> }>({ at: 0, side: 0 });
  const skip = useCallback((seconds: number) => {
    player.skip(seconds);
    setBezel(seconds < 0 ? "back10" : "forward10");
  }, [player]);
  useEffect(() => {
    if (!bezel) return;
    const timer = setTimeout(() => setBezel(null), 500);
    return () => clearTimeout(timer);
  }, [bezel, position]);

  /** One tap shows or hides the controls. Two on the same side jump, and every further one jumps again. */
  function tap(event: GestureResponderEvent) {
    unattended.current = 0;
    const share = event.nativeEvent.locationX / width;
    const side = share < 0.38 ? -1 : share > 0.62 ? 1 : 0;
    const last = taps.current;
    const time = Date.now();
    if (side && side === last.side && time - last.at < 320) {
      clearTimeout(last.timer);
      last.at = time;
      return skip(side * 10);
    }
    clearTimeout(last.timer);
    const show = !awake;
    taps.current = { at: time, side, timer: setTimeout(() => (show ? wake() : setAwake(false)), side ? 260 : 0) };
  }

  const enterPip = async () => {
    if (!(await native.current?.enterPictureInPicture().catch(() => false))) {
      tell("Picture in Picture isn’t available. It may be switched off for Streluxe in the system settings.");
    }
  };

  const actions: PanelActions = {
    close: () => setPanel(null),
    episode: goTo,
    source: (index) => { player.choose(index); setPanel(null); },
    search: () => { player.retry(); setPanel(null); },
    speed: (speed) => { setPreferences({ speed }); void native.current?.setSpeed(speed); },
    audio: (track) => { setPreferences({ audio: describeTrack(track) }); void native.current?.selectTrack("audio", track.id); },
    external,
    subtitles: (track) => {
      external.cancel();
      setPreferences(track ? { subtitles: describeTrack(track), subtitlesOn: true } : { subtitlesOn: false });
      void native.current?.selectTrack("sub", track?.id ?? 0);
    },
    subtitleSize: (size) => { setPreferences({ subtitleSize: size }); void native.current?.setSubtitleScale(SCALE[size]); },
    picture: (track) => choosePicture(native.current, player.getState().tracks, track),
  };

  const covered = phase === "finding" || phase === "loading" || phase === "offline" || phase === "failed";
  const controls = (awake || covered || phase === "ended") && !panel;
  const left = duration - position;
  const card = phase === "ready" && next && !dismissed && offerNext ? next : null;
  const edges = { paddingLeft: Math.max(insets.left, PAD), paddingRight: Math.max(insets.right, PAD) };
  const ideas = phase === "ended" && !next && item ? similarTo(item, 4) : [];

  return (
    <View style={styles.page}>
      <StatusBar hidden />
      {Platform.OS === "android" && <NavigationBar hidden />}
      <PlayerView
        ref={native} style={StyleSheet.absoluteFill}
        onReady={({ nativeEvent }) => player.ready(nativeEvent)}
        onStatus={({ nativeEvent }) => player.status(nativeEvent)}
        onProgress={({ nativeEvent }) => { player.progress(nativeEvent); if (!player.getState().paused) progress.tick(); }}
        onTracks={({ nativeEvent }) => player.tracks(nativeEvent)}
        onEnd={({ nativeEvent }) => player.ended(nativeEvent)}
        onFail={({ nativeEvent }) => player.failed(nativeEvent)}
        onPictureInPicture={() => player.checkpoint()}
        onRemote={({ nativeEvent }) => { const following_ = following(); if (nativeEvent.action === "next" && following_) goTo(following_); }}
      />
      <Pressable
        testID="player-picture" accessibilityLabel={awake ? "Hide controls" : "Show controls"} style={StyleSheet.absoluteFill} onPress={tap}
      />

      {covered && (
        <View pointerEvents="none" style={styles.cover}>
          {item && <Art item={item} path={item.backdropPath ?? item.posterPath} size="w1280" style={styles.art} />}
        </View>
      )}
      {bezel && !controls && (
        <View pointerEvents="none" style={[styles.bezel, bezel === "back10" ? { left: "14%" } : { right: "14%" }]}><Icon name={bezel} size={54} /></View>
      )}
      {state.buffering && phase === "ready" && !controls && (
        <View pointerEvents="none" style={styles.center}><ActivityIndicator size="large" color={color.white} /></View>
      )}

      {controls && (
        <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
          <LinearGradient pointerEvents="none" colors={["rgba(0,0,0,0.75)", "transparent"]} style={styles.shadeTop} />
          <LinearGradient pointerEvents="none" colors={["transparent", "rgba(0,0,0,0.85)"]} style={styles.shadeBottom} />
          <View style={[styles.top, edges, { paddingTop: Math.max(insets.top, 8) }]}>
            <RoundButton plain icon="back" label="Leave player" onPress={exit} />
            <View style={styles.flex}>
              <T kind="label" numberOfLines={1}>{item?.title ?? ""}</T>
              {subtitle !== "" && <T kind="small" tint={color.soft} numberOfLines={1}>{subtitle}</T>}
            </View>
            {phase === "ready" && <Button small label="Skip times" onPress={()=>Alert.alert("Mark "+clock(position),"Choose the timestamp to save for this video.",[
              {text:"Intro start",onPress:()=>mark("start")},{text:"Intro end",onPress:()=>mark("end")},
              {text:"Credits",onPress:()=>mark("credits")}
            ],{cancelable:true})}/>}
            {phase === "ready" && supportsPictureInPicture() && (
              <RoundButton plain icon="pictureInPicture" label="Picture in Picture" onPress={() => void enterPip()} />
            )}
            {phase === "ready" && (
              <RoundButton
                plain icon={fill ? "fullscreenExit" : "fullscreen"} label={fill ? "Zoom to Fit" : "Zoom to Fill"}
                onPress={() => { setPreferences({ zoomToFill: !fill }); wake(); }}
              />
            )}
            {detail && boardSeasons(detail).length > 0 && <RoundButton plain icon="episodes" label="Episodes" onPress={() => setPanel("episodes")} />}
            {phase === "ready" && <RoundButton plain icon="subtitles" label="Audio and subtitles" onPress={() => setPanel("languages")} />}
            {state.streams.length > 0 && <RoundButton plain icon="tune" label="Playback options" onPress={() => setPanel("options")} />}
          </View>
          {phase === "ready" && (
            <>
              <View pointerEvents="box-none" style={[styles.center, styles.transport]}>
                <Big icon="back10" label="Back 10 seconds" onPress={() => { player.skip(-10); wake(); }} />
                {state.buffering ? <View style={styles.big}><ActivityIndicator size="large" color={color.white} /></View>
                  : <Big icon={paused ? "play" : "pause"} size={56} label={paused ? "Play" : "Pause"} onPress={() => { player.toggle(); wake(); }} />}
                <Big icon="forward10" label="Forward 10 seconds" onPress={() => { player.skip(10); wake(); }} />
              </View>
              <View style={[styles.bottom, edges, { paddingBottom: Math.max(insets.bottom, 10) }]}>
                <View style={styles.flex}>
                  <Scrubber
                    position={position} duration={duration} buffered={state.buffered}
                    onSeek={(to) => { player.seek(to); wake(); }} onHold={setHeld}
                  />
                </View>
                {next && !card && <RoundButton plain icon="next" label="Next episode" onPress={() => goTo(next)} />}
              </View>
            </>
          )}
        </View>
      )}

      {phase === "ready" && point && !(offerNext && next) && !panel && <View style={{position:"absolute",bottom:"25%",right:"6%"}}>
        <Button small kind="primary" label={point.label} onPress={()=>player.seek(point.to)}/>
      </View>}
      {covered && (
        <View pointerEvents="box-none" style={[styles.center, styles.message]}>
          {state.title !== "" && <T kind="heading">{state.title}</T>}
          {phase !== "failed" && <ActivityIndicator size="large" color={color.white} />}
          <T accessibilityLiveRegion="polite" style={styles.text}>{state.message}</T>
          {phase === "failed" && (
            <View style={styles.actions}>
              <Button kind="primary" icon="replay" label="Try again" onPress={player.retry} />
              {state.streams.length > 1 && <Button label="Choose a source" onPress={() => setPanel("options")} />}
            </View>
          )}
        </View>
      )}

      {phase === "ended" && !panel && (
        <View pointerEvents="box-none" style={[styles.center, styles.message, styles.end]}>
          <T kind="heading">{asking ? `Still watching ${item?.title ?? "this"}?` : next ? "Up next" : "That’s the end"}</T>
          <T>{next ? episodeText(next) : item?.title}</T>
          <View style={styles.actions}>
            {next && <Button kind="primary" icon="play" label={asking ? "Keep watching" : "Next episode"} onPress={() => { unattended.current = 0; goTo(next); }} />}
            <Button icon="replay" kind={next ? "secondary" : "primary"} label="Watch again" onPress={player.replay} />
            <Button label="Leave player" onPress={exit} />
          </View>
          {ideas.length > 0 && height > 340 && width >= 510 && (
            <View style={styles.ideas}>{ideas.map((idea) => <Card key={keyOf(idea)} item={idea} width={76} />)}</View>
          )}
        </View>
      )}

      {card && !panel && (
        <View style={[styles.card, { right: Math.max(insets.right, PAD), bottom: controls ? 76 : 24 }]}>
          <T kind="label">Next episode</T>
          <T kind="small" tint={color.soft}>
            {preferences().autoplayNext ? `${episodeText(card)}, starts in ${Math.max(1, Math.ceil(left / preferences().speed))}` : episodeText(card)}
          </T>
          <View style={styles.actions}>
            <Button small kind="primary" icon="play" label="Play now" onPress={() => goTo(card)} />
            <Button small label="Watch credits" onPress={() => setDismissed(true)} />
          </View>
        </View>
      )}

      {panel && (
        <>
          <Pressable accessibilityLabel="Close" style={[StyleSheet.absoluteFill, styles.dim]} onPress={() => setPanel(null)} />
          <Panel
            name={panel} state={state} detail={detail} actions={actions}
            playing={season !== null && episode !== null ? { season, episode } : null}
          />
        </>
      )}
    </View>
  );
}

function Big({ icon, label, size = 44, onPress }: { icon: "back10" | "forward10" | "play" | "pause"; label: string; size?: number; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.big, pressed && { opacity: 0.6 }]}>
      <GlassBackground radius={38} />
      <Icon name={icon} size={size} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.black },
  flex: { flex: 1 },
  cover: { ...StyleSheet.absoluteFill, backgroundColor: color.black },
  art: { flex: 1, borderRadius: 0, opacity: 0.35 },
  center: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  transport: { flexDirection: "row", gap: "6%" },
  big: { width: 76, height: 76, alignItems: "center", justifyContent: "center" },
  bezel: { position: "absolute", top: "50%", marginTop: -40, width: 80, height: 80, alignItems: "center", justifyContent: "center", borderRadius: 40, backgroundColor: "rgba(0,0,0,0.45)" },
  shadeTop: { position: "absolute", top: 0, left: 0, right: 0, height: 110 },
  shadeBottom: { position: "absolute", bottom: 0, left: 0, right: 0, height: 130 },
  top: { flexDirection: "row", alignItems: "center", gap: 6 },
  bottom: { position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row", alignItems: "center", gap: 6 },
  message: { gap: 14, paddingHorizontal: "8%" },
  text: { textAlign: "center", maxWidth: 460 },
  end: { backgroundColor: "rgba(0,0,0,0.8)" },
  actions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 10 },
  ideas: { flexDirection: "row", gap: 10, marginTop: 8 },
  card: { position: "absolute", gap: 8, padding: 14, borderRadius: 8, backgroundColor: "rgba(24,24,24,0.95)" },
  dim: { backgroundColor: "rgba(0,0,0,0.35)" },
});
