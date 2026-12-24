# B站收藏存本地 · bilibili-collect-save

在 B 站收藏视频的那一刻，自动把这条视频的**标题、简介、封面**存到本地。
没有第三方服务，不上传任何数据，收藏夹之外多一份属于自己的存档。

![保存提示](docs/toast.png)

## 特性

- **收藏即存档**：拦截页面上的收藏请求，只在「加入收藏成功」时触发，取消收藏不会误触发
- **手机收藏也同步**：定时轮询你勾选的收藏夹，手机 App 里收藏的视频也会自动补存
- **静默保存**：在设置里授权一个本地目录后，直接往目录里写文件——不弹下载提示，也不留下载记录
- **一份完整记录**：`bili-fav/<视频标题>.json`，含标题、简介、封面原图地址、BV 号、UP 主、时长、发布时间、播放/点赞/收藏数、收藏夹 id
- **封面原图**：`bili-fav/<视频标题>.jpg|png|webp`，自动去掉 `@480w_300h.webp` 之类的裁切参数
- **不重复下载**：同一 BV 号只存一次
- **右下角提示**：保存成功、已存过、失败都会在页面角落轻提示，不打断观看
- **随手可查**：点工具栏图标打开面板，按时间倒序列出最近 200 条，点击跳回视频页

![插件面板](docs/popup.png)

## 安装

### 方式一：下载 Release（推荐）

1. 到 [Releases](https://github.com/ame-code/bilibili-collect-save/releases) 下载 `bilibili-collect-save-<版本>.zip`；
2. 解压到一个固定目录（比如 `%USERPROFILE%\Tools\bilibili-collect-save`）；
3. 打开 `chrome://extensions` 或 `edge://extensions`，开启右上角「开发者模式」；
4. 点「加载已解压的扩展程序」，选择解压出来的文件夹（含 `manifest.json` 的那一层）。

### 方式二：从源码

```bash
git clone https://github.com/ame-code/bilibili-collect-save.git
```

然后按上面的第 3、4 步加载该目录即可，无需构建。

## 首次设置（建议都做）

点插件图标 → 右上角「设置」打开设置页：

![设置页](docs/settings.png)

### 1. 选择保存目录 —— 去掉下载弹窗和下载记录

Chrome 的 `chrome.downloads` 没有「静默下载」的开关：用下载接口就一定会弹下载提示、留下载记录。
所以 0.2.0 改用 **File System Access API**：在设置页点「选择保存目录…」选一个文件夹并授权后，
插件会在其中新建 `bili-fav` 子文件夹，**直接写文件**，完全不走下载系统。

- 没有选目录时，仍按旧方式写进浏览器下载目录（会有下载提示与下载记录）。
- 浏览器重启后 Chrome 可能把授权退回「询问」：设置页（或弹窗顶部的保存方式）会提示，点「重新授权」即可。
- 也可以不授权任何目录，只在设置页里改浏览器下载位置来换保存位置。

### 2. 开启手机收藏同步

设置页的「手机收藏同步」区：勾「启用定时同步」→「读取我的收藏夹」→ 勾选要同步的收藏夹 → 选检查间隔 → 「保存设置」。

- 需要当前浏览器已登录 B 站账号（用的就是你自己的 Cookie，读自己的收藏夹）。
- 第一次勾选某个收藏夹时，会把它当前最新的 `fav_time` 当作**基线**：只同步此后新增的收藏。
  想连已有收藏一起补存，勾上「首次启用时，也补存收藏夹里已有的视频」。
- 每隔 N 分钟检查一次（可选 5 / 10 / 30 / 60 分钟），也可以用面板的「立即同步」手动触发。
- 同步来的记录和网页收藏走同一套保存流程、同一套去重：同一条不会存两份。

## 使用

- **看存了什么**：点插件图标看面板；
- **找文件**：有授权目录时在 <所选目录>/bili-fav/；没授权时在系统下载文件夹的 bili-fav/。
  面板底部「打开下载目录」按钮会打开系统下载文件夹；
- **改设置**：点插件图标 → 「设置」，或者 `chrome://extensions` → 本扩展 → 「扩展程序选项」。

## 文件命名规则

- 标题里的 `\ / : * ? " < > |` 会替换成 `_`，连续空格合并，超长标题截到 80 字符；
- 同名文件已存在时：下载方式由 Chrome 自动加 ` (1)`；目录直写由插件顺延为 `标题 (2)`；
- JSON 里有 `localFiles` 字段，记录它自己与封面在本地实际使用的文件名，方便以后写批量工具时对上号；
- 同步来的记录多两个字段：`source: "sync"` 与 `favTime`（收藏时间）。

### 一条记录长什么样

```json
{
  "bvid": "BV1xx411c7mD",
  "avid": 170001,
  "title": "视频标题",
  "description": "视频简介原文",
  "cover": "https://i0.hdslb.com/bfs/archive/xxx.jpg",
  "url": "https://www.bilibili.com/video/BV1xx411c7mD",
  "owner": { "mid": 123, "name": "UP 主" },
  "tname": "科技·数码",
  "duration": 612,
  "pubdate": "2026-11-28T06:00:00.000Z",
  "savedAt": "2026-11-28T14:05:00.000Z",
  "stat": { "view": 1, "danmaku": 2, "like": 3, "coin": 4, "favorite": 5, "share": 6, "reply": 7 },
  "favFolderIds": ["123456"],
  "source": "sync",
  "favTime": "2026-11-28T13:40:00.000Z",
  "localFiles": { "json": "bili-fav/视频标题.json", "cover": "bili-fav/视频标题.jpg" }
}
```

## 工作原理

```
① 网页收藏（即时）
B 站页面 ──收藏请求──> hook.js (MAIN world)
                          │ 命中 /resource/deal 且 code===0 且 add_media_ids 非空
                          ▼ postMessage
                      content.js (ISOLATED)  ──GET /x/web-interface/view──> B 站 API
                          │ 组装记录 + 右下角 toast
                          ▼ chrome.runtime.sendMessage
② 手机收藏（轮询）  chrome.alarms（每 N 分钟）
                      sync.js ──GET /x/web-interface/nav
                              ──GET /x/v3/fav/folder/created/list-all
                              ──GET /x/v3/fav/resource/list（按 fav_time 水位线比出新增）
                          │
                          ▼
                      background.js（Service Worker）  ──按 BV 去重，清洗文件名
                          │ 有授权目录 → 消息给 offscreen.html → File System Access 直写
                          │ 没有目录 → chrome.downloads 兜底
                          ▼
                      <授权目录>/bili-fav/<标题>.json + <标题>.jpg
```

## 项目结构

```
manifest.json              MV3 清单
src/
  background.js            后台：去重、命名、落盘调度、消息路由、alarm
  sync.js                  收藏夹轮询同步（水位线 / 基线 / 分页）
  fsstore.js               目录句柄的 IndexedDB 存取（BiliFavStore）
  util.js                  sanitizeName / extFromUrl 共用工具
  offscreen.html/.js       离屏文档：执行 File System Access 写文件
  content/
    hook.js                页面世界：hook fetch / XHR，捕获收藏成功
    content.js             隔离世界：取稿件信息、发消息、右下角提示
  popup/                   插件面板（最近归档 + 保存/同步速览）
  settings/                设置页：保存目录授权、收藏夹同步
icons/                     图标（icon.svg 为源，PNG 由 tools/make_icons.py 生成）
tools/
  make_icons.py            用 Pillow 生成各尺寸图标
  package.mjs              打包可加载的扩展 zip
test/
  smoke.mjs                冒烟测试：网页收藏 → 落盘 → 去重（下载兜底路径）
  xhr-toast.mjs            验证 XHR 分支、取消收藏不触发、提示可见
  dir-save.mjs             目录直写：OPFS 句柄模拟授权目录，验证无下载记录
  sync.mjs                 收藏夹轮询：mock 接口，验证基线/水位线/分页/去重
  popup-preview.mjs        面板截图
  settings-preview.mjs     设置页截图
docs/                      README 用截图
```

## 开发

```bash
npm install                 # 仅安装 playwright，用于自动化测试
npm test                    # 跑全部测试（会下载 Playwright 自带 Chromium）
npm run preview:popup       # 生成面板截图到 test/
npm run preview:settings    # 生成设置页截图到 test/
npm run make:icons          # 重新生成图标（需 Python + Pillow）
npm run package             # 打出 dist/bilibili-collect-save-<版本>.zip
```

测试用 Playwright 自带的 Chromium，以「加载未打包扩展」的方式启动，B 站接口用本地 mock 替代，
不会动到你真实的收藏夹。

## 权限说明

| 权限 | 用途 |
| --- | --- |
| `downloads` | 未设置保存目录时的兜底下载；「打开下载目录」按钮 |
| `storage` | 存已保存的 BV 索引、同步配置与水位线 |
| `alarms` | 收藏夹轮询的定时器 |
| `offscreen` | 离屏文档，用 File System Access API 写授权目录 |
| `api.bilibili.com` / `*.hdslb.com` | 取稿件信息、读收藏夹、下封面 |

## 已知限制

- 只处理常规视频（收藏类型 2）；番剧、课程、音频、专栏等会跳过（网页收藏时会提示「当前收藏类型暂不支持保存」）；
- 手机收藏同步是**轮询**，不是实时：到下一轮（或手动「立即同步」）才补上；浏览器关着时不动；
- 需要浏览器已登录 B 站；没有登录时同步会报「未登录」；
- 目录授权在浏览器重启后可能退回「询问」，需要点一次「重新授权」；没授权时仍会走下载目录（有下载提示）；
- 封面走普通 fetch/download 不带 Referer，绝大多数能取到，个别失败时 JSON 里仍保留封面 URL；
- 去重记录存在扩展存储里，卸载扩展或清理数据会丢失，之后重新收藏会再存一份；
- 仅在 B 站网页版（`*.bilibili.com`）生效；「稍后再看」不包含在内。

## 免责声明

本项目仅保存你本来就能在网页上看到的公开信息，供个人备份使用。请遵守 B 站用户协议与相关法律法规，
不要用于批量抓取或再分发他人内容。

## 更新日志

见 [CHANGELOG.md](CHANGELOG.md)

## License

[MIT](LICENSE)
