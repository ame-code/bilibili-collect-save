
// 冒烟测试：用 Edge 以非打包扩展方式加载本插件，模拟一次“收藏视频”全流程
// 验证点：拦截收藏请求 → 拉取 view 接口 → 后台下载 JSON 与封面 → 去重
import { chromium } from "playwright";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT = path.resolve(__dirname, "..");
const USER_DATA = path.join(os.tmpdir(), "bili-fav-test-profile-" + Date.now());

// 一张 1x1 的 JPEG，用于冒充封面
const COVER = Buffer.from(
  "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0a" +
  "HBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAA" +
  "AAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==",
  "base64"
);

const server = http.createServer((req, res) => {
  if (req.url.startsWith("/cover")) {
    res.writeHead(200, { "content-type": "image/jpeg" });
    res.end(COVER);
    return;
  }
  res.writeHead(404);
  res.end();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const coverUrl = "http://127.0.0.1:" + port + "/cover.jpg";

const VIEW_JSON = {
  code: 0,
  message: "0",
  data: {
    aid: 114514,
    bvid: "BV1xx411c7mD",
    title: "测试视频：如何在三分钟内理解傅里叶变换",
    desc: "这是一段用来验证插件是否真的把简介存下来的测试简介。\n第二行，含 / 与 : 等可能有问题的字符。",
    pic: coverUrl + "@480w_300h_1c.webp",
    duration: 721,
    pubdate: 1700000000,
    tname: "科学科普",
    owner: { mid: 1, name: "测试UP", face: coverUrl },
    stat: { view: 12345, danmaku: 67, reply: 89, favorite: 900, coin: 12, share: 3, like: 456 }
  }
};

const PAGE_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>mock</title></head>
<body><h1>mock bilibili video page</h1>
<script>window.__INITIAL_STATE__ = { bvid: "BV1xx411c7mD" };</script>
</body></html>`;

// 扩展必须在无头新模式下加载；同时要去掉 Playwright 默认的 --disable-extensions
const ctx = await chromium.launchPersistentContext(USER_DATA, {
  headless: false,
  ignoreDefaultArgs: ["--disable-extensions"],
  args: [
    "--headless=new",
    "--disable-extensions-except=" + EXT,
    "--load-extension=" + EXT
  ]
});

let results = [];
const log = (ok, msg) => { results.push({ ok, msg }); console.log((ok ? "PASS " : "FAIL ") + msg); };

// 拦截 B 站域名，全部用假数据应答
await ctx.route("**/*", async (route) => {
  const url = route.request().url();
  if (url.includes("/medialist/gateway/coll/resource/deal")) {
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ code: 0, message: "0", ttl: 1, data: { prompt: false, remain: 9 } }) });
  }
  if (url.includes("/x/web-interface/view")) {
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(VIEW_JSON) });
  }
  if (url.startsWith("https://www.bilibili.com/")) {
    return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: PAGE_HTML });
  }
  return route.continue();
});

// 等扩展的后台 worker 起来
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent("serviceworker", { timeout: 20000 });

const page = await ctx.newPage();
await page.goto("https://www.bilibili.com/video/BV1xx411c7mD/", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(1500);

// hook 是否装上
const hooked = await page.evaluate(() => !!window.__biliFavHookInstalled);
log(hooked, "页面世界 hook 已注入");

// 触发一次收藏请求
await page.evaluate(async () => {
  await fetch("https://api.bilibili.com/medialist/gateway/coll/resource/deal", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: "rid=114514&type=2&add_media_ids=456&del_media_ids=&csrf=abc"
  });
});

// 等后台把下载与存储做完
await page.waitForTimeout(4000);

const history = await sw.evaluate(() => chrome.storage.local.get("savedIndex"));
const list = (history && history.savedIndex) || [];
log(list.length === 1, "后台索引里记录了 1 条（实际 " + list.length + "）");
if (list[0]) {
  log(list[0].bvid === "BV1xx411c7mD", "BV 号正确：" + list[0].bvid);
  log(!!list[0].files.json && list[0].files.json.endsWith(".json"), "JSON 文件名为 .json：" + list[0].files.json);
  log(!!list[0].files.cover, "封面已下载：" + list[0].files.cover);
}

const downloads = await sw.evaluate(() => new Promise((r) => chrome.downloads.search({}, (items) => r(items))));
log(downloads.length >= 2, "下载记录条数 = " + downloads.length);
console.log("下载明细:", downloads.map((d) => d.filename + " [" + d.state + "]").join(" | "));
// Playwright 会把下载落到 artifacts 目录并去掉扩展名，因此按内容判定哪个是 JSON
function readIfJson(file) {
  try {
    const text = fs.readFileSync(file, "utf8");
    return JSON.parse(text);
  } catch (e) {
    return null;
  }
}
const jsonDl = downloads.find((d) => d.filename && readIfJson(d.filename));
if (jsonDl) {
  log(fs.existsSync(jsonDl.filename), "JSON 文件真的落盘：" + jsonDl.filename);
  const raw = JSON.parse(fs.readFileSync(jsonDl.filename, "utf8"));
  log(raw.title === VIEW_JSON.data.title, "标题写入正确");
  log(raw.description.includes("测试简介"), "简介写入正确");
  log(raw.cover === coverUrl, "封面原图地址（已去掉 @ 裁切参数）：" + raw.cover);
  fs.unlinkSync(jsonDl.filename);
}
const coverDl = downloads.find((d) => d.filename && d !== jsonDl);
if (coverDl) {
  log(fs.existsSync(coverDl.filename), "封面文件真的落盘：" + coverDl.filename);
  if (fs.existsSync(coverDl.filename)) fs.unlinkSync(coverDl.filename);
}

// 重复收藏应当跳过
await page.evaluate(async () => {
  await fetch("https://api.bilibili.com/medialist/gateway/coll/resource/deal", {
    method: "POST", credentials: "include",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: "rid=114514&type=2&add_media_ids=456&del_media_ids=&csrf=abc"
  });
});
await page.waitForTimeout(3000);
const after = await sw.evaluate(() => chrome.storage.local.get("savedIndex"));
log(((after && after.savedIndex) || []).length === 1, "重复收藏未重复记录（索引仍为 1 条）");
const downloads2 = await sw.evaluate(() => new Promise((r) => chrome.downloads.search({}, (items) => r(items))));
log(downloads2.length === downloads.length, "重复收藏未重复下载（下载记录仍为 " + downloads.length + " 条）");

server.close();
await ctx.close();
// 浏览器完全退出后再清理临时配置目录，否则 Windows 会报占用
for (let i = 0; i < 5; i++) {
  try { fs.rmSync(USER_DATA, { recursive: true, force: true }); break; }
  catch (e) { await new Promise((r) => setTimeout(r, 800)); }
}

const failed = results.filter((r) => !r.ok);
console.log("\n" + (failed.length ? "FAILED: " + failed.length : "ALL PASS") + " / total " + results.length);
process.exit(failed.length ? 1 : 0);
