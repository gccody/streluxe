import type { MediaType, TitleSummary } from "../shared/types";
import { icons } from "./icons";
import { titlePath, watchPath } from "./router";
import { inList, ratingOf, resumePoint, type Rating, type ResumePoint } from "./store";

/** Small pieces of markup shared by every page. All text passes through escapeHtml. */

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Attributes from an object; null, undefined and false are left out. */
export function attrs(values: Record<string, string | number | boolean | null | undefined>): string {
  return Object.entries(values)
    .filter(([, value]) => value !== null && value !== undefined && value !== false)
    .map(([key, value]) => (value === true ? key : `${key}="${escapeHtml(String(value))}"`))
    .join(" ");
}

export function parseMarkup(markup: string): HTMLElement {
  const holder = document.createElement("template");
  holder.innerHTML = markup.trim();
  return holder.content.firstElementChild as HTMLElement;
}

// ---------- Words and numbers ----------

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString("en")} ${count === 1 ? one : many}`;
}

export function mediaLabel(mediaType: MediaType): string {
  return mediaType === "tv" ? "TV Series" : "Film";
}

export function runtimeText(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  return [hours ? `${hours}h` : "", rest || !hours ? `${rest}m` : ""].filter(Boolean).join(" ");
}

export function timeLeft(point: { position: number; duration: number }): string {
  return `${runtimeText(Math.max(1, Math.round((point.duration - point.position) / 60)))} left`;
}

export function episodeCode(season: number, episode: number): string {
  return `S${season} E${episode}`;
}

export function longDate(date: Date): string {
  return date.toLocaleDateString("en", { day: "numeric", month: "long", year: "numeric" });
}

// ---------- Artwork ----------

export function imgUrl(path: string, size: string): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  return `https://image.tmdb.org/t/p/${size}${clean}`;
}

function hueFor(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i++) hash = (hash * 31 + value.charCodeAt(i)) % 360;
  return hash;
}

/** A placeholder colour of its own for artwork that is missing or still loading. */
export function tint(item: { title: string; id: number }): string {
  return `--h:${hueFor(item.title + item.id)}`;
}

const seenArt = new Set<string>();

/** Artwork fades in the first time; from then on it is in the cache and simply there. */
export function markArtSeen(url: string): void {
  seenArt.add(url);
}

/** A copy of a picture that has been on screen before, to stand in until a sharper one loads. */
export function seenCopy(path: string): string | null {
  const urls = ["w1280", "w780", "w300"].map((size) => imgUrl(path, size));
  return urls.find((url) => seenArt.has(url)) ?? null;
}

export function pictureMarkup(
  path: string,
  options: {
    size: string;
    set?: [size: string, width: number][];
    sizes?: string;
    eager?: boolean;
  },
): string {
  const sizes = [options.size, ...(options.set ?? []).map(([size]) => size)];
  return `<img ${attrs({
    class: sizes.some((size) => seenArt.has(imgUrl(path, size))) && "is-loaded",
    src: imgUrl(path, options.size),
    srcset: options.set?.map(([size, width]) => `${imgUrl(path, size)} ${width}w`).join(", "),
    sizes: options.sizes,
    alt: "",
    loading: options.eager ? null : "lazy",
    decoding: "async",
    draggable: "false",
  })}>`;
}

/** The title's own logo when TMDB has one, otherwise its name in poster lettering. */
export function titleArtMarkup(item: TitleSummary, tag: "h1" | "h2" | "p", id?: string): string {
  const { title } = item;
  const length = title.length > 26 ? " title-art--long" : title.length > 14 ? " title-art--medium" : "";
  const logo = item.logoPath
    ? `<img src="${escapeHtml(imgUrl(item.logoPath, "w500"))}" alt="" crossorigin="anonymous" draggable="false" data-logo>`
    : "";
  return `<${tag} ${attrs({ class: `title-art${length}${logo ? " has-logo" : ""}`, id })}>${logo}<span>${escapeHtml(title)}</span></${tag}>`;
}

// ---------- Facts about a title ----------

export function ratingMarkup(item: TitleSummary): string {
  if (item.voteAverage <= 0) return "";
  const score = item.voteAverage.toFixed(1);
  return `<span class="score" title="Audience rating on TMDB">${icons.star}<span class="visually-hidden">Rated </span>${score}</span>`;
}

export function matchMarkup(match: number | null): string {
  return match === null ? "" : `<span class="match">${match}% match</span>`;
}

export function rankMarkup(rank: number | null, long = false): string {
  if (!rank) return "";
  const when = long ? `<span class="rank-when"> this week</span>` : "";
  return `<span class="rank-tag"><span class="top-ten"></span><span>No. ${rank}${when}</span></span>`;
}

export function progressMarkup(point: { position: number; duration: number } | null): string {
  if (!point?.duration || point.position <= 0) return "";
  const percent = Math.min(100, Math.max(2, (point.position / point.duration) * 100));
  return `<span class="progress"><span style="width:${percent.toFixed(1)}%"></span></span>`;
}

// ---------- Buttons ----------

export function titleData(item: { id: number; mediaType: MediaType }): string {
  return attrs({ "data-title-id": item.id, "data-media-type": item.mediaType });
}

/** Play buttons are links, so an episode can also be opened in a new tab. */
export function playPath(item: TitleSummary, resume = resumePoint(item.mediaType, item.id)): string {
  if (item.mediaType === "movie") return watchPath("movie", item.id);
  return watchPath("tv", item.id, resume?.season ?? 1, resume?.episode ?? 1);
}

export function playLabel(resume: ResumePoint | null, long: boolean): string {
  if (!resume) return "Play";
  const verb = resume.position > 0 ? "Resume" : "Play";
  if (!long || resume.season === null || resume.episode === null) return verb;
  return `${verb} ${episodeCode(resume.season, resume.episode)}`;
}

export function playButtonMarkup(item: TitleSummary, long = false): string {
  const resume = resumePoint(item.mediaType, item.id);
  return `<a class="btn btn--primary" href="${playPath(item, resume)}" data-play ${titleData(item)}>${icons.play}<span>${playLabel(resume, long)}</span></a>`;
}

export function detailsLink(
  item: TitleSummary,
  content: string,
  attributes: Parameters<typeof attrs>[0],
): string {
  return `<a ${attrs({ href: titlePath(item), draggable: "false", ...attributes })} ${titleData(item)}>${content}</a>`;
}

type ListButtonVariant = "icon" | "label";

function listButtonContent(saved: boolean, variant: ListButtonVariant): string {
  const icon = saved ? icons.check : icons.plus;
  return variant === "icon" ? icon : `${icon}<span>My List</span>`;
}

const listButtonLabel = (saved: boolean): string =>
  saved ? "Remove from My List" : "Add to My List";

export function listButtonMarkup(item: TitleSummary, variant: ListButtonVariant): string {
  const saved = inList(item.mediaType, item.id);
  return `<button ${attrs({
    class: variant === "icon" ? "round-btn" : "btn btn--secondary",
    type: "button",
    "data-action": "toggle-list",
    "data-variant": variant,
    "aria-label": listButtonLabel(saved),
    title: listButtonLabel(saved),
  })} ${titleData(item)}>${listButtonContent(saved, variant)}</button>`;
}

const RATINGS: { value: Rating; label: string; icon: string; active: string }[] = [
  { value: "down", label: "Not for me", icon: icons.thumbDown, active: icons.thumbDownFilled },
  { value: "up", label: "I like this", icon: icons.thumbUp, active: icons.thumbUpFilled },
  { value: "love", label: "Love this", icon: icons.heart, active: icons.heartFilled },
];

function rateButton(item: { id: number; mediaType: MediaType }, value: Rating): string {
  const option = RATINGS.find((entry) => entry.value === value)!;
  const active = ratingOf(item.mediaType, item.id) === value;
  return `<button class="round-btn" type="button" data-action="rate" data-rating="${value}" ${titleData(item)} aria-pressed="${active}" aria-label="${option.label}" title="${option.label}">${active ? option.active : option.icon}</button>`;
}

export function rateMarkup(item: TitleSummary): string {
  return `<div class="rate" role="group" aria-label="Rate this title">${RATINGS.map(({ value }) => rateButton(item, value)).join("")}</div>`;
}

export function likeButtonMarkup(item: TitleSummary): string {
  return rateButton(item, "up");
}

/** Bring list and rating buttons in line with what is saved. */
export function syncButtons(): void {
  for (const button of document.querySelectorAll<HTMLElement>('[data-action="toggle-list"], [data-action="rate"]')) {
    const mediaType = button.dataset.mediaType as MediaType;
    const id = Number(button.dataset.titleId);
    if (button.dataset.action === "toggle-list") {
      const label = listButtonLabel(inList(mediaType, id));
      if (button.title === label) continue;
      button.innerHTML = listButtonContent(inList(mediaType, id), button.dataset.variant as ListButtonVariant);
      button.setAttribute("aria-label", label);
      button.title = label;
      continue;
    }
    const option = RATINGS.find((entry) => entry.value === button.dataset.rating);
    if (!option) continue;
    const active = option.value === ratingOf(mediaType, id);
    if (button.getAttribute("aria-pressed") === String(active)) continue;
    button.innerHTML = active ? option.active : option.icon;
    button.setAttribute("aria-pressed", String(active));
  }
}

// ---------- Dialogs ----------

/** Close a native dialog with its buttons, or by pressing beside it. */
export function closeOnPress(dialog: HTMLDialogElement): void {
  const beside = ({ target, clientX: x, clientY: y }: MouseEvent): boolean => {
    const box = dialog.getBoundingClientRect();
    return target === dialog && (x < box.left || x > box.right || y < box.top || y > box.bottom);
  };
  // Selecting text and letting go outside also ends in a click there.
  let pressed = false;
  dialog.addEventListener("pointerdown", (event) => {
    pressed = beside(event);
  });
  dialog.addEventListener("click", (event) => {
    const button = (event.target as Element).closest("[data-close]");
    if (button || (pressed && beside(event))) dialog.close();
  });
}

// ---------- Messages ----------

export function emptyMarkup(title: string, text: string, action = ""): string {
  return `<div class="empty-state"><h2>${escapeHtml(title)}</h2><p>${escapeHtml(text)}</p>${action}</div>`;
}

export function errorMarkup(title: string, text: string, retryAction: string): string {
  return emptyMarkup(
    title,
    text,
    `<button class="btn btn--primary" type="button" data-action="${retryAction}">${icons.replay}<span>Try again</span></button>`,
  );
}
