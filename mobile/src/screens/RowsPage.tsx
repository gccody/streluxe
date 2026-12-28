import { HomeTools } from "@/components/personal";
import { useState } from "react";
import { FlatList, Platform, RefreshControl, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { TitleSummary } from "#shared/types";
import { fetchHome } from "#web/core/api";
import { setHome, type PageRow } from "#web/core/catalog";
import { Row } from "@/components/cards";
import { Hero } from "@/components/hero";
import { tell } from "@/components/notice";
import { TopBar } from "@/components/page";
import { Empty } from "@/components/ui";
import { color } from "@/theme";

/** A featured title over rows of others: Home, Movies and TV. */
export function RowsPage({ title, hero, rows }: { title?: string; hero: TitleSummary | null; rows: PageRow[] }) {
  const [busy, setBusy] = useState(false);
  const { bottom } = useSafeAreaInsets();
  const [, setTurn] = useState(0);
  async function refresh() {
    setBusy(true);
    try {
      setHome(await fetchHome());
      setTurn((turn) => turn + 1);
    } catch {
      tell("The catalog couldn’t be refreshed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={styles.page}>
      <FlatList
        contentContainerStyle={Platform.OS === "ios" && { paddingBottom: bottom }}
        data={rows} keyExtractor={(row) => row.id} renderItem={({ item }) => <Row row={item} />}
        ListHeaderComponent={<>{hero ? <Hero item={hero} /> : <View style={styles.space} />}{!title && <HomeTools/>}</>}
        ListEmptyComponent={<Empty title="Nothing here yet" text="The catalog is empty at the moment. Pull down to try again." />}
        initialNumToRender={3} windowSize={7}
        refreshControl={<RefreshControl refreshing={busy} onRefresh={refresh} tintColor={color.white} progressViewOffset={60} />}
      />
      <TopBar title={title} over />
    </View>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: color.black }, space: { height: 110 } });
