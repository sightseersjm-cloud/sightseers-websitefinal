/* The weekly finance brief: money in by currency, ageing of what is owed, reconciliation gaps and the month close. */
const fin = require('../api/_lib/finance');
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } };
const item = (unit, qty) => ({ description: 'Trip', qty: qty || 1, unit });

// Monday 7 December 2026, 9am Jamaica time (14:00 UTC): the first Monday of the month, so last month's close is included
const now = new Date('2026-12-07T14:00:00Z');
const invoices = [
  { id: 'i1', number: 'SS-2026-001', customerName: 'Ana', status: 'sent', dueOn: '2026-12-20', items: [item(1000)] },          // not yet due
  { id: 'i2', number: 'SS-2026-002', customerName: 'Ben', status: 'sent', dueOn: '2026-11-20', items: [item(500)] },           // 17 days late
  { id: 'i3', number: 'SS-2026-003', customerName: 'Cy', status: 'sent', dueOn: '2026-09-01', items: [item(250)] },            // 97 days late
  { id: 'i4', number: 'SS-2026-004', customerName: 'Di', status: 'paid', paidAt: '2026-12-02T10:00:00Z', issuedOn: '2026-11-15', items: [item(800)] }, // paid, no receipt
  { id: 'i5', number: 'SS-2026-005', customerName: 'Ed', status: 'paid', paidAt: '2026-11-10T10:00:00Z', issuedOn: '2026-11-01', items: [item(300)] }, // paid, has a receipt
  { id: 'i6', number: 'SS-2026-006', customerName: 'Flo', status: 'draft', createdAt: '2026-11-30T10:00:00Z', items: [item(90)] } // stale draft
];
const receipts = [
  { id: 'r1', number: 'SS-2026-R0001', status: 'valid', invoiceId: 'i5', currency: 'USD', amountReceived: 300, receivedOn: '2026-11-10', customerName: 'Ed' },
  { id: 'r2', number: 'SS-2026-R0002', status: 'valid', currency: 'JMD', amountReceived: 50000, receivedOn: '2026-12-03', customerName: 'Gus' },   // this week, J$, no invoice
  { id: 'r3', number: 'SS-2026-R0003', status: 'valid', currency: 'USD', amountReceived: 120, receivedOn: '2026-12-05', customerName: 'Hal', invoiceId: 'x' },
  { id: 'r4', number: 'SS-2026-R0004', status: 'void', currency: 'USD', amountReceived: 999, receivedOn: '2026-12-04', voidedAt: '2026-12-05T10:00:00Z', customerName: 'Ivy' }
];
const bookings = [
  { name: 'Jo', email: 'jo@x.com', status: 'confirmed', tourName: 'Blue Hole', date: '2026-12-20' },   // no invoice
  { name: 'Ana', email: 'ana@x.com', status: 'confirmed', tourName: 'Dunn\'s River' },
  { name: 'Kim', email: 'kim@x.com', status: 'pending' }
];
invoices[0].customerEmail = 'ana@x.com';
const b = fin.brief({ invoices, receipts, bookings, now });

ok(b.cash.week.USD === 120 && b.cash.week.JMD === 50000, 'cash this week, US$ and J$ apart, voids left out');
ok(b.cash.month.USD === 120 && b.cash.year.USD === 420, 'month and year to date');
ok(b.owed === 1750, 'total owed is every sent, unpaid invoice');
ok(b.aging.current.length === 1 && b.aging.d30.length === 1 && b.aging.d60plus.length === 1, 'ageing buckets');
ok(b.paidNoReceipt.length === 1 && b.paidNoReceipt[0].number === 'SS-2026-004', 'a paid invoice with no receipt is flagged');
ok(b.staleDrafts.length === 1, 'a draft unsent for a week is flagged');
ok(b.voidedThisWeek.length === 1 && b.unlinked.length === 1 && b.unlinked[0].number === 'SS-2026-R0002', 'voids and unlinked receipts this week');
ok(b.notInvoiced.length === 1 && b.notInvoiced[0].name === 'Jo', 'a confirmed booking with no invoice is a revenue leak');
ok(b.close && b.close.month === 'November 2026' && b.close.cash.USD === 300 && b.close.invoicedCount === 2, 'the first Monday closes last month');
ok(b.actions.length === 5, 'five actions: 60+ days, reminders, receipts, drafts, leaks (' + b.actions.length + ')');
const m = fin.email(b);
ok(/^Jake's November 2026 close/.test(m.subject) && /5 to action/.test(m.subject), 'the subject says the close and the count');
ok(/J\$50,000/.test(m.html) && /US\$1,750\.00/.test(m.html), 'currencies are shown apart, in full');

// an ordinary Monday with everything in order
const calm = fin.brief({ invoices: [{ id: 'a', status: 'paid', items: [item(10)] }], receipts: [{ id: 'z', status: 'valid', invoiceId: 'a', currency: 'USD', amountReceived: 10, receivedOn: '2026-12-10' }], bookings: [], now: new Date('2026-12-14T14:00:00Z') });
ok(!calm.close && calm.actions.length === 0 && /all reconciled/.test(fin.email(calm).subject), 'a calm week: no close, nothing to action');

console.log(fails ? fails + ' failed' : 'finance: all passed');
process.exit(fails ? 1 : 0);
