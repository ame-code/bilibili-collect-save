
// 目录直写测试：用 OPFS 的目录句柄模拟“用户已授权的保存目录”，
// 验证保存走 File System Access 直写路径 → 文件真的写进目录、且没有任何浏览器下载记录。
import { chromium } from "playwright";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT = path.resolve(__dirname, "..");
const USER_DATA = path.join(os.tmpdir(), "bili-fav-dir-" + Date.now());

const COVER = Buffer.from("/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==", "base64");
const server = http.createServer((req, res) => {
  if (req.url.startsWith("/cover")) { res.writeHead(200, { "content-type": "image/jpeg", "access-control-allow-origin": "*" }); res.end(COVER); return; }
  res.writeHead(404); res.end();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const coverUrl = "http://127.0.0.1:" + server.address().port + "/cover.jpg";

const results = [];
const log = (ok, msg) => { results.push({ ok, msg }); console.log((ok ? "PASS " : "FAIL ") + msg); };

const ctx = await chromium.launchPersistentContext(USER_DATA, {
  headless: false,
  ignoreDefaultArgs: ["--disable-extensions"],
  args: ["--headless=new", "--disable-extensions-except=" + EXT, "--load-extension=" + EXT]
});
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent("serviceworker", { timeout: 20000 });
const extId = new URL(sw.url()).host;
console.log("extension id:", extId);

const page = await ctx.newPage();
await page.goto("chrome-extension://" + extId + "/src/settings/settings.html");
await page.waitForTimeout(800);

// 在扩展页里创建一个 OPFS 目录，当做「已授权目录」存入 IndexedDB
const setOk = await page.evaluate(async () => {
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle("saved-test", { create: true });
  await BiliFavStore.setSaveDir(dir);
  const h = await BiliFavStore.getSaveDir();
  return !!(h && h.name === "saved-test");
});
log(setOk, "目录句柄已存入 IndexedDB（BiliFavStore）");

const rec = {
  bvid: "BV1dir411c7mD", avid: 4242,
  title: "目录直写测试：一个带 / 与 : 的标题",
  description: "验证 File System Access API 直接写文件，不经过浏览器下载系统。",
  cover: coverUrl,
  url: "https://www.bilibili.com/video/BV1dir411c7mD",
  owner: { mid: 1, name: "测试UP" }, tname: "科技", duration: 100,
  pubdate: "2024-01-01T00:00:00.000Z", savedAt: new Date().toISOString(),
  stat: null, favFolderIds: [], pageUrl: "", source: "web"
};

const res = await sw.evaluate(async (r) => await globalThis.BiliFavSaveRecord(r), rec);
log(!!res && res.ok === true && res.mode === "dir", "saveRecord 走 dir 模式：" + JSON.stringify({ ok: res && res.ok, mode: res && res.mode, error: res && res.error }));

const downloads = await sw.evaluate(() => new Promise((r) => chrome.downloads.search({}, (items) => r(items))));
log(downloads.length === 0, "没有任何浏览器下载记录（" + downloads.length + " 条）");

const index = await sw.evaluate(() => chrome.storage.local.get("savedIndex"));
const list = (index && index.savedIndex) || [];
log(list.length === 1 && list[0].mode === "dir", "索引里记为 dir 模式");
const jfile = list[0] && list[0].files && list[0].files.json;
log(!!jfile && jfile.startsWith("bili-fav/") && jfile.endsWith(".json"), "JSON 相对路径：" + jfile);

const out = await page.evaluate(async () => {
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle("saved-test");
  const fav = await dir.getDirectoryHandle("bili-fav");
  const names = [];
  for await (const [name, h] of fav.entries()) names.push(name);
  const jsonName = names.find((n) => n.endsWith(".json"));
  const fh = await fav.getFileHandle(jsonName);
  const text = await (await fh.getFile()).text();
  const coverName = names.find((n) => n !== jsonName);
  let coverBytes = 0;
  if (coverName) { const cf = await (await fav.getFileHandle(coverName)).getFile(); coverBytes = cf.size; }
  return { names, parsed: JSON.parse(text), coverBytes };
});
log(out.names.length === 2, "目录里出现 2 个文件：" + out.names.join(" | "));
log(out.parsed.title === rec.title, "JSON 标题正确");
log(out.parsed.description.includes("File System Access"), "JSON 简介正确");
log(!!out.parsed.localFiles && out.parsed.localFiles.json === "bili-fav/" + out.names.find((n) => n.endsWith(".json")), "localFiles 与真实文件名对上");
log(out.coverBytes > 0, "封面图片已写入（" + out.coverBytes + " 字节）");

// 同名再存一条（不同 bvid）→ 自动加 (2)
const rec2 = { ...rec, bvid: "BV1dir411c7mE", avid: 4243 };
const res2 = await sw.evaluate(async (r) => await globalThis.BiliFavSaveRecord(r), rec2);
log(!!res2 && res2.ok && res2.mode === "dir", "第二条同标题记录也成功");
const names2 = await page.evaluate(async () => {
  const root = await navigator.storage.getDirectory();
  const fav = await (await root.getDirectoryHandle("saved-test")).getDirectoryHandle("bili-fav");
  const names = []; for await (const [n] of fav.entries()) names.push(n); return names.sort();
});
log(names2.some((n) => n.includes("(2)")), "同名文件自动顺延为 (2)：" + names2.join(" | "));
log(names2.length === 4, "共 4 个文件（2 条 × json+封面）");

// 清掉目录设置 → 回退到 chrome.downloads，确保兜底还在
await page.evaluate(async () => { await BiliFavStore.clearSaveDir(); });
const rec3 = { ...rec, bvid: "BV1dir411c7mF", avid: 4244, title: "回退下载测试" };
const res3 = await sw.evaluate(async (r) => await globalThis.BiliFavSaveRecord(r), rec3);
log(!!res3 && res3.mode === "download", "清除目录后回退到 download 模式：" + (res3 && res3.mode));
const dl2 = await sw.evaluate(() => new Promise((r) => chrome.downloads.search({}, (items) => r(items))));
log(dl2.length === 2, "回退时产生 2 条下载记录：" + dl2.length);

server.close();
await ctx.close();
for (let i = 0; i < 5; i++) { try { fs.rmSync(USER_DATA, { recursive: true, force: true }); break; } catch (e) { await new Promise((r) => setTimeout(r, 800)); } }
const failed = results.filter((r) => !r.ok);
console.log("\n" + (failed.length ? "FAILED: " + failed.length : "ALL PASS") + " / total " + results.length);
process.exit(failed.length ? 1 : 0);