import { useRef, useLayoutEffect, useState, type ReactNode } from "react";
import type { TitleSummary } from "../../shared/types";
import { rankOf, type PageRow } from "../core/catalog";
import { titlePath } from "../core/router";
import { resumePoint, continueWatching, type ContinueItem } from "../core/store";
import { episodeCode, imgUrl, playPath, seenArt, timeLeft } from "./ui";
import { artStyle, identity, Icon } from "./Title";

export const keyOf = (item: TitleSummary) => `${item.mediaType}:${item.id}`;
export function Picture({ path, widths, sizes }: { path: string; widths: number[]; sizes: string }) {
  const urls = widths.map((w) => imgUrl(path, "w" + w));
  return (
    <img
      className={urls.some((url) => seenArt.has(url)) ? "is-loaded" : undefined}
      src={urls.at(-1)}
      srcSet={urls.map((url, i) => `${url} ${widths[i]}w`).join(", ")}
      sizes={sizes}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
    />
  );
}

export function Progress({ point }: { point: { duration: number; position: number } | null }) {
  if (!point?.duration || point.position <= 0) return null;
  const percent = Math.min(100, Math.max(2, (100 * point.position) / point.duration));
  return (
    <span className="progress">
      <span style={{ width: percent.toFixed(1) + "%" }} />
    </span>
  );
}

export function WideArt({ item, children }: { item: TitleSummary; children?: ReactNode }) {
  const path = item.backdropPath ?? item.posterPath;
  return (
    <span
      className={`card-art card-art--wide art${item.backdropPath ? "" : " art--crop"}`}
      style={artStyle(item)}
    >
      {path && <Picture path={path} widths={[300, 780]} sizes="(max-width: 720px) 60vw, 22vw" />}
      <span className="card-title">{item.title}</span>
      {children}
    </span>
  );
}

export function Card({
  item,
  wide = false,
  badge = true,
}: {
  item: TitleSummary;
  wide?: boolean;
  badge?: boolean;
}) {
  const landscape = wide && item.backdropPath;
  const rank = landscape || !badge ? null : rankOf(item.mediaType, item.id);
  return (
    <a
      href={titlePath(item)}
      {...identity(item)}
      draggable={false}
      className={landscape ? "card card--wide" : "card"}
      aria-label={[item.title, item.year, rank && "Top 10"].filter(Boolean).join(", ")}
      data-preview
    >
      {landscape ? (
        <WideArt item={item} />
      ) : (
        <span className="card-art art" style={artStyle(item)}>
          <span className="art-fallback">{item.title}</span>
          {item.posterPath && (
            <Picture path={item.posterPath} widths={[185, 342, 500]} sizes="(max-width: 720px) 34vw, 15vw" />
          )}
          {rank && <span className="top-ten card-tag" />}
          <Progress point={resumePoint(item.mediaType, item.id)} />
        </span>
      )}
    </a>
  );
}

function ContinueCard({ entry }: { entry: ContinueItem }) {
  const { item, season, episode } = entry;
  const code = season !== null && episode !== null ? episodeCode(season, episode) : "";
  const label = [entry.position > 0 ? "Resume" : "Play", item.title, code].filter(Boolean).join(" ");
  return (
    <div className="card card--wide card--continue" {...identity(item)}>
      <a
        className="card-link"
        href={playPath(item, entry)}
        data-play
        {...identity(item)}
        aria-label={label}
        draggable={false}
      >
        <WideArt item={item}>
          <span className="card-play">
            <Icon name="play" />
          </span>
          <Progress point={entry} />
        </WideArt>
      </a>
      <div className="card-caption">
        <span className="card-caption-text">
          {code && (
            <>
              <b>{code}</b>{" "}
            </>
          )}
          {entry.position > 0 && entry.duration > 0 ? timeLeft(entry) : "Up next"}
        </span>
        <a
          className="mini-btn"
          href={titlePath(item)}
          {...identity(item)}
          draggable={false}
          aria-label={"Details for " + item.title}
          title="Details"
        >
          <Icon name="info" />
        </a>
        <button
          className="mini-btn"
          type="button"
          data-action="forget"
          {...identity(item)}
          aria-label={`Remove ${item.title} from Continue Watching`}
          title="Remove from this row"
        >
          <Icon name="close" />
        </button>
      </div>
    </div>
  );
}

export function Row({ row }: { row: PageRow }) {
  const track = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true, count: 0, current: 0 });
  function measure() {
    if (!track.current) return;
    const { scrollLeft, clientWidth, scrollWidth } = track.current;
    const last = scrollWidth - clientWidth;
    const pages = clientWidth ? Math.ceil((scrollWidth - 8) / clientWidth) : 0;
    const count = pages > 1 ? pages : 0;
    const start = scrollLeft < 8;
    const end = scrollLeft > last - 8;
    const current = last > 0 ? Math.round((scrollLeft / last) * (count - 1)) : 0;
    setEdges((old) =>
      old.start === start && old.end === end && old.count === count && old.current === current
        ? old
        : { start, end, count, current },
    );
  }
  useLayoutEffect(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(track.current!);
    measure();
    return () => observer.disconnect();
  }, [row]);
  function arrow(right: boolean) {
    const side = right ? "right" : "left";
    return (
      <button
        className={"row-arrow row-arrow--" + side}
        type="button"
        tabIndex={-1}
        aria-label={`Scroll ${row.title} ${right ? "forward" : "back"}`}
        onClick={() => {
          const el = track.current!;
          el.scrollBy({
            left: (right ? 1 : -1) * (el.clientWidth - 2 * parseFloat(getComputedStyle(el).paddingLeft)),
            behavior: "smooth",
          });
        }}
      >
        <Icon name={right ? "chevronRight" : "chevronLeft"} />
      </button>
    );
  }
  const [, start, last] = /^(.*?)(\S*)$/.exec(row.title) ?? [];
  return (
    <section className={"row row--" + row.style} data-row-id={row.id} aria-label={row.title}>
      <div className="row-head">
        <h2 className="row-title">
          {row.href ? (
            <a href={row.href}>
              {start}
              <span className="row-last">
                {last}
                <span className="row-more">
                  <span>See all</span>
                  <Icon name="chevronRight" />
                </span>
              </span>
            </a>
          ) : (
            row.title
          )}
        </h2>
        <span className="row-pages" aria-hidden="true">
          {Array.from({ length: edges.count }, (_, i) => (
            <i key={i} className={i === edges.current ? "is-current" : undefined} />
          ))}
        </span>
      </div>
      <div className="row-wrap" data-at-start={edges.start || undefined} data-at-end={edges.end || undefined}>
        {arrow(false)}
        <ul className="row-track" ref={track} onScroll={measure}>
          {row.style === "continue"
            ? continueWatching().map((entry) => (
                <li key={keyOf(entry.item)}>
                  <ContinueCard entry={entry} />
                </li>
              ))
            : row.items.map((item, i) =>
                row.style === "ranked" ? (
                  <li className="ranked-item" key={keyOf(item)}>
                    <span className="rank" aria-hidden="true">
                      {i + 1}
                    </span>
                    <Card item={item} badge={false} />
                  </li>
                ) : (
                  <li key={keyOf(item)}>
                    <Card item={item} wide={row.style === "wide"} />
                  </li>
                ),
              )}
        </ul>
        {arrow(true)}
      </div>
    </section>
  );
}

export function Grid({ items, badge }: { items: TitleSummary[]; badge?: boolean }) {
  return (
    <ul className="grid">
      {items.map((item) => (
        <li key={keyOf(item)}>
          <Card item={item} badge={badge} />
        </li>
      ))}
    </ul>
  );
}

function placeholders(count: number) {
  return Array.from({ length: count }, (_, i) => <div key={i} className="skeleton skeleton-card" />);
}
export function GridSkeleton({ count = 18 }: { count?: number }) {
  return (
    <div className="grid" aria-hidden="true">
      {placeholders(count)}
    </div>
  );
}
export function RowsSkeleton() {
  return (
    <div className="rows rows--loading" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <div className="skeleton-row" key={i}>
          <div className="skeleton skeleton-title" />
          <div className="skeleton-track">{placeholders(9)}</div>
        </div>
      ))}
    </div>
  );
}
