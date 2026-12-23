(() => {
  const root = document.querySelector('#auth-root'), params = new URLSearchParams(location.search);
  const view = location.pathname === '/signup' ? 'signup' : location.pathname === '/forgot' ? 'forgot' : 'login';
  const next = (() => { const v = params.get('next'); return v && /^\/(?!\/)[A-Za-z0-9\-._~\/?=&%#]{0,300}$/.test(v) ? v : '/account'; })();
  const q = '?next=' + encodeURIComponent(next);
  const messages = {
    cancelled: 'ยกเลิกการเข้าสู่ระบบ คุณสามารถลองอีกครั้งได้ทุกเมื่อ',
    failed: 'เข้าสู่ระบบไม่สำเร็จ กรุณาลองอีกครั้ง',
    blocked: 'บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อทีมงาน',
    unavailable: 'ระบบสมาชิกยังไม่เปิดใช้งาน'
  };
  let cfg = { google: false, email: false };
  const eye = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const pwField = (name, label, auto) => `<label>${label}<span class="pw-wrap"><input type="password" name="${name}" autocomplete="${auto}" required maxlength="128"><button type="button" class="pw-toggle" aria-label="แสดงหรือซ่อนรหัสผ่าน">${eye}</button></span><span class="field-error" hidden></span></label>`;
  const emailField = (value = '') => `<label>อีเมล<input type="email" name="email" autocomplete="email" inputmode="email" required maxlength="254" placeholder="name@company.com" value="${value.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))}"><span class="field-error" hidden></span></label>`;
  const notice = () => '<div id="auth-msg" role="alert" hidden></div>';
  const show = (text, ok) => { const box = root.querySelector('#auth-msg'); box.hidden = !text; box.className = 'notice ' + (ok ? 'success' : 'error'); box.textContent = text || ''; };
  const mark = (form, name, text) => { const input = form.elements[name], hint = input.closest('label').querySelector('.field-error'); if (!hint) return; input.classList.toggle('invalid', !!text); input.setAttribute('aria-invalid', text ? 'true' : 'false'); hint.hidden = !text; hint.textContent = text || ''; };
  const clearMarks = form => { for (const el of form.elements) if (el.name) mark(form, el.name, ''); };
  const wireToggles = () => root.querySelectorAll('.pw-toggle').forEach(b => b.onclick = () => { const i = b.parentElement.querySelector('input'); i.type = i.type === 'password' ? 'text' : 'password'; });
  const policy = (password, email) => password.length < 8 ? 'รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร' : password.length > 128 ? 'รหัสผ่านต้องไม่เกิน 128 ตัวอักษร' : '';
  const badEmail = v => !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? 'รูปแบบอีเมลไม่ถูกต้อง เช่น name@company.com' : '';
  const busy = (button, on, label) => { button.disabled = on; if (label) button.textContent = on ? 'กรุณารอสักครู่…' : label; };
  const go = r => { location.href = r.registered ? next : '/register' + q; };
  const googleHtml = () => cfg.google ? `<div class="auth-divider"><span>หรือเข้าสู่ระบบด้วย</span></div>${googleButton(next)}` : '';

  function loginView() {
    document.title = 'เข้าสู่ระบบ | B&B Bioplast Tech';
    root.innerHTML = `<h1>ยินดีต้อนรับ</h1><p class="muted">เข้าสู่ระบบเพื่อขอใบเสนอราคาและติดตามสถานะ</p>${notice()}${cfg.email ? `<form id="auth-form" class="auth-form" novalidate>${emailField()}${pwField('password', 'รหัสผ่าน', 'current-password')}<div class="auth-row"><label class="checkbox"><input type="checkbox" name="remember"> จดจำการเข้าสู่ระบบ</label><a href="/forgot${q}">ลืมรหัสผ่าน</a></div><button type="submit" class="btn auth-submit">เข้าสู่ระบบ</button></form>` : ''}${cfg.email ? googleHtml() : (cfg.google ? googleButton(next) : '')}${cfg.email ? `<p class="auth-foot">ยังไม่มีบัญชี? <a href="/signup${q}">สมัครสมาชิก</a></p>` : ''}<p class="small muted auth-note">การเข้าสู่ระบบถือว่าคุณรับทราบ<a href="/privacy">นโยบายความเป็นส่วนตัว</a></p>`;
    wireToggles();
    const reason = params.get('login'); if (reason && messages[reason]) show(messages[reason]);
    const form = root.querySelector('#auth-form'); if (!form) return;
    form.onsubmit = async e => {
      e.preventDefault(); clearMarks(form); show('');
      const email = form.email.value.trim(), password = form.password.value; let bad = false;
      if (badEmail(email)) { mark(form, 'email', badEmail(email)); bad = true; }
      if (!password) { mark(form, 'password', 'กรุณากรอกรหัสผ่าน'); bad = true; }
      if (bad) return;
      const button = form.querySelector('[type=submit]'); busy(button, true);
      try { go(await api('/api/member/email/login', 'POST', { email, password, remember: form.remember.checked })); }
      catch (err) { show(err.message); busy(button, false, 'เข้าสู่ระบบ'); }
    };
  }

  function codeStep({ email, intro, onSubmit, resendUrl, resendBody, submitLabel, extra = '' }) {
    root.innerHTML = `<h1>ตรวจสอบอีเมลของคุณ</h1><p class="muted">${intro}<br><strong>${email.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))}</strong></p>${notice()}<form id="code-form" class="auth-form" novalidate><label>รหัส 6 หลัก<input name="code" class="code-input" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required placeholder="000000"><span class="field-error" hidden></span></label>${extra}<button type="submit" class="btn auth-submit">${submitLabel}</button></form><p class="auth-foot"><button type="button" class="link-button" id="resend">ส่งรหัสอีกครั้ง</button> · <a href="/${view === 'forgot' ? 'forgot' : 'signup'}${q}">ใช้อีเมลอื่น</a></p><p class="small muted auth-note">ไม่เห็นอีเมล? ตรวจสอบโฟลเดอร์สแปมหรือขยะ รหัสมีอายุจำกัดและใช้ได้ครั้งเดียว</p>${view === 'signup' ? `<p class="small auth-note auth-hint">ไม่ได้รับรหัส? อาจเป็นเพราะอีเมลนี้มีบัญชีอยู่แล้ว ลอง<a href="/login${q}">เข้าสู่ระบบ</a>หรือ<a href="/forgot${q}">ตั้งรหัสผ่านใหม่</a></p>` : ''}`;
    wireToggles();
    const form = root.querySelector('#code-form'), resend = root.querySelector('#resend'); let timer;
    const cooldown = seconds => { clearInterval(timer); let left = seconds; resend.disabled = true; const tick = () => { resend.textContent = left > 0 ? `ส่งรหัสอีกครั้ง (${left} วินาที)` : 'ส่งรหัสอีกครั้ง'; if (left-- <= 0) { clearInterval(timer); resend.disabled = false; } }; tick(); timer = setInterval(tick, 1000); };
    cooldown(45);
    resend.onclick = async () => { try { await api(resendUrl, 'POST', resendBody); show('ส่งรหัสใหม่แล้ว กรุณาตรวจสอบอีเมล', true); cooldown(45); } catch (err) { show(err.message); } };
    form.code.focus();
    form.onsubmit = async e => {
      e.preventDefault(); clearMarks(form); show('');
      const code = form.code.value.trim(); if (!/^\d{6}$/.test(code)) return mark(form, 'code', 'กรุณากรอกรหัส 6 หลักจากอีเมล');
      const extraError = form.querySelector('[name=password]') && (policy(form.password.value) || (form.password.value !== form.confirm.value ? 'รหัสผ่านทั้งสองช่องไม่ตรงกัน' : ''));
      if (extraError) return mark(form, form.password.value.length < 8 ? 'password' : 'confirm', extraError);
      const button = form.querySelector('[type=submit]'); busy(button, true);
      try { await onSubmit(form, code); } catch (err) { show(err.message); busy(button, false, submitLabel); }
    };
  }

  function signupView() {
    document.title = 'สมัครสมาชิก | B&B Bioplast Tech';
    root.innerHTML = `<h1>สมัครสมาชิก</h1><p class="muted">ใช้อีเมลอะไรก็ได้ เราจะส่งรหัสยืนยัน 6 หลักไปให้</p>${notice()}<form id="auth-form" class="auth-form" novalidate>${emailField()}${pwField('password', 'รหัสผ่าน (อย่างน้อย 8 ตัวอักษร)', 'new-password')}${pwField('confirm', 'ยืนยันรหัสผ่าน', 'new-password')}<button type="submit" class="btn auth-submit">รับรหัสยืนยันทางอีเมล</button></form>${googleHtml().replace('เข้าสู่ระบบด้วย', 'สมัครด้วย')}<p class="auth-foot">มีบัญชีอยู่แล้ว? <a href="/login${q}">เข้าสู่ระบบ</a></p><p class="small muted auth-note">การสมัครสมาชิกถือว่าคุณรับทราบ<a href="/privacy">นโยบายความเป็นส่วนตัว</a></p>`;
    wireToggles();
    const form = root.querySelector('#auth-form');
    form.onsubmit = async e => {
      e.preventDefault(); clearMarks(form); show('');
      const email = form.email.value.trim(), password = form.password.value; let bad = false;
      if (badEmail(email)) { mark(form, 'email', badEmail(email)); bad = true; }
      if (policy(password)) { mark(form, 'password', policy(password)); bad = true; }
      else if (password !== form.confirm.value) { mark(form, 'confirm', 'รหัสผ่านทั้งสองช่องไม่ตรงกัน'); bad = true; }
      if (bad) return;
      const button = form.querySelector('[type=submit]'); busy(button, true);
      try {
        await api('/api/member/email/signup', 'POST', { email, password });
        codeStep({ email, intro: 'เราส่งรหัสยืนยัน 6 หลักไปที่', submitLabel: 'ยืนยันและสมัครสมาชิก', resendUrl: '/api/member/email/signup', resendBody: { email, password }, onSubmit: async (f, code) => go(await api('/api/member/email/verify', 'POST', { email, code })) });
      } catch (err) { show(err.message); busy(button, false, 'รับรหัสยืนยันทางอีเมล'); }
    };
  }

  function forgotView() {
    document.title = 'ลืมรหัสผ่าน | B&B Bioplast Tech';
    root.innerHTML = `<h1>ลืมรหัสผ่าน</h1><p class="muted">กรอกอีเมลที่ใช้สมัคร เราจะส่งรหัส 6 หลักให้ตั้งรหัสผ่านใหม่</p>${notice()}<form id="auth-form" class="auth-form" novalidate>${emailField()}<button type="submit" class="btn auth-submit">ส่งรหัส</button></form><p class="auth-foot"><a href="/login${q}">← กลับไปเข้าสู่ระบบ</a></p>`;
    const form = root.querySelector('#auth-form');
    form.onsubmit = async e => {
      e.preventDefault(); clearMarks(form); show('');
      const email = form.email.value.trim(); if (badEmail(email)) return mark(form, 'email', badEmail(email));
      const button = form.querySelector('[type=submit]'); busy(button, true);
      try {
        await api('/api/member/email/reset-request', 'POST', { email });
        codeStep({ email, intro: 'ถ้าอีเมลนี้มีบัญชี เราได้ส่งรหัส 6 หลักไปที่', submitLabel: 'ตั้งรหัสผ่านใหม่', resendUrl: '/api/member/email/reset-request', resendBody: { email },
          extra: pwField('password', 'รหัสผ่านใหม่ (อย่างน้อย 8 ตัวอักษร)', 'new-password') + pwField('confirm', 'ยืนยันรหัสผ่านใหม่', 'new-password'),
          onSubmit: async (f, code) => { await api('/api/member/email/reset', 'POST', { email, code, password: f.password.value }); root.innerHTML = `<h1>ตั้งรหัสผ่านใหม่แล้ว</h1><p class="muted">อุปกรณ์อื่นถูกออกจากระบบแล้ว กรุณาเข้าสู่ระบบด้วยรหัสผ่านใหม่</p><a class="btn auth-submit" href="/login${q}">ไปที่หน้าเข้าสู่ระบบ</a>`; } });
      } catch (err) { show(err.message); busy(button, false, 'ส่งรหัส'); }
    };
  }

  (async () => {
    try {
      const me = await (await fetch('/api/member/me', { headers: { 'X-Requested-With': 'BBWeb' } })).json();
      if (me.member) { csrf = me.csrf; return location.replace(me.member.registered ? next : '/register' + q); }
      if (!me.enabled) { root.innerHTML = '<h1>ระบบสมาชิกยังไม่เปิดใช้งาน</h1><p class="muted">ตอนนี้คุณสามารถขอใบเสนอราคาได้โดยไม่ต้องเข้าสู่ระบบ</p><a class="btn" href="/products">เลือกสินค้า →</a>'; return; }
      cfg = { google: !!me.google, email: !!me.email };
      csrf = me.csrf || csrf;
      if (!cfg.email && view !== 'login') return location.replace('/login' + q);
      ({ login: loginView, signup: signupView, forgot: forgotView })[view]();
    } catch { root.innerHTML = '<div class="notice error">โหลดหน้าเข้าสู่ระบบไม่สำเร็จ กรุณาลองอีกครั้ง</div>'; }
  })();
})();
