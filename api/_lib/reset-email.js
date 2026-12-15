/* The password reset email: Sight Seers look, the code in the body (not the subject), a plain-text copy,
   and a short note on why the email was sent. Tables and inline styles so it renders everywhere. */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function render({ firstName, code, base, minutes }) {
  const site = (base || 'https://www.sightseerscaribbean.com').replace(/\/+$/, '');
  const name = esc(firstName || 'there');
  const mins = minutes || 30;
  const F = "Raleway,'Helvetica Neue',Arial,sans-serif";
  const DISP = "Raleway,'Arial Black','Helvetica Neue',Arial,sans-serif";
  const digits = String(code).split('').map(d =>
    `<td align="center" width="44" height="60" bgcolor="#062e4b" style="background:#062e4b;border-radius:12px;font:900 30px ${DISP};color:#ffffff">${esc(d)}</td><td width="6"></td>`).join('');
  const cut = (a, b) => `<tr><td bgcolor="${b}" style="background:${b};line-height:0;font-size:0"><img src="${site}/nl-cut-${a}-${b}.png" width="560" alt="" style="display:block;width:100%;height:auto;border:0"></td></tr>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>Your Sight Seers sign-in code</title></head>
<body style="margin:0;padding:0;background:#f4f1ea">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">Your 6-digit code is inside. It works for ${mins} minutes.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f4f1ea" style="background:#f4f1ea"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px">
<tr><td bgcolor="#062e4b" style="background:#062e4b;padding:26px 28px 20px;font-family:${F}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td align="left"><img src="${site}/newsletter-logo.png" width="150" alt="Sight Seers Caribbean Adventures" style="display:block;border:0;height:auto;border-radius:10px"></td>
<td align="right"><span style="display:inline-block;white-space:nowrap;background:#ef8731;color:#062e4b;font:800 12px ${F};letter-spacing:1.6px;padding:7px 14px;border-radius:999px">PASSWORD RESET</span></td></tr></table>
<div style="margin:24px 0 0;font:900 34px/1.02 ${DISP};color:#ffffff;text-transform:uppercase;letter-spacing:-1.2px">Your sign-in <span style="color:#70c257">code</span><span style="color:#ef8731">.</span></div>
<div style="margin:16px 0 0"><img src="${site}/assets/packages/catamaran-snorkel-cruise-with-lunch.jpg" width="504" height="170" alt="Catamaran day on the Caribbean sea" style="display:block;width:100%;max-width:504px;height:170px;object-fit:cover;border:0;border-radius:20px"></div>
<p style="margin:16px 0 0;font:400 15px/1.6 ${F};color:#e3edf5">Hi ${name}, use the code below to choose a new password. It works for <b style="color:#ffffff">${mins} minutes</b>.</p>
</td></tr>
${cut('navy', 'cream')}
<tr><td bgcolor="#f4f1ea" style="background:#f4f1ea;padding:6px 28px 8px;font-family:${F}" align="center">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr>${digits}</tr></table>
<p style="margin:22px 0 18px"><a href="${site}/account" style="display:inline-block;background:#ef8731;color:#062e4b;font:800 15px ${F};text-decoration:none;padding:16px 30px;border-radius:999px">Go to sign in</a></p>
<p style="margin:0 0 6px;font:400 13px/1.6 ${F};color:#4a5b68;text-align:left">You are getting this because someone asked to reset the password for your Sight Seers account. If it was not you, ignore this email and your password stays the same. Please never share this code. We will never ask for it by phone or message.</p>
</td></tr>
${cut('cream', 'navy')}
<tr><td bgcolor="#062e4b" align="center" style="background:#062e4b;padding:6px 28px 26px;font:400 13px/1.6 ${F};color:#c9d8e4">
<div style="font:700 14px ${F};color:#ffffff">Questions? Just reply to this email.</div>
<div style="margin-top:6px">Sight Seers Caribbean Adventures &middot; Ocho Rios, Jamaica</div>
<div style="margin-top:6px"><a href="${site}" style="color:#70c257;text-decoration:none;font-weight:700">sightseerscaribbean.com</a></div>
</td></tr>
</table></td></tr></table></body></html>`;
  const text = `PASSWORD RESET\n\nHi ${firstName || 'there'}, here is your 6-digit code:\n\n${code}\n\nEnter it on the sign-in page, then choose a new password. It works for ${mins} minutes.\n\nIf you did not ask for this, ignore this email. Your password stays the same. Please never share this code.\n\nSight Seers Caribbean Adventures\n${site}/account`;
  return { subject: 'Your Sight Seers sign-in code', html, text };
}

module.exports = { render };
