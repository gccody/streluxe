import type { TitleSummary } from "../../shared/types";
import { genreIndex, genreMatch, genreTitle, ofType, similarTo, topTen } from "../core/catalog";
import { searchPath, type TypeFilter } from "../core/router";
import { recentSearches } from "../core/store";
import { plural } from "../components/ui";
import { Grid, GridSkeleton, keyOf } from "../components/Cards";
import { Chip, Empty, PageHead, Retry, typeChips } from "../components/Page";
import { Icon } from "../components/Title";

export interface SearchState {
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
      <PageHead title="Search" sub="Find films and TV shows by title or genre." />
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
  if (!query) return <SearchStart loading={catalogLoading} />;
  const status = loading ? "Searching…" : error ? "" : plural(results.length, "result");
  const head = (
    <PageHead title={`“${query}”`} sub={status}>
      {typeChips(results, filter, (type) => searchPath(query, type))}
    </PageHead>
  );
  if (error)
    return (
      <>
        {head}
        <Retry title="Search didn’t go through" text={error} action="retry-search" />
      </>
    );
  const genre = genreMatch(query);
  const shown = ofType(results, filter);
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
        {shown.length > 0 && (
          <>
            <h2 className="grid-title">Titles with “{query}”</h2>
            <div className={loading ? "is-stale" : ""}>
              <Grid items={shown} />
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
  if (!shown.length)
    return (
      <>
        {head}
        <Empty
          title={`Nothing called “${query}”`}
          text="Check the spelling, or try part of the title. Searching for people isn’t possible yet."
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
