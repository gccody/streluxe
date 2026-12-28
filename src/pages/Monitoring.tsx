import { useEffect, useState } from "react";
import { accountRequest } from "../core/account";

interface Sample {
  day: string;
  platform: string;
  bucket: number;
  source: string;
  event: string;
  count: number;
  ms: number;
}
const percent = (good: number, total: number) => (total ? Math.round((good / total) * 100) + "%" : "—");
const average = (ms: number, count: number) => (count ? (ms / count / 1000).toFixed(2) + " s" : "—");

export function Monitoring() {
  const [data, setData] = useState<Sample[]>([]);
  const [state, setState] = useState("Loading…");
  async function refresh() {
    setState("Loading…");
    try {
      const { rows } = await accountRequest<{ rows: Sample[] }>("metrics");
      setData(rows);
      setState(rows.length ? "" : "No samples yet. Play a title to get started.");
    } catch {
      setState("Couldn’t load playback data.");
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  const [platform, setPlatform] = useState("all");
  const playback = data.filter(
    (r) => (platform === "all" || r.platform === platform) && !["resolved", "empty"].includes(r.event),
  );
  const lookup = data.filter((r) => ["resolved", "empty"].includes(r.event));
  const sum = (rows: Sample[], event?: string, key: "count" | "ms" = "count") =>
    rows.reduce((n, r) => n + (!event || event === r.event ? r[key] : 0), 0);
  const started = sum(playback, "started");
  const attempts = started + sum(playback, "failed");
  const distribution = playback
    .filter((r) => r.event === "started" && r.bucket >= 0)
    .sort((a, b) => a.bucket - b.bucket);
  function percentile(p: number) {
    let rank = Math.ceil(sum(distribution) * p);
    for (const row of distribution) if ((rank -= row.count) <= 0) return (row.bucket / 1000).toFixed(2) + " s";
    return "—";
  }
  const watched = sum(playback, "watched", "ms");
  const days = [...new Set(playback.map((r) => r.day))].sort();
  const sources = [...new Set(playback.map((r) => r.source))];
  const rate = (rows: Sample[]) => sum(rows, "started") / (sum(rows, "started") + sum(rows, "failed"));
  const alerts = sources.filter((source) => {
    const samples = playback.filter((r) => r.source === source && ["started", "failed"].includes(r.event));
    const latest = samples.filter((r) => r.day === days.at(-1));
    const prior = samples.filter((r) => r.day !== days.at(-1));
    return sum(latest) >= 5 && sum(prior) >= 5 && rate(prior) - rate(latest) >= 0.2;
  });
  return (
    <section className="monitor">
      <div className="setting">
        <h2>Playback health</h2>
        <button className="text-link" onClick={refresh} disabled={state === "Loading…"}>
          Refresh
        </button>
      </div>
      <p className="settings-note">
        Last 7 days including today (UTC). Each source tried counts as one attempt. Startup includes source lookup
        and fallback time.
      </p>
      <label>
        Player{" "}
        <select value={platform} onChange={(e) => setPlatform(e.target.value)}>
          {["all", "web", "ios", "android"].map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
      </label>
      {alerts.map((s) => (
        <p role="alert" key={s}>
          {s} start success dropped by at least 20 percentage points on {days.at(-1)}.
        </p>
      ))}
      {state && <p role="status">{state}</p>}
      <div className="totals">
        <div>
          <b>{percent(started, attempts)}</b>Start success
        </div>
        <div>
          <b>{average(sum(playback, "started", "ms"), started)}</b>Mean startup
        </div>
        <div>
          <b>{sum(playback, "stall")}</b>Buffering events
        </div>
        <div>
          <b>{sum(lookup, "empty")}</b>Empty lookups
        </div>
      </div>
      <p className="settings-note">
        Startup (250 ms buckets) · median {percentile(0.5)} · p95 {percentile(0.95)} · Fallback success{" "}
        {percent(sum(playback, "recovered"), sum(playback, "fallback"))} · Buffering{" "}
        {watched ? ((3600 * sum(playback, "buffered", "ms")) / watched).toFixed(1) + " s/hour" : "—"}
      </p>
      <details>
        <summary>Daily start success</summary>
        {days.map((day) => {
          const rows = playback.filter((r) => r.day === day);
          return (
            <p key={day}>
              {day} · {percent(sum(rows, "started"), sum(rows, "started") + sum(rows, "failed"))}{" "}
              <meter min={0} max={1} value={rate(rows) || 0} />
            </p>
          );
        })}
      </details>
      <div className="metrics-table" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th>Source</th>
              <th>Starts</th>
              <th>Failed</th>
              <th>Startup</th>
              <th>Stalls</th>
              <th>Stopped early¹</th>
            </tr>
          </thead>
          <tbody>
            {[...new Set(playback.map((r) => r.source))].map((source) => {
              const rows = playback.filter((r) => r.source === source);
              const starts = sum(rows, "started");
              return (
                <tr key={source}>
                  <th>{source}</th>
                  <td>{starts}</td>
                  <td>{sum(rows, "failed")}</td>
                  <td>{average(sum(rows, "started", "ms"), starts)}</td>
                  <td>{sum(rows, "stall")}</td>
                  <td>{sum(rows, "interrupted")}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="settings-note">¹ Source errors after playback started. Closing the player doesn’t count.</p>
      {["cached", "uncached"].map((source) => {
        const rows = lookup.filter((r) => r.source === source);
        return (
          <p key={source}>
            {source === "cached" ? "Cached" : "Uncached"} · {sum(rows)} lookups ·{" "}
            {percent(sum(rows, "resolved"), sum(rows))} available ·{" "}
            {average(sum(rows, undefined, "ms"), sum(rows))} average
          </p>
        );
      })}
    </section>
  );
}
