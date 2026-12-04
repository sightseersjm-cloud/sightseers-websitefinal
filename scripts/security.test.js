/* Website security: the weekly brief, the durable lockout, and that guests are never recorded. */
const sec = require('../api/_lib/security');
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } };
const now = new Date('2026-12-07T14:00:00Z');
const ago = d => new Date(now.getTime() - d * 86400000).toISOString();

const users = [
  { id: 'o', name: 'Owner', email: 'owner@x.com', role: 'admin', totpEnabled: true, lastSignInAt: ago(1), createdAt: ago(400) },
  { id: 's1', name: 'New Staff', email: 'new@x.com', role: 'staff', createdAt: ago(2) },
  { id: 's2', name: 'Old Staff', email: 'old@x.com', role: 'staff', lastSignInAt: ago(200), createdAt: ago(300) },
  { id: 's3', name: 'Gone', email: 'gone@x.com', role: 'staff', disabled: true, createdAt: ago(300) },
  { id: 'g1', name: 'Guest', email: 'g@x.com', role: 'guest', createdAt: ago(3) },
  { id: 'g2', name: 'Guest 2', email: 'g2@x.com', role: 'guest', createdAt: ago(30) }
];
const events = [
  { type: 'signin', email: 'owner@x.com', country: 'JM', at: ago(20) },
  { type: 'signin', email: 'owner@x.com', country: 'JM', at: ago(1) },
  { type: 'signin', email: 'owner@x.com', country: 'RU', at: ago(0.5) },
  ...Array.from({ length: 6 }, () => ({ type: 'signin-fail', email: 'owner@x.com', country: 'RU', at: ago(0.6) })),
  { type: 'lockout', email: 'owner@x.com', at: ago(0.6) },
  { type: 'signin-fail', email: 'old@x.com', at: ago(10) }   // outside the week
];
const b = sec.brief({ users, events, env: { JWT_SECRET: 'x', CRON_SECRET: 'x', RESEND_API_KEY: 'x', STRIPE_SECRET_KEY: 'x' }, now });

ok(b.team.length === 4 && b.newGuests === 1, 'team accounts listed, new guests counted');
ok(b.noTwoStep.map(u => u.email).join() === 'new@x.com,old@x.com', 'active team without two-step (not the switched-off one)');
ok(b.newTeam.length === 1 && b.newTeam[0].email === 'new@x.com', 'a new staff account this week');
ok(b.idle.length === 1 && b.idle[0].email === 'old@x.com', 'idle for 90 days, and a 2-day-old account is not idle');
ok(b.failed.length === 1 && b.failed[0].count === 6 && b.failed[0].countries[0] === 'RU', 'wrong passwords this week, with country');
ok(b.lockouts === 1 && b.signins === 2, 'lockouts and sign-ins this week');
ok(b.newPlaces.length === 1 && b.newPlaces[0].country === 'RU', 'a sign-in from a new country');
ok(b.settings.find(s => s.name === 'STRIPE_WEBHOOK_SECRET').ok === false, 'a missing setting is flagged');
const urgent = b.actions.filter(a => a.level === 'urgent');
ok(urgent.length === 2, 'urgent: the missing setting and the new country (' + urgent.length + ')');

const m = sec.email(b, { name: 'Test Lead' });
ok(/^⚠ Weekly security brief: \d+ to action, 2 urgent$/.test(m.subject), 'subject: ' + m.subject);
ok(/Test Lead/.test(m.html) && /Who can get into Admin/.test(m.html) && !/x\.com.*x\.com.*JWT_SECRET=/.test(m.html), 'email body');
ok(!/'x'|value/i.test(JSON.stringify(b.settings)), 'settings are checked for presence only, never their values');

// a calm week
const calm = sec.brief({ users: [users[0]], events: [], env: { JWT_SECRET: 1, CRON_SECRET: 1, RESEND_API_KEY: 1 }, now });
ok(calm.actions.length === 0 && /all clear/.test(sec.email(calm).subject), 'a calm week: all clear');
ok(!sec.isTeam({ role: 'guest' }) && sec.isTeam({ role: 'staff' }) && !sec.isTeam(null), 'only team accounts are recorded');

// the lockout reads the shared record
const db = require('../api/_lib/db');
const store = [];
db.getCollection = async () => store.slice();
db.setCollection = async (n, l) => { store.length = 0; store.push(...l); };
(async () => {
  for (let i = 0; i < sec.LOCK_FAILS - 1; i++) await sec.record({ type: 'signin-fail', email: 'owner@x.com' });
  ok(!(await sec.locked('Owner@x.com')), 'not locked one short of the limit');
  await sec.record({ type: 'signin-fail', email: 'owner@x.com' });
  ok(await sec.locked('owner@x.com'), 'locked at the limit, whatever the letter case');
  ok(!(await sec.locked('other@x.com')), 'other accounts are not locked');
  console.log(fails ? fails + ' failed' : 'security: all passed');
  process.exit(fails ? 1 : 0);
})();
