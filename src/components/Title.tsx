import { useSyncExternalStore, type CSSProperties } from "react";
import type { TitleSummary } from "../../shared/types";
import { shapes } from "./icons";
import { hueFor, imgUrl, playLabel, playPath } from "./ui";
import { titlePath } from "../core/router";
import { inList, ratingOf, subscribe, resumePoint } from "../core/store";

export function Icon({ name }: { name: keyof typeof shapes }) {
  const { size, path } = shapes[name];
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path fill="currentColor" fillRule="evenodd" d={path} />
      {(name === "back10" || name === "forward10") && (
        <text x="12" y="16.1" fill="currentColor" fontSize="7.6" fontWeight="800" textAnchor="middle">
          10
        </text>
      )}
    </svg>
  );
}

export function identity(item: TitleSummary) {
  return { "data-media-type": item.mediaType, "data-title-id": item.id };
}
export function artStyle(item: Pick<TitleSummary, "title" | "id">) {
  return { "--h": hueFor(item.title + item.id) } as CSSProperties;
}
type Props = { item: TitleSummary };

export function TitleArt({ item, id, as: Tag = "h2" }: Props & { id?: string; as?: "p" | "h2" }) {
  const { title, logoPath } = item;
  const length = title.length > 26 ? " title-art--long" : title.length > 14 ? " title-art--medium" : "";
  return (
    <Tag id={id} className={`title-art${length}${logoPath ? " has-logo" : ""}`}>
      {logoPath && (
        <img src={imgUrl(logoPath, "w500")} alt="" crossOrigin="anonymous" draggable={false} data-logo />
      )}
      <span>{title}</span>
    </Tag>
  );
}

export function Metadata({ item, rank, hero = false }: Props & { rank: number | null; hero?: boolean }) {
  const genres = item.genres.slice(0, 3).join(", ");
  return (
    <div className="meta">
      {rank && (
        <span className="rank-tag">
          <span className="top-ten" />
          <span>
            No. {rank}
            {hero && <span className="rank-when"> this week</span>}
          </span>
        </span>
      )}
      <Score item={item} />
      {item.year && <span>{item.year}</span>}
      <span>{item.mediaType === "tv" ? "TV Series" : "Film"}</span>
      {genres && <span className={hero ? "meta-genres" : undefined}>{genres}</span>}
    </div>
  );
}

export function ListButton({ item, long = false }: Props & { long?: boolean }) {
  const read = () => inList(item.mediaType, item.id);
  const saved = useSyncExternalStore(subscribe, read, read);
  const label = saved ? "Remove from My List" : "Add to My List";
  return (
    <button
      className={long ? "btn btn--secondary" : "round-btn"}
      type="button"
      data-action="toggle-list"
      {...identity(item)}
      aria-label={label}
      title={label}
    >
      <Icon name={saved ? "check" : "plus"} />
      {long && <span>My List</span>}
    </button>
  );
}
export function Actions({ item, hero = false }: Props & { hero?: boolean }) {
  const resume = resumePoint(item.mediaType, item.id);
  return (
    <div className={hero ? "actions hero-actions" : "actions"}>
      <a className="btn btn--primary" href={playPath(item, resume)} data-play {...identity(item)}>
        <Icon name="play" />
        <span>{playLabel(resume, false)}</span>
      </a>
      <a href={titlePath(item)} draggable={false} className="btn btn--secondary" {...identity(item)}>
        <Icon name="info" />
        <span>More Info</span>
      </a>
      <ListButton item={item} />
    </div>
  );
}

export function Score({ item }: Props) {
  if (item.voteAverage <= 0) return null;
  return (
    <span className="score" title="Audience rating on TMDB">
      <Icon name="star" />
      <span className="visually-hidden">Rated </span>
      {item.voteAverage.toFixed(1)}
    </span>
  );
}
const ratings = {
  down: ["Not for me", "thumbDown", "thumbDownFilled"],
  up: ["I like this", "thumbUp", "thumbUpFilled"],
  love: ["Love this", "heart", "heartFilled"],
} as const;
export function Rate({ item, value }: Props & { value: keyof typeof ratings }) {
  const [label, icon, filled] = ratings[value];
  const read = () => ratingOf(item.mediaType, item.id) === value;
  const active = useSyncExternalStore(subscribe, read, read);
  return (
    <button
      className="round-btn"
      type="button"
      data-action="rate"
      data-rating={value}
      {...identity(item)}
      aria-pressed={active}
      aria-label={label}
      title={label}
    >
      <Icon name={active ? filled : icon} />
    </button>
  );
}
