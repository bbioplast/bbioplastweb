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
  const thumbs = [...document.querySelectorAll('.product-thumb')];
  if (!main || !thumbs.length) return;
  const stage = main.closest('.product-detail-image');
  let index = Math.max(0, thumbs.findIndex(b => b.getAttribute('aria-current') === 'true'));
  const counter = document.createElement('span');
  counter.className = 'product-counter';
  counter.setAttribute('aria-live', 'polite');
  stage.append(counter);
  const show = (next, scrollThumb = true) => {
    index = (next + thumbs.length) % thumbs.length;
    main.src = thumbs[index].dataset.full;
    thumbs.forEach((other, n) => other.setAttribute('aria-current', String(n === index)));
    counter.textContent = `${index + 1} / ${thumbs.length}`;
    if (scrollThumb) thumbs[index].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  show(index, false);
  thumbs.forEach((button, n) => button.addEventListener('click', () => show(n, false)));

  // Swipe (touch) or drag (mouse) the big picture left/right to move between pictures.
  let start = null;
  stage.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    start = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false };
  });
  stage.addEventListener('pointermove', e => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (!start.moved) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 8) { start = null; return; }
      if (Math.abs(dx) < 6) return;
      start.moved = true;
      stage.setPointerCapture(e.pointerId);
      main.style.transition = 'none';
    }
    main.style.transform = `translateX(${dx}px)`;
    main.style.opacity = String(Math.max(0.4, 1 - Math.abs(dx) / 600));
  });
  const finish = e => {
    if (!start || e.pointerId !== start.id) return;
    const { moved } = start, dx = e.clientX - start.x;
    start = null;
    if (!moved) return;
    main.style.transition = '';
    main.style.transform = '';
    main.style.opacity = '';
    if (Math.abs(dx) > Math.min(60, stage.clientWidth / 5) && thumbs.length > 1) show(index + (dx < 0 ? 1 : -1));
    stage.dataset.dragged = '1';
    setTimeout(() => { delete stage.dataset.dragged; }, 50);
  };
  stage.addEventListener('pointerup', finish);
  stage.addEventListener('pointercancel', finish);
  stage.addEventListener('dragstart', e => e.preventDefault());
  stage.setAttribute('tabindex', '0');
  stage.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); show(index - 1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); show(index + 1); }
  });
})();
