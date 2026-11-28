
// 弹窗视觉检查：加载扩展后打开 popup 页面，塞入几条假数据并截图
import { chromium } from "playwright";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT = path.resolve(__dirname, "..");
const USER_DATA = path.join(os.tmpdir(), "bili-fav-popup-" + Date.now());

const ctx = await chromium.launchPersistentContext(USER_DATA, {
  headless: false,
  ignoreDefaultArgs: ["--disable-extensions"],
  args: ["--headless=new", "--disable-extensions-except=" + EXT, "--load-extension=" + EXT]
});

let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent("serviceworker", { timeout: 20000 });
const extId = new URL(sw.url()).host;
console.log("extension id:", extId);

const seed = [
  { bvid: "BV1xx411c7mD", title: "如何在三分钟内理解傅里叶变换", url: "https://www.bilibili.com/video/BV1xx411c7mD", savedAt: "2026-11-28T12:31:00Z", files: { json: "bili-fav/如何在三分钟内理解傅里叶变换.json", cover: "bili-fav/如何在三分钟内理解傅里叶变换.jpg" } },
  { bvid: "BV1ab4y1c7Zq", title: "一块泥巴到一只青瓷盏：龙泉窑的七十二道工序", url: "https://www.bilibili.com/video/BV1ab4y1c7Zq", savedAt: "2026-11-28T09:04:00Z", files: { json: "bili-fav/一块泥巴到一只青瓷盏.json", cover: "bili-fav/一块泥巴到一只青瓷盏.jpg" } },
  { bvid: "BV1cd4y1x7Wn", title: "拆解 1998 年的磁带随身听，机械结构比想象中精巧", url: "https://www.bilibili.com/video/BV1cd4y1x7Wn", savedAt: "2026-11-27T21:47:00Z", files: { json: "bili-fav/拆解 1998 年的磁带随身听.json", cover: null } }
];

await sw.evaluate((list) => chrome.storage.local.set({ savedIndex: list }), seed);

const page = await ctx.newPage();
await page.setViewportSize({ width: 380, height: 560 });
await page.goto("chrome-extension://" + extId + "/src/popup/popup.html");
await page.waitForTimeout(600);

const count = await page.locator("#list .item").count();
console.log("渲染条目数:", count);
const countText = await page.locator("#count").textContent();
console.log("计数文案:", countText);

await page.screenshot({ path: path.join(__dirname, "popup-preview.png"), fullPage: true });

// 空状态也截一张
await sw.evaluate(() => chrome.storage.local.set({ savedIndex: [] }));
await page.reload();
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(__dirname, "popup-empty.png"), fullPage: true });

await ctx.close();
for (let i = 0; i < 5; i++) {
  try { fs.rmSync(USER_DATA, { recursive: true, force: true }); break; }
  catch (e) { await new Promise((r) => setTimeout(r, 800)); }
}
console.log("done");
