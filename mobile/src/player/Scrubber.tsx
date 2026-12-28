import { useMemo, useRef, useState } from "react";
import { PanResponder, StyleSheet, View } from "react-native";
import { clock, spokenTime } from "#web/player/progress";
import { T } from "@/components/ui";
import { color } from "@/theme";

interface Props {
  position: number;
  duration: number;
  buffered: number;
  onSeek: (seconds: number) => void;
  /** The finger is on it: keep the controls up. */
  onHold: (holding: boolean) => void;
}

/** Where we are in the film. Nothing moves until the finger lets go. */
export function Scrubber({ position, duration, buffered, onSeek, onHold }: Props) {
  const [held, setHeld] = useState<number | null>(null);
  const width = useRef(1);
  const latest = useRef({ duration, onSeek, onHold, from: 0, at: 0 });
  Object.assign(latest.current, { duration, onSeek, onHold });
  const responder = useMemo(() => {
    const move = (x: number) => {
      const state = latest.current;
      state.at = Math.min(1, Math.max(0, x / width.current)) * state.duration;
      setHeld(state.at);
    };
    const release = (seek: boolean) => {
      setHeld(null);
      latest.current.onHold(false);
      if (seek) latest.current.onSeek(latest.current.at);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => latest.current.duration > 0,
      onMoveShouldSetPanResponder: () => latest.current.duration > 0,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => {
        latest.current.from = event.nativeEvent.locationX;
        latest.current.onHold(true);
        move(latest.current.from);
      },
      onPanResponderMove: (_, gesture) => move(latest.current.from + gesture.dx),
      onPanResponderRelease: () => release(true),
      onPanResponderTerminate: () => release(false),
    });
  }, []);
  const at = held ?? position;
  const share = (value: number): `${number}%` => `${duration > 0 ? Math.min(100, Math.max(0, (value / duration) * 100)) : 0}%`;
  return (
    <View style={styles.line}>
      <View
        {...responder.panHandlers}
        accessible accessibilityRole="adjustable" accessibilityLabel="Position"
        accessibilityValue={{ text: `${spokenTime(at)} of ${spokenTime(duration)}` }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={({ nativeEvent }) => onSeek(position + (nativeEvent.actionName === "increment" ? 10 : -10))}
        onLayout={({ nativeEvent }) => { width.current = nativeEvent.layout.width || 1; }}
        style={styles.touch}
      >
        <View pointerEvents="none" style={styles.track}>
          <View style={[styles.fill, styles.buffered, { width: share(Math.max(buffered, at)) }]} />
          <View style={[styles.fill, styles.played, { width: share(at) }]} />
        </View>
        <View pointerEvents="none" style={[styles.knob, held !== null && styles.knobHeld, { left: share(at) }]} />
        {held !== null && (
          <View pointerEvents="none" style={[styles.bubble, { left: share(at) }]}><T kind="label" style={styles.time}>{clock(at)}</T></View>
        )}
      </View>
      <T kind="small" tint={color.white} style={styles.left}>{duration > 0 ? `-${clock(duration - at)}` : clock(at)}</T>
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", gap: 14 },
  touch: { flex: 1, height: 44, justifyContent: "center" },
  track: { height: 4, borderRadius: 2, overflow: "hidden", backgroundColor: "rgba(255,255,255,0.25)" },
  fill: { position: "absolute", left: 0, top: 0, bottom: 0 },
  buffered: { backgroundColor: "rgba(255,255,255,0.35)" },
  played: { backgroundColor: color.red },
  knob: { position: "absolute", width: 14, height: 14, marginLeft: -7, borderRadius: 7, backgroundColor: color.red },
  knobHeld: { transform: [{ scale: 1.5 }] },
  bubble: { position: "absolute", bottom: 40, width: 90, marginLeft: -45, alignItems: "center" },
  time: { fontVariant: ["tabular-nums"], textShadowColor: color.black, textShadowRadius: 6 },
  left: { minWidth: 62, textAlign: "right", fontVariant: ["tabular-nums"] },
});
