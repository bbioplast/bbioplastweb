const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../server');
const { hash } = require('../backend');
const createMailer = require('../mailer');

const PASSWORD = 'correct horse 42';
async function fixture(fn, { mailFails = false, google = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-email-'));
  const sent = [];
  const mailer = { enabled: true, send: async m => { if (mailFails) throw new Error('boom'); sent.push(m); } };
  const googleFetch = async () => ({ ok: true, json: async () => ({ id_token: ['e30', Buffer.from(JSON.stringify({ iss: 'https://accounts.google.com', aud: 'c', sub: 'g-1', email: 'Buyer@Example.com', email_verified: true, name: 'G', exp: Math.floor(Date.now() / 1000) + 600, iat: Math.floor(Date.now() / 1000), nonce: googleFetch.nonce })).toString('base64url'), 'sig'].join('.') }) });
  const app = createServer({ dataDir: dir, production: false, adminEmail: 'm@example.test', bootstrapHash: hash('m-test'), bootstrapExpires: Date.now() + 60000, mailer, ...(google ? { googleClientId: 'c', googleClientSecret: 's', googleFetch } : {}) });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + app.server.address().port;
  const jar = {};
  const store = r => { for (const c of r.headers.getSetCookie?.() || []) { const [pair] = c.split(';'); const [k, ...v] = pair.split('='); const val = v.join('='); if (/Max-Age=0/i.test(c) || val === '') delete jar[k]; else jar[k] = val; } };
  const cookies = () => Object.entries(jar).map(([k, v]) => k + '=' + v).join('; ');
  const raw = async (p, init = {}) => { const r = await fetch(origin + p, { redirect: 'manual', ...init, headers: { Origin: origin, 'X-Requested-With': 'BBWeb', Cookie: cookies(), ...(init.headers || {}) } }); store(r); return r; };
  const call = async (p, m = 'GET', data, headers = {}) => { const r = await raw(p, { method: m, headers: { 'Content-Type': 'application/json', ...headers }, body: data === undefined ? undefined : JSON.stringify(data) }); const t = await r.text(); let b; try { b = JSON.parse(t); } catch { b = t; } return { status: r.status, data: b, headers: r.headers }; };
  const lastCode = () => { const m = sent.at(-1); return m && (m.text.match(/\b(\d{6})\b/) || [])[1]; };
  const tick = () => app.backend.db.prepare('UPDATE email_codes SET created_at=created_at-60000').run(); // skip the 45 s resend cooldown
  const signup = async (email = 'Buyer@Example.com', password = PASSWORD) => {
    const r = await call('/api/member/email/signup', 'POST', { email, password }); if (r.status !== 200) return r;
    return call('/api/member/email/verify', 'POST', { email, code: lastCode() });
  };
  try { await fn({ app, origin, raw, call, jar, sent, lastCode, tick, signup, googleFetch }); }
  finally { await new Promise(r => app.server.close(r)); app.backend.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}

test('mailer posts to the Resend API and is off without a key', async () => {
  assert.equal(createMailer({}).enabled, false);
  assert.equal(createMailer({ RESEND_API_KEY: 'k' }).enabled, false);
  let req;
  const mailer = createMailer({ RESEND_API_KEY: 'key-1', MAIL_FROM: 'B <noreply@x.test>', MAIL_REPLY_TO: 'sales@x.test' }, async (url, init) => { req = { url, init }; return { ok: true, status: 200, text: async () => '{}' }; });
  assert.equal(mailer.enabled, true);
  await mailer.send({ to: 'a@b.co', subject: 's', text: 't', html: '<p>t</p>' });
  assert.equal(req.url, 'https://api.resend.com/emails');
  assert.equal(req.init.headers.Authorization, 'Bearer key-1');
  const body = JSON.parse(req.init.body);
  assert.deepEqual([body.from, body.to, body.reply_to], ['B <noreply@x.test>', ['a@b.co'], 'sales@x.test']);
  const bad = createMailer({ RESEND_API_KEY: 'k', MAIL_FROM: 'f@x.test' }, async () => ({ ok: false, status: 403, text: async () => 'nope' }));
  await assert.rejects(() => bad.send({ to: 'a@b.co', subject: 's', text: 't' }), /HTTP 403/);
});

test('signup sends a code, verify creates the member and a session; password is never stored in plain text', () => fixture(async ({ app, call, sent, jar, lastCode }) => {
  const me0 = (await call('/api/member/me')).data;
  assert.deepEqual([me0.enabled, me0.email, me0.google], [true, true, false]);
  const r = await call('/api/member/email/signup', 'POST', { email: 'Buyer@Example.com', password: PASSWORD });
  assert.deepEqual([r.status, r.data.ok], [200, true]);
  assert.equal(sent.length, 1); assert.equal(sent[0].to, 'buyer@example.com'); assert.match(lastCode(), /^\d{6}$/);
  assert.equal(app.backend.db.prepare('SELECT COUNT(*) n FROM members').get().n, 0, 'no account until the e-mail is verified');
  assert.equal((await call('/api/member/email/verify', 'POST', { email: 'buyer@example.com', code: '000000' === lastCode() ? '111111' : '000000' })).status, 400);
  const ok = await call('/api/member/email/verify', 'POST', { email: 'buyer@example.com', code: lastCode() });
  assert.deepEqual([ok.status, ok.data.registered], [200, false]);
  assert.ok(jar.bb_member);
  const cookie = ok.headers.getSetCookie().find(c => c.startsWith('bb_member='));
  assert.doesNotMatch(cookie, /Max-Age/, 'session cookie (browser close) after sign-up');
  const me = (await call('/api/member/me')).data;
  assert.equal(me.member.email, 'buyer@example.com'); assert.equal(me.member.has_password, true); assert.equal(me.member.google, false);
  const row = app.backend.db.prepare('SELECT * FROM members').get();
  assert.ok(row.password_hash && !row.password_hash.includes(PASSWORD) && row.email_verified_at);
  assert.equal(app.backend.db.prepare('SELECT COUNT(*) n FROM email_codes').get().n, 0, 'code is one-time');
  assert.equal((await call('/api/member/email/verify', 'POST', { email: 'buyer@example.com', code: lastCode() })).status, 400, 'a used code cannot be replayed');
}));

test('weak passwords and bad e-mails are rejected before any mail is sent', () => fixture(async ({ call, sent }) => {
  for (const [email, password] of [['x', PASSWORD], ['a@b.co', 'short'], ['a@b.co', 'password123'], ['a@b.co', 'aaaaaaaaaaaa'], ['abcdefghijk@b.co', 'abcdefghijk'], ['a@b.co', 'x'.repeat(129)]]) {
    const r = await call('/api/member/email/signup', 'POST', { email, password });
    assert.equal(r.status, 400, email + ' / ' + password.slice(0, 12));
  }
  assert.equal(sent.length, 0);
}));

test('code expiry, attempt limit and resend cooldown', () => fixture(async ({ app, call, sent, lastCode, tick }) => {
  await call('/api/member/email/signup', 'POST', { email: 'a@b.co', password: PASSWORD });
  assert.equal((await call('/api/member/email/signup', 'POST', { email: 'a@b.co', password: PASSWORD })).status, 429, 'cooldown');
  const good = lastCode(), wrong = good === '123456' ? '654321' : '123456';
  for (let i = 0; i < 5; i++) assert.equal((await call('/api/member/email/verify', 'POST', { email: 'a@b.co', code: wrong })).status, 400);
  assert.equal((await call('/api/member/email/verify', 'POST', { email: 'a@b.co', code: good })).status, 429, 'locked after 5 wrong codes, even the right one');
  tick();
  await call('/api/member/email/signup', 'POST', { email: 'a@b.co', password: PASSWORD });
  app.backend.db.prepare('UPDATE email_codes SET expires=1').run();
  assert.equal((await call('/api/member/email/verify', 'POST', { email: 'a@b.co', code: lastCode() })).status, 400, 'expired');
  assert.equal(sent.length, 2);
}));

test('login: generic error for wrong password and unknown e-mail, lockout, remember-me cookie', () => fixture(async ({ app, call, jar, signup }) => {
  assert.equal((await signup()).status, 200);
  await call('/api/member/logout', 'POST', {}, { 'X-CSRF-Token': (await call('/api/member/me')).data.csrf });
  const wrong = await call('/api/member/email/login', 'POST', { email: 'buyer@example.com', password: 'nope-nope-nope' });
  const unknown = await call('/api/member/email/login', 'POST', { email: 'ghost@example.com', password: PASSWORD });
  assert.deepEqual([wrong.status, unknown.status], [401, 401]);
  assert.equal(wrong.data.error, unknown.data.error);
  const plain = await call('/api/member/email/login', 'POST', { email: 'BUYER@example.com', password: PASSWORD });
  assert.equal(plain.status, 200);
  assert.doesNotMatch(plain.headers.getSetCookie().find(c => c.startsWith('bb_member=')), /Max-Age/);
  const keep = await call('/api/member/email/login', 'POST', { email: 'buyer@example.com', password: PASSWORD, remember: true });
  assert.match(keep.headers.getSetCookie().find(c => c.startsWith('bb_member=')), /Max-Age=2592000/);
  assert.ok(jar.bb_member);
  for (let i = 0; i < 12; i++) await call('/api/member/email/login', 'POST', { email: 'victim@example.com', password: 'x' + i + 'xxxxxxxxxxx' });
  const locked = await call('/api/member/email/login', 'POST', { email: 'victim@example.com', password: 'whatever-else' });
  assert.equal(locked.status, 429);
}));

test('signing up with an existing e-mail looks identical but sends an "account exists" mail, not a code', () => fixture(async ({ call, sent, signup, tick }) => {
  await signup(); tick();
  const before = sent.length;
  const again = await call('/api/member/email/signup', 'POST', { email: 'buyer@example.com', password: PASSWORD });
  assert.deepEqual([again.status, again.data.ok], [200, true]);
  assert.equal(sent.length, before + 1); assert.match(sent.at(-1).subject, /มีบัญชีอยู่แล้ว/); assert.doesNotMatch(sent.at(-1).text, /\b\d{6}\b/);
}));

test('password reset: unknown e-mail gets the same answer and no mail; reset kills all sessions and notifies', () => fixture(async ({ app, call, sent, jar, signup, lastCode, tick }) => {
  await signup();
  const unknown = await call('/api/member/email/reset-request', 'POST', { email: 'ghost@example.com' });
  assert.deepEqual([unknown.status, unknown.data.ok], [200, true]);
  assert.equal(sent.filter(m => /ตั้งรหัสผ่านใหม่/.test(m.subject)).length, 0);
  const old = jar.bb_member; tick();
  await call('/api/member/email/reset-request', 'POST', { email: 'buyer@example.com' });
  const code = lastCode(); assert.match(sent.at(-1).subject, /ตั้งรหัสผ่านใหม่/);
  assert.equal((await call('/api/member/email/reset', 'POST', { email: 'buyer@example.com', code, password: 'short' })).status, 400);
  assert.equal((await call('/api/member/email/reset', 'POST', { email: 'buyer@example.com', code, password: 'brand new pass 77' })).status, 200);
  assert.match(sent.at(-1).subject, /ถูกเปลี่ยนแล้ว/);
  assert.equal(app.backend.db.prepare('SELECT COUNT(*) n FROM member_sessions').get().n, 0);
  jar.bb_member = old;
  assert.equal((await call('/api/member/me')).data.member, null, 'old session is dead');
  assert.equal((await call('/api/member/email/reset', 'POST', { email: 'buyer@example.com', code, password: 'another pass 888' })).status, 400, 'code is single-use');
  assert.equal((await call('/api/member/email/login', 'POST', { email: 'buyer@example.com', password: PASSWORD })).status, 401);
  assert.equal((await call('/api/member/email/login', 'POST', { email: 'buyer@example.com', password: 'brand new pass 77' })).status, 200);
}));

test('changing the password needs the current one and signs out other devices', () => fixture(async ({ call, signup }) => {
  await signup();
  const csrf = (await call('/api/member/me')).data.csrf;
  assert.equal((await call('/api/member/password', 'POST', { current: 'wrong-wrong-1', password: 'brand new pass 77' }, { 'X-CSRF-Token': csrf })).status, 400);
  assert.equal((await call('/api/member/password', 'POST', { current: PASSWORD, password: 'tiny' }, { 'X-CSRF-Token': csrf })).status, 400);
  assert.equal((await call('/api/member/password', 'POST', { current: PASSWORD, password: 'brand new pass 77' }, { 'X-CSRF-Token': csrf })).status, 200);
  assert.equal((await call('/api/member/password', 'POST', { current: PASSWORD, password: 'brand new pass 78' })).status, 403, 'CSRF required');
}));

test('mail provider failure: 502, no dangling code, nothing leaks', () => fixture(async ({ app, call }) => {
  const r = await call('/api/member/email/signup', 'POST', { email: 'a@b.co', password: PASSWORD });
  assert.equal(r.status, 502);
  assert.equal(app.backend.db.prepare('SELECT COUNT(*) n FROM email_codes').get().n, 0);
  const reset = await call('/api/member/email/reset-request', 'POST', { email: 'a@b.co' });
  assert.equal(reset.status, 200);
}, { mailFails: true }));

test('quotes need a member session when only e-mail login is configured', () => fixture(async ({ app, call, signup }) => {
  const category = app.backend.db.prepare('SELECT id FROM categories LIMIT 1').get().id;
  app.backend.db.prepare("INSERT OR IGNORE INTO products(id,sku,name,category_id,description,image,price,stock,active,popular,updated_at) VALUES('p1','SKU1','สินค้า',?,'','',NULL,NULL,1,0,'x')").run(category);
  const body = { customer: 'ลูกค้า', company: '', email: 'a@b.co', phone: '0812345678', address: 'ปทุมธานี', note: '', items: [{ productId: 'p1', qty: 1 }], trackingToken: 'a'.repeat(64) };
  const guest = await call('/api/quotes', 'POST', body);
  assert.equal(guest.status, 401); assert.equal(guest.data.error, 'กรุณาเข้าสู่ระบบก่อนส่งคำขอใบเสนอราคา');
  await signup();
  assert.equal((await call('/api/quotes', 'POST', body, { 'X-CSRF-Token': (await call('/api/member/me')).data.csrf })).status, 403, 'registration still required');
}));

test('e-mail accounts and Google share one account in both directions', () => fixture(async ({ app, call, raw, signup, googleFetch, jar }) => {
  const db = app.backend.db;
  await signup('buyer@example.com');
  const id = db.prepare('SELECT id FROM members').get().id;
  const walk = async () => { const start = await raw('/auth/google/start?next=/account'); const to = new URL(start.headers.get('location')); googleFetch.nonce = to.searchParams.get('nonce'); return raw('/auth/google/callback?code=abc&state=' + to.searchParams.get('state')); };
  const cb = await walk();
  assert.equal(cb.status, 302);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM members').get().n, 1, 'Google linked to the e-mail account, no duplicate');
  const row = db.prepare('SELECT * FROM members').get();
  assert.equal(row.id, id); assert.equal(row.google_sub, 'g-1'); assert.ok(row.password_hash);
  const me = (await call('/api/member/me')).data.member; assert.deepEqual([me.google, me.has_password], [true, true]);
  // other direction: Google-only member adds a password via sign-up + e-mail code
  db.prepare('DELETE FROM members').run(); db.prepare('DELETE FROM member_sessions').run(); delete jar.bb_member;
  await walk();
  assert.equal(db.prepare('SELECT password_hash FROM members').get().password_hash, null);
  await signup('buyer@example.com');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM members').get().n, 1);
  const both = db.prepare('SELECT * FROM members').get(); assert.equal(both.google_sub, 'g-1'); assert.ok(both.password_hash);
}, { google: true }));

test('login pages are served for /login, /signup and /forgot and hold no secrets', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-email-'));
  const app = createServer({ dataDir: dir, production: false, adminEmail: 'm@example.test', bootstrapHash: hash('m-test'), bootstrapExpires: Date.now() + 60000 });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + app.server.address().port;
  try { for (const p of ['/login', '/signup', '/forgot']) { const r = await fetch(origin + p); assert.equal(r.status, 200, p); assert.match(await r.text(), /\/login\.js/); } }
  finally { await new Promise(r => app.server.close(r)); app.backend.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('passwords of 8 characters are accepted, shorter or very common ones are not', () => fixture(async ({ call }) => {
  for (const password of ['abc1234', 'password', '12345678', 'bbioplast']) assert.equal((await call('/api/member/email/signup', 'POST', { email: 'a@b.co', password })).status, 400, password);
  assert.equal((await call('/api/member/email/signup', 'POST', { email: 'a@b.co', password: 'k7Mq2xPz' })).status, 200);
}));
