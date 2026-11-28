
// 补充验证：XHR 触发的收藏、取消收藏不触发、右下角提示的实际显示
import { chromium } from "playwright";
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT = path.resolve(__dirname, "..");
const USER_DATA = path.join(os.tmpdir(), "bili-fav-xhr-" + Date.now());
const COVER = Buffer.from("/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==", "base64");

const server = http.createServer((req, res) => {
  if (req.url.startsWith("/cover")) { res.writeHead(200, { "content-type": "image/jpeg" }); res.end(COVER); return; }
  res.writeHead(404); res.end();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const coverUrl = "http://127.0.0.1:" + server.address().port + "/cover.jpg";

const VIEW = { code: 0, data: { aid: 999, bvid: "BV1XHR411c7m", title: "XHR 路径测试视频", desc: "XHR 触发也能保存", pic: coverUrl, duration: 60, pubdate: 1700000000, tname: "测试", owner: { mid: 2, name: "UP" }, stat: { view: 1, danmaku: 2, reply: 3, favorite: 4, coin: 5, share: 6, like: 7 } } };
const PAGE = "<!doctype html><html><head><meta charset='utf-8'></head><body style='margin:0;height:100vh;background:#f6f7f8;font-family:sans-serif'><h2 style='padding:20px;color:#999'>模拟 B 站视频页</h2></body></html>";

const ctx = await chromium.launchPersistentContext(USER_DATA, {
  headless: false, ignoreDefaultArgs: ["--disable-extensions"],
  args: ["--headless=new", "--disable-extensions-except=" + EXT, "--load-extension=" + EXT]
});
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent("serviceworker", { timeout: 20000 });

await ctx.route("**/*", async (route) => {
  const url = route.request().url();
  if (url.includes("/resource/deal")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ code: 0, message: "0", data: {} }) });
  if (url.includes("/x/web-interface/view")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(VIEW) });
  if (url.startsWith("https://www.bilibili.com/")) return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: PAGE });
  return route.continue();
});

const page = await ctx.newPage();
await page.setViewportSize({ width: 900, height: 500 });
await page.goto("https://www.bilibili.com/video/BV1XHR411c7m/", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(1200);

// 用 XHR 触发（B 站部分路径走 XHR）
await page.evaluate(() => new Promise((resolve) => {
  const xhr = new XMLHttpRequest();
  xhr.open("POST", "https://api.bilibili.com/x/v3/fav/resource/deal");
  xhr.setRequestHeader("content-type", "application/x-www-form-urlencoded");
  xhr.onload = () => resolve(xhr.status);
  xhr.send("rid=999&type=2&add_media_ids=1&del_media_ids=&csrf=x");
}));
await page.waitForTimeout(2500);

const idx = await sw.evaluate(() => chrome.storage.local.get("savedIndex"));
const list = (idx && idx.savedIndex) || [];
console.log("XHR 触发后索引条数:", list.length, list[0] && list[0].title);

// 提示是否可见
const toast = await page.evaluate(() => {
  const h = document.getElementById("bili-fav-toast-host");
  if (!h || !h.shadowRoot) return null;
  return h.shadowRoot.textContent;
});
console.log("toast 文本:", JSON.stringify(toast));
await page.screenshot({ path: path.join(__dirname, "toast-preview.png") });

// 纯取消收藏（只有 del_media_ids）不应触发保存
const before = list.length;
await page.evaluate(() => new Promise((resolve) => {
  const xhr = new XMLHttpRequest();
  xhr.open("POST", "https://api.bilibili.com/x/v3/fav/resource/deal");
  xhr.setRequestHeader("content-type", "application/x-www-form-urlencoded");
  xhr.onload = () => resolve(1);
  xhr.send("rid=1000&type=2&add_media_ids=&del_media_ids=1&csrf=x");
}));
await page.waitForTimeout(2000);
const idx2 = await sw.evaluate(() => chrome.storage.local.get("savedIndex"));
console.log("取消收藏后索引条数:", ((idx2 && idx2.savedIndex) || []).length, "(应为", before + ")");

server.close();
await ctx.close();
for (let i = 0; i < 5; i++) { try { fs.rmSync(USER_DATA, { recursive: true, force: true }); break; } catch (e) { await new Promise((r) => setTimeout(r, 800)); } }
console.log("done");
