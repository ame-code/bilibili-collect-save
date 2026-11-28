// 页面世界脚本：监听 B 站“收藏视频”请求，成功后把结果传给隔离世界
// 该脚本运行在 MAIN world，可直接观察页面发起的 fetch / XMLHttpRequest
(() => {
  if (window.__biliFavHookInstalled) return;
  window.__biliFavHookInstalled = true;

  // 已知的收藏动作接口路径（PC 端与移动端各一份）
  const DEAL_PATHS = [
    '/medialist/gateway/coll/resource/deal',
    '/x/v3/fav/resource/deal',
    '/x/v2/fav/video'
  ];

  function isDealUrl(url) {
    if (!url) return false;
    return DEAL_PATHS.some((p) => String(url).indexOf(p) !== -1);
  }

  // 把请求体解析成普通对象（可能是表单字符串、FormData 或 JSON）
  function parseBody(body) {
    const out = {};
    if (!body) return out;
    try {
      if (typeof body === 'string') {
        if (body.trim().startsWith('{')) {
          Object.assign(out, JSON.parse(body));
        } else {
          new URLSearchParams(body).forEach((v, k) => { out[k] = v; });
        }
      } else if (typeof FormData !== 'undefined' && body instanceof FormData) {
        body.forEach((v, k) => { out[k] = typeof v === 'string' ? v : ''; });
      } else if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
        body.forEach((v, k) => { out[k] = v; });
      } else if (typeof body === 'object') {
        Object.assign(out, body);
      }
    } catch (e) {
      // 解析失败不影响页面本身，直接忽略
    }
    return out;
  }

  function currentBvid() {
    try {
      const s = window.__INITIAL_STATE__;
      if (s && typeof s.bvid === 'string') return s.bvid;
      if (s && s.videoData && typeof s.videoData.bvid === 'string') return s.videoData.bvid;
    } catch (e) {}
    return '';
  }

  // 只有“加入收藏”成功才需要处理，取消收藏不触发保存
  function handleResult(requestBody, json) {
    try {
      if (!json || json.code !== 0) return;
      const body = parseBody(requestBody);
      const added = String(body.add_media_ids || '').trim();
      if (!added) return;
      const rid = Number(body.rid) || 0;
      if (!rid) return;
      window.postMessage({
        source: 'bili-fav-hook',
        kind: 'fav-success',
        payload: {
          rid,                       // 稿件 avid
          type: Number(body.type) || 2,
          addMediaIds: added.split(',').map((s) => s.trim()).filter(Boolean),
          bvidFromState: currentBvid(),
          pageUrl: location.href
        }
      }, '*');
    } catch (e) {}
  }

  // ---- 拦截 fetch ----
  const rawFetch = window.fetch;
  if (typeof rawFetch === 'function') {
    window.fetch = function (input, init) {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      const body = init && init.body !== undefined ? init.body : null;
      const promise = rawFetch.apply(this, arguments);
      if (isDealUrl(url)) {
        promise.then((res) => {
          // 克隆响应，避免影响页面自身读取
          res.clone().json().then((json) => handleResult(body, json)).catch(() => {});
        }).catch(() => {});
      }
      return promise;
    };
  }

  // ---- 拦截 XMLHttpRequest ----
  const XHR = XMLHttpRequest.prototype;
  const rawOpen = XHR.open;
  const rawSend = XHR.send;
  XHR.open = function (method, url) {
    try { this.__biliFavUrl = String(url || ''); } catch (e) {}
    return rawOpen.apply(this, arguments);
  };
  XHR.send = function (body) {
    try {
      if (isDealUrl(this.__biliFavUrl)) {
        const self = this;
        self.addEventListener('load', function () {
          let json = null;
          try { json = JSON.parse(self.responseText); } catch (e) { return; }
          handleResult(body, json);
        });
      }
    } catch (e) {}
    return rawSend.apply(this, arguments);
  };
})();
