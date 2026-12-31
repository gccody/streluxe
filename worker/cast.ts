import { subtitleFile } from "./subtitles";
import { base64UrlEncode, textToBytes } from "./crypto";
import type { Env } from "./env";
import { handleStreamProxy } from "./streams";

const hash = async (key: string) =>
  base64UrlEncode(new Uint8Array(await crypto.subtle.digest("SHA-256", textToBytes(key))));
const extension = (format: string) => format === "hls" ? "m3u8" : format;
const reply = (value: object, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } });

export async function issueCast(db: D1Database, origin: string, session: string, stream: unknown) {
  if (stream === null) {
    await db.prepare("DELETE FROM cast_links WHERE session_hash=?").bind(session).run();
    return reply({});
  }
  if (typeof stream !== "number" || !Number.isSafeInteger(stream) || stream < 1)
    return reply({ error: "Choose a video." }, 400);

  const ticket = base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));
  // Check profile access in the same statement as the grant. A child can only
  // cast approved titles. A profile or family change revokes the grant.
  const link = await db.prepare(`INSERT INTO cast_links(session_hash,ticket_hash,stream_id,expires)
    SELECT s.token_hash,?,v.id,min(s.expires,unixepoch()+21600)
    FROM sessions s JOIN streams v ON v.id=? LEFT JOIN family f ON f.account_id=s.account_id
    WHERE s.token_hash=? AND s.expires>unixepoch() AND v.format IN ('mp4','webm','hls')
      AND (f.account_id IS NULL OR s.adult=1 OR EXISTS
        (SELECT 1 FROM json_each(f.allowed) WHERE value=(v.media_type || ':' || v.tmdb_id)))
    ON CONFLICT(session_hash) DO UPDATE SET ticket_hash=excluded.ticket_hash,
      stream_id=excluded.stream_id,expires=excluded.expires
    RETURNING expires,(SELECT format FROM streams WHERE id=stream_id) AS format`)
    .bind(await hash(ticket), stream, session).first<{ expires: number; format: string }>();
  if (!link) return reply({ error: "This video is unavailable for casting." }, 403);
  return reply({ url: origin + "/api/cast/" + ticket + "/video." + extension(link.format), expires: link.expires });
}

export async function receiver(request: Request, env: Env, path: string) {
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Range, Content-Type",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Expose-Headers": "Content-Range, Accept-Ranges, Content-Length",
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "sandbox; default-src 'none'",
    "X-Content-Type-Options": "nosniff",
  };
  const empty = (status: number) => new Response(null, { status, headers: cors });
  if (request.method === "OPTIONS") return empty(204);
  if (!["GET", "HEAD"].includes(request.method)) return empty(405);
  const match = /^\/api\/cast\/([\w-]{43})\/(?:video\.(mp4|webm|m3u8)|subtitles\/([\w-]+\.(?:srt|vtt)))$/.exec(path);
  if (!match) return empty(404);
  const digest = await hash(match[1]!);
  const grant = await env.DB.prepare(`SELECT v.id,v.format,s.token_hash FROM cast_links c
    JOIN sessions s ON s.token_hash=c.session_hash JOIN streams v ON v.id=c.stream_id
    JOIN accounts a ON a.id=s.account_id WHERE c.ticket_hash=? AND c.expires>unixepoch()
    AND s.expires>unixepoch() AND a.key_hash IS NOT NULL`)
    .bind(digest).first<{ id: number; format: string; token_hash: string }>();
  if (!grant || (!match[3] && extension(grant.format) !== match[2])) return empty(404);
  // HLS child paths stay under this grant, signed separately from ordinary
  // playback. The receiver never needs the browser cookie or upstream headers.
  const response = match[3] ? await subtitleFile(grant.token_hash, grant.id, match[3])
    : await handleStreamProxy(request, { ...env, STREAM_PROXY_SECRET: grant.token_hash + ":" + digest }, grant.id, path);
  if (!response.ok) {
    await response.body?.cancel();
    return empty(response.status);
  }
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(cors)) headers.set(k, v);
  if (!match[3] && grant.format !== "hls") headers.set("Content-Type", "video/" + grant.format);
  return new Response(response.body, { status: response.status, headers });
}
