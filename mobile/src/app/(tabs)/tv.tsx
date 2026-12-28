import { browseRows, featured } from "#web/core/catalog";
import { useStore } from "@/components/hooks";
import { RowsPage } from "@/screens/RowsPage";

export default function Shows() {
  const rows = useStore(() => browseRows("tv"));
  return <RowsPage title="TV Shows" hero={featured("tv", null)[0] ?? null} rows={rows} />;
}
