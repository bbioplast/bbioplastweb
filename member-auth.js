'use strict';
// Customer accounts with "Sign in with Google" (OpenID Connect, authorization-code flow + PKCE).
// Login is enabled only when GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are configured, so the
// site keeps working as before until the owner adds them in Railway.
const { randomBytes, randomInt, createHash, timingSafeEqual } = require('node:crypto');
const createMailer = require('./mailer');

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SESSION_MS = 14 * 24 * 60 * 60 * 1000;
const STATE_MS = 10 * 60 * 1000;
const MAX_SESSIONS_PER_MEMBER = 8;
const b64url = buffer => Buffer.from(buffer).toString('base64url');
const sha256b64url = value => createHash('sha256').update(value).digest('base64url');

function cookieValue(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(name + '=')) return trimmed.slice(name.length + 1);
  }
  return '';
}

// Only same-site relative paths may be used as a post-login destination.
function safeNext(value) {
  return typeof value === 'string' && /^\/(?!\/)[A-Za-z0-9\-._~\/?=&%#]{0,300}$/.test(value) ? value : '/account';
}

function sameString(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

module.exports = function createMembers({ db, options = {}, production, hash, send, fail, body, rate, audit, transaction, passwordHash, passwordCheck }) {
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const now = () => new Date().toISOString();

  db.exec(`
    CREATE TABLE IF NOT EXISTS members(id TEXT PRIMARY KEY,google_sub TEXT NOT NULL UNIQUE,email TEXT NOT NULL,name TEXT NOT NULL,picture TEXT NOT NULL DEFAULT '',company TEXT NOT NULL DEFAULT '',phone TEXT NOT NULL DEFAULT '',address TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'active',consent_at TEXT NOT NULL,created_at TEXT NOT NULL,last_login_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS member_sessions(hash TEXT PRIMARY KEY,member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,csrf TEXT NOT NULL,expires INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS member_sessions_member ON member_sessions(member_id);
    CREATE TABLE IF NOT EXISTS oauth_states(hash TEXT PRIMARY KEY,verifier TEXT NOT NULL,nonce TEXT NOT NULL,next TEXT NOT NULL,expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS email_codes(id TEXT PRIMARY KEY,purpose TEXT NOT NULL,email TEXT NOT NULL,code_hash TEXT NOT NULL,payload TEXT NOT NULL DEFAULT '',attempts INTEGER NOT NULL DEFAULT 0,expires INTEGER NOT NULL,created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS email_codes_email ON email_codes(email,purpose);
  `);

  for (const [name, definition] of Object.entries({ registered_at: 'TEXT', account_type: "TEXT NOT NULL DEFAULT 'corporate'", company_en: "TEXT NOT NULL DEFAULT ''", tax_id: "TEXT NOT NULL DEFAULT ''", consent_version: "TEXT NOT NULL DEFAULT ''", address_line: "TEXT NOT NULL DEFAULT ''", subdistrict: "TEXT NOT NULL DEFAULT ''", district: "TEXT NOT NULL DEFAULT ''", province: "TEXT NOT NULL DEFAULT ''", postal_code: "TEXT NOT NULL DEFAULT ''", password_hash: 'TEXT', email_verified_at: 'TEXT' })) {
    if (!all('PRAGMA table_info(members)').some(c => c.name === name)) db.exec(`ALTER TABLE members ADD COLUMN ${name} ${definition}`);
  }
  const CONSENT_VERSION = '2026-12';

  const clientId = String(options.googleClientId ?? process.env.GOOGLE_CLIENT_ID ?? '').trim();
  const clientSecret = String(options.googleClientSecret ?? process.env.GOOGLE_CLIENT_SECRET ?? '').trim();
  const googleEnabled = !!(clientId && clientSecret);
  const mailer = options.mailer || createMailer();
  const emailEnabled = !!mailer.enabled;
  const enabled = googleEnabled || emailEnabled; // the member system (and the sign-in requirement for quotes) is on when any method is configured
  const doFetch = options.googleFetch || ((...args) => fetch(...args));
  const originOf = req => (options.origin || process.env.PUBLIC_ORIGIN || `http://${req.headers.host}`).replace(/\/$/, '');
  const secure = production ? '; Secure' : '';

  const setCookie = (res, name, value, maxAge, cookiePath) => res.appendHeader('Set-Cookie', `${name}=${value}; HttpOnly; SameSite=Lax; Path=${cookiePath}${maxAge === null ? '' : '; Max-Age=' + maxAge}${secure}`);
  const redirect = (res, location) => { res.writeHead(302, { Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }); res.end(); };

  const profile = m => ({ id: m.id, email: m.email, name: m.name || String(m.email).split('@')[0], picture: m.picture, account_type: m.account_type, company: m.company, company_en: m.company_en, tax_id: m.tax_id, phone: m.phone, address: m.address, address_line: m.address_line, subdistrict: m.subdistrict, district: m.district, province: m.province, postal_code: m.postal_code, registered: !!m.registered_at, has_password: !!m.password_hash, google: !String(m.google_sub).startsWith('pw:') });

  function session(req) {
    if (!enabled) return null;
    const raw = cookieValue(req, 'bb_member');
    if (!/^[a-f0-9]{64}$/.test(raw)) return null;
    const row = get('SELECT hash,member_id,csrf,expires FROM member_sessions WHERE hash=? AND expires>?', hash(raw), Date.now());
    if (!row) return null;
    const member = get('SELECT * FROM members WHERE id=?', row.member_id);
    return member && member.status === 'active' ? { ...row, member } : null;
  }

  function requireSession(req, write) {
    const s = session(req);
    if (!s) fail('กรุณาเข้าสู่ระบบก่อน', 401);
    if (write && !sameString(req.headers['x-csrf-token'] || '', s.csrf)) fail('กรุณารีเฟรชหน้าแล้วลองใหม่', 403);
    return s;
  }

  // Google sign-in: 14 days. E-mail sign-in: 30 days with "remember me", otherwise until the browser closes (12 h on the server).
  function startSession(res, memberId, { ttl = SESSION_MS, persistent = true } = {}) {
    const raw = randomBytes(32).toString('hex'), csrf = randomBytes(24).toString('hex');
    transaction(() => {
      run('DELETE FROM member_sessions WHERE expires<=?', Date.now());
      run('INSERT INTO member_sessions(hash,member_id,csrf,expires) VALUES(?,?,?,?)', hash(raw), memberId, csrf, Date.now() + ttl);
      run('DELETE FROM member_sessions WHERE member_id=? AND hash NOT IN (SELECT hash FROM member_sessions WHERE member_id=? ORDER BY expires DESC LIMIT ?)', memberId, memberId, MAX_SESSIONS_PER_MEMBER);
    });
    setCookie(res, 'bb_member', raw, persistent ? Math.floor(ttl / 1000) : null, '/');
  }

  function idTokenClaims(idToken, expectedNonce) {
    const parts = String(idToken || '').split('.');
    if (parts.length !== 3) throw Error('malformed id_token');
    const c = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    // The token was received straight from Google's token endpoint over TLS in exchange for our
    // one-time code, so (per OIDC Core 3.1.3.7) the claims are validated without re-checking the signature.
    if (!['https://accounts.google.com', 'accounts.google.com'].includes(c.iss)) throw Error('bad issuer');
    if (c.aud !== clientId) throw Error('bad audience');
    if (typeof c.exp !== 'number' || c.exp * 1000 <= Date.now()) throw Error('expired');
    if (typeof c.iat === 'number' && c.iat * 1000 > Date.now() + 5 * 60000) throw Error('issued in the future');
    if (!c.nonce || !sameString(c.nonce, expectedNonce)) throw Error('bad nonce');
    if (typeof c.sub !== 'string' || !c.sub || c.sub.length > 255) throw Error('bad subject');
    if (c.email_verified !== true && c.email_verified !== 'true') throw Error('email not verified');
    if (typeof c.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email) || c.email.length > 254) throw Error('bad email');
    return c;
  }

  function upsertMember(c) {
    const email = c.email.toLowerCase();
    const name = String(c.name || email.split('@')[0]).replace(/[\u0000-\u001f]/g, '').trim().slice(0, 120) || email;
    const picture = typeof c.picture === 'string' && /^https:\/\/[^\s]{1,500}$/.test(c.picture) ? c.picture : '';
    const existing = get('SELECT * FROM members WHERE google_sub=?', c.sub);
    if (existing) {
      if (existing.status !== 'active') return null;
      run('UPDATE members SET email=?,name=CASE WHEN registered_at IS NULL THEN ? ELSE name END,picture=?,last_login_at=? WHERE id=?', email, name, picture, now(), existing.id);
      return existing.id;
    }
    // Same verified e-mail as an account made with e-mail + password: one account, now usable with both methods.
    const sameEmail = get('SELECT * FROM members WHERE lower(email)=? ORDER BY created_at LIMIT 1', email);
    if (sameEmail && String(sameEmail.google_sub).startsWith('pw:')) {
      if (sameEmail.status !== 'active') return null;
      run('UPDATE members SET google_sub=?,picture=?,email_verified_at=COALESCE(email_verified_at,?),last_login_at=? WHERE id=?', c.sub, picture, now(), now(), sameEmail.id);
      audit(email, 'member.linked-google', sameEmail.id);
      return sameEmail.id;
    }
    const id = 'm-' + randomBytes(8).toString('hex');
    run('INSERT INTO members(id,google_sub,email,name,picture,consent_at,created_at,last_login_at,email_verified_at) VALUES(?,?,?,?,?,?,?,?,?)', id, c.sub, email, name, picture, now(), now(), now(), now());
    audit(email, 'member.created', id);
    return id;
  }

  // Same rules as public/member-form.js (the browser checks first, this is the backstop).
  function cleanMemberInput(b, { needAccept }) {
    const str = (v, max, label) => { if (v === undefined || v === null) return ''; if (typeof v !== 'string' || v.length > max) fail('ข้อมูล' + label + 'ยาวเกินกำหนดหรือไม่ถูกต้อง'); return v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim(); };
    const type = b.account_type === 'individual' ? 'individual' : b.account_type === 'corporate' ? 'corporate' : fail('กรุณาเลือกประเภทผู้สั่งซื้อ');
    const name = str(b.name, 120, 'ชื่อ'); if (!name) fail('กรุณากรอกชื่อ-นามสกุล');
    const phone = str(b.phone, 40, 'เบอร์โทรศัพท์'); if (!phone) fail('กรุณากรอกโทรศัพท์ติดต่อ');
    if (!/^[0-9+\-()#\s.,\/]+$/.test(phone) || phone.replace(/\D/g, '').length < 8) fail('เบอร์โทรศัพท์ต้องมีอย่างน้อย 8 หลัก และใช้ได้เฉพาะตัวเลขกับเครื่องหมายทั่วไป');
    let company = str(b.company, 160, 'ชื่อบริษัท'), companyEn = str(b.company_en, 160, 'ชื่อบริษัท (อังกฤษ)'), taxId = str(b.tax_id, 30, 'เลขประจำตัวผู้เสียภาษี').replace(/[\s-]/g, '');
    if (type === 'corporate') { if (!company) fail('กรุณากรอกชื่อบริษัท / องค์กร (ไทย)'); } else { company = ''; companyEn = ''; taxId = ''; }
    if (taxId && !/^\d{13}$/.test(taxId)) fail('เลขประจำตัวผู้เสียภาษีต้องเป็นตัวเลข 13 หลัก');
    const addressLine = str(b.address_line, 800, 'ที่อยู่'); if (addressLine.length < 3) fail('กรุณากรอกที่อยู่ (เลขที่ หมู่ ซอย ถนน) ให้ครบถ้วน');
    const subdistrict = str(b.subdistrict, 80, 'ตำบล / แขวง'); if (!subdistrict) fail('กรุณากรอกตำบล / แขวง');
    const district = str(b.district, 80, 'อำเภอ / เขต'); if (!district) fail('กรุณากรอกอำเภอ / เขต');
    const province = str(b.province, 80, 'จังหวัด'); if (!province) fail('กรุณากรอกจังหวัด');
    const postalCode = str(b.postal_code, 10, 'รหัสไปรษณีย์'); if (!/^\d{5}$/.test(postalCode)) fail('รหัสไปรษณีย์ต้องเป็นตัวเลข 5 หลัก');
    const bangkok = province === 'กรุงเทพมหานคร';
    const address = (addressLine + ' ' + (bangkok ? 'แขวง' + subdistrict + ' เขต' + district : 'ต.' + subdistrict + ' อ.' + district + ' จ.' + province) + (bangkok ? ' ' + province : '') + ' ' + postalCode).replace(/\s+/g, ' ').trim();
    if (needAccept && b.accept !== true) fail('กรุณายอมรับนโยบายความเป็นส่วนตัวก่อนลงทะเบียน');
    return { name, phone, type, company, companyEn, taxId, address, addressLine, subdistrict, district, province, postalCode };
  }

  async function auth(req, res, url) {
    const fail302 = reason => redirect(res, '/login?login=' + reason);
    // Log WHY a sign-in failed (never codes, tokens, secrets or e-mail addresses) so it can be fixed from the Railway logs.
    const refuse = (code, detail) => { console.warn('[member-auth] sign-in failed:', code + (detail ? ' - ' + detail : '')); return fail302('failed'); };
    try {
      if (!googleEnabled) return fail302('unavailable');
      if (url.pathname === '/auth/google/start') {
        rate(req, 'oauth', 40);
        run('DELETE FROM oauth_states WHERE expires<=?', Date.now());
        const state = randomBytes(24).toString('hex'), verifier = b64url(randomBytes(32)), nonce = randomBytes(16).toString('hex');
        run('INSERT INTO oauth_states(hash,verifier,nonce,next,expires) VALUES(?,?,?,?,?)', hash(state), verifier, nonce, safeNext(url.searchParams.get('next')), Date.now() + STATE_MS);
        setCookie(res, 'bb_oauth', state, STATE_MS / 1000, '/auth/google');
        const params = new URLSearchParams({ client_id: clientId, redirect_uri: originOf(req) + '/auth/google/callback', response_type: 'code', scope: 'openid email profile', state, nonce, code_challenge: sha256b64url(verifier), code_challenge_method: 'S256', prompt: 'select_account' });
        return redirect(res, AUTH_URL + '?' + params);
      }
      if (url.pathname === '/auth/google/callback') {
        rate(req, 'oauth', 40);
        setCookie(res, 'bb_oauth', '', 0, '/auth/google');
        if (url.searchParams.get('error')) return fail302(url.searchParams.get('error') === 'access_denied' ? 'cancelled' : 'failed');
        const state = url.searchParams.get('state') || '', code = url.searchParams.get('code') || '';
        const cookieState = cookieValue(req, 'bb_oauth');
        if (!/^[a-f0-9]{48}$/.test(state) || !code || code.length > 2048) return refuse('bad-callback-parameters');
        if (!cookieState) return refuse('state-cookie-missing', 'the browser did not send the bb_oauth cookie');
        if (!sameString(cookieState, state)) return refuse('state-cookie-mismatch');
        const record = get('SELECT * FROM oauth_states WHERE hash=? AND expires>?', hash(state), Date.now());
        run('DELETE FROM oauth_states WHERE hash=?', hash(state)); // one-time use
        if (!record) return refuse('state-unknown-or-expired');
        const response = await doFetch(TOKEN_URL, {
          method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(10000),
          body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: originOf(req) + '/auth/google/callback', grant_type: 'authorization_code', code_verifier: record.verifier }).toString()
        });
        if (!response.ok) {
          let google = {}; try { google = await response.json(); } catch { /* not JSON */ }
          return refuse('token-endpoint-http-' + response.status, [google.error, google.error_description].filter(v => typeof v === 'string').join(': ').slice(0, 200) + ' (redirect_uri sent: ' + originOf(req) + '/auth/google/callback)');
        }
        const tokens = await response.json();
        let claims;
        try { claims = idTokenClaims(tokens.id_token, record.nonce); } catch (error) { return refuse('id-token-rejected', error.message); }
        const memberId = upsertMember(claims);
        if (!memberId) { console.warn('[member-auth] sign-in refused: member is blocked'); return fail302('blocked'); }
        startSession(res, memberId);
        audit(claims.email.toLowerCase(), 'member.login', memberId);
        const registered = !!get('SELECT registered_at FROM members WHERE id=?', memberId).registered_at;
        return redirect(res, registered ? record.next : '/register?next=' + encodeURIComponent(record.next));
      }
      return fail302('failed');
    } catch (error) {
      console.warn('[member-auth] sign-in error:', error && error.name, error && error.message);
      if (!res.headersSent) fail302('failed');
      return true;
    }
  }

  // ---------- E-mail + password ----------
  const COMMON_PASSWORDS = new Set(['12345678', '123456789', '87654321', '11111111', '00000000', 'password', 'password1', 'passw0rd', 'p@ssw0rd', 'qwerty123', 'qwertyui', 'iloveyou', 'abc12345', 'admin123', 'letmein1', 'welcome1', 'bioplast', 'bbioplast', '1234567890', '0123456789', '12345678910', '123456789a', 'password123', 'password1234', 'passw0rd123', 'qwertyuiop', 'qwerty12345', '1qaz2wsx3e', '1q2w3e4r5t', 'iloveyou123', 'abcdefghij', 'abcd123456', 'abc1234567', 'administrator', 'welcome1234', 'letmein1234', 'changeme123', 'bbioplast123', 'thailand123', 'monkey12345', 'dragon12345', 'football123', 'superman123', 'trustno1234', 'qazwsxedcrfv', 'asdfghjkl1', 'zxcvbnm1234', 'p@ssw0rd123']);
  const normEmail = value => {
    const e = String(value ?? '').trim().toLowerCase();
    if (!e || e.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) fail('รูปแบบอีเมลไม่ถูกต้อง เช่น name@company.com');
    return e;
  };
  function passwordProblem(password, email) {
    if (typeof password !== 'string' || password.length < 8) return 'รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร';
    if (password.length > 128) return 'รหัสผ่านต้องไม่เกิน 128 ตัวอักษร';
    const lower = password.toLowerCase();
    if (COMMON_PASSWORDS.has(lower) || /^(.)\1+$/.test(password) || (email && (lower === email || lower === String(email).split('@')[0]))) return 'รหัสผ่านนี้เดาง่ายเกินไป กรุณาตั้งรหัสผ่านอื่น';
    return '';
  }

  // Small in-memory limiter (single replica); the IP-based rate() limiter runs in front of it.
  const buckets = new Map();
  function limit(key, max, windowMs, message) {
    const t = Date.now(); let b = buckets.get(key);
    if (!b || t > b.until) b = { count: 0, until: t + windowMs };
    b.count++; buckets.set(key, b);
    if (buckets.size > 5000) for (const [k, v] of buckets) if (t > v.until) buckets.delete(k);
    if (b.count > max) fail(message || 'ลองหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่', 429);
  }
  let dummyHash = null; // checked when the e-mail is unknown so both outcomes take the same time
  const dummy = () => dummyHash || (dummyHash = passwordHash('dummy-password-for-timing'));

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const mailWrap = (title, bodyHtml) => `<div style="font-family:'Noto Sans Thai',Tahoma,Arial,sans-serif;max-width:520px;margin:auto;color:#0b2a55"><p style="font-size:13px;color:#637c97;margin:0 0 16px">B&amp;B Bioplast Tech</p><h2 style="margin:0 0 12px;font-size:20px">${esc(title)}</h2>${bodyHtml}<hr style="border:0;border-top:1px solid #e1eaf3;margin:24px 0"><p style="font-size:12px;color:#637c97">อีเมลนี้ส่งโดยอัตโนมัติ กรุณาอย่าตอบกลับ หากไม่ได้ทำรายการนี้ สามารถเพิกเฉยได้</p></div>`;
  const codeBlock = code => `<p style="font-size:34px;letter-spacing:8px;font-weight:700;background:#eef4fb;border-radius:10px;padding:14px 18px;text-align:center;margin:16px 0">${esc(code)}</p>`;
  const templates = {
    signup: (code, to) => ({ to, subject: `${code} คือรหัสยืนยันอีเมลของคุณ | B&B Bioplast Tech`, text: `รหัสยืนยันอีเมลสำหรับสมัครสมาชิก B&B Bioplast Tech: ${code}\nรหัสนี้ใช้ได้ 10 นาที และใช้ได้ครั้งเดียว\nหากคุณไม่ได้สมัครสมาชิก ไม่ต้องทำอะไร`, html: mailWrap('ยืนยันอีเมลเพื่อสมัครสมาชิก', `<p>กรอกรหัสนี้ในหน้าสมัครสมาชิก (ใช้ได้ 10 นาที ใช้ได้ครั้งเดียว)</p>${codeBlock(code)}`) }),
    reset: (code, to) => ({ to, subject: `${code} คือรหัสสำหรับตั้งรหัสผ่านใหม่ | B&B Bioplast Tech`, text: `รหัสสำหรับตั้งรหัสผ่านใหม่ของ B&B Bioplast Tech: ${code}\nรหัสนี้ใช้ได้ 30 นาที และใช้ได้ครั้งเดียว\nหากคุณไม่ได้ขอตั้งรหัสผ่านใหม่ ให้เพิกเฉยอีเมลนี้ รหัสผ่านเดิมยังใช้ได้ตามปกติ`, html: mailWrap('ตั้งรหัสผ่านใหม่', `<p>กรอกรหัสนี้ในหน้าตั้งรหัสผ่านใหม่ (ใช้ได้ 30 นาที ใช้ได้ครั้งเดียว)</p>${codeBlock(code)}<p>หากคุณไม่ได้ขอตั้งรหัสผ่านใหม่ ให้เพิกเฉยอีเมลนี้ รหัสผ่านเดิมยังใช้ได้ตามปกติ</p>`) }),
    exists: (origin, to) => ({ to, subject: 'อีเมลนี้มีบัญชีอยู่แล้ว | B&B Bioplast Tech', text: `มีคนพยายามสมัครสมาชิกด้วยอีเมลนี้ แต่อีเมลนี้มีบัญชีอยู่แล้ว\nเข้าสู่ระบบที่ ${origin}/login หรือหากลืมรหัสผ่านให้ใช้ ${origin}/forgot\nหากไม่ใช่คุณ ไม่ต้องทำอะไร`, html: mailWrap('อีเมลนี้มีบัญชีอยู่แล้ว', `<p>มีคนพยายามสมัครสมาชิกด้วยอีเมลนี้ แต่อีเมลนี้มีบัญชีอยู่แล้ว</p><p><a href="${esc(origin)}/login">เข้าสู่ระบบ</a> หรือ <a href="${esc(origin)}/forgot">ตั้งรหัสผ่านใหม่</a> หากลืมรหัสผ่าน</p>`) }),
    changed: (origin, to) => ({ to, subject: 'รหัสผ่านของคุณถูกเปลี่ยนแล้ว | B&B Bioplast Tech', text: `รหัสผ่านบัญชี B&B Bioplast Tech ของคุณเพิ่งถูกเปลี่ยน และอุปกรณ์อื่นถูกออกจากระบบแล้ว\nหากไม่ใช่คุณ กรุณาตั้งรหัสผ่านใหม่ที่ ${origin}/forgot ทันที และติดต่อทีมงาน`, html: mailWrap('รหัสผ่านของคุณถูกเปลี่ยนแล้ว', `<p>รหัสผ่านบัญชีของคุณเพิ่งถูกเปลี่ยน และอุปกรณ์อื่นถูกออกจากระบบแล้ว</p><p>หากไม่ใช่คุณ กรุณา<a href="${esc(origin)}/forgot">ตั้งรหัสผ่านใหม่</a>ทันที และติดต่อทีมงาน</p>`) })
  };
  const sendQuietly = async message => { try { await mailer.send(message); } catch (error) { console.warn('[member-auth] e-mail not sent:', error.message); } };

  async function issueCode(purpose, email, payload, ttlMs, template) {
    limit('code:' + email, 5, 60 * 60000, 'ขอรหัสบ่อยเกินไป กรุณาลองใหม่ภายหลัง');
    const last = get('SELECT created_at FROM email_codes WHERE email=? AND purpose=? ORDER BY created_at DESC LIMIT 1', email, purpose);
    if (last && Date.now() - last.created_at < 45000) fail('กรุณารอสักครู่ก่อนขอรหัสใหม่ (ประมาณ 1 นาที)', 429);
    const id = randomBytes(8).toString('hex'), code = String(randomInt(0, 1000000)).padStart(6, '0');
    run('DELETE FROM email_codes WHERE email=? AND purpose=?', email, purpose);
    run('INSERT INTO email_codes(id,purpose,email,code_hash,payload,expires,created_at) VALUES(?,?,?,?,?,?,?)', id, purpose, email, hash(`${id}:${email}:${code}`), payload, Date.now() + ttlMs, Date.now());
    try { await mailer.send(template(code, email)); }
    catch (error) { run('DELETE FROM email_codes WHERE id=?', id); console.warn('[member-auth] e-mail not sent:', error.message); fail('ส่งอีเมลไม่สำเร็จ กรุณาลองอีกครั้งภายหลัง', 502); }
  }
  function consumeCode(purpose, email, code) {
    run('DELETE FROM email_codes WHERE expires<=?', Date.now());
    const row = get('SELECT * FROM email_codes WHERE email=? AND purpose=?', email, purpose);
    if (!row) fail('รหัสไม่ถูกต้องหรือหมดอายุ กรุณาขอรหัสใหม่', 400);
    if (row.attempts >= 5) { run('DELETE FROM email_codes WHERE id=?', row.id); fail('กรอกรหัสผิดเกินกำหนด กรุณาขอรหัสใหม่', 429); }
    if (!/^\d{6}$/.test(code) || !sameString(hash(`${row.id}:${email}:${code}`), row.code_hash)) { run('UPDATE email_codes SET attempts=attempts+1 WHERE id=?', row.id); fail('รหัสไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง', 400); }
    run('DELETE FROM email_codes WHERE id=?', row.id);
    return row;
  }
  const memberByEmail = email => get('SELECT * FROM members WHERE lower(email)=? ORDER BY created_at LIMIT 1', email);
  const afterLogin = (member, extra = {}) => ({ ok: true, registered: !!member.registered_at, ...extra });

  async function emailApi(req, res, p, m) {
    const origin = originOf(req);
    if (m === 'POST' && p === '/api/member/email/signup') {
      rate(req, 'email-auth', 20);
      const b = await body(req, 5000), email = normEmail(b.email), problem = passwordProblem(b.password, email);
      if (problem) fail(problem);
      const pendingHash = await passwordHash(b.password); // computed on every path so the response time does not reveal whether the e-mail has an account
      const existing = memberByEmail(email);
      if (existing && existing.password_hash) {
        // Same answer as a fresh sign-up; the e-mail tells the owner the account exists.
        try { limit('exists:' + email, 1, 45000); limit('code:' + email, 5, 60 * 60000); await sendQuietly(templates.exists(origin, email)); } catch { /* rate limited: stay silent */ }
      } else if (existing && existing.status !== 'active') {
        // blocked accounts get no e-mail; same generic answer
      } else {
        await issueCode('signup', email, pendingHash, 10 * 60000, (code, to) => templates.signup(code, to));
      }
      send(res, 200, { ok: true, cooldown: 45 });
      return true;
    }
    if (m === 'POST' && p === '/api/member/email/verify') {
      rate(req, 'email-auth', 30);
      const b = await body(req, 2000), email = normEmail(b.email);
      limit('verify:' + email, 10, 10 * 60000, 'ลองหลายครั้งเกินไป กรุณาขอรหัสใหม่');
      const row = consumeCode('signup', email, String(b.code ?? '').trim());
      let member = memberByEmail(email), id;
      if (member) {
        if (member.status !== 'active') fail('บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อทีมงาน', 403);
        run('UPDATE members SET password_hash=?,email_verified_at=COALESCE(email_verified_at,?),last_login_at=? WHERE id=?', row.payload, now(), now(), member.id);
        audit(email, 'member.password-set', member.id); id = member.id;
      } else {
        id = 'm-' + randomBytes(8).toString('hex');
        run('INSERT INTO members(id,google_sub,email,name,password_hash,email_verified_at,consent_at,created_at,last_login_at) VALUES(?,?,?,?,?,?,?,?,?)', id, 'pw:' + id, email, email.split('@')[0].slice(0, 120), row.payload, now(), now(), now(), now());
        audit(email, 'member.created', id);
      }
      startSession(res, id, { ttl: 12 * 3600000, persistent: false });
      send(res, 200, afterLogin(get('SELECT * FROM members WHERE id=?', id)));
      return true;
    }
    if (m === 'POST' && p === '/api/member/email/login') {
      rate(req, 'email-login', 30);
      const b = await body(req, 2000), email = normEmail(b.email), key = 'login:' + email;
      limit(key, 10, 15 * 60000, 'เข้าสู่ระบบผิดหลายครั้ง กรุณารอ 15 นาทีแล้วลองใหม่ หรือกด "ลืมรหัสผ่าน"');
      const member = memberByEmail(email), password = typeof b.password === 'string' ? b.password.slice(0, 200) : '';
      const good = await passwordCheck(password, member && member.password_hash ? member.password_hash : await dummy());
      if (!member || !member.password_hash || !good || member.status !== 'active') fail('อีเมลหรือรหัสผ่านไม่ถูกต้อง', 401);
      buckets.delete(key);
      run('UPDATE members SET last_login_at=? WHERE id=?', now(), member.id);
      const remember = b.remember === true;
      startSession(res, member.id, remember ? { ttl: 30 * 24 * 3600000, persistent: true } : { ttl: 12 * 3600000, persistent: false });
      audit(email, 'member.login', member.id);
      send(res, 200, afterLogin(member));
      return true;
    }
    if (m === 'POST' && p === '/api/member/email/reset-request') {
      rate(req, 'email-auth', 20);
      const email = normEmail((await body(req, 2000)).email), member = memberByEmail(email);
      if (member && member.status === 'active') { try { await issueCode('reset', email, '', 30 * 60000, (code, to) => templates.reset(code, to)); } catch (error) { console.warn('[member-auth] reset code not issued:', error.message); } }
      send(res, 200, { ok: true, cooldown: 45 }); // identical answer whether or not the account exists
      return true;
    }
    if (m === 'POST' && p === '/api/member/email/reset') {
      rate(req, 'email-auth', 30);
      const b = await body(req, 3000), email = normEmail(b.email);
      limit('verify:' + email, 10, 10 * 60000, 'ลองหลายครั้งเกินไป กรุณาขอรหัสใหม่');
      const problem = passwordProblem(b.password, email); if (problem) fail(problem);
      consumeCode('reset', email, String(b.code ?? '').trim());
      const member = memberByEmail(email);
      if (!member || member.status !== 'active') fail('รหัสไม่ถูกต้องหรือหมดอายุ กรุณาขอรหัสใหม่', 400);
      const newHash = await passwordHash(b.password);
      transaction(() => {
        run('UPDATE members SET password_hash=?,email_verified_at=COALESCE(email_verified_at,?) WHERE id=?', newHash, now(), member.id);
        run('DELETE FROM member_sessions WHERE member_id=?', member.id);
      });
      audit(email, 'member.password-reset', member.id);
      await sendQuietly(templates.changed(origin, email));
      send(res, 200, { ok: true });
      return true;
    }
    if (m === 'POST' && p === '/api/member/password') {
      const s = requireSession(req, true), b = await body(req, 3000);
      limit('pwchange:' + s.member.id, 10, 15 * 60000);
      if (!s.member.password_hash) fail('บัญชีนี้ยังไม่ได้ตั้งรหัสผ่าน กรุณากด "ลืมรหัสผ่าน" เพื่อตั้งรหัสผ่านทางอีเมล', 400);
      if (typeof b.current !== 'string' || !(await passwordCheck(b.current.slice(0, 200), s.member.password_hash))) fail('รหัสผ่านปัจจุบันไม่ถูกต้อง', 400);
      const problem = passwordProblem(b.password, s.member.email); if (problem) fail(problem);
      const newHash = await passwordHash(b.password);
      transaction(() => {
        run('UPDATE members SET password_hash=? WHERE id=?', newHash, s.member.id);
        run('DELETE FROM member_sessions WHERE member_id=? AND hash<>?', s.member.id, s.hash);
      });
      audit(s.member.email, 'member.password-changed', s.member.id);
      await sendQuietly(templates.changed(origin, s.member.email));
      send(res, 200, { ok: true });
      return true;
    }
    return false;
  }

  async function api(req, res, url) {
    const p = url.pathname, m = req.method;
    if (p === '/api/member/me' && m === 'GET') {
      const s = session(req);
      send(res, 200, { enabled, google: googleEnabled, email: emailEnabled, member: s ? profile(s.member) : null, csrf: s ? s.csrf : null });
      return true;
    }
    if (!enabled) fail('ยังไม่เปิดระบบสมาชิก', 404);
    if (p.startsWith('/api/member/email/') || p === '/api/member/password') {
      if (!emailEnabled) fail('ยังไม่เปิดระบบเข้าสู่ระบบด้วยอีเมล', 404);
      return emailApi(req, res, p, m);
    }
    if (p === '/api/member/logout' && m === 'POST') {
      const raw = cookieValue(req, 'bb_member');
      if (raw) run('DELETE FROM member_sessions WHERE hash=?', hash(raw));
      setCookie(res, 'bb_member', '', 0, '/');
      send(res, 200, { ok: true });
      return true;
    }
    if (p === '/api/member/register' && m === 'POST') {
      const s = requireSession(req, true), v = cleanMemberInput(await body(req, 20000), { needAccept: true });
      transaction(() => {
        run('UPDATE members SET name=?,phone=?,account_type=?,company=?,company_en=?,tax_id=?,address=?,address_line=?,subdistrict=?,district=?,province=?,postal_code=? WHERE id=?', v.name, v.phone, v.type, v.company, v.companyEn, v.taxId, v.address, v.addressLine, v.subdistrict, v.district, v.province, v.postalCode, s.member.id);
        if (!s.member.registered_at) run('UPDATE members SET registered_at=?,consent_at=?,consent_version=? WHERE id=?', now(), now(), CONSENT_VERSION, s.member.id);
      });
      if (!s.member.registered_at) audit(s.member.email, 'member.registered', s.member.id);
      send(res, 200, profile(get('SELECT * FROM members WHERE id=?', s.member.id)));
      return true;
    }
    if (p === '/api/member/profile' && m === 'PUT') {
      const s = requireSession(req, true);
      if (!s.member.registered_at) fail('กรุณาลงทะเบียนข้อมูลสมาชิกก่อน', 403);
      const v = cleanMemberInput(await body(req, 20000), { needAccept: false });
      run('UPDATE members SET name=?,phone=?,account_type=?,company=?,company_en=?,tax_id=?,address=?,address_line=?,subdistrict=?,district=?,province=?,postal_code=? WHERE id=?', v.name, v.phone, v.type, v.company, v.companyEn, v.taxId, v.address, v.addressLine, v.subdistrict, v.district, v.province, v.postalCode, s.member.id);
      send(res, 200, profile(get('SELECT * FROM members WHERE id=?', s.member.id)));
      return true;
    }
    if (p === '/api/member/quotes' && m === 'GET') {
      const s = requireSession(req, false);
      const quotes = all('SELECT id,status,items,valid_until,created_at,updated_at FROM quotes WHERE member_id=? ORDER BY created_at DESC LIMIT 100', s.member.id).map(({ items, ...q }) => {
        let list = []; try { list = JSON.parse(items); } catch { /* keep empty */ }
        return { ...q, count: list.length, pieces: list.reduce((n, i) => n + (Number(i.qty) || 0), 0) };
      });
      send(res, 200, { quotes });
      return true;
    }
    if (p === '/api/member/account' && m === 'DELETE') {
      const s = requireSession(req, true), b = await body(req, 2000);
      if (b.confirm !== true) fail('กรุณายืนยันการลบบัญชี');
      transaction(() => {
        run('UPDATE quotes SET member_id=NULL WHERE member_id=?', s.member.id);
        run('DELETE FROM member_sessions WHERE member_id=?', s.member.id);
        run('DELETE FROM members WHERE id=?', s.member.id);
      });
      audit(s.member.email, 'member.deleted', s.member.id);
      setCookie(res, 'bb_member', '', 0, '/');
      send(res, 200, { ok: true });
      return true;
    }
    return false;
  }

  // Admin side: list members and block / unblock them.
  async function admin(req, res, url, s) {
    const p = url.pathname, m = req.method;
    if (p === '/api/admin/members' && m === 'GET') {
      send(res, 200, { enabled, members: all(`SELECT id,email,name,company,company_en,tax_id,account_type,phone,status,registered_at,created_at,last_login_at,(google_sub NOT LIKE 'pw:%') AS google,(password_hash IS NOT NULL) AS has_password,(SELECT COUNT(*) FROM quotes WHERE quotes.member_id=members.id) AS quotes FROM members ORDER BY last_login_at DESC LIMIT 1000`) });
      return true;
    }
    const match = p.match(/^\/api\/admin\/members\/(m-[a-f0-9]{16})$/);
    if (match && m === 'PUT') {
      const b = await body(req, 2000);
      if (!['active', 'blocked'].includes(b.status)) fail('สถานะไม่ถูกต้อง');
      if (!run('UPDATE members SET status=? WHERE id=?', b.status, match[1]).changes) fail('ไม่พบสมาชิก', 404);
      if (b.status === 'blocked') run('DELETE FROM member_sessions WHERE member_id=?', match[1]);
      audit(s.email, 'member.' + b.status, match[1]);
      send(res, 200, { ok: true });
      return true;
    }
    return false;
  }

  return { enabled, googleEnabled, emailEnabled, session, auth, api, admin };
};
