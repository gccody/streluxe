// Only someone with direct D1 access can bootstrap or recover the owner.
import { randomBytes, createHash } from "node:crypto";
import { spawnSync } from "node:child_process";

const [origin, ...flags] = process.argv.slice(2);
if (!origin || !URL.canParse(origin)) throw Error("Pass the site origin and optionally --remote or --reset.");
const site = new URL(origin);
const remote = flags.includes("--remote");
if (site.origin !== origin || (remote ? site.protocol !== "https:" : !["localhost","127.0.0.1"].includes(site.hostname))) {
  throw Error("Use a local origin, or an HTTPS origin with --remote. Omit the trailing slash.");
}
const invite = randomBytes(32).toString("base64url");
const hash = createHash("sha256").update(invite).digest("base64url");
const reset = flags.includes("--reset");
const command = `INSERT INTO accounts(id,name,invite_hash,invite_until)
VALUES ('owner','Owner','${hash}',unixepoch()+86400)${reset ? `
ON CONFLICT(id) DO UPDATE SET key_hash=NULL,invite_hash=excluded.invite_hash,invite_until=excluded.invite_until;
DELETE FROM sessions WHERE account_id='owner'` : ""};`;
const result = spawnSync("node_modules/.bin/wrangler", ["d1", "execute", "streluxe-db",
  remote ? "--remote" : "--local",
  ...(!remote && process.env.STRELUXE_TEST_STATE ? ["--persist-to", process.env.STRELUXE_TEST_STATE] : []), "--command", command], { stdio: "inherit" });
if (result.status !== 0) process.exit(1);
console.log("Private owner invitation (one use, expires in 24 hours)\n" + origin + "/#invite=" + invite);
