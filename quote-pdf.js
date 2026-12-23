'use strict';
// Builds the printable price quotation (ใบเสนอราคา) PDF for a quote that the admin has priced.
const path = require('node:path');
const PDFDocument = require('pdfkit');

const FONT = path.join(__dirname, 'fonts/Sarabun-Regular.ttf');
const BOLD = path.join(__dirname, 'fonts/Sarabun-Bold.ttf');
const baht = cents => (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const thaiDate = value => {
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' }) : '-';
};

function quotePdf(quote, site = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: 'ใบเสนอราคา ' + quote.id, Author: site.company || 'B&B Bioplast Tech' } });
    const chunks = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.registerFont('r', FONT);
    doc.registerFont('b', BOLD);

    const left = 40, right = 555, width = right - left;
    const blue = '#0b4fa8', ink = '#14243b', muted = '#5b6b80', line = '#d5deea';

    doc.font('b').fontSize(16).fillColor(blue).text(site.company || 'B&B Bioplast Tech', left, 40, { width: 330 });
    doc.font('r').fontSize(9.5).fillColor(muted).text([site.address, [site.phone && 'โทร ' + site.phone, site.mobile].filter(Boolean).join(' / '), site.email].filter(Boolean).join('\n'), left, doc.y + 2, { width: 330 });
    const headerBottom = doc.y;
    doc.font('b').fontSize(22).fillColor(ink).text('ใบเสนอราคา', 380, 40, { width: right - 380, align: 'right' });
    doc.font('r').fontSize(10).fillColor(muted).text('QUOTATION', 380, doc.y - 2, { width: right - 380, align: 'right' });
    doc.fontSize(10).fillColor(ink)
      .text('เลขที่ ' + quote.id, 380, doc.y + 6, { width: right - 380, align: 'right' })
      .text('วันที่ ' + thaiDate(quote.updated_at), 380, doc.y, { width: right - 380, align: 'right' })
      .text('ราคามีผลถึง ' + thaiDate(quote.valid_until), 380, doc.y, { width: right - 380, align: 'right' });

    let y = Math.max(headerBottom, doc.y) + 14;
    doc.moveTo(left, y).lineTo(right, y).lineWidth(1.5).strokeColor(blue).stroke();
    y += 12;

    doc.font('b').fontSize(10).fillColor(muted).text('เสนอราคาให้', left, y);
    doc.font('b').fontSize(11.5).fillColor(ink).text(quote.customer, left, doc.y + 2, { width: 250 });
    doc.font('r').fontSize(10).fillColor(ink).text([quote.company, quote.email, quote.phone].filter(Boolean).join('\n'), left, doc.y, { width: 250 });
    const leftEnd = doc.y;
    doc.font('b').fontSize(10).fillColor(muted).text('ที่อยู่จัดส่ง', 320, y);
    doc.font('r').fontSize(10).fillColor(ink).text(quote.address || '-', 320, doc.y + 2, { width: right - 320 });
    y = Math.max(leftEnd, doc.y) + 16;

    const col = { no: left, name: left + 28, qty: 345, price: 400, total: 480 };
    const head = () => {
      doc.rect(left, y, width, 22).fill('#eef4fb');
      doc.font('b').fontSize(10).fillColor(ink);
      doc.text('#', col.no + 6, y + 5, { width: 20 });
      doc.text('รายการสินค้า', col.name, y + 5, { width: 300 });
      doc.text('จำนวน', col.qty, y + 5, { width: 50, align: 'right' });
      doc.text('ราคา/หน่วย', col.price, y + 5, { width: 70, align: 'right' });
      doc.text('รวม (บาท)', col.total, y + 5, { width: right - col.total - 4, align: 'right' });
      y += 26;
    };
    head();
    quote.items.forEach((item, n) => {
      const detail = [item.sku, item.category].filter(Boolean).join(' · ');
      doc.font('b').fontSize(10);
      const nameHeight = doc.heightOfString(item.name, { width: 305 });
      doc.font('r').fontSize(8.5);
      const rowHeight = nameHeight + (detail ? doc.heightOfString(detail, { width: 305 }) : 0) + 12;
      if (y + rowHeight > 760) { doc.addPage(); y = 40; head(); }
      doc.font('r').fontSize(10).fillColor(ink).text(String(n + 1), col.no + 6, y + 2, { width: 20 });
      doc.font('b').fontSize(10).fillColor(ink).text(item.name, col.name, y + 2, { width: 305 });
      if (detail) doc.font('r').fontSize(8.5).fillColor(muted).text(detail, col.name, doc.y, { width: 305 });
      doc.font('r').fontSize(10).fillColor(ink);
      doc.text(String(item.qty), col.qty, y + 2, { width: 50, align: 'right' });
      doc.text(baht(item.unitPrice), col.price, y + 2, { width: 70, align: 'right' });
      doc.text(baht(item.qty * item.unitPrice), col.total, y + 2, { width: right - col.total - 4, align: 'right' });
      y += rowHeight;
      doc.moveTo(left, y - 4).lineTo(right, y - 4).lineWidth(0.5).strokeColor(line).stroke();
    });

    const subtotal = quote.items.reduce((sum, i) => sum + i.qty * i.unitPrice, 0);
    if (y > 690) { doc.addPage(); y = 40; }
    y += 6;
    const totals = [['รวมค่าสินค้า', subtotal], ['ค่าจัดส่ง', quote.shipping]];
    for (const [label, value] of totals) {
      doc.font('r').fontSize(10.5).fillColor(muted).text(label, 340, y, { width: 130, align: 'right' });
      doc.fillColor(ink).text(baht(value), col.total, y, { width: right - col.total - 4, align: 'right' });
      y += 18;
    }
    doc.rect(340, y, right - 340, 28).fill(blue);
    doc.font('b').fontSize(12).fillColor('#ffffff').text('ยอดรวมทั้งสิ้น (บาท)', 348, y + 7, { width: 130 });
    doc.text(baht(subtotal + quote.shipping), col.total, y + 7, { width: right - col.total - 4, align: 'right' });
    y += 44;

    if (quote.admin_note) {
      if (y > 700) { doc.addPage(); y = 40; }
      doc.font('b').fontSize(10.5).fillColor(ink).text('เงื่อนไข / รายละเอียดการชำระเงิน', left, y);
      doc.font('r').fontSize(10).fillColor(ink).text(quote.admin_note, left, doc.y + 2, { width });
    }
    doc.font('r').fontSize(9).fillColor(muted).text('เอกสารนี้ออกโดยระบบอัตโนมัติ ราคานี้ใช้ได้ถึงวันที่ที่ระบุข้างต้น หากมีข้อสงสัยกรุณาติดต่อทีมงาน' + (site.line ? ' · LINE: ' + site.line : ''), left, 790, { width, align: 'center', lineBreak: false });
    doc.end();
  });
}
module.exports = { quotePdf };
