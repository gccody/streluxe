import { useState } from "react";
import { currentHome, homeRows } from "#web/core/catalog";
import { useStore } from "@/components/hooks";
import { RowsPage } from "@/screens/RowsPage";

export default function Home() {
  const rows = useStore(homeRows);
  // A different title each time the app starts.
  const [turn] = useState(() => Math.random());
  const heroes = currentHome()?.hero ?? [];
  return <RowsPage hero={heroes[Math.floor(turn * heroes.length)] ?? null} rows={rows} />;
}
