import { sourceLabel } from "../../shared/languages";
import type Hls from "hls.js";
import { qualityHeight } from "../../shared/quality";
import type { WatchResponse, WatchStream } from "../../shared/types";
import { Icon } from "../components/Title";
import { plural } from "../components/ui";
import { preferences, SUBTITLE_SIZES, type SubtitleSize } from "../core/store";
import type { Subtitles } from "./subtitles";
import { trackNames, type Track } from "./tracks";

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const SIZE_NAMES: Record<SubtitleSize, string> = { small: "Small", medium: "Medium", large: "Large" };

interface PanelState {
  panel: string;
  hls: Hls | null;
  subtitles: Subtitles | null;
  response: WatchResponse | null;
  streams: WatchStream[];
  activeIndex: number;
  sound(): { tracks: Track[]; chosen: number };
}

export function panelContent({ panel, hls, subtitles, response, streams, activeIndex, sound }: PanelState) {
  function sources() {
    const errors = response?.errors ?? [];
    return (
      <section>
        <h4>Source</h4>
        {streams.length > 0 && <p className="panel-note">Switching sources keeps your place.</p>}
        <div className="sources">
          {streams.map((stream, index) => (
            <button
              key={index}
              className={index === activeIndex ? "source is-active" : "source"}
              type="button"
              data-stream={index}
              aria-pressed={index === activeIndex}
            >
              <span className={stream.quality >= 2160 ? "quality quality--4k" : "quality"}>
                {stream.qualityLabel}
              </span>
              <span className="source-name">
                <b>{stream.provider}</b>
                <span>{sourceLabel(stream)}</span>
              </span>
              <span className="source-format">{stream.format.toUpperCase()}</span>
            </button>
          ))}
        </div>
        <button className="text-link" type="button" data-do="retry">
          Look for sources again
        </button>
        {errors.length > 0 && (
          <details className="source-errors">
            <summary>{plural(errors.length, "source")} didn’t have it</summary>
            <ul>
              {errors.slice(0, 20).map((error, i) => (
                <li key={i}>
                  <b>{error.source}</b> {error.message}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
    );
  }
  function quality() {
    const levels = hls?.levels ?? [];
    if (levels.length < 2) return null;
    const chosen = hls!.autoLevelEnabled ? -1 : hls!.currentLevel;
    const options = levels
      .map((level, index) => ({
        index,
        label: qualityHeight(level.width, level.height) >= 2160 ? "4K" :
          level.height ? `${level.height}p` : `${Math.round(level.bitrate / 1000)} kbps`,
      }))
      .reverse();
    return (
      <section>
        <h4>Quality</h4>
        <div className="chips">
          {[{ index: -1, label: "Auto" }, ...options].map(({ index, label }) => (
            <button
              className="chip"
              key={index}
              type="button"
              data-level={index}
              aria-pressed={index === chosen}
            >
              {label}
            </button>
          ))}
        </div>
      </section>
    );
  }
  function choices(heading: string, key: string, names: [number, string][], chosen: number) {
    return (
      <section>
        <h4>{heading}</h4>
        <div className="choices">
          {names.map(([value, name]) => (
            <button
              key={value}
              className="choice"
              type="button"
              {...{ ["data-" + key]: value }}
              aria-pressed={value === chosen}
            >
              <Icon name="check" />
              <span>{name}</span>
            </button>
          ))}
        </div>
      </section>
    );
  }
  function languages() {
    const { tracks, chosen } = sound();
    const texts = subtitles?.tracks() ?? [];
    const size = preferences().subtitleSize;
    return (
      <>
        {tracks.length > 1 && choices("Audio", "sound", [...trackNames(tracks).entries()], chosen)}
        {texts.length > 0 && (
          <>
            {choices(
              "Subtitles",
              "subtitles",
              [[-1, "Off"], ...trackNames(texts).entries()],
              subtitles!.chosen(),
            )}
            <section>
              <h4>Subtitle size</h4>
              <div className="chips">
                {SUBTITLE_SIZES.map((value) => (
                  <button
                    className="chip"
                    key={value}
                    type="button"
                    data-size={value}
                    aria-pressed={value === size}
                  >
                    {SIZE_NAMES[value]}
                  </button>
                ))}
              </div>
            </section>
          </>
        )}
      </>
    );
  }
  if (panel === "languages") return languages();
  else if (panel === "options") {
    const speed = preferences().speed;
    return (
      <>
        <section>
          <h4>Speed</h4>
          <div className="chips">
            {SPEEDS.map((value) => (
              <button
                key={value}
                className="chip"
                type="button"
                data-speed={value}
                aria-pressed={value === speed}
              >
                {value === 1 ? "Normal" : value + "x"}
              </button>
            ))}
          </div>
        </section>
        {quality()}
        {sources()}
      </>
    );
  }
  return null;
}
