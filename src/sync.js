// 收藏夹轮询同步：定期查看收藏夹里的新收藏（含手机 App 收藏的），补存到本地。
// 依赖 chrome.alarms 定时器；水位线（watermark）记每个收藏夹「已处理到的最新 fav_time」。
(() => {
  const SYNC_CONFIG_KEY = 'syncConfig';
  const SYNC_RUNTIME_KEY = 'syncRuntime';
  const SYNC_ALARM = 'bili-fav-sync';
  const DEFAULT_INTERVAL = 10;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function normalizeConfig(raw) {
    const c = raw || {};
    return {
      enabled: !!c.enabled,
      intervalMinutes: Number(c.intervalMinutes) || DEFAULT_INTERVAL,
      selectedIds: Array.isArray(c.selectedIds) ? c.selectedIds.map(String) : [],
      includeExisting: !!c.includeExisting,
      watermarks: c.watermarks && typeof c.watermarks === 'object' ? c.watermarks : {}
    };
  }

  async function getConfig() {
    const d = await chrome.storage.local.get(SYNC_CONFIG_KEY);
    return normalizeConfig(d[SYNC_CONFIG_KEY]);
  }

  async function getRuntime() {
    const d = await chrome.storage.local.get(SYNC_RUNTIME_KEY);
    return d[SYNC_RUNTIME_KEY] || null;
  }

  // 统一处理 B 站接口返回值
  async function apiGet(url) {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    let json;
    try { json = await res.json(); } catch (e) { throw new Error('接口返回不是 JSON'); }
    if (json.code === -101) throw new Error('未登录 B 站（请先在浏览器登录）');
    if (json.code === -412) throw new Error('被 B 站风控拦截，请稍后再试');
    if (json.code !== 0) throw new Error(json.message || ('接口错误 code ' + json.code));
    return json.data;
  }

  async function getLoginInfo() {
    const d = await apiGet('https://api.bilibili.com/x/web-interface/nav');
    if (!d || !d.isLogin) throw new Error('当前浏览器未登录 B 站，请先登录');
    return { mid: d.mid, uname: d.uname };
  }

  // 我的收藏夹列表（含私密收藏夹）
  async function listMyFolders() {
    const me = await getLoginInfo();
    const data = await apiGet('https://api.bilibili.com/x/v3/fav/folder/created/list-all?up_mid=' + encodeURIComponent(me.mid) + '&type=0');
    const list = (data && data.list) || [];
    return {
      mid: me.mid,
      uname: me.uname,
      folders: list.map((f) => ({ id: String(f.id), title: f.title, count: f.media_count }))
    };
  }

  function resourceListUrl(mediaId, pn) {
    return 'https://api.bilibili.com/x/v3/fav/resource/list?media_id=' + encodeURIComponent(mediaId)
      + '&pn=' + pn + '&ps=20&order=mtime&type=0&platform=web';
  }

  // 读收藏夹第一页里最新的 fav_time，当作「基线」，之后只看比它更新的
  async function topFavTime(mediaId) {
    const data = await apiGet(resourceListUrl(mediaId, 1));
    const medias = (data && data.medias) || [];
    let top = 0;
    for (const m of medias) top = Math.max(top, Number(m.fav_time) || 0);
    return top;
  }

  function normalizePic(pic) {
    if (!pic) return '';
    return pic.startsWith('//') ? 'https:' + pic : pic;
  }
  function originalPic(pic) {
    return normalizePic(pic).split('@')[0];
  }

  // 用和网页收藏路径一样的字段结构组装记录
  function recordFromView(d, folderId, favTime) {
    return {
      bvid: d.bvid,
      avid: d.aid,
      title: d.title,
      description: d.desc || '',
      cover: originalPic(d.pic),
      url: 'https://www.bilibili.com/video/' + d.bvid,
      owner: d.owner ? { mid: d.owner.mid, name: d.owner.name, face: normalizePic(d.owner.face) } : null,
      tname: d.tname || '',
      duration: d.duration || 0,
      pubdate: d.pubdate ? new Date(d.pubdate * 1000).toISOString() : null,
      savedAt: new Date().toISOString(),
      stat: d.stat ? {
        view: d.stat.view, danmaku: d.stat.danmaku, reply: d.stat.reply,
        favorite: d.stat.favorite, coin: d.stat.coin, share: d.stat.share, like: d.stat.like
      } : null,
      favFolderIds: [String(folderId)],
      pageUrl: '',
      source: 'sync',
      favTime: favTime ? new Date(favTime * 1000).toISOString() : null
    };
  }

  // view 接口失败时的兜底：用收藏夹列表里已有的字段
  function recordFromMedia(m, folderId) {
    const cc = m.cnt_info || {};
    const bvid = m.bvid || m.bv_id;
    return {
      bvid,
      avid: m.id,
      title: m.title,
      description: m.intro || '',
      cover: originalPic(m.cover),
      url: 'https://www.bilibili.com/video/' + bvid,
      owner: m.upper ? { mid: m.upper.mid, name: m.upper.name, face: normalizePic(m.upper.face) } : null,
      tname: '',
      duration: m.duration || 0,
      pubdate: m.pubtime ? new Date(m.pubtime * 1000).toISOString() : null,
      savedAt: new Date().toISOString(),
      stat: { view: cc.play || 0, danmaku: cc.danmaku || 0, reply: 0, favorite: cc.collect || 0, coin: 0, share: 0, like: 0 },
      favFolderIds: [String(folderId)],
      pageUrl: '',
      source: 'sync',
      favTime: m.fav_time ? new Date(m.fav_time * 1000).toISOString() : null
    };
  }

  async function buildSyncRecord(m, folderId) {
    const bvid = m.bvid || m.bv_id;
    try {
      const d = await apiGet('https://api.bilibili.com/x/web-interface/view?bvid=' + encodeURIComponent(bvid));
      return recordFromView(d, folderId, m.fav_time);
    } catch (e) {
      return recordFromMedia(m, folderId);
    }
  }

  let running = null;

  function runFavoriteSync() {
    if (running) return running;
    running = doSync().finally(() => { running = null; });
    return running;
  }

  async function doSync() {
    const cfg = await getConfig();
    if (!cfg.selectedIds.length) {
      return { ok: false, error: '还没有选择要同步的收藏夹，请到设置页选择' };
    }

    let added = 0, scanned = 0, skipped = 0, failed = 0;
    const errors = [];
    const watermarks = { ...cfg.watermarks };

    for (const folderId of cfg.selectedIds) {
      let wm = Number(watermarks[folderId] || 0);
      let top = wm;
      try {
        for (let pn = 1; pn <= 100; pn++) {
          const data = await apiGet(resourceListUrl(folderId, pn));
          const medias = (data && data.medias) || [];
          if (!medias.length) break;

          let hitOld = false;
          for (const m of medias) {
            const ft = Number(m.fav_time) || 0;
            if (ft <= wm) { hitOld = true; continue; }
            scanned++;
            if (ft > top) top = ft;

            if (Number(m.type) !== 2) { skipped++; continue; }
            const bvid = m.bvid || m.bv_id;
            if (!bvid) { skipped++; continue; }

            try {
              const rec = await buildSyncRecord(m, folderId);
              const res = await globalThis.BiliFavSaveRecord(rec);
              if (res && res.ok) { if (res.skipped) skipped++; else added++; }
              else { failed++; if (errors.length < 5) errors.push((res && res.error) || '保存失败'); }
            } catch (e) {
              failed++;
              if (errors.length < 5) errors.push(String((e && e.message) || e));
            }
          }

          if (hitOld || !data.has_more) break;
          await sleep(250);
        }
      } catch (e) {
        errors.push('收藏夹 ' + folderId + '：' + String((e && e.message) || e));
      }
      if (top > wm) watermarks[folderId] = top;
    }

    await chrome.storage.local.set({ [SYNC_CONFIG_KEY]: { ...cfg, watermarks } });

    const result = { ok: errors.length === 0, added, scanned, skipped, failed, errors };
    await chrome.storage.local.set({ [SYNC_RUNTIME_KEY]: { lastRunAt: Date.now(), lastResult: result } });

    if (added > 0) {
      try {
        await chrome.action.setBadgeBackgroundColor({ color: '#b23a2f' });
        await chrome.action.setBadgeText({ text: added > 99 ? '99+' : String(added) });
      } catch (e) {}
    }

    return result;
  }

  async function applyAlarm(cfg) {
    try { await chrome.alarms.clear(SYNC_ALARM); } catch (e) {}
    if (cfg.enabled && cfg.selectedIds.length) {
      await chrome.alarms.create(SYNC_ALARM, {
        periodInMinutes: Math.max(1, cfg.intervalMinutes || DEFAULT_INTERVAL),
        delayInMinutes: 1
      });
    }
  }

  async function saveSyncConfig(input) {
    const cur = await getConfig();
    const next = {
      enabled: !!input.enabled,
      intervalMinutes: Math.max(1, Number(input.intervalMinutes) || DEFAULT_INTERVAL),
      selectedIds: [...new Set((input.selectedIds || []).map(String))],
      includeExisting: !!input.includeExisting,
      watermarks: { ...cur.watermarks }
    };

    // 新勾选的收藏夹还没水位线：建立基线（只看之后新增的）；勾了「补存已有」则从 0 开始全量
    for (const id of next.selectedIds) {
      if (next.watermarks[id] === undefined) {
        next.watermarks[id] = next.includeExisting ? 0 : await topFavTime(id);
      }
    }

    await chrome.storage.local.set({ [SYNC_CONFIG_KEY]: next });
    await applyAlarm(next);
    return next;
  }

  globalThis.BiliFavSync = { getConfig, getRuntime, listMyFolders, runFavoriteSync, saveSyncConfig, applyAlarm, SYNC_ALARM, SYNC_CONFIG_KEY };
})();
