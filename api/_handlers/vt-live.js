/**
 * api/_handlers/vt-live.js
 * V-Tours Live: what is on air right now, and what is coming up.
 *
 *   GET  /api/vt-live                       public: { ok, live, schedule, realtime }
 *   POST { action:'start', ... }            signed-in team: announce a live walk
 *   POST { action:'end', room }             signed-in team: take it off air
 *   POST { action:'schedule-add' | 'schedule-remove', ... }
 *
 * "pub" is the public half of a signing key the guide's browser makes for one walk. Viewers use it to check that
 * video offers, replies and votes really come from that guide, because the chat room itself is open to anyone.
 * Only publishable Supabase details are returned; no secret is ever read here.
 */
const crypto = require('crypto');
const db = require('../_lib/db');
const { requirePerm, canPublishNow } = require('../_lib/auth');

const DOC = 'vt-live';
const MAX_HOURS = 6;
const PARISHES = ['kingston', 'st-andrew', 'st-thomas', 'portland', 'st-mary', 'st-ann', 'trelawny', 'st-james', 'hanover', 'westmoreland', 'st-elizabeth', 'manchester', 'clarendon', 'st-catherine'];
const PROJECTIONS = ['flat', '360', '180', '360-tb', '360-sbs', '180-sbs'];
const text = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, n);

function realtime() {
  const url = process.env.SUPABASE_URL, anonKey = process.env.SUPABASE_ANON_KEY;
  return url && anonKey ? { url, anonKey } : null;
}
function current(doc, now) {
  const live = doc && doc.live;
  return live && now - Date.parse(live.startedAt) < MAX_HOURS * 3600e3 ? live : null;
}
const upcoming = (doc, now) => (Array.isArray(doc && doc.schedule) ? doc.schedule : []).filter(s => Date.parse(s.at) > now - 15 * 60e3).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

/* returns the walk to announce, or a message saying what is wrong */
function readStart(b) {
  const live = { source: b.source, title: text(b.title, 80), guide: text(b.guide, 40), parish: PARISHES.includes(b.parish) ? b.parish : '', projection: PROJECTIONS.includes(b.projection) ? b.projection : 'flat' };
  if (!live.title) return { error: 'Give the walk a name.' };
  if (!/^[\w-]{43}\.[\w-]{43}$/.test(String(b.pub || ''))) return { error: 'The page is out of date. Please refresh and try again.' };
  live.pub = b.pub;
  if (b.source === 'twitch') {
    if (!/^\w{3,25}$/.test(String(b.twitch || ''))) return { error: 'That does not look like a Twitch channel name.' };
    live.twitch = b.twitch;
  } else if (b.source === 'hls') {
    let u = null; try { u = new URL(String(b.hls || '')); } catch (e) { /* handled below */ }
    if (!u || u.protocol !== 'https:' || !/\.m3u8$/i.test(u.pathname) || u.href.length > 500) return { error: 'The stream address should start with https:// and end in .m3u8.' };
    live.hls = u.href;
  } else if (b.source === 'camera') return { error: 'Camera walks are not open yet. Please use a Twitch channel or a stream address.' };
  else return { error: 'Choose where the video comes from.' };
  return { live };
}

module.exports = async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(200).end();
  const now = Date.now();
  if (req.method === 'GET') {
    const doc = await db.getDoc(DOC);
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=10, stale-while-revalidate=20');
    return res.status(200).json({ ok: true, live: current(doc, now), schedule: upcoming(doc, now), realtime: realtime() });
  }
  if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return res.status(405).json({ error: 'Method not allowed' }); }

  res.setHeader('Cache-Control', 'no-store');
  const user = await requirePerm(req, res, 'pages', 'trips');
  if (!user) return;
  if (!await canPublishNow(user)) return res.status(403).json({ error: 'Your changes need the owner\'s approval, so you cannot start or schedule a walk yet.' });
  const b = req.body || {};
  const doc = Object.assign({ live: null, schedule: [] }, await db.getDocForWrite(DOC));

  if (b.action === 'start') {
    const on = current(doc, now);
    if (on) return res.status(409).json({ error: '"' + on.title + '" is already live. End it before starting another walk.' });
    const r = readStart(b);
    if (r.error) return res.status(400).json({ error: r.error });
    doc.live = Object.assign(r.live, { room: crypto.randomBytes(9).toString('hex'), startedAt: new Date(now).toISOString() });
  } else if (b.action === 'end') {
    /* only the walk that was asked for: a late "end" from an old tab must not stop a newer walk */
    if (doc.live && doc.live.room === b.room) doc.live = null;
  } else if (b.action === 'schedule-add') {
    const at = Date.parse(b.at), title = text(b.title, 80);
    if (!title) return res.status(400).json({ error: 'Give the walk a name.' });
    if (!(at > now) || at > now + 366 * 864e5) return res.status(400).json({ error: 'Choose a date and time in the next year.' });
    doc.schedule = upcoming(doc, now);
    if (doc.schedule.length >= 50) return res.status(400).json({ error: 'The schedule is full. Remove a walk first.' });
    doc.schedule.push({ id: crypto.randomBytes(6).toString('hex'), title, at: new Date(at).toISOString(), parish: PARISHES.includes(b.parish) ? b.parish : '', guide: text(b.guide, 40) });
  } else if (b.action === 'schedule-remove') {
    doc.schedule = upcoming(doc, now).filter(s => s.id !== b.id);
  } else return res.status(400).json({ error: 'Unknown action' });

  await db.setDoc(DOC, { live: doc.live, schedule: doc.schedule });
  return res.status(200).json({ ok: true, live: current(doc, now), schedule: upcoming(doc, now), realtime: realtime() });
};
