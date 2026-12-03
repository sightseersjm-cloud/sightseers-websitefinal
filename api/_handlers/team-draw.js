/**
 * /api/team-draw: team spins for group challenges.
 * GET ?event=<id>           the teams so far (and the caller's own place when signed in)
 * POST {action:'join'}      signed-in members spin once; the server places them and keeps it with the time
 * POST {action:'event'}     admins open a new team spin
 * Every placement is made here, so nobody pressing a button can shape the teams.
 */
const db = require('../_lib/db');
const auth = require('../_lib/auth');
const T = require('../_lib/team-draw');
const { sendEmail } = require('../_lib/email');
/* the Summit confirmation email waits for the spin (see trips.js) */
const summitConfirm = (m) => { try { return require('./trips').sendSummitConfirmations(m); } catch (e) { console.error('summit confirm', e && e.message); return 0; } };

const evKey = id => 'team-events/' + id;
const cleanId = v => String(v || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 40);

async function loadEvent(id) {
  const doc = await db.getDoc(evKey(id));
  /* the Summit roster lives in the code, so a change to it applies to the saved event too */
  if (doc) { if (id === T.SUMMIT.id) doc.roster = T.SUMMIT.roster; return doc; }
  if (id === T.SUMMIT.id) return Object.assign({ createdAt: '2026-11-26T00:00:00.000Z', members: [] }, T.SUMMIT);
  return null;
}
/* someone who has just asked to join The Summit Challenge can spin straight away with their request reference and email */
async function spinner(req, b) {
  const user = auth.getUser(req);
  if (user) return user;
  const ref = String(b.interestRef || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 30);
  const email = String(b.email || '').trim().toLowerCase().slice(0, 120);
  if (!ref || !email) return null;
  let list = [];
  try { list = await db.getCollection('club-interests'); } catch (e) { list = []; }
  const rec = list.find(i => i.ref === ref && String(i.email || '').toLowerCase() === email && i.tripSlug === 'the-summit-challenge' && i.status !== 'cancelled' && i.status !== 'waitlist');
  if (!rec) return null;
  return { id: rec.userId || ('req-' + rec.ref), name: rec.name, email: rec.email, role: 'guest' };
}
const mine = (ev, user) => user ? (ev.members || []).find(x => x.userId === String(user.id)) || null : null;
const strip = m => m ? { name: m.name, team: m.team, at: m.at, shirtSize: m.shirtSize || '' } : null;


/* the branded email a person gets when the teams are balanced and they move */
const TEAM_COLOURS = { g: '#4fae3f', o: '#ef8731' };
function teamMoveEmail(ev, m) {
  /* the Wild Card is told the team they join */
  const t = m.team === 'wc' ? ev.wildTeam : m.team;
  const trip = require('../_lib/trip'), e = auth.escapeHtml, team = ev.teams[t], col = TEAM_COLOURS[t] || '#063a63';
  const first = e(String(m.name || '').split(' ')[0] || 'there');
  const body =
    '<p>Hi ' + first + ',</p>' +
    '<p>Exciting news ahead of ' + e(ev.title) + '! Now that most of the group has joined, we balanced the two teams so every challenge is a fair, fun contest. Here’s your team:</p>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:18px 0"><tr><td style="padding:22px 24px;border-radius:14px;background:' + col + ';color:#ffffff">' +
      '<div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;font-weight:700;opacity:.9">Your new team</div>' +
      '<div style="font-size:28px;font-weight:800;margin-top:4px;font-family:Georgia,\'Times New Roman\',serif">' + e(team) + '</div>' +
      (m.shirtSize ? '<div style="font-size:14px;margin-top:6px;opacity:.95">Your ' + e(team) + ' shirt: size ' + e(m.shirtSize) + '</div>' : '') +
    '</td></tr></table>' +
    '<p>Your teammates are waiting to meet you. You can see both teams any time on the team board.</p>' +
    '<p style="margin:20px 0 6px"><a href="https://www.sightseerscaribbean.com/team-draw" style="display:inline-block;background:#063a63;color:#ffffff;text-decoration:none;font-weight:700;padding:13px 24px;border-radius:999px">See the teams</a></p>' +
    '<p style="margin-top:20px">Questions? Just reply to this email. We can’t wait to see you at the Summit!</p>' +
    '<p style="margin:0">The Sight Seers team</p>';
  return { subject: 'Team update: you’re on the ' + team + ' for ' + ev.title, html: trip.shell('You’re on the ' + team + '!', body, ' ') };
}
/* the final-teams email everyone gets once the last places are filled */
function teamFinalEmail(ev, m, moved, opts) {
  opts = opts || {};
  const trip = require('../_lib/trip'), e = auth.escapeHtml, team = ev.teams[m.team], col = TEAM_COLOURS[m.team] || '#063a63';
  const first = e(String(m.name || '').split(' ')[0] || 'there');
  const body =
    '<p>Hi ' + first + ',</p>' +
    '<p>The teams for ' + e(ev.title) + ' are final! Every place is filled, and we balanced the two sides so every challenge is a fair, fun contest.' + (moved ? ' That meant a small change for you, so here’s your new team:' : ' Here’s your team:') + '</p>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:18px 0"><tr><td style="padding:22px 24px;border-radius:14px;background:' + col + ';color:#ffffff">' +
      '<div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;font-weight:700;opacity:.9">' + (moved ? 'Your new team' : 'Your final team') + '</div>' +
      '<div style="font-size:28px;font-weight:800;margin-top:4px;font-family:Georgia,\'Times New Roman\',serif">' + e(team) + '</div>' +
      (m.shirtSize ? '<div style="font-size:14px;margin-top:6px;opacity:.95">Your ' + e(team) + ' shirt: size ' + e(m.shirtSize) + '</div>' : '') +
    '</td></tr></table>' +
    (opts.noWild ? '<p>You can see both teams any time on the team board.</p>' : '<p>And keep an eye out for our Wild Card, who joins the ' + e(ev.teams[ev.wildTeam] || '') + ' on the day. You can see both teams any time on the team board.</p>') +
    '<p style="margin:20px 0 6px"><a href="https://www.sightseerscaribbean.com/team-draw" style="display:inline-block;background:#063a63;color:#ffffff;text-decoration:none;font-weight:700;padding:13px 24px;border-radius:999px">See the teams</a></p>' +
    '<p style="margin-top:20px">Questions? Just reply to this email. We can’t wait to see you at the Summit!</p>' +
    '<p style="margin:0">The Sight Seers team</p>';
  return { subject: (moved ? 'Team update: you’re on the ' : 'The teams are final: you’re on the ') + team + ' for ' + ev.title, html: trip.shell('You’re on the ' + team + '!', body, ' ') };
}
/* the Wild Card gets an email of their own */
function wildCardEmail(ev, m) {
  const trip = require('../_lib/trip'), e = auth.escapeHtml, team = ev.teams[ev.wildTeam] || '', col = TEAM_COLOURS[ev.wildTeam] || '#063a63';
  const first = e(String(m.name || '').split(' ')[0] || 'there');
  const body =
    '<p>Hi ' + first + ',</p>' +
    '<p>We saved something special for you. Out of everyone on ' + e(ev.title) + ', you hold the one place nobody else could spin for: <b>the Wild Card</b>.</p>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:18px 0"><tr><td style="padding:24px;border-radius:14px;background:#063a63;color:#ffffff">' +
      '<div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;font-weight:700;color:#e9b23a">★ The Wild Card</div>' +
      '<div style="font-size:28px;font-weight:800;margin-top:4px;font-family:Georgia,\'Times New Roman\',serif">' + first + '</div>' +
      '<div style="margin-top:14px;padding:12px 16px;border-radius:10px;background:' + col + ';font-weight:700">Joining the ' + e(team) + '</div>' +
    '</td></tr></table>' +
    '<p>The Wild Card is the teammate who can tip any challenge. We chose the ' + e(team) + ' for you because that’s where you make the two sides most evenly matched, so every contest goes right down to the wire. Your teammates are lucky to have you.</p>' +
    (m.shirtSize ? '<p>Your shirt: a ' + e(team) + ' team shirt, size ' + e(m.shirtSize) + '.</p>' : '<p>One last thing: choose your shirt size on the team page so your ' + e(team) + ' shirt is ready for you.</p>') +
    '<p style="margin:20px 0 6px"><a href="https://www.sightseerscaribbean.com/team-draw" style="display:inline-block;background:#ef8731;color:#ffffff;text-decoration:none;font-weight:700;padding:13px 24px;border-radius:999px">' + (m.shirtSize ? 'See the teams' : 'Choose your shirt size') + '</a></p>' +
    '<p style="margin-top:20px">We can’t wait to see you at the Summit, Wild Card!</p>' +
    '<p style="margin:0">The Sight Seers team</p>';
  return { subject: '★ You’re the Wild Card for ' + ev.title + '!', html: trip.shell('You’re our Wild Card!', body, ' ') };
}

/* the owner moved the Wild Card to the Orange Blaze after the first emails: a short update for her */
function wildCardUpdateEmail(ev, m) {
  const trip = require('../_lib/trip'), e = auth.escapeHtml, team = ev.teams[ev.wildTeam] || '', col = TEAM_COLOURS[ev.wildTeam] || '#063a63';
  const first = e(String(m.name || '').split(' ')[0] || 'there');
  const body =
    '<p>Hi ' + first + ',</p>' +
    '<p>A quick update on your Wild Card place for ' + e(ev.title) + ': you’re now joining the <b>' + e(team) + '</b>!</p>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:18px 0"><tr><td style="padding:24px;border-radius:14px;background:#063a63;color:#ffffff">' +
      '<div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;font-weight:700;color:#e9b23a">★ The Wild Card</div>' +
      '<div style="font-size:28px;font-weight:800;margin-top:4px;font-family:Georgia,\'Times New Roman\',serif">' + first + '</div>' +
      '<div style="margin-top:14px;padding:12px 16px;border-radius:10px;background:' + col + ';font-weight:700">Now joining the ' + e(team) + '</div>' +
    '</td></tr></table>' +
    '<p>You’re still our one and only Wild Card, the teammate who can tip any challenge. The ' + e(team) + ' are lucky to have you.</p>' +
    (m.shirtSize ? '<p>Your shirt: an ' + e(team) + ' team shirt, size ' + e(m.shirtSize) + '.</p>' : '') +
    '<p style="margin:20px 0 6px"><a href="https://www.sightseerscaribbean.com/team-draw" style="display:inline-block;background:#ef8731;color:#ffffff;text-decoration:none;font-weight:700;padding:13px 24px;border-radius:999px">See the teams</a></p>' +
    '<p style="margin-top:20px">We can’t wait to see you at the Summit, Wild Card!</p>' +
    '<p style="margin:0">The Sight Seers team</p>';
  return { subject: '★ Wild Card update: you’re joining the ' + team + '!', html: trip.shell('You’re joining the ' + team + '!', body, ' ') };
}

/* one-time, in two steps the owner controls (Dec 2026):
   1. place: adds the last two people, balances everyone with Chereece kept on Orange, picks the Wild Card's team
      for the fairest split, and saves. No emails.
   2. send: only after the owner has approved the emails, sends everyone their final team (once). */
const PLACE_KEY = '2026-12-01-place', SEND_KEY = '2026-12-01-send';
async function finaliseSummit(ev) {
  if (ev.finalisedAt) return { already: true, report: ev.finaliseReport || null };
  let interests = [], users = [];
  try { interests = await db.getCollection('club-interests'); } catch (e) {}
  try { users = await db.getCollection('users'); } catch (e) {}
  const firstOf = s => String(s || '').trim().toLowerCase().split(/\s+/)[0];
  const find = first => {
    const i = interests.find(x => x.tripSlug === 'the-summit-challenge' && x.status !== 'cancelled' && firstOf(x.name) === first);
    if (i) return { name: i.name, email: i.email, userId: i.userId || ('req-' + i.ref), shirtSize: i.shirtSize };
    const u = users.find(x => firstOf(x.name) === first);
    return u ? { name: u.name, email: u.email, userId: String(u.id) } : null;
  };
  const now = new Date().toISOString(), added = [];
  const add = (first, fallback, team, size) => {
    if ((ev.members || []).some(x => firstOf(x.name) === first)) return;
    const f = find(first) || {};
    const m = { name: String(f.name || fallback).trim().slice(0, 40), gender: 'F', team, at: now, placedBy: 'owner' };
    if (f.userId) m.userId = String(f.userId);
    if (f.email) m.email = String(f.email).slice(0, 120);
    const sz = String(size || f.shirtSize || '').toUpperCase();
    if (T.SIZES.indexOf(sz) > -1) m.shirtSize = sz;
    ev.members = (ev.members || []).concat([m]); added.push(m);
  };
  add('chereece', 'Chereece Williams', 'o', 'M');
  add('natilda', 'Natilda', 'wc');
  const ci = ev.members.findIndex(x => firstOf(x.name) === 'chereece');
  const pins = {}; if (ci > -1) pins[ci] = 'o';
  const before = ev.members.map(m => m.team);
  const r = T.balance(ev, pins);
  if (r.error) return { error: r.error };
  const ap = T.applyAssign(ev, r.assign);
  if (ap.error) return { error: ap.error };
  const wild = ev.members.find(x => x.team === 'wc');
  ev.wildTeam = T.suggestWildTeam(ev, 'F'); ev.wildTeamAt = now;
  ev.finalisedAt = now;
  ev.finaliseReport = { added: added.map(m => ({ name: m.name, email: !!m.email })), moved: ap.moved.map(m => m.name), wildTeam: ev.wildTeam, wild: wild && wild.name };
  const saved = Object.assign({}, ev); delete saved.roster;
  await db.setDoc(evKey(ev.id), saved);
  return { report: ev.finaliseReport, teams: preview(ev) };
}
const preview = ev => ev.members.map(m => ({ name: m.name, team: m.team, moved: !!(ev.finaliseReport && ev.finaliseReport.moved.indexOf(m.name) > -1), email: !!m.email, size: m.shirtSize || '' }));
async function sendFinalEmails(ev) {
  if (!ev.finalisedAt) return { error: 'Place the teams first.' };
  if (ev.finalEmailsSentAt) return { already: true, report: ev.finaliseReport };
  const now = new Date().toISOString(), moved = new Set(ev.finaliseReport.moved), addedNames = (ev.finaliseReport.added || []).map(a => a.name);
  ev.finalEmailsSentAt = now;
  const saved0 = Object.assign({}, ev); delete saved0.roster;
  await db.setDoc(evKey(ev.id), saved0);           // marked first, so a second call can never send twice
  const sent = [], noEmail = [];
  for (const m of ev.members) {
    if (!m.email) { noEmail.push(m.name); continue; }
    try {
      const mail = m.team === 'wc' ? wildCardEmail(ev, m) : teamFinalEmail(ev, m, moved.has(m.name));
      await sendEmail({ to: m.email, replyTo: 'info@sightseerscaribbean.com', subject: mail.subject, html: mail.html });
      sent.push(m.name);
    } catch (err) { console.error('final teams email', err && err.message); }
  }
  for (const m of ev.members) if (m.email && addedNames.indexOf(m.name) > -1) { try { await summitConfirm({ email: m.email }); } catch (e) {} }
  ev.finaliseReport.sent = sent; ev.finaliseReport.noEmail = noEmail;
  const saved2 = Object.assign({}, ev); delete saved2.roster;
  await db.setDoc(evKey(ev.id), saved2);
  return { report: ev.finaliseReport };
}

const tn = (ev, t) => t === 'wc' ? 'the Wild Card' + (ev.wildTeam ? ' (joining the ' + ev.teams[ev.wildTeam] + ')' : '') : 'the ' + ev.teams[t];
async function notify(ev, m) {
  const left = ev.size - ev.members.length, e = auth.escapeHtml;
  const rows = ['g', 'o', 'wc'].map(t => '<tr><td style="padding:6px 10px;font-weight:bold">' + e(t === 'wc' ? 'Wild Card' : ev.teams[t]) + '</td><td style="padding:6px 10px">' +
    (ev.members.filter(x => x.team === t).map(x => e(x.name)).join(', ') || '<span style="color:#888">none yet</span>') + '</td></tr>').join('');
  try {
    await sendEmail({
      subject: e(ev.title) + ' team spin: ' + e(m.name) + ' is on ' + e(tn(ev, m.team)),
      html: '<h2 style="color:#063a63;font-family:sans-serif">' + e(m.name) + ' spun for a team</h2>' +
        '<p style="font-family:sans-serif">' + e(m.name) + (m.email ? ' (' + e(m.email) + ')' : '') + ' is on <b>' + e(tn(ev, m.team)) + '</b>. ' +
        (left ? left + ' of ' + ev.size + ' places still to spin.' : 'All places are taken, the teams are set.') + '</p>' +
        '<table style="border-collapse:collapse;font-family:sans-serif">' + rows + '</table>' +
        '<p style="font-family:sans-serif"><a href="https://www.sightseerscaribbean.com/team-draw">See the teams</a></p>'
    });
    if (m.email) await sendEmail({
      to: m.email,
      subject: (m.team === 'wc' ? 'You’re the Wild Card, joining the ' + (ev.teams[ev.wildTeam] || '') : 'You’re on ' + tn(ev, m.team)) + ': ' + ev.title,
      html: '<div style="font-family:sans-serif;color:#17323f"><h2 style="color:#063a63">' + (m.team === 'wc' ? 'You’re the Wild Card!' : 'You’re on ' + e(tn(ev, m.team)) + '!') + '</h2>' +
        '<p>Hi ' + e(m.name) + ', thanks for spinning for ' + e(ev.title) + '.</p>' +
        '<p>' + (m.team === 'wc' ? 'You’re the Wild Card, joining the ' + e(ev.teams[ev.wildTeam] || '') + '. Your shirt will have ' + e(ev.teams[ev.wildTeam] || '') + ' on the back.' : 'Your shirt will have ' + e(ev.teams[m.team]) + ' on the back.') + '</p>' +
        '<p>You can see the teams any time at <a href="https://www.sightseerscaribbean.com/team-draw">sightseerscaribbean.com/team-draw</a>.</p>' +
        '<p>Sight Seers Caribbean Adventures</p></div>'
    });
  } catch (err) { console.error('team spin email', err && err.message); }
}

async function sizeEmail(ev, m) {
  const e = auth.escapeHtml, given = ev.members.filter(x => x.shirtSize);
  const rows = ev.members.map(x => '<tr><td style="padding:6px 10px">' + e(x.name) + '</td><td style="padding:6px 10px">' + e(x.team === 'wc' ? 'Wild Card' : ev.teams[x.team]) +
    '</td><td style="padding:6px 10px;font-weight:bold">' + e(x.shirtSize || '-') + '</td></tr>').join('');
  try {
    await sendEmail({
      subject: e(ev.title) + ' shirt size: ' + e(m.name) + ' is ' + e(m.shirtSize),
      html: '<h2 style="color:#063a63;font-family:sans-serif">' + e(m.name) + ' chose shirt size ' + e(m.shirtSize) + '</h2>' +
        '<p style="font-family:sans-serif">' + given.length + ' of ' + ev.size + ' sizes in so far.</p>' +
        '<table style="border-collapse:collapse;font-family:sans-serif"><tr><th style="text-align:left;padding:6px 10px">Name</th><th style="text-align:left;padding:6px 10px">Team</th><th style="text-align:left;padding:6px 10px">Size</th></tr>' + rows + '</table>'
    });
  } catch (err) { console.error('team size email', err && err.message); }
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const q = req.query || {}, b = req.body || {};
  if (req.method === 'GET') {
    const ev = await loadEvent(cleanId(q.event || T.SUMMIT.id));
    if (!ev) return res.status(404).json({ error: 'That team spin could not be found. Check the link with whoever sent it.' });
    /* scheduled by the owner: the Summit waiver goes to everyone on Sunday 6 December at 11 AM Jamaica time (16:00 UTC),
       never earlier, and only once; anyone who already signed is skipped */
    if (q.finalise === '2026-12-06-summit-waivers' && ev.id === T.SUMMIT.id) {
      if (Date.now() < Date.parse('2026-12-06T15:55:00Z')) return res.status(400).json({ error: 'Not yet: this goes out on Sunday 6 December at 11 AM Jamaica time.' });
      if (ev.waiversSentAt) return res.status(200).json({ already: true, sentAt: ev.waiversSentAt, report: ev.waiverReport || null });
      ev.waiversSentAt = new Date().toISOString(); const sv = Object.assign({}, ev); delete sv.roster; await db.setDoc(evKey(ev.id), sv);
      const ms = (ev.members || []).filter(m => m.email), names = {};
      ms.forEach(m => { names[String(m.email).toLowerCase()] = String(m.name || '').split(' ')[0]; });
      /* each person's Summit booking reference, from their sign-up */
      const refs = {}; let interests = []; try { interests = await db.getCollection('club-interests'); } catch (e) {}
      interests.filter(i => i.tripSlug === 'the-summit-challenge' && i.status !== 'cancelled' && i.ref)
        .forEach(i => { const k = String(i.email || '').toLowerCase(); if (names[k] && !refs[k]) refs[k] = i.ref; });
      const out = await require('./waiver').sendInvites({ emails: Object.keys(names), event: 'summit', tripSlug: 'the-summit-challenge', tripTitle: ev.title,
        note: 'The Summit Challenge is on Thursday 10 December, so please sign before then.', sentBy: 'Scheduled (Sunday 11 AM)', names, refs, mailOpts: { before: 'Summit Day', heading: 'Summit Day waiver', subject: 'Your Summit Day waiver: please sign before Thursday' } });
      ev.waiverReport = out.map(o => ({ name: names[o.email], sent: o.sent, alreadySigned: o.alreadySigned }));
      const sv2 = Object.assign({}, ev); delete sv2.roster; await db.setDoc(evKey(ev.id), sv2);
      return res.status(200).json({ sent: out.filter(o => o.sent).length, alreadySigned: out.filter(o => o.alreadySigned).length, report: ev.waiverReport });
    }
    /* one-time: link Chereece's board place to her account (no email), then, once approved, send her team email */
    if ((q.finalise === '2026-12-02-chereece-link' || q.finalise === '2026-12-02-chereece-email') && ev.id === T.SUMMIT.id) {
      const m = (ev.members || []).find(x => String(x.name || '').toLowerCase().startsWith('chereece'));
      if (!m) return res.status(404).json({ error: 'Chereece is not on the board.' });
      if (q.finalise === '2026-12-02-chereece-link') {
        if (!m.email) {
          let list = []; try { list = await db.getCollection('club-interests'); } catch (e) {}
          const i = list.find(x => x.tripSlug === 'the-summit-challenge' && x.status !== 'cancelled' && String(x.name || '').toLowerCase().startsWith('chereece'));
          if (!i) return res.status(404).json({ error: 'No Summit sign-up for Chereece yet.' });
          m.email = String(i.email).slice(0, 120); m.userId = String(i.userId || ('req-' + i.ref));
          const sv = Object.assign({}, ev); delete sv.roster; await db.setDoc(evKey(ev.id), sv);
        }
        return res.status(200).json({ name: m.name, team: m.team, size: m.shirtSize || '', linked: !!m.email });
      }
      if (!m.email) return res.status(400).json({ error: 'Link her first.' });
      if (m.teamEmailAt) return res.status(200).json({ already: true, sentAt: m.teamEmailAt });
      m.teamEmailAt = new Date().toISOString(); const sv = Object.assign({}, ev); delete sv.roster; await db.setDoc(evKey(ev.id), sv);
      const mail = teamFinalEmail(ev, m, false, { noWild: true });
      await sendEmail({ to: m.email, replyTo: 'info@sightseerscaribbean.com', subject: mail.subject, html: mail.html });
      return res.status(200).json({ sent: true, to: m.name, team: m.team });
    }
    /* one-time: Levene spun for a team but never joined the Summit trip, so the owner asked for his confirmed sign-up (no email) */
    if (q.finalise === '2026-12-03-levene-signup' && ev.id === T.SUMMIT.id) {
      const m = (ev.members || []).find(x => String(x.name || '').toLowerCase().startsWith('levene'));
      if (!m || !m.email) return res.status(404).json({ error: 'Levene is not on the board with an email.' });
      const list = await db.getCollection('club-interests');
      const have = list.find(x => x.tripSlug === 'the-summit-challenge' && x.status !== 'cancelled' && String(x.email || '').toLowerCase() === String(m.email).toLowerCase());
      if (have) return res.status(200).json({ already: true, ref: have.ref, name: have.name });
      const t = (await db.getCollection('club-trips')).find(x => x.slug === 'the-summit-challenge');
      if (!t) return res.status(404).json({ error: 'Summit trip not found.' });
      const now = new Date().toISOString();
      const rec = {
        id: auth.uid(), ref: require('../_lib/trip').ref('TC'), kind: 'trip', tripId: t.id, tripSlug: t.slug, tripTitle: t.title,
        name: m.name, email: String(m.email).toLowerCase(), phone: '', partySize: 1, guests: [], message: '', source: 'owner-added', shareContact: false,
        passportCountry: '', passportExpiry: '', userId: m.userId || null,
        status: 'confirmed', confirmedAt: now, confirmMailPending: false, note: 'Added by the owner: placed on the team board without a trip sign-up', createdAt: now
      };
      await db.addToCollection('club-interests', rec);
      return res.status(200).json({ added: true, ref: rec.ref, name: rec.name, team: m.team });
    }
    /* one-time: the owner asked for no more countdown emails for the Summit */
    if (q.finalise === '2026-12-03-summit-no-countdown' && ev.id === T.SUMMIT.id) {
      const t = (await db.getCollection('club-trips')).find(x => x.slug === 'the-summit-challenge');
      if (!t) return res.status(404).json({ error: 'Summit trip not found.' });
      if (!t.noReminders) await db.updateInCollection('club-trips', t.id, { noReminders: true, noRemindersAt: new Date().toISOString() });
      return res.status(200).json({ trip: t.title, noReminders: true });
    }
    /* one-time: the owner moved the Wild Card to the Orange Blaze (no email), then approves her update email */
    if ((q.finalise === '2026-12-01-wild-orange' || q.finalise === '2026-12-01-wild-orange-email') && ev.id === T.SUMMIT.id) {
      const m = (ev.members || []).find(x => x.team === 'wc');
      if (!m) return res.status(404).json({ error: 'No Wild Card on the board.' });
      if (q.finalise === '2026-12-01-wild-orange') {
        if (ev.wildTeam !== 'o') { ev.wildTeam = 'o'; ev.wildTeamAt = new Date().toISOString(); const sv = Object.assign({}, ev); delete sv.roster; await db.setDoc(evKey(ev.id), sv); }
        return res.status(200).json({ name: m.name, wildTeam: ev.wildTeam });
      }
      if (ev.wildTeam !== 'o') return res.status(400).json({ error: 'Move the Wild Card first.' });
      if (ev.wildUpdateSentAt) return res.status(200).json({ already: true, sentAt: ev.wildUpdateSentAt });
      ev.wildUpdateSentAt = new Date().toISOString(); const sv = Object.assign({}, ev); delete sv.roster; await db.setDoc(evKey(ev.id), sv);
      if (!m.email) return res.status(200).json({ sent: false, reason: 'no email' });
      const mail = wildCardUpdateEmail(ev, m);
      await sendEmail({ to: m.email, replyTo: 'info@sightseerscaribbean.com', subject: mail.subject, html: mail.html });
      return res.status(200).json({ sent: true, to: m.name });
    }
    /* one-time: the owner gave Natilda's shirt size (M) */
    if (q.finalise === '2026-12-01-natilda-size' && ev.id === T.SUMMIT.id) {
      const m = (ev.members || []).find(x => String(x.name || '').toLowerCase().startsWith('natilda'));
      if (!m) return res.status(404).json({ error: 'Natilda is not on the board yet.' });
      if (!m.shirtSize) { m.shirtSize = 'M'; m.sizeAt = new Date().toISOString(); const sv = Object.assign({}, ev); delete sv.roster; await db.setDoc(evKey(ev.id), sv); }
      return res.status(200).json({ name: m.name, team: m.team, size: m.shirtSize, wildTeam: ev.wildTeam });
    }
    if ((q.finalise === PLACE_KEY || q.finalise === SEND_KEY) && ev.id === T.SUMMIT.id) {
      const r = q.finalise === PLACE_KEY ? await finaliseSummit(ev) : await sendFinalEmails(ev);
      return res.status(r.error ? 400 : 200).json(Object.assign({ event: T.publicEvent(ev) }, r));
    }
    const who = auth.getUser(req) || (q.ref && q.email ? await spinner(req, { interestRef: q.ref, email: q.email }) : null);
    return res.status(200).json({ event: T.publicEvent(ev), me: strip(mine(ev, who)) });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (b.action === 'event') {
    const admin = auth.requireAdmin(req, res); if (!admin) return;
    const ev = T.newEvent(b);
    if (ev.error) return res.status(400).json({ error: ev.error });
    await db.setDoc(evKey(ev.id), ev);
    return res.status(200).json({ event: T.publicEvent(ev) });
  }
  if (b.action === 'join') {
    const user = await spinner(req, b);
    if (!user) return res.status(401).json({ error: 'Sign in or create your free account to spin for your team.', signIn: true });
    if (user.role === 'admin') return res.status(403).json({ error: 'Admins don’t spin, so no place is taken.' });
    const id = cleanId(b.event || T.SUMMIT.id);
    const ev = await loadEvent(id);
    if (!ev) return res.status(404).json({ error: 'That team spin could not be found.' });
    const r = T.join(ev, b, user);
    if (r.error) return res.status(400).json({ error: r.error, event: T.publicEvent(ev) });
    if (!r.already) {
      const saved = Object.assign({}, ev); delete saved.roster;
      await db.setDoc(evKey(id), saved);
      await notify(ev, r.member);
    }
    return res.status(200).json({ me: strip(r.member), already: !!r.already, event: T.publicEvent(ev) });
  }
  if (b.action === 'confirm-now') {
    /* the joiner left the spin page without spinning: send their confirmation now, with the spin step */
    const who = await spinner(req, b);
    if (!who) return res.status(200).json({ ok: true });
    try { await summitConfirm({ email: who.email, ref: b.interestRef }); } catch (e) { console.error('summit confirm', e && e.message); }
    return res.status(200).json({ ok: true });
  }
  if (b.action === 'wildcard') {
    const admin = auth.requireAdmin(req, res); if (!admin) return;
    const id = cleanId(b.event || T.SUMMIT.id);
    const ev = await loadEvent(id);
    if (!ev) return res.status(404).json({ error: 'That team spin could not be found.' });
    const r = T.setWildTeam(ev, b.team);
    if (r.error) return res.status(400).json({ error: r.error });
    const saved = Object.assign({}, ev); delete saved.roster;
    await db.setDoc(evKey(id), saved);
    if (b.team && r.member && r.member.email) {
      try {
        await sendEmail({ to: r.member.email, subject: 'Your Wild Card team: the ' + ev.teams[b.team] + ', ' + ev.title,
          html: '<div style="font-family:sans-serif;color:#17323f"><h2 style="color:#063a63">You’re joining the ' + auth.escapeHtml(ev.teams[b.team]) + '!</h2><p>Hi ' + auth.escapeHtml(r.member.name) + ', the Wild Card has been decided: you’re on the ' + auth.escapeHtml(ev.teams[b.team]) + ' for ' + auth.escapeHtml(ev.title) + '.</p><p>Sight Seers Caribbean Adventures</p></div>' });
      } catch (e) { console.error('wild card email', e && e.message); }
    }
    return res.status(200).json({ event: T.publicEvent(ev) });
  }
  if (b.action === 'size') {
    const user = await spinner(req, b);
    if (!user) return res.status(401).json({ error: 'Please sign in again.', signIn: true });
    const id = cleanId(b.event || T.SUMMIT.id);
    const ev = await loadEvent(id);
    if (!ev) return res.status(404).json({ error: 'That team spin could not be found.' });
    const r = T.setSize(ev, user, b.size);
    if (r.error) return res.status(400).json({ error: r.error });
    const saved = Object.assign({}, ev); delete saved.roster;
    await db.setDoc(evKey(id), saved);
    await sizeEmail(ev, r.member);
    /* a new Summit joiner's confirmation goes once they have their team and size */
    try { await summitConfirm({ email: r.member.email, ref: b.interestRef }); } catch (e) { console.error('summit confirm', e && e.message); }
    return res.status(200).json({ me: strip(r.member), event: T.publicEvent(ev) });
  }
  /* ---- the owner's private balancing panel ---- */
  if (b.action === 'admin-list' || b.action === 'admin-set' || b.action === 'balance-preview' || b.action === 'balance-apply' || b.action === 'set-wild') {
    const admin = auth.requireAdmin(req, res); if (!admin) return;
    const id = cleanId(b.event || T.SUMMIT.id);
    const ev = await loadEvent(id);
    if (!ev) return res.status(404).json({ error: 'That team spin could not be found.' });
    /* gender stays internal: it is used to balance, never sent to the page */
    const people = () => T.adminView(ev).map(p => { const r = Object.assign({}, p, { ready: !!p.gender }); delete r.gender; return r; });
    const stats = assign => { const st = T.teamStats(ev, assign), out = {}; ['g', 'o'].forEach(t => { out[t] = { sizes: st[t].sizes, level: st[t].level }; }); return out; };
    const save = async () => { const saved = Object.assign({}, ev); delete saved.roster; await db.setDoc(evKey(id), saved); };
    if (b.action === 'admin-set') {
      const r = T.setPrivate(ev, Number(b.index), b);
      if (r.error) return res.status(400).json({ error: r.error });
      await save();
    }
    if (b.action === 'set-wild') {
      const r = T.setWildPerson(ev, Number(b.index));
      if (r.error) return res.status(400).json({ error: r.error });
      ev.wildTeam = T.suggestWildTeam(ev, T.adminView(ev)[Number(b.index)].gender);
      await save();
    }
    /* the Wild Card's suggested team, worked out after the balance so it evens out what is left */
    const wild = (ev.members || []).find(x => x.team === 'wc');
    const wildFor = assign => wild ? T.suggestWildTeam(ev, T.adminView(ev)[ev.members.indexOf(wild)].gender, assign) : '';
    if (b.action === 'balance-preview') {
      const r = T.balance(ev);
      if (r.error) return res.status(400).json({ error: r.error });
      return res.status(200).json({ people: people(), teams: ev.teams, proposal: { assign: r.assign, moves: r.moves }, now: stats(), after: stats(r.assign), wildTeam: ev.wildTeam || '', wildSuggest: wildFor(r.assign) });
    }
    if (b.action === 'balance-apply') {
      const r = T.applyAssign(ev, b.assign || {});
      if (r.error) return res.status(400).json({ error: r.error });
      if (wild && (b.wildTeam === 'g' || b.wildTeam === 'o') && b.wildTeam !== ev.wildTeam) {
        ev.wildTeam = b.wildTeam; ev.wildTeamAt = new Date().toISOString(); r.moved.push(wild);
      }
      await save();
      const e = auth.escapeHtml;
      for (const m of r.moved) {
        if (!m.email) continue;
        try {
          const mail = teamMoveEmail(ev, m);
          await sendEmail({ to: m.email, replyTo: 'info@sightseerscaribbean.com', subject: mail.subject, html: mail.html });
        } catch (err) { console.error('team balance email', err && err.message); }
      }
      return res.status(200).json({ moved: r.moved.map(m => m.name), people: people(), teams: ev.teams, now: stats(), event: T.publicEvent(ev), wildTeam: ev.wildTeam || '' });
    }
    return res.status(200).json({ people: people(), teams: ev.teams, now: stats(), size: ev.size, wildTeam: ev.wildTeam || '', wildSuggest: wildFor() });
  }
  return res.status(400).json({ error: 'Unknown request.' });
};

module.exports.teamMoveEmail = teamMoveEmail;
module.exports.teamFinalEmail = teamFinalEmail;
module.exports.wildCardEmail = wildCardEmail;
module.exports.finaliseSummit = finaliseSummit;
module.exports.sendFinalEmails = sendFinalEmails;
module.exports.wildCardUpdateEmail = wildCardUpdateEmail;
