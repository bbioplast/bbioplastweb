'use strict';
// Builds the printable price quotation (ใบเสนอราคา) PDF, laid out like the company's Excel quotation template.
const path = require('node:path');
const PDFDocument = require('pdfkit');

const FONT = path.join(__dirname, 'fonts/Sarabun-Regular.ttf');
const BOLD = path.join(__dirname, 'fonts/Sarabun-Bold.ttf');
const LOGO = path.join(__dirname, 'assets/quote/logo.png');
const QR = path.join(__dirname, 'assets/quote/line-qr.png');
const NAVY = '#003876', DEEP = '#052657', MUTED = '#496489', BLUE = '#006ce5', PALE = '#f1f7ff', LINE = '#d3e1f1';
const baht = cents => (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const shortDate = value => {
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return '-';
  const p = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Bangkok' }).format(d);
  return p;
};
const DEFAULT_TERMS = [
  ['กำหนดยืนยันราคา 15 วัน', 'Price valid for 15 days'],
  ['จัดส่งสินค้าหลังได้รับ P/O 2-3 วัน', 'Delivery after receipt of order 2-3 days'],
  ['เครดิต 30 วัน', '30 days credit']
];

// quote: { id|ref, customer, company, email, phone, fax?, address, items:[{name,sku,qty,unit?,unitPrice,remark?,imageBuffer?}], shipping,
//          valid_until, updated_at, admin_note, vatRate? (0.07), signer? {name,title}, terms? [[th,en]] }
function quotePdf(quote, site = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: 'ใบเสนอราคา ' + (quote.ref || quote.id), Author: site.company || 'B&B Bioplast Tech' } });
    const chunks = [];
    doc.on('data', c => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    doc.registerFont('r', FONT); doc.registerFont('b', BOLD);
    const L = 36, R = 559, W = R - L, bottom = 800;
    const vatRate = Number(quote.vatRate) || 0;
    // A request the team has not priced yet prints on the same template with the money left blank.
    const priced = quote.items.every(i => i.unitPrice !== null && i.unitPrice !== undefined);
    const signer = priced ? quote.signer : undefined;
    const money = cents => priced ? baht(cents) : '-';
    const hasImages = quote.items.some(i => i.imageBuffer);
    const txt = (s, x, y, o = {}) => doc.text(s, x, y, { lineBreak: o.width !== undefined, ...o });

    // ---- letterhead
    { let logo = LOGO; if (site.logoPath) logo = site.logoPath; try { doc.image(logo, L, 30, { fit: [96, 60] }); } catch { doc.image(LOGO, L, 30, { width: 96 }); } }
    doc.font('b').fontSize(14).fillColor(NAVY); txt('ห้างหุ้นส่วนจำกัด บี แอนด์ บี ไบโอพลาสเทค', 150, 28, { width: 330 });
    doc.font('b').fontSize(9).fillColor(DEEP); txt('B & B BIO PLAST TECH LIMITED PARTNERSHIP', 150, 47, { width: 330 });
    doc.font('r').fontSize(9).fillColor(MUTED);
    const contact = [site.address && site.address.replace(/\s*\n\s*/g, ' '), [site.phone && 'TEL.' + site.phone, site.mobile && 'MOBILE ' + site.mobile].filter(Boolean).join('   '), [site.email && 'E-mail: ' + site.email, 'www.bbioplast.com'].filter(Boolean).join('  /  ')].filter(Boolean);
    txt(contact.join('\n'), 150, 60, { width: 330, lineGap: 1 });
    doc.image(QR, R - 62, 24, { width: 62 });
    doc.font('r').fontSize(7).fillColor(MUTED); txt('LINE ID:', R - 62, 88, { width: 62, align: 'center' });

    // ---- title band
    let y = 106;
    doc.rect(L, y, W, 26).fill(NAVY);
    doc.font('b').fontSize(17).fillColor('#fff'); txt(priced ? 'ใบเสนอราคา' : 'ใบเสนอราคา (รอเสนอราคา)', L + 8, y + 1);
    doc.font('b').fontSize(13); txt('QUOTATION', R - 148, y + 5, { width: 140, align: 'right' });
    y += 26;

    // ---- customer / reference box
    const to = quote.company || quote.customer;
    const attn = quote.company ? quote.customer : '';
    const left = [['TO', to, true], ['', quote.address || '', false], ['Tel', [quote.phone, quote.fax && 'Fax: ' + quote.fax].filter(Boolean).join('      '), false], ['E-mail', quote.email, false], ['ATTN', attn, true]];
    const right = [['REF', quote.ref || quote.id, true], ['DATE', shortDate(quote.updated_at), true], ['FROM', signer?.name || '', true], ['', signer?.name ? 'ผู้เสนอราคา' : '', false]];
    doc.rect(L, y, W, 84).fill(PALE);
    let ly = y + 7; const lx = L + 8;
    for (const [label, value, strong] of left) {
      if (label === '' && !value) continue;
      doc.font('b').fontSize(7.5).fillColor(NAVY); txt(label, lx, ly + 2, { width: 34 });
      doc.font(strong ? 'b' : 'r').fontSize(strong ? 10 : 9).fillColor(strong ? DEEP : MUTED);
      doc.text(value || '', lx + 38, ly, { width: 262 }); ly = Math.max(ly + 14, doc.y + 2);
    }
    let ry = y + 7; const rx = L + 322;
    for (const [label, value, strong] of right) {
      if (!label && !value) continue;
      doc.font('b').fontSize(7.5).fillColor(NAVY); txt(label, rx, ry + 2, { width: 38 });
      doc.font(strong ? 'b' : 'r').fontSize(strong ? 10 : 8.5).fillColor(strong ? DEEP : MUTED);
      doc.text(value || '', rx + 44, ry, { width: R - rx - 52 }); ry = Math.max(ry + 14, doc.y + 2);
    }
    y += 84 + 10;

    // ---- opening line
    doc.font('b').fontSize(10.5).fillColor(NAVY); txt('ห้างหุ้นส่วนจำกัด บี แอนด์ บี ไบโอพลาสเทค  ขอเสนอราคาสินค้าดังรายการข้างล่างนี้', L, y);
    doc.font('r').fontSize(7).fillColor(MUTED); txt('We are pleased to submit you our quotations and services after sales as described below. Kindly note our terms and conditions as stated.', L, y + 14);
    y += 28;

    // ---- items table
    const c = hasImages
      ? { no: [L, 32], pic: [L + 32, 62], name: [L + 94, 175], qty: [L + 269, 42], unit: [L + 311, 38], price: [L + 349, 62], amt: [L + 411, 62], rem: [L + 473, W - 473] }
      : { no: [L, 32], name: [L + 32, 237], qty: [L + 269, 42], unit: [L + 311, 38], price: [L + 349, 62], amt: [L + 411, 62], rem: [L + 473, W - 473] };
    const head = () => {
      doc.rect(L, y, W, 28).fill(NAVY);
      const cell = (key, th, en, align) => { const [x, w] = c[key]; doc.font('b').fontSize(9).fillColor('#fff'); txt(th, x + 3, y + 4, { width: w - 6, align }); doc.font('r').fontSize(6.5).fillColor('#c6d9ee'); txt(en, x + 3, y + 17, { width: w - 6, align }); };
      cell('no', 'ลำดับ', '', 'center'); if (c.pic) cell('pic', 'รูปสินค้า', 'Picture', 'center');
      cell('name', 'รายการ', '', 'left'); cell('qty', 'จำนวน', "Q'ty", 'center'); cell('unit', 'หน่วย', 'Unit', 'center');
      cell('price', 'ราคา/หน่วย', 'Price/Unit', 'right'); cell('amt', 'ราคารวม', 'Amount', 'right'); cell('rem', 'หมายเหตุ', 'Remark', 'center');
      y += 28;
    };
    head();
    quote.items.forEach((item, n) => {
      const rowH = Math.max(hasImages ? 50 : 26, (() => { doc.font('b').fontSize(10); return doc.heightOfString(item.name, { width: c.name[1] - 8 }) + (item.sku ? 11 : 0) + 12; })());
      if (y + rowH > bottom - 190) { doc.addPage(); y = 36; head(); }
      const mid = y + rowH / 2;
      doc.font('r').fontSize(9.5).fillColor(MUTED); txt(String(n + 1), c.no[0], mid - 6, { width: c.no[1], align: 'center' });
      if (c.pic && item.imageBuffer) { try { doc.image(item.imageBuffer, c.pic[0] + 4, y + 4, { fit: [c.pic[1] - 8, rowH - 8], align: 'center', valign: 'center' }); } catch { /* unreadable picture: leave blank */ } }
      doc.font('b').fontSize(10).fillColor(DEEP);
      const nameH = doc.heightOfString(item.name, { width: c.name[1] - 8 }), blockH = nameH + (item.sku ? 11 : 0);
      doc.text(item.name, c.name[0] + 3, y + (rowH - blockH) / 2, { width: c.name[1] - 8 });
      if (item.sku) { doc.font('r').fontSize(7.5).fillColor(MUTED); doc.text(item.sku, c.name[0] + 3, doc.y, { width: c.name[1] - 8 }); }
      doc.font('r').fontSize(10).fillColor(DEEP);
      txt(String(item.qty), c.qty[0], mid - 6, { width: c.qty[1], align: 'center' });
      txt(item.unit || 'ชิ้น', c.unit[0], mid - 6, { width: c.unit[1], align: 'center' });
      txt(money(item.unitPrice), c.price[0], mid - 6, { width: c.price[1] - 4, align: 'right' });
      doc.font('b'); txt(money(item.qty * item.unitPrice), c.amt[0], mid - 6, { width: c.amt[1] - 4, align: 'right' });
      if (item.remark) { doc.font('r').fontSize(8).fillColor(MUTED); doc.text(item.remark, c.rem[0] + 3, y + 5, { width: c.rem[1] - 6 }); }
      y += rowH; doc.moveTo(L, y).lineTo(R, y).lineWidth(0.5).strokeColor(LINE).stroke();
    });

    // ---- totals
    const subtotal = quote.items.reduce((s, i) => s + i.qty * i.unitPrice, 0) + (quote.shipping || 0);
    const vat = Math.round(subtotal * vatRate);
    const rows = [['รวม', subtotal]];
    if (quote.shipping) rows[0] = ['รวม (รวมค่าจัดส่ง ' + baht(quote.shipping) + ')', subtotal];
    rows.push(['ราคารวม / Total', subtotal]);
    if (vatRate) rows.push([`ภาษีมูลค่าเพิ่ม / Vat ${+(vatRate * 100).toFixed(2)} %`, vat]);
    y += 14;
    if (y + rows.length * 20 + 30 + 110 > 842) { doc.addPage(); y = 36; }
    const tx = L + 220;
    for (const [label, value] of rows) {
      doc.font('r').fontSize(10).fillColor(MUTED); txt(label, tx + 8, y + 4, { width: 190 });
      doc.font('b').fillColor(DEEP); txt(money(value), tx + 200, y + 4, { width: R - tx - 208, align: 'right' });
      y += 20; doc.moveTo(tx, y).lineTo(R, y).lineWidth(0.5).strokeColor(LINE).stroke();
    }
    doc.rect(tx, y, R - tx, 28).fill(NAVY);
    doc.font('b').fontSize(12).fillColor('#fff'); txt('ราคารวมสุทธิ / Amount', tx + 8, y + 6, { width: 190 });
    txt(priced ? baht(subtotal + vat) : 'รอเสนอราคา', tx + 200, y + 6, { width: R - tx - 208, align: 'right' });
    y += 28 + 16;

    // ---- remarks + signature
    doc.moveTo(L, y).lineTo(R, y).lineWidth(1.5).strokeColor(BLUE).stroke(); y += 8;
    doc.font('b').fontSize(10).fillColor(NAVY); txt('หมายเหตุ', L, y); y += 15;
    const terms = quote.terms || DEFAULT_TERMS, top = y;
    terms.forEach(([th, en], n) => {
      doc.font('r').fontSize(9.5).fillColor(DEEP); txt(`${n + 1}. ${th}`, L + 4, y, { width: 330 }); y += 13;
      if (en) { doc.fontSize(7).fillColor(MUTED); txt(en, L + 14, y, { width: 320 }); y += 10; }
    });
    if (quote.admin_note) { doc.font('r').fontSize(9.5).fillColor(DEEP); doc.text(`${terms.length + 1}. ${quote.admin_note}`, L + 4, y + 2, { width: 330 }); y = doc.y + 2; }
    doc.font('r').fontSize(9.5).fillColor(DEEP); txt('ขอแสดงความนับถือ', L + 360, top + 4, { width: 163, align: 'center' });
    doc.font('b').fontSize(10); txt(`......${signer?.name || '..............................'}......`, L + 360, top + 50, { width: 163, align: 'center' });
    doc.font('r').fontSize(7.5).fillColor(MUTED); txt(signer?.title || '', L + 360, top + 63, { width: 163, align: 'center' });
    y = Math.max(y, top + 80) + 10;
    doc.font('b').fontSize(10).fillColor(NAVY); txt('ทางบริษัทหวังเป็นอย่างยิ่งว่าจะได้รับการพิจารณาจากท่านในเร็ววันนี้', L, y);
    doc.end();
  });
}
module.exports = { quotePdf };
