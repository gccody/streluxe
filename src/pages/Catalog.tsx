import { HomeTools, Lists } from "./Personal";
import { Upcoming } from "./Discovery";
import type { MediaType, TitleSummary } from "../../shared/types";
import {
  genresOf,
  genreTitle,
  newReleases,
  ofType,
  rankOf,
  sortTitles,
  topTen,
  type PageRow,
} from "../core/catalog";
import {
  browsePath,
  feedPath,
  listPath,
  titlePath,
  type FeedTab,
  type SortId,
  type TypeFilter,
} from "../core/router";
import { readList } from "../core/store";
import { plural } from "../components/ui";
import { Grid, GridSkeleton, Row, Picture, keyOf } from "../components/Cards";
import { Actions, artStyle, Icon, identity, Metadata, TitleArt } from "../components/Title";
import { Chip, Empty, PageHead, Sort, typeChips, typeNames } from "../components/Page";

export function Rows({ rows, home, notice }: { rows: PageRow[]; home: boolean; notice?: string | null }) {
  return (
    <>
      {home && <HomeTools />}
      <div className="rows">
        {rows.map((row) => (
          <Row key={row.id} row={row} />
        ))}
      </div>
      {home && (
        <>
          <h1 className="visually-hidden">Streluxe</h1>
          <section className="surprise" aria-label="Surprise me">
            <h2>Still deciding?</h2>
            <p>We’ll pick something good that you haven’t watched here.</p>
            <button className="btn btn--secondary" type="button" data-action="surprise">
              <Icon name="dice" />
              <span>Surprise me</span>
            </button>
          </section>
        </>
      )}
      {notice && <p className="notice">{notice}</p>}
    </>
  );
}
type BrowseProps = { mediaType: MediaType; items: TitleSummary[]; genre: string | null; sort: SortId };
export function Subhead({ mediaType, items, genre, sort }: BrowseProps) {
  const genres = genresOf(items, 2).slice(0, 12);
  if (genre && !genres.includes(genre)) genres.push(genre);
  return (
    <>
      <h1 className="subhead-title">{typeNames[mediaType]}</h1>
      <nav className="chips" aria-label="Genres">
        <Chip href={browsePath(mediaType, { sort })} current={!genre}>
          All
        </Chip>
        {genres.map((name) => (
          <Chip key={name} href={browsePath(mediaType, { genre: name, sort })} current={name === genre}>
            {name}
          </Chip>
        ))}
      </nav>
      <Sort sort={sort} />
    </>
  );
}
export function BrowseGrid({ mediaType, items: all, genre, sort }: BrowseProps) {
  const items = sortTitles(genre ? all.filter((item) => item.genres.includes(genre)) : all, sort);
  const title = typeNames[mediaType];
  if (!items.length)
    return (
      <Empty
        title={`Nothing in ${genre ?? title} right now`}
        text="Pick another genre, or look through everything."
      >
        <a className="btn btn--primary" href={browsePath(mediaType)}>
          <span>All {title}</span>
        </a>
      </Empty>
    );
  return (
    <>
      <div className="grid-head">
        <h2>{genre ? genreTitle(genre) : "All " + title}</h2>
        <span>{plural(items.length, "title")}</span>
      </div>
      <Grid items={items} />
    </>
  );
}
export function RowPage({ row }: { row?: PageRow }) {
  if (!row)
    return (
      <>
        <div className="page-head" aria-hidden="true">
          <div className="skeleton skeleton-line skeleton-line--title" />
          <div className="skeleton skeleton-line skeleton-line--sm" />
        </div>
        <GridSkeleton />
      </>
    );
  return (
    <>
      <PageHead title={row.title} sub={plural(row.items.length, "title")} />
      <Grid items={row.items} />
    </>
  );
}
function FeedItem({ item, position }: { item: TitleSummary; position: number | null }) {
  const path = item.backdropPath ?? item.posterPath;
  return (
    <article className={position ? "feed-item feed-item--ranked" : "feed-item"} {...identity(item)}>
      {position && (
        <span className="feed-rank" aria-hidden="true">
          {position}
        </span>
      )}
      <a
        href={titlePath(item)}
        draggable={false}
        {...identity(item)}
        className={`feed-art art${item.backdropPath ? "" : " art--crop"}`}
        style={artStyle(item)}
        aria-label={item.title}
        tabIndex={-1}
      >
        {path && <Picture path={path} widths={[780, 1280]} sizes="(max-width: 720px) 100vw, 62vw" />}
      </a>
      <div className="feed-text">
        <TitleArt item={item} />
        <Metadata item={item} rank={position ? null : rankOf(item.mediaType, item.id)} />
        <p className="feed-overview">{item.overview}</p>
        <Actions item={item} />
      </div>
    </article>
  );
}
export function Feed({ tab }: { tab: FeedTab }) {
  const items = tab === "top" ? topTen() : newReleases();
  return (
    <>
      <PageHead title="New & Popular">
        <nav className="chips" aria-label="New and popular">
          <Chip href={feedPath("releases")} current={tab === "releases"}>
            New releases
          </Chip>
          <Chip href={feedPath("top")} current={tab === "top"}>
            Top 10 this week
          </Chip>
          <Chip href={feedPath("upcoming")} current={tab === "upcoming"}>Upcoming episodes</Chip>
        </nav>
      </PageHead>
      {tab === "upcoming" ? <Upcoming /> : <div className="feed">
        {items.map((item, i) => (
          <FeedItem key={keyOf(item)} item={item} position={tab === "top" ? i + 1 : null} />
        ))}
      </div>}
    </>
  );
}
export function MyList({
  filter,
  sort,
  suggestions,
}: {
  filter: TypeFilter;
  sort: SortId;
  suggestions: TitleSummary[] | null;
}) {
  const list = readList();
  if (!list.length)
    return (
      <>
        <PageHead title="My List" /><Lists />
        <Empty
          title="Nothing saved yet"
          text="Add films and shows with the + button and they’ll wait for you here on all your devices."
        />
        {(!suggestions || suggestions.length > 0) && (
          <>
            <h2 className="grid-title">Popular right now</h2>
            {suggestions ? <Grid items={suggestions} /> : <GridSkeleton count={12} />}
          </>
        )}
      </>
    );
  const shown = sortTitles(ofType(list, filter), sort);
  const chips = typeChips(list, filter, (type) => listPath(type, sort));
  return (
    <>
      <PageHead title="My List" sub={plural(list.length, "title") + " saved to your profile"}>
        {(chips || list.length > 3) && (
          <>
            {chips}
            {list.length > 3 && <Sort sort={sort} list />}
          </>
        )}
      </PageHead>
      <Lists />
      {shown.length ? (
        <Grid items={shown} />
      ) : (
        <Empty
          title={`No ${typeNames[filter].toLowerCase()} in your list`}
          text="Show everything to see the rest."
        />
      )}
    </>
  );
}
export function NotFound() {
  return (
    <div className="missing">
      <h1>Scene missing</h1>
      <p>There’s nothing at this address. The link may be old, or mistyped.</p>
      <div className="actions">
        <a className="btn btn--primary" href="/">
          <span>Go home</span>
        </a>
        <a className="btn btn--secondary" href="/search">
          <span>Search</span>
        </a>
      </div>
    </div>
  );
}
