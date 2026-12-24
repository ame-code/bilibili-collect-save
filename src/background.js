// 后台服务工作线程：收藏落盘（授权目录直写 → 下载兜底）、收藏夹轮询同步调度
importScripts('util.js', 'fsstore.js', 'sync.js');

const ROOT_DIR = 'bili-fav';
const HISTORY_KEY = 'savedIndex';
const HISTORY_LIMIT = 200;

const { sanitizeName, extFromUrl } = globalThis.BiliFavUtil;

/* ============ 下载兜底：没有目录授权时沿用 chrome.downloads ============ */

function downloadFile(options) {
  return new Promise((resolve) => {
    try {
      chrome.downloads.download(options, (downloadId) => {
        const err = chrome.runtime.lastError;
        if (err) resolve({ ok: false, error: err.message });
        else resolve({ ok: true, downloadId });
      });
    } catch (e) {
      resolve({ ok: false, error: String((e && e.message) || e) });
    }
  });
}

/* ============ 索引 ============ */

async function readIndex() {
  const data = await chrome.storage.local.get(HISTORY_KEY);
  return data && Array.isArray(data[HISTORY_KEY]) ? data[HISTORY_KEY] : [];
}

async function writeIndex(list) {
  await chrome.storage.local.set({ [HISTORY_KEY]: list.slice(0, HISTORY_LIMIT) });
}

async function setBadge(text) {
  try {
    await chrome.action.setBadgeText({ text: text || '' });
  } catch (e) {}
}

/* ============ 授权目录直写（File System Access API，走离屏文档） ============ */

async function hasSaveDir() {
  try { return !!(await globalThis.BiliFavStore.getSaveDir()); } catch (e) { return false; }
}

async function ensureOffscreen() {
  if (!chrome.offscreen) return false;
  try {
    if (typeof chrome.offscreen.hasDocument === 'function' && await chrome.offscreen.hasDocument()) return true;
    await chrome.offscreen.createDocument({
      url: 'src/offscreen.html',
      reasons: ['BLOBS'],
      justification: '在用户授权的本地目录里直接写收藏文件，避免产生浏览器下载记录'
    });
    return true;
  } catch (e) {
    try {
      if (typeof chrome.offscreen.hasDocument === 'function' && await chrome.offscreen.hasDocument()) return true;
    } catch (e2) {}
    return false;
  }
}

async function writeViaDir(record) {
  try {
    if (!(await ensureOffscreen())) return null;
    const res = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'write-record', record });
    return res || null;
  } catch (e) {
    return null;
  }
}

/* ============ 保存主流程 ============ */

async function saveByDownload(record, index, warning) {
  const safeTitle = sanitizeName(record.title);
  const ext = extFromUrl(record.cover);
  const jsonName = `${ROOT_DIR}/${safeTitle}.json`;
  const coverName = record.cover ? `${ROOT_DIR}/${safeTitle}.${ext}` : '';

  const payload = JSON.stringify({ ...record, localFiles: { json: jsonName, cover: coverName || null } }, null, 2);
  const blobUrl = 'data:application/json;charset=utf-8,' + encodeURIComponent(payload);

  const jsonRes = await downloadFile({ url: blobUrl, filename: jsonName, saveAs: false, conflictAction: 'uniquify' });
  if (!jsonRes.ok) {
    return { ok: false, error: jsonRes.error || '下载 JSON 失败' };
  }

  let coverRes = { ok: true };
  if (coverName) {
    coverRes = await downloadFile({ url: record.cover, filename: coverName, saveAs: false, conflictAction: 'uniquify' });
  }

  const entry = {
    bvid: record.bvid,
    title: record.title,
    cover: record.cover,
    url: record.url,
    savedAt: record.savedAt,
    source: record.source || 'web',
    files: { json: jsonName, cover: coverRes.ok ? coverName : null },
    coverError: coverRes.ok ? null : coverRes.error,
    mode: 'download'
  };
  await writeIndex([entry, ...index]);

  return { ok: true, skipped: false, bvid: record.bvid, entry, mode: 'download', warning: warning || undefined };
}

async function saveRecord(record) {
  const index = await readIndex();
  if (index.some((it) => it.bvid === record.bvid)) {
    return { ok: true, skipped: true, bvid: record.bvid };
  }

  // 1) 用户已授权保存目录 → 直接写文件，不经过下载系统
  let warning = null;
  if (await hasSaveDir()) {
    const r = await writeViaDir(record);
    if (r && r.ok) {
      const entry = {
        bvid: record.bvid,
        title: record.title,
        cover: record.cover,
        url: record.url,
        savedAt: record.savedAt,
        source: record.source || 'web',
        files: { json: r.files.json, cover: r.files.cover },
        coverError: r.coverError || null,
        mode: 'dir'
      };
      await writeIndex([entry, ...index]);
      return { ok: true, skipped: false, bvid: record.bvid, entry, mode: 'dir' };
    }
    if (r && r.code === 'NEED_PERMISSION') {
      warning = 'dir-permission';
      await setBadge('!');
    }
  }

  // 2) 兜底：chrome.downloads
  return saveByDownload(record, index, warning);
}

globalThis.BiliFavSaveRecord = saveRecord;

/* ============ 消息 ============ */

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message) return false;

  if (message.type === 'save-record' && message.record) {
    saveRecord(message.record)
      .then((res) => sendResponse(res))
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }

  if (message.type === 'get-history') {
    readIndex().then((list) => sendResponse({ ok: true, list }));
    return true;
  }

  if (message.type === 'open-folder') {
    try {
      chrome.downloads.showDefaultFolder();
      sendResponse({ ok: true });
    } catch (e) {
      sendResponse({ ok: false, error: String((e && e.message) || e) });
    }
    return false;
  }

  if (message.type === 'clear-badge') {
    setBadge('');
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === 'get-sync-config') {
    Promise.all([globalThis.BiliFavSync.getConfig(), globalThis.BiliFavSync.getRuntime()])
      .then(([config, runtime]) => sendResponse({ ok: true, config, runtime }))
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }

  if (message.type === 'list-folders') {
    globalThis.BiliFavSync.listMyFolders()
      .then((r) => sendResponse({ ok: true, ...r }))
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }

  if (message.type === 'save-sync-config') {
    globalThis.BiliFavSync.saveSyncConfig(message.config || {})
      .then((config) => sendResponse({ ok: true, config }))
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }

  if (message.type === 'sync-now') {
    globalThis.BiliFavSync.runFavoriteSync()
      .then((r) => sendResponse(r))
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }

  return false;
});

/* ============ 定时器 ============ */

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm && alarm.name === globalThis.BiliFavSync.SYNC_ALARM) {
    globalThis.BiliFavSync.runFavoriteSync().catch(() => {});
  }
});

chrome.runtime.onInstalled.addListener(() => {
  globalThis.BiliFavSync.getConfig().then((cfg) => globalThis.BiliFavSync.applyAlarm(cfg)).catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  globalThis.BiliFavSync.getConfig().then((cfg) => globalThis.BiliFavSync.applyAlarm(cfg)).catch(() => {});
});