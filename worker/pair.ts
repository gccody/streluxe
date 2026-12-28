import { encode } from "fast-png";
import { toQR } from "toqr";
import { base64UrlEncode, textToBytes } from "./crypto";

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const hash = async (value: string) =>
  base64UrlEncode(new Uint8Array(await crypto.subtle.digest("SHA-256", textToBytes(value))));
const reply = (body: object, status = 200) => Response.json(body, {status, headers: {"Cache-Control":"private, no-store"}});
const unavailable = () => reply({error:"Code expired or unavailable. Request a new one."}, 410);

// One small PNG for the browser and both native TV clients. The four-module
// white border must stay visible, even on a dark screen.
function qrImage(text: string) {
  const modules = toQR(text);
  const size = Math.sqrt(modules.length);
  const scale = 6;
  const width = (size + 8) * scale;
  const data = new Uint8Array(width * width).fill(255);
  for (let i = 0; i < modules.length; i++) if (modules[i]) {
    const offset = (Math.floor(i / size) + 4) * scale * width + (i % size + 4) * scale;
    for (let j = offset; j < offset + width * scale; j += width) data.fill(0, j, j + scale);
  }
  const png = encode({width, height: width, channels: 1, data});
  return btoa(String.fromCharCode(...png));
}

export async function beginPair(db: D1Database, request: Request, device: unknown) {
  if (typeof device !== "string" || !["Roku","Apple TV","Android TV","Web browser"].includes(device))
    return reply({error:"Unknown device."}, 400);
  const site = new URL(request.url).origin;
  const code = Array.from(crypto.getRandomValues(new Uint8Array(10)), n => alphabet[n % 32]).join("");
  const proof = base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));
  const requester = await hash(request.headers.get("CF-Connecting-IP") ?? "local");
  await db.prepare("DELETE FROM device_sign_ins WHERE expires<=unixepoch()").run();
  const row = await db.prepare(`INSERT INTO device_sign_ins(code,proof_hash,site,device,requester,expires)
    SELECT ?,?,?,?,?,unixepoch()+180 WHERE
    (SELECT count(*) FROM device_sign_ins WHERE requester=? AND expires>unixepoch())<20
    RETURNING expires`).bind(code,await hash(proof),site,device,requester,requester).first<{expires:number}>();
  if (!row) return reply({error:"Too many sign-in requests. Try again in three minutes."},429);
  return reply({code,proof,expires:row.expires,image:qrImage(site + "/#pair=" + code)});
}

export async function reviewPair(db: D1Database, site: string, code: unknown, approver: string | null) {
  if (typeof code !== "string" || !/^[A-HJ-NP-Z2-9]{10}$/.test(code)) return unavailable();
  const pending = "WHERE code=? AND site=? AND expires>unixepoch() AND approver IS NULL";
  const result = approver
    ? await db.prepare("UPDATE device_sign_ins SET approver=? " + pending + " RETURNING device").bind(approver,code,site).first()
    : await db.prepare("SELECT device FROM device_sign_ins " + pending).bind(code,site).first();
  return result ? reply(result) : unavailable();
}

// Only the original display holds the proof. Claim once, even on concurrent polls.
// Session creation rechecks the approving session and starts with adult access off.
export async function claimPair(db: D1Database, site: string, proof: unknown): Promise<Response | string> {
  if (typeof proof !== "string" || !/^[\w-]{43}$/.test(proof)) return unavailable();
  const digest = await hash(proof);
  const valid = "WHERE proof_hash=? AND site=? AND expires>unixepoch()";
  const row = await db.prepare("SELECT approver FROM device_sign_ins " + valid).bind(digest,site).first<{approver:string|null}>();
  if (!row) return unavailable();
  if (!row.approver) return reply({pending:true});
  const claimed = await db.prepare("DELETE FROM device_sign_ins " + valid + " RETURNING approver")
    .bind(digest,site).first<{approver:string}>();
  return claimed?.approver ?? unavailable();
}
