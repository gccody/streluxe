import { useLocalSearchParams } from "expo-router";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { findRow } from "#web/core/catalog";
import { Grid } from "@/components/cards";
import { useStore } from "@/components/hooks";
import { BackBar } from "@/components/page";
import { Empty } from "@/components/ui";
import { color } from "@/theme";

export default function Browse() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { bottom } = useSafeAreaInsets();
  const row = useStore(() => findRow(id));
  return (
    <View style={styles.page}>
      <BackBar title={row?.title ?? "Browse"} />
      <Grid items={row?.items ?? []} bottom={bottom} empty={<Empty title="Nothing here" text="This row isn’t in the catalog any more." />} />
    </View>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: color.black } });
