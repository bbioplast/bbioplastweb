const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('the step indicator is on both the cart and the contact/sent pages', () => {
  const cart = read('public/quotation-cart.html'), shop = read('public/shop.html'), js = read('public/shop.js');
  for (const html of [cart, shop]) for (const label of ['01 ตรวจสอบรายการ', '02 ข้อมูลติดต่อ', '03 ส่งคำขอใบเสนอราคา']) assert.ok(html.includes(label), label);
  assert.ok(shop.includes('id="quote-steps"'));
  assert.ok(js.includes('setSteps(2)') && js.includes('setSteps(3)'));
  assert.ok(shop.includes('href="/quotation-cart">01 ตรวจสอบรายการ'));
});

test('the contact form reports missing or invalid fields with red frames and messages', () => {
  const js = read('public/shop.js'), css = read('public/quotation-cart.css'), shop = read('public/shop.html');
  assert.match(shop, /<form id="quote-form" novalidate>/);
  for (const needle of ['validateQuoteForm', 'field-invalid', "'กรุณากรอก'", 'รูปแบบอีเมลไม่ถูกต้อง', 'เบอร์โทรศัพท์ต้องมีอย่างน้อย 8 หลัก', 'aria-invalid']) assert.ok(js.includes(needle), needle);
  assert.ok(js.includes('if(!validateQuoteForm(e.target))return;'), 'validation runs before the request is sent');
  assert.match(css, /\.field-invalid input,\.field-invalid textarea\{border:2px solid #d92d20/);
  assert.ok(/\.field-error\{[^}]*color:#b42318/.test(css));
});
