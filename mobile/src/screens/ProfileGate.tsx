import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { profiles, selectProfile } from "#web/core/store";
import { useStore } from "@/components/hooks";
import { Gel, T } from "@/components/ui";
import { color, PAD } from "@/theme";

export function ProfileGate({ onDone }: { onDone?: () => void }) {
  const all = useStore(profiles);
  const { top, bottom } = useSafeAreaInsets();
  return (
    <ScrollView style={styles.page} contentContainerStyle={[styles.content, { paddingTop: top + PAD, paddingBottom: bottom + PAD }]}>
      <T kind="title">Who’s watching?</T>
      <View style={styles.tiles}>
        {all.map((profile) => (
          <Pressable
            key={profile.id} accessibilityRole="button" accessibilityLabel={profile.name}
            onPress={() => { selectProfile(profile.id); onDone?.(); }}
            style={({ pressed }) => [styles.tile, pressed && { opacity: 0.7 }]}
          >
            <Gel profile={profile} size={112} />
            <T kind="label" numberOfLines={1}>{profile.name}</T>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.black },
  content: { flexGrow: 1, alignItems: "center", justifyContent: "center", gap: 28, padding: PAD },
  tiles: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 22, maxWidth: 420 },
  tile: { alignItems: "center", gap: 10, width: 112 },
});
