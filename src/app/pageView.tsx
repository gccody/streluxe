import { Library } from "../pages/Discovery";
import type { AppProps } from "./App";
import type { Page } from "../core/router";
import { allTitles, browseRows, currentHome, featured, findRow, homeRows, ofType } from "../core/catalog";
import { GridSkeleton, RowsSkeleton } from "../components/Cards";
import { Empty, PageHead, Retry, typeNames } from "../components/Page";
import { BrowseGrid, Feed, MyList, NotFound, RowPage, Rows, Subhead } from "../pages/Catalog";
import { Search, type SearchState } from "../pages/Search";
import { Profiles, Settings } from "../pages/Profiles";

interface State {
  managing: boolean;
  homeError: string | null;
  homeLoading: boolean;
  search: SearchState;
}

function catalogState(title: string, error: string | null) {
  return (
    <>
      <PageHead title={title} />
      {error ? (
        <Retry title="Couldn’t load the catalog" text={error} action="retry-home" />
      ) : (
        <GridSkeleton />
      )}
    </>
  );
}

/** Resolve all regions together so history and focus restoration see one committed page. */
export function pageView(current: Page, { managing, homeError, homeLoading, search }: State): AppProps {
  const home = currentHome();
  const grid = { layout: "grid" as const };
  switch (current.name) {
    case "library":
      return { ...grid, children: <Library key={current.kind + current.id} {...current} /> };
    case "profiles":
      return { ...grid, children: <Profiles managing={managing} /> };
    case "home":
    case "browse": {
      const isHome = current.name === "home";
      const title = isHome ? "Home" : typeNames[current.mediaType];
      if (!home && homeError) return { ...grid, children: catalogState(title, homeError) };
      const items = isHome ? [] : ofType(allTitles(), current.mediaType);
      const subhead = isHome ? null : <Subhead {...current} items={items} />;
      const suggested = isHome || (!current.genre && current.sort === "suggested");
      if (!home)
        return {
          subhead,
          featured: [],
          layout: suggested ? "rows" : "grid",
          children: suggested ? <RowsSkeleton /> : <GridSkeleton />,
        };
      const titles = isHome ? home.hero : featured(current.mediaType, current.genre);
      const header = { subhead, featured: titles.length ? titles : null };
      const rows = isHome ? homeRows() : suggested ? browseRows(current.mediaType) : [];
      if (!rows.length && !(isHome && homeRows(true).length))
        return {
          ...grid,
          ...header,
          children: isHome ? (
            <>
              <PageHead title="Home" />
              <Empty title="The catalog is empty" text="There’s nothing to show yet. Check back soon." />
            </>
          ) : (
            <BrowseGrid {...current} items={items} />
          ),
        };
      const notice =
        home.notice ||
        (home.source === "demo"
          ? "Demo catalog: add a free TMDB API key (TMDB_READ_TOKEN or TMDB_API_KEY) to load live titles, posters, metadata and watch providers."
          : null);
      return {
        ...header,
        layout: isHome && !titles.length ? "bare" : "rows",
        children: <Rows rows={rows} home={isHome} notice={notice} />,
      };
    }
    case "new":
      return {
        ...grid,
        children: home ? <Feed tab={current.tab} /> : catalogState("New & Popular", homeError),
      };
    case "row": {
      const row = findRow(current.id);
      if (row || homeLoading) return { ...grid, children: <RowPage row={row ?? undefined} /> };
      return { ...grid, children: homeError ? catalogState("Titles", homeError) : <NotFound /> };
    }
    case "my-list": {
      const popular = home?.rows.find((row) => !row.ranked && row.items.length)?.items ?? [];
      return {
        ...grid,
        children: <MyList {...current} suggestions={homeLoading ? null : popular.slice(0, 12)} />,
      };
    }
    case "search":
      return {
        ...grid,
        children: <Search key={search.query} state={search} filter={current.filter} catalogLoading={homeLoading} />,
      };
    case "settings":
      return { ...grid, children: <Settings /> };
    case "not-found":
      return { ...grid, children: <NotFound /> };
  }
}
