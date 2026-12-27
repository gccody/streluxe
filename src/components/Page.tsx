import type { ReactNode } from "react";
import type { TitleSummary } from "../../shared/types";
import { ofType } from "../core/catalog";
import type { SortId, TypeFilter } from "../core/router";
import { Icon } from "./Title";

export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="page-head">
      <h1>{title}</h1>
      {sub && <p className="page-sub">{sub}</p>}
      {children && <div className="tools">{children}</div>}
    </div>
  );
}
export function Empty({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="empty-state">
      <h2>{title}</h2>
      <p>{text}</p>
      {children}
    </div>
  );
}
export function Retry({ title, text, action }: { title: string; text: string; action: string }) {
  return (
    <Empty title={title} text={text}>
      <button className="btn btn--primary" type="button" data-action={action}>
        <Icon name="replay" />
        <span>Try again</span>
      </button>
    </Empty>
  );
}
export function Chip({ href, current, children }: { href: string; current?: boolean; children: ReactNode }) {
  return (
    <a className="chip" href={href} aria-current={current || undefined}>
      {children}
    </a>
  );
}
const sorts = { suggested: "Suggested", rating: "Highest rated", newest: "Newest", az: "A to Z" };
export function Sort({ sort, list = false }: { sort: SortId; list?: boolean }) {
  return (
    <label className="select">
      <span className="visually-hidden">Sort by</span>
      <select key={sort} data-change="sort" defaultValue={sort}>
        {Object.entries(sorts).map(([id, name]) => (
          <option key={id} value={id}>
            {list && id === "suggested" ? "Recently added" : name}
          </option>
        ))}
      </select>
    </label>
  );
}
export const typeNames = { movie: "Movies", tv: "TV Shows", all: "All" };
export function typeChips(items: TitleSummary[], filter: TypeFilter, href: (type: TypeFilter) => string) {
  const types: TypeFilter[] = ["all", "movie", "tv"];
  if (!types.every((type) => ofType(items, type).length)) return null;
  return (
    <nav className="chips" aria-label="Show">
      {types.map((type) => (
        <Chip key={type} href={href(type)} current={type === filter}>
          {typeNames[type]}
        </Chip>
      ))}
    </nav>
  );
}
