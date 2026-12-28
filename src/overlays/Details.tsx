import { Lists } from "../pages/Personal";
import { ratingOf } from "../core/store";
import { Fragment, useState } from "react";
import type { TitleSummary, TitleDetail, ProviderGroup } from "../../shared/types";
import { allTitles, comingDate, genresOf, matcher, ofType, rankOf, similarTo } from "../core/catalog";
import { browsePath, titlePath } from "../core/router";
import { resumePoint } from "../core/store";
import { Board, boardFor } from "../components/episodes";
import { Progress, WideArt, keyOf } from "../components/Cards";
import { artStyle, identity, Icon, ListButton, Rate, Score, TitleArt } from "../components/Title";
import {
  episodeCode,
  imgUrl,
  longDate,
  mediaLabel,
  playLabel,
  playPath,
  plural,
  runtimeText,
  seenCopy,
  timeLeft,
} from "../components/ui";

type DetailProps = { detail: TitleDetail };
type Props = { item: TitleSummary; detail: TitleDetail | null };

function Artwork({ item, detail }: Props) {
  const { backdropPath: backdrop, posterPath: poster } = item;
  const path = backdrop ?? poster;
  const copy = path && seenCopy(path);
  const resume = resumePoint(item.mediaType, item.id);
  const code =
    resume?.season != null && resume.episode != null ? episodeCode(resume.season, resume.episode) + ", " : "";
  return (
    <div className={backdrop ? "dialog-hero" : "dialog-hero dialog-hero--poster"}>
      <div
        className="dialog-art art"
        style={{ ...artStyle(item), backgroundImage: copy ? `url('${copy}')` : undefined }}
      >
        {path && (
          <img src={imgUrl(path, backdrop ? "w1280" : "w342")} alt="" decoding="async" draggable={false} />
        )}
      </div>
      {!backdrop && poster && (
        <span className="dialog-poster art">
          <img src={imgUrl(poster, "w500")} alt="" decoding="async" draggable={false} />
        </span>
      )}
      <div className="dialog-copy">
        <TitleArt item={item} id="dialog-title" />
        {!!resume?.position && !!resume.duration && (
          <div className="dialog-resume">
            <Progress point={resume} />
            <span>
              {code}
              {timeLeft(resume)}
            </span>
          </div>
        )}
        <div className="actions">
          <a className="btn btn--primary" href={playPath(item, resume)} data-play {...identity(item)}>
            <Icon name="play" />
            <span>{playLabel(resume, true)}</span>
          </a>
          <ListButton item={item} long />
          <Lists item={item} />
          {detail?.trailerKey && (
            <button
              className="btn btn--secondary"
              type="button"
              data-action="trailer"
              data-key={detail.trailerKey}
              data-name={item.title}
            >
              <Icon name="trailer" />
              <span>Trailer</span>
            </button>
          )}
          <div className="dialog-icons">
            <div className="rate" role="group" aria-label="Rate this title">
              {(["down", "up", "love"] as const).map((value) => (
                <Rate key={value} item={item} value={value} />
              ))}
            </div>
            <button
              className="round-btn"
              type="button"
              data-action="share"
              {...identity(item)}
              aria-label="Share"
              title="Share"
            >
              <Icon name="share" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function lengthText(detail: TitleDetail | null) {
  if (!detail) return "";
  if (detail.mediaType === "tv")
    return detail.numberOfSeasons ? plural(detail.numberOfSeasons, "season") : "";
  return detail.runtime ? runtimeText(detail.runtime) : "";
}

export function Match({ item }: { item: TitleSummary }) {
  const match = matcher()(item);
  return match === null ? null : <span className="match">{match}% match</span>;
}

export function Rank({ item }: { item: TitleSummary }) {
  const rank = rankOf(item.mediaType, item.id);
  return rank ? (
    <span className="rank-tag">
      <span className="top-ten" />
      <span>
        No. {rank}
        <span className="rank-when"> this week</span>
      </span>
    </span>
  ) : null;
}

function Facts({ detail }: DetailProps) {
  const browsable = new Set(genresOf(ofType(allTitles(), detail.mediaType)));
  const cast = detail.cast
    .slice(0, 3)
    .map((member) => member.name)
    .join(", ");
  return (
    <dl className="dialog-facts">
      {cast && (
        <div>
          <dt>Starring</dt>
          <dd>{cast}</dd>
        </div>
      )}
      {detail.collection && <div><dt>Collection</dt><dd><a className="text-link" href={`/collection/${detail.collection.id}`}>{detail.collection.name}</a></dd></div>}
      {!!detail.directors?.length && <div><dt>{detail.mediaType === "tv" ? "Created by" : "Directed by"}</dt>
        <dd>{detail.directors.map((person,i) => <span key={person.id}>{i ? ", " : ""}<a className="text-link" href={`/person/${person.id}`}>{person.name}</a></span>)}</dd></div>}
      {detail.nextAir && <div><dt>Next episode</dt><dd>S{detail.nextAir.season} E{detail.nextAir.episode} · {detail.nextAir.date}</dd></div>}
      {detail.genres.length > 0 && (
        <div>
          <dt>Genres</dt>
          <dd>
            {detail.genres.map((genre, i) => (
              <Fragment key={genre}>
                {i > 0 ? ", " : ""}
                {browsable.has(genre) ? (
                  <a className="text-link" href={browsePath(detail.mediaType, { genre })}>
                    {genre}
                  </a>
                ) : (
                  genre
                )}
              </Fragment>
            ))}
          </dd>
        </div>
      )}
      {detail.releaseDate && !comingDate(detail) && detail.source === "tmdb" && (
        <div>
          <dt>{detail.mediaType === "tv" ? "First aired" : "Released"}</dt>
          <dd>{longDate(new Date(detail.releaseDate + "T00:00:00"))}</dd>
        </div>
      )}
      {detail.status && detail.status !== "Released" && (
        <div>
          <dt>Status</dt>
          <dd>{detail.status}</dd>
        </div>
      )}
    </dl>
  );
}

function Episodes({ detail }: DetailProps) {
  const [view, setView] = useState(() => boardFor(detail));
  if (!view) return null;
  const resume = resumePoint("tv", detail.id);
  const mark =
    resume?.season != null && resume.episode != null
      ? { season: resume.season, episode: resume.episode, label: "Up next" }
      : null;
  const poster =
    detail.seasons.find((entry) => entry.seasonNumber === view.season)?.posterPath ?? detail.posterPath;
  return (
    <section className="dialog-section dialog-episodes" aria-label="Episodes">
      <h3>Episodes</h3>
      <div className="season-layout">
        {poster && (
          <div className="season-art art" style={artStyle(detail)}>
            <img src={imgUrl(poster, "w342")} alt="" decoding="async" draggable={false} />
          </div>
        )}
        <Board detail={detail} view={view} mark={mark} onViewChange={setView} />
      </div>
    </section>
  );
}

function Similar({ detail }: DetailProps) {
  const items = [...new Map([...(detail.recommendations ?? []), ...similarTo(detail)]
    .filter(t => ratingOf(t.mediaType, t.id) !== "down" && keyOf(t) !== keyOf(detail))
    .map(t => [keyOf(t), t])).values()].slice(0, 9);
  if (items.length < 3) return null;
  return (
    <section className="dialog-section" aria-label="More like this">
      <h3>More like this</h3>
      <ul className="similar-grid">
        {items.map((item) => (
          <li className="similar" key={keyOf(item)}>
            <a
              className="similar-link"
              href={titlePath(item)}
              draggable={false}
              aria-label={item.title}
              {...identity(item)}
            >
              <WideArt item={item} />
            </a>
            <div className="similar-body">
              <div className="similar-head">
                <div className="meta">
                  <Score item={item} />
                  {item.year && <span>{item.year}</span>}
                  <span>{mediaLabel(item.mediaType)}</span>
                </div>
                <ListButton item={item} />
              </div>
              <p className="similar-text">{item.overview || "No description yet."}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Providers({ detail }: DetailProps) {
  const { link, flatrate, free, ads, rent, buy } = detail.providers;
  const groups: [string, ProviderGroup[]][] = [
    ["Stream", flatrate],
    ["Free", free],
    ["With ads", ads],
    ["Rent", rent],
    ["Buy", buy],
  ];
  if (!groups.some(([, providers]) => providers.length)) return null;
  return (
    <section className="dialog-section" aria-label="Where to watch">
      <div className="dialog-section-head">
        <h3>Where to watch</h3>
        {link && (
          <a className="text-link" href={link} target="_blank" rel="noopener noreferrer">
            All watch options
          </a>
        )}
      </div>
      {groups.map(
        ([label, providers]) =>
          providers.length > 0 && (
            <div key={label} className="provider-group">
              <h4>{label}</h4>
              <div className="providers">
                {providers.map(({ name, logoPath }, i) => {
                  const content = (
                    <>
                      <span className="provider-logo art" style={artStyle({ title: name, id: 0 })}>
                        <span className="provider-initial">
                          {(name.replace(/[^A-Za-z0-9]/g, "").slice(0, 2) || "TV").toUpperCase()}
                        </span>
                        {logoPath && <img src={imgUrl(logoPath, "w92")} alt="" loading="lazy" />}
                      </span>
                      <span className="provider-name">{name}</span>
                    </>
                  );
                  return link ? (
                    <a key={i} className="provider" href={link} target="_blank" rel="noopener noreferrer">
                      {content}
                    </a>
                  ) : (
                    <span key={i} className="provider">
                      {content}
                    </span>
                  );
                })}
              </div>
            </div>
          ),
      )}
    </section>
  );
}

function Cast({ detail }: DetailProps) {
  if (!detail.cast.length) return null;
  const photos = detail.cast.some((member) => member.profilePath);
  return (
    <section className="dialog-section" aria-label="Cast">
      <h3>Cast</h3>
      <ul className={photos ? "cast" : "cast cast--text"} tabIndex={0}>
        {detail.cast.map(({ id, name, profilePath, character }, i) => (
          <li className="cast-member" key={i}>
            {photos && (
              <div className="cast-photo art" style={artStyle({ title: name, id: 0 })}>
                <span className="cast-initial">{name.slice(0, 1)}</span>
                {profilePath && (
                  <img src={imgUrl(profilePath, "w185")} alt="" loading="lazy" draggable={false} />
                )}
              </div>
            )}
            {detail.source === "tmdb" ? <a className="cast-name text-link" href={`/person/${id}`}>{name}</a>
              : <span className="cast-name">{name}</span>}
            <span className="cast-role">{character}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Details({ item, detail }: Props) {
  const coming = comingDate(detail);
  const length = lengthText(detail);
  const [initial] = useState(detail);
  const resume = resumePoint(item.mediaType, item.id);
  return (
    <>
      <Artwork item={item} detail={detail} />
      <div className={!initial && detail ? "dialog-body is-arriving" : "dialog-body"}>
        {detail?.notice && <p className="notice">{detail.notice}</p>}
        <div className="dialog-about">
          <div>
            <div className="meta">
              <Match item={item} />
              <Score item={item} />
              {item.year && <span>{item.year}</span>}
              {length && <span>{length}</span>}
              <span>{mediaLabel(item.mediaType)}</span>
              <Rank item={item} />
            </div>
            {coming && <p className="dialog-coming">Coming {longDate(coming)}</p>}
            {detail?.tagline && <p className="dialog-tagline">{detail.tagline}</p>}
            <p className="dialog-overview">{item.overview || "No description yet."}</p>
          </div>
          {detail && <Facts detail={detail} />}
        </div>
        {detail ? (
          <>
            {detail.mediaType === "tv" && <Episodes key={resume?.season} detail={detail} />}
            <Similar detail={detail} />
            <Providers detail={detail} />
            <Cast detail={detail} />
          </>
        ) : (
          <div className="dialog-section" aria-hidden="true">
            <div className="skeleton skeleton-line skeleton-line--sm" />
            <div className="skeleton skeleton-line skeleton-line--block" />
          </div>
        )}
      </div>
    </>
  );
}
