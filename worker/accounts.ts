import { beginPair, claimPair, reviewPair } from "./pair";
import { tvHistory } from "./history";
import { issueCast } from "./cast";
import { dashboard, playbackMetric } from "./metrics";
import type { Env } from "./env";
import { base64UrlEncode, textToBytes } from "./crypto";

const lifetime = 30 * 86400;
const now = () => Math.floor(Date.now() / 1000);
const token = () => base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));
const digest = async (secret: string) =>
  base64UrlEncode(new Uint8Array(await crypto.subtle.digest("SHA-256", textToBytes(secret))));

interface Account { id: string; name: string; kids:string|null; adult:number }
async function verifier(pin:string,salt:string) {
  const key = await crypto.subtle.importKey("raw",textToBytes(pin),"PBKDF2",false,["deriveBits"]);
  return base64UrlEncode(new Uint8Array(await crypto.subtle.deriveBits({
    name:"PBKDF2",hash:"SHA-256",salt:textToBytes(salt),iterations:100000
  },key,256)));
}

async function family(request:Request,db:D1Database,account:Account,action:string,body:Record<string,unknown>) {
  const session = await sessionHash(request);
  if (action==="profile" && account.kids && body.profile===account.kids) {
    await db.prepare("UPDATE sessions SET adult=0 WHERE token_hash=?").bind(session).run();
    return reply({});
  }
  const {pin,kids,allowed} = body;
  if (typeof pin!=="string" || !/^[0-9]{4,8}$/.test(pin)) return error("Enter a 4–8 digit PIN.");
  if (account.kids) {
    const check = await db.prepare(`UPDATE family SET attempts=CASE WHEN retry_at<=unixepoch() THEN 1 ELSE attempts+1 END,
      retry_at=CASE WHEN retry_at<=unixepoch() THEN unixepoch()+300 ELSE retry_at END
      WHERE account_id=? AND (attempts<5 OR retry_at<=unixepoch()) RETURNING salt,verifier`)
      .bind(account.id).first<{salt:string;verifier:string}>();
    if (!check) return error("Try again in five minutes.",429);
    if (await verifier(pin,check.salt)!==check.verifier) return error("Incorrect PIN.",403);
    await db.prepare("UPDATE family SET attempts=0 WHERE account_id=?").bind(account.id).run();
  }
  if (action==="profile") {
    await db.prepare("UPDATE sessions SET adult=1 WHERE token_hash=?").bind(session).run();
    return reply({});
  }
  if (kids===null && account.kids) {
    await db.prepare("DELETE FROM family WHERE account_id=?").bind(account.id).run();
    return reply({});
  }
  if (typeof kids!=="string" || !/^[a-z0-9]{1,40}$/.test(kids) || !Array.isArray(allowed) ||
      allowed.some(v=>typeof v!=="string" || !/^(movie|tv):[0-9]+$/.test(v))) return error("Choose a child profile and approved titles.");
  const profiles = await db.prepare("SELECT value FROM viewer_data WHERE account_id=? AND field='profiles'").bind(account.id).first<{value:string}>();
  const all: {id:string}[] = JSON.parse(profiles?.value ?? "[]");
  if (all.length<2 || !all.some(p => p.id===kids)) return error("Save a separate child profile first.");
  const salt=token();
  const list=JSON.stringify(allowed);
  const write=account.kids ? db.prepare("UPDATE family SET kids=?,allowed=? WHERE account_id=?").bind(kids,list,account.id)
    : db.prepare("INSERT INTO family(account_id,salt,verifier,kids,allowed) VALUES(?,?,?,?,?)")
      .bind(account.id,salt,await verifier(pin,salt),kids,list);
  await db.batch([write,db.prepare("UPDATE sessions SET adult=0 WHERE account_id=?").bind(account.id)]);
  return reply({});
}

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
  return env.DB.prepare(`SELECT id, name, kids, adult FROM accounts JOIN sessions ON sessions.account_id = id LEFT JOIN family ON family.account_id=id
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

function profileOf(field:string) { return field.includes(":") ? field.split(":")[0] : "main"; }

export async function accountApi(request: Request, env: Env, action: string) {
  const db = env.DB;
  const url = new URL(request.url);
  if (request.method === "GET") {
    const account = await currentAccount(request, env);
    if (!account) return denied();
    if (action === "me") return reply(account);
    if (action === "ranking") {
      const platform=url.searchParams.get("platform");
      if (!["ios","android","web"].includes(platform ?? "")) return error("Unknown platform.");
      const rows=await db.prepare(`SELECT source,
        SUM(CASE WHEN event='started' THEN count ELSE 0 END) starts,
        SUM(CASE WHEN event='started' THEN total_ms ELSE 0 END) startup,
        SUM(CASE WHEN event IN ('failed','interrupted') THEN count ELSE 0 END) failures,
        SUM(CASE WHEN event='stall' THEN count ELSE 0 END) stalls
        FROM playback_samples WHERE day>=date('now','-6 days') AND platform=?
        GROUP BY source HAVING starts+failures>=5`).bind(platform).all();
      return reply(rows.results);
    }
    if (action === "data") {
      const rows = await db.prepare("SELECT field,value,revision FROM viewer_data WHERE account_id=?")
        .bind(account.id).all();
      const visible = account.kids && !account.adult ? rows.results.filter(row =>
        row.field==="profiles" || profileOf(String(row.field))===account.kids) : rows.results;
      return reply({ id: account.id, rows:visible });
    }
    if (account.kids && !account.adult) return error("Parent PIN required.",403);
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
  const publicAction = ["accept", "login", "pair-start", "pair-poll"].includes(action);
  const account = publicAction ? null : await currentAccount(request, env);
  if (!publicAction && !account) return denied();
  const max = action === "data" || action === "family" ? 1_000_000 : action === "tv-history" ? 65536 : 2048;
  if (Number(request.headers.get("Content-Length")) > max) return error("Too large", 413);
  const raw = await request.text();
  if (raw.length > max) return error("Too large", 413);
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
  } catch { return error("Invalid request."); }

  if (action === "pair-start") return beginPair(db, request, body.device);
  if (action === "pair-poll") {
    const approver = await claimPair(db, url.origin, body.proof);
    if (typeof approver !== "string") return approver;
    const session = token();
    const created = await db.prepare(`INSERT INTO sessions(token_hash,account_id,expires)
      SELECT ?,s.account_id,? FROM sessions s JOIN accounts a ON a.id=s.account_id
      LEFT JOIN family f ON f.account_id=s.account_id
      WHERE s.token_hash=? AND s.expires>unixepoch() AND a.key_hash IS NOT NULL
        AND (f.account_id IS NULL OR s.adult=1) RETURNING account_id`)
      .bind(await digest(session), now()+lifetime, approver).first();
    if (!created) return error("Approval expired. Request a new code.", 410);
    return reply({pending:false}, 200, cookie(request, session));
  }
  if (!account) return signIn(request, db, action, body.secret);
  // A tab left open across an account switch must never write into the new account.
  if (body.account !== account.id) return error("Account changed. Reload this page.", 409);
  if (action==="family" || action==="profile") return family(request,db,account,action,body);
  if (action === "pair-info" || action === "pair-approve") {
    if (account.kids && !account.adult) return error("Parent PIN required.",403);
    return reviewPair(db, url.origin, body.code, action === "pair-approve" ? (await sessionHash(request))! : null);
  }
  if (action === "tv-history") return tvHistory(db, account, body);
  if (action === "cast") return issueCast(db, url.origin, (await sessionHash(request))!, body.stream);
  if (action === "metric") return await playbackMetric(db, body) ? reply({}) : error("Invalid sample.");
  if (action === "logout") {
    await db.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await sessionHash(request)).run();
    return reply({}, 200, cookie(request, ""));
  }
  if (account.kids && !account.adult && (action!=="data" || body.field==="profiles")) return error("Parent PIN required.",403);
  if (action === "data") {
    const { field, value, revision } = body;
    if (typeof field !== "string" || !/^(profiles|(?:[a-z0-9]{1,40}:)?(my-list|progress|ratings|prefs|searches|library|markers|notices))$/.test(field)
      || typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0
      || !(value === null || typeof value === "object")) return error("Invalid profile data.");
    if (field === "profiles" && (!Array.isArray(value) || value.length < 1 || value.length > 5 ||
      value.some(p => !p || typeof p.id !== "string" || !/^[a-z0-9]{1,40}$/.test(p.id) ||
        typeof p.name !== "string" || p.name.length > 20))) return error("Invalid profiles.");
    if (account.kids && !account.adult && profileOf(field)!==account.kids) return error("Parent PIN required.",403);
    if (account.kids && field==="profiles" && Array.isArray(value) &&
      (value.length<2 || !value.some(p=>p.id===account.kids))) return error("Disable parental controls before removing these profiles.");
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
