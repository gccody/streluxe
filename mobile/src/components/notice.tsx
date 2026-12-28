import { useEffect, useState } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { onSyncWarning } from "@/core/platform";
import { color, PAD, RADIUS } from "@/theme";
import { Button, T } from "./ui";

interface Message { text: string; action?: { label: string; run: () => void } }
let show: (message: Message) => void = () => {};

/** Show a short message, if need be with something to do about it. */
export function tell(text: string, action?: Message["action"]): void {
  show({ text, action });
}
onSyncWarning((text) => tell(text));

export function Notice() {
  const [message, setMessage] = useState<Message | null>(null);
  const { bottom, left, right } = useSafeAreaInsets();
  useEffect(() => {
    show = (next) => {
      setMessage(next);
      AccessibilityInfo.announceForAccessibility(next.text);
    };
    return () => { show = () => {}; };
  }, []);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), message.action ? 6000 : 4000);
    return () => clearTimeout(timer);
  }, [message]);
  if (!message) return null;
  return (
    <View pointerEvents="box-none" style={[styles.place, { bottom: bottom + 72, paddingLeft: left + PAD, paddingRight: right + PAD }]}>
      <View style={styles.box}>
        <T tint={color.white} style={styles.text}>{message.text}</T>
        {message.action && (
          <Button small label={message.action.label} onPress={() => { message.action?.run(); setMessage(null); }} />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  place: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  box: {
    flexDirection: "row", alignItems: "center", gap: 12, maxWidth: 520, paddingLeft: 16, paddingRight: 8, paddingVertical: 8, minHeight: 48,
    borderRadius: RADIUS * 2, backgroundColor: "#333",
  },
  text: { flexShrink: 1 },
});
