import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import type { Env } from "../worker/env";
import worker from "../worker/index";
import { resolveWatch } from "../worker/streams";
import { patience, recordPlayback, selectStreams } from "../src/player/selection";
import type { WatchStream } from "../shared/types";

// Exercise the actual SQL and unique constraints with an isolated SQLite database.
async function database() {
  const db = new Database(":memory:");
  for (const file of ["0001_init", "0002_accounts", "0003_metrics","0004_playback","0005_family"]) {
    db.exec(await Bun.file(import.meta.dir + "/../migrations/" + file + ".sql").text());
  }
  const prepare = (sql: string, args: any[] = []) => ({
    bind: (...values: any[]) => prepare(sql, values),
    first: async () => db.query(sql).get(...args),
    all: async () => ({ results: db.query(sql).all(...args) }),
    run: async () => ({ meta: db.query(sql).run(...args) }),
  });
  const env = { DB: { prepare, batch: (items: ReturnType<typeof prepare>[]) =>
    Promise.all(items.map(i => i.run())) } } as unknown as Env;
  return { db, env };
}

test("private by default, including streams and unconfigured administration", async () => {
  const { db, env } = await database();
  const request = (path: string, init?: RequestInit) =>
    worker.fetch(new Request("https://example.test/api/" + path, init), env, {} as ExecutionContext);
  for (const path of ["home","providers","config","stream/1","watch/tv/1","account/data","account/me"]) {
    expect((await request(path)).status).toBe(401);
  }
  expect((await request("sources")).status).toBe(403);
  expect((await request("internal/probe",{method:"POST"})).status).toBe(403);
  const secret = "z".repeat(43);
  const hash = new Bun.CryptoHasher("sha256").update(secret).digest("base64url");
  db.run("INSERT INTO accounts(id,name,invite_hash,invite_until) VALUES ('owner','Owner',?,0)", [hash]);
  const accept = () => request("account/accept", {method:"POST",headers:{
    Origin:"https://example.test","Content-Type":"application/json"
  }, body:JSON.stringify({secret})});
  expect((await accept()).status).toBe(401);
  db.run("UPDATE accounts SET invite_until=unixepoch()+60");
  const claimed = await accept();
  const cookie = claimed.headers.get("Set-Cookie")!;
  for (const flag of ["Secure","HttpOnly","SameSite=Lax","__Host-session="]) expect(cookie).toContain(flag);
  expect((await accept()).status).toBe(401);
  const headers = { Cookie:cookie.split(";")[0]! };
  const home = await request("home",{headers});
  expect(home.status).toBe(200);
  expect(home.headers.get("Cache-Control")).toContain("no-store");
  db.run("UPDATE sessions SET expires=0");
  expect((await request("home",{headers})).status).toBe(401);
  db.close();
});

test("an early verified offer plays while another provider is outstanding", async () => {
  const { db, env } = await database();
  env.BROWSER_RESOLVER_URL = "https://resolver.test";
  env.BROWSER_TOKEN = "test";
  const original = globalThis.fetch;
  let release!: () => void;
  const slow = new Promise<void>(resolve => { release = resolve; });
  let finished = false;
  const tasks: Promise<unknown>[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("https://resolver.test/vidcore/")) return new Response("https://moon.goldenkite.top/vd/test/master.m3u8");
    if (url.startsWith("https://moon.goldenkite.top/")) return new Response("#EXTM3U\n#EXTINF:3000,\nfilm.ts");
    if (url.startsWith("https://resolver.test/vidnest/")) {
      await slow;
      finished = true;
      return new Response("https://ss-cf.ehgfdas.workers.dev/hls/test/master.m3u8");
    }
    if (url.startsWith("https://ss-cf.ehgfdas.workers.dev/")) return new Response("#EXTM3U\n#EXTINF:3000,\nfilm.ts");
    return new Response("", {status:404});
  }) as typeof fetch;
  const params = { mediaType:"movie" as const,tmdb:99999999,ep:null,title:"Test",runtime:50,
    ctx: { waitUntil: (task: Promise<unknown>) => tasks.push(task) } as unknown as ExecutionContext };
  try {
    const first = await resolveWatch(env,{...params,fast:true});
    expect(first.partial).toBe(true);
    expect(finished).toBe(false);
    expect(first.streams[0]?.source).toBe("vidcore");
    release();
    await Promise.all(tasks);
    const full = await resolveWatch(env,{...params,snapshot:true});
    expect(full.partial).toBe(false);
    expect(full.streams.length).toBe(2);
    expect(full.streams.map(s => s.id)).toContain(first.streams[0]!.id);
  } finally {
    release();
    await Promise.allSettled(tasks);
    globalThis.fetch = original;
    db.close();
  }
});

test("automatic playback respects compatibility, bandwidth, history and quality override", () => {
  const high = {source:"high", label:"HEVC", format:"mp4",quality:2160,bandwidth:25e6} as WatchStream;
  const low = {source:"low", label:"HD",format:"hls",quality:720} as WatchStream;
  const order = (canPlay: boolean,downlink: number,best = false) =>
    selectStreams([high,low],null,best,{canPlay:()=>canPlay,downlink})[0];
  expect(order(false,100)).toBe(low);
  expect(order(true,5)).toBe(low);
  expect(order(true,100)).toBe(high);
  expect(order(false,5,true)).toBe(high);
  recordPlayback(high);
  expect(order(true,100)).toBe(low);
  expect(patience(high)).toBe(6000);
  recordPlayback(high,4000);
  expect(order(true,100)).toBe(high);
  expect(patience(high)).toBe(12000);
});

import { dashboard, playbackMetric, resolutionMetric } from "../worker/metrics";

test("monitoring aggregates known streams and never records viewer or title data", async () => {
  const { db, env } = await database();
  db.run(`INSERT INTO streams (media_key,media_type,tmdb_id,source,provider,url,checked_at,created_at,updated_at)
    VALUES ('movie:1234','movie',1234,'commons','Example','https://example.test/private',0,0,0)`);
  for (const ms of [300,900]) expect(await playbackMetric(env.DB,{ event:"started",stream:1,ms })).toBe(true);
  expect(await playbackMetric(env.DB,{ event:"started",stream:99,ms:300 })).toBe(false);
  expect(await playbackMetric(env.DB,{ event:"arbitrary",stream:1,ms:0 })).toBe(false);
  await resolutionMetric(env.DB,false,false,2000);
  db.run("INSERT INTO playback_metrics VALUES (date('now','-7 days'),'old','failed',1,0)");
  const { rows } = await dashboard(env.DB);
  const day = new Date().toISOString().slice(0,10);
  expect(rows).toEqual([
    {day,platform:"web",bucket:500,source:"commons",event:"started",count:1,ms:300},
    {day,platform:"web",bucket:1000,source:"commons",event:"started",count:1,ms:900},
    {day,platform:"server",bucket:0,source:"uncached",event:"empty",count:1,ms:2000}
  ]);
  db.close();
});
