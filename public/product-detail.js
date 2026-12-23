(() => {
  const host = document.querySelector('#product-detail-cart');
  const article = document.querySelector('[data-product-id]');
  if (!host || !article || !window.QuoteCart) return;
  fetch('/api/catalog').then(r => { if (!r.ok) throw Error('unavailable'); return r.json(); }).then(catalog => {
    const product = catalog.products.find(p => p.id === article.dataset.productId);
    if (!product) return;
    QuoteCart.setCatalog(catalog);
    host.innerHTML = QuoteCart.form(product, false);
    document.querySelectorAll('[data-related-id]').forEach(card => {
      const related = catalog.products.find(p => p.id === card.dataset.relatedId);
      const slot = card.querySelector('[data-related-cart]');
      if (related && slot) slot.outerHTML = QuoteCart.form(related, true);
    });
  }).catch(() => { host.innerHTML = '<a class="button" href="/shop">ขอใบเสนอราคา</a>'; });
})();

(() => {
  const main = document.querySelector('#product-main-image');
  const thumbs = document.querySelectorAll('.product-thumb');
  if (!main || !thumbs.length) return;
  thumbs.forEach(button => button.addEventListener('click', () => {
    main.src = button.dataset.full;
    thumbs.forEach(other => other.setAttribute('aria-current', String(other === button)));
  }));
})();
