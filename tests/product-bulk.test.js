const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../server');
const { hash } = require('../backend');

async function fixture(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-product-bulk-'));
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


function seed(db, n) {
  const category = db.prepare('SELECT id FROM categories LIMIT 1').get().id;
  const ids = [];
  for (let i = 0; i < n; i++) {
    const id = 'bulk-' + i;
    db.prepare('INSERT INTO products(id,sku,name,category_id,description,image,price,stock,active,popular,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(id, 'BULK-' + i, 'สินค้า ' + i, category, '', '', null, null, 1, 0, '2026-12-01T00:00:00.000Z');
    ids.push(id);
  }
  return ids;
}
const active = (db, id) => db.prepare('SELECT active,version FROM products WHERE id=?').get(id);

test('bulk hide and show update only the selected products', () => fixture(async ({ app, call }) => {
  const ids = seed(app.backend.db, 4);
  const hide = await call('/api/admin/products/bulk', 'POST', { action: 'hide', ids: ids.slice(0, 2) });
  assert.equal(hide.status, 200); assert.equal(hide.data.count, 2);
  assert.deepEqual(ids.map(id => active(app.backend.db, id).active), [0, 0, 1, 1]);
  assert.equal(active(app.backend.db, ids[0]).version, 2);
  const show = await call('/api/admin/products/bulk', 'POST', { action: 'show', ids: [ids[0]] });
  assert.equal(show.data.count, 1);
  assert.equal(active(app.backend.db, ids[0]).active, 1);
}));

test('bulk delete needs confirmation and removes only selected products', () => fixture(async ({ app, call }) => {
  const ids = seed(app.backend.db, 3);
  const refused = await call('/api/admin/products/bulk', 'POST', { action: 'delete', ids });
  assert.equal(refused.status, 400);
  assert.equal(app.backend.db.prepare('SELECT COUNT(*) n FROM products WHERE id LIKE ?').get('bulk-%').n, 3);
  const done = await call('/api/admin/products/bulk', 'POST', { action: 'delete', ids: [ids[0], ids[1], 'does-not-exist'], confirm: true });
  assert.equal(done.status, 200); assert.equal(done.data.count, 2);
  assert.deepEqual(app.backend.db.prepare('SELECT id FROM products WHERE id LIKE ?').all('bulk-%').map(r => r.id), [ids[2]]);
  const catalog = await call('/api/catalog');
  assert.ok(!catalog.data.products.some(p => p.id === ids[0]));
}));

test('bulk endpoint validates input and requires an admin session', () => fixture(async ({ app, call, origin }) => {
  const ids = seed(app.backend.db, 1);
  for (const body of [{ action: 'delete', ids: [], confirm: true }, { action: 'explode', ids }, { action: 'hide', ids: [1] }, { action: 'hide', ids: ['a/b'] }, { action: 'hide' }, { action: 'hide', ids: Array.from({ length: 501 }, (_, i) => 'x' + i) }]) {
    assert.equal((await call('/api/admin/products/bulk', 'POST', body)).status, 400, JSON.stringify(body).slice(0, 60));
  }
  assert.equal(app.backend.db.prepare('SELECT COUNT(*) n FROM products WHERE id=?').get(ids[0]).n, 1);
  assert.ok(!app.backend.db.prepare("SELECT 1 FROM products WHERE id='bulk'").get(), 'must not be treated as product id');
  const anonymous = await fetch(origin + '/api/admin/products/bulk', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, 'X-Requested-With': 'BBWeb' }, body: JSON.stringify({ action: 'delete', ids, confirm: true }) });
  assert.equal(anonymous.status, 401);
  assert.equal(app.backend.db.prepare('SELECT COUNT(*) n FROM products WHERE id=?').get(ids[0]).n, 1);
}));

test('product list has selection checkboxes and the shop link is a button', () => {
  const js = fs.readFileSync(path.join(__dirname, '../public/admin.js'), 'utf8');
  for (const needle of ['id="select-all"', 'data-select=', '/api/admin/products/bulk']) assert.ok(js.includes(needle), needle);
  assert.ok(fs.readFileSync(path.join(__dirname, '../public/admin.html'), 'utf8').includes('class="header-shop-button"'));
});
