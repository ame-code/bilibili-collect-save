// 目录句柄存储：把用户通过 showDirectoryPicker 选中的目录句柄存进 IndexedDB，
// 弹窗 / 设置页 / 离屏文档 / Service Worker 同属一个扩展源，都能取到它。
(() => {
  const DB_NAME = 'bili-fav-fs';
  const STORE_NAME = 'handles';
  const DIR_KEY = 'saveDir';

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE_NAME)) req.result.createObjectStore(STORE_NAME);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGet(key) {
    const db = await openDb();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve(req.result === undefined ? null : req.result);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  }

  async function idbSet(key, value) {
    const db = await openDb();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }

  async function idbDel(key) {
    const db = await openDb();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }

  function getSaveDir() { return idbGet(DIR_KEY); }
  function setSaveDir(handle) { return idbSet(DIR_KEY, handle); }
  function clearSaveDir() { return idbDel(DIR_KEY); }

  // 查询目录的读写授权状态：'granted' | 'prompt' | 'denied'
  async function dirPermission(handle) {
    if (!handle) return 'none';
    try { return await handle.queryPermission({ mode: 'readwrite' }); } catch (e) { return 'unknown'; }
  }

  globalThis.BiliFavStore = { getSaveDir, setSaveDir, clearSaveDir, dirPermission };
})();
