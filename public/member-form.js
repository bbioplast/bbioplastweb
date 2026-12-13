// Shared member information form (first-time registration and "my account").
// Validation here mirrors cleanMemberInput() in member-auth.js; the server re-checks everything.
const MemberForm = (() => {
  const text = (v) => String(v ?? '').trim();
  const digits = (v) => text(v).replace(/\D/g, '');

  function problems(v, { register }) {
    const out = {};
    if (!text(v.name)) out.name = 'กรุณากรอกชื่อ-นามสกุล';
    if (!text(v.phone)) out.phone = 'กรุณากรอกโทรศัพท์ติดต่อ';
    else if (!/^[0-9+\-()#\s.,\/]+$/.test(text(v.phone)) || digits(v.phone).length < 8) out.phone = 'เบอร์โทรศัพท์ต้องมีอย่างน้อย 8 หลัก ใช้ได้เฉพาะตัวเลขและเครื่องหมาย + - ( ) .';
    if (v.account_type === 'corporate' && !text(v.company)) out.company = 'กรุณากรอกชื่อบริษัท / องค์กร (ไทย)';
    if (v.account_type === 'corporate' && text(v.tax_id) && !/^\d{13}$/.test(text(v.tax_id).replace(/[\s-]/g, ''))) out.tax_id = 'เลขประจำตัวผู้เสียภาษีต้องเป็นตัวเลข 13 หลัก';
    if (!text(v.address)) out.address = 'กรุณากรอกที่อยู่สำหรับใบเสนอราคา / จัดส่ง';
    else if (text(v.address).length < 10) out.address = 'ที่อยู่สั้นเกินไป กรุณากรอกให้ครบถ้วน (บ้านเลขที่ ถนน ตำบล อำเภอ จังหวัด รหัสไปรษณีย์)';
    if (register && !v.accept) out.accept = 'กรุณายอมรับนโยบายความเป็นส่วนตัวก่อนลงทะเบียน';
    return out;
  }

  const row = (name, label, control, { required, hint } = {}) => `<div class="form-row" data-row="${name}"><div class="form-label"><label for="mf-${name}">${label}${required ? ' <b class="req" aria-hidden="true">*</b>' : ''}</label></div><div class="form-control">${control}${hint ? `<p class="form-hint">${hint}</p>` : ''}<p class="field-error" id="mf-err-${name}" hidden></p></div></div>`;
  const input = (name, value, attrs = '') => `<input id="mf-${name}" name="${name}" value="${escape(value)}" ${attrs}>`;

  function html(m, { register = false, submitLabel = 'บันทึกข้อมูล' } = {}) {
    const corporate = m.account_type !== 'individual';
    return `<form id="member-form" class="member-form" novalidate>
<div id="form-errors" class="error-panel" role="alert" tabindex="-1" hidden></div>
<section class="form-section"><h2>ข้อมูลการลงทะเบียน</h2>
${row('email', 'อีเมล (จากบัญชี Google)', `<div class="readonly-field">${escape(m.email)}</div>`, { hint: 'ใช้อีเมลนี้เข้าสู่ระบบ เปลี่ยนไม่ได้' })}
</section>
<section class="form-section"><h2>ข้อมูลผู้ใช้</h2>
${row('name', 'ชื่อ-นามสกุล', input('name', m.name, 'maxlength="120" autocomplete="name" placeholder="เช่น สมชาย ใจดี"'), { required: true })}
${row('phone', 'โทรศัพท์ติดต่อ', input('phone', m.phone, 'type="tel" maxlength="40" autocomplete="tel" placeholder="เช่น 081-234-5678"'), { required: true })}
</section>
<section class="form-section"><h2>ประเภทผู้สั่งซื้อ</h2>
<div class="form-row" data-row="account_type"><div class="form-label"><span>สั่งซื้อในนาม</span></div><div class="form-control"><div class="radio-group" role="radiogroup" aria-label="ประเภทผู้สั่งซื้อ"><label><input type="radio" name="account_type" value="corporate" ${corporate ? 'checked' : ''}> บริษัท / องค์กร</label><label><input type="radio" name="account_type" value="individual" ${corporate ? '' : 'checked'}> บุคคลทั่วไป</label></div></div></div>
<div id="corporate-fields" ${corporate ? '' : 'hidden'}>
${row('company', 'ชื่อบริษัท / องค์กร (ไทย)', input('company', m.company, 'maxlength="160" autocomplete="organization" placeholder="เช่น บริษัท ตัวอย่าง จำกัด"'), { required: true })}
${row('company_en', 'ชื่อบริษัท / องค์กร (อังกฤษ)', input('company_en', m.company_en, 'maxlength="160" placeholder="เช่น Example Co., Ltd."'))}
${row('tax_id', 'เลขประจำตัวผู้เสียภาษี', input('tax_id', m.tax_id, 'inputmode="numeric" maxlength="20" placeholder="13 หลัก"'), { hint: 'ไม่บังคับ ใช้สำหรับออกใบเสนอราคาและใบกำกับภาษี' })}
</div>
</section>
<section class="form-section"><h2>ที่อยู่สำหรับใบเสนอราคา / จัดส่ง</h2>
${row('address', 'ที่อยู่', `<textarea id="mf-address" name="address" rows="4" maxlength="1200" autocomplete="street-address" placeholder="บ้านเลขที่ ถนน ตำบล/แขวง อำเภอ/เขต จังหวัด รหัสไปรษณีย์">${escape(m.address)}</textarea>`, { required: true, hint: 'ระบบจะบันทึกไว้และกรอกให้อัตโนมัติทุกครั้งที่ขอใบเสนอราคา แก้ไขได้ที่หน้า "บัญชีของฉัน"' })}
</section>
${register ? `<section class="form-section consent" data-row="accept"><label class="consent-label"><input type="checkbox" id="mf-accept" name="accept" ${m.accept ? 'checked' : ''}> <span>ข้าพเจ้ายอมรับ<a href="/privacy" target="_blank" rel="noopener">นโยบายความเป็นส่วนตัว</a> และยินยอมให้ บี แอนด์ บี ไบโอพลาสเทค เก็บและใช้ข้อมูลข้างต้นเพื่อจัดทำใบเสนอราคาและติดต่อกลับ</span></label><p class="field-error" id="mf-err-accept" hidden></p></section>` : ''}
<button type="submit" class="btn form-submit">${escape(submitLabel)}</button>
</form>`;
  }

  const values = (form) => ({
    name: form.elements.name.value, phone: form.elements.phone.value,
    account_type: form.elements.account_type.value || 'corporate',
    company: form.elements.company.value, company_en: form.elements.company_en.value, tax_id: form.elements.tax_id.value,
    address: form.elements.address.value, accept: form.elements.accept ? form.elements.accept.checked : true
  });

  function bind(form, { register = false, onSubmit }) {
    const panel = form.querySelector('#form-errors'), corporate = form.querySelector('#corporate-fields');
    const rowOf = name => form.querySelector(`[data-row="${name}"]`);
    const labelOf = name => (rowOf(name).querySelector('.form-label label, .form-label span, .consent-label span') || {}).textContent?.replace('*', '').trim() || name;
    const mark = (name, message) => {
      const r = rowOf(name), note = form.querySelector('#mf-err-' + name), field = form.elements[name];
      if (!r || !note) return;
      r.classList.toggle('field-invalid', !!message);
      note.hidden = !message; note.textContent = message || '';
      if (field && field.setAttribute) { field.setAttribute('aria-invalid', message ? 'true' : 'false'); if (message) field.setAttribute('aria-describedby', note.id); }
    };
    const show = (list) => {
      const entries = Object.entries(list);
      panel.hidden = !entries.length;
      if (!entries.length) return;
      panel.innerHTML = `<strong>ข้อมูลไม่ถูกต้อง</strong><p>กรุณาตรวจสอบช่องที่มีกรอบสีแดง (${entries.length} รายการ)</p><ul>${entries.map(([n, msg]) => `<li>${escape(msg)}</li>`).join('')}</ul>`;
    };
    const check = () => { const v = values(form), found = problems(v, { register }); for (const name of ['name', 'phone', 'company', 'tax_id', 'address', 'accept']) mark(name, found[name]); show(found); return found; };
    const recheckInvalid = (e) => {
      const name = e.target.name; if (!name) return;
      if (name === 'account_type') { corporate.hidden = e.target.value === 'individual'; if (!panel.hidden) check(); return; }
      if (!rowOf(name) || !rowOf(name).classList.contains('field-invalid')) return;
      const found = problems(values(form), { register });
      mark(name, found[name]);
      const remaining = Object.keys(found).filter(n => rowOf(n) && rowOf(n).classList.contains('field-invalid'));
      if (!remaining.length) panel.hidden = true; else show(Object.fromEntries(remaining.map(n => [n, found[n]])));
    };
    form.addEventListener('input', recheckInvalid); form.addEventListener('change', recheckInvalid);
    form.addEventListener('focusout', e => { const n = e.target.name; if (n && n !== 'account_type' && rowOf(n) && (e.target.value || rowOf(n).classList.contains('field-invalid'))) recheckInvalid(e); });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const found = check(), first = Object.keys(found)[0];
      if (first) { panel.scrollIntoView({ behavior: 'smooth', block: 'start' }); panel.focus({ preventScroll: true }); return; }
      const button = form.querySelector('[type=submit]'); button.disabled = true;
      try { await onSubmit(values(form)); }
      catch (error) { panel.hidden = false; panel.innerHTML = `<strong>ข้อมูลไม่ถูกต้อง</strong><p>${escape(error.message || 'บันทึกไม่สำเร็จ')}</p>`; panel.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      finally { button.disabled = false; }
    });
  }
  return { html, bind, problems };
})();
