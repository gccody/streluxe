import { useEffect, useState } from "react";
import { Alert, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { TitleSummary } from "#shared/types";
import { syncNow } from "#web/core/account";
import { customizeRow, homeRows, surprise } from "#web/core/catalog";
import { followed, releases, type Release } from "#web/core/notices";
import {
  collections,
  continueWatching,
  deleteList,
  dismissEpisode,
  nameList,
  preferences,
  toggleCollection,
} from "#web/core/store";
import { paths } from "./cards";
import { useStore } from "./hooks";
import { Button, Chip, T } from "./ui";
import { tell } from "./notice";
import { PAD } from "@/theme";

export function Lists({
  item,
  selected,
  select,
}: {
  item?: TitleSummary;
  selected?: string;
  select?: (id: string) => void;
}) {
  const lists = useStore(collections);
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {!item && <Chip label="My List" active={!selected} onPress={() => select?.("")} />}
        {Object.entries(lists).map(([id, list]) => (
          <Chip
            key={id}
            label={list.name}
            active={
              item ? list.items.some((t) => t.id === item.id && t.mediaType === item.mediaType) : selected === id
            }
            onPress={() => (item ? toggleCollection(id, item) : select?.(id))}
          />
        ))}
        <Button small label={open ? "Cancel" : "+ New list"} onPress={() => setOpen(!open)} />
        {!!selected && (
          <Button
            small
            label="Delete list"
            onPress={() =>
              Alert.alert("Delete this list?", undefined, [
                { text: "Cancel" },
                {
                  text: "Delete",
                  style: "destructive",
                  onPress: () => {
                    deleteList(selected);
                    select?.("");
                  },
                },
              ])
            }
          />
        )}
      </View>
      {open && (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <TextInput
            autoFocus
            style={{ flex: 1, color: "white", padding: 10, backgroundColor: "#242424" }}
            maxLength={40}
            accessibilityLabel="List name"
            value={name}
            onChangeText={setName}
          />
          <Button
            small
            label="Create"
            onPress={() => {
              const id = nameList(name);
              if (!id) return;
              if (item) toggleCollection(id, item);
              select?.(id);
              setName("");
              setOpen(false);
            }}
          />
        </View>
      )}
    </View>
  );
}

export function Arrange() {
  const [open, setOpen] = useState(false);
  const rows = useStore(() => homeRows(true));
  const hidden = preferences().hiddenRows ?? [];
  return (
    <View style={{ gap: 12 }}>
      <Button label={open ? "Done" : "Customize Home"} onPress={() => setOpen(!open)} />
      {open &&
        rows.map((r, i) => (
          <View key={r.id} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <T style={{ flex: 1 }}>{r.title}</T>
            <Button small disabled={!i} label="↑" onPress={() => customizeRow(r.id, "up")} />
            <Button small disabled={i === rows.length - 1} label="↓" onPress={() => customizeRow(r.id, "down")} />
            <Button
              small
              label={hidden.includes(r.id) ? "Show" : "Hide"}
              onPress={() => customizeRow(r.id, "toggle")}
            />
          </View>
        ))}
    </View>
  );
}

export function HomeTools() {
  const router = useRouter();
  const ids = useStore(followed);
  // The tab bar is at the side on some phones.
  const { left, right } = useSafeAreaInsets();
  const [alerts, setAlerts] = useState<Release[]>([]);
  useEffect(() => {
    let stopped = false;
    void releases(ids, () => stopped).then((list) => {
      if (!stopped) setAlerts(list);
    });
    return () => {
      stopped = true;
    };
  }, [ids]);
  return (
    <View style={{ gap: 8, paddingVertical: 16, paddingLeft: left + PAD, paddingRight: right + PAD }}>
      <Button
        label="Play something"
        small
        onPress={() => {
          const item = surprise();
          if (item) router.push(paths.watch(item));
          else tell("Nothing new to play yet.");
        }}
      />
      <Button
        small
        label="Resume from another device"
        onPress={async () => {
          try {
            await syncNow();
            const last = continueWatching()[0];
            if (last) router.push(paths.watch(last.item, last.season, last.episode));
            else tell("Nothing to resume yet.");
          } catch {
            tell("Couldn’t check other devices.");
          }
        }}
      />
      {alerts.map((a) => (
        <View key={a.id} style={{ gap: 4 }}>
          <Button
            small
            label={"New episode · " + a.title + " · " + a.code}
            onPress={() => router.push(paths.watch({ mediaType: "tv", id: a.id }, a.season, a.episode))}
          />
          <Button
            small
            label="Dismiss"
            onPress={() => {
              dismissEpisode(a.id, a.code);
              setAlerts(alerts.filter((r) => r !== a));
            }}
          />
        </View>
      ))}
    </View>
  );
}
