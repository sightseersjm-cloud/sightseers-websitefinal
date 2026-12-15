/* The password reset email: Sight Seers look, the code in the body (not the subject), a plain-text copy,
   and a short note on why the email was sent. Tables and inline styles so it renders everywhere. */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function render({ firstName, code, base, minutes }) {
  const site = (base || 'https://www.sightseerscaribbean.com').replace(/\/+$/, '');
  const name = esc(firstName || 'there');
  const mins = minutes || 30;
  /* Apple-style: system font stack, lots of air, one glossy card, soft shadow, nothing else shouting */
  const F = "-apple-system,BlinkMacSystemFont,'SF Pro Display','Helvetica Neue',Helvetica,Arial,sans-serif";
  const digits = String(code).split('').map(d =>
    `<td align="center" width="42" height="64" bgcolor="#ffffff" style="background:#ffffff;background-image:linear-gradient(180deg,#ffffff 0%,#eaf1f7 100%);border-radius:14px;border:1px solid #d5e0ea;font:600 32px ${F};color:#062e4b;box-shadow:0 1px 0 #ffffff inset,0 4px 10px rgba(6,46,75,.10)">${esc(d)}</td><td width="7"></td>`).join('');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>Your Sight Seers sign-in code</title></head>
<body style="margin:0;padding:0;background:#f5f5f7">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">Your 6-digit code is inside. It works for ${mins} minutes.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f5f5f7" style="background:#f5f5f7"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px">
<tr><td align="center" style="padding:6px 0 22px"><img src="${site}/newsletter-logo.png" width="132" alt="Sight Seers Caribbean Adventures" style="display:block;border:0;height:auto;border-radius:10px"></td></tr>
<tr><td bgcolor="#ffffff" align="center" style="background:#ffffff;border-radius:28px;padding:44px 30px 38px;font-family:${F};box-shadow:0 10px 40px rgba(6,46,75,.10)">
<div style="font:600 13px ${F};letter-spacing:.14em;color:#70c257;text-transform:uppercase">Password reset</div>
<div style="margin:12px 0 0;font:700 36px/1.08 ${F};letter-spacing:-.025em;color:#1d1d1f">Your sign-in code.</div>
<div style="margin:14px auto 0;max-width:380px;font:400 17px/1.5 ${F};color:#6e6e73">Hi ${name}. Enter this code to choose a new password. It works for ${mins}&nbsp;minutes.</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:30px auto 0"><tr>${digits}</tr></table>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:32px auto 0"><tr><td align="center" bgcolor="#062e4b" style="background:#062e4b;background-image:linear-gradient(180deg,#0d4a73 0%,#062e4b 100%);border-radius:980px"><a href="${site}/account" style="display:inline-block;padding:15px 34px;font:600 17px ${F};color:#ffffff;text-decoration:none;border-radius:980px">Go to sign in</a></td></tr></table>
<div style="margin:30px 0 0;padding-top:22px;border-top:1px solid #e8e8ed;font:400 13px/1.55 ${F};color:#86868b">If you did not ask for this, you can ignore this email. Your password stays the same. Never share this code. We will never ask for it by phone or message.</div>
</td></tr>
<tr><td align="center" style="padding:24px 10px 6px;font:400 12px/1.6 ${F};color:#86868b">Questions? Just reply to this email.<br>Sight Seers Caribbean Adventures &middot; Ocho Rios, Jamaica<br><a href="${site}" style="color:#06629b;text-decoration:none">sightseerscaribbean.com</a></td></tr>
</table></td></tr></table></body></html>`;
  const text = `PASSWORD RESET\n\nHi ${firstName || 'there'}, here is your 6-digit code:\n\n${code}\n\nEnter it on the sign-in page, then choose a new password. It works for ${mins} minutes.\n\nIf you did not ask for this, ignore this email. Your password stays the same. Please never share this code.\n\nSight Seers Caribbean Adventures\n${site}/account`;
  return { subject: 'Your Sight Seers sign-in code', html, text };
}

module.exports = { render };
