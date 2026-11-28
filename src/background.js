// 后台服务工作线程：负责去重、生成文件名、把 JSON 与封面下载到本地
const ROOT_DIR = 'bili-fav';
const HISTORY_KEY = 'savedIndex';
const HISTORY_LIMIT = 200;

// Windows / macOS / Linux 通用：替换文件名里的非法字符
function sanitizeName(name, maxLen = 80) {
  let s = String(name || '').replace(/[\\/:*?"<>|\r\n\t]/g, '_');
  s = s.replace(/\s+/g, ' ').trim();
  // 名字末尾的点在 Windows 上会被吞掉
  s = s.replace(/[. ]+$/, '');
  if (s.length > maxLen) s = s.slice(0, maxLen).trim();
  if (!s) s = 'untitled';
  return s;
}

// 从封面地址推断图片扩展名
function extFromUrl(url) {
  const m = String(url || '').match(/\.(jpe?g|png|webp|gif|avif)(?:[?#]|$)/i);
  if (!m) return 'jpg';
  const e = m[1].toLowerCase();
  return e === 'jpeg' ? 'jpg' : e;
}

function downloadFile(options) {
  return new Promise((resolve) => {
    try {
      chrome.downloads.download(options, (downloadId) => {
        const err = chrome.runtime.lastError;
        if (err) resolve({ ok: false, error: err.message });
        else resolve({ ok: true, downloadId });
      });
    } catch (e) {
      resolve({ ok: false, error: String(e && e.message || e) });
    }
  });
}

async function readIndex() {
  const data = await chrome.storage.local.get(HISTORY_KEY);
  const list = data && Array.isArray(data[HISTORY_KEY]) ? data[HISTORY_KEY] : [];
  return list;
}

async function writeIndex(list) {
  await chrome.storage.local.set({ [HISTORY_KEY]: list.slice(0, HISTORY_LIMIT) });
}

async function saveRecord(record) {
  const index = await readIndex();
  const known = index.some((it) => it.bvid === record.bvid);
  if (known) {
    return { ok: true, skipped: true, bvid: record.bvid };
  }

  const safeTitle = sanitizeName(record.title);
  const ext = extFromUrl(record.cover);
  const jsonName = `${ROOT_DIR}/${safeTitle}.json`;
  const coverName = record.cover ? `${ROOT_DIR}/${safeTitle}.${ext}` : '';

  // JSON 里同时记录本地封面文件名，日后两者能对上
  const payload = JSON.stringify({ ...record, localFiles: { json: jsonName, cover: coverName || null } }, null, 2);
  const blobUrl = 'data:application/json;charset=utf-8,' + encodeURIComponent(payload);

  const jsonRes = await downloadFile({
    url: blobUrl,
    filename: jsonName,
    saveAs: false,
    conflictAction: 'uniquify'
  });

  if (!jsonRes.ok) {
    return { ok: false, error: jsonRes.error || '下载 JSON 失败' };
  }

  let coverRes = { ok: true };
  if (coverName) {
    coverRes = await downloadFile({
      url: record.cover,
      filename: coverName,
      saveAs: false,
      conflictAction: 'uniquify'
    });
  }

  const entry = {
    bvid: record.bvid,
    title: record.title,
    cover: record.cover,
    url: record.url,
    savedAt: record.savedAt,
    files: { json: jsonName, cover: coverRes.ok ? coverName : null },
    coverError: coverRes.ok ? null : coverRes.error
  };
  await writeIndex([entry, ...index]);

  return { ok: true, skipped: false, bvid: record.bvid, entry };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message) return false;

  if (message.type === 'save-record' && message.record) {
    saveRecord(message.record)
      .then((res) => sendResponse(res))
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true; // 异步回复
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

  return false;
});
