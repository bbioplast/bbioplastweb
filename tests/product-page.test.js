const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createServer } = require('../server');

async function fixture(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-product-page-'));
  const app = createServer({ dataDir: dir, production: false });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const request = (url, method = 'GET') => new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port: app.server.address().port, path: url, method, headers: { 'Accept-Encoding': 'identity' } }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('error', reject); req.end();
  });
  try { await fn({ app, request }); }
  finally { await new Promise(resolve => app.server.close(resolve)); app.backend.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}

function seed(db, overrides = {}) {
  const category = db.prepare('SELECT id FROM categories LIMIT 1').get().id;
  const product = { id: 'p-test', sku: 'Test-001', name: 'สินค้า <ทดสอบ> & "ราคา"', description: 'รายละเอียดบรรทัด 1\nบรรทัด 2', image: 'https://example.com/a.jpg', price: 12550, stock: 3, active: 1, popular: 0, ...overrides };
  db.prepare('INSERT INTO products(id,sku,name,category_id,description,image,price,stock,active,popular,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
    .run(product.id, product.sku, product.name, category, product.description, product.image, product.price, product.stock, product.active, product.popular, '2026-12-01T00:00:00.000Z');
  return product;
}

test('product detail page renders SEO metadata and escapes content', () => fixture(async ({ app, request }) => {
  const p = seed(app.backend.db);
  const res = await request('/products/Test-001');
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /text\/html/);
  assert.match(res.body, /<title>[^<]*Test-001/);
  assert.match(res.body, /rel="canonical" href="[^"]*\/products\/Test-001"/);
  assert.match(res.body, /property="og:image" content="https:\/\/example\.com\/a\.jpg"/);
  assert.match(res.body, /<h1>สินค้า &lt;ทดสอบ&gt; &amp; "ราคา"<\/h1>/);
  assert.ok(!/<h1>[^<]*<ทดสอบ>/.test(res.body));
  assert.ok(!res.body.includes('<ทดสอบ>' + '</'));
  const ld = res.body.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(ld, 'JSON-LD present');
  const data = JSON.parse(ld[1]);
  assert.equal(data['@type'], 'Product');
  assert.equal(data.sku, p.sku);
  assert.equal(data.offers.price, '125.50');
  assert.ok(!res.body.includes('/catalog.js'));
  assert.ok(res.body.includes('/product-detail.js'));
}));

test('product detail page: case-insensitive SKU redirects, inactive and unknown return 404', () => fixture(async ({ app, request }) => {
  seed(app.backend.db);
  seed(app.backend.db, { id: 'p-off', sku: 'OFF-1', active: 0 });
  const redirect = await request('/products/test-001');
  assert.equal(redirect.status, 301);
  assert.equal(redirect.headers.location, '/products/Test-001');
  assert.equal((await request('/products/OFF-1')).status, 404);
  assert.equal((await request('/products/nope')).status, 404);
  assert.equal((await request('/products')).status, 200);
}));

test('quotation-only product has no offer and sitemap lists active products', () => fixture(async ({ app, request }) => {
  seed(app.backend.db, { price: null, stock: null });
  seed(app.backend.db, { id: 'p-off', sku: 'OFF-1', active: 0 });
  const res = await request('/products/Test-001');
  const data = JSON.parse(res.body.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(data.offers, undefined);
  const map = await request('/sitemap.xml');
  assert.equal(map.status, 200);
  assert.match(map.headers['content-type'], /xml/);
  assert.ok(map.body.includes('/products/Test-001</loc>'));
  assert.ok(!map.body.includes('OFF-1'));
}));

test('catalog cards link to product pages', () => {
  const source = fs.readFileSync(path.join(__dirname, '../public/catalog.js'), 'utf8');
  assert.ok(source.includes("'/products/'+encodeURIComponent(p.sku)"));
  assert.ok(source.includes('<h3><a href="${href}">'));
  assert.ok(!source.includes('pc-open'));
});

test('home page popular cards and category tiles link to product pages', () => {
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert.ok(read('public/popular.js').includes("'/products/'+encodeURIComponent(p.sku)"));
  assert.ok(read('public/popular.js').includes('<h3><a href="${href}">'));
  assert.ok(!read('public/popular.js').includes('pc-open'));
  assert.ok(read('public/index.html').includes('id="home-categories"'));
  assert.ok(read('public/home-categories.js').includes('/products?category=${encodeURIComponent(c.id)}'));
  assert.ok(read('public/catalog.js').includes("get('category')"));
});

test('card image link is absolutely sized to its frame so images cannot overflow on phones', () => {
  const css = fs.readFileSync(path.join(__dirname, '../public/product-card.css'), 'utf8');
  const rule = css.match(/\.pc-image-link\{([^}]*)\}/);
  assert.ok(rule, 'rule exists');
  for (const part of ['position:absolute', 'inset:0']) assert.ok(rule[1].includes(part), part);
  assert.match(css, /\.pc-image-link img\{[^}]*width:100%;height:100%;object-fit:cover/);
  for (const page of ['index.html', 'products.html']) assert.ok(fs.readFileSync(path.join(__dirname, '../public', page), 'utf8').includes('/product-card.css'), page);
});

test('in-stock label reads "มีของพร้อมส่ง" on cards, shop and detail page', () => fixture(async ({ app, request }) => {
  const db = app.backend.db, category = db.prepare('SELECT id FROM categories LIMIT 1').get().id;
  db.prepare('INSERT INTO products(id,sku,name,category_id,description,image,price,stock,active,popular,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run('p-stock', 'STOCK-1', 'มีสต็อก', category, '', '', null, 4, 1, 0, 'x');
  assert.ok((await request('/products/STOCK-1')).body.includes('มีของพร้อมส่ง'));
  for (const f of ['public/catalog.js', 'public/popular.js', 'public/shop.js']) {
    const source = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    assert.ok(source.includes('มีของพร้อมส่ง') && !source.includes('พร้อมเสนอราคา'), f);
  }
}));

test('quotation request submit is a styled button, not a reset bare <button>', () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/shop.html'), 'utf8');
  assert.match(html, /<button type="submit" class="btn quote-submit">ส่งคำขอใบเสนอราคา<\/button>/);
  const css = fs.readFileSync(path.join(__dirname, '../public/commerce.css'), 'utf8');
  assert.ok(/#quote-form \.quote-submit\{[^}]*width:100%;[^}]*min-height:48px/.test(css));
});
