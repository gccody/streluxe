import { useEffect, useState } from "react";
import type { LibraryPage, TitleDetail } from "../../shared/types";
import { fetchTitle, getJson } from "../core/api";
import { remember } from "../core/catalog";
import { readList, readHistory } from "../core/store";
import { titlePath } from "../core/router";
import { Grid, GridSkeleton } from "../components/Cards";
import { Empty, PageHead } from "../components/Page";

export function Library({ kind, id }: { kind: "collection" | "person"; id: number }) {
  const [page, setPage] = useState<LibraryPage>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    getJson<LibraryPage>(`/api/${kind}/${id}`, abort.signal).then(data => {
      remember(data.items);
      setPage(data);
      document.title = data.name + " - Streluxe";
    }).catch(() => { if (!abort.signal.aborted) setError(true); });
    return () => abort.abort();
  }, [kind,id]);
  if (error) return <Empty title="Couldn’t load this page" text="Try reloading in a moment." />;
  if (!page) return <GridSkeleton />;
  return <>
    <PageHead title={page.name} sub={kind === "collection" ? "In release order" : "Filmography · Newest first"} />
    {page.description && <details className="bio"><summary>{kind === "person" ? "Biography" : "About this collection"}</summary><p>{page.description}</p></details>}
    <Grid items={page.items} />
  </>;
}

export function Upcoming() {
  const ids = [...new Set([...readList(), ...Object.values(readHistory()).map(r => r.item)]
    .filter(t => t.mediaType === "tv").map(t => t.id))].join(",");
  const [shows,setShows] = useState<TitleDetail[]>([]);
  const [busy,setBusy] = useState(true);
  const [failed,setFailed] = useState(false);
  useEffect(() => {
    let stopped = false;
    const queue = ids ? ids.split(",").map(Number) : [];
    setShows([]);
    setBusy(true);
    setFailed(false);
    async function load() {
      while (!stopped && queue.length) {
        try {
          const show = await fetchTitle("tv", queue.shift()!);
          if (!stopped && show.nextAir && new Date(show.nextAir.date + "T23:59:59").getTime() >= Date.now()) {
            setShows(list => [...list, show].sort((a,b) => a.nextAir!.date.localeCompare(b.nextAir!.date)));
          }
        } catch { if (!stopped) setFailed(true); }
      }
    }
    void Promise.all([load(), load(), load()]).then(() => { if (!stopped) setBusy(false); });
    return () => { stopped = true; };
  }, [ids]);
  return <section className="schedule">
    <p>Shows from My List and your watch history, in air date order.</p>
    {shows.map(show => {
      const next = show.nextAir!;
      return <a key={show.id} href={titlePath(show)}>
        <time dateTime={next.date}>{new Date(next.date + "T12:00:00").toLocaleDateString(undefined,{ month:"short", day:"numeric", year:"numeric" })}</time>
        <span><strong>{show.title}</strong><br/>S{next.season} E{next.episode} {next.name}</span>
      </a>;
    })}
    {busy && <p role="status">Checking air dates…</p>}
    {failed && <p role="alert">Some air dates couldn’t be loaded.</p>}
    {!busy && !shows.length && <Empty title="No upcoming dates yet" text="Save a series to My List to follow its schedule." />}
  </section>;
}
