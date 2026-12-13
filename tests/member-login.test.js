const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../server');
const { hash } = require('../backend');

const CLIENT = 'test-client.apps.googleusercontent.com';
const jwt = claims => ['e30', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'sig'].join('.');

async function fixture(fn, { google = true, claimsFor, overrideFetch = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-member-'));
  const calls = [];
  const googleFetch = async (url, init) => {
    calls.push({ url, body: new URLSearchParams(init.body) });
    if (overrideFetch && googleFetch.override) return googleFetch.override;
    const nonce = googleFetch.nonce;
    const base = { iss: 'https://accounts.google.com', aud: CLIENT, sub: 'google-sub-1', email: 'Buyer@Example.com', email_verified: true, name: 'ผู้ซื้อ ทดสอบ', picture: 'https://lh3.example/p.png', exp: Math.floor(Date.now() / 1000) + 3600, iat: Math.floor(Date.now() / 1000), nonce };
    return { ok: true, json: async () => ({ id_token: jwt({ ...base, ...(claimsFor ? claimsFor(base) : {}) }) }) };
  };
  const app = createServer({ dataDir: dir, production: false, adminEmail: 'm@example.test', bootstrapHash: hash('m-test'), bootstrapExpires: Date.now() + 60000, ...(google ? { googleClientId: CLIENT, googleClientSecret: 'shh', googleFetch } : {}) });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + app.server.address().port;
  app.backend.db.prepare('SELECT 1').get();
  const jar = {};
  const store = r => { for (const c of r.headers.getSetCookie?.() || []) { const [pair] = c.split(';'); const [k, ...v] = pair.split('='); const val = v.join('='); if (/Max-Age=0/i.test(c) || val === '') delete jar[k]; else jar[k] = val; } };
  const cookieHeader = () => Object.entries(jar).map(([k, v]) => k + '=' + v).join('; ');
  const raw = async (p, init = {}) => { const r = await fetch(origin + p, { redirect: 'manual', ...init, headers: { Origin: origin, 'X-Requested-With': 'BBWeb', Cookie: cookieHeader(), ...(init.headers || {}) } }); store(r); return r; };
  const call = async (p, m = 'GET', data, headers = {}) => { const r = await raw(p, { method: m, headers: { 'Content-Type': 'application/json', ...headers }, body: data === undefined ? undefined : JSON.stringify(data) }); const t = await r.text(); let b; try { b = JSON.parse(t); } catch { b = t; } return { status: r.status, data: b }; };
  // Walk the whole OAuth dance against the fake Google.
  const login = async (next = '/account') => {
    const start = await raw('/auth/google/start?next=' + encodeURIComponent(next));
    const to = new URL(start.headers.get('location'));
    googleFetch.nonce = to.searchParams.get('nonce');
    const cb = await raw('/auth/google/callback?code=abc&state=' + to.searchParams.get('state'));
    return { start, to, cb };
  };
  try { await fn({ app, origin, raw, call, login, calls, jar, googleFetch }); }
  finally { await new Promise(r => app.server.close(r)); app.backend.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}

const product = app => { const category = app.backend.db.prepare('SELECT id FROM categories LIMIT 1').get().id; app.backend.db.prepare("INSERT OR IGNORE INTO products(id,sku,name,category_id,description,image,price,stock,active,popular,updated_at) VALUES('p-m','M-1','สินค้า',?,'','',NULL,NULL,1,0,'x')").run(category); return 'p-m'; };
const quote = (app, extra = {}) => ({ customer: 'ลูกค้า', company: 'บริษัท ก', email: 'a@b.co', phone: '0812345678', address: 'ปทุมธานี', note: '', items: [{ productId: product(app), qty: 2 }], source: 'quotation-cart', requestKey: 'req-' + Math.random().toString(16).slice(2).padEnd(16, '0'), trackingToken: 'a'.repeat(64), ...extra });

test('login is advertised as off when Google is not configured, and quotes still work as guests', () => fixture(async ({ app, call, raw }) => {
  const me = await call('/api/member/me');
  assert.equal(me.data.enabled, false);
  assert.equal((await raw('/auth/google/start')).headers.get('location'), '/account?login=unavailable');
  assert.equal((await call('/api/quotes', 'POST', quote(app))).status, 201);
}, { google: false }));

test('start redirects to Google with PKCE, state, nonce and a bound cookie', () => fixture(async ({ raw, jar }) => {
  const start = await raw('/auth/google/start?next=/shop%3Fcheckout%3D1');
  assert.equal(start.status, 302);
  const to = new URL(start.headers.get('location'));
  assert.equal(to.origin + to.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  const q = to.searchParams;
  assert.equal(q.get('client_id'), CLIENT);
  assert.equal(q.get('response_type'), 'code');
  assert.equal(q.get('scope'), 'openid email profile');
  assert.equal(q.get('code_challenge_method'), 'S256');
  assert.match(q.get('code_challenge'), /^[A-Za-z0-9_-]{43}$/);
  assert.match(q.get('redirect_uri'), /\/auth\/google\/callback$/);
  assert.equal(jar.bb_oauth, q.get('state'));
  const header = start.headers.getSetCookie().find(c => c.startsWith('bb_oauth='));
  assert.match(header, /HttpOnly/); assert.match(header, /SameSite=Lax/);
}));

test('full login creates a member session, redirects to next, and exposes the profile', () => fixture(async ({ app, call, login, calls }) => {
  const { cb } = await login('/shop?checkout=1');
  assert.equal(cb.status, 302);
  assert.equal(cb.headers.get('location'), '/shop?checkout=1');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://oauth2.googleapis.com/token');
  assert.equal(calls[0].body.get('client_secret'), 'shh');
  assert.equal(calls[0].body.get('grant_type'), 'authorization_code');
  assert.match(calls[0].body.get('code_verifier'), /^[A-Za-z0-9_-]{43}$/);
  const me = (await call('/api/member/me')).data;
  assert.equal(me.enabled, true);
  assert.equal(me.member.email, 'buyer@example.com');
  assert.equal(me.member.name, 'ผู้ซื้อ ทดสอบ');
  assert.ok(me.csrf);
  assert.equal(app.backend.db.prepare('SELECT COUNT(*) n FROM members').get().n, 1);
}));

test('state is single-use, bound to the browser cookie, and bad tokens are rejected', async () => {
  const bad = (label, claimsFor) => fixture(async ({ call, login }) => {
    const { cb } = await login();
    assert.equal(cb.headers.get('location'), '/account?login=failed', label);
    assert.equal((await call('/api/member/me')).data.member, null, label);
  }, { claimsFor });
  await bad('wrong audience', () => ({ aud: 'someone-else' }));
  await bad('wrong issuer', () => ({ iss: 'https://evil.example' }));
  await bad('expired', () => ({ exp: Math.floor(Date.now() / 1000) - 10 }));
  await bad('unverified email', () => ({ email_verified: false }));
  await bad('wrong nonce', () => ({ nonce: 'x'.repeat(32) }));
  await bad('missing subject', () => ({ sub: '' }));
  await fixture(async ({ raw, jar, googleFetch }) => {
    const start = await raw('/auth/google/start'), to = new URL(start.headers.get('location'));
    googleFetch.nonce = to.searchParams.get('nonce');
    const state = to.searchParams.get('state');
    delete jar.bb_oauth; // a different browser: no state cookie
    assert.equal((await raw('/auth/google/callback?code=c&state=' + state)).headers.get('location'), '/account?login=failed');
    jar.bb_oauth = state;
    assert.equal((await raw('/auth/google/callback?code=c&state=' + state)).headers.get('location'), '/account', 'valid once');
    jar.bb_oauth = state;
    assert.equal((await raw('/auth/google/callback?code=c&state=' + state)).headers.get('location'), '/account?login=failed', 'replay');
    assert.equal((await raw('/auth/google/callback?error=access_denied')).headers.get('location'), '/account?login=cancelled');
  });
});

test('next must be a same-site relative path', () => fixture(async ({ app, login }) => {
  for (const next of ['https://evil.example/', '//evil.example', '/\\evil', 'javascript:alert(1)']) {
    const { cb } = await login(next);
    assert.equal(cb.headers.get('location'), '/account', next);
  }
}));

test('quote requests require a member session and CSRF, then link to the member and fill the profile', () => fixture(async ({ app, call, login }) => {
  assert.equal((await call('/api/quotes', 'POST', quote(app))).status, 401);
  await login();
  const csrf = (await call('/api/member/me')).data.csrf;
  assert.equal((await call('/api/quotes', 'POST', quote(app, { requestKey: 'req-aaaaaaaaaaaaaaaa1' }))).status, 403, 'no csrf header');
  const ok = await call('/api/quotes', 'POST', quote(app, { requestKey: 'req-aaaaaaaaaaaaaaaa2' }), { 'X-CSRF-Token': csrf });
  assert.equal(ok.status, 201, JSON.stringify(ok.data));
  const row = app.backend.db.prepare('SELECT member_id FROM quotes WHERE id=?').get(ok.data.id);
  assert.ok(row.member_id);
  const profile = (await call('/api/member/me')).data.member;
  assert.equal(profile.company, 'บริษัท ก'); assert.equal(profile.phone, '0812345678');
  const mine = (await call('/api/member/quotes')).data.quotes;
  assert.equal(mine.length, 1); assert.equal(mine[0].id, ok.data.id); assert.equal(mine[0].pieces, 2);
  const view = await call('/api/quote/' + ok.data.id);
  assert.equal(view.status, 200); assert.equal(view.data.id, ok.data.id);
  assert.equal((await call('/api/quote/' + ok.data.id.replace(/.$/, c => c === 'A' ? 'B' : 'A'))).status, 404);
}));

test("a member cannot open or accept another member's quote by id", () => fixture(async ({ app, call, login, googleFetch }) => {
  await login();
  const csrf = (await call('/api/member/me')).data.csrf;
  const made = await call('/api/quotes', 'POST', quote(app, { requestKey: 'req-bbbbbbbbbbbbbbbb1' }), { 'X-CSRF-Token': csrf });
  await call('/api/member/logout', 'POST', {}, { 'X-CSRF-Token': csrf });
  assert.equal((await call('/api/quote/' + made.data.id)).status, 401);
  app.backend.db.prepare("UPDATE quotes SET member_id='m-other' WHERE id=?").run(made.data.id);
  await login();
  assert.equal((await call('/api/quote/' + made.data.id)).status, 404);
}));

test('profile update, logout and account deletion', () => fixture(async ({ app, call, login }) => {
  await login();
  const csrf = (await call('/api/member/me')).data.csrf;
  assert.equal((await call('/api/member/profile', 'PUT', { company: 'X' })).status, 403);
  const saved = await call('/api/member/profile', 'PUT', { name: 'ชื่อใหม่', company: 'บริษัท', phone: '029999999', address: 'ที่อยู่' }, { 'X-CSRF-Token': csrf });
  assert.equal(saved.status, 200); assert.equal(saved.data.name, 'ชื่อใหม่');
  assert.equal((await call('/api/member/profile', 'PUT', { phone: '12' }, { 'X-CSRF-Token': csrf })).status, 400);
  const made = await call('/api/quotes', 'POST', quote(app, { requestKey: 'req-cccccccccccccccc1' }), { 'X-CSRF-Token': csrf });
  assert.equal((await call('/api/member/account', 'DELETE', { confirm: true }, { 'X-CSRF-Token': csrf })).status, 200);
  assert.equal(app.backend.db.prepare('SELECT COUNT(*) n FROM members').get().n, 0);
  assert.equal(app.backend.db.prepare('SELECT member_id FROM quotes WHERE id=?').get(made.data.id).member_id, null, 'quote kept, unlinked');
  assert.equal((await call('/api/member/me')).data.member, null);
}));

test('admin lists members and a blocked member cannot sign in or use a live session', () => fixture(async ({ app, call, login, raw, jar }) => {
  await login();
  const memberCookie = jar.bb_member;
  await call('/api/auth/setup', 'POST', { email: 'm@example.test', password: 'm-local-test-password', token: 'm-test' });
  const adminLogin = await call('/api/auth/login', 'POST', { email: 'm@example.test', password: 'm-local-test-password' });
  const adminCsrf = adminLogin.data.csrf;
  const list = await call('/api/admin/members');
  assert.equal(list.status, 200); assert.equal(list.data.members.length, 1);
  const id = list.data.members[0].id;
  assert.equal((await call('/api/admin/members/' + id, 'PUT', { status: 'blocked' }, { 'X-CSRF-Token': adminCsrf })).status, 200);
  assert.equal((await call('/api/member/me')).data.member, null);
  jar.bb_member = memberCookie;
  assert.equal((await call('/api/member/me')).data.member, null, 'old cookie is dead');
  const { cb } = await login();
  assert.equal(cb.headers.get('location'), '/account?login=blocked');
  const quotes = await call('/api/admin/quotes');
  assert.equal(quotes.status, 200);
}));

test('account and privacy pages are served with the shared header; the header link is hidden until enabled', () => fixture(async ({ origin }) => {
  const account = await (await fetch(origin + '/account')).text();
  assert.ok(account.includes('data-account-link') && account.includes('/account.js') && account.includes('noindex'));
  const privacy = await fetch(origin + '/privacy');
  assert.equal(privacy.status, 200);
  const html = await privacy.text();
  assert.ok(html.includes('นโยบายความเป็นส่วนตัว') && html.includes('ลบบัญชี') && html.includes('data-account-link'));
  assert.match(html, /data-account-link[^>]*hidden/);
}, { google: false }));

test('shop page carries the login gate and the cart page hints at sign-in', () => {
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert.ok(read('public/shop.html').includes('id="login-gate"') && read('public/shop.html').includes('นโยบายความเป็นส่วนตัว'));
  assert.ok(read('public/shop.js').includes('googleButton(') && read('public/shop.js').includes('gated'));
  assert.ok(read('public/quotation-cart-page.js').includes('quotation-login-note'));
  assert.ok(read('public/quote.js').includes('BB-'));
});

test('failed sign-ins log a reason (no secrets) so they can be diagnosed from the server log', async t => {
  const warn = t.mock.method(console, 'warn', () => {});
  const reasons = () => warn.mock.calls.map(c => c.arguments.slice(1).join(" ")).join('\n');
  // Google rejects the token request (e.g. wrong client secret)
  await fixture(async ({ raw, jar, googleFetch }) => {
    googleFetch.override = { ok: false, status: 401, json: async () => ({ error: 'invalid_client', error_description: 'Unauthorized' }) };
    const to = new URL((await raw('/auth/google/start')).headers.get('location'));
    googleFetch.nonce = to.searchParams.get('nonce');
    const cb = await raw('/auth/google/callback?code=c&state=' + to.searchParams.get('state'));
    assert.equal(cb.headers.get('location'), '/account?login=failed');
  }, { overrideFetch: true });
  assert.match(reasons(), /token-endpoint-http-401 - invalid_client: Unauthorized/);
  assert.match(reasons(), /redirect_uri sent: http:\/\/127\.0\.0\.1:\d+\/auth\/google\/callback/);
  assert.ok(!/shh|code=c/.test(reasons()), 'no secret or auth code in the log');
  // browser did not send the state cookie
  warn.mock.resetCalls();
  await fixture(async ({ raw, jar }) => {
    const to = new URL((await raw('/auth/google/start')).headers.get('location'));
    delete jar.bb_oauth;
    await raw('/auth/google/callback?code=c&state=' + to.searchParams.get('state'));
  });
  assert.match(reasons(), /state-cookie-missing/);
  // bad id_token claim
  warn.mock.resetCalls();
  await fixture(async ({ login }) => { await login(); }, { claimsFor: () => ({ aud: 'someone-else' }) });
  assert.match(reasons(), /id-token-rejected - bad audience/);
});
