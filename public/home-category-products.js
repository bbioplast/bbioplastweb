// Shows the products of the category currently selected in the category slider above ("OUR PRODUCTS" section).
(function () {
  const box = document.querySelector('#home-category-products');
  if (!box) return;
  const grid = box.querySelector('#home-category-grid'), title = box.querySelector('#home-category-title'), more = box.querySelector('#home-category-more');
  const LIMIT = 8;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let catalog = null, wanted = window.homeCategory || null, token = 0;

  function card(p) {
    const href = '/products/' + encodeURIComponent(p.sku);
    const status = p.stock === null ? ['จัดหาตามคำขอ', 'is-request'] : p.stock === 0 ? ['สอบถามระยะเวลาจัดส่ง', 'is-wait'] : ['มีของพร้อมส่ง', 'is-ready'];
    const image = p.image && /^(https:\/\/|\/media\/[a-f0-9]{64}\.png$)/i.test(p.image)
      ? `<img src="${esc(p.image)}" alt="" loading="lazy" width="360" height="360">` : '<span class="popular-placeholder">B&B<span>BIOPLAST TECH</span></span>';
    return `<article class="popular-card"><div class="popular-image"><a class="popular-image-link pc-image-link" href="${href}" tabindex="-1" aria-hidden="true">${image}</a><div class="pc-badges"><span class="pc-pill ${status[1]}">${status[0]}</span></div></div><div class="popular-info"><h3><a href="${href}">${esc(p.name)}</a></h3><div class="pc-meta"><span class="popular-sku">รหัสรุ่น ${esc(p.sku)}</span></div><p class="popular-description">${esc(p.description)}</p><p class="quotation-reference pc-price">${QuoteCart.money(p.price)}${p.price === null ? '' : ' <small>/ ชิ้น · ราคาอ้างอิง</small>'}</p></div>${QuoteCart.form(p, true)}</article>`;
  }

  function render() {
    if (!catalog || !wanted) return;
    const category = catalog.categories.find(c => c.id === wanted.slug);
    const list = catalog.products.filter(p => p.category_id === wanted.slug);
    title.textContent = (category?.name || wanted.name) + (list.length ? ' · ' + list.length.toLocaleString('th-TH') + ' รายการ' : '');
    more.href = '/products?category=' + encodeURIComponent(wanted.slug);
    more.hidden = !list.length;
    grid.innerHTML = list.length ? list.slice(0, LIMIT).map(card).join('') : '<p class="home-category-empty">ยังไม่มีสินค้าในหมวดนี้ในระบบ — สอบถามรุ่นที่ต้องการกับทีมงานได้เลย</p>';
    grid.querySelectorAll('img').forEach(img => img.addEventListener('error', () => { img.hidden = true; img.insertAdjacentHTML('afterend', '<span class="popular-placeholder">B&B</span>'); }, { once: true }));
    box.hidden = false;
  }

  document.addEventListener('home-category', e => { wanted = e.detail; render(); });
  (async () => {
    try {
      const response = await fetch('/api/catalog');
      if (!response.ok) throw Error('unavailable');
      catalog = await response.json();
      if (window.QuoteCart) QuoteCart.setCatalog(catalog);
      render();
    } catch { /* the "view all products" button still works */ }
  })();
})();
