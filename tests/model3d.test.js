const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../server');
const { hash } = require('../backend');

async function fixture(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-model3d-'));
  const app = createServer({ dataDir: dir, production: false, adminEmail: 'm@example.test', bootstrapHash: hash('m-test'), bootstrapExpires: Date.now() + 60000 });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + app.server.address().port;
  let cookie = '', csrf = '';
  const raw = (p, init = {}) => fetch(origin + p, { redirect: 'manual', ...init, headers: { Origin: origin, 'X-Requested-With': 'BBWeb', Cookie: cookie, 'X-CSRF-Token': csrf, ...(init.headers || {}) } });
  const call = async (p, m = 'GET', data) => { const r = await raw(p, { method: m, headers: { 'Content-Type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) }); if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]; const t = await r.text(); let b; try { b = JSON.parse(t); } catch { b = t; } return { status: r.status, data: b, headers: r.headers }; };
  const upload = (name, buffer) => raw('/api/admin/cms/model-files', { method: 'POST', headers: { 'Content-Type': 'model/gltf-binary', 'X-File-Name': encodeURIComponent(name) }, body: buffer }).then(async r => ({ status: r.status, data: await r.json() }));
  try {
    await call('/api/auth/setup', 'POST', { email: 'm@example.test', password: 'm-local-test-password', token: 'm-test' });
    csrf = (await call('/api/auth/login', 'POST', { email: 'm@example.test', password: 'm-local-test-password' })).data.csrf;
    await fn({ app, call, raw, upload, origin });
  } finally { await new Promise(r => app.server.close(r)); app.backend.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}

function glb(json = { asset: { version: '2.0' }, meshes: [{ primitives: [] }] }, mutate) {
  let text = JSON.stringify(json); while (text.length % 4) text += ' ';
  const body = Buffer.from(text), out = Buffer.alloc(20 + body.length);
  out.writeUInt32LE(0x46546C67, 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8); out.writeUInt32LE(body.length, 12); out.writeUInt32LE(0x4E4F534A, 16); body.copy(out, 20);
  if (mutate) mutate(out);
  return out;
}
const home = async origin => (await fetch(origin + '/')).text();
const doc = (model, extra = {}) => ({ visible: true, model, poster: '', title: 'หัวข้อทดสอบ <b>', description: 'คำอธิบาย', help: 'ลากเพื่อหมุน', alt: 'โมเดล', auto_rotate: true, ...extra });

test('default home page keeps the existing Spline viewer until a model is published', () => fixture(async ({ origin }) => {
  const html = await home(origin);
  assert.ok(html.includes('<spline-viewer'));
  assert.ok(!html.includes('<model-viewer'));
}));

test('uploads a valid GLB, serves it, and publishes it on the home page without Spline', () => fixture(async ({ call, upload, origin }) => {
  const file = glb();
  const up = await upload('taxi.glb', file);
  assert.equal(up.status, 201);
  assert.match(up.data.url, /^\/media\/[a-f0-9]{64}\.glb$/);
  assert.equal(up.data.filename, 'taxi.glb');
  const served = await fetch(origin + up.data.url);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'model/gltf-binary');
  assert.ok(Buffer.from(await served.arrayBuffer()).equals(file));
  const current = (await call('/api/admin/cms/documents/model-3d')).data;
  const saved = await call('/api/admin/cms/documents/model-3d', 'PUT', { data: doc(up.data.url), version: current.version, publish: true, confirm: true });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  const html = await home(origin);
  assert.match(html, /<model-viewer[^>]*src="\/media\/[a-f0-9]{64}\.glb"/);
  assert.ok(!html.includes('spline-viewer'), 'Spline element and script must be gone');
  assert.ok(!html.includes('prod.spline.design'));
  assert.ok(html.includes('หัวข้อทดสอบ &lt;b&gt;'), 'title escaped');
  assert.ok(html.includes('auto-rotate'));
}));

test('draft does not change the page; hidden removes the section', () => fixture(async ({ call, upload, origin }) => {
  const up = await upload('a.glb', glb());
  let current = (await call('/api/admin/cms/documents/model-3d')).data;
  await call('/api/admin/cms/documents/model-3d', 'PUT', { data: doc(up.data.url), version: current.version, publish: false });
  assert.ok(!(await home(origin)).includes('<model-viewer'), 'draft only');
  current = (await call('/api/admin/cms/documents/model-3d')).data;
  await call('/api/admin/cms/documents/model-3d', 'PUT', { data: doc(up.data.url, { visible: false }), version: current.version, publish: true, confirm: true });
  const html = await home(origin);
  assert.ok(!html.includes('id="design-3d"'));
  assert.ok(!html.includes('spline-viewer'));
}));

test('rejects non-GLB, truncated, external-reference and compressed files', () => fixture(async ({ upload }) => {
  assert.equal((await upload('x.glb', Buffer.from('not a glb at all, just text........'))).status, 400);
  assert.equal((await upload('x.png', glb())).status, 400);
  assert.equal((await upload('x.glb', glb(undefined, b => b.writeUInt32LE(b.length + 8, 8)))).status, 400);
  assert.equal((await upload('x.glb', glb({ asset: { version: '2.0' }, meshes: [{}], images: [{ uri: 'https://evil.example/t.png' }] }))).status, 400);
  assert.equal((await upload('x.glb', glb({ asset: { version: '2.0' }, meshes: [{}], extensionsRequired: ['KHR_draco_mesh_compression'] }))).status, 400);
  assert.equal((await upload('x.glb', glb({ asset: { version: '1.0' }, meshes: [{}] }))).status, 400);
  assert.equal((await upload('x.glb', glb({ asset: { version: '2.0' } }))).status, 400);
  const big = glb(); const r = await upload('big.glb', Buffer.concat([big, Buffer.alloc(26 * 1024 * 1024)]));
  assert.equal(r.status, 413);
}));

test('document rejects unknown or deleted models and bad flags; upload requires admin', () => fixture(async ({ call, upload, raw, origin }) => {
  const current = (await call('/api/admin/cms/documents/model-3d')).data;
  const put = data => call('/api/admin/cms/documents/model-3d', 'PUT', { data, version: current.version, publish: false });
  assert.equal((await put(doc('/media/' + 'a'.repeat(64) + '.glb'))).status, 400);
  assert.equal((await put(doc('/media/../x.glb'))).status, 400);
  assert.equal((await put(doc('', { visible: 'yes' }))).status, 400);
  assert.equal((await put(doc('', { title: '' }))).status, 400);
  const anonymous = await fetch(origin + '/api/admin/cms/model-files', { method: 'POST', headers: { 'Content-Type': 'model/gltf-binary', 'X-File-Name': 'a.glb', Origin: origin, 'X-Requested-With': 'BBWeb' }, body: glb() });
  assert.equal(anonymous.status, 401);
}));

test('a model in use cannot be deleted; an unused one can', () => fixture(async ({ app, call, upload, origin }) => {
  const used = await upload('used.glb', glb()), spare = await upload('spare.glb', glb({ asset: { version: '2.0' }, meshes: [{ name: 'other' }] }));
  const current = (await call('/api/admin/cms/documents/model-3d')).data;
  await call('/api/admin/cms/documents/model-3d', 'PUT', { data: doc(used.data.url), version: current.version, publish: true, confirm: true });
  assert.equal((await call('/api/admin/cms/model-files/' + used.data.id, 'DELETE')).status, 409);
  assert.equal((await call('/api/admin/cms/model-files/' + spare.data.id, 'DELETE')).status, 200);
  assert.equal((await fetch(origin + spare.data.url)).status, 404);
  const listed = (await call('/api/admin/cms/model-files')).data;
  assert.deepEqual(listed.models.map(m => m.id), [used.data.id]);
}));

test('admin exposes the 3D model page and the viewer is vendored locally', () => {
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert.ok(read('public/admin.html').includes('data-tab="cms-model3d"'));
  assert.ok(read('public/admin-cms.js').includes('/api/admin/cms/model-files'));
  assert.ok(fs.statSync(path.join(__dirname, '../public/vendor/model-viewer.min.js')).size > 500000);
  assert.ok(read('public/app.js').includes("'/vendor/model-viewer.min.js'"));
});

test('3D viewer matches the page content width on desktop and unchanged on phones', () => {
  const css = fs.readFileSync(path.join(__dirname, '../public/style.css'), 'utf8');
  const block = css.match(/@media\(min-width:651px\)\{[^@]*\.design-viewer\{([^}]*)\}/);
  assert.ok(block, 'desktop rule exists');
  for (const part of ['width:100%', 'max-width:none', 'margin:0', 'aspect-ratio:2.1/1', 'border-radius:28px']) assert.ok(block[1].includes(part), part);
  assert.ok(!block[1].includes('100vw'), 'must follow the content width, not the viewport');
  assert.match(css, /\.design-viewer\{border-radius:18px\}/);
  assert.match(css, /@media\(max-width:650px\)\{[^@]*\.design-viewer\{width:100%;aspect-ratio:1\.2\/1\}/);
});

test('a portfolio work can carry a 3D model: validated on save, shown on the public work page, protected from deletion', () => fixture(async ({ call, upload, origin }) => {
  const up = await upload('part.glb', glb());
  assert.equal(up.status, 201);
  const base = { title: 'งานมีโมเดล', category: 'Test', cover: '', gallery: [], excerpt: '', content: '<p>x</p>', status: 'published', confirm: true, seo: {} };
  assert.equal((await call('/api/admin/cms/portfolio', 'POST', { ...base, model: '/media/' + 'a'.repeat(64) + '.glb' })).status, 400);
  assert.equal((await call('/api/admin/cms/portfolio', 'POST', { ...base, model: 'https://evil.example/x.glb' })).status, 400);
  const saved = await call('/api/admin/cms/portfolio', 'POST', { ...base, slug: 'with-model', model: up.data.url });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.model, up.data.url);
  const page = await (await fetch(origin + '/works/with-model')).text();
  assert.ok(page.includes('<model-viewer'), 'viewer on public page');
  assert.ok(page.includes(up.data.url) && page.includes('/vendor/model-viewer.min.js'));
  const plain = await call('/api/admin/cms/portfolio', 'POST', { ...base, slug: 'no-model' });
  assert.equal(plain.status, 200);
  assert.ok(!(await (await fetch(origin + '/works/no-model')).text()).includes('<model-viewer'));
  assert.equal((await call('/api/admin/cms/model-files/' + up.data.id, 'DELETE')).status, 409, 'file in use cannot be deleted');
  const cleared = await call('/api/admin/cms/portfolio/' + saved.data.id, 'PUT', { ...saved.data, model: '', confirm: true });
  assert.equal(cleared.status, 200);
  assert.ok(!(await (await fetch(origin + '/works/with-model')).text()).includes('<model-viewer'));
}));
