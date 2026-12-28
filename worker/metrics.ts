export function resolutionMetric(db: D1Database, cached: boolean, available: boolean, ms: number) {
  const event = available ? "resolved" : "empty";
  return db.prepare(`INSERT INTO playback_metrics VALUES (date('now'),?,?,1,?)
    ON CONFLICT(day,source,event) DO UPDATE SET count=count+1,total_ms=total_ms+excluded.total_ms`)
    .bind(cached ? "cached" : "uncached", event, ms).run();
}

export async function playbackMetric(db: D1Database, body: Record<string,unknown>) {
  const { stream, event, ms } = body;
  if (typeof stream !== "number" || !Number.isSafeInteger(stream) ||
      typeof event !== "string" || !["started","failed","stall","interrupted"].includes(event) ||
      typeof ms !== "number" || !Number.isSafeInteger(ms) || ms < 0 || ms > 600000) return false;
  const result = await db.prepare(`INSERT INTO playback_metrics
    SELECT date('now'),source,?,1,? FROM streams WHERE id=?
    ON CONFLICT(day,source,event) DO UPDATE SET count=count+1,total_ms=total_ms+excluded.total_ms`)
    .bind(event,ms,stream).run();
  return result.meta.changes > 0;
}

export async function dashboard(db: D1Database) {
  const results = await db.prepare(`SELECT source,event,sum(count) AS count,sum(total_ms) AS ms
    FROM playback_metrics WHERE day>=date('now','-6 days') GROUP BY source,event ORDER BY source`).all();
  return { rows: results.results };
}
