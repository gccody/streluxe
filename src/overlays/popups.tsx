import { Fragment, useState, type ReactNode } from "react";
import { Icon } from "../components/Title";
import { Gel as Avatar } from "../pages/Profiles";
import { modal } from "./modal";
import { viewer } from "../core/account";
import { deleteProfile, GELS, profiles, saveProfile, type Gel, type Profile } from "../core/store";

function openPopup(title: string, body: ReactNode) {
  return modal(
    "popup",
    title,
    <>
      <div className="popup-head">
        <h2>{title}</h2>
        <button className="round-btn" type="button" data-close aria-label="Close" title="Close">
          <Icon name="close" />
        </button>
      </div>
      {body}
    </>,
  );
}
const GEL_NAMES: Record<Gel, string> = {
  amber: "Amber",
  fire: "Fire",
  pink: "Pink",
  violet: "Violet",
  blue: "Blue",
  steel: "Steel",
  moss: "Moss",
};

type Done = (saved: Profile | null) => void;
function ProfileEditor({ profile, onDone }: { profile: Profile | null; onDone: Done }) {
  const [name, setName] = useState(profile?.name ?? "");
  const [gel, setGel] = useState(
    () => profile?.gel ?? GELS.find((entry) => !profiles().some((p) => p.gel === entry)) ?? "amber",
  );
  const [confirm, setConfirm] = useState(false);
  return (
    <form
      className="profile-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!name.trim()) {
          const input = event.currentTarget.querySelector<HTMLInputElement>("input[name=name]")!;
          input.setCustomValidity("Give the profile a name.");
          input.reportValidity();
          return;
        }
        onDone(saveProfile({ id: profile?.id, name, gel }));
      }}
    >
      <div className="profile-form-top">
        <span className="profile-form-art">
          <Avatar profile={{ name, gel }} />
        </span>
        <label className="field">
          <span>Name</span>
          <input
            name="name"
            type="text"
            maxLength={20}
            required
            autoComplete="off"
            value={name}
            onChange={(event) => {
              event.target.setCustomValidity("");
              setName(event.target.value);
            }}
          />
        </label>
      </div>
      <fieldset className="swatches">
        <legend>Color</legend>
        {GELS.map((entry) => (
          <label className="swatch" title={GEL_NAMES[entry]} key={entry}>
            <input
              type="radio"
              name="gel"
              value={entry}
              checked={gel === entry}
              onChange={() => setGel(entry)}
            />
            <span className="gel" data-gel={entry} />
            <span className="visually-hidden">{GEL_NAMES[entry]}</span>
          </label>
        ))}
      </fieldset>
      <div className="actions">
        <button className="btn btn--primary" type="submit">
          <span>{profile ? "Save" : "Add profile"}</span>
        </button>
        {profile && !viewer?.kids && profiles().length > 1 && (
          <button
            className={"btn btn--secondary" + (confirm ? " btn--danger" : "")}
            type="button"
            data-delete
            onClick={() => {
              if (!confirm) {
                setConfirm(true);
                return;
              }
              deleteProfile(profile.id);
              onDone(null);
            }}
          >
            <Icon name="trash" />
            <span>{confirm ? "Delete with its list and history" : "Delete"}</span>
          </button>
        )}
      </div>
    </form>
  );
}
export function openProfileEditor(profile: Profile | null, onDone: Done) {
  const popup = openPopup(
    profile ? "Edit profile" : "Add profile",
    <ProfileEditor
      profile={profile}
      onDone={(saved) => {
        popup.close();
        onDone(saved);
      }}
    />,
  );
}

const SHORTCUTS: { heading: string; keys: [keys: string[], action: string][] }[] = [
  {
    heading: "Anywhere",
    keys: [
      [["/"], "Search"],
      [["←", "→", "↑", "↓"], "Move between titles"],
      [["Esc"], "Close"],
      [["?"], "Show this list"],
    ],
  },
  {
    heading: "While watching",
    keys: [
      [["Space"], "Play or pause"],
      [["←", "→"], "Back or forward 10 seconds"],
      [["↑", "↓"], "Volume"],
      [["M"], "Mute"],
      [["F"], "Full screen"],
      [["P"], "Picture in picture"],
      [["N"], "Next episode"],
      [["C"], "Subtitles"],
      [["E"], "Episodes"],
      [["S"], "Speed and source"],
      [["0", "9"], "Jump to 0% to 90%"],
    ],
  },
];

export function openShortcuts(): void {
  if (document.querySelector(".popup[open]")) return;

  openPopup(
    "Keyboard shortcuts",
    <div className="shortcuts">
      {SHORTCUTS.map(({ heading, keys }) => (
        <section key={heading}>
          <h3>{heading}</h3>
          <dl>
            {keys.map(([names, action]) => (
              <div key={action}>
                <dt>
                  {names.map((name, i) => (
                    <Fragment key={name}>
                      {i > 0 && (names[0] === "0" ? "–" : " ")}
                      <kbd>{name}</kbd>
                    </Fragment>
                  ))}
                </dt>
                <dd>{action}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>,
  );
}
