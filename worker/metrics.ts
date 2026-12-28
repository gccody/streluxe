export function resolutionMetric(db: D1Database, cached: boolean, available: boolean, ms: number) {
  const event = available ? "resolved" : "empty";
  return db
    .prepare(
      `INSERT INTO playback_metrics VALUES (date('now'),?,?,1,?)
    ON CONFLICT(day,source,event) DO UPDATE SET count=count+1,total_ms=total_ms+excluded.total_ms`,
    )
    .bind(cached ? "cached" : "uncached", event, ms)
    .run();
}

export async function playbackMetric(db: D1Database, body: Record<string, unknown>) {
  const { stream, event, ms } = body;
  if (
    typeof stream !== "number" ||
    !Number.isSafeInteger(stream) ||
    typeof event !== "string" ||
    !["started", "failed", "stall", "interrupted", "buffered", "watched", "recovered", "fallback"].includes(
      event,
    ) ||
    typeof ms !== "number" ||
    !Number.isSafeInteger(ms) ||
    ms < 0 ||
    ms > 600000
  )
    return false;
  const platform = body.platform === "ios" || body.platform === "android" ? body.platform : "web";
  const bucket = event === "started" ? Math.ceil(ms / 250) * 250 : 0;
  const result = await db
    .prepare(
      `INSERT INTO playback_samples
    SELECT date('now'),source,?,?,?,1,? FROM streams WHERE id=?
    ON CONFLICT(day,source,platform,event,bucket) DO UPDATE SET count=count+1,total_ms=total_ms+excluded.total_ms`,
    )
    .bind(platform, event, bucket, ms, stream)
    .run();
  return result.meta.changes > 0;
}

export async function dashboard(db: D1Database) {
  const results = await db
    .prepare(
      `SELECT day,source,platform,event,bucket,count,total_ms AS ms
    FROM playback_samples WHERE day>=date('now','-6 days')
    UNION ALL SELECT day,source,'server',event,0,count,total_ms FROM playback_metrics
    WHERE day>=date('now','-6 days') AND event IN ('resolved','empty') ORDER BY day,source`,
    )
    .all();
  return { rows: results.results };
}
