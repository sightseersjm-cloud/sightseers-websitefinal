/* Meeting estimates: cost from the rate card, price at the margin, never blocking an inquiry. */
const est = require('../api/_lib/estimate');
const trip = require('../api/_lib/trip');
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } };

// vans: 10-seaters, with a 6-seater for a small remainder
ok(JSON.stringify(est.vans(12)) === '{"ten":1,"six":1}' && JSON.stringify(est.vans(18)) === '{"ten":2,"six":0}' && JSON.stringify(est.vans(5)) === '{"ten":0,"six":1}', 'van plan');

// a planning request with named activities and dates
const summary = ['Destination: Jamaica', 'Package: Leaders in Jamaica', 'Start date: 2027-03-10', 'End date: 2027-03-14', 'Guests: 12', 'Budget: 15000', "Notes: Dunn's River, catamaran and Martha Brae rafting"].join('\n');
const inq = est.fromInquiry('planning', { summary });
ok(inq.guests === 12 && inq.days === 4 && inq.budget === 15000, 'reads guests, days and budget from the summary');
const e = est.build(inq);
const keys = e.lines.map(l => l.key);
ok(['dunns', 'catLunch', 'martha', 'transfer10', 'transfer6', 'driver', 'guideTip', 'raftTip'].every(k => keys.includes(k)), 'activities, transfers, drivers and tips are costed: ' + keys.join(','));
ok(e.lines.find(l => l.key === 'martha').qty === 6, 'rafting is per raft of 2');
ok(e.flagship && e.recommended.margin === 0.35, 'a flagship program is priced at 35%');
ok(Math.abs(e.cost - e.lines.reduce((s, l) => s + l.amount, 0)) < 0.01, 'cost is the sum of its lines');
e.tiers.forEach(t => ok(t.perPerson * e.guests >= e.cost / (1 - t.margin) - 0.01 && t.perPerson % 5 === 0, 'tier ' + t.name + ' meets its margin, rounded up to $5'));
ok(e.tiers[0].margin === 0.25, 'the floor is 25%');
ok(Math.abs(e.plan.reduce((s, p) => s + p[1], 0) - e.recommended.total) < 0.01, 'payment plan adds to the price');
ok(e.leaderFree > e.recommended.perPerson, 'leader-free price spreads one place over the rest');

// a booking naming nothing priceable gets the starter itinerary, standard margin, 4 days assumed
const b = est.build(est.fromInquiry('booking', { guests: 8, tourName: 'Something special' }));
ok(b.starter && b.daysAssumed && !b.flagship && b.recommended.margin === 0.30 && b.tiers.length === 3, 'starter itinerary at 30% with a premium option');

// private partner rates override the public card
const p = est.build(inq, { dunns: 18 });
ok(p.lines.find(l => l.key === 'dunns').unitCost === 18 && p.partnerRates && p.cost < e.cost, 'partner rates override');

// a rate book: routes by stay area, and a bigger day vehicle (made-up numbers, not real rates)
const book = { 'transfer6:Negril': 111, 'transfer6:Ocho Rios': 99, driver: { cost: 77, seats: 12, title: 'Van with driver, full day' } };
ok(est.areaOf('Villa in Negril') === 'Negril' && est.areaOf('') === 'Ocho Rios' && est.areaOf('Negril day, staying Ocho Rios') === 'Ocho Rios', 'stay area');
const n = est.build({ guests: 12, days: 3, text: "Rick's Cafe", baseText: 'Hotel in Negril' }, book);
const nt = n.lines.filter(l => /^transfer/.test(l.key));
ok(nt.length === 1 && nt[0].key === 'transfer6:Negril' && nt[0].qty === 4 && nt[0].amount === 444 && /Negril/.test(nt[0].title), 'Negril: two 6-seat vans each way at the book rate');
const dv = n.lines.find(l => l.key === 'driver');
ok(dv.unitCost === 77 && dv.qty === 1 && dv.title === 'Van with driver, full day', 'one 12-seat van for 12 guests');
const o = est.build({ guests: 8, days: 2, text: "Dunn's River", baseText: '' }, book);
ok(!o.lines.some(l => l.key === 'transfer10') && o.lines.find(l => l.key === 'transfer6:Ocho Rios').qty === 4 && o.area === 'Ocho Rios', 'with a book of 6-seaters, 8 guests take two 6-seat vans');
ok(est.build({ guests: 8, days: 2, text: 'x' }).lines.some(l => l.key === 'transfer10'), 'without a book, the public 10-seat van');
process.env.PARTNER_RATES = JSON.stringify({ dunns: 5 });
est.load({ getDoc: async () => ({ rates: { bluehole: 6 } }) }).then(r => ok(r.dunns === 5 && r.bluehole === 6, 'private rates from the host setting and storage'));

// group trip builder: Jamaica only, and the owner sees what the guest was shown
const gt = est.fromInquiry('group-trip', { country: 'Jamaica', guests: 10, items: ['ATV, River Rafting & Blue Hole Combo'], audience: 'mba', quote: { subtotal: 4000, perPerson: 400 }, prefs: { budget: '9000' } });
const g = est.build(gt);
ok(g.flagship && g.guestSaw.total === 4000 && g.lines.some(l => l.key === 'atv') && g.lines.some(l => l.key === 'bluehole'), 'builder trip: flagship MBA, items matched, guest price carried');
ok(!est.isJamaica('Barbados') && est.isJamaica('Jamaica') && est.isJamaica(''), 'other islands are skipped');

// the email
const m = est.email(e, { ref: 'PR-TEST01', label: 'Custom trip request', rows: [['Reference', 'PR-TEST01']] }, trip);
ok(/\[PR-TEST01\] Estimate for meeting: 12 guests, quote US\$[\d,]+\.00 pp/.test(m.subject), 'subject: ' + m.subject);
ok(/What to charge/.test(m.html) && /What it costs us/.test(m.html) && /Deposit to confirm \(30%\)/.test(m.html) && /2 December 2026/.test(m.html), 'email sections and rate date');
ok(!/commission/i.test(m.html), 'house style: no "commission"');

// never throws
est.notifyOwner('planning', null, {}).then(r => {
  console.log(fails ? fails + ' failed' : 'estimate: all passed');
  process.exit(fails ? 1 : 0);
});
