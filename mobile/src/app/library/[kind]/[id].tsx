import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { LibraryPage } from "#shared/types";
import { getJson } from "#web/core/api";
import { remember } from "#web/core/catalog";
import { Grid } from "@/components/cards";
import { BackBar } from "@/components/page";
import { Empty, Loading, T } from "@/components/ui";
import { color, PAD } from "@/theme";

/** Everything someone made, or every film of a series. */
export default function Library() {
  const { kind, id } = useLocalSearchParams<{ kind: string; id: string }>();
  const { bottom } = useSafeAreaInsets();
  const [page, setPage] = useState<LibraryPage | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    getJson<LibraryPage>(`/api/${kind === "person" ? "person" : "collection"}/${Number(id)}`, abort.signal)
      .then((data) => { remember(data.items); setPage(data); })
      .catch(() => { if (!abort.signal.aborted) setFailed(true); });
    return () => abort.abort();
  }, [kind, id]);
  return (
    <View style={styles.page}>
      <BackBar title={page?.name} />
      {failed ? <Empty title="Couldn’t load this page" text="Try again in a moment." /> : !page ? <Loading /> : (
        <Grid
          items={page.items} bottom={bottom}
          header={page.description ? (
            <T numberOfLines={open ? undefined : 4} onPress={() => setOpen(!open)} style={styles.text}>{page.description}</T>
          ) : undefined}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: color.black }, text: { padding: PAD } });
