import { useState } from "react";
import { unlock, viewer } from "#web/core/account";
import { Alert, TextInput, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { profiles, selectProfile } from "#web/core/store";
import { useStore } from "@/components/hooks";
import { Gel, T } from "@/components/ui";
import { color, PAD } from "@/theme";

export function ProfileGate({ onDone }: { onDone?: () => void }) {
  const [pin,setPin]=useState("");
  const all = useStore(profiles);
  const { top, bottom, left, right } = useSafeAreaInsets();
  return (
    <ScrollView
      style={[styles.page, { marginLeft: left, marginRight: right }]}
      contentContainerStyle={[styles.content, { paddingTop: top + PAD, paddingBottom: bottom + PAD }]}
    >
      <T kind="title">Who’s watching?</T>
      {viewer?.kids && <TextInput secureTextEntry keyboardType="number-pad" maxLength={8} placeholder="Parent PIN for adult profiles"
        placeholderTextColor="#aaa" value={pin} onChangeText={setPin} style={{color:"white",padding:12,backgroundColor:"#222"}}/>}
      <View style={styles.tiles}>
        {all.map((profile) => (
          <Pressable
            key={profile.id} accessibilityRole="button" accessibilityLabel={profile.name}
            onPress={async () => {
              try { await unlock(profile.id,pin); selectProfile(profile.id); onDone?.(); }
              catch (e) { setPin(""); Alert.alert((e as Error).message); }
            }}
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
