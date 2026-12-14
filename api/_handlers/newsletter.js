/**
 * api/_handlers/newsletter.js
 *   POST { action:'subscribe', email, source }         anyone: join the newsletter list (the box at the bottom of the home page)
 *   GET  ?admin=1                                      admin: the list (also in the Travel Club admin data)
 *   POST { action:'status', id, status }               admin: mark someone unsubscribed or subscribed again
 *   POST { action:'delete', id }                       admin: remove someone from the list entirely
 *   POST { action:'draft-get' | 'draft-save' | 'preview' | 'test' | 'send' }   owner only: write, preview, send a test to yourself, send to everyone subscribed
 *   GET  ?unsub=<id>&k=<signature>                     the unsubscribe link for newsletters: takes that address off the list
 */
const news = require('../_lib/newsletter');
const { requireAdmin, getUser, escapeHtml, requirePerm } = require('../_lib/auth');
const { sendEmail, sendBatch } = require('../_lib/email');
const tpl = require('../_lib/newsletter-email');
const db = require('../_lib/db');
const crypto = require('crypto');

const DRAFT = 'newsletter-draft', SENDS = 'newsletter-sends', MAX_SEND = 1000;
const SITE = (process.env.SITE_URL || 'https://www.sightseerscaribbean.com').replace(/\/+$/, '');

const hits = new Map();
function allow(key, max, windowMs) {
  const now = Date.now(), rec = hits.get(key);
  if (!rec || now - rec.start > windowMs) { hits.set(key, { start: now, count: 1 }); return true; }
  rec.count++;
  return rec.count <= max;
}
function ip(req) { return String((req.headers && (req.headers['x-forwarded-for'] || req.headers['x-real-ip'])) || '').split(',')[0].trim() || 'unknown'; }
function confirmPage(res, href) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sight Seers</title><body style="margin:0;font-family:Arial,sans-serif;background:#f4f8fb;color:#062e4b"><div style="max-width:520px;margin:12vh auto;padding:28px;background:#fff;border-top:4px solid #ef8731"><h1 style="font-size:22px;margin:0 0 12px">Unsubscribe from our newsletter?</h1><p style="line-height:1.6;color:#4a5d6e">Press the button and we will stop sending you the Sight Seers newsletter.</p><form method="post" action="' + escapeHtml(href) + '"><button style="background:#ef8731;color:#062e4b;border:0;border-radius:999px;padding:13px 26px;font:bold 15px Arial,sans-serif;cursor:pointer">Yes, unsubscribe me</button></form><p><a href="/" style="color:#d96f12;font-weight:bold">No, take me to sightseerscaribbean.com</a></p></div></body>');
}
function page(res, ok) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  const msg = ok ? 'You will not get the Sight Seers newsletter any more. You can subscribe again on our website at any time.' : 'That link did not work. Reply to any of our emails and we will take you off the list.';
  return res.status(ok ? 200 : 400).end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sight Seers</title><body style="margin:0;font-family:Arial,sans-serif;background:#f4f8fb;color:#062e4b"><div style="max-width:520px;margin:12vh auto;padding:28px;background:#fff;border-top:4px solid #ef8731"><h1 style="font-size:22px;margin:0 0 12px">' + (ok ? 'You are unsubscribed' : 'Something went wrong') + '</h1><p style="line-height:1.6;color:#4a5d6e">' + msg + '</p><p><a href="/" style="color:#d96f12;font-weight:bold">Go to sightseerscaribbean.com</a></p></div></body>');
}

module.exports = async function handler(req, res) {
  try {
    if (req.method === 'OPTIONS') return res.status(200).end();
    const url = new URL(req.url || '/', 'http://x');
    const q = Object.assign(Object.fromEntries(url.searchParams), req.query || {});

    if (req.method === 'GET') {
      /* opening the link only asks "are you sure?"; mail scanners that open links cannot unsubscribe anyone */
      if (q.unsub) return news.checkSig(String(q.unsub).slice(0, 80), String(q.k || '').slice(0, 64)) ? confirmPage(res, '/api/newsletter?unsub=' + encodeURIComponent(String(q.unsub).slice(0, 80)) + '&k=' + encodeURIComponent(String(q.k || '').slice(0, 64))) : page(res, false);
      const admin = await requirePerm(req, res, 'inbox');
      if (!admin) return;
      const sends = (await db.getCollection(SENDS)).map(x => ({ id: x.id, at: x.at, subject: x.subject, count: x.count, sent: x.sent, failed: x.failed, status: x.status, by: x.by })).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 30);
      return res.status(200).json({ ok: true, subscribers: await news.list(), sends });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    /* the real unsubscribe: the button on the page, or the one-click button in Gmail and Yahoo */
    if (q.unsub) return page(res, (await news.unsubscribeLink(String(q.unsub).slice(0, 80), String(q.k || '').slice(0, 64))).ok);
    const body = req.body || {};

    if (body.action === 'subscribe') {
      if (body.website) return res.status(200).json({ ok: true });            /* a bot filled the hidden box */
      if (!allow('news:' + ip(req), 8, 10 * 60 * 1000)) return res.status(429).json({ error: 'Too many tries. Please wait a few minutes.' });
      const user = getUser(req);
      const r = await news.subscribe({ email: body.email, name: body.name || (user && user.name) || '', source: body.source, userId: user ? user.id : null});
      if (r.error) return res.status(400).json({ error: r.error });
      if (r.rec) {
        try {
          await sendEmail({ replyTo: r.rec.email, subject: 'New newsletter subscriber: ' + escapeHtml(r.rec.email), html: '<h2 style="color:#0d5371">New newsletter subscriber</h2><p><b>' + escapeHtml(r.rec.email) + '</b> subscribed' + (r.rec.source ? ' on ' + escapeHtml(r.rec.source) : '') + '.</p><p>See the whole list, and download it, in the Travel Club admin, Newsletter tab.</p>' });
        } catch (e) { console.error('newsletter notice', e && e.message); }
      }
      return res.status(200).json({ ok: true, already: !!r.already, back: !!r.back });
    }

    /* writing and sending the newsletter: the owner only */
    if (['draft-get', 'draft-save', 'preview', 'test', 'send'].includes(body.action)) {
      const owner = requireAdmin(req, res);
      if (!owner) return;
      if (body.action === 'draft-get') return res.status(200).json({ ok: true, issue: (await db.getDoc(DRAFT)) || null });
      const issue = tpl.clean(body.issue);
      if (body.action === 'draft-save') { await db.setDoc(DRAFT, issue); return res.status(200).json({ ok: true }); }
      if (body.action === 'preview') return res.status(200).json({ ok: true, html: tpl.render(issue, { base: SITE, unsubUrl: SITE + '/' }), problems: tpl.problems(issue) });
      const probs = tpl.problems(issue);
      if (probs.length) return res.status(400).json({ error: probs.join(' ') });
      if (body.action === 'test') {
        if (!allow('newstest:' + owner.id, 10, 60 * 60 * 1000)) return res.status(429).json({ error: 'Too many tests. Please wait a little.' });
        if (!owner.email) return res.status(400).json({ error: 'Your account has no email address.' });
        const r = await sendEmail({ to: owner.email, subject: '[TEST] ' + issue.subject, html: tpl.render(issue, { base: SITE, unsubUrl: SITE + '/' }) });
        return res.status(200).json({ ok: true, to: owner.email, result: r && r.ok !== false });
      }
      /* send to everyone subscribed */
      const people = (await news.list()).filter(x => x.status === 'subscribed');
      if (!people.length) return res.status(400).json({ error: 'There is nobody subscribed yet.' });
      if (people.length > MAX_SEND) return res.status(400).json({ error: 'More than ' + MAX_SEND + ' people are subscribed. Ask the website team to raise the limit first.' });
      if (Number(body.confirm) !== people.length) return res.status(400).json({ error: 'To send, type the number of people it will go to: ' + people.length + '.' });
      const hash = crypto.createHash('sha256').update(JSON.stringify(issue)).digest('hex').slice(0, 32);
      const prior = await db.getCollectionForWrite(SENDS);
      if (prior.some(x => x.hash === hash && (x.status !== 'failed') && !(x.status === 'sending' && Date.now() - new Date(x.at).getTime() > 15 * 60 * 1000))) return res.status(409).json({ error: 'This exact issue was already sent (or is being sent right now). Change something in it first.' });
      const rec = { id: require('../_lib/auth').uid(), at: new Date().toISOString(), hash, subject: issue.subject, count: people.length, sent: 0, failed: 0, status: 'sending', by: owner.email || owner.id };
      await db.addToCollection(SENDS, rec);            /* recorded first, so a second click cannot send it twice */
      const items = people.map(x => { const u = news.unsubUrl(x.id); return { to: x.email, subject: issue.subject, html: tpl.render(issue, { base: SITE, unsubUrl: u }), headers: { 'List-Unsubscribe': '<' + u + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } }; });
      const r = await sendBatch(items);
      await db.updateInCollection(SENDS, rec.id, { sent: r.sent || 0, failed: r.failed || 0, status: r.ok ? 'sent' : ((r.sent || 0) ? 'partly sent' : 'failed') });
      return res.status(200).json({ ok: !!r.ok, sent: r.sent || 0, failed: r.failed || 0 });
    }

    const admin = await requirePerm(req, res, 'inbox');
    if (!admin) return;
    const id = String(body.id || '').slice(0, 80);
    if (body.action === 'status') {
      const saved = await news.setStatus(id, body.status === 'subscribed' ? 'subscribed' : 'unsubscribed');
      if (!saved) return res.status(404).json({ error: 'Subscriber not found.' });
      return res.status(200).json({ ok: true, subscriber: saved });
    }
    if (body.action === 'delete') {
      const done = await news.remove(id);
      if (!done) return res.status(404).json({ error: 'Subscriber not found.' });
      return res.status(200).json({ ok: true });
    }
    return res.status(400).json({ error: 'Unknown action.' });
  } catch (e) {
    console.error('newsletter', e && e.message);
    return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
};
