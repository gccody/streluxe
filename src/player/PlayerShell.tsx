import type { ReactNode, ButtonHTMLAttributes } from "react";
import { Icon } from "../components/Title";
export const PANELS = {
  episodes: "Episodes",
  languages: "Audio and subtitles",
  options: "Speed and source",
} as const;
export const OFFLINE = "You’re offline. Playback goes on by itself once you’re connected again.";

export type PlayerView = Partial<
  Record<
    "message" | "art" | "rest" | "bezel" | "card" | "end" | "panel" | "toggle" | "mute" | "fullscreen" | "cast",
    ReactNode
  >
>;
function control(
  action: string,
  label: string,
  icon: ReactNode,
  extra: ButtonHTMLAttributes<HTMLButtonElement> & { "data-el"?: string } = {},
) {
  return (
    <button className="control" type="button" data-do={action} aria-label={label} title={label} {...extra}>
      {icon}
    </button>
  );
}
export function PlayerShell({ view }: { view: PlayerView }) {
  return (
    <div className="player" role="dialog" aria-modal="true" aria-label="Player" tabIndex={-1}>
      <video className="player-video" playsInline></video>
      <div className="player-curtain" data-el="curtain">
        <div className="player-art" data-el="art">
          {view.art}
        </div>
        <div className="spinner" data-el="searching" aria-hidden="true"></div>
        <div className="player-message" data-el="message" role="status">
          {view.message}
        </div>
      </div>
      <div className="player-subtitles player-subtitles--top" data-el="subtitlesTop"></div>
      <div className="player-subtitles" data-el="subtitles"></div>
      <div className="player-tap" data-el="tap"></div>
      <div className="player-bezel" data-el="bezel" aria-hidden="true">
        {view.bezel}
      </div>
      <div className="spinner player-buffering" aria-hidden="true"></div>
      <p className="player-offline">{OFFLINE}</p>
      <div className="player-rest" data-el="rest">
        {view.rest}
      </div>
      <button className="btn btn--primary player-skip" data-do="skip-marker" data-el="skip-marker" hidden>Skip intro</button>
      <div className="player-top">
        {control("exit", "Back", <Icon name="back" />)}
        <div className="player-heading">
          <h2 data-el="title"></h2>
          <p data-el="sub"></p>
        </div>
        <button className="text-link" data-do="markers">Skip times</button>
        {control("cast", "Play on TV", (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <path d="M2 8V5a1 1 0 0 1 1-1h18a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-7M2 11a9 9 0 0 1 9 9M2 15a5 5 0 0 1 5 5" />
            <circle cx="2.8" cy="19.2" r="1.3" stroke="none" fill="currentColor" />
          </svg>
        ), { "data-el": "cast", hidden: true })}
      </div>
      <div className="player-bottom">
        <div className="player-scrub">
          <output className="player-tip" data-el="tip" hidden></output>
          <input
            className="player-seek"
            data-el="seek"
            type="range"
            min="0"
            max="1"
            step="any"
            defaultValue="0"
            aria-label="Position"
          />
          <span className="player-time" data-el="time">
            0:00
          </span>
        </div>
        <div className="player-controls">
          {control("toggle", "Play", view.toggle ?? <Icon name="play" />, { "data-el": "toggle" })}
          {control("back", "Back 10 seconds", <Icon name="back10" />)}
          {control("forward", "Forward 10 seconds", <Icon name="forward10" />)}
          <div className="player-volume">
            {control("mute", "Mute", view.mute ?? <Icon name="volumeHigh" />, { "data-el": "mute" })}
            <input data-el="volume" type="range" min="0" max="1" step="0.01" aria-label="Volume" />
          </div>
          <span className="player-gap"></span>
          {control("next", "Next episode", <Icon name="next" />, { "data-el": "nextButton", hidden: true })}
          {control("episodes", PANELS.episodes, <Icon name="episodes" />, {
            "data-el": "episodesButton",
            hidden: true,
            "aria-expanded": "false",
          })}
          {control("languages", PANELS.languages, <Icon name="subtitles" />, {
            "data-el": "languagesButton",
            hidden: true,
            "aria-expanded": "false",
          })}
          {control("options", PANELS.options, <Icon name="tune" />, {
            "data-el": "optionsButton",
            "aria-expanded": "false",
          })}
          {control("pip", "Picture in picture", <Icon name="pictureInPicture" />, {
            "data-el": "pip",
            hidden: true,
          })}
          {control("fullscreen", "Full screen", view.fullscreen ?? <Icon name="fullscreen" />, {
            "data-el": "fullscreen",
          })}
        </div>
      </div>
      <div className="player-card" data-el="card" hidden>
        {view.card}
      </div>
      <div className="player-end" data-el="end" hidden>
        {view.end}
      </div>
      <aside className="player-panel" data-el="panel" hidden>
        {view.panel}
      </aside>
      {view.cast}
    </div>
  );
}
