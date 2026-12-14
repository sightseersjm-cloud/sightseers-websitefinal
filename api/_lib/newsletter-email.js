/**
 * api/_lib/newsletter-email.js
 * The branded Sight Seers newsletter: one issue (plain fields the owner fills in under Admin, Newsletter) becomes one email.
 * Email-safe HTML (tables, inline styles). Every piece of text is escaped; links and pictures must be https.
 *
 * An issue is: { subject, preheader, headline, heroImage, heroAlt, intro,
 *   offer: { label, title, text }, updates: [{ title, text }],
 *   gallery: { kicker, heading, items: [{ image, title, label, url }] },
 *   button: { text, url }, band: { title, text, url }, signoff }
 */
const SITE = (process.env.SITE_URL || 'https://www.sightseerscaribbean.com').replace(/\/+$/, '');
const THEMES = {
  dark:  { out: '#04162a', card: '#062e4b', line: '#12476d', head: '#ffffff', text: '#e3edf5', mut: '#9fb6c9', green: '#70c257', orange: '#ef8731', orangeLt: '#f5a04b', navy: '#062e4b' },
  light: { out: '#eaf1f6', card: '#ffffff', line: '#dde8df', head: '#062e4b', text: '#12293d', mut: '#5c6f82', green: '#3f8f2c', orange: '#ef8731', orangeLt: '#c4600d', navy: '#062e4b' }
};
const HEAD = "'Playfair Display',Georgia,'Times New Roman',serif", BODY = "Raleway,'Helvetica Neue',Arial,sans-serif";

const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const clip = (v, n) => String(v == null ? '' : v).replace(/\u0000/g, '').trim().slice(0, n);
let ALLOW_HTTP = false;
function url(v) { const s = clip(v, 400); return (ALLOW_HTTP ? /^https?:\/\/[^\s"'<>]+$/i : /^https:\/\/[^\s"'<>]+$/i).test(s) ? s : ''; }
/* a paragraph per blank line; single line breaks stay inside the paragraph */
function paras(text, style) {
  return clip(text, 2000).split(/\n\s*\n/).map(p => p.trim()).filter(Boolean)
    .map(p => '<p style="margin:0 0 14px;' + style + '">' + esc(p).replace(/\n/g, '<br>') + '</p>').join('');
}

/* the issue as stored: trimmed, cut to size, and any link or picture that is not https dropped */
function clean(i) {
  i = i || {};
  const g = i.gallery || {}, o = i.offer || {}, b = i.button || {}, a = i.band || {};
  return {
    subject: clip(i.subject, 120), preheader: clip(i.preheader, 150), headline: clip(i.headline, 120),
    heroImage: url(i.heroImage), heroAlt: clip(i.heroAlt, 140), intro: clip(i.intro, 2000),
    offer: { label: clip(o.label, 40), title: clip(o.title, 100), text: clip(o.text, 300), url: url(o.url) },
    updates: (Array.isArray(i.updates) ? i.updates : []).slice(0, 5).map(u => ({ title: clip(u && u.title, 100), text: clip(u && u.text, 600) })).filter(u => u.title || u.text),
    gallery: { kicker: clip(g.kicker, 40), heading: clip(g.heading, 80),
      items: (Array.isArray(g.items) ? g.items : []).slice(0, 4).map(x => ({ image: url(x && x.image), title: clip(x && x.title, 80), label: clip(x && x.label, 40), url: url(x && x.url) })).filter(x => x.image) },
    button: { text: clip(b.text, 40), url: url(b.url) },
    band: { title: clip(a.title, 80), text: clip(a.text, 40), url: url(a.url) },
    signoff: clip(i.signoff, 160)
  };
}
function problems(i) {
  const p = [];
  if (!i.subject) p.push('Add a subject line.');
  if (!i.headline) p.push('Add a headline.');
  if (!i.intro && !i.updates.length) p.push('Add an introduction or at least one update.');
  return p;
}

function render(raw, opts) {
  opts = opts || {};
  ALLOW_HTTP = !!opts.allowHttp;            /* only the local preview in the tests turns this on */
  const C = THEMES[opts.theme] || THEMES.dark;
  const i = clean(raw), base = (opts.base || SITE).replace(/\/+$/, '');
  const month = opts.dateLabel || new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' }).toUpperCase();
  const unsub = opts.unsubUrl || (base + '/');
  const btn = (text, href, bg, fg) => '<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:' + bg + ';border-radius:4px"><a href="' + esc(href) + '" style="display:inline-block;padding:14px 26px;font:700 15px ' + BODY + ';color:' + fg + ';text-decoration:none">' + esc(text) + ' &rsaquo;</a></td></tr></table>';
  const kicker = t => '<div style="font:700 11px ' + BODY + ';letter-spacing:2px;text-transform:uppercase;color:' + C.green + ';margin:0 0 8px">' + esc(t) + '</div>';

  let h = '';
  /* header: logo and issue date, with a short accent bar */
  h += '<tr><td style="padding:26px 32px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>'
    + '<td align="left"><img src="' + esc(base) + '/newsletter-logo.png" width="170" alt="Sight Seers Caribbean Adventures" style="display:block;border:0;height:auto;border-radius:8px"></td>'
    + '<td align="right" style="font:700 11px ' + BODY + ';letter-spacing:2px;color:' + C.mut + ';line-height:1.7">NEWSLETTER<br><span style="color:' + C.orangeLt + '">' + esc(month) + '</span></td></tr></table>'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:18px"><tr><td width="64" height="4" style="background:' + C.orange + ';font-size:0;line-height:0">&nbsp;</td><td height="4" style="background:' + C.line + ';font-size:0;line-height:0">&nbsp;</td></tr></table></td></tr>';
  /* headline */
  h += '<tr><td style="padding:26px 32px 4px"><h1 style="margin:0;font:700 36px/1.12 ' + HEAD + ';color:' + C.head + '">' + esc(i.headline) + '<span style="color:' + C.orange + '">.</span></h1></td></tr>';
  /* hero picture */
  if (i.heroImage) h += '<tr><td style="padding:20px 32px 0"><img src="' + esc(i.heroImage) + '" width="536" alt="' + esc(i.heroAlt) + '" style="display:block;width:100%;max-width:536px;height:auto;border:0;border-bottom:4px solid ' + C.orange + '"></td></tr>';
  /* introduction */
  if (i.intro) h += '<tr><td style="padding:22px 32px 4px">' + paras(i.intro, 'font:400 16px/1.65 ' + BODY + ';color:' + C.text) + '</td></tr>';
  /* highlighted offer */
  if (i.offer.title) {
    h += '<tr><td style="padding:14px 32px 6px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="background:' + C.orange + ';padding:22px 24px">'
      + (i.offer.label ? '<div style="font:800 11px ' + BODY + ';letter-spacing:2px;text-transform:uppercase;color:' + C.navy + ';margin:0 0 6px">' + esc(i.offer.label) + '</div>' : '')
      + '<div style="font:700 28px/1.15 ' + HEAD + ';color:' + C.navy + '">' + esc(i.offer.title) + '</div>'
      + (i.offer.text ? '<div style="font:500 15px/1.5 ' + BODY + ';color:' + C.navy + ';margin-top:8px">' + esc(i.offer.text) + '</div>' : '')
      + (i.offer.url ? '<div style="margin-top:14px"><a href="' + esc(i.offer.url) + '" style="font:800 14px ' + BODY + ';color:' + C.navy + ';text-decoration:underline">See the details &rsaquo;</a></div>' : '')
      + '</td></tr></table></td></tr>';
  }
  /* numbered updates */
  i.updates.forEach((u, n) => {
    h += '<tr><td style="padding:' + (n ? '0' : '14px') + ' 32px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ' + C.line + '"><tr>'
      + '<td width="52" valign="top" style="padding:18px 0;font:700 22px ' + HEAD + ';color:' + C.green + '">' + String(n + 1).padStart(2, '0') + '</td>'
      + '<td valign="top" style="padding:18px 0"><div style="font:700 17px/1.3 ' + BODY + ';color:' + C.head + ';margin:0 0 6px">' + esc(u.title) + '</div>' + paras(u.text, 'font:400 15px/1.6 ' + BODY + ';color:' + C.mut) + '</td></tr></table></td></tr>';
  });
  /* gallery: two across */
  if (i.gallery.items.length) {
    h += '<tr><td style="padding:22px 32px 0">' + (i.gallery.kicker ? kicker(i.gallery.kicker) : '')
      + (i.gallery.heading ? '<div style="font:700 26px/1.2 ' + HEAD + ';color:' + C.head + ';margin:0 0 16px">' + esc(i.gallery.heading) + '<span style="color:' + C.orange + '">.</span></div>' : '') + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">';
    for (let k = 0; k < i.gallery.items.length; k += 2) {
      h += '<tr>';
      [i.gallery.items[k], i.gallery.items[k + 1]].forEach((x, side) => {
        if (!x) { h += '<td width="50%"></td>'; return; }
        const img = '<img src="' + esc(x.image) + '" width="254" height="170" alt="' + esc(x.title) + '" style="display:block;width:100%;height:170px;object-fit:cover;border:0">';
        h += '<td width="50%" valign="top" style="padding:0 ' + (side ? '0 14px 8px' : '8px 14px 0') + '">' + (x.url ? '<a href="' + esc(x.url) + '" style="text-decoration:none">' + img + '</a>' : img)
          + '<div style="font:700 14px/1.3 ' + BODY + ';color:' + C.head + ';margin-top:8px">' + esc(x.title) + '</div>'
          + (x.label ? '<div style="font:700 10px ' + BODY + ';letter-spacing:1.6px;text-transform:uppercase;color:' + C.orangeLt + ';margin-top:3px">' + esc(x.label) + '</div>' : '') + '</td>';
      });
      h += '</tr>';
    }
    h += '</table></td></tr>';
  }
  /* main button and sign-off */
  if (i.button.text && i.button.url) h += '<tr><td style="padding:14px 32px 4px">' + btn(i.button.text, i.button.url, C.orange, C.navy) + '</td></tr>';
  if (i.signoff) h += '<tr><td style="padding:18px 32px 0">' + paras(i.signoff, 'font:italic 400 16px/1.5 ' + HEAD + ';color:' + C.text) + '</td></tr>';
  /* call-to-action band */
  if (i.band.title) {
    h += '<tr><td style="padding:26px 0 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="background:#70c257;padding:22px 32px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>'
      + '<td style="font:700 24px ' + HEAD + ';color:' + C.navy + '">' + esc(i.band.title) + '</td>'
      + '<td align="right">' + (i.band.url && i.band.text ? '<a href="' + esc(i.band.url) + '" style="font:800 14px ' + BODY + ';color:' + C.navy + ';text-decoration:none">' + esc(i.band.text) + ' &rsaquo;</a>' : '') + '</td></tr></table></td></tr></table></td></tr>';
  }
  /* footer */
  h += '<tr><td style="padding:24px 32px 30px"><div style="font:700 11px ' + BODY + ';letter-spacing:2px;color:' + C.green + '">ISLANDS &middot; VILLAS &middot; YACHTS &middot; TOURS &middot; TRANSFERS</div>'
    + '<div style="font:400 13px/1.7 ' + BODY + ';color:' + C.mut + ';margin-top:10px">Sight Seers Caribbean Adventures &middot; Ocho Rios, Jamaica &middot; <a href="' + esc(SITE) + '" style="color:' + C.mut + '">sightseerscaribbean.com</a><br>You are getting this because you subscribed on our website. <a href="' + esc(unsub) + '" style="color:' + C.orangeLt + '">Unsubscribe</a></div></td></tr>';

  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>' + esc(i.subject) + '</title></head>'
    + '<body style="margin:0;padding:0;background:' + C.out + '"><div style="display:none;max-height:0;overflow:hidden;opacity:0;color:' + C.out + '">' + esc(i.preheader) + '&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + C.out + '"><tr><td align="center" style="padding:18px 8px"><table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:' + C.card + '">' + h + '</table></td></tr></table></body></html>';
}

module.exports = { render, clean, problems };
