(async () => {
  const view = document.querySelector('#register-view'), steps = document.querySelector('#register-steps');
  const raw = new URLSearchParams(location.search).get('next');
  const next = raw && /^\/(?!\/)[A-Za-z0-9\-._~\/?=&%#]{0,300}$/.test(raw) ? raw : '/account';
  try {
    const me = await (await fetch('/api/member/me', { headers: { 'X-Requested-With': 'BBWeb' } })).json();
    if (!me.enabled) return location.replace('/account');
    if (!me.member) return location.replace('/account?next=' + encodeURIComponent('/register?next=' + encodeURIComponent(next)));
    if (me.member.registered) return location.replace(next);
    csrf = me.csrf;
    view.innerHTML = `<p class="muted">ยินดีต้อนรับ ${escape(me.member.name)} กรอกข้อมูลครั้งเดียว ครั้งต่อไประบบจะกรอกให้อัตโนมัติ</p>` + MemberForm.html(me.member, { register: true, submitLabel: 'ลงทะเบียน' });
    MemberForm.bind(view.querySelector('#member-form'), {
      register: true,
      onSubmit: async values => {
        await api('/api/member/register', 'POST', { ...values, accept: true });
        steps.innerHTML = '<li class="done">01 เข้าสู่ระบบด้วย Google</li><li class="done">02 กรอกข้อมูลสมาชิก</li><li class="done active" aria-current="step">03 ลงทะเบียนเสร็จสิ้น</li>';
        view.innerHTML = `<section class="card register-done"><p class="notice success">ลงทะเบียนเรียบร้อยแล้ว</p><h2>ยินดีต้อนรับ</h2><p class="muted">ข้อมูลของคุณถูกบันทึกแล้ว ตอนนี้ส่งคำขอใบเสนอราคาได้ทันที และแก้ไขข้อมูลได้ที่หน้า "บัญชีของฉัน"</p><a class="btn" href="${escape(next)}">${next === '/account' ? 'ไปที่บัญชีของฉัน' : 'ดำเนินการต่อ'} →</a></section>`;
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  } catch (error) {
    view.innerHTML = '<div class="notice error">โหลดหน้าลงทะเบียนไม่สำเร็จ กรุณาลองอีกครั้ง</div>';
  }
})();
