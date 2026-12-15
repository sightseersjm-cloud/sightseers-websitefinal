/* The password reset email: Sight Seers look, the code in the body (not the subject), a plain-text copy,
   and a short note on why the email was sent. Tables and inline styles so it renders everywhere. */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function render({ firstName, code, base, minutes }) {
  const site = (base || 'https://www.sightseerscaribbean.com').replace(/\/+$/, '');
  const name = esc(firstName || 'there');
  const mins = minutes || 30;
  const digits = String(code).split('').map(d =>
    `<td align="center" width="46" height="58" bgcolor="#ffffff" style="background:#ffffff;border-radius:10px;font-family:Arial,Helvetica,sans-serif;font-size:30px;font-weight:900;color:#062e4b">${esc(d)}</td><td width="6"></td>`).join('');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>Your Sight Seers sign-in code</title></head>
<body style="margin:0;padding:0;background:#f4f1ea">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">Your 6-digit code is inside. It works for ${mins} minutes.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f4f1ea" style="background:#f4f1ea"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;border-radius:18px;overflow:hidden">
<tr><td align="center" bgcolor="#062e4b" style="background:#062e4b;padding:26px 24px 18px"><img src="${site}/newsletter-logo.png" width="150" alt="Sight Seers Caribbean Adventures" style="display:block;border:0;height:auto;max-width:150px"></td></tr>
<tr><td bgcolor="#062e4b" style="background:#062e4b;padding:6px 32px 30px;font-family:Arial,Helvetica,sans-serif;color:#ffffff">
<p style="margin:0 0 6px;font-size:13px;letter-spacing:2px;font-weight:700;color:#70c257">PASSWORD RESET</p>
<h1 style="margin:0 0 14px;font-family:Arial Black,Arial,Helvetica,sans-serif;font-size:28px;line-height:1.15;color:#ffffff">Hi ${name}, here is your code.</h1>
<p style="margin:0 0 20px;font-size:15px;line-height:1.55;color:#dbe6ee">Enter this 6-digit code on the sign-in page, then choose a new password. It works for <b>${mins} minutes</b>.</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr>${digits}</tr></table>
</td></tr>
<tr><td bgcolor="#ffffff" style="background:#ffffff;padding:26px 32px;font-family:Arial,Helvetica,sans-serif;color:#17323f;font-size:14px;line-height:1.6">
<p style="margin:0 0 14px">You are getting this because someone asked to reset the password for your Sight Seers account. If it was not you, you can ignore this email. Your password stays the same.</p>
<p style="margin:0 0 18px"><a href="${site}/account" style="display:inline-block;background:#ef8731;color:#062e4b;font-weight:800;text-decoration:none;padding:14px 26px;border-radius:999px">Go to sign in</a></p>
<p style="margin:0;font-size:13px;color:#5b6b78">Please never share this code. We will never ask for it by phone or message. Questions? Just reply to this email.</p>
</td></tr>
<tr><td align="center" bgcolor="#f4f1ea" style="background:#f4f1ea;padding:16px 12px;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#5b6b78">Sight Seers Caribbean Adventures · Ocho Rios, Jamaica</td></tr>
</table></td></tr></table></body></html>`;
  const text = `PASSWORD RESET\n\nHi ${firstName || 'there'}, here is your 6-digit code:\n\n${code}\n\nEnter it on the sign-in page, then choose a new password. It works for ${mins} minutes.\n\nIf you did not ask for this, ignore this email. Your password stays the same. Please never share this code.\n\nSight Seers Caribbean Adventures\n${site}/account`;
  return { subject: 'Your Sight Seers sign-in code', html, text };
}

module.exports = { render };
