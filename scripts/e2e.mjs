// Run against isolated local D1, with a real browser and a silent synthetic video.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { once } from "node:events";
import { createServer } from "node:net";

const { chromium } = createRequire(import.meta.url)("playwright");
const state = mkdtempSync(join(tmpdir(), "streluxe-e2e-"));
const wrangler = "node_modules/.bin/wrangler";
const portProbe = createServer().listen(0, "127.0.0.1");
await once(portProbe, "listening");
const port = String(portProbe.address().port);
await new Promise(resolve => portProbe.close(resolve));
const origin = "http://127.0.0.1:" + port;
const env = { ...process.env, STRELUXE_TEST_STATE: state, WRANGLER_HIDE_BANNER: "true" };
let server, browser;
try {
  execFileSync(wrangler, ["d1","migrations","apply","streluxe-db","--local","--persist-to",state], { env });
  execFileSync(wrangler, ["d1","execute","streluxe-db","--local","--persist-to",state,"--command",
    `INSERT INTO streams (id,media_key,media_type,tmdb_id,source,provider,url,format,checked_at,created_at,updated_at)
      VALUES (1,'test','movie',1,'broken','Fixture','https://test.invalid/1','webm',1,1,1),
             (2,'test','movie',1,'working','Fixture','https://test.invalid/2','webm',1,1,1)`], {env});
  const owner = execFileSync("node", ["scripts/owner.mjs",origin], { env, encoding:"utf8" }).trim().split("\n").at(-1);
  server = spawn(wrangler, ["dev","--port",port,"--persist-to",state,"--var","TMDB_API_KEY:", "--var","TMDB_READ_TOKEN:"],
    { env, detached:true, stdio:["ignore","pipe","inherit"] });
  await new Promise((resolve,reject) => {
    server.stdout.on("data", data => { if (data.toString().includes("Ready on")) resolve(); });
    server.once("exit", code => reject(Error("Wrangler exited " + code)));
  });
  const post = (action, data, site = origin) => fetch(origin + "/api/account/" + action, {
    method:"POST", headers:{ Origin:site, "Content-Type":"application/json" }, body: JSON.stringify(data)
  });
  for (const path of ["home","watch/movie/1","segments/tv/1396?season=1&episode=1","stream/1","title/tv/1396","account/members","account/data"]) {
    assert.equal((await fetch(origin + "/api/" + path)).status,401,path);
  }
  assert.equal((await post("login",{}, "https://elsewhere.test")).status,403);
  assert.equal((await post("signup",{})).status,401);
  assert.equal((await post("accept",{secret:"x".repeat(43)})).status,401);
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const errors = [];
  async function open(locale = "en-US") {
    const page = await browser.newPage({ locale, timezoneId:"UTC" });
    page.on("pageerror", error => { errors.push(error); console.error(error); });
    await page.route("https://**/*", route => route.abort());
    return page;
  }
  const button = (page,name) => page.getByRole("button",{ name, exact:true }).first();
  async function accept(page, url) {
    await page.goto(url);
    await button(page,"Accept invitation").click();
    const key = await page.getByLabel("Your sign-in key").inputValue();
    assert.equal(key.length,43);
    await button(page,"I saved my key").click();
    await page.waitForSelector("#site-header");
    return key;
  }
  const admin = await open();
  await accept(admin,owner);
  await admin.goto(origin + "/settings");
  await admin.getByLabel("Member name").fill("Alex");
  await button(admin,"Create invite").click();
  const link = await admin.getByLabel("Share this link privately").inputValue();
  const member = await open("es-MX");
  await member.setViewportSize({ width:375,height:812 });
  const key = await accept(member, link);
  assert.equal((await post("accept",{secret:link.split("=")[1]})).status,401);
  const me = await (await member.request.get(origin + "/api/account/me")).json();
  assert.equal(me.name,"Alex");
  const memberPost = (action,data) => member.request.post(origin + "/api/account/" + action,
    { headers:{ Origin:origin }, data:{account:me.id,...data} });
  const tv = await open();
  await tv.goto(origin + "/?tv=1");
  await button(tv,"Sign in with your phone").click();
  await tv.getByAltText("Scan with the Streluxe app").waitFor();
  const code = (await tv.locator(".pair-code").innerText()).replace(/ /g,"");
  assert.match(code,/^[A-HJ-NP-Z2-9]{10}$/);
  assert.equal((await tv.locator(".pair-screen img").evaluate(img => img.naturalWidth)) > 150,true);
  assert.equal((await (await memberPost("pair-info",{code})).json()).device,"Android TV");
  assert.equal((await memberPost("pair-approve",{code})).status(),200);
  await tv.waitForSelector("#site-header");
  assert.equal((await (await tv.request.get(origin + "/api/account/me")).json()).id,me.id);
  assert.equal((await memberPost("pair-approve",{code})).status(),410);
  await tv.close();
  console.log("QR sign-in and one-time approval passed");
  assert.equal((await memberPost("invite",{name:"Other"})).status(),403);
  assert.equal((await memberPost("data",{account:"owner",field:"profiles",revision:0,value:[]})).status(),409);
  await member.goto(origin + "/settings");
  assert.equal(await button(member,"Create invite").count(),0);
  assert.equal(await member.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
  const saved = member.waitForResponse(res => res.url().endsWith("/account/data") && res.request().method() === "POST");
  await member.getByRole("switch",{name:/Play the next/}).click();
  assert.equal((await saved).status(),200);
  assert.equal((await memberPost("data",{field:"prefs",revision:0,value:{}})).status(),409);
  const second = await open();
  await second.goto(origin + "/settings");
  await second.getByLabel("Sign-in key").fill(key);
  await button(second,"Sign in").click();
  await second.waitForSelector(".settings");
  assert.equal(await second.getByRole("switch",{name:/Play the next/}).isChecked(),false);
  assert.equal(await admin.getByRole("switch",{name:/Play the next/}).isChecked(),true);
  await member.context().setOffline(true);
  await member.getByRole("switch",{name:/Play the next/}).click();
  await member.locator("#sync-warning").waitFor();
  const otherWrite=second.waitForResponse(r=>r.url().endsWith("/account/data") && r.request().method()==="POST");
  await second.getByRole("switch",{name:/Prefer highest/}).click();
  assert.equal((await otherWrite).status(),200);
  const replay=member.waitForResponse(r=>r.url().endsWith("/account/data") && r.request().method()==="POST");
  await member.context().setOffline(false);
  assert.equal((await replay).status(),200);
  await member.reload();
  assert.equal(await member.getByRole("switch",{name:/Play the next/}).isChecked(),true);
  await member.context().setOffline(true);
  await member.getByRole("switch",{name:/Play the next/}).click();
  await member.locator("#sync-warning").waitFor();
  await member.goto("about:blank");
  await member.context().setOffline(false);
  const restored=member.waitForResponse(r=>r.url().endsWith("/account/data") && r.request().method()==="POST");
  await member.goto(origin+"/settings");
  assert.equal((await restored).status(),200);
  assert.equal(await member.getByRole("switch",{name:/Play the next/}).isChecked(),false);
  assert.equal(await member.getByRole("switch",{name:/Prefer highest/}).isChecked(),true);
  console.log("Invitation, authorization, isolation and offline conflict recovery passed");
  // Simulate a closed offline tab that advanced episode one and later watched
  // episode two. A rewind on another device happened between those events.
  const history = (episode, updatedAt, position, watchedAt) => ({
    "tv:999": { item: { mediaType:"tv", id:999, title:"Offline fixture" }, season:1, episode, updatedAt,
      parts: { "1x1": { position, duration:1000, updatedAt:watchedAt },
        ...(episode===2 ? { "1x2":{position:50,duration:1000,updatedAt} } : {}) } },
  });
  const base = history(1,100,100,100);
  const local = history(2,400,200,200);
  const remote = history(1,300,90,300);
  const field = "guest:progress";
  for (const [revision,value] of [base,remote].entries())
    assert.equal((await memberPost("data",{field,value,revision})).status(),200);
  await member.evaluate(({id,field,base,local}) => {
    localStorage.setItem("streluxe:outbox-"+id+":closed", JSON.stringify([
      {field,revision:1,base:JSON.stringify(base),value:JSON.stringify(local)},
    ]));
  },{id:me.id,field,base,local});
  const replayed = member.waitForResponse(r => r.url().endsWith("/account/data") &&
    r.request().method()==="POST" && r.request().postDataJSON().field===field);
  await member.reload();
  assert.equal((await replayed).status(),200);
  const {rows} = await (await member.request.get(origin+"/api/account/data")).json();
  assert.deepEqual(JSON.parse(rows.find(row=>row.field===field).value),history(2,400,90,300));
  console.log("Cross-device rewind and later episode progress both survived sync");
  assert.equal((await second.request.get(origin + "/api/account/metrics")).status(),403);
  await second.getByRole("switch",{name:/TV mode/}).click();
  await second.reload();
  await second.waitForSelector("html.tv .settings");
  await second.locator("#profile-button").focus();
  await second.keyboard.press("ArrowLeft");
  assert.notEqual(await second.evaluate(() => document.activeElement.id),"profile-button");
  await second.keyboard.press("Escape");
  await second.waitForURL(origin+"/");
  await second.goto(origin + "/settings");
  await button(second,"Sign out").click();
  await second.getByLabel("Sign-in key").waitFor();
  assert.equal((await second.request.get(origin + "/api/home")).status(),401);

  await member.goto(origin + "/search?q=breaking");
  await member.locator('#content a[href^="/title/tv/1396"]').first().waitFor();
  await member.getByLabel("Year",{exact:true}).selectOption("2008");
  await member.getByLabel("Runtime",{exact:true}).selectOption("short");
  await button(member,"Reset filters").click();
  await member.locator('#content a[href^="/title/tv/1396"]').first().click();
  await member.locator('#dialog-root a[href="/watch/tv/1396/1/1"]').first().waitFor();
  await button(member,"Lists").click();
  member.once("dialog",dialog=>dialog.accept("Weekend"));
  const created=member.waitForResponse(r=>r.url().endsWith("/account/data") && r.request().postDataJSON()?.field==="library");
  await button(member,"New list").click();
  assert.equal((await created).status(),200);
  await button(member,"✓ Weekend").waitFor();
  const video = join(state,"test.webm");
  execFileSync("ffmpeg",["-v","error","-f","lavfi","-i","color=c=blue:s=160x90:r=8:d=180","-c:v","libvpx","-threads","2",video]);
  const stream = { source:"fixture", provider:"Fixture", label:"Test", format:"webm", quality:720, qualityLabel:"720p" };
  let attemptedSpanish = false;
  await member.route("**/api/watch/**", route => {
    const params = new URL(route.request().url()).searchParams;
    assert.equal(params.get("language"), "es");
    assert.equal(params.has("fast"), false);
    return route.fulfill({ json:{ streams:[
      { ...stream, id:2, audioLanguages:["en"], playUrl:"/api/stream/2" },
      { ...stream, id:1, audioLanguages:["en","es"], playUrl:"/api/stream/1" },
    ],errors:[] } });
  });
  await member.route("**/api/stream/1", route => {
    attemptedSpanish = true;
    return route.fulfill({status:503,body:"Unavailable"});
  });
  const subtitle = "42-" + "s".repeat(43);
  let downloads = 0;
  await member.route("**/api/stream/2/subtitles.json", route => route.fulfill({json:{tracks:[
    {language:"es",label:"Spanish · OpenSubtitles",file:subtitle,iso3:"spa"},
  ]}}));
  await member.route("**/api/stream/2/subtitles/*.vtt", route => {
    downloads++;
    return route.fulfill({contentType:"text/vtt",body:"WEBVTT\n\n00:00:00.000 --> 00:02:59.000\nHola\n\n"});
  });
  const file = readFileSync(video);
  const serveClip = route => {
    const start = Number(route.request().headers().range?.match(/bytes=(\d+)/)?.[1] ?? 0);
    return route.fulfill({ status:206, contentType:"video/webm", body:file.subarray(start),
      headers:{"Accept-Ranges":"bytes","Content-Range":`bytes ${start}-${file.length-1}/${file.length}`} });
  };
  await member.route("https://api.theintrodb.org/v4/media?*", route => {
    const params = new URL(route.request().url()).searchParams;
    assert.equal(params.get("tmdb_id"), "1396");
    assert.equal(params.get("season"), "1");
    assert.equal(params.get("episode"), "1");
    assert.equal(params.get("duration_ms"), "180000");
    assert.equal(route.request().headers().cookie, undefined);
    return route.fulfill({ headers: { "Access-Control-Allow-Origin": "*" }, json: {
      recap: [{start_ms:null,end_ms:10000}], intro: [{start_ms:10000,end_ms:20000}]
    } });
  });
  await member.route("**/api/segments/tv/1396?season=1&episode=1", route => route.fulfill({json:{
    credits:[{start_ms:140000,end_ms:160000},{start_ms:175000,end_ms:null}]
  }}));
  await member.route("**/api/stream/2", serveClip);
  await member.route("**/api/cast/**", serveClip);
  await member.locator('#dialog-root a[href="/watch/tv/1396/1/1"]').first().click();
  await member.waitForFunction(() => document.querySelector("video")?.currentTime > 0);
  assert.ok((await member.locator("video").evaluate(v => v.currentSrc)).endsWith("/api/stream/2"));
  assert.equal(await member.evaluate(() => performance.getEntriesByName("streluxe:play-to-playing").length),1);
  const startup = await member.evaluate(() => performance.getEntriesByName("streluxe:play-to-playing")[0].duration);
  assert.ok(startup < 10000, "Synthetic fallback took " + startup + " ms");
  assert.ok(attemptedSpanish);
  await member.locator("video track[srclang=es]").waitFor({state:"attached"});
  assert.equal(downloads,0);
  await member.keyboard.press("c");
  await member.locator(".player-subtitles").getByText("Hola").waitFor();
  assert.equal(downloads,1);
  await member.keyboard.press("c");
  await member.locator(".player-subtitles").getByText("Hola").waitFor({state:"hidden"});
  await member.keyboard.press("c");
  console.log("Spanish audio priority, fallback and on-demand subtitle toggle passed");
  await button(member,"Skip recap").click();
  await button(member,"Skip intro").click();
  await member.waitForFunction(() => document.querySelector("video")?.currentTime >= 20);
  member.once("dialog", dialog => dialog.accept("0, 35, 150"));
  await button(member,"Skip times").click();
  await button(member,"Skip intro").click();
  await member.waitForFunction(() => document.querySelector("video")?.currentTime >= 34);
  await member.keyboard.press("s");
  await member.locator("[data-speed='1.5']").click();
  assert.equal(await member.locator("video").evaluate(v => v.playbackRate),1.5);
  await member.keyboard.press("Escape");
  const progress = member.waitForResponse(res => res.url().endsWith("/account/data") &&
    res.request().postDataJSON()?.field === "progress");
  await member.locator("video").evaluate(v => { v.currentTime = 65; });
  await member.waitForFunction(() => document.querySelector("video")?.currentTime >= 65);
  await member.locator("video").evaluate(v => v.pause());
  assert.equal((await progress).status(),200);
  await member.reload();
  await member.waitForFunction(() => document.querySelector("video")?.currentTime >= 64);
  await member.setViewportSize({width:1920,height:1080});
  await member.goto(origin + "/settings");
  await member.getByRole("switch",{name:/TV mode/}).click();
  await member.goto(origin + "/");
  await button(member,"Resume from another device").click();
  await member.waitForURL(origin + "/watch/tv/1396/1/1");
  await member.locator(".player.is-ready .player-subtitles").getByText("Hola").waitFor();
  await member.waitForFunction(() => document.querySelector("video")?.currentTime >= 64);
  await member.keyboard.press("ArrowDown");
  await member.waitForSelector("[data-do=toggle]:focus");
  await member.keyboard.press("Enter");
  await member.waitForFunction(() => document.querySelector("video")?.paused);
  await member.keyboard.press("ArrowRight");
  assert.notEqual(await member.evaluate(() => document.activeElement.dataset.do),"toggle");
  const remoteKey = (key,repeat=false) => member.evaluate(({key,repeat}) =>
    document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key,repeat,bubbles:true,cancelable:true})),
    {key,repeat});
  await remoteKey("MediaPlayPause",true);
  assert.equal(await member.locator("video").evaluate(v => v.paused),true);
  await remoteKey("MediaPlay");
  await member.waitForFunction(() => !document.querySelector("video").paused);
  await remoteKey("MediaPause");
  await member.waitForFunction(() => document.querySelector("video").paused);
  const beforeSeek = await member.locator("video").evaluate(v => v.currentTime);
  await remoteKey("MediaFastForward");
  await member.waitForFunction(before => document.querySelector("video").currentTime >= before + 9,beforeSeek);

  // Stub only the device APIs. The sender uses real local D1 grants and the
  // AirPlay video element decodes the same synthetic WebM as the local player.
  await member.evaluate(() => {
    const media = window.castFixture = {
      playerState:"PLAYING",
      getEstimatedTime() { return this.at; },
      seek(request,done) { this.at = request.currentTime; done(); },
      pause(_,done) { this.playerState = "PAUSED"; done(); },
      play(_,done) { this.playerState = "PLAYING"; done(); },
    };
    const session = {
      getCastDevice:() => ({friendlyName:"Test TV"}),
      getMediaSession:() => media,
      endSession(stop) { media.stopped = stop; },
      async loadMedia(request) { media.media = request.media; media.at = request.currentTime; },
    };
    const context = { setOptions(){}, async requestSession(){}, getCurrentSession:() => session };
    window.cast = {framework:{CastContext:{getInstance:() => context}}};
    window.chrome ??= {};
    window.chrome.cast = {
      AutoJoinPolicy:{PAGE_SCOPED:"page"},
      media:{
        DEFAULT_MEDIA_RECEIVER_APP_ID:"default",
        MediaInfo:class { constructor(contentId,contentType) { Object.assign(this,{contentId,contentType}); } },
        LoadRequest:class { constructor(media) { this.media = media; } },
        Track:class { constructor(trackId,type) { Object.assign(this,{trackId,type}); } },
        SeekRequest:class {},
      },
    };
    HTMLVideoElement.prototype.webkitShowPlaybackTargetPicker = function() {
      this.webkitCurrentPlaybackTargetIsWireless = true;
      this.dispatchEvent(new Event("webkitcurrentplaybacktargetiswirelesschanged"));
    };
  });
  const stopCast = async () => {
    const revoke = member.waitForResponse(r => r.url().endsWith("/account/cast") && r.request().postDataJSON().stream === null);
    await button(member,"Stop casting").click();
    assert.equal((await revoke).status(),200);
    await member.waitForFunction(() => !document.querySelector(".player-video").paused);
  };
  await button(member,"Play on TV").click();
  await button(member,"Google Cast").click();
  await member.getByRole("heading",{name:"Playing on Test TV"}).waitFor();
  const cast = await member.evaluate(() => ({...window.castFixture.media,at:window.castFixture.at}));
  assert.equal(cast.contentType,"video/webm");
  assert.equal(cast.tracks[0].trackContentId,new URL("subtitles/" + subtitle + ".vtt",cast.contentId).href);
  assert.equal(new URL(cast.contentId).origin,origin);
  assert.match(new URL(cast.contentId).pathname,/^\/api\/cast\/[\w-]{43}\/video\.webm$/);
  assert.ok(cast.at >= beforeSeek+9);
  await button(member,"Pause").click();
  await button(member,"Play").waitFor();
  await remoteKey("MediaFastForward");
  await member.waitForFunction(at => window.castFixture.at >= at + 9,cast.at);
  const seconds = Math.floor(cast.at + 10);
  const expectedTime = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2,"0");
  await member.locator(".cast-dialog p").filter({hasText:expectedTime+" / "}).waitFor();
  await member.evaluate(() => { window.castFixture.at = 151; });
  await member.locator('[data-do="cast-skip"]').click();
  await member.waitForFunction(() => window.castFixture.at === 160);
  await member.evaluate(at => { window.castFixture.at = at; }, cast.at + 10);
  await member.locator(".cast-dialog p").filter({hasText:expectedTime+" / "}).waitFor();
  await stopCast();
  assert.equal(await member.evaluate(() => window.castFixture.stopped),true);
  assert.equal((await fetch(cast.contentId)).status,404);
  await member.waitForFunction(at => document.querySelector("video").currentTime >= at + 9,cast.at);
  await button(member,"Play on TV").click();
  await button(member,"AirPlay").click();
  await member.waitForFunction(() => document.querySelector(".cast-dialog video")?.currentTime > 0);
  await button(member,"Choose AirPlay device").click();
  await member.getByRole("heading",{name:"Playing on AirPlay"}).waitFor();
  await member.waitForFunction(() => !document.querySelector(".cast-dialog video").paused);
  await stopCast();
  console.log("TV media keys, Cast and AirPlay with simulated receivers passed");
  await member.locator("video").evaluate(v => { v.pause(); v.currentTime = 151; });
  await button(member,"Skip credits").waitFor();
  await member.locator(".player").focus();
  await member.keyboard.press("ArrowUp");
  await member.waitForSelector("[data-do=skip-marker]:focus");
  await member.keyboard.press("Enter");
  await member.waitForFunction(() => document.querySelector("video")?.currentTime === 160);
  await member.locator("video").evaluate(v => { v.currentTime = 170; });
  await member.waitForFunction(() => !document.querySelector("video").seeking);
  assert.equal(await member.locator(".player-card").isVisible(),false);
  assert.equal(await member.locator(".player-skip").isVisible(),false);
  await member.locator("video").evaluate(v => { v.currentTime = 176; });
  await button(member,"Watch credits").click();
  console.log("Automatic recap, intro, credit ranges, next episode and manual overrides passed");
  await member.keyboard.press("Escape");
  await member.waitForFunction(() => !document.querySelector("video"));
  console.log("Mobile search, episode selection, fallback and resume passed");
  await button(admin,"Refresh").click();
  await admin.locator(".metrics-table").getByText("working").waitFor();
  await admin.locator(".metrics-table").getByText("broken").waitFor();
  await member.route("**/api/title/tv/1396", async route => {
    const response = await route.fetch();
    await route.fulfill({json:{...await response.json(),lastAir:{season:5,episode:16,date:new Date().toISOString().slice(0,10)},nextAir:{season:6,episode:1,date:"2099-01-05",name:"Schedule fixture"}}});
  });
  await member.goto(origin + "/");
  await member.getByText(/New episode · Breaking Bad/).waitFor();
  await button(member,"Dismiss").click();
  await member.goto(origin + "/my-list");
  await button(member,"Weekend · 1").click();
  await member.getByRole("heading",{name:"Weekend",exact:true}).waitFor();
  await member.goto(origin + "/new?tab=upcoming");
  await member.getByText(/Schedule fixture/).waitFor();
  console.log("TV controls, filters, player options, metrics and episode schedule passed");
  assert.equal((await memberPost("data",{field:"profiles",revision:0,value:[
    {id:"main",name:"Adult",gel:"amber"},{id:"child",name:"Child",gel:"blue"}
  ]})).status(),200);
  assert.equal((await memberPost("family",{kids:"child",pin:"1234",allowed:[]})).status(),200);
  assert.equal((await member.request.get(origin+"/api/watch/movie/1")).status(),403);
  assert.equal((await member.request.get(origin+"/api/stream/1")).status(),403);
  assert.equal((await member.request.get(origin+"/api/stream/1/subtitles.json")).status(),403);
  assert.equal((await memberPost("profile",{profile:"main",pin:"3333"})).status(),403);
  await member.goto(origin+"/");
  await member.getByLabel("Parent PIN").fill("1234");
  await member.locator('[data-profile="main"]').first().click();
  await button(member,"Play something").waitFor();
  assert.equal((await member.request.get(origin+"/api/account/ranking?platform=web")).status(),200);
  assert.equal((await memberPost("family",{kids:null,pin:"1234"})).status(),200);
  console.log("Parent PIN and playback restrictions passed");
  admin.on("dialog", d => d.accept());
  await button(admin,"Revoke").click();
  await admin.getByText("Revoked",{exact:true}).waitFor();
  assert.equal((await member.request.get(origin + "/api/home")).status(),401);
  assert.equal((await post("login",{secret:key})).status,401);
  assert.deepEqual(errors,[]);
  await button(admin,"New link").click();
  const replacement = await admin.getByLabel("Share this link privately").inputValue();
  const claims = await Promise.all([1,2].map(() => post("accept",{secret:replacement.split("=")[1]})));
  assert.deepEqual(claims.map(r => r.status).sort(), [200,401]);
  const recovered = execFileSync("node", ["scripts/owner.mjs",origin,"--reset"], { env, encoding:"utf8" }).trim().split("\n").at(-1);
  assert.equal((await admin.request.get(origin + "/api/account/me")).status(),401);
  await accept(admin,recovered);
  assert.equal((await admin.request.get(origin + "/api/account/members")).status(),200);
  console.log("Revocation, reissue, concurrent invite redemption and owner recovery passed");
} finally {
  await browser?.close();
  if (server && server.exitCode === null) {
    process.kill(-server.pid,"SIGTERM");
    await once(server,"exit");
  }
  rmSync(state,{force:true,recursive:true});
}
