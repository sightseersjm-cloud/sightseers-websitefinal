const db = require('../_lib/db');
const { requireAdmin, getUser, uid, escapeHtml, requirePerm } = require('../_lib/auth');
const { sendEmail } = require('../_lib/email');

module.exports = async function handler(req, res) {
  try {
    if (req.method === 'OPTIONS') return res.status(200).end();

    if (req.method === 'GET') {
      /* Bank details for the tent rental form. They live in two Vercel settings (TENT_BANK_JMD and TENT_BANK_USD), never in the code. */
      if (req.query && req.query.action === 'tent-bank') {
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).json({ ok: true, jmd: String(process.env.TENT_BANK_JMD || '').replace(/\\n/g, '\n').slice(0, 600), usd: String(process.env.TENT_BANK_USD || '').replace(/\\n/g, '\n').slice(0, 600) });
      }
      const admin = await requirePerm(req, res, 'inbox');
      if (!admin) return;

      const messages = await db.getCollection('contact-messages');
      return res.status(200).json({ ok: true, messages });
    }

    if (req.method === 'POST') {
      const { action } = req.body || {};

      if (action === 'send' || !action) {
        const { name, email, phone, subject, message, attachmentBase64, attachmentName } = req.body || {};
        if (!name || !email || !message) return res.status(400).json({ error: 'Name, email and message required' });

        // Optional single PDF attachment (e.g. a signed agreement). Base64 only,
        // never stored in the database — just forwarded to the notification email.
        let attachments;
        if (typeof attachmentBase64 === 'string' && attachmentBase64.length) {
          if (attachmentBase64.length > 8000000) return res.status(413).json({ error: 'Attachment too large' });
          const safeName = String(attachmentName || 'attachment.pdf').replace(/[^\w.\- ]+/g, '').slice(0, 120) || 'attachment.pdf';
          attachments = [{ filename: safeName, content: attachmentBase64 }];
        }

        const user = getUser(req);
        const msg = {
          id: uid(),
          userId: user ? user.id : null,
          name: name.trim(),
          email: email.trim().toLowerCase(),
          phone: (phone || '').trim(),
          subject: (subject || '').trim(),
          message: message.trim(),
          status: 'new',
          createdAt: new Date().toISOString()
        };

        await db.addToCollection('contact-messages', msg);
        const sent = await sendEmail({
          replyTo: msg.email,
          subject: `New Enquiry from ${escapeHtml(msg.name)}${msg.subject ? ': ' + escapeHtml(msg.subject) : ''}`,
          html: `
            <h2 style="color:#0d5371">New Contact Enquiry: Sight Seers Caribbean</h2>
            <table style="border-collapse:collapse;width:100%;font-family:sans-serif">
              <tr><td style="padding:8px;font-weight:bold;width:130px">Name</td><td style="padding:8px">${escapeHtml(msg.name)}</td></tr>
              <tr style="background:#f5f5f5"><td style="padding:8px;font-weight:bold">Email</td><td style="padding:8px">${escapeHtml(msg.email)}</td></tr>
              ${msg.phone ? `<tr><td style="padding:8px;font-weight:bold">Phone</td><td style="padding:8px">${escapeHtml(msg.phone)}</td></tr>` : ''}
              ${msg.subject ? `<tr style="background:#f5f5f5"><td style="padding:8px;font-weight:bold">Subject</td><td style="padding:8px">${escapeHtml(msg.subject)}</td></tr>` : ''}
              <tr><td style="padding:8px;font-weight:bold;vertical-align:top">Message</td><td style="padding:8px;white-space:pre-wrap">${escapeHtml(msg.message)}</td></tr>
              <tr style="background:#f5f5f5"><td style="padding:8px;font-weight:bold">Received</td><td style="padding:8px">${new Date(msg.createdAt).toLocaleString('en-US',{timeZone:'America/Jamaica'})}</td></tr>
            </table>
            ${attachments ? `<p style="color:#0d5371;font-size:13px;margin-top:16px"><b>A signed PDF is attached to this email.</b></p>` : ''}
            <p style="color:#888;font-size:12px;margin-top:20px">This message was submitted via sightseerscaribbean.com</p>`,
          attachments
        });
        // A tent renter who chose bank transfer gets the account details in their own email as well.
        if (req.body && req.body.tentTransfer === true && /^Tent Rental Agreement/i.test(msg.subject) && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(msg.email)
            && (process.env.TENT_BANK_JMD || process.env.TENT_BANK_USD)) {
          const block = (label, v) => v ? `<div style="margin:0 0 14px;padding:12px 14px;background:#f3f9fc;border-left:4px solid #ef8731"><div style="font:bold 11px sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#ef8731;margin-bottom:4px">${label}</div><div style="white-space:pre-wrap;font:600 14px/1.5 sans-serif;color:#063a63">${escapeHtml(String(v).replace(/\\n/g, '\n'))}</div></div>` : '';
          await sendEmail({
            to: msg.email,
            replyTo: process.env.BUSINESS_EMAIL || undefined,
            subject: 'Your tent rental: how to pay by bank transfer',
            html: `<div style="font-family:sans-serif;color:#12293d;max-width:560px"><p>Dear ${escapeHtml(msg.name)},</p><p>Thank you for signing your tent rental agreement with Sight Seers Caribbean Adventures. You chose to pay by bank transfer, so here are our account details.</p>${block('JMMB account (J$)', process.env.TENT_BANK_JMD)}${block('USD account (US$)', process.env.TENT_BANK_USD)}<p>Please use your name as the payment reference and send us your receipt. The rental fee is paid in full before the equipment is released.</p><p>Kind regards,<br>Sight Seers Caribbean Adventures</p></div>`
          });
        }
        // Forms that must reach the inbox (like the Seven Shores Society application) ask us to confirm the email left.
        // The message is already saved, so the visitor is told to use the email fallback rather than shown a false success.
        if (req.body && req.body.requireEmail === true && !(sent && sent.ok)) {
          return res.status(502).json({ error: 'Saved, but the email could not be sent', saved: true, id: msg.id });
        }
        return res.status(201).json({ ok: true, id: msg.id });
      }

      if (action === 'mark-read') {
        const admin = await requirePerm(req, res, 'inbox');
        if (!admin) return;

        const { id } = req.body;
        if (!id) return res.status(400).json({ error: 'Message ID required' });

        const msg = await db.updateInCollection('contact-messages', id, { status: 'read', readBy: admin.id });
        if (!msg) return res.status(404).json({ error: 'Message not found' });

        return res.status(200).json({ ok: true });
      }

      if (action === 'delete') {
        const admin = await requirePerm(req, res, 'inbox');
        if (!admin) return;

        const { id } = req.body;
        if (!id) return res.status(400).json({ error: 'Message ID required' });

        const removed = await db.removeFromCollection('contact-messages', id);
        if (!removed) return res.status(404).json({ error: 'Message not found' });

        return res.status(200).json({ ok: true });
      }

      return res.status(400).json({ error: 'Invalid action' });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('Contact error:', err && err.message, err && err.stack);
    return res.status(500).json({ error: err && err.message ? err.message : 'Something went wrong. Please try again.' });
  }
};
