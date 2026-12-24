
// 设置页截图
import { chromium } from "playwright";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT = path.resolve(__dirname, "..");
const USER_DATA = path.join(os.tmpdir(), "bili-fav-settings-" + Date.now());

const ctx = await chromium.launchPersistentContext(USER_DATA, {
  headless: false, ignoreDefaultArgs: ["--disable-extensions"],
  args: ["--headless=new", "--disable-extensions-except=" + EXT, "--load-extension=" + EXT]
});
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent("serviceworker", { timeout: 20000 });
const extId = new URL(sw.url()).host;

const page = await ctx.newPage();
await page.setViewportSize({ width: 900, height: 1200 });
page.on("console", (m) => { if (m.type() === "error") console.log("CONSOLE ERR", m.text()); });
page.on("pageerror", (e) => console.log("PAGEERR", e.message));
await page.goto("chrome-extension://" + extId + "/src/settings/settings.html");
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(__dirname, "settings-preview.png"), fullPage: true });
console.log("screenshot saved");

await ctx.close();
for (let i = 0; i < 5; i++) { try { fs.rmSync(USER_DATA, { recursive: true, force: true }); break; } catch (e) { await new Promise((r) => setTimeout(r, 800)); } }
