import type { TitleSummary } from "../../shared/types";
import type { Episode } from "../core/store";
import { similarTo } from "../core/catalog";
import { Card, keyOf } from "../components/Cards";
import { Icon } from "../components/Title";

export const episodeText = (episode: Episode): string => `Season ${episode.season}, Episode ${episode.episode}`;

export function NextCard({ next }: { next: Episode }) {
  return (
    <>
      <span className="player-card-number" aria-hidden="true">
        {next.episode}
      </span>
      <div>
        <p className="player-card-title">Next episode</p>
        <p data-el="countdown" />
        <div className="actions">
          <button className="btn btn--primary btn--small" type="button" data-do="next">
            <Icon name="play" />
            <span>Play now</span>
          </button>
          <button className="btn btn--secondary btn--small" type="button" data-do="dismiss-card">
            <span>Watch credits</span>
          </button>
        </div>
      </div>
    </>
  );
}

export function EndScreen({ item, next }: { item: TitleSummary | null; next: Episode | null }) {
  const ideas = item && !next ? similarTo(item, 4) : [];
  return (
    <>
      <h3>{next ? "Up next" : "That’s the end"}</h3>
      <p>{next ? episodeText(next) : item?.title}</p>
      <div className="actions">
        {next && (
          <button className="btn btn--primary" type="button" data-do="next">
            <Icon name="play" />
            <span>Next episode</span>
          </button>
        )}
        <button className={next ? "btn btn--secondary" : "btn btn--primary"} type="button" data-do="replay">
          <Icon name="replay" />
          <span>Watch again</span>
        </button>
        <button className="btn btn--secondary" type="button" data-do="exit">
          <span>Leave player</span>
        </button>
      </div>
      {ideas.length > 0 && !next && (
        <>
          <h4>More like this</h4>
          <ul className="player-ideas">
            {ideas.map((idea) => (
              <li key={keyOf(idea)}>
                <Card item={idea} />
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

export function StillWatching({ item, next }: { item: TitleSummary | null; next: Episode }) {
  return (
    <>
      <h3>Still watching {item?.title ?? "this"}?</h3>
      <p>{episodeText(next)} is next.</p>
      <div className="actions">
        <button className="btn btn--primary" type="button" data-do="next">
          <Icon name="play" />
          <span>Keep watching</span>
        </button>
        <button className="btn btn--secondary" type="button" data-do="exit">
          <span>Leave player</span>
        </button>
      </div>
    </>
  );
}
