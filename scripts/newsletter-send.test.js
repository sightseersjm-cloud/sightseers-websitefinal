/* Newsletter: preview, test to yourself, send to subscribers. Runs the real handler on an in-memory store. Run with:  node scripts/newsletter-send.test.js */
const Module = require('module');
const store = new Map();
const blob = {
  put: async (p, b, o) => { if (o && o.allowOverwrite === false && store.has(p)) throw new Error('exists'); store.set(p, Buffer.from(b)); },
  get: async p => store.has(p) ? { statusCode: 200, stream: new Response(store.get(p)).body } : { statusCode: 404 },
  del: async () => {}, list: async () => ({ blobs: [] })
};
const o = Module._load; Module._load = function (r, ...a) { return r === '@vercel/blob' ? blob : o.call(this, r, ...a); };
process.env.BLOB_READ_WRITE_TOKEN = 'x'; process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-12345'; process.env.RESEND_API_KEY = 'test-key';
const calls = [];
global.fetch = async (url, init) => { const b = JSON.parse(init.body); calls.push({ url, b }); return { ok: true, status: 200, json: async () => ({ id: 'x' }) }; };
const root = require('path').resolve(__dirname, '..') + '/';
const handler = require(root + 'api/_handlers/newsletter'), db = require(root + 'api/_lib/db'), A = require(root + 'api/_lib/auth'), tpl = require(root + 'api/_lib/newsletter-email');
let n = 0;
function call(method, body, token, query) {
  return new Promise(r => {
    const res = { code: 200, status(c) { this.code = c; return this; }, json(x) { r({ code: this.code, body: x }); }, end(x) { r({ code: this.code, body: x }); }, setHeader() {} };
    handler({ method, url: '/api/newsletter', headers: Object.assign({ host: 'x', 'x-forwarded-for': '9.9.9.' + (++n % 250) }, token ? { authorization: 'Bearer ' + token } : {}), body, query: query || {} }, res);
  });
}
let fails = 0; const ok = (name, c) => { console.log((c ? 'PASS ' : 'FAIL ') + name); if (!c) fails++; };
const issue = { subject: 'Hello islands', headline: 'Discover the Caribbean, not only Jamaica', intro: 'Hi <b>there</b>', heroImage: 'http://evil.example/x.jpg', button: { text: 'Go', url: 'javascript:alert(1)' }, updates: [{ title: 'One', text: 'Two' }] };

(async () => {
  await db.setCollection('users', [
    { id: 'o1', name: 'Owner', email: 'owner@example.com', role: 'admin', passwordHash: A.hashPassword('Owner12345!'), createdAt: '2026-01-01' },
    { id: 'g1', name: 'Guest', email: 'g@example.com', role: 'user', passwordHash: A.hashPassword('Guest12345!'), createdAt: '2026-01-01' }
  ]);
  await db.setCollection('newsletter-subscribers', ['a', 'b', 'c'].map((x, k) => ({ id: 's' + x, email: x + '@example.com', status: k === 2 ? 'unsubscribed' : 'subscribed', createdAt: '2026-0' + (k + 1) + '-01' })));
  const users = await db.getCollection('users'); const own = A.tokenFor(users[0]), gst = A.tokenFor(users[1]);

  ok('a visitor cannot preview', (await call('POST', { action: 'preview', issue })).code === 401);
  ok('a guest cannot send', (await call('POST', { action: 'send', issue, confirm: 2 }, gst)).code === 403);
  const pv = await call('POST', { action: 'preview', issue }, own);
  ok('preview works', pv.code === 200 && /Hello islands/.test(pv.body.html));
  ok('words are escaped and unsafe links and pictures are dropped', !/<b>there/.test(pv.body.html) && !/javascript:|evil\.example/.test(pv.body.html));
  ok('an empty issue is refused', (await call('POST', { action: 'test', issue: {} }, own)).code === 400);

  calls.length = 0;
  const t = await call('POST', { action: 'test', issue }, own);
  ok('a test goes only to the signed-in owner', t.code === 200 && calls.length === 1 && calls[0].b.to[0] === 'owner@example.com' && /^\[TEST\]/.test(calls[0].b.subject));

  calls.length = 0;
  ok('the wrong number does not send', (await call('POST', { action: 'send', issue, confirm: 5 }, own)).code === 400 && calls.length === 0);
  const s = await call('POST', { action: 'send', issue, confirm: 2 }, own);
  ok('typing the right number sends', s.code === 200 && s.body.sent === 2 && s.body.failed === 0);
  const batch = calls[0] && calls[0].b;
  ok('only subscribed people get it, one email each', batch && batch.length === 2 && batch.every(m => m.to.length === 1) && !batch.some(m => m.to[0] === 'c@example.com'));
  ok('each email has its own unsubscribe link and header', batch.every(m => { const id = m.to[0][0]; return m.html.includes('unsub=s' + id + '&amp;k=') && m.headers['List-Unsubscribe'].includes('unsub=s' + id + '&k='); }));
  ok('the same issue cannot be sent twice', (await call('POST', { action: 'send', issue, confirm: 2 }, own)).code === 409);
  const sends = await db.getCollection('newsletter-sends');
  ok('the send is on record', sends.length === 1 && sends[0].status === 'sent' && sends[0].count === 2);
  const list = await call('GET', null, own, { admin: '1' });
  ok('the history shows without the email body', list.code === 200 && list.body.sends.length === 1 && !('html' in list.body.sends[0]) && !('hash' in list.body.sends[0]));
  const uurl = batch[0].headers['List-Unsubscribe'].slice(1, -1).replace('https://www.sightseerscaribbean.com', ''), uq = Object.fromEntries(new URL(uurl, 'http://x').searchParams);
  ok('the email carries the one-click header', batch[0].headers['List-Unsubscribe-Post'] === 'List-Unsubscribe=One-Click');
  const g = await call('GET', null, null, uq);
  ok('opening the link only asks to confirm', g.code === 200 && /Yes, unsubscribe me/.test(g.body) && (await db.getCollection('newsletter-subscribers')).find(x => x.id === uq.unsub).status === 'subscribed');
  ok('a forged link does nothing', (await call('GET', null, null, { unsub: uq.unsub, k: 'x'.repeat(32) })).code === 400);
  ok('the button (or Gmail one-click) unsubscribes', (await call('POST', {}, null, uq)).code === 200 && (await db.getCollection('newsletter-subscribers')).find(x => x.id === uq.unsub).status === 'unsubscribed');
  await db.setCollection('newsletter-sends', (await db.getCollection('newsletter-sends')).map(x => Object.assign(x, { status: 'failed' })));
  ok('a failed send can be tried again', (await call('POST', { action: 'send', issue, confirm: 1 }, own)).code === 200);
  ok('a draft can be saved and read back', (await call('POST', { action: 'draft-save', issue }, own)).code === 200 && (await call('POST', { action: 'draft-get' }, own)).body.issue.headline === issue.headline);

  console.log(fails ? '\n' + fails + ' FAILED' : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})();
