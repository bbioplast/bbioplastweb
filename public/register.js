(async () => {
  const view = document.querySelector('#register-view'), steps = document.querySelector('#register-steps');
  const raw = new URLSearchParams(location.search).get('next');
  const next = raw && /^\/(?!\/)[A-Za-z0-9\-._~\/?=&%#]{0,300}$/.test(raw) ? raw : '/account';
  const labels = ['เข้าสู่ระบบ', 'กรอกข้อมูลสมาชิก', 'ตรวจสอบข้อมูล', 'ลงทะเบียนเสร็จสิ้น'];
  const setStep = n => { steps.innerHTML = labels.map((t, i) => `<li${i + 1 < n || (n === 4 && i === 3) ? ' class="done' + (i + 1 === n ? ' active' : '') + '"' : i + 1 === n ? ' class="active"' : ''}${i + 1 === n ? ' aria-current="step"' : ''}>0${i + 1} ${t}</li>`).join(''); };
  let me, draft = null;

  const showForm = () => {
    setStep(2);
    const base = draft ? { ...me.member, ...draft } : me.member;
    view.innerHTML = `<p class="muted">ยินดีต้อนรับ ${escape(me.member.name)} กรอกข้อมูลครั้งเดียว ครั้งต่อไประบบจะกรอกให้อัตโนมัติ</p>` + MemberForm.html(base, { register: true, submitLabel: 'ถัดไป: ตรวจสอบข้อมูล →' });
    MemberForm.bind(view.querySelector('#member-form'), { register: true, onSubmit: async values => { draft = values; goConfirm(true); } });
  };

  const summaryRow = (label, value) => `<div class="form-row"><div class="form-label"><span>${label}</span></div><div class="form-control"><div class="review-value">${value}</div></div></div>`;
  const showConfirm = () => {
    setStep(3);
    const d = draft, corporate = d.account_type === 'corporate';
    view.innerHTML = `<p class="muted">ตรวจสอบข้อมูลของคุณให้ถูกต้องก่อนยืนยัน ถ้าต้องการแก้ไขกด "แก้ไขข้อมูล"</p><div id="form-errors" class="error-panel" role="alert" tabindex="-1" hidden></div><section class="form-section review"><h2>ข้อมูลการลงทะเบียน</h2>${summaryRow('อีเมล (Google)', escape(me.member.email))}</section><section class="form-section review"><h2>ข้อมูลผู้ใช้</h2>${summaryRow('ชื่อ-นามสกุล', escape(d.name))}${summaryRow('โทรศัพท์ติดต่อ', escape(d.phone))}</section><section class="form-section review"><h2>ประเภทผู้สั่งซื้อ</h2>${summaryRow('สั่งซื้อในนาม', corporate ? 'บริษัท / องค์กร' : 'บุคคลทั่วไป')}${corporate ? summaryRow('ชื่อบริษัท / องค์กร (ไทย)', escape(d.company)) + (d.company_en.trim() ? summaryRow('ชื่อบริษัท / องค์กร (อังกฤษ)', escape(d.company_en)) : '') + (d.tax_id.trim() ? summaryRow('เลขประจำตัวผู้เสียภาษี', escape(d.tax_id)) : '') : ''}</section><section class="form-section review"><h2>ที่อยู่สำหรับใบเสนอราคา / จัดส่ง</h2>${summaryRow('ที่อยู่', escape(d.address_line))}${summaryRow('ตำบล / อำเภอ / จังหวัด', escape(ThaiAddress.region(d)))}</section><p class="review-consent">✓ ยอมรับ<a href="/privacy" target="_blank" rel="noopener">นโยบายความเป็นส่วนตัว</a>แล้ว</p><div class="review-actions"><button type="button" class="secondary" id="review-back">← แก้ไขข้อมูล</button><button type="button" class="btn form-submit" id="review-confirm">ยืนยันและลงทะเบียน</button></div>`;
    view.querySelector('#review-back').onclick = () => history.back();
    view.querySelector('#review-confirm').onclick = async e => {
      const button = e.currentTarget, panel = view.querySelector('#form-errors');
      button.disabled = true; panel.hidden = true;
      try {
        await api('/api/member/register', 'POST', { ...draft, accept: true });
        setStep(4);
        history.replaceState(null, '', location.pathname + location.search);
        view.innerHTML = `<section class="card register-done"><p class="notice success">ลงทะเบียนเรียบร้อยแล้ว</p><h2>ยินดีต้อนรับ</h2><p class="muted">ข้อมูลของคุณถูกบันทึกแล้ว ตอนนี้ส่งคำขอใบเสนอราคาได้ทันที และแก้ไขข้อมูลได้ที่หน้า <a class="account-link" href="/account">"บัญชีของฉัน"</a></p><a class="btn" href="${next === '/account' ? '/products' : escape(next)}">${next === '/account' ? 'ไปหน้าร้านค้า' : 'ดำเนินการต่อ'} →</a></section>`;
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (error) {
        panel.hidden = false; panel.innerHTML = `<strong>ข้อมูลไม่ถูกต้อง</strong><p>${escape(error.message || 'บันทึกไม่สำเร็จ')}</p><p>กรุณากด "แก้ไขข้อมูล" เพื่อตรวจสอบอีกครั้ง</p>`;
        panel.scrollIntoView({ behavior: 'smooth', block: 'start' }); button.disabled = false;
      }
    };
    window.scrollTo({ top: 0 });
  };

  // The review screen is its own history entry, so the browser Back button returns to the filled-in form.
  const goConfirm = push => { if (push) history.pushState({ step: 'review' }, '', '#review'); showConfirm(); };
  window.addEventListener('popstate', () => { if (location.hash === '#review' && draft) showConfirm(); else showForm(); });

  try {
    me = await (await fetch('/api/member/me', { headers: { 'X-Requested-With': 'BBWeb' } })).json();
    if (!me.enabled) return location.replace('/account');
    if (!me.member) return location.replace('/login?next=' + encodeURIComponent('/register?next=' + encodeURIComponent(next)));
    if (me.member.registered) return location.replace(next);
    csrf = me.csrf;
    if (location.hash === '#review') history.replaceState(null, '', location.pathname + location.search);
    showForm();
  } catch (error) {
    view.innerHTML = '<div class="notice error">โหลดหน้าลงทะเบียนไม่สำเร็จ กรุณาลองอีกครั้ง</div>';
  }
})();
