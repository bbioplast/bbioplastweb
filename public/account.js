(() => {
  const view = document.querySelector('#account-view'), errorBox = document.querySelector('#account-error');
  const params = new URLSearchParams(location.search);
  const loginMessages = {
    cancelled: 'ยกเลิกการเข้าสู่ระบบ คุณสามารถลองอีกครั้งได้ทุกเมื่อ',
    failed: 'เข้าสู่ระบบไม่สำเร็จ กรุณาลองอีกครั้ง',
    blocked: 'บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อทีมงาน',
    unavailable: 'ระบบสมาชิกยังไม่เปิดใช้งาน'
  };
  const next = (() => { const v = params.get('next'); return v && /^\/(?!\/)[A-Za-z0-9\-._~\/?=&%#]{0,300}$/.test(v) ? v : '/account'; })();
  const showError = text => { errorBox.hidden = !text; errorBox.className = 'notice error'; errorBox.textContent = text || ''; };

  function loginView(enabled) {
    if (!enabled) { view.innerHTML = '<section class="card"><h2>ระบบสมาชิกยังไม่เปิดใช้งาน</h2><p class="muted">ตอนนี้คุณสามารถขอใบเสนอราคาได้โดยไม่ต้องเข้าสู่ระบบ</p><a class="btn" href="/products">เลือกสินค้า →</a></section>'; return; }
    view.innerHTML = `<section class="card login-gate"><h2>เข้าสู่ระบบ</h2><p class="muted">ใช้บัญชี Google เพื่อส่งคำขอใบเสนอราคา ติดตามสถานะ และดูประวัติคำขอของคุณ ไม่ต้องจำรหัสผ่านเพิ่ม</p>${googleButton(next)}<p class="small muted">เราใช้เฉพาะชื่อ อีเมล และรูปโปรไฟล์จาก Google ไม่เห็นรหัสผ่านของคุณ การเข้าสู่ระบบถือว่าคุณรับทราบ<a href="/privacy">นโยบายความเป็นส่วนตัว</a></p></section>`;
  }

  async function memberView(me) {
    if (!me.member.registered) { location.replace('/register?next=' + encodeURIComponent('/account')); return; }
    csrf = me.csrf;
    const m = me.member, { quotes } = await api('/api/member/quotes');
    view.innerHTML = `<section class="card account-head">${m.picture ? `<img class="account-avatar" src="${escape(m.picture)}" alt="" referrerpolicy="no-referrer">` : '<span class="account-avatar account-initial" aria-hidden="true">' + escape((Array.from(m.name.trim().replace(/^[เแโใไ]+/, '') || m.name.trim())[0] || '?').toUpperCase()) + '</span>'}<div><h2>${escape(m.name)}</h2><p class="muted">${escape(m.email)}</p><p class="small muted">เข้าสู่ระบบด้วย: ${[m.google ? 'Google' : '', m.has_password ? 'อีเมล + รหัสผ่าน' : ''].filter(Boolean).join(' · ')}</p></div><button type="button" class="secondary" id="logout">ออกจากระบบ</button></section>
<section class="card" style="margin-top:20px"><h2>ข้อมูลสมาชิก</h2><p class="muted small">ข้อมูลนี้ใช้กรอกฟอร์มขอใบเสนอราคาให้อัตโนมัติ</p><div id="profile-box">${MemberForm.html(m, { submitLabel: 'บันทึกข้อมูล' })}</div><div id="profile-msg" role="status" hidden></div></section>
<section class="card" style="margin-top:20px"><h2>ประวัติคำขอใบเสนอราคา</h2>${quotes.length ? '<p class="muted small">กดเลขรายการเพื่อดูรายละเอียดและยืนยันสั่งซื้อ</p>' +  `<div class="table-wrap"><table><thead><tr><th>เลขรายการ</th><th>วันที่</th><th>รายการ</th><th>สถานะ</th><th><span class="visually-hidden">ดูใบเสนอราคา</span></th></tr></thead><tbody>${quotes.map(q => `<tr><td><a href="/quote#${encodeURIComponent(q.id)}">${escape(q.id)}</a></td><td class="small">${date(q.created_at)}</td><td>${q.count} รายการ<br><span class="small muted">${q.pieces.toLocaleString('th-TH')} ชิ้น</span></td><td>${pill(q.status)}</td><td class="quote-view-cell"><a class="btn quote-view-btn" href="/quote#${encodeURIComponent(q.id)}" aria-label="ดูใบเสนอราคา ${escape(q.id)}">ดูใบเสนอราคา</a></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">ยังไม่มีคำขอ</p><a class="btn" href="/products">เลือกสินค้า →</a>'}</section>
${me.email ? `<section class="card" style="margin-top:20px"><h2>รหัสผ่าน</h2>${m.has_password ? '<form id="pw-form" class="auth-form" novalidate><label>รหัสผ่านปัจจุบัน<input type="password" name="current" autocomplete="current-password" required></label><label>รหัสผ่านใหม่ (อย่างน้อย 8 ตัวอักษร)<input type="password" name="password" autocomplete="new-password" required></label><div id="pw-msg" role="status" hidden></div><button type="submit" class="secondary">เปลี่ยนรหัสผ่าน</button></form><p class="small muted">เมื่อเปลี่ยนรหัสผ่าน อุปกรณ์อื่นจะถูกออกจากระบบ</p>' : '<p class="muted small">บัญชีนี้เข้าสู่ระบบด้วย Google หากต้องการตั้งรหัสผ่านเพื่อเข้าสู่ระบบด้วยอีเมลด้วย <a href="/forgot">ตั้งรหัสผ่านทางอีเมล</a></p>'}</section>` : ''}
<section class="card" style="margin-top:20px"><h2>ข้อมูลส่วนบุคคลของคุณ</h2><p class="muted small">คุณขอลบบัญชีได้ตลอดเวลา เราจะลบข้อมูลสมาชิกของคุณ (ชื่อ อีเมล รูป และข้อมูลติดต่อที่บันทึกไว้) ส่วนคำขอใบเสนอราคาและคำสั่งซื้อที่เกิดขึ้นแล้วจะยังเก็บไว้เป็นหลักฐานทางธุรกิจแต่ไม่ผูกกับบัญชีของคุณอีก อ่านรายละเอียดใน<a href="/privacy">นโยบายความเป็นส่วนตัว</a></p><button type="button" class="danger" id="delete-account">ลบบัญชีของฉัน</button></section>`;
    document.querySelector('#logout').onclick = async () => { try { await api('/api/member/logout', 'POST', {}); } catch { /* already signed out */ } location.href = '/account'; };
    document.querySelector('#delete-account').onclick = async () => {
      if (!confirm('ลบบัญชีนี้ถาวร? ข้อมูลสมาชิกของคุณจะถูกลบและกู้คืนไม่ได้')) return;
      try { await api('/api/member/account', 'DELETE', { confirm: true }); location.href = '/account'; } catch (e) { showError(e.message); }
    };
    const pw = document.querySelector('#pw-form');
    if (pw) pw.onsubmit = async e => {
      e.preventDefault(); const box = document.querySelector('#pw-msg'), f = new FormData(pw);
      try { await api('/api/member/password', 'POST', { current: f.get('current'), password: f.get('password') }); pw.reset(); box.hidden = false; box.className = 'notice success'; box.textContent = 'เปลี่ยนรหัสผ่านแล้ว'; }
      catch (err) { box.hidden = false; box.className = 'notice error'; box.textContent = err.message; }
    };
    const msg = document.querySelector('#profile-msg');
    MemberForm.bind(document.querySelector('#member-form'), {
      register: false,
      onSubmit: async values => {
        await api('/api/member/profile', 'PUT', values);
        msg.hidden = false; msg.className = 'notice success'; msg.textContent = 'บันทึกข้อมูลแล้ว';
      }
    });
  }

  async function load() {
    try {
      const reason = params.get('login');
      if (reason && loginMessages[reason]) showError(loginMessages[reason]);
      const me = await (await fetch('/api/member/me', { headers: { 'X-Requested-With': 'BBWeb' } })).json();
      if (me.member) { if (reason === 'unavailable' || reason === 'failed') showError(''); return await memberView(me); }
      if (me.enabled) return location.replace('/login?next=' + encodeURIComponent('/account'));
      loginView(false);
    } catch (e) { view.innerHTML = ''; showError('โหลดข้อมูลบัญชีไม่สำเร็จ กรุณาลองอีกครั้ง'); }
  }
  load();
})();
