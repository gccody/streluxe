import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { ofType } from "#web/core/catalog";
import type { TypeFilter } from "#web/core/router";
import { Lists } from "@/components/personal";
import { collections, readList } from "#web/core/store";
import { Grid } from "@/components/cards";
import { useStore } from "@/components/hooks";
import { TopBar } from "@/components/page";
import { Chip, Empty } from "@/components/ui";
import { color, PAD } from "@/theme";

const filters: [TypeFilter, string][] = [["all", "All"], ["movie", "Movies"], ["tv", "TV Shows"]];

export default function MyList() {
  const [selected,select] = useState("");
  const list = useStore(()=>collections()[selected]?.items ?? readList());
  const [filter, setFilter] = useState<TypeFilter>("all");
  return (
    <View style={styles.page}>
      <TopBar title="My List" />
      <Grid
        items={ofType(list, filter)}
        header={(
          <View style={styles.filters}>
            <Lists selected={selected} select={select}/>
            {filters.map(([id, label]) => <Chip key={id} label={label} active={id === filter} onPress={() => setFilter(id)} />)}
          </View>
        )}
        empty={list.length
          ? <Empty title="None of these" text="Your list has only the other kind." />
          : <Empty title="Your list is empty" text="Tap + on a title to keep it here, on all your devices." />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.black },
  filters: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: PAD, paddingVertical: 8 },
});
