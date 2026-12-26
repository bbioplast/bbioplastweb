// Home page: category tiles that open the products page already filtered to that category.
(async () => {
  const nav = document.querySelector('#home-categories');
  if (!nav) return;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  try {
    const response = await fetch('/api/catalog');
    if (!response.ok) throw Error('unavailable');
    const catalog = await response.json();
    const counts = new Map(), covers = new Map();
    for (const p of catalog.products) { counts.set(p.category_id, (counts.get(p.category_id) || 0) + 1); if (!covers.has(p.category_id) && /^(https:\/\/|\/media\/[a-f0-9]{64}\.png$)/i.test(p.image || '')) covers.set(p.category_id, p.image); }
    const tiles = catalog.categories.map(c => ({ ...c, count: counts.get(c.id) || 0, cover: covers.get(c.id) || '' })).filter(c => c.count > 0)
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'th'));
    if (!tiles.length) return;
    nav.innerHTML = tiles.map(c => `<a class="home-category" href="/products?category=${encodeURIComponent(c.id)}"><span class="home-category-image">${c.cover ? `<img src="${esc(c.cover)}" alt="" loading="lazy" width="240" height="240">` : '<span class="home-category-placeholder">B&amp;B</span>'}</span><span class="home-category-name">${esc(c.name)}</span><span class="home-category-count">${c.count.toLocaleString('th-TH')} รายการ</span></a>`).join('');
    nav.querySelectorAll('img').forEach(img => img.addEventListener('error', () => { img.hidden = true; img.parentElement.insertAdjacentHTML('beforeend', '<span class="home-category-placeholder">B&amp;B</span>'); }, { once: true }));
    nav.hidden = false;
  } catch { /* the "view all products" button above still works */ }
})();
