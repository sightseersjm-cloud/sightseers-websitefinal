/* The "temporary password" email: sent by the owner from Admin. Same look as the sign-in code email.
   Tables and inline styles so it renders everywhere; a plain-text copy; the guide image is hosted on the site. */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function render({ firstName, email, password, base }) {
  const site = (base || 'https://www.sightseerscaribbean.com').replace(/\/+$/, '');
  const name = esc(firstName || 'there');
  const F = "-apple-system,BlinkMacSystemFont,'SF Pro Display','Helvetica Neue',Helvetica,Arial,sans-serif";
  const step = (n, t) => `<tr><td valign="top" width="34" style="padding:0 0 14px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="26" height="26" align="center" bgcolor="#062e4b" style="background:#062e4b;color:#fff;font:600 13px ${F}">${n}</td></tr></table></td><td style="padding:3px 0 14px;font:400 16px/1.45 ${F};color:#1d1d1f">${t}</td></tr>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>Your Sight Seers temporary password</title></head>
<body style="margin:0;padding:0;background:#f5f5f7"><div style="display:none;max-height:0;overflow:hidden;opacity:0">Your temporary password is inside. It works once.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f5f5f7"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px">
<tr><td bgcolor="#ffffff" style="background:#fff;padding:38px 32px;font-family:${F};box-shadow:0 10px 40px rgba(6,46,75,.10)">
<div align="center"><img src="${site}/newsletter-logo.png" width="150" alt="Sight Seers Caribbean Adventures" style="display:block;margin:0 auto 24px;border:0;height:auto"></div>
<div align="center" style="font:600 13px ${F};letter-spacing:.14em;color:#70c257;text-transform:uppercase">Sign-in help</div>
<div align="center" style="margin:12px 0 0;font:700 32px/1.1 ${F};letter-spacing:-.025em;color:#1d1d1f">Your temporary password.</div>
<p style="margin:22px 0 0;font:400 16px/1.55 ${F};color:#1d1d1f">Hi ${name},</p>
<p style="margin:12px 0 0;font:400 16px/1.55 ${F};color:#1d1d1f">We have reset your account. Your temporary password is:</p>
<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:18px auto 20px"><tr><td align="center" bgcolor="#eaf1f7" style="background:#eaf1f7;background-image:linear-gradient(180deg,#ffffff,#eaf1f7);border:1px solid #d5e0ea;padding:16px 28px;font:600 24px ${F};letter-spacing:.06em;color:#062e4b">${esc(password)}</td></tr></table>
<p style="margin:0 0 18px;font:400 16px/1.55 ${F};color:#1d1d1f">It works once. Then:</p>
<table role="presentation" cellpadding="0" cellspacing="0" width="100%">${step(1, 'Sign in with your email and the temporary password.')}${step(2, 'Choose your own password.')}${step(3, 'Optional: switch to the email address you prefer. No code needed.')}</table>
<div style="margin:22px 0 0"><img src="${site}/first-signin-guide.png" alt="Step-by-step guide: sign in, choose your password, optional email, done" width="496" style="display:block;width:100%;max-width:496px;height:auto;border:1px solid #e8e8ed"></div>
<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:28px auto 0"><tr><td align="center" bgcolor="#062e4b" style="background:#062e4b;background-image:linear-gradient(180deg,#0d4a73,#062e4b)"><a href="${site}/account" style="display:inline-block;padding:15px 34px;font:600 17px ${F};color:#fff;text-decoration:none">Go to sign in</a></td></tr></table>
<p style="margin:28px 0 0;font:400 16px/1.5 ${F};color:#1d1d1f">Kind regards,<br>Daineroy Allen<br><span style="color:#6e6e73">Managing Director, Sight Seers Caribbean Adventures</span></p>
</td></tr>
<tr><td align="center" style="padding:24px 10px;font:400 12px/1.6 ${F};color:#86868b">Questions? Just reply to this email.<br>Sight Seers Caribbean Adventures &middot; Ocho Rios, Jamaica</td></tr>
</table></td></tr></table></body></html>`;
  const text = `Hi ${firstName || 'there'},\n\nWe have reset your account. Your temporary password is:\n\n${password}\n\nIt works once. Then:\n1. Sign in with your email${email ? ' (' + email + ')' : ''} and the temporary password: ${site}/account\n2. Choose your own password.\n3. Optional: switch to the email address you prefer. No code needed.\n\nKind regards,\nDaineroy Allen\nManaging Director, Sight Seers Caribbean Adventures`;
  return { subject: 'Your Sight Seers temporary password', html, text };
}

module.exports = { render };
