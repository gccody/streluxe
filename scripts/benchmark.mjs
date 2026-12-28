// Measure actual Play clicks including lazy-loading, resolution, proxy and decode.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const [origin, ...ids] = process.argv.slice(2);
const key = process.env.STRELUXE_BENCHMARK_KEY;
if (!origin || !URL.canParse(origin) || new URL(origin).origin !== origin ||
    !origin.startsWith("https://") || !key || ids.some(id => !/^\d+$/.test(id))) {
  throw Error("Provide STRELUXE_BENCHMARK_KEY and an HTTPS origin followed by optional movie IDs.");
}
delete process.env.STRELUXE_BENCHMARK_KEY;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const page = await browser.newPage();
const headers = { Origin:origin };
let account;
try {
  const login = await page.request.post(origin + "/api/account/login", { headers, data:{secret:key}, maxRedirects:0 });
  if (!login.ok()) throw Error("Sign in failed");
  account = (await (await page.request.get(origin + "/api/account/me")).json()).id;
  for (const movie of ids.length ? ids : ["160","160"]) {
    await page.goto(origin + "/title/movie/" + movie, { waitUntil:"domcontentloaded" });
    const play = page.locator("#dialog-root [data-play]").first();
    await play.waitFor();
    await page.locator(".dialog-body .dialog-overview").first().waitFor();
    await page.evaluate(() => {
      document.addEventListener("click", () => { window.clickedAt = performance.now(); }, { capture:true, once:true });
      document.addEventListener("playing", event => {
        if (event.target.tagName === "VIDEO") window.playingMs = performance.now() - window.clickedAt;
      }, { capture:true, once:true });
    });
    const watch = page.waitForResponse(res => res.url().startsWith(origin + "/api/watch/movie/" + movie));
    await play.click();
    const response = await watch;
    const lookupMs = Math.round(await page.evaluate(() => performance.now() - window.clickedAt));
    if (!response.ok()) throw Error("Lookup HTTP " + response.status());
    const { cached, streams } = await response.json();
    await page.waitForFunction(() => window.playingMs || document.querySelector(".player-message h3"));
    const playingMs = Math.round(await page.evaluate(() => window.playingMs || 0));
    if (playingMs) {
      await page.waitForFunction(() => document.querySelector("video")?.currentTime > 0.25);
      await page.locator("video").evaluate(video => video.pause());
    } else process.exitCode = 1;
    console.log(JSON.stringify({movie,cached,offers:streams.length,lookupMs,playingMs:playingMs || null}));
  }
} finally {
  try {
    if (account) await page.request.post(origin + "/api/account/logout", { headers, data:{account} });
  } finally { await browser.close(); }
}
