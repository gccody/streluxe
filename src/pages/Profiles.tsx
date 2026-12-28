import { Arrange } from "./Personal";
import { setTV, tvMode } from "../app/tv";
import { AccountSettings } from "./Account";
import { viewer, signOut } from "../core/account";
import { useState, useSyncExternalStore } from "react";
import {
  activeProfile,
  profiles,
  MAX_PROFILES,
  setPreferences,
  subscribe,
  preferences,
  readHistory,
  readList,
  readRatings,
  recentSearches,
  type Profile,
} from "../core/store";
import { PageHead } from "../components/Page";
import { Icon } from "../components/Title";
import { plural } from "../components/ui";

export function Gel({ profile }: { profile: Pick<Profile, "name" | "gel"> }) {
  const letter = Array.from(profile.name.trim())[0]?.toUpperCase() ?? "?";
  return (
    <span className="gel" data-gel={profile.gel} aria-hidden="true">
      {letter}
    </span>
  );
}
export function Profiles({ managing }: { managing: boolean }) {
  const all = profiles();
  const editable = !viewer?.kids || !!viewer.adult;
  return (
    <div className="gate">
      <h1>{managing ? "Manage profiles" : "Who’s watching?"}</h1>
      {viewer?.kids && <input id="parent-pin" type="password" inputMode="numeric" maxLength={8}
        autoComplete="off" placeholder="PIN for adult profiles" aria-label="Parent PIN"/>}
      <ul className="gate-tiles">
        {all.map((profile) => (
          <li key={profile.id}>
            <button
              className="gate-tile"
              type="button"
              data-action={managing ? "edit-profile" : "choose-profile"}
              data-profile={profile.id}
              data-gel={profile.gel}
              aria-label={managing ? "Edit " + profile.name : undefined}
            >
              <span className="gate-art">
                <Gel profile={profile} />
                {managing && (
                  <span className="gate-edit">
                    <Icon name="edit" />
                  </span>
                )}
              </span>
              <span className="gate-name">{profile.name}</span>
            </button>
          </li>
        ))}
        {editable && all.length < MAX_PROFILES && (
          <li>
            <button className="gate-tile gate-tile--add" type="button" data-action="add-profile">
              <span className="gate-art">
                <Icon name="plus" />
              </span>
              <span className="gate-name">Add profile</span>
            </button>
          </li>
        )}
      </ul>
      {editable && <button
        className={`btn ${managing ? "btn--primary" : "btn--secondary"}`}
        type="button"
        data-action="manage-profiles"
        data-managing={managing}
      >
        {managing ? "Done" : "Manage profiles"}
      </button>}
      <button className="text-link" type="button" onClick={signOut}>Sign out</button>
    </div>
  );
}
export function ProfileMenu() {
  const active = activeProfile();
  const others = profiles().filter((profile) => profile.id !== active.id);
  return (
    <>
      <p className="menu-who">
        <Gel profile={active} />
        <span>{active.name}</span>
      </p>
      {!viewer?.kids && others.map((profile) => (
        <button
          key={profile.id}
          className="menu-item"
          type="button"
          data-action="choose-profile"
          data-profile={profile.id}
        >
          <Gel profile={profile} />
          <span>{profile.name}</span>
        </button>
      ))}
      <a className="menu-item" href="/profiles">
        <Icon name="edit" />
        <span>{others.length ? "Manage profiles" : "Profiles"}</span>
      </a>
      <a className="menu-item" href="/settings">
        <Icon name="tune" />
        <span>Settings</span>
      </a>
      <button className="menu-item" onClick={signOut}>Sign out</button>
      <button className="menu-item menu-item--keys" type="button" data-action="shortcuts">
        <Icon name="info" />
        <span>Keyboard shortcuts</span>
      </button>
    </>
  );
}
function ClearRow({ label, count, kind }: { label: string; count: number; kind: string }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="setting">
      <div>
        <h3>{label}</h3>
        <p>
          {count
            ? kind === "searches"
              ? plural(count, "search", "searches")
              : plural(count, "title")
            : "Nothing saved"}
        </p>
      </div>
      <button
        className={"btn btn--secondary btn--small" + (confirm ? " btn--danger" : "")}
        type="button"
        data-action="clear-data"
        data-kind={kind}
        disabled={!count}
        onClick={(event) => {
          if (!confirm) event.stopPropagation();
          setConfirm(!confirm);
        }}
      >
        {confirm ? "Clear for good" : "Clear"}
      </button>
    </div>
  );
}

export function Settings() {
  const { autoplayNext: autoplay, bestQuality } = useSyncExternalStore(subscribe, preferences, preferences);
  return (
    <>
      <PageHead title="Settings" sub={profiles().length > 1 ? `Profile: ${activeProfile().name}` : ""} />
      <div className="settings">
        <AccountSettings /><Arrange />
        <section>
          <h2>Playback</h2>
          <label className="setting">
            <span><b>TV mode</b><span>Larger controls on this device. Use arrows to move, OK to select and Back to return.</span></span>
            <input className="switch" type="checkbox" role="switch" defaultChecked={typeof document !== "undefined" && tvMode()}
              onChange={event => setTV(event.target.checked)} />
          </label>
          <label className="setting">
            <span>
              <b>Play the next episode</b>
              <span>Goes on by itself when an episode ends.</span>
            </span>
            <input
              className="switch"
              type="checkbox"
              role="switch"
              onChange={(event) => setPreferences({ autoplayNext: event.target.checked })}
              checked={autoplay}
            />
          </label>
          <label className="setting">
            <span>
              <b>Prefer highest quality</b>
              <span>Wait for all sources and try the highest resolution first. Leave off for faster automatic selection.</span>
            </span>
            <input className="switch" type="checkbox" role="switch" checked={bestQuality}
              onChange={event => setPreferences({ bestQuality: event.target.checked })} />
          </label>
        </section>
        <section>
          <h2>Your data</h2>
          <p className="settings-note">
            Changes sync to this profile across devices. Clearing data can’t be undone.
          </p>
          <ClearRow label="Watch history" count={Object.keys(readHistory()).length} kind="progress" />
          <ClearRow label="Ratings" count={Object.keys(readRatings()).length} kind="ratings" />
          <ClearRow label="My List" count={readList().length} kind="my-list" />
          <ClearRow label="Recent searches" count={recentSearches().length} kind="searches" />
        </section>
      </div>
    </>
  );
}
