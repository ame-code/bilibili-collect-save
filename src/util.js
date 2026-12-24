// 通用小工具：文件名清洗、封面扩展名推断（后台 Service Worker 与离屏文档共用）
(() => {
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

  globalThis.BiliFavUtil = { sanitizeName, extFromUrl };
})();
