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
    `INSERT INTO streams (id,media_key,media_type,tmdb_id,source,provider,url,checked_at,created_at,updated_at)
      VALUES (1,'test','movie',1,'broken','Fixture','https://test.invalid/1',1,1,1),
             (2,'test','movie',1,'working','Fixture','https://test.invalid/2',1,1,1)`], {env});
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
  for (const path of ["home","watch/movie/1","stream/1","title/tv/1396","account/members","account/data"]) {
    assert.equal((await fetch(origin + "/api/" + path)).status,401,path);
  }
  assert.equal((await post("login",{}, "https://elsewhere.test")).status,403);
  assert.equal((await post("signup",{})).status,401);
  assert.equal((await post("accept",{secret:"x".repeat(43)})).status,401);
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const errors = [];
  async function open() {
    const page = await browser.newPage();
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
  const member = await open();
  await member.setViewportSize({ width:375,height:812 });
  const key = await accept(member, link);
  assert.equal((await post("accept",{secret:link.split("=")[1]})).status,401);
  const me = await (await member.request.get(origin + "/api/account/me")).json();
  assert.equal(me.name,"Alex");
  const memberPost = (action,data) => member.request.post(origin + "/api/account/" + action,
    { headers:{ Origin:origin }, data:{account:me.id,...data} });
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
  console.log("Invitation, login, authorization, isolation and cross-device sync passed");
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
  const video = join(state,"test.webm");
  execFileSync("ffmpeg",["-v","error","-f","lavfi","-i","color=c=blue:s=160x90:r=8:d=180","-c:v","libvpx","-threads","2",video]);
  const stream = { source:"fixture", provider:"Fixture", label:"Test", format:"webm", quality:720, qualityLabel:"720p" };
  await member.route("**/api/watch/**", route => route.fulfill({ json:{ streams:[
    { ...stream, id:1, playUrl:"/broken.webm" },{ ...stream, id:2, playUrl:"/working.webm" }
  ],errors:[] } }));
  await member.route("**/broken.webm", route => route.fulfill({status:503,body:"Unavailable"}));
  const file = readFileSync(video);
  await member.route("**/working.webm", route => {
    const start = Number(route.request().headers().range?.match(/bytes=(\d+)/)?.[1] ?? 0);
    return route.fulfill({ status:206, contentType:"video/webm", body:file.subarray(start),
      headers:{"Accept-Ranges":"bytes","Content-Range":`bytes ${start}-${file.length-1}/${file.length}`} });
  });
  await member.locator('#dialog-root a[href="/watch/tv/1396/1/1"]').first().click();
  await member.waitForFunction(() => document.querySelector("video")?.currentTime > 0);
  assert.ok((await member.locator("video").evaluate(v => v.currentSrc)).endsWith("/working.webm"));
  assert.equal(await member.evaluate(() => performance.getEntriesByName("streluxe:play-to-playing").length),1);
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
  await member.goto(origin + "/watch/tv/1396/1/1");
  await member.waitForFunction(() => document.querySelector("video")?.currentTime >= 64);
  await member.keyboard.press("ArrowDown");
  await member.waitForSelector("[data-do=toggle]:focus");
  await member.keyboard.press("Enter");
  await member.waitForFunction(() => document.querySelector("video")?.paused);
  await member.keyboard.press("ArrowRight");
  assert.notEqual(await member.evaluate(() => document.activeElement.dataset.do),"toggle");
  await member.keyboard.press("Escape");
  await member.waitForFunction(() => !document.querySelector("video"));
  console.log("Mobile search, episode selection, fallback and resume passed");
  await button(admin,"Refresh").click();
  await admin.locator(".metrics-table").getByText("working").waitFor();
  await admin.locator(".metrics-table").getByText("broken").waitFor();
  await member.route("**/api/title/tv/1396", async route => {
    const response = await route.fetch();
    await route.fulfill({json:{...await response.json(),nextAir:{season:6,episode:1,date:"2099-01-05",name:"Schedule fixture"}}});
  });
  await member.goto(origin + "/new?tab=upcoming");
  await member.getByText(/Schedule fixture/).waitFor();
  console.log("TV controls, filters, player options, metrics and episode schedule passed");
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
