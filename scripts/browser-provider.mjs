// Optional resolver. Run in an isolated environment with public-only network access.
import { createServer } from "node:http";
import { chromium } from "playwright-core";

const token = process.env.BROWSER_TOKEN;
if (!token) throw new Error("Set BROWSER_TOKEN");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const providers = {
  vidcore: { origin: "https://vidcore.to", prefix: "", playlist: "/master.m3u8" },
  vidnest: { origin: "https://vidnest.fun", prefix: "", playlist: "/master.m3u8" },
  viduki: { origin: "https://www.viduki.net", prefix: "/1", playlist: "/bigtits.m3u8" },
};
let active = 0;

async function resolveOnce(id, path) {
  const provider = providers[id];
  const context = await browser.newContext({ acceptDownloads: false });
  try {
    const page = await context.newPage();
    page.on("popup", popup => popup.close().catch(() => {}));
    const playlist = page.waitForResponse(response =>
      response.ok() && new URL(response.url()).pathname.endsWith(provider.playlist),
      { timeout: 9000 });
    const navigate = async () => {
      await page.goto(provider.origin + provider.prefix + "/" + path, {
        waitUntil: "domcontentloaded", timeout: 9000
      });
      // Viduki autoplays; VidCore and VidNest need a click to start playback.
      if (id !== "viduki") {
        await page.waitForTimeout(1800);
        await page.mouse.click(640, 360);
      }
    };
    const [response] = await Promise.all([playlist, navigate()]);
    let height = 0;
    try {
      await page.waitForFunction(() => (document.querySelector("video")?.videoHeight || 0) > 0, null, { timeout: 1500 });
      height = await page.evaluate(() => document.querySelector("video")?.videoHeight || 0);
    } catch {}
    return JSON.stringify({ url: response.url(), height });
  } finally {
    await context.close().catch(() => {});
  }
}

createServer(async (req, res) => {
  const finish = (status, body = "") => res.writeHead(status).end(body);
  if (req.headers.authorization !== "Bearer " + token) return finish(401);
  const match = /^\/(vidcore|vidnest|viduki)\/(movie\/\d+|tv\/\d+\/\d+\/\d+)$/.exec(req.url);
  if (!match || req.method !== "GET") return finish(404);
  if (active >= 4) return finish(503);
  active++;
  try {
    // One retry covers transient site/CDN stalls before reporting 502.
    let url;
    try {
      url = await resolveOnce(match[1], match[2]);
    } catch {
      url = await resolveOnce(match[1], match[2]);
    }
    finish(200, url);
  } catch {
    finish(502);
  } finally {
    active--;
  }
}).listen(Number(process.env.PORT || 8789), "127.0.0.1");
