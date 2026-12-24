// 隔离世界脚本：接收页面世界的收藏事件，取视频信息，交给后台落盘并给出提示
(() => {
  if (window.__biliFavContentInstalled) return;
  window.__biliFavContentInstalled = true;

  const VIEW_API = 'https://api.bilibili.com/x/web-interface/view';
  // 正在处理的 rid，避免同一次收藏被重复触发（fetch 与 XHR 双路监听）
  const inFlight = new Set();

  function normalizePic(pic) {
    if (!pic) return '';
    if (pic.startsWith('//')) return 'https:' + pic;
    return pic;
  }

  // 有些封面地址带 @ 后缀的裁切参数，保存原图更实用
  function originalPic(pic) {
    const url = normalizePic(pic);
    return url.split('@')[0];
  }

  async function fetchView(aid) {
    const res = await fetch(`${VIEW_API}?aid=${aid}`, { credentials: 'include' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const json = await res.json();
    if (!json || json.code !== 0 || !json.data) {
      throw new Error((json && json.message) || '接口返回异常');
    }
    return json.data;
  }

  function buildRecord(d, extra) {
    const now = new Date();
    return {
      bvid: d.bvid,
      avid: d.aid,
      title: d.title,
      description: d.desc || '',
      cover: originalPic(d.pic),
      url: `https://www.bilibili.com/video/${d.bvid}`,
      owner: d.owner ? { mid: d.owner.mid, name: d.owner.name, face: normalizePic(d.owner.face) } : null,
      tname: d.tname || '',
      duration: d.duration || 0,
      pubdate: d.pubdate ? new Date(d.pubdate * 1000).toISOString() : null,
      savedAt: now.toISOString(),
      stat: d.stat ? {
        view: d.stat.view, danmaku: d.stat.danmaku, reply: d.stat.reply,
        favorite: d.stat.favorite, coin: d.stat.coin, share: d.stat.share, like: d.stat.like
      } : null,
      favFolderIds: extra.addMediaIds || [],
      pageUrl: extra.pageUrl || ''
    };
  }

  async function onFavSuccess(payload) {
    const rid = Number(payload && payload.rid);
    if (!rid) return;
    if (inFlight.has(rid)) return;
    inFlight.add(rid);
    try {
      // 收藏类型 2 = 常规视频，其余（番剧、音频等）暂不处理
      if (Number(payload.type) !== 2) {
        showToast('已忽略', '当前收藏类型暂不支持保存');
        return;
      }
      const d = await fetchView(rid);
      const record = buildRecord(d, payload);
      const resp = await chrome.runtime.sendMessage({ type: 'save-record', record });
      if (resp && resp.ok) {
        if (resp.skipped) {
          showToast('已经存过了', record.title);
        } else if (resp.warning === 'dir-permission') {
          showToast('已存到下载目录', '保存目录授权失效，点插件图标重新授权');
        } else {
          showToast('已保存到本地', record.title);
        }
      } else {
        showToast('保存失败', (resp && resp.error) || '未知原因');
      }
    } catch (err) {
      showToast('保存失败', String((err && err.message) || err));
    } finally {
      setTimeout(() => inFlight.delete(rid), 3000);
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== 'bili-fav-hook') return;
    if (data.kind === 'fav-success') onFavSuccess(data.payload);
  });

  // ---- 右下角提示（Shadow DOM 隔离，避免被 B 站样式影响）----
  let host = null;
  let timer = 0;

  function ensureHost() {
    if (host && document.documentElement.contains(host)) return host;
    host = document.createElement('div');
    host.id = 'bili-fav-toast-host';
    host.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483647;';
    document.documentElement.appendChild(host);
    return host;
  }

  function showToast(headline, detail) {
    const el = ensureHost();
    const root = el.shadowRoot || el.attachShadow({ mode: 'open' });
    root.innerHTML = '';

    const style = document.createElement('style');
    style.textContent = `
      .card {
        box-sizing: border-box;
        max-width: 300px;
        padding: 12px 14px 13px;
        background: #16181d;
        color: #f2f3f5;
        border-radius: 10px;
        border-left: 3px solid #fb7299;
        box-shadow: 0 10px 30px rgba(0,0,0,.35);
        font: 13px/1.45 system-ui, 'Microsoft YaHei', sans-serif;
        animation: in .18s ease-out;
      }
      .h { font-weight: 600; letter-spacing: .02em; }
      .d { margin-top: 3px; color: #b9bcc4; font-size: 12px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
      @keyframes in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
    `;
    const card = document.createElement('div');
    card.className = 'card';
    const h = document.createElement('div');
    h.className = 'h';
    h.textContent = headline;
    const dd = document.createElement('div');
    dd.className = 'd';
    dd.textContent = detail || '';
    card.append(h, dd);
    root.append(style, card);

    clearTimeout(timer);
    timer = setTimeout(() => {
      if (host) host.remove();
      host = null;
    }, 4000);
  }
})();
