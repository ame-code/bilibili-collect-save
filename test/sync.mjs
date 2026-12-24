
// 收藏夹轮询同步测试：mock B 站三个接口，验证水位线、基线、去重、分页与「新收藏」补存
import { chromium } from "playwright";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT = path.resolve(__dirname, "..");
const USER_DATA = path.join(os.tmpdir(), "bili-fav-sync-" + Date.now());

const COVER = Buffer.from("/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==", "base64");
const server = http.createServer((req, res) => {
  res.writeHead(200, { "content-type": "image/jpeg", "access-control-allow-origin": "*" });
  res.end(COVER);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const coverUrl = "http://127.0.0.1:" + server.address().port + "/cover.jpg";

const results = [];
const log = (ok, msg) => { results.push({ ok, msg }); console.log((ok ? "PASS " : "FAIL ") + msg); };

function viewOf(bvid, aid, title) {
  return { bvid, aid, title, desc: "简介：" + title, pic: coverUrl + "@480w_300h_1c.webp",
    owner: { mid: 1, name: "测试UP", face: coverUrl }, tname: "知识", duration: 120,
    pubdate: 1700000000, stat: { view: 100, danmaku: 5, reply: 3, favorite: 9, coin: 2, share: 1, like: 50 } };
}
function mediaOf(bvid, aid, title, ft, type = 2) {
  return { id: aid, type, title, cover: coverUrl, intro: "简介：" + title, duration: 120,
    pubtime: 1700000000, fav_time: ft, bvid, bv_id: bvid,
    upper: { mid: 1, name: "测试UP" }, cnt_info: { play: 100, danmaku: 5, collect: 9 } };
}

const fixture = {
  nav: { code: 0, data: { isLogin: true, mid: 12345, uname: "测试用户" } },
  folders: { code: 0, data: { count: 2, list: [
    { id: 111, title: "默认收藏夹", media_count: 4, attr: 0 },
    { id: 222, title: "学习", media_count: 0, attr: 22 }
  ] } },
  views: {
    BV1syncA: { code: 0, data: viewOf("BV1syncA", 101, "手机收藏的视频 A") },
    BV1syncB: { code: 0, data: viewOf("BV1syncB", 102, "手机收藏的视频 B") },
    BV1syncC: { code: 0, data: viewOf("BV1syncC", 103, "手机收藏的视频 C") },
    BV1syncD: { code: 0, data: viewOf("BV1syncD", 104, "手机收藏的视频 D") },
    BV1syncE: { code: 0, data: viewOf("BV1syncE", 105, "手机上新收藏的 E") },
    BV1syncF: { code: 0, data: viewOf("BV1syncF", 106, "手机上新收藏的 F") },
    BV1syncG: { code: 0, data: viewOf("BV1syncG", 107, "较早的 G") },
  },
  pages: {
    "111": {
      "1": { code: 0, data: { medias: [
        mediaOf("BV1syncA", 101, "手机收藏的视频 A", 1000),
        mediaOf("BV1syncB", 102, "手机收藏的视频 B", 999),
        mediaOf("BV1syncC", 103, "手机收藏的视频 C", 900),
        mediaOf("BV1syncD", 104, "手机收藏的视频 D", 800)
      ], has_more: true } },
      "2": { code: 0, data: { medias: [
        mediaOf("BV1syncG", 107, "较早的 G", 700),
        { id: 108, type: 12, title: "一个音频投稿", cover: coverUrl, intro: "", duration: 60, fav_time: 600, bvid: "", bv_id: "" }
      ], has_more: false } }
    },
    "222": { "1": { code: 0, data: { medias: [], has_more: false } } }
  }
};

const ctx = await chromium.launchPersistentContext(USER_DATA, {
  headless: false,
  ignoreDefaultArgs: ["--disable-extensions"],
  args: ["--headless=new", "--disable-extensions-except=" + EXT, "--load-extension=" + EXT]
});
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent("serviceworker", { timeout: 20000 });
const extId = new URL(sw.url()).host;

// 放一个 OPFS 目录当授权目录，避免生成下载记录
const page = await ctx.newPage();
await page.goto("chrome-extension://" + extId + "/src/settings/settings.html");
await page.waitForTimeout(500);
await page.evaluate(async () => {
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle("sync-test", { create: true });
  await BiliFavStore.setSaveDir(dir);
});

// 在 Service Worker 里装 mock fetch
await sw.evaluate((fx) => {
  globalThis.__fx = fx;
  const jsonRes = (o) => new Response(JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } });
  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    const u = new URL(url);
    const p = u.pathname;
    const f = globalThis.__fx;
    if (p.endsWith("/x/web-interface/nav")) return jsonRes(f.nav);
    if (p.endsWith("/x/v3/fav/folder/created/list-all")) return jsonRes(f.folders);
    if (p.endsWith("/x/v3/fav/resource/list")) {
      const mid = u.searchParams.get("media_id");
      const pn = u.searchParams.get("pn") || "1";
      const pageData = (f.pages[mid] && f.pages[mid][pn]) || { code: 0, data: { medias: [], has_more: false } };
      return jsonRes(pageData);
    }
    if (p.endsWith("/x/web-interface/view")) {
      const bv = u.searchParams.get("bvid");
      return jsonRes(f.views[bv] || { code: -404, message: "啥都木有" });
    }
    return jsonRes({ code: -404, message: "mock 未覆盖: " + p });
  };
}, fixture);

// 1) 收藏夹列表
const lf = await sw.evaluate(() => globalThis.BiliFavSync.listMyFolders());
log(lf.uname === "测试用户" && lf.folders.length === 2 && lf.folders[0].id === "111", "listMyFolders 正常：" + JSON.stringify(lf.folders.map(f => f.title)));

// 2) 保存配置（默认基线）：watermark 应为第一页最新 fav_time(1000)，并设置 alarm
const cfg1 = await sw.evaluate(() => globalThis.BiliFavSync.saveSyncConfig({ enabled: true, intervalMinutes: 10, selectedIds: ["111"], includeExisting: false }));
log(cfg1.watermarks["111"] === 1000, "建基线：watermark = " + cfg1.watermarks["111"] + "（应为 1000）");
const alarms = await sw.evaluate(() => chrome.alarms.getAll());
log(alarms.some((a) => a.name === "bili-fav-sync" && a.periodInMinutes === 10), "alarm 已创建：" + JSON.stringify(alarms.map(a => [a.name, a.periodInMinutes])));

// 3) 基线后的第一次同步：没有任何新收藏
const r1 = await sw.evaluate(() => globalThis.BiliFavSync.runFavoriteSync());
log(r1.ok && r1.added === 0 && r1.scanned === 0, "基线后首次同步新增 0：" + JSON.stringify(r1));

// 4) 模拟手机收藏了一条（fav_time 2000 插到第一页最前）
await sw.evaluate(() => {
  globalThis.__fx.pages["111"]["1"].data.medias.unshift({ id: 105, type: 2, title: "手机上新收藏的 E", cover: "x", intro: "简介：手机上新收藏的 E", duration: 120, pubtime: 1700000000, fav_time: 2000, bvid: "BV1syncE", bv_id: "BV1syncE", upper: { mid: 1, name: "测试UP" }, cnt_info: {} });
});
const r2 = await sw.evaluate(() => globalThis.BiliFavSync.runFavoriteSync());
log(r2.ok && r2.added === 1 && r2.scanned === 1, "手机新收藏被同步：" + JSON.stringify({ok:r2.ok,added:r2.added,scanned:r2.scanned,errors:r2.errors}));

const st = await sw.evaluate(() => chrome.storage.local.get(["savedIndex", "syncConfig", "syncRuntime"]));
const idx = st.savedIndex || [];
log(idx.length === 1 && idx[0].bvid === "BV1syncE" && idx[0].source === "sync", "索引记录了 sync 来源的 E：" + idx.map(x => x.bvid).join(","));
log(st.syncConfig.watermarks["111"] === 2000, "watermark 推进到 2000：" + st.syncConfig.watermarks["111"]);
log(!!st.syncRuntime.lastRunAt, "syncRuntime 记录了上次运行时间");

// 5) 再同步一次不应重复
const r3 = await sw.evaluate(() => globalThis.BiliFavSync.runFavoriteSync());
log(r3.added === 0, "再同步不重复：" + r3.added);

// 6) 又来一条更新的 F(2500)
await sw.evaluate(() => {
  globalThis.__fx.pages["111"]["1"].data.medias.unshift({ id: 106, type: 2, title: "手机上新收藏的 F", cover: "x", intro: "简介：手机上新收藏的 F", duration: 120, pubtime: 1700000000, fav_time: 2500, bvid: "BV1syncF", bv_id: "BV1syncF", upper: { mid: 1, name: "测试UP" }, cnt_info: {} });
});
const r4 = await sw.evaluate(() => globalThis.BiliFavSync.runFavoriteSync());
log(r4.added === 1 && r4.scanned === 1, "F 也被补存：" + JSON.stringify({added:r4.added,scanned:r4.scanned}));

// 7) includeExisting 全量补存：重置 watermarks 后应从 0 开始、跨页处理，并把已存的跳过
await sw.evaluate(async () => { const d = await chrome.storage.local.get("syncConfig"); d.syncConfig.watermarks = {}; await chrome.storage.local.set({ syncConfig: d.syncConfig }); });
const cfg2 = await sw.evaluate(() => globalThis.BiliFavSync.saveSyncConfig({ enabled: true, intervalMinutes: 10, selectedIds: ["111"], includeExisting: true }));
log(cfg2.watermarks["111"] === 0, "includeExisting 时 watermark 从 0 开始");
const r5 = await sw.evaluate(() => globalThis.BiliFavSync.runFavoriteSync());
log(r5.scanned === 8, "跨两页扫描：scanned=" + r5.scanned + "（应为 8）");
log(r5.added === 5, "全量补存新增 5 条（A-D + G）：" + r5.added);
log(r5.skipped === 3, "跳过：已存的 E/F + 音频 1 条 = 3：" + r5.skipped);
log(r5.failed === 0, "失败 0 条");
const st2 = await sw.evaluate(() => chrome.storage.local.get(["savedIndex", "syncConfig"]));
log((st2.savedIndex || []).length === 7, "savedIndex 共 7 条：" + (st2.savedIndex || []).length);
log(st2.syncConfig.watermarks["111"] === 2500, "全量后 watermark = 2500：" + st2.syncConfig.watermarks["111"]);

// 8) 停用后 alarm 被清除
const cfg3 = await sw.evaluate(() => globalThis.BiliFavSync.saveSyncConfig({ enabled: false, intervalMinutes: 10, selectedIds: ["111"], includeExisting: false }));
const alarms2 = await sw.evaluate(() => chrome.alarms.getAll());
log(alarms2.filter((a) => a.name === "bili-fav-sync").length === 0, "停用后 alarm 清掉");

server.close();
await ctx.close();
for (let i = 0; i < 5; i++) { try { fs.rmSync(USER_DATA, { recursive: true, force: true }); break; } catch (e) { await new Promise((r) => setTimeout(r, 800)); } }
const failed = results.filter((r) => !r.ok);
console.log("\n" + (failed.length ? "FAILED: " + failed.length : "ALL PASS") + " / total " + results.length);
process.exit(failed.length ? 1 : 0);
