# B站收藏存本地 · bilibili-collect-save

在 B 站视频页点「收藏」的那一刻，插件自动把这条视频的**标题、简介、封面**存到本地。
没有第三方服务，不上传任何数据，收藏夹之外多一份属于自己的存档。

![保存提示](docs/toast.png)

## 特性

- **收藏即存档**：拦截页面上的收藏请求，只在「加入收藏成功」时触发，取消收藏不会误触发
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

## 使用

打开任意 B 站视频页点收藏，右下角出现「已保存到本地」就成功了：

- **看存了什么**：点插件图标看面板；
- **找文件**：面板底部「打开下载目录」按钮直达系统下载文件夹，文件都在 `bili-fav/` 里；
- **改位置**：在浏览器设置里改「下载内容」的保存位置，插件跟着走（浏览器限制插件只能写到下载目录内）。

## 文件命名规则

- 标题里的 `\ / : * ? " < > |` 会替换成 `_`，连续空格合并，超长标题截到 80 字符；
- 同名文件已存在时，Chrome 会自动加 ` (1)`、` (2)` 后缀；
- JSON 里有 `localFiles` 字段，记录它自己与封面在本地实际使用的文件名，方便以后写批量工具时对上号。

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
  "pubdate": 1700000000,
  "savedAt": "2026-11-28T14:05:00.000Z",
  "stat": { "view": 1, "danmaku": 2, "like": 3, "coin": 4, "favorite": 5, "share": 6, "reply": 7 },
  "favFolderIds": ["123456"],
  "localFiles": { "json": "视频标题.json", "cover": "视频标题.jpg" }
}
```

## 工作原理

```
B 站页面 ──收藏请求──> hook.js (MAIN world)
                          │ 命中 /resource/deal 且 code===0 且 add_media_ids 非空
                          ▼ postMessage
                      content.js (ISOLATED)  ──GET /x/web-interface/view──> B 站 API
                          │ 组装记录 + 右下角 toast
                          ▼ chrome.runtime.sendMessage
                      background.js（Service Worker）
                          │ 按 BV 去重，清洗文件名
                          ▼ chrome.downloads.download
                      %下载目录%/bili-fav/<标题>.json + <标题>.jpg
```

## 项目结构

```
manifest.json              MV3 清单
src/
  background.js            后台：去重、生成文件名、下载 JSON 与封面
  content/
    hook.js                页面世界：hook fetch / XHR，捕获收藏成功
    content.js             隔离世界：取稿件信息、发消息、右下角提示
  popup/
    popup.html/.css/.js    插件面板
icons/                     图标（icon.svg 为源，PNG 由 tools/make_icons.py 生成）
tools/
  make_icons.py            用 Pillow 生成各尺寸图标
  package.mjs              打包可加载的扩展 zip
test/
  smoke.mjs                冒烟测试：加载扩展、模拟收藏、验证落盘与去重
  xhr-toast.mjs            验证 XHR 分支、取消收藏不触发、提示可见
  popup-preview.mjs        面板截图
docs/                      README 用截图
```

## 开发

```bash
npm install                 # 仅安装 playwright，用于自动化测试
npm test                    # 跑全部测试（会下载 Playwright 自带 Chromium）
npm run preview:popup       # 生成面板截图到 test/
npm run make:icons          # 重新生成图标（需 Python + Pillow）
npm run package             # 打出 dist/bilibili-collect-save-<版本>.zip
```

测试用 Playwright 自带的 Chromium，以「加载未打包扩展」的方式启动，B 站接口用本地 mock 替代，
不会动到你真实的收藏夹。

## 已知限制

- 只处理常规视频（收藏类型 2）；番剧、课程、音频、专栏等会提示「当前收藏类型暂不支持保存」；
- 只能捕获网页端发起的收藏，手机 App 或其它设备上的收藏插件不会知道；
- 封面走普通下载请求、不带 Referer，绝大多数能取到，个别失败时 JSON 里仍保留封面 URL；
- 去重记录存在扩展存储里，卸载扩展或清理数据会丢失，之后重新收藏会再存一份；
- 浏览器限制插件只能写入下载目录，想换到别的盘或别的目录，请在浏览器设置里改下载位置；
- 仅在 B 站网页版（`*.bilibili.com`）生效。

## 免责声明

本项目仅保存你本来就能在网页上看到的公开信息，供个人备份使用。请遵守 B 站用户协议与相关法律法规，
不要用于批量抓取或再分发他人内容。

## License

[MIT](LICENSE)

