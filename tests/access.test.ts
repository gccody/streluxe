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
  for (const file of ["0001_init", "0002_accounts", "0003_metrics","0004_playback","0005_family","0006_cast","0007_device_sign_in"]) {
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

test("a TV receives one revocable stream with ranges and signed HLS child URLs", async () => {
  const { db, env } = await database();
  const secret = "c".repeat(43);
  const sessionHash = new Bun.CryptoHasher("sha256").update(secret).digest("base64url");
  db.exec("PRAGMA foreign_keys=ON; INSERT INTO accounts(id,name,key_hash) VALUES ('tv','Viewer','active')");
  db.run("INSERT INTO sessions VALUES (?,'tv',unixepoch()+3600,0)", [sessionHash]);
  db.exec(`INSERT INTO streams (media_key,media_type,tmdb_id,source,provider,format,url,checked_at,created_at,updated_at)
    VALUES ('x','movie',1,'fixture','fixture','mp4','https://fixture.test/file.mp4',1,1,1),
           ('y','movie',2,'fixture','fixture','hls','https://fixture.test/index.m3u8',1,1,1)`);
  const origin = "https://example.test";
  const request = (path: string, init?: RequestInit) =>
    worker.fetch(new Request(new URL(path, origin), init), env, {} as ExecutionContext);
  const grant = (stream: number | null) => request("/api/account/cast", {
    method: "POST", headers:{ Cookie: "__Host-session=" + secret, Origin:origin, "Content-Type":"application/json" },
    body:JSON.stringify({account:"tv", stream}),
  });
  const issue = async (id: number) => {
    const response = await grant(id);
    expect(response.status).toBe(200);
    const { url, expires } = await response.json() as {url:string; expires:number};
    expect(url).not.toContain(secret);
    expect(expires).toBeLessThanOrEqual(Date.now()/1000+3600);
    return url;
  };
  const previous = globalThis.fetch;
  const calls: Request[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    calls.push(req);
    if (req.url.endsWith(".m3u8")) return new Response('#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\nsegment.ts');
    if (req.url.endsWith(".ts")) return new Response("segment");
    return new Response("xyz", {status:206,headers:{"Content-Range":"bytes 3-5/6"}});
  }) as typeof fetch;
  try {
    const url = await issue(1);
    const result = await request(url, {headers:{ Range:"bytes=3-5" }});
    expect(result.status).toBe(206);
    expect(result.headers.get("Content-Type")).toBe("video/mp4");
    expect(result.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(await result.text()).toBe("xyz");
    expect(calls[0]?.headers.get("range")).toBe("bytes=3-5");
    expect(calls[0]?.headers.get("cookie")).toBeNull();
    const playlist = await issue(2);
    expect((await request(url)).status).toBe(404);
    const text = await (await request(playlist)).text();
    const path = new URL(playlist).pathname;
    expect(text).toContain('URI="' + path + '?');
    const segment = text.trim().split("\n").at(-1)!;
    expect(segment.startsWith(path+"?")).toBe(true);
    expect(await (await request(segment)).text()).toBe("segment");
    expect((await grant(null)).status).toBe(200);
    expect((await request(segment)).status).toBe(404);
    db.exec("INSERT INTO family VALUES ('tv','salt','pin','child','[\"movie:1\"]',0,0)");
    expect((await grant(2)).status).toBe(403);
    const child = await issue(1);
    db.exec("UPDATE sessions SET adult=1");
    expect((await request(child)).status).toBe(404);
    const adult = await issue(2);
    db.exec("UPDATE cast_links SET expires=0");
    expect((await request(adult)).status).toBe(404);
    const final = await issue(1);
    db.exec("DELETE FROM sessions");
    expect((await request(final)).status).toBe(404);
  } finally {
    globalThis.fetch = previous;
    db.close();
  }
});

async function signedIn() {
  const { db, env } = await database();
  const site = "https://watch.example";
  const secret = "k".repeat(43);
  db.run("INSERT INTO accounts(id,name,key_hash) VALUES ('me','Example',?)",
    [new Bun.CryptoHasher("sha256").update(secret).digest("base64url")]);
  const post = (action: string, body: object, cookie = "") =>
    worker.fetch(new Request(site + "/api/account/" + action, {
      method: "POST", headers: {Origin: site, Cookie: cookie, "Content-Type":"application/json"},
      body: JSON.stringify({account:"me", ...body}),
    }), env, {} as ExecutionContext);
  const cookie = (await post("login", {secret})).headers.get("set-cookie")!.split(";")[0]!;
  return {db, post, cookie};
}

test("TV checkpoints share profile revisions, preserve other episodes and honor child access", async () => {
  const {db, post, cookie} = await signedIn();
  const tv = (body: object) => post("tv-history", {profile:"main", ...body}, cookie);
  const episode = {mediaType:"tv", id:42, season:1, episode:1};
  const item = {...episode, title:"Example"};
  const edit = {...episode, mode:"save", item, position:80, duration:500, seasons:[{number:1,episodes:3}]};
  const progress = {"tv:42": {item, updatedAt:1, season:1, episode:1, seasons:edit.seasons,
    parts:{"1x1":{position:122, duration:500, done:false}}}};
  expect((await post("data",{field:"progress",value:progress,revision:0},cookie)).status).toBe(200);
  expect(await (await tv({...episode,mode:"resume"})).json()).toEqual({position:122});
  await post("data",{field:"markers",value:{"tv:42:1:1":{start:1.5,end:33,credits:450}},revision:0},cookie);
  expect(await (await tv({...episode,mode:"resume"})).json()).toEqual({
    position:122, markers:{start:1500,end:33000,credits:450000}
  });
  expect(await (await tv({...episode,episode:2,mode:"resume"})).json()).toEqual({position:0});
  const writes = await Promise.all([tv(edit),tv({...edit,episode:2,position:180})]);
  expect(writes.map(r=>r.status)).toEqual([200,200]);
  const row = db.query("SELECT * FROM viewer_data WHERE field='progress'").get() as any;
  expect(row.revision).toBe(3);
  expect(JSON.parse(row.value)["tv:42"].parts["1x1"].position).toBe(80);
  expect(JSON.parse(row.value)["tv:42"].parts["1x2"].position).toBe(180);
  expect((await post("data",{field:"progress",value:{},revision:1},cookie)).status).toBe(409);
  await tv({...edit,episode:2,position:500});
  const history = await (await tv({})).json() as any;
  expect(history.rows[0].items[0].resumeEpisode).toBe(3);
  expect((await tv({...edit,profile:"bogus"})).status).toBe(403);
  await post("data",{field:"profiles",revision:0,value:[{id:"main",name:"Me"},{id:"kid",name:"Kid"}]},cookie);
  db.run("INSERT INTO family(account_id, salt, verifier, kids, allowed) VALUES ('me','salt','v','kid','[]')");
  expect((await tv({})).status).toBe(403);
  expect((await tv({...edit,profile:"kid"})).status).toBe(403);
  expect((await (await tv({profile:"kid"})).json() as any).rows).toEqual([]);
  db.run(`UPDATE family SET allowed='["tv:42"]'`);
  expect((await tv({...edit,profile:"kid"})).status).toBe(200);
  db.close();
});

test("device codes require approval and private proof, expire, and can only be redeemed once", async () => {
  const {db, post, cookie} = await signedIn();
  const start = async () => await (await post("pair-start",{device:"Roku"})).json() as any;
  const pair = await start();
  expect(pair.image).toStartWith("iVBOR");
  expect(pair.code).toMatch(/^[A-HJ-NP-Z2-9]{10}$/);
  const poll = () => post("pair-poll",{proof:pair.proof});
  expect(await (await poll()).json()).toEqual({pending:true});
  expect((await post("pair-approve",{code:pair.code})).status).toBe(401);
  expect(await (await post("pair-info",{code:pair.code},cookie)).json()).toEqual({device:"Roku"});
  const approve = (code: string) => post("pair-approve",{code},cookie);
  expect((await approve(pair.code)).status).toBe(200);
  expect((await approve(pair.code)).status).toBe(410);
  expect((await post("pair-poll",{proof:pair.code})).status).toBe(410);
  const results = await Promise.all([poll(),poll()]);
  expect(results.map(r=>r.status).sort()).toEqual([200,410]);
  const granted = results.find(r=>r.ok)!.headers.get("set-cookie")!;
  expect(granted).toContain("HttpOnly");
  expect(granted).not.toStartWith(cookie);
  expect((await post("tv-history",{},granted.split(";")[0])).status).toBe(200);
  const stale = await start();
  db.exec("UPDATE device_sign_ins SET expires=0");
  expect((await approve(stale.code)).status).toBe(410);
  const revoked = await start();
  db.exec("INSERT INTO family(account_id,salt,verifier,kids,allowed) VALUES ('me','s','v','kid','[]')");
  expect((await approve(revoked.code)).status).toBe(403);
  db.exec("UPDATE sessions SET adult=1");
  await approve(revoked.code);
  await post("logout",{},cookie);
  expect((await post("pair-poll",{proof:revoked.proof})).status).toBe(410);
  db.close();
});
