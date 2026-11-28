// 弹窗：展示最近归档记录，并提供打开下载目录的入口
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

document.getElementById('openFolder').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'open-folder' });
});

load().catch(() => render([]));
