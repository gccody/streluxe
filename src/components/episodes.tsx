import type { SeasonSummary, TitleDetail } from "../../shared/types";
import { Icon, identity } from "./Title";
import { Progress } from "./Cards";
import { watchPath } from "../core/router";
import { partProgress, resumePoint, type Episode } from "../core/store";
import { plural, runtimeText, timeLeft } from "./ui";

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

function episodeTile(detail: TitleDetail, season: number, episode: number, mark: BoardMark | null) {
  const next = detail.nextAir;
  if (next && new Date(next.date + "T00:00:00").getTime() > Date.now() &&
      (season > next.season || season === next.season && episode >= next.episode)) {
    return <li key={episode}><span className="episode" aria-disabled="true">
      <span className="episode-number">{episode}</span>
      <span className="episode-note">{season === next.season && episode === next.episode ? next.date : "Upcoming"}</span>
    </span></li>;
  }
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
  return (
    <li key={episode}>
      <a
        className={`episode${part?.done ? " is-done" : ""}${here ? " is-current" : ""}`}
        href={watchPath("tv", detail.id, season, episode)}
        data-play
        data-season={season}
        data-episode={episode}
        aria-current={here || undefined}
        aria-label={`Play season ${season}, episode ${episode}${note ? ", " + note : ""}`}
        {...identity(detail)}
      >
        <span className="episode-number">{episode}</span> <Icon name={part?.done ? "check" : "play"} />
        <span className="episode-note">{note}</span>
        <Progress point={started} />
      </a>
    </li>
  );
}
export function Board({
  detail,
  view,
  mark,
  onViewChange,
}: {
  detail: TitleDetail;
  view: BoardView;
  mark: BoardMark | null;
  onViewChange: (view: BoardView) => void;
}) {
  const seasons = boardSeasons(detail);
  const season = seasons.find((entry) => entry.seasonNumber === view.season) ?? seasons[0];
  if (!season) return null;
  const count = season.episodeCount;
  const pages = Math.ceil(count / PAGE);
  const page = Math.min(view.page, pages - 1);
  const first = page * PAGE + 1;
  const last = Math.min(count, first + PAGE - 1);

  return (
    <div className="board" data-board>
      <div className="board-head">
        {seasons.length > 1 ? (
          <label className="select">
            <span className="visually-hidden">Season</span>
            <select
              data-change="season"
              value={season.seasonNumber}
              onChange={(event) => onViewChange({ season: Number(event.target.value), page: 0 })}
            >
              {seasons.map((entry) => (
                <option key={entry.seasonNumber} value={entry.seasonNumber}>
                  {entry.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span className="board-season">{season.name}</span>
        )}
        <span className="board-facts">
          {[plural(count, "episode"), season.airDate?.slice(0, 4)].filter(Boolean).join(", ")}
        </span>
      </div>
      {pages > 1 && (
        <div className="chips board-pages" role="group" aria-label="Episodes">
          {Array.from({ length: pages }, (_, index) => (
            <button
              className="chip"
              key={index}
              type="button"
              onClick={() => onViewChange({ ...view, page: index })}
              data-page={index}
              aria-pressed={index === page}
            >
              {index * PAGE + 1}–{Math.min(count, (index + 1) * PAGE)}
            </button>
          ))}
        </div>
      )}
      <ol className="board-tiles" start={first}>
        {Array.from({ length: last - first + 1 }, (_, index) =>
          episodeTile(detail, season.seasonNumber, first + index, mark),
        )}
      </ol>
    </div>
  );
}
