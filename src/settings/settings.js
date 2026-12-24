// 设置页：保存目录授权 + 收藏夹轮询同步配置
const $ = (id) => document.getElementById(id);

let cfg = null;
let loadedFolders = null;

function fmtTime(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function setStatus(el, text, level) {
  el.textContent = text;
  el.className = 'status' + (level ? ' ' + level : '');
}

/* ---------- 保存目录 ---------- */
async function refreshDir() {
  let handle = null;
  try { handle = await BiliFavStore.getSaveDir(); } catch (e) { handle = null; }
  const st = $('dirStatus');
  const reauth = $('reauth');
  const clear = $('clearDir');

  if (!handle) {
    setStatus(st, '未设置：仍使用浏览器下载目录（会有下载提示与下载记录）', 'err');
    reauth.classList.add('hidden');
    clear.classList.add('hidden');
    return;
  }

  const perm = await BiliFavStore.dirPermission(handle);
  if (perm === 'granted') {
    setStatus(st, `已设置：目录「${handle.name}」→ 直接写入 ${handle.name}/bili-fav/（已授权，无下载提示）`, 'ok');
    reauth.classList.add('hidden');
  } else {
    setStatus(st, `已设置：目录「${handle.name}」，但授权状态为 ${perm}，请点「重新授权」`, 'err');
    reauth.classList.remove('hidden');
  }
  clear.classList.remove('hidden');
}

$('pickDir').addEventListener('click', async () => {
  try {
    const handle = await window.showDirectoryPicker({ id: 'bili-fav-save-dir', mode: 'readwrite' });
    const p = await handle.queryPermission({ mode: 'readwrite' });
    if (p !== 'granted') await handle.requestPermission({ mode: 'readwrite' });
    await BiliFavStore.setSaveDir(handle);
    await refreshDir();
  } catch (e) {
    if (e && e.name === 'AbortError') return;
    setStatus($('dirStatus'), '选择目录失败：' + String((e && e.message) || e), 'err');
  }
});

$('reauth').addEventListener('click', async () => {
  try {
    const handle = await BiliFavStore.getSaveDir();
    if (!handle) return;
    const p = await handle.requestPermission({ mode: 'readwrite' });
    await refreshDir();
    if (p !== 'granted') setStatus($('dirStatus'), '未获得授权（' + p + '）。', 'err');
  } catch (e) {
    setStatus($('dirStatus'), '授权失败：' + String((e && e.message) || e), 'err');
  }
});

$('clearDir').addEventListener('click', async () => {
  await BiliFavStore.clearSaveDir();
  await refreshDir();
});

/* ---------- 收藏夹同步 ---------- */
function renderFolders() {
  const box = $('folders');
  box.textContent = '';
  if (!loadedFolders) return;
  if (!loadedFolders.length) {
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = '没有找到收藏夹。';
    box.appendChild(p);
    return;
  }
  const chosen = new Set((cfg && cfg.selectedIds) || []);
  for (const f of loadedFolders) {
    const label = document.createElement('label');
    label.className = 'folder';

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = f.id;
    cb.checked = chosen.has(f.id);

    const name = document.createElement('span');
    name.className = 'fname';
    name.textContent = f.title || '(无标题收藏夹)';

    const count = document.createElement('span');
    count.className = 'count';
    count.textContent = (f.count == null ? '' : f.count) + ' 条';

    label.append(cb, name, count);
    box.appendChild(label);
  }
}

function showRuntime(rt) {
  const el = $('lastSync');
  if (!rt || !rt.lastRunAt) { el.textContent = '尚未同步过。'; return; }
  const r = rt.lastResult || {};
  let s = '上次同步：' + fmtTime(rt.lastRunAt) + ' · 扫描 ' + (r.scanned || 0) + ' 条，新增 ' + (r.added || 0) + ' 条';
  if (r.skipped) s += '，跳过 ' + r.skipped;
  if (r.failed) s += '，失败 ' + r.failed;
  if (r.errors && r.errors.length) s += ' · ' + r.errors[0];
  el.textContent = s;
}

async function loadSyncState() {
  const res = await chrome.runtime.sendMessage({ type: 'get-sync-config' });
  if (!res || !res.ok) { setStatus($('syncMsg'), '读取设置失败：' + ((res && res.error) || '未知'), 'err'); return; }
  cfg = res.config;
  $('syncEnabled').checked = !!cfg.enabled;
  $('interval').value = String(cfg.intervalMinutes || 10);
  $('includeExisting').checked = !!cfg.includeExisting;
  if (cfg.selectedIds && cfg.selectedIds.length && !loadedFolders) {
    $('folderStatus').textContent = '已选 ' + cfg.selectedIds.length + ' 个收藏夹（点按钮可重新选择）';
  }
  showRuntime(res.runtime);
}

$('loadFolders').addEventListener('click', async () => {
  const st = $('folderStatus');
  st.textContent = '读取中…';
  try {
    const res = await chrome.runtime.sendMessage({ type: 'list-folders' });
    if (!res || !res.ok) { st.textContent = (res && res.error) || '读取失败'; return; }
    loadedFolders = res.folders || [];
    st.textContent = (res.uname || '') + ' · 共 ' + loadedFolders.length + ' 个收藏夹';
    renderFolders();
  } catch (e) {
    st.textContent = '读取失败：' + String((e && e.message) || e);
  }
});

$('saveSync').addEventListener('click', async () => {
  const msg = $('syncMsg');
  const enabled = $('syncEnabled').checked;
  const intervalMinutes = Number($('interval').value) || 10;
  const includeExisting = $('includeExisting').checked;

  let selectedIds;
  if (loadedFolders) {
    selectedIds = [...document.querySelectorAll('#folders input[type=checkbox]:checked')].map((x) => x.value);
  } else {
    selectedIds = (cfg && cfg.selectedIds) || [];
  }

  if (enabled && selectedIds.length === 0) {
    setStatus(msg, '请先点「读取我的收藏夹」，并至少勾选一个收藏夹。', 'err');
    return;
  }

  $('saveSync').disabled = true;
  setStatus(msg, '正在保存（首次选择的收藏夹需要读取一次基线）…');
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'save-sync-config',
      config: { enabled, intervalMinutes, selectedIds, includeExisting }
    });
    if (res && res.ok) {
      cfg = res.config;
      setStatus(msg, '设置已保存。' + (enabled ? '已开启定时同步。' : '当前未启用定时同步。'), 'ok');
      await loadSyncState();
    } else {
      setStatus(msg, '保存失败：' + ((res && res.error) || '未知'), 'err');
    }
  } catch (e) {
    setStatus(msg, '保存失败：' + String((e && e.message) || e), 'err');
  } finally {
    $('saveSync').disabled = false;
  }
});

$('syncNow').addEventListener('click', async () => {
  const msg = $('syncMsg');
  $('syncNow').disabled = true;
  setStatus(msg, '正在同步…');
  try {
    const res = await chrome.runtime.sendMessage({ type: 'sync-now' });
    if (res && res.ok) {
      setStatus(msg, '同步完成：扫描 ' + res.scanned + ' 条，新增 ' + res.added + ' 条' + (res.skipped ? '，跳过 ' + res.skipped : '') + (res.failed ? '，失败 ' + res.failed : ''), res.failed ? 'err' : 'ok');
    } else {
      setStatus(msg, '同步未完成：' + ((res && res.error) || '未知'), 'err');
    }
    await loadSyncState();
  } catch (e) {
    setStatus(msg, '同步失败：' + String((e && e.message) || e), 'err');
  } finally {
    $('syncNow').disabled = false;
  }
});

refreshDir();
loadSyncState().catch((e) => setStatus($('syncMsg'), '读取设置失败：' + String(e), 'err'));
