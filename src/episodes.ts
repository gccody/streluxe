import type { SeasonSummary, TitleDetail } from "../shared/types";
import { icons } from "./icons";
import { watchPath } from "./router";
import { partProgress, resumePoint, type Episode } from "./store";
import { attrs, escapeHtml, plural, progressMarkup, runtimeText, timeLeft, titleData } from "./ui";

/**
 * The episode board: every episode of a season as a numbered tile. The catalog
 * knows how many episodes a season has but not their names, so the number is
 * the picture, drawn like the numerals in the Top 10 row.
 */

const PAGE = 50;

export interface BoardView {
  season: number;
  /** Which block of fifty episodes is showing, for the shows that never end. */
  page: number;
}

export function boardSeasons(detail: TitleDetail): SeasonSummary[] {
  return detail.seasons.filter((season) => season.episodeCount > 0);
}

export function boardFor(detail: TitleDetail, episode?: Episode | null): BoardView | null {
  const seasons = boardSeasons(detail);
  if (!seasons.length) return null;
  const resume = resumePoint("tv", detail.id);
  const at =
    episode ??
    (resume?.season != null && resume.episode != null
      ? { season: resume.season, episode: resume.episode }
      : null);
  if (at && seasons.some((season) => season.seasonNumber === at.season)) {
    return { season: at.season, page: Math.floor((at.episode - 1) / PAGE) };
  }
  return { season: seasons[0]!.seasonNumber, page: 0 };
}

/** The episode the viewer is at, and what to call it: up next, or playing. */
export interface BoardMark extends Episode {
  label: string;
}

function tileMarkup(detail: TitleDetail, season: number, episode: number, mark: BoardMark | null): string {
  const part = partProgress("tv", detail.id, season, episode);
  const here = mark?.season === season && mark.episode === episode;
  const started = part && !part.done && part.position > 0 ? part : null;
  const note = part?.done
    ? "Watched"
    : started
      ? timeLeft(started)
      : here
        ? mark.label
        : detail.runtime
          ? runtimeText(detail.runtime)
          : "";
  return `<li><a ${attrs({
    class: `episode${part?.done ? " is-done" : ""}${here ? " is-current" : ""}`,
    href: watchPath("tv", detail.id, season, episode),
    "data-play": true,
    "data-season": season,
    "data-episode": episode,
    "aria-current": here,
    "aria-label": `Play season ${season}, episode ${episode}${note ? `, ${note}` : ""}`,
  })} ${titleData(detail)}><span class="episode-number">${episode}</span> ${part?.done ? icons.check : icons.play}<span class="episode-note">${note}</span>${progressMarkup(started)}</a></li>`;
}

export function boardMarkup(
  detail: TitleDetail,
  view: BoardView,
  mark: BoardMark | null,
): string {
  const seasons = boardSeasons(detail);
  const season = seasons.find((entry) => entry.seasonNumber === view.season) ?? seasons[0];
  if (!season) return "";
  const count = season.episodeCount;
  const pages = Math.ceil(count / PAGE);
  const page = Math.min(view.page, pages - 1);
  const first = page * PAGE + 1;
  const last = Math.min(count, first + PAGE - 1);
  const picker =
    seasons.length > 1
      ? `<label class="select"><span class="visually-hidden">Season</span><select data-change="season">${seasons
          .map(
            (entry) =>
              `<option ${attrs({ value: entry.seasonNumber, selected: entry === season })}>${escapeHtml(entry.name)}</option>`,
          )
          .join("")}</select></label>`
      : `<span class="board-season">${escapeHtml(season.name)}</span>`;
  const ranges =
    pages > 1
      ? `<div class="chips board-pages" role="group" aria-label="Episodes">${Array.from(
          { length: pages },
          (_, index) =>
            `<button class="chip" type="button" data-action="board-page" data-page="${index}" aria-pressed="${index === page}">${index * PAGE + 1}–${Math.min(count, (index + 1) * PAGE)}</button>`,
        ).join("")}</div>`
      : "";
  const tiles = Array.from({ length: last - first + 1 }, (_, index) =>
    tileMarkup(detail, season.seasonNumber, first + index, mark),
  ).join("");
  const facts = [plural(count, "episode"), season.airDate?.slice(0, 4)].filter(Boolean).join(", ");
  return `
    <div class="board" data-board>
      <div class="board-head">${picker}<span class="board-facts">${facts}</span></div>
      ${ranges}
      <ol class="board-tiles" start="${first}">${tiles}</ol>
    </div>`;
}
