import { useEffect, useState, useSyncExternalStore } from "react";
import type { TitleSummary } from "../../shared/types";
import {
  collections,
  nameList,
  deleteList,
  toggleCollection,
  preferences,
  subscribe,
  dismissEpisode,
} from "../core/store";
import { homeRows, customizeRow } from "../core/catalog";
import { watchPath } from "../core/router";
import { followed, releases, type Release } from "../core/notices";
import { Grid } from "../components/Cards";

export function Lists({ item }: { item?: TitleSummary }) {
  const lists = useSyncExternalStore(subscribe, collections, collections);
  const [open, setOpen] = useState(false);
  const [selected, select] = useState("");
  const add = () => {
    const id = nameList(prompt("List name") ?? "");
    if (!id) return;
    if (item) toggleCollection(id, item);
    select(id);
  };
  if (item)
    return (
      <>
        <button className="btn btn--secondary" onClick={() => setOpen(!open)} aria-expanded={open}>
          Lists
        </button>
        {open && (
          <div className="personal-tools">
            {Object.entries(lists).map(([id, list]) => (
              <button key={id} className="text-link" onClick={() => toggleCollection(id, item)}>
                {list.items.some((t) => t.id === item.id && t.mediaType === item.mediaType) ? "✓ " : "+ "}
                {list.name}
              </button>
            ))}
            <button className="text-link" onClick={add}>
              New list
            </button>
          </div>
        )}
      </>
    );
  const current = lists[selected];
  return (
    <section>
      <div className="personal-tools">
        {Object.entries(lists).map(([id, list]) => (
          <button
            key={id}
            className="btn btn--secondary"
            aria-pressed={selected === id}
            onClick={() => select(selected === id ? "" : id)}
          >
            {list.name} · {list.items.length}
          </button>
        ))}
        <button className="text-link" onClick={add}>
          + New list
        </button>
      </div>
      {current && (
        <>
          <div className="personal-tools">
            <h2>{current.name}</h2>
            <button
              className="text-link"
              onClick={() => nameList(prompt("Rename list", current.name) ?? "", selected)}
            >
              Rename
            </button>
            <button
              className="text-link"
              onClick={() => {
                if (confirm("Delete this list?")) deleteList(selected);
              }}
            >
              Delete
            </button>
          </div>
          {current.items.length ? (
            <Grid items={current.items} />
          ) : (
            <p>Open a title and choose Lists to add it here.</p>
          )}
          <h2 className="grid-title">My List</h2>
        </>
      )}
    </section>
  );
}

export function Arrange() {
  const { hiddenRows = [] } = useSyncExternalStore(subscribe, preferences, preferences);
  return (
    <details>
      <summary>Customize Home</summary>
      {homeRows(true).map((row, i, rows) => (
        <div className="setting" key={row.id}>
          <span>{row.title}</span>
          <div className="personal-tools">
            <button
              className="text-link"
              disabled={!i}
              aria-label={"Move up " + row.title}
              onClick={() => customizeRow(row.id, "up")}
            >
              ↑
            </button>
            <button
              className="text-link"
              disabled={i === rows.length - 1}
              aria-label={"Move down " + row.title}
              onClick={() => customizeRow(row.id, "down")}
            >
              ↓
            </button>
            <button className="text-link" onClick={() => customizeRow(row.id, "toggle")}>
              {hiddenRows.includes(row.id) ? "Show" : "Hide"}
            </button>
          </div>
        </div>
      ))}
    </details>
  );
}

export function HomeTools() {
  const [alerts, setAlerts] = useState<Release[]>([]);
  const ids = followed();
  useEffect(() => {
    let stopped = false;
    void releases(ids, () => stopped).then((rows) => {
      if (!stopped) setAlerts(rows);
    });
    return () => {
      stopped = true;
    };
  }, [ids]);
  return (
    <section className="home-tools">
      <div className="personal-tools">
        <button className="btn btn--secondary" data-action="play-something">
          Play something
        </button>
        <button className="text-link" data-action="handoff">
          Resume from another device
        </button>
      </div>
      {alerts.map((a) => (
        <div key={a.id} className="personal-tools">
          <a href={watchPath("tv", a.id, a.season, a.episode)}>
            New episode · {a.title} · {a.code}
          </a>
          <button
            className="text-link"
            onClick={() => {
              dismissEpisode(a.id, a.code);
              setAlerts(alerts.filter((r) => r !== a));
            }}
          >
            Dismiss
          </button>
        </div>
      ))}
    </section>
  );
}
