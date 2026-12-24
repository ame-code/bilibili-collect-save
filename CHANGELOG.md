# Changelog

## 0.2.0 — 2026-12-24

### 新增

- **手机收藏同步**：设定页（选项页）里勾选收藏夹，chrome.alarms 定时轮询收藏夹列表；
  按 `fav_time` 水位线找出新增条目并补存，首次启用默认只建基线（可勾选补存已有收藏）。
- **静默保存**：用 File System Access API 直接把 JSON 与封面写进用户授权的目录（`<目录>/bili-fav/`），
  不经过浏览器下载系统，**不弹下载提示、也不留下载记录**。
  通过离屏文档（offscreen）执行写入，目录句柄存 IndexedDB。
- 设置页：节省目录授权、收藏夹列表、检查间隔、立即同步、上次同步结果。
- 弹窗顶部增加「保存 / 同步」速览条与「设置」「立即同步」入口。
- 新增 `src/sync.js`、`src/fsstore.js`、`src/util.js`、`src/offscreen.*`、`src/settings/*`。

### 改进

- 没有授权目录时仍按 0.1.0 方式走 chrome.downloads 兜底（会有下载提示与记录，UI 会明示）。
- 保存记录里新增 `source`（web/sync）与 `mode`（dir/download）。

### 测试

- `test/dir-save.mjs`：OPFS 句柄模拟授权目录 → 直写成功且 0 条下载记录，同名顺延，清目录后回退下载。
- `test/sync.mjs`：mock 三个接口，验证基线、水位线、手机新增、跨页、includeExisting、alarm 开关。
- 原 `smoke.mjs`、`xhr-toast.mjs` 回归通过。

## 0.1.0 — 2026-11-28

- 首个版本：拦截 B 站收藏请求（fetch/XHR），取稿件信息，下载 JSON + 封面到 `bili-fav/`。
- 同一 BV 号只存一次；右下角提示；工具栏面板最近 200 条。
