import { useEffect, useState } from "react";
import { getJson } from "../core/api";
import type { TitleSummary } from "../../shared/types";
import { allTitles, genresOf, sortTitles, genreIndex, genreMatch, genreTitle, ofType, similarTo, topTen } from "../core/catalog";
import { searchPath, type TypeFilter } from "../core/router";
import { recentSearches } from "../core/store";
import { plural } from "../components/ui";
import { Grid, GridSkeleton, keyOf } from "../components/Cards";
import { Chip, Empty, PageHead, Retry, typeChips } from "../components/Page";
import { Icon } from "../components/Title";

export interface SearchState {
  people?: { name: string; id: number }[];
  query: string;
  results: TitleSummary[];
  loading: boolean;
  error: string | null;
  notice: string | null;
}

function Trending({ loading = false }: { loading?: boolean }) {
  const items = topTen();
  if (!items.length) return loading ? <GridSkeleton /> : null;
  return (
    <>
      <h2 className="grid-title">Trending now</h2>
      <Grid items={items} badge={false} />
    </>
  );
}
function SearchStart({ loading }: { loading: boolean }) {
  const recent = recentSearches();
  const genres = genreIndex();
  return (
    <>

      {recent.length > 0 && (
        <section className="search-section">
          <div className="grid-head">
            <h2>Recent searches</h2>
            <button className="text-link" type="button" data-action="clear-searches">
              Clear
            </button>
          </div>
          <ul className="recent">
            {recent.map((query) => (
              <li key={query}>
                <a href={searchPath(query)}>
                  <Icon name="recent" />
                  <span>{query}</span>
                </a>
                <button
                  className="mini-btn"
                  type="button"
                  data-action="forget-search"
                  data-query={query}
                  aria-label={"Remove " + query}
                >
                  <Icon name="close" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {genres.length > 0 && (
        <section className="search-section">
          <div className="grid-head">
            <h2>Genres</h2>
          </div>
          <nav className="chips" aria-label="Genres">
            {genres.map(({ name, href }) => (
              <Chip key={href} href={href}>
                {name}
              </Chip>
            ))}
          </nav>
        </section>
      )}
      <Trending loading={loading} />
    </>
  );
}

export function Search({
  state,
  filter,
  catalogLoading,
}: {
  state: SearchState;
  filter: TypeFilter;
  catalogLoading: boolean;
}) {
  const { query, results, loading, error } = state;
  const genre = genreMatch(query);
  const available = !query ? allTitles() : genre ? [...new Map([...genre.items,...results].map(t => [keyOf(t),t])).values()] : results;
  const [filters, set] = useState<Record<string,string>>({});
  const [lengths, setLengths] = useState<Record<string,number>>({});
  const active = Object.values(filters).some(Boolean);
  const pool = ofType(available,filter).filter(t =>
    (!filters.year || t.year === filters.year) && (!filters.genre || t.genres.includes(filters.genre)) &&
    (!filters.language || t.language === filters.language) && t.voteAverage >= Number(filters.rating || 0));
  const lookup = filters.runtime && !loading ? pool.map(t => t.mediaType + "/" + t.id).join(",") : "";
  useEffect(() => {
    if (!lookup) return;
    const controller = new AbortController();
    const queue = lookup.split(",").filter(k => lengths[k] === undefined);
    async function read() {
      while (queue.length && !controller.signal.aborted) {
        const id = queue.shift()!;
        const runtime = await getJson<number>("/api/runtime/" + id,controller.signal).catch(() => 0);
        if (!controller.signal.aborted) setLengths(old => ({...old,[id]:runtime}));
      }
    }
    void Promise.all([read(),read(),read()]);
    return () => controller.abort();
  },[lookup]);
  const checking = lookup && pool.some(t => lengths[t.mediaType + "/" + t.id] === undefined);
  const shown = sortTitles(pool.filter(t => {
    if (!filters.runtime) return true;
    const min = lengths[t.mediaType + "/" + t.id] ?? 0;
    return min > 0 && (filters.runtime === "short" ? min < 90 : filters.runtime === "long" ? min >= 120 : min >= 90 && min < 120);
  }), filters.sort === "rating" || filters.sort === "newest" || filters.sort === "az" ? filters.sort : "suggested");
  const status = loading ? "Searching…" : checking ? "Checking runtimes…" : error ? "" :
    !query && !active ? "Find films, shows and people." : plural(shown.length, "result");
  const options = (values: string[]) => Object.fromEntries(values.map(value => [value,value]));
  const languages = new Intl.DisplayNames(["en"], {type:"language"});
  function select(name: string,label: string,values: Record<string,string>) {
    return <label>{label}<select aria-label={label} value={filters[name] ?? ""} onChange={event => set({...filters,[name]:event.target.value})}>
      <option value="">{name === "sort" ? "Suggested" : "Any"}</option>
      {Object.entries(values).map(([value,text]) => <option key={value} value={value}>{text}</option>)}
    </select></label>;
  }
  const head = <>
    <PageHead title={query ? `“${query}”` : "Search"} sub={status}>
      {typeChips(available, filter, (type) => searchPath(query, type))}
    </PageHead>
    <div className="filters">
      {select("genre","Genre",options(genresOf(available)))}
      {select("year","Year",options(available.flatMap(t => t.year ? [t.year] : [])))}
      {select("rating","Rating",{"6":"6+","7":"7+","8":"8+","9":"9+"})}
      {select("language","Original language",Object.fromEntries(available.flatMap(t => t.language && /^[a-z]{2}$/.test(t.language) ? [[t.language,languages.of(t.language) ?? t.language]] : [])))}
      {select("runtime","Runtime",{short:"Under 90 min",medium:"90–119 min",long:"120+ min"})}
      {select("sort","Sort by",{rating:"Highest rated",newest:"Newest",az:"A to Z"})}
      {active && <button className="text-link" onClick={() => set({})}>Reset filters</button>}
    </div>
    {!active && !loading && !!state.people?.length && <nav className="people" aria-label="People">
      {state.people.map(p => <Chip key={p.id} href={`/person/${p.id}`}>{p.name}</Chip>)}
    </nav>}
  </>;
  if (!query && !active && filter === "all") return <>{head}<SearchStart loading={catalogLoading} /></>;
  if (error)
    return (
      <>
        {head}
        <Retry title="Search didn’t go through" text={error} action="retry-search" />
      </>
    );
  if (active || !query || genre && filter !== "all") return <>{head}
    {shown.length ? <Grid items={shown} /> : loading || checking ? <GridSkeleton /> :
      <Empty title="No matches" text="Try fewer filters. Runtime filters exclude titles with unknown lengths." />}</>;
  if (genre)
    return (
      <>
        {head}
        <section className="search-section">
          <div className="grid-head">
            <h2>{genreTitle(genre.genre)} in the catalog</h2>
            <span>{plural(genre.items.length, "title")}</span>
          </div>
          <Grid items={genre.items} />
        </section>
        {results.length > 0 && (
          <>
            <h2 className="grid-title">Titles with “{query}”</h2>
            <div className={loading ? "is-stale" : ""}>
              <Grid items={results} />
            </div>
          </>
        )}
      </>
    );
  if (loading && !results.length)
    return (
      <>
        {head}
        <GridSkeleton />
      </>
    );
  if (!shown.length && state.people?.length) return head;
  if (!shown.length)
    return (
      <>
        {head}
        <Empty
          title={`Nothing called “${query}”`}
          text="Check the spelling, or try part of the title."
        />
        <Trending />
      </>
    );
  const seen = new Set(results.map(keyOf));
  const related = loading ? [] : similarTo(results[0]!, 14).filter((item) => !seen.has(keyOf(item)));
  return (
    <>
      {head}
      <div className={loading ? "is-stale" : ""}>
        <Grid items={shown} />
      </div>
      {related.length > 5 && (
        <>
          <h2 className="grid-title">More like {results[0]!.title}</h2>
          <Grid items={related} />
        </>
      )}
    </>
  );
}
