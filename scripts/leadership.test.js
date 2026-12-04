/* The leadership team: the weekly brief, the CEO's approval queue, and that only the CEO can see or decide.
   Run with:  npm run test:leadership */
const path = require('path');
const store = {};
const dbPath = require.resolve(path.join(__dirname, '../api/_lib/db'));
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  getCollection: async n => JSON.parse(JSON.stringify(store[n] || [])),
  setCollection: async (n, v) => { store[n] = JSON.parse(JSON.stringify(v)); },
  getDoc: async n => store[n] || null, setDoc: async (n, v) => { store[n] = v; }
} };
const lead = require('../api/_lib/leadership');
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const now = new Date('2026-12-07T14:00:00Z');   // a Monday, the first of the month in Jamaica
const ago = d => new Date(now.getTime() - d * 86400000).toISOString();
const ymd = d => new Date(now.getTime() + d * 86400000).toISOString().slice(0, 10);

(async () => {
  const bookings = [
    { id: 'b1', name: 'Ann Lee', email: 'a@x.com', tourName: 'Dunn\'s River', guests: 4, status: 'pending', createdAt: ago(3) },
    { id: 'b2', name: 'Big Group', email: 'b@x.com', tourName: 'Island Group Cruise', guests: 24, status: 'pending', createdAt: ago(1) },
    { id: 'b3', name: 'Cal', email: 'c@x.com', tourName: 'Dunn\'s River', guests: 6, status: 'confirmed', date: ymd(5), createdAt: ago(10) },
    { id: 'b4', name: 'Dee', email: 'd@x.com', tourName: 'Dunn\'s River', guests: 2, status: 'pending', createdAt: ago(9), callBookedAt: ago(8) }
  ];
  const reviews = [{ id: 'r1', rating: 5, status: 'approved', createdAt: ago(40) }, { id: 'r2', rating: 2, status: 'approved', createdAt: ago(4) }, { id: 'r3', rating: 5, status: 'pending', createdAt: ago(2) }];
  const analytics = [{ site_visit: 40, 'site_ref|google': 30, 'site_ctry|US': 25 }].concat(Array.from({ length: 13 }, (x, i) => i < 6 ? { site_visit: 10 } : { site_visit: 5 }));
  const b = lead.brief({ bookings, reviews, analytics, waivers: [], clubTrips: [{ id: 't1', title: 'Summit', startDate: ymd(10), status: 'open' }], interests: [{ tripId: 't1', partySize: 2 }, { tripId: 't1', status: 'cancelled' }], now });

  ok(b.sales.requests === 2 && b.sales.lastWeek === 2, 'requests this week and last week');
  ok(b.sales.waiting.length === 1 && b.sales.waiting[0].name === 'Ann Lee', 'only the unanswered request 2+ days old is waiting (not one with a call booked, not one a day old)');
  ok(b.sales.bigGroups.length === 1 && b.sales.bigGroups[0].guests === 24, 'a group of 10+ is flagged');
  ok(b.marketing.counted && b.marketing.visits === 100 && b.marketing.sources[0][0] === 'google', 'visits this week and the top source');
  ok(b.marketing.pendingReviews === 1 && b.marketing.rating === 3.5, 'reviews waiting and the average rating');
  ok(b.operations.trips14.length === 1 && b.operations.noWaiver === 1, 'a confirmed trip in 14 days with no waiver');
  ok(b.operations.clubTrips[0].travellers === 2, 'Travel Club travellers leave out cancelled sign-ups');
  ok(b.experience.lowRatings === 1 && b.experience.mostRequested[0][0] === 'Dunn\'s River', 'low ratings and the most requested experience');
  const depts = b.proposals.map(p => p.dept);
  ['sales', 'marketing', 'operations', 'experience', 'strategy'].forEach(d => ok(depts.includes(d), d + ' makes a proposal'));
  ok(b.proposals.every(p => lead.DEPT[p.dept] && p.key && p.title), 'every proposal has a department, a key and a title');
  ok(lead.brief({ now: new Date('2026-12-08T14:00:00Z') }).proposals.every(p => p.dept !== 'strategy'), 'the strategy review is only on the first Monday of the month');
  ok(lead.brief({ analytics: [], now }).proposals.some(p => p.key === 'marketing:visits-on'), 'with no visitor numbers, marketing asks for counting to be switched on');

  /* the queue */
  const first = await lead.queue(b.proposals);
  ok(first.length === b.proposals.length && first.every(x => x.status === 'pending'), 'proposals join the queue as waiting');
  ok((await lead.queue(b.proposals)).length === 0, 'the same proposals are not added twice');
  ok((await lead.queue([{ dept: 'nobody', title: 'x' }, { dept: 'sales', title: '' }])).length === 0, 'an unknown department or an empty title is refused');
  const id = first[0].id;
  ok((await lead.decide(id, 'done')).error, 'a waiting proposal cannot be marked done');
  ok((await lead.decide(id, 'maybe')).error, 'an unknown decision is refused');
  const r = await lead.decide(id, 'approved', 'Yes, today', 'Daine');
  ok(r.item && r.item.status === 'approved' && r.item.note === 'Yes, today' && r.item.decidedBy === 'Daine', 'the CEO approves with a note');
  ok((await lead.decide(id, 'done', '', 'Daine')).item.status === 'done', 'an approved proposal is marked done');
  ok((await lead.queue(b.proposals)).length === 0, 'a decided proposal does not come back next week');

  /* the email */
  const m = lead.email(b, {});
  ok(/proposals? for your approval/.test(m.subject) && m.html.includes('Review and approve in Admin') && m.html.includes('AI advisers'), 'the email asks for approval in Admin and says the team are AI advisers');
  ok(!lead.email(lead.brief({ bookings: [{ name: '<script>x', tourName: '<b>', status: 'pending', createdAt: ago(3) }], now }), {}).html.includes('<script>x'), 'names in the email are escaped');

  /* access: the endpoint is for the CEO only */
  const src = require('fs').readFileSync(path.join(__dirname, '../api/_handlers/leadership.js'), 'utf8');
  ok(/await requireOwner\(req, res\);\s*\n\s*if \(!user\) return;/.test(src) && src.indexOf('requireOwner') < src.indexOf("req.method === 'GET'"), 'every request needs the owner sign-in before anything is read');
  ok(lead.TEAM.filter(d => d.approves).length === 1 && lead.TEAM.find(d => d.approves).id === 'ceo', 'only the CEO approves');

  console.log(fails ? '\n' + fails + ' FAILED' : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})();
