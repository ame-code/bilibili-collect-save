// 离屏文档：Service Worker 里用不了 File System Access API 的写文件接口，由这里代劳。
// 打开用户授权过的目录，把 JSON 与封面直接写进 bili-fav/ 子文件夹（不经过下载系统）。
(() => {
  const { sanitizeName, extFromUrl } = globalThis.BiliFavUtil;
  const { getSaveDir } = globalThis.BiliFavStore;

  async function fileExists(dir, name) {
    try { await dir.getFileHandle(name); return true; } catch (e) { return false; }
  }

  async function writeFile(dir, name, data) {
    const fh = await dir.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(data);
    await w.close();
  }

  async function writeRecord(record) {
    const handle = await getSaveDir();
    if (!handle) return { ok: false, code: 'NO_DIR' };

    const perm = await handle.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted') return { ok: false, code: 'NEED_PERMISSION', perm };

    try {
      const dir = await handle.getDirectoryHandle('bili-fav', { create: true });
      const base = sanitizeName(record.title);
      const ext = extFromUrl(record.cover);

      // 同名文件已存在时，顺延成「标题 (2)」这样，避免覆盖
      let nameBase = base;
      for (let i = 2; i < 200; i++) {
        const jsonTaken = await fileExists(dir, nameBase + '.json');
        const coverTaken = record.cover ? await fileExists(dir, nameBase + '.' + ext) : false;
        if (!jsonTaken && !coverTaken) break;
        nameBase = `${base} (${i})`;
      }

      const jsonName = nameBase + '.json';
      const coverName = record.cover ? nameBase + '.' + ext : null;

      // JSON 里同步记录实际文件名，方便两者对上号
      const payload = JSON.stringify({
        ...record,
        localFiles: { json: `bili-fav/${jsonName}`, cover: coverName ? `bili-fav/${coverName}` : null }
      }, null, 2);
      await writeFile(dir, jsonName, payload);

      let coverOk = false;
      let coverError = null;
      if (coverName) {
        try {
          const res = await fetch(record.cover);
          if (!res.ok) throw new Error('HTTP ' + res.status);
          await writeFile(dir, coverName, await res.arrayBuffer());
          coverOk = true;
        } catch (e) {
          coverError = String((e && e.message) || e);
        }
      }

      return {
        ok: true,
        files: { json: `bili-fav/${jsonName}`, cover: coverOk ? `bili-fav/${coverName}` : null },
        coverError,
        dirName: handle.name
      };
    } catch (e) {
      return { ok: false, code: 'WRITE_ERROR', error: String((e && e.message) || e) };
    }
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || message.target !== 'offscreen') return false;
    if (message.type === 'write-record') {
      writeRecord(message.record)
        .then((r) => sendResponse(r))
        .catch((e) => sendResponse({ ok: false, code: 'WRITE_ERROR', error: String(e) }));
      return true;
    }
    if (message.type === 'ping') {
      sendResponse({ ok: true });
      return false;
    }
    return false;
  });
})();
