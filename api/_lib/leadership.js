/* The Sight Seers leadership team: the org chart, the weekly leadership brief and the CEO's approval queue.
   The C-suite are AI advisers. They read the site's own records, recommend, and put proposals in front of the CEO.
   Nothing a proposal describes happens until the CEO approves it in Admin, Leadership, and even then a person carries it out.
   The brief is pure: give it the records and a date and it returns the figures, the proposals and the email. */
const db = require('./db');

const APPROVALS = 'ceo-approvals';
const DAY = 86400000;
const KEEP = 500;

/* ---------- the org chart ---------- */
const TEAM = [
  { id: 'ceo', name: 'Office of the CEO', lead: 'Daine', title: 'Chief Executive Officer', approves: true,
    remit: 'Sets the direction, approves every proposal, signs off prices, spending, partnerships and anything a guest will see.',
    teams: [{ name: 'Chief of Staff', who: 'Morgan', does: 'Runs the leadership rhythm, gathers proposals from every department and prepares the CEO\'s decisions each week.' }] },
  { id: 'sales', name: 'Sales', lead: 'Marcus', title: 'Chief Revenue Officer',
    remit: 'Turns enquiries into booked trips and grows repeat and partner business.',
    teams: [
      { name: 'Group and Corporate Sales', does: 'Answers group, celebration and company retreat requests, books discovery calls and sends quotes.' },
      { name: 'Partnerships', does: 'Universities, MBA programs, Greek life, travel advisors and community leaders who bring groups.' },
      { name: 'Client Success', does: 'Looks after booked groups and repeat guests, the Travel Club and referrals.' }] },
  { id: 'marketing', name: 'Marketing', lead: 'Simone', title: 'Chief Marketing Officer',
    remit: 'Builds the brand and fills the pipeline: website, search, social, email, reviews and campaigns.',
    teams: [
      { name: 'Brand and Content', does: 'Website copy, blog, photos and video, social posts and the Sight Seers voice.' },
      { name: 'Growth and Digital', does: 'Search (SEO), paid ads, email campaigns, website visitors and what turns them into requests.' },
      { name: 'Reviews and Community', does: 'Guest reviews, Island Memories and word of mouth.' }] },
  { id: 'communications', name: 'Public Relations and Communications', lead: 'Camille', title: 'Director of Public Relations and Communications',
    remit: 'The company\'s public voice: press and media, announcements, partner and sponsor communications, and protecting the reputation when something goes wrong.',
    teams: [
      { name: 'Media and Press', does: 'Press releases, travel and business media, journalists and influencers, awards and features.' },
      { name: 'Partner and Corporate Communications', does: 'Announcements with sponsors, universities, tourism boards and partners, and the company story.' },
      { name: 'Crisis and Reputation', does: 'Statements and guest messages when something goes wrong (weather, safety, delays), and public replies to reviews.' }] },
  { id: 'operations', name: 'Operations', lead: 'Andre', title: 'Chief Operating Officer',
    remit: 'Delivers every trip safely and on time, with the right suppliers, transport, guides and paperwork.',
    teams: [
      { name: 'Trip Delivery', does: 'Run sheets, pickups, guides and the day itself; waivers and arrival details before every trip.' },
      { name: 'Suppliers and Transport', does: 'Villas, tour operators, yacht and transport partners, rates and contracts.' },
      { name: 'Guest Care', does: 'Questions before and during the trip, problems on the day and how they are put right.' }] },
  { id: 'experience', name: 'Guest Experience and Product', lead: 'Nadine', title: 'Chief Experience Officer (tourism)',
    remit: 'Designs what Sight Seers sells, to the standard of the Caribbean\'s best tour operators and hotels.',
    teams: [
      { name: 'Itinerary and Product Design', does: 'Tours, packages, flagship programs and how each day of a trip feels.' },
      { name: 'Flagship Programs', does: 'Seven Shores MBA Voyages, Leaders in Jamaica, Seven Shores Society, Shore Leave and Seven Shores Offsite: program sheets, selling seasons, proposals and follow-up.' },
      { name: 'Destinations and Standards', does: 'Island partners, licensing and safety standards, and quality checks on every experience.' }] },
  { id: 'finance', name: 'Finance', lead: 'Jake', title: 'Chief Financial Officer',
    remit: 'Cash, invoices, receipts, pricing and margins, forecasts and clean books for the accountant.',
    teams: [
      { name: 'Accounts and Collections', does: 'Invoices, receipts, reconciliation and overdue accounts.' },
      { name: 'Planning and Analysis', does: 'Trip costing, margins, the 13-week cash forecast and the monthly close.' }] },
  { id: 'strategy', name: 'Strategy', lead: 'Priya', title: 'Chief Strategy Officer',
    remit: 'Where Sight Seers should grow next: markets, products, pricing position and the yearly plan.',
    teams: [
      { name: 'Market Research', does: 'Demand by destination and group type, competitors and travel trends.' },
      { name: 'Planning and Growth', does: 'The yearly plan, goals for each department and new lines of business.' }] },
  { id: 'technology', name: 'Technology', lead: 'Kofi', title: 'Chief Technology Officer',
    remit: 'The website, Admin, bookings and payments systems, data and automations.',
    teams: [
      { name: 'Website and Admin', does: 'The public site, booking and checkout, and the Admin screens the team uses.' },
      { name: 'Data and Automation', does: 'Reports, automations and the AI assistants.' },
      { name: 'Product Design', does: 'How the website, Admin, booking flow, emails and newsletter look and feel: simple, calm, mobile first and on brand.' }] },
  { id: 'security', name: 'Security', lead: 'Josh', title: 'Chief Information Security Officer',
    remit: 'Keeps accounts, payments and guests\' data safe.',
    teams: [
      { name: 'Application Security', does: 'Checks website changes for security problems before they go live.' },
      { name: 'Security Operations', does: 'Hosting and secrets hygiene, sign-in monitoring and incident response.' }] }
];
const DEPT = Object.fromEntries(TEAM.map(d => [d.id, d]));
const leadOf = id => { const d = DEPT[id]; return d ? d.lead + ', ' + d.title : 'Leadership team'; };

/* ---------- small helpers ---------- */
const jm = d => new Date(d.getTime() - 5 * 3600000);                 // Jamaica is UTC-5 all year
const ymd = d => jm(d).toISOString().slice(0, 10);
const dayNum = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY : null; };
const ageDays = (iso, now) => (now.getTime() - Date.parse(iso)) / DAY;
const within = (iso, now, a, b) => { const t = ageDays(iso, now); return t >= a && t < b; };
const pct = (a, b) => b ? Math.round((a - b) / b * 100) : null;
const guestsOf = b => Math.max(1, parseInt(b.guests, 10) || 1);
const tripName = b => String(b.tourName || b.stayName || (b.type === 'group' ? 'Group trip' : 'Trip')).slice(0, 80);
const top = (counts, n) => Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, n);

function brief({ bookings = [], invoices = [], clubTrips = [], interests = [], reviews = [], analytics = [], planning = [], groupTrips = [], waivers = [], now = new Date() }) {
  const today = dayNum(ymd(now));
  const proposals = [];
  const propose = (dept, key, title, why, priority) => proposals.push({ dept, key: dept + ':' + key, title, why, priority: priority || 'normal' });
  const reqs = bookings.filter(b => b.createdAt);
  const thisWeek = reqs.filter(b => within(b.createdAt, now, 0, 7)), lastWeek = reqs.filter(b => within(b.createdAt, now, 7, 14));
  const last30 = reqs.filter(b => within(b.createdAt, now, 0, 30));
  const extra = planning.filter(p => p.createdAt && within(p.createdAt, now, 0, 7)).length + groupTrips.filter(g => g.createdAt && within(g.createdAt, now, 0, 7)).length;

  /* Sales */
  const waiting = reqs.filter(b => b.status === 'pending' && !b.callBookedAt && ageDays(b.createdAt, now) >= 2 && ageDays(b.createdAt, now) <= 30);
  const bigGroups = reqs.filter(b => b.status === 'pending' && guestsOf(b) >= 10 && ageDays(b.createdAt, now) <= 30).sort((a, b) => guestsOf(b) - guestsOf(a));
  const confirmed30 = last30.filter(b => b.status === 'confirmed').length;
  const sales = {
    requests: thisWeek.length, lastWeek: lastWeek.length, change: pct(thisWeek.length, lastWeek.length), otherRequests: extra,
    conversion30: last30.length ? Math.round(confirmed30 / last30.length * 100) : null, confirmed30, requests30: last30.length,
    waiting: waiting.map(b => ({ name: b.name, trip: tripName(b), guests: guestsOf(b), days: Math.floor(ageDays(b.createdAt, now)) })),
    bigGroups: bigGroups.slice(0, 5).map(b => ({ name: b.name, trip: tripName(b), guests: guestsOf(b) }))
  };
  if (waiting.length) propose('sales', 'waiting-' + ymd(now), 'Contact ' + waiting.length + ' request' + (waiting.length > 1 ? 's' : '') + ' still waiting 2+ days for a reply',
    'Speed decides most group bookings. Sales will call or email each one this week with the discovery call link. ' + (waiting.length > 3 ? 'Switching on "Follow up with quiet requests" in Automations would catch these automatically.' : ''), waiting.length > 3 ? 'high' : 'normal');
  if (bigGroups.length) propose('sales', 'big-' + bigGroups.map(b => b.id).slice(0, 3).join('-'), 'Give the ' + bigGroups.length + ' group request' + (bigGroups.length > 1 ? 's' : '') + ' of 10+ guests a personal quote within 48 hours',
    'Large groups are the most valuable requests (largest: ' + guestsOf(bigGroups[0]) + ' guests for ' + tripName(bigGroups[0]) + '). The CRO will prepare each quote from the meeting estimate for your approval before it is sent.', 'high');
  if (sales.conversion30 !== null && last30.length >= 5 && sales.conversion30 < 20) propose('sales', 'conversion-' + ymd(now).slice(0, 7), 'Review why only ' + sales.conversion30 + '% of requests became bookings in 30 days',
    'Sales will review the last 30 days of requests (response time, quote, price, dates) and bring three changes to lift bookings.');

  /* Marketing */
  const days = analytics.map(a => a || {});
  const sumKey = (list, k) => list.reduce((n, d) => n + (Number(d[k]) || 0), 0);
  const vNow = sumKey(days.slice(0, 7), 'site_visit'), vPrev = sumKey(days.slice(7, 14), 'site_visit');
  const counted = days.some(d => Object.keys(d).some(k => k.indexOf('site_') === 0));
  const sources = {}, countries = {};
  days.slice(0, 7).forEach(d => Object.keys(d).forEach(k => {
    if (k.indexOf('site_ref|') === 0) sources[k.slice(9)] = (sources[k.slice(9)] || 0) + d[k];
    if (k.indexOf('site_ctry|') === 0) countries[k.slice(10)] = (countries[k.slice(10)] || 0) + d[k];
  }));
  const pendingReviews = reviews.filter(r => r.status === 'pending');
  const live = reviews.filter(r => r.status === 'approved');
  const recentReviews = live.filter(r => r.createdAt && ageDays(r.createdAt, now) <= 30);
  const marketing = {
    counted, visits: vNow, lastWeek: vPrev, change: pct(vNow, vPrev), requestRate: vNow ? Math.round(thisWeek.length / vNow * 1000) / 10 : null,
    sources: top(sources, 5), countries: top(countries, 5),
    reviews: live.length, rating: live.length ? Math.round(live.reduce((s, r) => s + (Number(r.rating) || 0), 0) / live.length * 10) / 10 : null,
    pendingReviews: pendingReviews.length, newReviews30: recentReviews.length
  };
  if (!counted) propose('marketing', 'visits-on', 'Switch on visitor counting so marketing can measure what works',
    'Without visitor numbers we cannot see which campaigns and pages bring requests. Set VISIT_COUNTING to "on" in the host settings; it counts visits without collecting personal data.', 'high');
  if (pendingReviews.length) propose('marketing', 'reviews-' + pendingReviews.map(r => r.id).slice(0, 3).join('-'), 'Publish or hide ' + pendingReviews.length + ' guest review' + (pendingReviews.length > 1 ? 's' : '') + ' waiting in Admin, Reviews',
    'Fresh reviews are the strongest reason a new group books. Marketing has checked they are waiting; you choose what is published.');
  if (!recentReviews.length && live.length < 50) propose('marketing', 'review-drive-' + ymd(now).slice(0, 7), 'Run a review drive with past guests this month',
    'No new reviews in 30 days. Marketing will draft a short thank-you email asking recent travellers for a review, for your approval before it is sent.');
  if (counted && vNow >= 50 && marketing.requestRate !== null && marketing.requestRate < 1) propose('marketing', 'conversion-' + ymd(now).slice(0, 7), 'Improve how many visitors send a request (' + marketing.requestRate + '% this week)',
    'Marketing and Technology will propose clearer calls to action on the busiest pages, tested one change at a time.');

  /* Operations */
  const upcoming = bookings.filter(b => b.status === 'confirmed' && (b.date || b.checkIn)).map(b => ({ b, d: dayNum(b.date || b.checkIn) - today })).filter(x => x.d >= 0 && x.d <= 14);
  const signed = new Set(waivers.map(w => String(w.email || '').toLowerCase()));
  const noWaiver = upcoming.filter(x => !signed.has(String(x.b.email || '').toLowerCase()));
  const tripsSoon = clubTrips.filter(t => t.startDate && t.status !== 'draft' && t.status !== 'cancelled').map(t => ({ t, d: dayNum(t.startDate) - today })).filter(x => x.d >= 0 && x.d <= 30);
  const signups = id => interests.filter(i => i.tripId === id && i.status !== 'cancelled' && i.status !== 'waitlist').reduce((n, i) => n + (parseInt(i.partySize, 10) || 1), 0);
  const operations = {
    trips14: upcoming.map(x => ({ name: x.b.name, trip: tripName(x.b), guests: guestsOf(x.b), inDays: x.d })),
    noWaiver: noWaiver.length,
    clubTrips: tripsSoon.map(x => ({ title: x.t.title, inDays: x.d, travellers: signups(x.t.id) }))
  };
  if (upcoming.length) propose('operations', 'runsheets-' + ymd(now), 'Confirm suppliers, transport and guides for ' + upcoming.length + ' trip' + (upcoming.length > 1 ? 's' : '') + ' in the next 14 days',
    'Operations will reconfirm every supplier, pickup time and guide in writing and share a run sheet for each trip.' + (noWaiver.length ? ' ' + noWaiver.length + ' of them have no signed waiver yet; the team will chase them.' : ''), noWaiver.length ? 'high' : 'normal');

  /* Guest experience and product */
  const asked = {};
  last30.forEach(b => { const k = tripName(b); asked[k] = (asked[k] || 0) + 1; });
  const low = live.filter(r => (Number(r.rating) || 5) <= 3 && r.createdAt && ageDays(r.createdAt, now) <= 30);
  const experience = { mostRequested: top(asked, 5), lowRatings: low.length };
  if (low.length) propose('experience', 'low-' + low.map(r => r.id).slice(0, 3).join('-'), 'Follow up ' + low.length + ' review' + (low.length > 1 ? 's' : '') + ' of 3 stars or less',
    'The Chief Experience Officer will contact each guest, find what went wrong and bring a fix for the experience or the supplier.', 'high');
  if (experience.mostRequested.length && experience.mostRequested[0][1] >= 3) propose('experience', 'star-' + ymd(now).slice(0, 7) + '-' + experience.mostRequested[0][0].slice(0, 20), 'Build a premium version of "' + experience.mostRequested[0][0] + '"',
    'It is the most requested experience this month (' + experience.mostRequested[0][1] + ' requests). A private or upgraded version would lift the average spend.');

  /* Strategy */
  const byMonth = {};
  reqs.filter(b => ageDays(b.createdAt, now) <= 92).forEach(b => { const m = String(b.createdAt).slice(0, 7); byMonth[m] = (byMonth[m] || 0) + 1; });
  const byType = {};
  last30.forEach(b => { const t = b.type || 'tour'; byType[t] = (byType[t] || 0) + 1; });
  const avgGroup = last30.length ? Math.round(last30.reduce((n, b) => n + guestsOf(b), 0) / last30.length * 10) / 10 : null;
  const strategy = { months: Object.entries(byMonth).sort(), byType: top(byType, 6), avgGroup };
  const firstMonday = jm(now).getUTCDay() === 1 && jm(now).getUTCDate() <= 7;
  if (firstMonday) propose('strategy', 'monthly-' + ymd(now).slice(0, 7), 'Monthly strategy review: where to focus in ' + new Date(now).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' }),
    'Strategy will bring a one-page review: demand by destination and group type, what sold, pricing position against competitors, and the three priorities for the month, each with an owner.');

  /* Finance (a pointer: the full brief is Jake's) */
  const owed = invoices.filter(i => i.status === 'sent').length;
  const finance = { openInvoices: owed };

  return { at: now.toISOString(), sales, marketing, operations, experience, strategy, finance, proposals };
}

/* ---------- the approval queue ---------- */
const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);

/* adds proposals to the queue; one with the same key that is already waiting or was decided is not added again */
async function queue(proposals, by) {
  const list = await db.getCollection(APPROVALS);
  const keys = new Set(list.map(x => x.key).filter(Boolean));
  const fresh = [];
  (proposals || []).forEach(p => {
    if (!DEPT[p.dept] || (p.key && keys.has(p.key))) return;
    const item = { id: 'ap_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), key: p.key || '', dept: p.dept, from: leadOf(p.dept),
      title: clean(p.title, 160), why: clean(p.why, 1200), priority: p.priority === 'high' ? 'high' : 'normal', status: 'pending', by: by || 'weekly brief', createdAt: new Date().toISOString() };
    if (!item.title) return;
    if (item.key) keys.add(item.key);
    fresh.push(item);
  });
  if (fresh.length) await db.setCollection(APPROVALS, list.concat(fresh).slice(-KEEP));
  return fresh;
}

const DECISIONS = { approved: 'Approved', declined: 'Declined', changes: 'Changes asked', done: 'Done' };
async function decide(id, decision, note, who) {
  if (!DECISIONS[decision]) return { error: 'Choose approve, decline or ask for changes.' };
  const list = await db.getCollection(APPROVALS);
  const item = list.find(x => x.id === id);
  if (!item) return { error: 'We could not find that proposal.' };
  if (decision === 'done' && item.status !== 'approved') return { error: 'Only an approved proposal can be marked done.' };
  item.status = decision;
  item.note = clean(note, 1000);
  item[decision === 'done' ? 'doneAt' : 'decidedAt'] = new Date().toISOString();
  item[decision === 'done' ? 'doneBy' : 'decidedBy'] = clean(who, 120);
  await db.setCollection(APPROVALS, list);
  return { item };
}

/* ---------- the email to the CEO ---------- */
function email(b, opts) {
  const trip = require('./trip');
  const esc = trip.esc;
  const site = ((opts && opts.site) || 'https://www.sightseerscaribbean.com').replace(/\/+$/, '');
  const h = t => '<h3 style="color:#063a63;margin:18px 0 6px;font-size:16px">' + esc(t) + '</h3>';
  const li = a => a.length ? '<ul style="padding-left:18px;margin:4px 0 8px;font-size:14px;line-height:1.6">' + a.map(x => '<li>' + x + '</li>').join('') + '</ul>' : '';
  const ch = c => c == null ? '' : ' (' + (c >= 0 ? '+' : '') + c + '% on last week)';
  const s = b.sales, m = b.marketing, o = b.operations, x = b.experience, g = b.strategy;
  const props = b.proposals;
  const body =
    '<p style="font-size:15px;margin:0 0 10px"><b>' + (props.length ? props.length + ' proposal' + (props.length > 1 ? 's' : '') + ' for your decision this week.' : 'No new proposals this week.') + '</b> Each one waits for you in Admin, Leadership. Nothing is done until you approve it.</p>' +
    (props.length ? li(props.map(p => '<b>' + esc(DEPT[p.dept].name) + (p.priority === 'high' ? ' (priority)' : '') + ':</b> ' + esc(p.title))) : '') +
    h('Sales · ' + DEPT.sales.lead) + li([
      s.requests + ' new requests this week' + ch(s.change) + (s.otherRequests ? ', plus ' + s.otherRequests + ' group and planning requests' : ''),
      s.conversion30 == null ? 'No requests in the last 30 days yet' : s.conversion30 + '% of the last 30 days\' requests are booked (' + s.confirmed30 + ' of ' + s.requests30 + ')',
      s.waiting.length + ' waiting 2+ days for a reply' + (s.waiting.length ? ': ' + s.waiting.slice(0, 5).map(w => esc(w.name) + ' (' + esc(w.trip) + ', ' + w.guests + ')').join('; ') : '')]) +
    h('Marketing · ' + DEPT.marketing.lead) + li([
      m.counted ? m.visits + ' website visits this week' + ch(m.change) + (m.requestRate != null ? ', ' + m.requestRate + '% sent a request' : '') : 'Visitor counting is off, so there are no visit numbers yet',
      m.sources.length ? 'Top sources: ' + m.sources.map(e => esc(e[0]) + ' ' + e[1]).join(', ') : '',
      m.countries.length ? 'Top countries: ' + m.countries.map(e => esc(e[0]) + ' ' + e[1]).join(', ') : '',
      m.reviews + ' published reviews' + (m.rating ? ', average ' + m.rating + ' stars' : '') + (m.pendingReviews ? ', ' + m.pendingReviews + ' waiting for you' : '')].filter(Boolean)) +
    h('Operations · ' + DEPT.operations.lead) + li([
      o.trips14.length + ' confirmed trip' + (o.trips14.length === 1 ? '' : 's') + ' in the next 14 days' + (o.noWaiver ? ', ' + o.noWaiver + ' without a signed waiver' : ''),
      o.clubTrips.length ? 'Travel Club trips in the next 30 days: ' + o.clubTrips.map(t => esc(t.title) + ' in ' + t.inDays + ' days, ' + t.travellers + ' travelling').join('; ') : 'No Travel Club trips in the next 30 days']) +
    h('Guest Experience · ' + DEPT.experience.lead) + li([
      x.mostRequested.length ? 'Most requested this month: ' + x.mostRequested.map(e => esc(e[0]) + ' (' + e[1] + ')').join(', ') : 'No requests this month yet',
      x.lowRatings ? x.lowRatings + ' review' + (x.lowRatings > 1 ? 's' : '') + ' of 3 stars or less in 30 days' : 'No low ratings in 30 days']) +
    h('Strategy · ' + DEPT.strategy.lead) + li([
      g.months.length ? 'Requests by month: ' + g.months.map(e => esc(e[0]) + ' ' + e[1]).join(', ') : 'Not enough history yet',
      g.avgGroup ? 'Average group size this month: ' + g.avgGroup + ' guests' : '',
      g.byType.length ? 'By kind: ' + g.byType.map(e => esc(e[0]) + ' ' + e[1]).join(', ') : ''].filter(Boolean)) +
    h('Finance and Security') + li(['Jake\'s weekly finance brief and the weekly security brief come separately' + (b.finance.openInvoices ? '; ' + b.finance.openInvoices + ' invoices are open' : '') + '.']) +
    '<p style="margin:20px 0 0"><a href="' + esc(site) + '/manage" style="background:#0d5371;color:#fff;padding:11px 20px;border-radius:8px;text-decoration:none;display:inline-block;font-weight:700">Review and approve in Admin</a></p>' +
    '<p style="margin:18px 0 0;font-size:13px;color:#5a6b78">Morgan, Chief of Staff, for the Sight Seers leadership team<br><span style="font-size:11px">The leadership team are AI advisers. They read the website\'s records and recommend; they never send, spend or change anything by themselves.</span></p>';
  const subject = 'Leadership brief: ' + (props.length ? props.length + ' proposal' + (props.length > 1 ? 's' : '') + ' for your approval' : 'no new proposals');
  return { subject, html: trip.shell('Your weekly leadership brief', body, ' ') };
}

/* the records the brief reads; the visitor counters are one small file per day */
async function gather(now) {
  now = now || new Date();
  const [bookings, invoices, clubTrips, interests, reviews, planning, groupTrips, waivers] = await Promise.all(
    ['bookings', 'invoices', 'club-trips', 'club-interests', 'reviews', 'planning-requests', 'group-trips', 'signed-waivers'].map(c => db.getCollection(c).catch(() => [])));
  const analytics = [];
  for (let i = 0; i < 14; i++) analytics.push(await db.getDoc('analytics-' + new Date(now.getTime() - i * DAY).toISOString().slice(0, 10)).catch(() => null));
  return { bookings, invoices, clubTrips, interests, reviews, planning, groupTrips, waivers, analytics, now };
}

module.exports = { TEAM, DEPT, APPROVALS, DECISIONS, brief, queue, decide, email, gather, leadOf };
