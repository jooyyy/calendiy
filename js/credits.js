// 样张摄影署名：首页和排版页共用。

export async function loadCredits(selector = '#creditsList') {
  const list = document.querySelector(selector);
  if (!list) return;
  try {
    const res = await fetch('assets/samples/credits.json', { cache: 'force-cache' });
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    const seen = new Set();
    const items = Object.values(data).filter((entry) => {
      if (!entry || !entry.url || seen.has(entry.url)) return false;
      seen.add(entry.url);
      return true;
    });
    list.innerHTML = '';
    for (const entry of items) {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = entry.url;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = entry.author || 'Unsplash';
      li.appendChild(a);
      list.appendChild(li);
    }
  } catch (err) {
    list.innerHTML = '<li>样张来自 Unsplash，署名读取失败。</li>';
  }
}
