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
      items: (Array.isArray(g.items) ? g.items : []).slice(0, 3).map(x => ({ image: url(x && x.image), title: clip(x && x.title, 80), label: clip(x && x.label, 40), url: url(x && x.url) })).filter(x => x.image) },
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
  const i = clean(raw), base = (opts.base || SITE).replace(/\/+$/, '');
  const month = opts.dateLabel || new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' }).toUpperCase();
  const unsub = opts.unsubUrl || (base + '/');
  const BG = { navy: '#062e4b', green: '#70c257', orange: '#ef8731', cream: '#f4f1ea' };
  const DISP = "Raleway,'Arial Black','Helvetica Neue',Arial,sans-serif";
  const pill = (text, href, bg, fg) => '<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="' + bg + '" style="background:' + bg + ';border-radius:999px"><a href="' + esc(href) + '" style="display:inline-block;padding:16px 28px;font:800 15px ' + BODY + ';color:' + fg + ';text-decoration:none;border-radius:999px">' + esc(text) + ' &rarr;</a></td></tr></table>';
  const tag = (t, bg, fg) => '<span style="display:inline-block;white-space:nowrap;background:' + bg + ';color:' + fg + ';font:800 12px ' + BODY + ';letter-spacing:1.6px;text-transform:uppercase;padding:7px 14px;border-radius:999px">' + esc(t) + '</span>';
  const big = (t, color, size) => '<div style="font:900 ' + size + 'px/1.02 ' + DISP + ';color:' + color + ';text-transform:uppercase;letter-spacing:-1px">' + esc(t) + '</div>';
  /* last word of a headline in green, with an orange full stop */
  const bigHead = t => { const w = clip(t, 120).split(/\s+/); const last = w.pop(); return '<div class="nlh" style="font:900 36px/1.02 ' + DISP + ';color:#ffffff;text-transform:uppercase;letter-spacing:-1.5px">' + esc(w.join(' ')) + (w.length ? ' ' : '') + '<span style="color:' + BG.green + '">' + esc(last) + '</span><span style="color:' + BG.orange + '">.</span></div>'; };

  const blocks = [];                         /* each: { bg, html } stacked, with a diagonal cut between colours */
  /* header and headline */
  let h = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>'
    + '<td align="left"><img src="' + esc(base) + '/newsletter-logo.png" width="150" alt="Sight Seers Caribbean Adventures" style="display:block;border:0;height:auto;border-radius:10px"></td>'
    + '<td align="right">' + tag(month, BG.orange, BG.navy) + '</td></tr></table>'
    + '<div style="margin:22px 0 0">' + bigHead(i.headline) + '</div>';
  if (i.heroImage) h += '<div style="margin:18px 0 0"><img src="' + esc(i.heroImage) + '" width="536" height="230" alt="' + esc(i.heroAlt) + '" style="display:block;width:100%;max-width:536px;height:230px;object-fit:cover;border:0;border-radius:20px"></div>';
  if (i.intro) h += '<div style="margin:18px 0 0">' + paras(i.intro, 'font:400 15px/1.6 ' + BODY + ';color:#e3edf5') + '</div>';
  blocks.push({ bg: 'navy', pad: '24px 32px 18px', html: h });
  /* island strip */
  blocks.push({ bg: 'green', pad: '0', center: true, html: '<img src="' + esc(base) + '/newsletter-islands.gif" width="600" height="76" alt="Jamaica, Barbados, Saint Lucia, Curacao, The Bahamas, Belize and the Dominican Republic" style="display:block;width:100%;height:auto;border:0">' });
  /* offer */
  if (i.offer.title) blocks.push({ bg: 'orange', pad: '20px 32px 26px', html:
      (i.offer.label ? '<div style="margin:0 0 16px">' + tag(i.offer.label, BG.navy, BG.orange) + '</div>' : '')
    + big(i.offer.title, BG.navy, 30)
    + (i.offer.text ? '<div style="font:600 15px/1.5 ' + BODY + ';color:' + BG.navy + ';margin:10px 0 0">' + esc(i.offer.text) + '</div>' : '')
    + (i.offer.url ? '<div style="margin:16px 0 0">' + pill('See the details', i.offer.url, BG.navy, '#ffffff') + '</div>' : '') });
  /* updates */
  if (i.updates.length) {
    let u = '';
    i.updates.forEach((x, n) => {
      u += '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="' + (n ? 'border-top:2px solid #e2ddd0' : '') + '"><tr>'
        + '<td width="54" valign="top" style="padding:' + (n ? '14px' : '0') + ' 0 14px;font:900 30px/1 ' + DISP + ';color:' + BG.orange + ';letter-spacing:-1px">' + String(n + 1).padStart(2, '0') + '</td>'
        + '<td valign="top" style="padding:' + (n ? '14px' : '2px') + ' 0 14px"><div style="font:900 16px/1.2 ' + DISP + ';color:' + BG.navy + ';text-transform:uppercase;letter-spacing:-.3px;margin:0 0 4px">' + esc(x.title) + '</div>' + paras(x.text, 'font:400 14px/1.55 ' + BODY + ';color:#3d4f60') + '</td></tr></table>';
    });
    blocks.push({ bg: 'cream', pad: '22px 32px 4px', html: u });
  }
  /* gallery, button and sign-off */
  let g = '';
  if (i.gallery.items.length) {
    g += (i.gallery.kicker ? '<div style="margin:0 0 12px">' + tag(i.gallery.kicker, BG.green, BG.navy) + '</div>' : '')
      + (i.gallery.heading ? '<div style="font:900 24px/1.05 ' + DISP + ';color:#ffffff;text-transform:uppercase;letter-spacing:-.5px;margin:0 0 14px">' + esc(i.gallery.heading) + '<span style="color:' + BG.orange + '">.</span></div>' : '')
      + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">';
    const cols = i.gallery.items.length >= 3 ? 3 : 2, w = cols === 3 ? 164 : 254, ht = cols === 3 ? 120 : 140;
    g += '<tr>';
    i.gallery.items.slice(0, cols).forEach((x, k) => {
      const img = '<img src="' + esc(x.image) + '" width="' + w + '" height="' + ht + '" alt="' + esc(x.title) + '" style="display:block;width:100%;height:' + ht + 'px;object-fit:cover;border:0;border-radius:16px">';
      g += '<td class="nlg" width="' + (100 / cols).toFixed(2) + '%" valign="top" style="padding:0 ' + (k < cols - 1 ? '8px' : '0') + ' 0 ' + (k ? '8px' : '0') + '">' + (x.url ? '<a href="' + esc(x.url) + '" style="text-decoration:none">' + img + '</a>' : img)
        + '<div style="font:800 14px/1.3 ' + BODY + ';color:#ffffff;margin-top:8px">' + esc(x.title) + '</div>'
        + (x.label ? '<div style="font:800 10px ' + BODY + ';letter-spacing:2px;text-transform:uppercase;color:' + BG.green + ';margin-top:3px">' + esc(x.label) + '</div>' : '') + '</td>';
    });
    g += '</tr>';
    g += '</table>';
  }
  if (i.button.text && i.button.url) g += '<div style="margin:16px 0 0">' + pill(i.button.text, i.button.url, BG.orange, BG.navy) + '</div>';
  if (i.signoff) g += '<div style="margin:16px 0 0">' + paras(i.signoff, 'font:italic 400 15px/1.4 ' + HEAD + ';color:#e3edf5') + '</div>';
  if (g) blocks.push({ bg: 'navy', pad: '22px 32px 18px', html: g });
  /* closing band */
  if (i.band.title) blocks.push({ bg: 'green', pad: '22px 32px 28px', html: big(i.band.title, BG.navy, 28)
    + (i.band.url && i.band.text ? '<div style="margin:14px 0 0">' + pill(i.band.text, i.band.url, BG.navy, '#ffffff') + '</div>' : '') });
  /* footer */
  blocks.push({ bg: 'navy', pad: '20px 32px 22px', html: '<div style="font:800 12px ' + BODY + ';letter-spacing:1.8px;color:' + BG.green + '">ISLANDS &middot; VILLAS &middot; YACHTS &middot; TOURS &middot; TRANSFERS</div>'
    + '<div style="font:400 13px/1.7 ' + BODY + ';color:#c9d8e4;margin-top:10px">Sight Seers Caribbean Adventures &middot; Ocho Rios, Jamaica &middot; <a href="' + esc(SITE) + '" style="color:#c9d8e4">sightseerscaribbean.com</a><br>You are getting this because you subscribed on our website. <a href="' + esc(unsub) + '" style="color:' + BG.orange + ';display:inline-block;padding:10px 4px;font-weight:800;text-decoration:underline">Unsubscribe</a></div>' });

  let body = '';
  blocks.forEach((bk, n) => {
    if (n && blocks[n - 1].bg !== bk.bg) body += '<tr><td bgcolor="' + BG[bk.bg] + '" style="background:' + BG[bk.bg] + ';font-size:0;line-height:0"><img src="' + esc(base) + '/nl-cut-' + blocks[n - 1].bg + '-' + bk.bg + '.png" width="600" alt="" width="600" height="26" style="display:block;width:100%;height:26px;border:0"></td></tr>';
    body += '<tr><td bgcolor="' + BG[bk.bg] + '" align="' + (bk.center ? 'center' : 'left') + '" style="background:' + BG[bk.bg] + ';padding:' + bk.pad + '">' + bk.html + '</td></tr>';
  });
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><style>@media (max-width:480px){.nlg{display:block!important;width:100%!important;padding:0 0 14px!important}.nlg img{height:190px!important}.nlh{font-size:30px!important}}</style><link href="https://fonts.googleapis.com/css2?family=Raleway:wght@400;600;800;900&family=Playfair+Display:ital@1&display=swap" rel="stylesheet"><title>' + esc(i.subject) + '</title></head>'
    + '<body style="margin:0;padding:0;background:#04162a"><div style="display:none;max-height:0;overflow:hidden;opacity:0">' + esc(i.preheader) + '&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#04162a"><tr><td align="center" style="padding:18px 8px"><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;border-collapse:collapse">' + body + '</table></td></tr></table></body></html>';
}

module.exports = { render, clean, problems };
