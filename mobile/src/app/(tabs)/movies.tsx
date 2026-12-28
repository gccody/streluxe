import { browseRows, featured } from "#web/core/catalog";
import { useStore } from "@/components/hooks";
import { RowsPage } from "@/screens/RowsPage";

export default function Movies() {
  const rows = useStore(() => browseRows("movie"));
  return <RowsPage title="Movies" hero={featured("movie", null)[0] ?? null} rows={rows} />;
}
