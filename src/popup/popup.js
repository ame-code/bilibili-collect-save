// 弹窗：最近归档列表 + 保存方式/同步状态速览 + 设置入口
function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function render(list) {
  const box = document.getElementById('list');
  const empty = document.getElementById('empty');
  const count = document.getElementById('count');
  box.textContent = '';

  if (!list.length) {
    empty.hidden = false;
    count.textContent = '尚未保存任何视频';
    return;
  }

  empty.hidden = true;
  count.textContent = `本地已存 ${list.length} 条`;

  list.forEach((item, i) => {
    const a = document.createElement('a');
    a.className = 'item';
    a.href = item.url || '#';
    a.target = '_blank';
    a.rel = 'noreferrer';

    const no = document.createElement('div');
    no.className = 'no';
    no.textContent = String(list.length - i).padStart(2, '0');

    const title = document.createElement('div');
    title.className = 'title';
    title.textContent = item.title || '(无标题)';

    const meta = document.createElement('div');
    meta.className = 'meta';
    const time = document.createElement('span');
    time.textContent = fmtTime(item.savedAt);
    const file = document.createElement('span');
    file.className = 'file';
    file.textContent = item.files && item.files.json ? item.files.json : '';
    meta.append(time, file);

    a.append(no, title, meta);
    box.appendChild(a);
  });
}

async function load() {
  const resp = await chrome.runtime.sendMessage({ type: 'get-history' });
  render(resp && resp.ok && Array.isArray(resp.list) ? resp.list : []);
}

async function refreshQuick() {
  // 保存方式
  let handle = null;
  try { handle = await BiliFavStore.getSaveDir(); } catch (e) { handle = null; }
  const saveText = document.getElementById('saveModeText');
  if (handle) {
    const perm = await BiliFavStore.dirPermission(handle);
    saveText.textContent = perm === 'granted' ? `直写「${handle.name}」/bili-fav` : `「${handle.name}」待重新授权`;
  } else {
    saveText.textContent = '未设置（走下载目录）';
  }

  // 同步状态
  try {
    const resp = await chrome.runtime.sendMessage({ type: 'get-sync-config' });
    const line = document.getElementById('syncLine');
    if (resp && resp.ok) {
      const c = resp.config;
      line.textContent = c.enabled ? `已开启 · 每 ${c.intervalMinutes} 分钟` : '未开启';
    } else {
      line.textContent = '未开启';
    }
  } catch (e) {
    document.getElementById('syncLine').textContent = '未开启';
  }
}

document.getElementById('openFolder').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'open-folder' });
});

document.getElementById('openSettings').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

document.getElementById('syncNowBtn').addEventListener('click', async () => {
  const btn = document.getElementById('syncNowBtn');
  const line = document.getElementById('syncLine');
  btn.disabled = true;
  line.textContent = '同步中…';
  try {
    const res = await chrome.runtime.sendMessage({ type: 'sync-now' });
    if (res && res.ok) line.textContent = `新增 ${res.added} 条（扫描 ${res.scanned}）`;
    else line.textContent = '同步失败：' + ((res && res.error) || '未知');
  } catch (e) {
    line.textContent = '同步失败';
  } finally {
    btn.disabled = false;
    load().catch(() => {});
  }
});

load().catch(() => render([]));
refreshQuick().catch(() => {});
chrome.runtime.sendMessage({ type: 'clear-badge' }).catch(() => {});
