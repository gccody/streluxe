import { dashboard, playbackMetric } from "./metrics";
import type { Env } from "./env";
import { base64UrlEncode, textToBytes } from "./crypto";

const lifetime = 30 * 86400;
const now = () => Math.floor(Date.now() / 1000);
const token = () => base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));
const digest = async (secret: string) =>
  base64UrlEncode(new Uint8Array(await crypto.subtle.digest("SHA-256", textToBytes(secret))));

interface Account { id: string; name: string }

function reply(data: unknown, status = 200, cookie?: string) {
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  if (cookie) headers.set("Set-Cookie", cookie);
  return Response.json(data, { status, headers });
}

const error = (message: string, status = 400) => reply({ error: message }, status);
const denied = () => error("Sign in to continue.", 401);

function cookieName(request: Request) {
  const url = new URL(request.url);
  return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    ? "local_session" : "__Host-session";
}

function cookie(request: Request, value: string) {
  const name = cookieName(request);
  return name + "=" + value + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" +
    (value ? lifetime : 0) + (name === "local_session" ? "" : "; Secure");
}

export async function sessionHash(request: Request) {
  const prefix = cookieName(request) + "=";
  const value = request.headers.get("Cookie")?.split(";").map(s => s.trim())
    .find(s => s.startsWith(prefix))?.slice(prefix.length);
  return value && /^[\w-]{43}$/.test(value) ? digest(value) : null;
}

export async function currentAccount(request: Request, env: Env): Promise<Account | null> {
  const hash = await sessionHash(request);
  if (!hash) return null;
  return env.DB.prepare(`SELECT id, name FROM accounts JOIN sessions ON account_id = id
    WHERE token_hash = ? AND expires > ? AND key_hash IS NOT NULL`).bind(hash, now()).first<Account>();
}

async function signIn(request: Request, db: D1Database, action: string, secret: unknown) {
  if (typeof secret !== "string" || !/^[\w-]{43}$/.test(secret)) return error("Invalid key or link.", 401);
  const hash = await digest(secret);
  const key = action === "accept" ? token() : null;
  const keyHash = key ? await digest(key) : hash;
  // Only one request can exchange this invitation, even on simultaneous opens.
  if (key) {
    const claimed = await db.prepare(`UPDATE accounts SET key_hash=?, invite_hash=NULL, invite_until=NULL
      WHERE invite_hash=? AND invite_until>? RETURNING id`).bind(keyHash, hash, now()).first();
    if (!claimed) return error("This invitation expired or was already used. Ask for a new link.", 401);
  }
  const session = token();
  const created = await db.prepare(`INSERT INTO sessions (token_hash, account_id, expires)
    SELECT ?, id, ? FROM accounts WHERE key_hash=? RETURNING account_id`)
    .bind(await digest(session), now() + lifetime, keyHash).first();
  if (!created) return error("That sign-in key is invalid.", 401);
  return reply({ key }, 200, cookie(request, session));
}

async function manage(db: D1Database, action: string, body: Record<string, unknown>) {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const id = typeof body.id === "string" ? body.id : "";
  if (action === "invite") {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,39}$/.test(name)) return error("Use 1–40 letters, numbers, spaces, dots, underscores or dashes.");
  } else if (!id || id === "owner") return error("Choose a member.");
  const invite = action === "revoke" ? null : token();
  const hash = invite && await digest(invite);
  const until = invite ? now() + 86400 : null;
  if (action === "invite") {
    const created = await db.prepare(`INSERT INTO accounts (id,name,invite_hash,invite_until)
      VALUES (?,?,?,?) ON CONFLICT(name) DO NOTHING RETURNING id`)
      .bind(crypto.randomUUID(), name, hash, until).first();
    if (!created) return error("That account already exists.", 409);
  } else {
    const [updated] = await db.batch([
      db.prepare("UPDATE accounts SET key_hash=NULL, invite_hash=?, invite_until=? WHERE id=? AND id!='owner'")
        .bind(hash, until, id),
      db.prepare("DELETE FROM sessions WHERE account_id=?").bind(id),
    ]);
    if (!updated.meta.changes) return error("Account not found.", 404);
  }
  return reply({ invite });
}

export async function accountApi(request: Request, env: Env, action: string) {
  const db = env.DB;
  const url = new URL(request.url);
  if (request.method === "GET") {
    const account = await currentAccount(request, env);
    if (!account) return denied();
    if (action === "me") return reply(account);
    if (action === "data") {
      const rows = await db.prepare("SELECT field,value,revision FROM viewer_data WHERE account_id=?")
        .bind(account.id).all();
      return reply({ id: account.id, rows: rows.results });
    }
    if (action === "metrics" && account.id === "owner") return reply(await dashboard(db));
    if (action === "members" && account.id === "owner") {
      const rows = await db.prepare(`SELECT id,name,invite_until,key_hash IS NOT NULL AS active
        FROM accounts WHERE id!='owner' ORDER BY name`).all();
      return reply({ members: rows.results });
    }
    return error("Forbidden", 403);
  }
  if (request.method !== "POST") return error("Method not allowed", 405);
  if (request.headers.get("Origin") !== url.origin || request.headers.get("Content-Type") !== "application/json") {
    return error("Use the same site.", 403);
  }
  const publicAction = action === "accept" || action === "login";
  const account = publicAction ? null : await currentAccount(request, env);
  if (!publicAction && !account) return denied();
  const max = action === "data" ? 1_000_000 : 2048;
  if (Number(request.headers.get("Content-Length")) > max) return error("Too large", 413);
  const raw = await request.text();
  if (raw.length > max) return error("Too large", 413);
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
  } catch { return error("Invalid request."); }

  if (!account) return signIn(request, db, action, body.secret);
  // A tab left open across an account switch must never write into the new account.
  if (body.account !== account.id) return error("Account changed. Reload this page.", 409);
  if (action === "metric") return await playbackMetric(db, body) ? reply({}) : error("Invalid sample.");
  if (action === "logout") {
    await db.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await sessionHash(request)).run();
    return reply({}, 200, cookie(request, ""));
  }
  if (action === "data") {
    const { field, value, revision } = body;
    if (typeof field !== "string" || !/^(profiles|(?:[a-z0-9]{1,40}:)?(my-list|progress|ratings|prefs|searches))$/.test(field)
      || typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0
      || !(value === null || typeof value === "object")) return error("Invalid profile data.");
    if (field === "profiles" && (!Array.isArray(value) || value.length < 1 || value.length > 5 ||
      value.some(p => !p || typeof p.id !== "string" || !/^[a-z0-9]{1,40}$/.test(p.id) ||
        typeof p.name !== "string" || p.name.length > 20))) return error("Invalid profiles.");
    const encoded = JSON.stringify(value);
    const saved = revision === 0
      ? await db.prepare(`INSERT INTO viewer_data VALUES (?,?,?,1)
          ON CONFLICT DO NOTHING RETURNING revision`).bind(account.id, field, encoded).first()
      : await db.prepare(`UPDATE viewer_data SET value=?,revision=revision+1
          WHERE account_id=? AND field=? AND revision=? RETURNING revision`)
          .bind(encoded, account.id, field, revision).first();
    return saved ? reply(saved) : error("Changed on another device. Reload before editing.", 409);
  }
  if (account.id !== "owner") return error("Owner access required.", 403);
  if (["invite", "reissue", "revoke"].includes(action)) return manage(db, action, body);
  return error("Not found", 404);
}
