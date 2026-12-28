import { useEffect, useState } from "react";
import { accountRequest } from "../core/account";

interface Sample { source: string; event: string; count: number; ms: number }
const percent = (good: number, total: number) => total ? Math.round(good / total * 100) + "%" : "—";
const average = (ms: number, count: number) => count ? (ms / count / 1000).toFixed(2) + " s" : "—";

export function Monitoring() {
  const [data,setData] = useState<Sample[]>([]);
  const [state,setState] = useState("Loading…");
  async function refresh() {
    setState("Loading…");
    try {
      const { rows } = await accountRequest<{rows: Sample[]}>("metrics");
      setData(rows);
      setState(rows.length ? "" : "No samples yet. Play a title to get started.");
    } catch { setState("Couldn’t load playback data."); }
  }
  useEffect(() => { void refresh(); }, []);
  const playback = data.filter(r => !["resolved","empty"].includes(r.event));
  const lookup = data.filter(r => ["resolved","empty"].includes(r.event));
  const sum = (rows: Sample[], event?: string, key: "count" | "ms" = "count") =>
    rows.reduce((n,r) => n + (!event || event === r.event ? r[key] : 0),0);
  const started = sum(playback,"started");
  const attempts = started + sum(playback,"failed");
  return <section className="monitor">
    <div className="setting"><h2>Playback health</h2>
      <button className="text-link" onClick={refresh} disabled={state === "Loading…"}>Refresh</button></div>
    <p className="settings-note">Last 7 days including today (UTC). Each source tried counts as one attempt. Startup includes source lookup and fallback time.</p>
    {state && <p role="status">{state}</p>}
    <div className="totals">
      <div><b>{percent(started,attempts)}</b>Start success</div>
      <div><b>{average(sum(playback,"started","ms"),started)}</b>Mean startup</div>
      <div><b>{sum(playback,"stall")}</b>Buffering events</div>
      <div><b>{sum(lookup,"empty")}</b>Empty lookups</div>
    </div>
    <div className="metrics-table" tabIndex={0}>
      <table><thead><tr><th>Source</th><th>Starts</th><th>Failed</th><th>Startup</th><th>Stalls</th><th>Stopped early¹</th></tr></thead>
        <tbody>{[...new Set(playback.map(r => r.source))].map(source => {
          const rows = playback.filter(r => r.source === source);
          const starts = sum(rows,"started");
          return <tr key={source}><th>{source}</th><td>{starts}</td><td>{sum(rows,"failed")}</td>
            <td>{average(sum(rows,"started","ms"),starts)}</td><td>{sum(rows,"stall")}</td><td>{sum(rows,"interrupted")}</td></tr>;
        })}</tbody>
      </table>
    </div>
    <p className="settings-note">¹ Source errors after playback started. Closing the player doesn’t count.</p>
    {["cached","uncached"].map(source => {
      const rows = lookup.filter(r => r.source === source);
      return <p key={source}>{source === "cached" ? "Cached" : "Uncached"} · {sum(rows)} lookups · {percent(sum(rows,"resolved"),sum(rows))} available · {average(sum(rows,undefined,"ms"),sum(rows))} average</p>;
    })}
  </section>;
}
