/* Meeting estimate for every trip inquiry: what the trip costs Sight Seers, and what to charge.
   Owner-only. The default rates below are PUBLIC retail prices found online (no accommodation);
   private partner rates are saved in the 'partner-rates' doc (never in code) and override them. */
const RATES_CHECKED = '2 December 2026';

// unit: person | vehicle | raft (2 guests) | group
const RATES = [
  { key: 'transfer10', title: 'Airport transfer MBJ to Ocho Rios, van up to 10, one way', cost: 275, unit: 'transfer' },
  { key: 'transfer6', title: 'Airport transfer MBJ to Ocho Rios, van up to 6, one way', cost: 175, unit: 'transfer' },
  { key: 'driver', title: 'Driver-guide, 6-hour tour day (vehicle up to 6)', cost: 330, unit: 'driver' },
  { key: 'guideTip', title: 'Guide tips', cost: 20, unit: 'driver' },
  { key: 'raftTip', title: 'Raft captain tips', cost: 15, unit: 'raftTip' },
  { key: 'clubArrive', title: 'Club MoBay arrival lounge', cost: 50, unit: 'person', match: /club mobay|vip lounge|fast.?track|lounge/i },
  { key: 'clubDepart', title: 'Club MoBay departure lounge', cost: 39, unit: 'person', match: /club mobay|vip lounge|fast.?track|lounge/i },
  { key: 'dunns', title: "Dunn's River Falls", cost: 25, unit: 'person', match: /dunn'?s|river falls/i },
  { key: 'bluehole', title: 'Blue Hole', cost: 25, unit: 'person', match: /blue hole|secret falls|island gully/i },
  { key: 'catLunch', title: 'Catamaran cruise with lunch', cost: 159, unit: 'person', match: /catamaran|yacht|boat (day|party|cruise)|party boat|sail/i, not: /sunset/i },
  { key: 'catSunset', title: 'Sunset catamaran', cost: 114, unit: 'person', match: /sunset (cruise|catamaran|sail|boat)/i },
  { key: 'mysticZip', title: 'Mystic Mountain, bobsled and zipline', cost: 139, unit: 'person', match: /mystic|bobsled/i },
  { key: 'zipline', title: 'Zipline (YS Falls)', cost: 45, unit: 'person', match: /zip.?line/i, not: /mystic|bobsled/i },
  { key: 'atv', title: 'ATV adventure', cost: 119, unit: 'person', match: /\batv|quad|dune buggy/i },
  { key: 'martha', title: 'Martha Brae bamboo rafting', cost: 99, unit: 'raft', match: /martha brae|bamboo raft|river raft|rafting/i, not: /rio grande/i },
  { key: 'rioGrande', title: 'Rio Grande rafting', cost: 100, unit: 'raft', match: /rio grande/i },
  { key: 'marley', title: 'Bob Marley Museum', cost: 30, unit: 'person', match: /marley|kingston|culture/i },
  { key: 'ysfalls', title: 'YS Falls', cost: 20, unit: 'person', match: /ys falls|south coast/i },
  { key: 'ricks', title: "Rick's Café (no cover)", cost: 0, unit: 'person', match: /rick'?s|negril|cliff/i }
];
// a starter itinerary for an inquiry that names no activities yet, so the owner still has numbers for the meeting
const STARTER = ['dunns', 'catLunch', 'bluehole'];

const FLAGSHIP = /\bmba\b|leaders in jamaica|seven shores|offsite|society|shore leave|executive|alumni weekend/i;
const MARGIN = { standard: 0.30, flagship: 0.35, floor: 0.25 };
const CARD_PCT = 0.029, CARD_FIXED = 0.30;

const r2 = n => Math.round(n * 100) / 100;
const up = (n, to) => Math.ceil(n / to - 1e-9) * to;   // round a price up to the next $5
const priceAt = (cost, margin) => cost / (1 - margin);

// vans for a group: as many 10-seaters as needed, with a 6-seater for a small remainder
function vans(g) {
  let ten = Math.floor(g / 10), rest = g % 10, six = 0;
  if (rest > 6) ten++; else if (rest > 0) six = 1;
  return { ten, six };
}

// read "Label: value" lines from the planning-form summary
function fields(text) {
  const out = {};
  String(text || '').split('\n').forEach(l => { const i = l.indexOf(':'); if (i > 0) out[l.slice(0, i).trim().toLowerCase()] = l.slice(i + 1).trim(); });
  return out;
}
function daysBetween(a, b) {
  const s = Date.parse(a), e = Date.parse(b);
  if (!(s > 0 && e > 0) || e < s) return 0;
  return Math.round((e - s) / 86400000);
}
function firstNumber(s) { const m = String(s || '').replace(/,/g, '').match(/\d+(\.\d+)?/); return m ? Number(m[0]) : 0; }

/* Turn any inquiry into the same shape: guests, days, the text that names activities, budget, flagship or not. */
function fromInquiry(kind, x) {
  x = x || {};
  if (kind === 'booking') {
    const days = daysBetween(x.date || x.checkIn, x.endDate || x.checkOut);
    return { country: 'Jamaica', baseText: [x.stayName, x.notes].join(' '), guests: Number(x.guests) || 1, days, text: [x.tourName, x.stayName, x.notes].join(' '), budget: 0, label: x.tourName || x.stayName || 'Booking', flagshipHint: '' };
  }
  if (kind === 'group-trip') {
    const p = x.prefs || {};
    return { country: x.country || 'Jamaica', baseText: p.notes || '', guestSaw: x.quote && x.quote.subtotal ? { total: x.quote.subtotal, perPerson: x.quote.perPerson } : null, guests: Number(x.guests) || 1, days: 0, text: [(x.items || []).join(' '), (p.interests || []).join(' '), p.notes].join(' '), budget: firstNumber(p.budget), label: 'Group trip builder', flagshipHint: x.audience === 'mba' ? 'MBA' : '' };
  }
  // planning request: a free-text summary
  const f = fields(x.summary);
  const guests = firstNumber(f['guests'] || f['number of travelers']) || 1;
  const days = daysBetween(f['start date'] || f['arrival date'], f['end date'] || f['return date']) || firstNumber(f['length of trip']);
  const text = [f['package'], f['experience type'], f['add-ons'], f['excursions in mind'], f['what are you seeking for your trip?'], f['notes'], f['additional requests / information'], f['do you require transportation?']].join(' ');
  return { country: f['destination'] || 'Jamaica', baseText: [f['desired pickup location'], f['housing accommodations'], f['destination']].join(' '), guests, days, text, budget: firstNumber(f['budget']), label: f['package'] || f['experience type'] || 'Custom trip request', flagshipHint: [f['package'], f['experience type']].join(' ') };
}

// where the group stays decides the airport route; Ocho Rios unless the inquiry says otherwise
const AREAS = [['Negril', /negril|seven mile/i], ['Montego Bay', /montego|mobay|rose hall|falmouth|sangster/i], ['Kingston', /kingston|blue mountain|norman manley/i], ['Ocho Rios', /ocho rios|ochi|st\.? ann|runaway bay/i]];
function areaOf(text) {
  const t = String(text || '');
  if (AREAS[3][1].test(t)) return 'Ocho Rios';
  const a = AREAS.find(x => x[1].test(t));
  return a ? a[0] : 'Ocho Rios';
}

/* The estimate. overrides: private partner rates, { key: cost } or { key: { cost, seats, title } }.
   Transfer keys can name the stay area, e.g. 'transfer6:Negril'. */
function build(inq, overrides) {
  const ov = overrides || {};
  const pick = k => { const o = ov[k]; if (o == null) return null; const c = typeof o === 'object' ? Number(o.cost) : Number(o); return c >= 0 ? Object.assign({ cost: c, partner: true }, typeof o === 'object' ? { seats: o.seats, title: o.title } : {}) : null; };
  const rate = k => { const base = RATES.find(x => x.key === k.split(':')[0]) || {}; const o = pick(k); return Object.assign({}, base, o ? Object.fromEntries(Object.entries(o).filter(e => e[1] !== undefined)) : {}); };
  const g = Math.max(1, Math.round(inq.guests || 1));
  const days = Math.min(21, Math.max(1, Math.round(inq.days || 4)));
  const daysAssumed = !(inq.days > 0);
  const text = String(inq.text || '');

  let picked = RATES.filter(r => r.match && r.match.test(text) && !(r.not && r.not.test(text))).map(r => r.key);
  const starter = !picked.length;
  if (starter) picked = STARTER.slice();
  // a guest who asks for a lounge gets both arrival and departure; keep each activity once
  picked = Array.from(new Set(picked));

  const lines = [];
  const add = (k, qty, qtyLabel) => { const r = rate(k); lines.push({ key: k, title: r.title, unitCost: r.cost, qty, qtyLabel, amount: r2(r.cost * qty), partner: !!r.partner }); };

  // airport transfers: the stay area's own route when a rate is saved for it, otherwise MBJ to Ocho Rios
  const area = areaOf(inq.baseText);
  const k6 = pick('transfer6:' + area) ? 'transfer6:' + area : 'transfer6';
  /* a 10-seat van only when the same source prices it: with a rate book that lists 6-seaters only, the group goes in 6-seaters */
  const k10 = pick('transfer10:' + area) ? 'transfer10:' + area : (pick(k6) ? (pick('transfer10') ? 'transfer10' : null) : 'transfer10');
  const routeTitle = (k, seats) => { const o = pick(k); return o && o.title ? o.title : 'Airport transfer MBJ to ' + (k.indexOf(':') > 0 ? area : 'Ocho Rios') + ', van up to ' + seats + ', one way'; };
  const addT = (k, n, seats) => { const r = rate(k); lines.push({ key: k, title: routeTitle(k, seats), unitCost: r.cost, qty: n * 2, qtyLabel: n + ' van' + (n > 1 ? 's' : '') + ' × 2 ways', amount: r2(r.cost * n * 2), partner: !!r.partner }); };
  if (k10) { const v = vans(g); if (v.ten) addT(k10, v.ten, 10); if (v.six) addT(k6, v.six, 6); }
  else addT(k6, Math.ceil(g / 6), 6);

  const rafts = Math.ceil(g / 2);
  let raftCount = 0;
  picked.forEach(k => {
    const r = rate(k);
    if (r.unit === 'raft') { add(k, rafts, rafts + ' rafts of 2'); raftCount += rafts; }
    else add(k, g, g + ' guests');
  });
  // ground days: one driver-guide per 6 guests for each day with a land tour (a catamaran day needs a transfer, not a full day)
  const landDays = Math.min(days, Math.max(1, picked.filter(k => k !== 'clubArrive' && k !== 'clubDepart').length));
  const seats = Number(rate('driver').seats) || 6;
  const drivers = Math.ceil(g / seats);
  add('driver', drivers * landDays, drivers + ' vehicle' + (drivers > 1 ? 's' : '') + ' × ' + landDays + ' day' + (landDays > 1 ? 's' : ''));
  add('guideTip', drivers * landDays, drivers * landDays + ' guide-days');
  if (raftCount) add('raftTip', raftCount, raftCount + ' rafts');

  const cost = r2(lines.reduce((s, l) => s + l.amount, 0));
  const flagship = FLAGSHIP.test(String(inq.flagshipHint || '') + ' ' + text);
  const target = flagship ? MARGIN.flagship : MARGIN.standard;
  const tier = (m, name) => {
    const pp = up(priceAt(cost / g, m), 5);
    return { name, margin: m, markup: r2(m / (1 - m)), perPerson: pp, total: pp * g, profit: r2(pp * g - cost) };
  };
  const tiers = [tier(MARGIN.floor, 'Lowest you should go'), tier(target, flagship ? 'Recommended (flagship)' : 'Recommended')];
  if (!flagship) tiers.push(tier(MARGIN.flagship, 'Premium ask'));
  const rec = tiers[1];
  const plan = [['Deposit to confirm (30%)', r2(rec.total * 0.30)], ['Second payment, 60 days out (40%)', r2(rec.total * 0.40)], ['Final balance, 30 days out (30%)', r2(rec.total - r2(rec.total * 0.30) - r2(rec.total * 0.40))]];
  // a free place for the group leader on 10 or more, carried by the others
  const leaderFree = g >= 10 ? up(rec.total / (g - 1), 5) : 0;
  const budgetFit = inq.budget > 0 ? { budget: inq.budget, perPersonIfTotal: r2(inq.budget / g), coversPct: Math.round(inq.budget / rec.total * 100), coversPctIfPerPerson: Math.round(inq.budget / rec.perPerson * 100) } : null;

  const missing = ['Accommodation (left out for now)', 'Meals beyond those listed', 'Travel insurance'];
  if (daysAssumed) missing.unshift('Trip length not given: priced as 4 days');

  return {
    guests: g, days, daysAssumed, starter, flagship, lines, cost, costPerPerson: r2(cost / g),
    country: inq.country || 'Jamaica', guestSaw: inq.guestSaw || null, area,
    tiers, recommended: rec, plan, leaderFree, budgetFit, missing,
    cardNote: 'Card payments: add ' + (CARD_PCT * 100).toFixed(1) + '% + US$' + CARD_FIXED.toFixed(2) + ' per charge on top, so each payment nets in full.',
    ratesChecked: RATES_CHECKED,
    partnerRates: lines.some(l => l.partner)
  };
}

function isJamaica(c) { return !c || /jamaica|ocho rios|montego|negril|kingston|not sure|any/i.test(String(c)); }

/* private rates: the owner's rate book, kept in the PARTNER_RATES setting on the host (never in code), then any saved in storage */
async function load(db) {
  let env = {};
  try { env = JSON.parse(process.env.PARTNER_RATES || '{}') || {}; } catch (e) { console.error('PARTNER_RATES is not valid JSON'); }
  let doc = {};
  try { const d = await db.getDoc('partner-rates'); doc = (d && d.rates) || {}; } catch (e) { /* optional */ }
  return Object.assign({}, env, doc);
}

/* Owner email */
function email(e, meta, trip) {
  const $ = n => 'US$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const esc = trip.esc;
  const td = 'padding:7px 10px;border-bottom:1px solid #e6edf2;font-size:13px';
  const costRows = e.lines.map(l => `<tr><td style="${td}">${esc(l.title)}${l.partner ? ' <span style="color:#4fae3f;font-size:11px">partner rate</span>' : ''}</td><td style="${td};color:#5a6b78">${esc(l.qtyLabel)} × ${$(l.unitCost)}</td><td style="${td};text-align:right">${$(l.amount)}</td></tr>`).join('');
  const tierRows = e.tiers.map(t => `<tr style="${t === e.recommended ? 'background:#eef8ea;font-weight:bold' : ''}"><td style="${td}">${esc(t.name)}<br><span style="font-weight:normal;color:#5a6b78;font-size:12px">${Math.round(t.margin * 100)}% margin (${Math.round(t.markup * 100)}% markup)</span></td><td style="${td};text-align:right">${$(t.perPerson)} pp</td><td style="${td};text-align:right">${$(t.total)}</td><td style="${td};text-align:right;color:#2f7d22">${$(t.profit)}</td></tr>`).join('');
  const planRows = e.plan.map(p => `<tr><td style="${td}">${esc(p[0])}</td><td style="${td};text-align:right">${$(p[1])}</td></tr>`).join('');
  const r = e.recommended;
  const saw = e.guestSaw ? `<p style="margin:10px 0;font-size:14px"><b>Already shown to the guest:</b> the builder estimated ${$(e.guestSaw.total)} (${$(e.guestSaw.perPerson)} pp). Keep your quote close to it, or explain what changed.</p>` : '';
  let budget = '';
  if (e.budgetFit) {
    // a figure under twice the per-person price is read as per person; otherwise as the group's total
    const perHead = e.budgetFit.budget < r.perPerson * 2;
    const theirs = perHead ? e.budgetFit.budget * e.guests : e.budgetFit.budget;
    const floor = e.tiers[0].total;
    const verdict = theirs >= r.total ? `covers the recommended price with ${$(theirs - r.total)} to spare. Room to add extras.`
      : theirs >= floor ? `is ${$(r.total - theirs)} short of the recommended price but above your lowest price. Trim an activity or meet in the middle.`
      : `is ${$(floor - theirs)} below your lowest price. Cut activities rather than margin.`;
    budget = `<p style="margin:10px 0;font-size:14px"><b>Their budget:</b> ${$(e.budgetFit.budget)}${perHead ? ' per person' : ' for the group'} ${verdict}</p>`;
  }
  const body = `
    <p style="font-size:15px;margin:0 0 6px"><b>Quote ${$(r.perPerson)} per person</b> (${$(r.total)} for ${e.guests}). It costs us about ${$(e.costPerPerson)} per person, so you keep about ${$(r.profit)}.</p>
    <p style="font-size:13px;color:#5a6b78;margin:0 0 14px">${esc(meta.label)} · ${e.guests} guests · ${e.days} days · staying in ${esc(e.area || 'Ocho Rios')}${e.flagship ? ' · flagship pricing' : ''}${e.starter ? ' · no activities named yet, so priced on a starter itinerary (Dunn\'s River, catamaran with lunch, Blue Hole)' : ''}</p>
    ${trip.detailTable(meta.rows || [])}
    <h3 style="color:#063a63;margin:16px 0 6px;font-size:16px">What to charge</h3>
    <table style="border-collapse:collapse;width:100%"><tr style="color:#5a6b78;font-size:12px"><td style="${td}"></td><td style="${td};text-align:right">Per person</td><td style="${td};text-align:right">Group total</td><td style="${td};text-align:right">Profit</td></tr>${tierRows}</table>
    ${saw}${budget}
    <h3 style="color:#063a63;margin:16px 0 6px;font-size:16px">What it costs us</h3>
    <table style="border-collapse:collapse;width:100%">${costRows}<tr><td style="${td};font-weight:bold" colspan="2">Total cost</td><td style="${td};text-align:right;font-weight:bold">${$(e.cost)}</td></tr></table>
    <h3 style="color:#063a63;margin:16px 0 6px;font-size:16px">How to charge it</h3>
    <table style="border-collapse:collapse;width:100%">${planRows}</table>
    <ul style="font-size:13px;line-height:1.6;padding-left:18px">
      ${e.leaderFree ? `<li>Group leader free: offer one free place by pricing the others at ${$(e.leaderFree)} pp.</li>` : ''}
      <li>${esc(e.cardNote)}</li>
      <li>Supplier deposits go out from the 30% deposit, so cash stays ahead of costs.</li>
    </ul>
    <p style="font-size:12px;color:#5a6b78;margin-top:14px"><b>Not included:</b> ${e.missing.map(esc).join('; ')}.<br>${e.partnerRates ? 'Lines marked "partner rate" are from your rate book, with its 30% taken off to show your cost. Other lines' : 'All lines'} use public prices checked online on ${esc(e.ratesChecked)}. Treat this as a planning estimate, not a supplier quote.</p>`;
  return {
    subject: '[' + meta.ref + '] Estimate for meeting: ' + e.guests + ' guests, quote ' + $(r.perPerson) + ' pp',
    html: trip.shell('Estimate for your meeting', body, 'For Sight Seers only. Do not forward to the guest.')
  };
}

/* One call from each inquiry handler. Never throws: an estimate must never block an inquiry. */
async function notifyOwner(kind, record, meta) {
  try {
    const db = require('./db');
    const trip = require('./trip');
    const { sendEmail } = require('./email');
    const inq = fromInquiry(kind, record);
    if (!isJamaica(inq.country)) return null;   // the rate card covers Jamaica only
    const e = build(inq, await load(db));
    const m = email(e, meta, trip);
    await sendEmail({ subject: m.subject, html: m.html });
    return e;
  } catch (err) {
    console.error('estimate', err && err.message);
    return null;
  }
}

module.exports = { RATES, MARGIN, RATES_CHECKED, build, fromInquiry, email, notifyOwner, vans, isJamaica, areaOf, load };
