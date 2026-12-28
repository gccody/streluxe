import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, ScrollView, StyleSheet, Switch, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { signOut, viewer } from "#web/core/account";
import { plural } from "#web/components/ui";
import {
  activeProfile, clearData, preferences, profiles, readHistory, readList, readRatings, recentSearches, setPreferences, SUBTITLE_SIZES,
} from "#web/core/store";
import { useStore } from "@/components/hooks";
import { BackBar } from "@/components/page";
import { Button, Chip, Gel, T } from "@/components/ui";
import { session } from "@/core/session";
import { color, PAD } from "@/theme";

function Setting({ title, text, children }: { title: string; text?: string; children: React.ReactNode }) {
  return (
    <View style={styles.setting}>
      <View style={styles.flex}><T kind="label">{title}</T>{text && <T kind="small">{text}</T>}</View>
      {children}
    </View>
  );
}

function Toggle({ title, text, name }: { title: string; text: string; name: "autoplayNext" | "bestQuality" }) {
  const value = useStore(preferences)[name];
  return (
    <Setting title={title} text={text}>
      <Switch
        accessibilityLabel={title} value={value} onValueChange={(next) => setPreferences({ [name]: next })}
        trackColor={{ true: color.red, false: "#555" }} thumbColor={color.white}
      />
    </Setting>
  );
}

function Clear({ title, count, kind, noun = "title", nouns }: {
  title: string; count: number; kind: Parameters<typeof clearData>[0]; noun?: string; nouns?: string;
}) {
  return (
    <Setting title={title} text={count ? plural(count, noun, nouns) : "Nothing saved"}>
      <Button
        small label="Clear" disabled={!count}
        onPress={() => Alert.alert(`Clear ${title.toLowerCase()}?`, "This can’t be undone, and applies on all your devices.", [
          { text: "Cancel", style: "cancel" }, { text: "Clear", style: "destructive", onPress: () => clearData(kind) },
        ])}
      />
    </Setting>
  );
}

export default function Settings() {
  const router = useRouter();
  const { bottom } = useSafeAreaInsets();
  const { subtitleSize } = useStore(preferences);
  const profile = useStore(activeProfile);
  const several = useStore(() => profiles().length > 1);
  const counts = useStore(() => ({
    history: Object.keys(readHistory()).length, ratings: Object.keys(readRatings()).length, list: readList().length, searches: recentSearches().length,
  }));
  const [leaving, setLeaving] = useState(false);
  return (
    <View style={styles.page}>
      <BackBar title="Settings" />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 32 }]}>
        <View style={styles.who}>
          <Gel profile={profile} size={56} />
          <View style={styles.flex}>
            <T kind="heading">{profile.name}</T>
            <T kind="small" numberOfLines={1}>{viewer?.name} · {session()?.server.replace(/^https?:\/\//, "")}</T>
          </View>
          {several && <Button small label="Switch" onPress={() => router.push("/profiles")} />}
        </View>
        <View style={styles.group}>
          <T kind="heading">Playback</T>
          <Toggle name="autoplayNext" title="Play the next episode" text="Goes on by itself when an episode ends." />
          <Toggle name="bestQuality" title="Prefer highest quality" text="Waits for all sources and tries the highest resolution first. Uses more data." />
          <Setting title="Subtitle size">
            <View style={styles.chips}>
              {SUBTITLE_SIZES.map((size) => (
                <Chip key={size} label={size[0]!.toUpperCase() + size.slice(1)} active={size === subtitleSize} onPress={() => setPreferences({ subtitleSize: size })} />
              ))}
            </View>
          </Setting>
        </View>
        <View style={styles.group}>
          <T kind="heading">Your data</T>
          <Clear title="Watch history" count={counts.history} kind="progress" />
          <Clear title="Ratings" count={counts.ratings} kind="ratings" />
          <Clear title="My List" count={counts.list} kind="my-list" />
          <Clear title="Recent searches" count={counts.searches} kind="searches" noun="search" nouns="searches" />
        </View>
        <T kind="small">Profiles and members are managed on the website.</T>
        <Button
          label="Sign out" busy={leaving}
          onPress={() => { setLeaving(true); void signOut().finally(() => setLeaving(false)); }}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.black },
  flex: { flex: 1 },
  content: { padding: PAD, gap: 30, maxWidth: 640, width: "100%", alignSelf: "center" },
  who: { flexDirection: "row", alignItems: "center", gap: 14 },
  group: { gap: 4 },
  setting: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 64, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: color.line },
  chips: { flexDirection: "row", gap: 6 },
});
