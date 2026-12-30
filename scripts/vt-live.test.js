/* V-Tours Live: who can go on air, what is accepted, what the public sees. Run with:  npm run test:vt-live */
const Module = require('module');
const store = new Map(); let broken = false;
const blob = { put: async (p, b) => { store.set(p, Buffer.from(b)); return {}; }, get: async p => { if (broken) throw new Error('storage busy'); return store.has(p) ? { statusCode: 200, stream: new Response(store.get(p)).body } : null; }, del: async p => { store.delete(p); }, list: async () => ({ blobs: [] }) };
const o = Module._load; Module._load = function (r, ...a) { return r === '@vercel/blob' ? blob : o.call(this, r, ...a); };
Object.assign(process.env, { BLOB_READ_WRITE_TOKEN: 'x', JWT_SECRET: 'test-secret-test-secret-test-secret-12345', OWNER_EMAIL: 'owner@example.com', OWNER_PASSWORD: 'OwnerPass123!', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'TOP-SECRET' });
const root = require('path').resolve(__dirname, '..') + '/';
const H = { auth: require(root + 'api/_handlers/auth'), live: require(root + 'api/_handlers/vt-live'), mux: require(root + 'api/_handlers/mux-stream') };
const { createToken } = require(root + 'api/_lib/auth');
function call(h, method, body, token) { return new Promise((r, j) => { const res = { h: {}, status(c) { this.code = c; return this; }, json(x) { r({ code: this.code, body: x, h: this.h }); }, end(x) { r({ code: this.code, body: x }); }, setHeader(k, v) { this.h[k] = v; } }; Promise.resolve(H[h]({ method, url: '/api/' + h, headers: Object.assign({ host: 'x', 'x-forwarded-for': '9.9.9.9' }, token ? { authorization: 'Bearer ' + token } : {}), body: body || {}, query: {} }, res)).catch(j); }); }
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'PASS ' : 'FAIL ') + n + (!c && x ? '  ' + JSON.stringify(x) : '')); if (!c) fails++; };
(async () => {
  const t = (await call('auth', 'POST', { action: 'signin', email: 'owner@example.com', password: 'OwnerPass123!' })).body.token, guest = createToken({ id: 'g', email: 'g@example.com', role: 'customer' });
  const pub = 'A'.repeat(43) + '.' + 'B'.repeat(43), start = { action: 'start', source: 'twitch', twitch: 'sightseers', title: 'Market walk', guide: 'Ann', parish: 'trelawny', projection: '360', pub };
  let r = await call('live', 'GET'); ok('nothing is live to begin with', r.code === 200 && r.body.live === null && r.body.schedule.length === 0);
  ok('no secret is returned', !JSON.stringify(r.body).includes('TOP-SECRET')); ok('the public answer is cached briefly', /s-maxage=10/.test(r.h['Cache-Control']));
  ok('a stranger cannot go live', (await call('live', 'POST', start)).code === 401); ok('a customer cannot go live', (await call('live', 'POST', start, guest)).code === 403);
  ok('a stranger cannot create a paid stream', (await call('mux', 'POST', { action: 'create' })).code === 401); ok('a customer cannot create a paid stream', (await call('mux', 'POST', { action: 'create' }, guest)).code === 403);
  for (const [n, b] of [['no name', { title: ' ' }], ['no key', { pub: '' }], ['an unknown source', { source: 'ftp' }], ['a bad Twitch name', { source: 'twitch', twitch: 'a"><script>' }], ['an http stream', { source: 'hls', hls: 'http://x.com/a.m3u8' }], ['a javascript address', { source: 'hls', hls: 'javascript:alert(1)//a.m3u8' }]]) ok('refuses ' + n, (await call('live', 'POST', Object.assign({}, start, b), t)).code === 400);
  r = await call('live', 'POST', start, t); const room = r.body.live && r.body.live.room; ok('the team can go live', r.code === 200 && /^\w{18}$/.test(room), r.body);
  ok('viewers see it', (await call('live', 'GET')).body.live.title === 'Market walk'); ok('two walks cannot run at once', (await call('live', 'POST', start, t)).code === 409);
  await call('live', 'POST', { action: 'end', room: 'other' }, t); ok('an old tab cannot end a newer walk', (await call('live', 'GET')).body.live);
  await call('live', 'POST', { action: 'end', room }, t); ok('ending it takes it off air', (await call('live', 'GET')).body.live === null);
  r = await call('live', 'POST', { action: 'schedule-add', title: 'Falls', at: new Date(Date.now() + 864e5).toISOString(), parish: 'x' }, t); ok('a planned walk is added, unknown parish dropped', r.body.schedule.length === 1 && r.body.schedule[0].parish === '');
  ok('a past date is refused', (await call('live', 'POST', { action: 'schedule-add', title: 'Falls', at: '2020-01-01' }, t)).code === 400);
  broken = true; let threw = false; try { await call('live', 'POST', { action: 'schedule-add', title: 'B', at: new Date(Date.now() + 864e5).toISOString() }, t); } catch (e) { threw = true; } ok('a failed read never wipes the schedule', threw); r = await call('live', 'GET'); ok('visitors still get an answer when storage is down', r.code === 200 && r.body.live === null); broken = false;
  ok('the schedule survived', (await call('live', 'GET')).body.schedule.length === 1);
  await call('live', 'POST', start, t); const k = [...store.keys()].find(x => /vt-live/.test(x)), d = JSON.parse(store.get(k)); d.live.startedAt = new Date(Date.now() - 7 * 3600e3).toISOString(); store.set(k, Buffer.from(JSON.stringify(d))); ok('a forgotten walk goes off air by itself', (await call('live', 'GET')).body.live === null);
  console.log(fails ? '\n' + fails + ' FAILED' : '\nALL PASSED'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
