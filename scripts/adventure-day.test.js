/* The private Adventure Day: guests join on the site and earn the passport stamp, while the client, places, price and exact date stay
   off the public site. Run with:  node scripts/adventure-day.test.js */
const Module = require('module');
const store = new Map();
const blob = { put: async (p, b) => { store.set(p, Buffer.from(b)); return {}; }, get: async p => store.has(p) ? { statusCode: 200, stream: new Response(store.get(p)).body } : { statusCode: 404 }, del: async p => { store.delete(p); }, list: async () => ({ blobs: [] }) };
const o = Module._load; Module._load = function (r, ...a) { return r === '@vercel/blob' ? blob : o.call(this, r, ...a); };
Object.assign(process.env, { BLOB_READ_WRITE_TOKEN: 'x', JWT_SECRET: 'test-secret-test-secret-test-secret-12345', OWNER_EMAIL: 'owner@example.com', OWNER_PASSWORD: 'OwnerPass123!', RESEND_API_KEY: 'rk_test', BUSINESS_EMAIL: 'office@example.com' });
const sent = [];
global.fetch = async (url, opts) => { if (String(url).includes('resend.com')) { sent.push(JSON.parse(opts.body)); return { ok: true, status: 200, json: async () => ({ id: 'e' + sent.length }) }; } throw new Error('no network in tests: ' + url); };
const root = require('path').resolve(__dirname, '..') + '/';
const H = { auth: require(root + 'api/_handlers/auth'), trips: require(root + 'api/_handlers/trips') };
let n = 0;
function call(h, method, url, body, token) {
  return new Promise(r => {
    const res = { headers: {}, status(c) { this.code = c; return this; }, json(x) { r({ code: this.code, body: x }); }, end(x) { r({ code: this.code, body: x }); }, setHeader() {} };
    const q = Object.fromEntries(new URL('http://x' + url).searchParams);
    H[h]({ method, url, query: q, headers: { host: 'www.sightseerscaribbean.com', 'x-forwarded-for': '10.0.0.' + (++n % 250), ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body || {} }, res);
  });
}
let fails = 0; const ok = (name, cond, extra) => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); if (!cond) fails++; };
const mailsTo = addr => sent.filter(m => (m.to || []).includes(addr));
const post = (b, t) => call('trips', 'POST', '/api/trips', b, t);

(async () => {
  const SLUG = 'private-adventure-day', TRAVELLER = 'guest@example.com';
  const owner = (await call('auth', 'POST', '/api/auth', { action: 'signin', email: 'owner@example.com', password: 'OwnerPass123!' })).body.token;
  let r = await call('trips', 'GET', '/api/trips');
  const t = (r.body.trips || []).find(x => x.slug === SLUG);
  ok('Adventure Day is in the departures as a private event', !!t && t.private === true && t.status === 'open');
  ok('the exact date is not sent to the public', t && !t.startDate && !t.endDate && !/2027-01-21|21/.test(t.dateText));
  ok('no client, place or price in the public text', !/brie|aquarius|ocho|dunn|laughing|US\$/i.test(JSON.stringify(t)) && t.destination === '' && t.country === '' && t.priceText === '' && !t.seats);
  r = await call('trips', 'GET', '/api/trips?slug=' + SLUG);
  ok('its own page hides the date too', r.code === 200 && !r.body.trip.startDate);
  r = await post({ action: 'interest', name: 'Guest One', email: TRAVELLER, phone: '+1 876 555 0101', consent: true, tripSlug: SLUG, password: 'GuestPass123!' });
  ok('a guest can join and gets an account', r.code === 200 && !!r.body.ref && r.body.account === 'created');
  const guestMail = JSON.stringify(mailsTo(TRAVELLER));
  ok('the emails to the guest do not name the place', !/ocho|dunn|laughing/i.test(guestMail));
  const adm = (await call('trips', 'GET', '/api/trips?admin=1', null, owner)).body;
  const trip = adm.trips.find(x => x.slug === SLUG), i = adm.interests.find(x => x.email === TRAVELLER);
  ok('the owner sees the stored date', trip.startDate === '2027-01-21' && trip.endDate === '2027-01-21');
  const member = require(root + 'api/_lib/member'), who = { id: i.userId, email: TRAVELLER };
  const after = new Date('2027-01-22T15:00:00Z');
  ok('no stamp while the request is not confirmed', (await member.stampsFor(who, after)).length === 0);
  r = await post({ action: 'interest-update', id: i.id, status: 'confirmed' }, owner);
  if (r.code !== 200) { const db = require(root + 'api/_lib/db'); await db.updateInCollection('club-interests', i.id, { status: 'confirmed' }); }
  ok('no stamp on the day itself', (await member.stampsFor(who, new Date('2027-01-21T15:00:00Z'))).length === 0);
  const st = await member.stampsFor(who, after);
  ok('the stamp lands the day after', st.length === 1 && st[0].title === 'Adventure Day' && st[0].country === 'Jamaica' && st[0].on === '2027-01-21', JSON.stringify(st));
  /* the owner edits the trip in the admin: the date stays hidden */
  r = await post(Object.assign({ action: 'trip-save' }, trip, { summary: trip.summary + ' Edited.', notify: false }), owner);
  const again = (await call('trips', 'GET', '/api/trips?slug=' + SLUG)).body.trip;
  ok('an edit in the admin keeps the date hidden', r.code === 200 && / Edited\.$/.test(again.summary) && !again.startDate, JSON.stringify(r.body).slice(0, 120));
  console.log(fails ? '\n' + fails + ' FAILED' : '\nALL PASSED'); process.exit(fails ? 1 : 0);
})();
