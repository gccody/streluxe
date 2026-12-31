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
  for (const file of ["0001_init", "0002_accounts", "0003_metrics","0004_playback","0005_family","0006_cast","0007_device_sign_in","0008_audio_languages"]) {
    db.exec(await Bun.file(import.meta.dir + "/../migrations/" + file + ".sql").text());
  }
  const prepare = (sql: string, args: any[] = []) => ({
    bind: (...values: any[]) => prepare(sql, values),
    first: async (column?: string) => {
      const row = db.query(sql).get(...args) as Record<string, unknown> | null;
      return column ? row?.[column] ?? null : row;
    },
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
    if (url.startsWith("https://moon.goldenkite.top/")) return new Response('#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",LANGUAGE="spa"\n#EXTINF:3000,\nfilm.ts');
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
    expect(first.streams[0]?.audioLanguages).toEqual(["es"]);
    release();
    await Promise.all(tasks);
    const full = await resolveWatch(env,{...params,snapshot:true});
    expect(full.partial).toBe(false);
    expect(full.streams.length).toBe(2);
    expect(full.streams.find(s => s.source === "vidcore")?.audioLanguages).toEqual(["es"]);
    expect(full.streams.map(s => s.id)).toContain(first.streams[0]!.id);
  } finally {
    release();
    await Promise.allSettled(tasks);
    globalThis.fetch = original;
    db.close();
  }
});

test("sources are looked up on demand, reused for an hour and never served stale", async () => {
  const { db, env } = await database();
  db.exec(`INSERT INTO list_sources(id,name,type,url,created_at,updated_at)
    VALUES (1,'mine','m3u','https://list.test/vod.m3u',0,0)`);
  const original = globalThis.fetch;
  let version = "a", scans = 0, down = false;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === "https://list.test/vod.m3u" && !down) {
      scans++;
      return new Response(`#EXTM3U\n#EXTINF:-1,Test Film 1080p\nhttps://media.test/${version}.m3u8`);
    }
    if (url.startsWith("https://media.test/")) return new Response("#EXTM3U\n#EXTINF:3000,\nfilm.ts");
    return new Response("", { status: 404 });
  }) as typeof fetch;
  const watch = (more = {}) => resolveWatch(env,
    { mediaType:"movie", tmdb:99999998, ep:null, title:"Test Film", runtime:50, ...more });
  const age = (seconds: number) => {
    db.run("UPDATE resolve_state SET resolved_at=resolved_at-?1, expires_at=expires_at-?1", [seconds]);
    db.run("UPDATE streams SET checked_at=checked_at-?1", [seconds]);
    db.run("UPDATE list_scans SET scanned_at=scanned_at-?1", [seconds]);
  };
  const url = (id: number) => (db.query("SELECT url FROM streams WHERE id=?").get(id) as {url:string} | null)?.url;
  try {
    // The scheduled job leaves sources alone.
    const tasks: Promise<unknown>[] = [];
    await worker.scheduled({} as ScheduledController, env,
      { waitUntil: (task: Promise<unknown>) => tasks.push(task) } as unknown as ExecutionContext);
    await Promise.all(tasks);
    expect(scans).toBe(0);

    const first = await watch();
    expect(first.cached).toBe(false);
    expect(first.expiresAt - first.resolvedAt).toBe(3600);
    expect(first.streams).toHaveLength(1);
    expect(scans).toBe(1);

    version = "b";
    age(3500);
    const again = await watch();
    expect(again.cached).toBe(true);
    expect(again.streams.map(s => s.id)).toEqual(first.streams.map(s => s.id));
    expect(scans).toBe(1);

    // Entries saved with the earlier one-day expiry follow the same rule.
    age(200);
    db.run("UPDATE resolve_state SET expires_at=resolved_at+86400");
    expect((await watch({ snapshot:true })).streams).toEqual([]);
    const next = await watch();
    expect(next.cached).toBe(false);
    expect(scans).toBe(2);
    expect(next.streams.map(s => url(s.id))).toEqual(["https://media.test/b.m3u8"]);
    expect((await watch()).streams).toEqual(next.streams);
    // Someone may still be playing the replaced link.
    expect(url(first.streams[0]!.id)).toBe("https://media.test/a.m3u8");

    // A list that is down keeps offering its saved items.
    age(86400);
    down = true;
    const offline = await watch();
    expect(offline.cached).toBe(false);
    expect(offline.streams.map(s => s.id)).toEqual(next.streams.map(s => s.id));
    expect(offline.errors.some(e => e.source === "list:mine")).toBe(true);
    expect(url(first.streams[0]!.id)).toBeUndefined();
  } finally {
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
  return {db, env, post, cookie};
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
  // Times that viewers could once set by hand no longer count.
  await post("data",{field:"markers",value:{"tv:42:1:1":{start:1.5,end:33,credits:450}},revision:0},cookie);
  expect(await (await tv({...episode,mode:"resume"})).json()).toEqual({position:122});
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

test("cached sources are ranked for each client and caption files require title access or a valid grant", async () => {
  const { db, env, post, cookie } = await signedIn();
  const origin = "https://watch.example";
  const get = (path: string, session = cookie) => worker.fetch(new Request(new URL(path, origin),
    { headers: { Cookie: session } }), env, { waitUntil() {} } as unknown as ExecutionContext);
  db.exec(`INSERT INTO streams (media_key,media_type,tmdb_id,season,episode,source,provider,format,url,quality,audio_languages,checked_at,created_at,updated_at)
    VALUES ('tv:42:2:3','tv',42,2,3,'first','One','mp4','https://fixture.test/a',2160,'["en"]',unixepoch(),1,1),
           ('tv:42:2:3','tv',42,2,3,'second','Two','hls','https://fixture.test/b',720,'["es"]',unixepoch(),1,1)`);
  const original = globalThis.fetch;
  const file = "https://subs5.strem.io/en/download/subencoding-stremio-utf8/src-api/file/4321";
  const calls: string[] = [];
  globalThis.fetch = (async (input: string, init: RequestInit) => {
    calls.push(input);
    if (new Headers(init.headers).has("cookie")) throw Error("Session leaked");
    if (input === "https://cno.to/api/tv/42") return Response.json({ id:42, type:"tv", imdbId:"tt1234567" });
    if (input === "https://opensubtitles-v3.strem.io/subtitles/series/tt1234567:2:3.json") {
      return Response.json({ subtitles: [
        { lang:"eng", season:2, episode:4, url:file },
        { lang:"fra", season:2, episode:3, url:"https://invalid.test/file/1" },
        { lang:"spa", season:2, episode:3, url:file },
        { lang:"es", season:2, episode:3, url:file+"1" },
      ] });
    }
    if (input === file) return new Response("1\r\n00:00:01,250 --> 00:00:03,000\r\n<i>Hola</i>\r\n\r\n2\ninvalid");
    throw Error("unexpected URL");
  }) as typeof fetch;
  try {
    for (const [locale, first] of [["es-MX",2],["en-US",1]]) {
      const response = await get("/api/watch/tv/42?season=2&episode=3&snapshot=1&language=" + locale);
      expect((await response.json() as {streams:WatchStream[]}).streams[0]?.id).toBe(first);
    }
    const path = "/api/stream/2/subtitles";
    expect((await get(path+".json", "")).status).toBe(401);
    expect(calls).toEqual([]);
    const { tracks } = await (await get(path+".json")).json() as {tracks: {file:string}[]};
    expect(tracks).toHaveLength(1);
    expect(tracks[0]).toMatchObject({language:"es",iso3:"spa"});
    expect(calls).toHaveLength(2);
    const name = tracks[0]!.file;
    expect((await get(path+"/"+name.replace("4321-", "321-")+".vtt")).status).toBe(404);
    expect((await get("/api/stream/1/subtitles/"+name+".vtt")).status).toBe(404);
    expect(await (await get(path+"/"+name+".vtt")).text()).toBe("WEBVTT\n\n00:00:01.250 --> 00:00:03.000\nHola\n\n");
    expect(await (await get(path+"/"+name+".json")).json()).toEqual([{start:1.25,end:3,text:"Hola"}]);
    const { url } = await (await post("cast", {stream:2}, cookie)).json() as { url:string };
    const srt = new URL("subtitles/"+name+".srt",url).href;
    expect(await (await get(srt, "")).text()).toBe("1\n00:00:01,250 --> 00:00:03,000\nHola\n\n");
    await post("cast", {stream:null}, cookie);
    expect((await get(srt, "")).status).toBe(404);
    globalThis.fetch = (async () => new Response(null, { status:503 })) as typeof fetch;
    expect(await (await get(path+".json")).json()).toEqual({tracks:[]});
    expect((await get(path+"/"+name+".vtt")).status).toBe(404);
    db.exec("INSERT INTO family VALUES ('me','salt','pin','child','[]',0,0)");
    expect((await get(path+".json")).status).toBe(403);
    expect((await get(path+"/"+name+".vtt")).status).toBe(403);
  } finally {
    globalThis.fetch = original;
    db.close();
  }
});
