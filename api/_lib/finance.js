/**
 * The weekly finance brief: the numbers an accountant would put in front of the owner every Monday.
 * Pure functions: give it the invoices, receipts and bookings and a date, and it returns the figures and the email.
 * Money is never mixed across currencies: invoices are in US$, receipts in US$ or J$, and each is totalled on its own.
 * On the first Monday of a month it adds last month's close.
 */
const inv = require('./invoice');
const R = require('./receipt');
const trip = require('./trip');

const DAY = 86400000;
const jm = d => new Date(d.getTime() - 5 * 3600000);                 // Jamaica is UTC-5 all year
const ymd = d => jm(d).toISOString().slice(0, 10);
const dayNum = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY : null; };
const money = (n, cur) => R.money ? R.money(n, cur || 'USD') : (cur === 'JMD' ? 'J$' : 'US$') + Number(n || 0).toFixed(2);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const invTotal = i => inv.totals(i.items || [], i.discount).total;
const recDate = r => String(r.receivedOn || r.issuedOn || r.createdAt || '').slice(0, 10);
const recAmt = r => Number(r.amountReceived) || 0;

/* adds an amount into a { USD: n, JMD: n } bucket */
function add(b, cur, n) { b[cur] = (b[cur] || 0) + n; return b; }
function fmtBucket(b) { const parts = ['USD', 'JMD'].filter(c => b[c]).map(c => money(b[c], c)); return parts.length ? parts.join(' + ') : money(0, 'USD'); }

function brief({ invoices = [], receipts = [], bookings = [], now = new Date() }) {
  const today = dayNum(ymd(now));
  const monday = jm(now).getUTCDay() === 1;
  const monthStart = ymd(now).slice(0, 8) + '01', yearStart = ymd(now).slice(0, 5) + '01-01';
  const weekAgo = today - 7;
  const valid = receipts.filter(r => r.status !== 'void');

  /* cash in */
  const cash = { week: {}, month: {}, year: {} };
  valid.forEach(r => {
    const d = recDate(r), n = dayNum(d), cur = r.currency === 'JMD' ? 'JMD' : 'USD';
    if (n == null) return;
    if (n > weekAgo && n <= today) add(cash.week, cur, recAmt(r));
    if (d >= monthStart) add(cash.month, cur, recAmt(r));
    if (d >= yearStart) add(cash.year, cur, recAmt(r));
  });

  /* money owed: sent invoices not yet paid, by how late they are */
  const open = invoices.filter(i => i.status === 'sent');
  const aging = { current: [], d30: [], d60: [], d60plus: [] };
  open.forEach(i => {
    const late = i.dueOn ? today - dayNum(i.dueOn) : 0;
    const row = { number: i.number, customer: i.customerName, total: invTotal(i), dueOn: i.dueOn || '', late };
    (late <= 0 ? aging.current : late <= 30 ? aging.d30 : late <= 60 ? aging.d60 : aging.d60plus).push(row);
  });
  const sum = a => a.reduce((n, x) => n + x.total, 0);
  const owed = sum(open.map(i => ({ total: invTotal(i) })));
  const largest = open.map(i => ({ number: i.number, customer: i.customerName, total: invTotal(i), dueOn: i.dueOn })).sort((a, b) => b.total - a.total).slice(0, 5);

  /* reconciliation: things that do not match up */
  const recByInvoice = new Set(valid.map(r => r.invoiceId).filter(Boolean));
  const paidNoReceipt = invoices.filter(i => i.status === 'paid' && !recByInvoice.has(i.id)).map(i => ({ number: i.number, customer: i.customerName, total: invTotal(i), paidAt: String(i.paidAt || '').slice(0, 10) }));
  const drafts = invoices.filter(i => i.status === 'draft').map(i => ({ number: i.number, customer: i.customerName, total: invTotal(i), age: today - dayNum(String(i.createdAt || '').slice(0, 10)) }));
  const staleDrafts = drafts.filter(d => d.age >= 3);
  const voidedThisWeek = receipts.filter(r => r.status === 'void' && dayNum(String(r.voidedAt || r.updatedAt || '').slice(0, 10)) > weekAgo).map(r => ({ number: r.number, customer: r.customerName }));
  const unlinked = valid.filter(r => !r.invoiceId && !r.legacy && dayNum(recDate(r)) > weekAgo).map(r => ({ number: r.number, customer: r.customerName, amount: recAmt(r), currency: r.currency }));

  /* revenue leaks: confirmed bookings nobody has invoiced */
  const invEmails = new Set(invoices.map(i => String(i.customerEmail || '').toLowerCase()).filter(Boolean));
  const recEmails = new Set(valid.map(r => String(r.customerEmail || '').toLowerCase()).filter(Boolean));
  const notInvoiced = bookings.filter(b => b.status === 'confirmed' && b.email && !invEmails.has(String(b.email).toLowerCase()) && !recEmails.has(String(b.email).toLowerCase()))
    .map(b => ({ name: b.name, trip: b.tourName || b.stayName || 'trip', date: b.date || b.checkIn || '' }));

  /* month-end close: the first Monday of a month looks back at last month */
  let close = null;
  if (monday && Number(ymd(now).slice(8, 10)) <= 7) {
    const d = new Date(Date.UTC(+ymd(now).slice(0, 4), +ymd(now).slice(5, 7) - 2, 1));
    const lm = d.toISOString().slice(0, 7), label = d.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
    const lmCash = {}; valid.filter(r => recDate(r).slice(0, 7) === lm).forEach(r => add(lmCash, r.currency === 'JMD' ? 'JMD' : 'USD', recAmt(r)));
    const invoiced = invoices.filter(i => i.status !== 'draft' && String(i.issuedOn || '').slice(0, 7) === lm);
    close = { month: label, cash: lmCash, receipts: valid.filter(r => recDate(r).slice(0, 7) === lm).length, invoicedCount: invoiced.length, invoiced: sum(invoiced.map(i => ({ total: invTotal(i) }))), owedAtClose: owed };
  }

  const actions = [];
  if (aging.d60plus.length) actions.push(aging.d60plus.length + ' invoice' + (aging.d60plus.length > 1 ? 's are' : ' is') + ' more than 60 days overdue: call these customers this week.');
  if (aging.d30.length || aging.d60.length) actions.push('Send a reminder on the ' + (aging.d30.length + aging.d60.length) + ' invoice' + (aging.d30.length + aging.d60.length > 1 ? 's' : '') + ' 1 to 60 days overdue.');
  if (paidNoReceipt.length) actions.push('Issue receipts for ' + paidNoReceipt.length + ' paid invoice' + (paidNoReceipt.length > 1 ? 's' : '') + ', so every payment has a receipt on file.');
  if (staleDrafts.length) actions.push(staleDrafts.length + ' draft invoice' + (staleDrafts.length > 1 ? 's have' : ' has') + ' not been sent for 3+ days: send or delete.');
  if (notInvoiced.length) actions.push(notInvoiced.length + ' confirmed booking' + (notInvoiced.length > 1 ? 's have' : ' has') + ' no invoice or receipt: invoice them so nothing goes unpaid.');

  return { date: ymd(now), monday, cash, owed, aging, largest, paidNoReceipt, drafts, staleDrafts, voidedThisWeek, unlinked, notInvoiced, close, actions };
}

/* the email, in the Sight Seers design */
function email(b) {
  const h3 = t => '<h3 style="margin:22px 0 6px;color:#063a63;font-size:16px;font-family:Georgia,\'Times New Roman\',serif">' + t + '</h3>';
  const row = (k, v, strong) => '<tr><td style="padding:7px 0;color:#5b6b76;border-bottom:1px solid #eef2f4">' + k + '</td><td style="padding:7px 0;text-align:right;border-bottom:1px solid #eef2f4;' + (strong ? 'font-weight:700;color:#063a63' : 'color:#17323f') + '">' + v + '</td></tr>';
  const table = rows => '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px">' + rows.join('') + '</table>';
  const list = items => items.length ? '<ul style="margin:4px 0 0;padding-left:20px;font-size:14px;color:#17323f">' + items.join('') + '</ul>' : '<p style="margin:4px 0 0;font-size:14px;color:#5b6b76">None.</p>';
  const a = b.aging;
  let body = '<p>Good morning. Here is where the money stands this week.</p>';
  if (b.actions.length) body += '<div style="margin:16px 0;padding:14px 18px;border-radius:12px;background:#fff7ec;border:1px solid #f3d3a6">' +
    '<div style="font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#b4600f">This week, please</div>' +
    '<ol style="margin:8px 0 0;padding-left:20px;font-size:14px;color:#17323f">' + b.actions.map(x => '<li style="margin:3px 0">' + esc(x) + '</li>').join('') + '</ol></div>';
  else body += '<p style="padding:12px 16px;border-radius:12px;background:#f4fbf6;border:1px solid #dde8df">Everything reconciles. Nothing needs you this week.</p>';
  body += h3('Cash received') + table([row('Last 7 days', fmtBucket(b.cash.week), true), row('Month to date', fmtBucket(b.cash.month)), row('Year to date', fmtBucket(b.cash.year))]);
  body += h3('Owed to you') + table([row('Not yet due', money(a.current.reduce((n, x) => n + x.total, 0)) + ' (' + a.current.length + ')'), row('1 to 30 days late', money(a.d30.reduce((n, x) => n + x.total, 0)) + ' (' + a.d30.length + ')'),
    row('31 to 60 days late', money(a.d60.reduce((n, x) => n + x.total, 0)) + ' (' + a.d60.length + ')'), row('Over 60 days late', money(a.d60plus.reduce((n, x) => n + x.total, 0)) + ' (' + a.d60plus.length + ')'), row('Total owed', money(b.owed), true)]);
  if (b.largest.length) body += '<p style="margin:12px 0 2px;font-size:13px;color:#5b6b76">Largest balances</p>' + list(b.largest.map(x => '<li>' + esc(x.customer) + ': ' + esc(x.number) + ', ' + money(x.total) + (x.dueOn ? ', due ' + esc(x.dueOn) : '') + '</li>'));
  body += h3('Paid, but no receipt yet') + list(b.paidNoReceipt.map(x => '<li>' + esc(x.customer) + ': ' + esc(x.number) + ', ' + money(x.total) + (x.paidAt ? ', paid ' + esc(x.paidAt) : '') + '</li>'));
  body += h3('Confirmed bookings with no invoice') + list(b.notInvoiced.map(x => '<li>' + esc(x.name) + ': ' + esc(x.trip) + (x.date ? ' on ' + esc(x.date) : '') + '</li>'));
  if (b.drafts.length) body += h3('Draft invoices not sent') + list(b.drafts.map(x => '<li>' + esc(x.customer) + ': ' + esc(x.number) + ', ' + money(x.total) + ' (' + x.age + ' days)</li>'));
  if (b.unlinked.length) body += h3('Receipts this week not linked to an invoice') + list(b.unlinked.map(x => '<li>' + esc(x.customer) + ': ' + esc(x.number) + ', ' + money(x.amount, x.currency) + '</li>'));
  if (b.voidedThisWeek.length) body += h3('Receipts voided this week') + list(b.voidedThisWeek.map(x => '<li>' + esc(x.customer) + ': ' + esc(x.number) + '</li>'));
  if (b.close) body += h3(esc(b.close.month) + ' close') + table([row('Cash received', fmtBucket(b.close.cash), true), row('Receipts issued', String(b.close.receipts)),
    row('Invoiced', money(b.close.invoiced) + ' (' + b.close.invoicedCount + ')'), row('Owed now', money(b.close.owedAtClose))]);
  body += '<p style="margin:22px 0 0;font-size:12px;color:#8a99a3">US$ and J$ are totalled separately and never converted. Figures come from the invoices and receipts in Admin.</p>';
  const subject = (b.close ? b.close.month + ' close and weekly finance brief' : 'Weekly finance brief') + (b.actions.length ? ': ' + b.actions.length + ' to action' : ': all reconciled');
  /* signed by Jake, the name the owner gave the finance assistant (an AI assistant, not a licensed accountant) */
  const sign = '<p style="margin:18px 0 0;font-size:13px;color:#5a6b78">Jake, Sight Seers Finance<br><span style="font-size:11px">Jake is an AI finance assistant, not a licensed accountant. Tax and filing questions go to your accountant.</span></p>';
  return { subject: 'Jake\'s ' + subject.replace(/^Weekly/, 'weekly'), html: trip.shell('Your finance brief from Jake', body + sign, ' ') };
}

module.exports = { brief, email };
