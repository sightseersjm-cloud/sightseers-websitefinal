/* Website security: a durable record of sign-ins to team accounts (owner, admins and staff), a lockout that holds
   across servers, and the weekly security brief to the owner. Guest accounts are not recorded.
   Nothing here ever reads or prints a secret's value: settings are checked for presence only. */
const db = require('./db');

const EVENTS = 'security-events';
const KEEP_DAYS = 90, KEEP_MAX = 2000;
const LOCK_FAILS = 8, LOCK_WINDOW = 15 * 60 * 1000;
const DAY = 86400000;
const isTeam = u => !!u && (u.role === 'admin' || u.role === 'staff');

async function record(ev) {
  try {
    const now = Date.now();
    const list = (await db.getCollection(EVENTS)).filter(e => now - Date.parse(e.at) < KEEP_DAYS * DAY);
    list.push(Object.assign({ at: new Date(now).toISOString() }, ev));
    await db.setCollection(EVENTS, list.slice(-KEEP_MAX));
  } catch (e) { console.error('security record', e && e.message); }
}

/* a team account with too many wrong passwords in 15 minutes is locked for the rest of the window, on every server */
async function locked(email) {
  try {
    const now = Date.now(), em = String(email || '').toLowerCase();
    const fails = (await db.getCollection(EVENTS)).filter(e => e.type === 'signin-fail' && e.email === em && now - Date.parse(e.at) < LOCK_WINDOW);
    return fails.length >= LOCK_FAILS;
  } catch (e) { return false; }
}

// the settings the site needs to be safe; checked for presence only
const REQUIRED = [
  ['JWT_SECRET', 'Sign-in tokens are signed with their own secret'],
  ['CRON_SECRET', 'Only the host can run the daily and weekly jobs'],
  ['STRIPE_WEBHOOK_SECRET', 'Card payment notices are checked as genuinely from Stripe', 'STRIPE_SECRET_KEY'],
  ['RESEND_API_KEY', 'Emails can be sent']
];

function brief({ users, events, env, now }) {
  now = now || new Date();
  env = env || {};
  const t = now.getTime(), week = e => t - Date.parse(e.at || e.createdAt) < 7 * DAY;
  const team = (users || []).filter(isTeam);
  const fmt = u => ({ name: u.name || '(no name)', email: u.email, role: u.role, twoStep: !!u.totpEnabled, disabled: !!u.disabled, lastSignInAt: u.lastSignInAt || '' });

  const settings = REQUIRED.filter(r => !r[2] || env[r[2]]).map(r => ({ name: r[0], why: r[1], ok: !!env[r[0]] }));
  const active = team.filter(u => !u.disabled);
  const noTwoStep = active.filter(u => !u.totpEnabled).map(fmt);
  const newTeam = team.filter(u => week(u)).map(fmt);
  const idle = active.filter(u => !u.lastSignInAt || t - Date.parse(u.lastSignInAt) > 90 * DAY).filter(u => !u.createdAt || t - Date.parse(u.createdAt) > 30 * DAY).map(fmt);

  const ev = events || [];
  const fails = ev.filter(e => e.type === 'signin-fail' && week(e));
  const byAccount = {};
  fails.forEach(e => { const k = e.email; byAccount[k] = byAccount[k] || { email: k, count: 0, countries: new Set() }; byAccount[k].count++; if (e.country) byAccount[k].countries.add(e.country); });
  const failed = Object.values(byAccount).map(x => ({ email: x.email, count: x.count, countries: Array.from(x.countries) })).sort((a, b) => b.count - a.count);
  const lockouts = ev.filter(e => e.type === 'lockout' && week(e)).length;

  // a sign-in to a team account from a country that account has not signed in from before
  const seen = {};
  ev.filter(e => e.type === 'signin' && !week(e) && e.country).forEach(e => { (seen[e.email] = seen[e.email] || new Set()).add(e.country); });
  const newPlaces = [];
  ev.filter(e => e.type === 'signin' && week(e) && e.country).forEach(e => {
    const s = seen[e.email] = seen[e.email] || new Set();
    if (s.size && !s.has(e.country)) newPlaces.push({ email: e.email, country: e.country, at: e.at });
    s.add(e.country);
  });
  const signins = ev.filter(e => e.type === 'signin' && week(e)).length;
  const newGuests = (users || []).filter(u => !isTeam(u) && week(u)).length;

  const actions = [];
  settings.filter(s => !s.ok).forEach(s => actions.push({ level: 'urgent', text: 'Set ' + s.name + ' in the host settings. ' + s.why + '.' }));
  newPlaces.forEach(p => actions.push({ level: 'urgent', text: p.email + ' signed in from ' + p.country + ' for the first time. If that was not them, switch the account off and change its password.' }));
  newTeam.forEach(u => actions.push({ level: 'check', text: 'New ' + u.role + ' account: ' + u.name + ' (' + u.email + '). Confirm you added it.' }));
  failed.filter(f => f.count >= 5).forEach(f => actions.push({ level: 'check', text: f.count + ' wrong passwords on ' + f.email + ' this week' + (f.countries.length ? ' (from ' + f.countries.join(', ') + ')' : '') + '.' }));
  noTwoStep.forEach(u => actions.push({ level: 'advice', text: 'Turn on two-step sign-in for ' + u.name + ' (' + u.email + ').' }));
  idle.forEach(u => actions.push({ level: 'advice', text: u.name + ' (' + u.email + ') has not signed in for 90 days. Switch the account off if they no longer need it.' }));

  return { at: now.toISOString(), settings, team: team.map(fmt), noTwoStep, newTeam, idle, failed, lockouts, newPlaces, signins, newGuests, actions };
}

function email(b, opts) {
  const trip = require('./trip');
  const esc = trip.esc, name = (opts && opts.name) || 'Sight Seers Security';
  const td = 'padding:7px 10px;border-bottom:1px solid #e6edf2;font-size:13px';
  const urgent = b.actions.filter(a => a.level === 'urgent').length;
  const dot = l => l === 'urgent' ? '#d93025' : l === 'check' ? '#ef8731' : '#4fae3f';
  const acts = b.actions.length ? '<ul style="padding-left:18px;font-size:14px;line-height:1.6">' + b.actions.map(a => `<li><b style="color:${dot(a.level)}">${a.level === 'urgent' ? 'Urgent' : a.level === 'check' ? 'Check' : 'Advice'}:</b> ${esc(a.text)}</li>`).join('') + '</ul>' : '<p style="font-size:14px">Nothing needs your attention this week.</p>';
  const teamRows = b.team.map(u => `<tr><td style="${td}">${esc(u.name)}<br><span style="color:#5a6b78;font-size:12px">${esc(u.email)}</span></td><td style="${td}">${u.role === 'admin' ? 'Admin' : 'Staff'}</td><td style="${td}">${u.disabled ? 'Switched off' : u.twoStep ? 'On' : '<b style="color:#d93025">Off</b>'}</td><td style="${td}">${u.lastSignInAt ? esc(u.lastSignInAt.slice(0, 10)) : 'Never'}</td></tr>`).join('');
  const setRows = b.settings.map(s => `<tr><td style="${td}">${esc(s.why)}</td><td style="${td};text-align:right">${s.ok ? '<span style="color:#2f7d22">In place</span>' : '<b style="color:#d93025">Missing</b>'}</td></tr>`).join('');
  const failRows = b.failed.length ? b.failed.map(f => `<tr><td style="${td}">${esc(f.email)}</td><td style="${td};text-align:right">${f.count}</td><td style="${td}">${esc(f.countries.join(', ') || 'Unknown')}</td></tr>`).join('') : `<tr><td style="${td}" colspan="3">None</td></tr>`;
  const body = `
    <p style="font-size:15px;margin:0 0 10px">${urgent ? '<b style="color:#d93025">' + urgent + ' urgent item' + (urgent > 1 ? 's' : '') + ' this week.</b>' : '<b>No urgent issues this week.</b>'} ${b.signins} team sign-in${b.signins === 1 ? '' : 's'}, ${b.failed.reduce((s, f) => s + f.count, 0)} wrong password${b.failed.reduce((s, f) => s + f.count, 0) === 1 ? '' : 's'}${b.lockouts ? ', ' + b.lockouts + ' lockout' + (b.lockouts > 1 ? 's' : '') : ''} and ${b.newGuests} new guest account${b.newGuests === 1 ? '' : 's'}.</p>
    <h3 style="color:#063a63;margin:16px 0 6px;font-size:16px">What to do</h3>${acts}
    <h3 style="color:#063a63;margin:16px 0 6px;font-size:16px">Who can get into Admin</h3>
    <table style="border-collapse:collapse;width:100%"><tr style="color:#5a6b78;font-size:12px"><td style="${td}">Account</td><td style="${td}">Role</td><td style="${td}">Two-step</td><td style="${td}">Last sign-in</td></tr>${teamRows}</table>
    <h3 style="color:#063a63;margin:16px 0 6px;font-size:16px">Wrong passwords on team accounts this week</h3>
    <table style="border-collapse:collapse;width:100%"><tr style="color:#5a6b78;font-size:12px"><td style="${td}">Account</td><td style="${td};text-align:right">Tries</td><td style="${td}">From</td></tr>${failRows}</table>
    <h3 style="color:#063a63;margin:16px 0 6px;font-size:16px">Website safety settings</h3>
    <table style="border-collapse:collapse;width:100%">${setRows}</table>
    <p style="margin:18px 0 0;font-size:13px;color:#5a6b78">${esc(name)}<br><span style="font-size:11px">An AI security assistant. It watches and advises; it never changes accounts or settings by itself.</span></p>`;
  const subject = (urgent ? '⚠ ' : '') + 'Weekly security brief: ' + (b.actions.length ? b.actions.length + ' to action' + (urgent ? ', ' + urgent + ' urgent' : '') : 'all clear');
  return { subject, html: trip.shell('Your weekly security brief', body, ' ') };
}

module.exports = { record, locked, brief, email, isTeam, REQUIRED, LOCK_FAILS, EVENTS };
