const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const { createServer } = require('../server');
const { hash } = require('../backend');

async function fixture(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-product-image-'));
  const app = createServer({ dataDir: dir, production: false, adminEmail: 'img@example.test', bootstrapHash: hash('img-test'), bootstrapExpires: Date.now() + 60000 });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + app.server.address().port;
  let cookie = '', csrf = '';
  const call = async (p, m = 'GET', data) => {
    const response = await fetch(origin + p, { method: m, redirect: 'manual', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Requested-With': 'BBWeb', Cookie: cookie, 'X-CSRF-Token': csrf }, body: data === undefined ? undefined : JSON.stringify(data) });
    if (response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
    const text = await response.text(); let body; try { body = JSON.parse(text); } catch { body = text; }
    return { status: response.status, data: body, headers: response.headers };
  };
  try {
    await call('/api/auth/setup', 'POST', { email: 'img@example.test', password: 'img-local-test-password', token: 'img-test' });
    csrf = (await call('/api/auth/login', 'POST', { email: 'img@example.test', password: 'img-local-test-password' })).data.csrf;
    await fn({ app, call, origin });
  } finally { await new Promise(r => app.server.close(r)); app.backend.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}

const png = (i = 0) => sharp({ create: { width: 40, height: 30, channels: 3, background: i ? { r: 10 + i * 60, g: 108, b: 224 } : '#0a6ce0' } }).png().toBuffer();

test('uploaded image can be saved on a product and is served publicly', () => fixture(async ({ app, call }) => {
  const media = await call('/api/admin/cms/media', 'POST', { name: 'DEMO-001.png', data: (await png()).toString('base64') });
  assert.equal(media.status, 201);
  assert.match(media.data.url, /^\/media\/[a-f0-9]{64}\.png$/);
  const category = app.backend.db.prepare('SELECT id FROM categories LIMIT 1').get().id;
  const saved = await call('/api/admin/products', 'POST', { sku: 'IMG-1', name: 'รูปทดสอบ', category_id: category, image: media.data.url, active: true });
  assert.ok(saved.status < 300, 'save failed ' + saved.status);
  const catalog = await call('/api/catalog');
  assert.equal(catalog.data.products.find(p => p.sku === 'IMG-1').image, media.data.url);
  const file = await fetch(new URL(media.data.url, 'http://127.0.0.1:' + app.server.address().port));
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-type'), 'image/png');
  const page = await (await fetch('http://127.0.0.1:' + app.server.address().port + '/products/IMG-1')).text();
  assert.ok(page.includes('src="' + media.data.url + '"'));
  assert.match(page, /"image":"http:\/\/[^"]*\/media\/[a-f0-9]{64}\.png"|"image":"https:\/\/[^"]*\/media\/[a-f0-9]{64}\.png"/);
}));

test('product image rejects unknown media, other local paths and non-https links', () => fixture(async ({ app, call }) => {
  const category = app.backend.db.prepare('SELECT id FROM categories LIMIT 1').get().id;
  for (const image of ['/media/' + 'a'.repeat(64) + '.png', '/etc/passwd', '/media/../x.png', 'http://example.com/a.jpg', 'javascript:alert(1)']) {
    const r = await call('/api/admin/products', 'POST', { sku: 'BAD-' + Math.random().toString(36).slice(2, 8), name: 'x', category_id: category, image });
    assert.equal(r.status, 400, image);
  }
  const ok = await call('/api/admin/products', 'POST', { sku: 'OK-HTTPS', name: 'x', category_id: category, image: 'https://example.com/a.jpg' });
  assert.ok(ok.status < 300);
}));

test('media used by a product cannot be deleted from the library', () => fixture(async ({ app, call }) => {
  const media = await call('/api/admin/cms/media', 'POST', { name: 'a.png', data: (await png()).toString('base64') });
  const category = app.backend.db.prepare('SELECT id FROM categories LIMIT 1').get().id;
  await call('/api/admin/products', 'POST', { sku: 'USED-1', name: 'x', category_id: category, image: media.data.url });
  const del = await call('/api/admin/cms/media/' + media.data.id, 'DELETE', {});
  assert.ok(del.status >= 400, 'delete must be refused while referenced, got ' + del.status);
}));

test('product editor exposes a drag-and-drop zone', () => {
  const source = fs.readFileSync(path.join(__dirname, '../public/admin.js'), 'utf8');
  for (const needle of ['id="image-drop"', "addEventListener('drop'", 'cmsUploadFiles', 'name="images"', 'multiple', 'data-remove', "'pointerdown'", "'pointermove'", 'ArrowLeft']) assert.ok(source.includes(needle), needle);
  assert.ok(!source.includes('image-url'), 'HTTPS link input must be gone from the product form');
  assert.ok(!source.includes('data-move'), 'visible arrow buttons were replaced by drag reordering');
});

test('a product keeps up to 10 images in order; the first one is the cover', () => fixture(async ({ app, call }) => {
  const category = app.backend.db.prepare('SELECT id FROM categories LIMIT 1').get().id;
  const urls = [];
  for (let i = 0; i < 3; i++) {
    const media = await call('/api/admin/cms/media', 'POST', { name: `G-${i}.png`, data: (await png(i)).toString('base64') });
    assert.equal(media.status, 201);
    urls.push(media.data.url);
  }
  assert.equal(new Set(urls).size, 3, 'test images must differ');
  const saved = await call('/api/admin/products', 'POST', { sku: 'GAL-1', name: 'หลายรูป', category_id: category, images: [urls[2], urls[0], urls[1], urls[0]], active: true });
  assert.ok(saved.status < 300, 'save failed ' + saved.status);
  const found = (await call('/api/catalog')).data.products.find(p => p.sku === 'GAL-1');
  assert.deepEqual(found.images, [urls[2], urls[0], urls[1]]);
  assert.equal(found.image, urls[2]);
  const page = await (await fetch('http://127.0.0.1:' + app.server.address().port + '/products/GAL-1')).text();
  assert.equal((page.match(/class="product-thumb"/g) || []).length, 3);
  assert.ok(page.includes('id="product-main-image" src="' + urls[2] + '"'));
  assert.ok(page.includes('data-full="' + urls[0] + '"'));
  // reorder + remove
  const admin = (await call('/api/admin/catalog')).data.products.find(p => p.sku === 'GAL-1');
  const resaved = await call('/api/admin/products/' + admin.id, 'PUT', { sku: 'GAL-1', name: 'หลายรูป', category_id: category, images: [urls[1]], active: true, version: admin.version });
  assert.ok(resaved.status < 300);
  const after = (await call('/api/catalog')).data.products.find(p => p.sku === 'GAL-1');
  assert.deepEqual(after.images, [urls[1]]);
  assert.equal(after.image, urls[1]);
}));

test('more than 10 images, and unknown images inside the list, are rejected', () => fixture(async ({ app, call }) => {
  const category = app.backend.db.prepare('SELECT id FROM categories LIMIT 1').get().id;
  const eleven = Array.from({ length: 11 }, (_, i) => 'https://example.com/' + i + '.jpg');
  assert.equal((await call('/api/admin/products', 'POST', { sku: 'MANY', name: 'x', category_id: category, images: eleven, active: true })).status, 400);
  const ten = eleven.slice(0, 10);
  assert.ok((await call('/api/admin/products', 'POST', { sku: 'TEN', name: 'x', category_id: category, images: ten, active: true })).status < 300);
  assert.equal((await call('/api/admin/products', 'POST', { sku: 'BAD', name: 'x', category_id: category, images: ['https://example.com/ok.jpg', '/media/' + 'a'.repeat(64) + '.png'], active: true })).status, 400);
  assert.equal((await call('/api/admin/products', 'POST', { sku: 'BAD2', name: 'x', category_id: category, images: ['http://example.com/insecure.jpg'], active: true })).status, 400);
}));

test('legacy products with only a single image still expose it as a one-item gallery', () => {
  const { productImages } = require('../backend');
  assert.deepEqual(productImages({ image: 'https://a/1.jpg', images: '' }), ['https://a/1.jpg']);
  assert.deepEqual(productImages({ image: '', images: '' }), []);
  assert.deepEqual(productImages({ image: 'https://a/new.jpg', images: JSON.stringify(['https://a/old.jpg', 'https://a/x.jpg']) }), ['https://a/new.jpg', 'https://a/old.jpg', 'https://a/x.jpg']);
});
