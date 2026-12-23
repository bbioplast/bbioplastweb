'use strict';
// Transactional e-mail through an HTTPS API (Resend). Railway's Free / Trial / Hobby plans block outbound SMTP,
// so an API provider is used. Enabled only when RESEND_API_KEY and MAIL_FROM are set (e.g. "B&B Bioplast Tech <noreply@bbioplast.com>").
module.exports = function createMailer(env = process.env, fetchImpl = (...args) => fetch(...args)) {
  const key = String(env.RESEND_API_KEY || '').trim();
  const from = String(env.MAIL_FROM || '').trim();
  const replyTo = String(env.MAIL_REPLY_TO || '').trim();
  const enabled = !!(key && from);

  async function send({ to, subject, text, html, attachments }) {
    if (!enabled) throw Error('mailer is not configured');
    const response = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text, html, ...(attachments?.length ? { attachments: attachments.map(a => ({ filename: a.filename, content: Buffer.from(a.content).toString('base64') })) } : {}), ...(replyTo ? { reply_to: replyTo } : {}) }),
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) {
      let detail = '';
      try { const data = await response.json(); detail = String(data.message || data.error || '').slice(0, 160); } catch { /* not JSON */ }
      throw Error('mail provider HTTP ' + response.status + (detail ? ': ' + detail : ''));
    }
  }
  return { enabled, send };
};
