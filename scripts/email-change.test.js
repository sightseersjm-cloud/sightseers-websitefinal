/* Change my email: the code goes to the new address, and every record under the old address moves with the account.
   Runs the real handler against an in-memory store with a made-up guest. Run with:  node scripts/email-change.test.js */
const Module = require('module');
const store = new Map();
const blob = {
  put: async (p, b, o) => { if (o && o.allowOverwrite === false && store.has(p)) throw new Error('exists'); store.set(p, Buffer.from(b)); },
  get: async p => store.has(p) ? { statusCode: 200, stream: new Response(store.get(p)).body } : { statusCode: 404 },
  del: async () => {}, list: async () => ({ blobs: [] })
};
const o = Module._load; Module._load = function (r, ...a) { return r === '@vercel/blob' ? blob : o.call(this, r, ...a); };
process.env.BLOB_READ_WRITE_TOKEN = 'x'; process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-12345';
process.env.OWNER_EMAIL = 'owner@example.com'; process.env.OWNER_PASSWORD = 'OwnerPass123!'; process.env.RESEND_API_KEY = 'test-key';
const sent = [];
global.fetch = async (url, init) => { const b = JSON.parse(init.body); sent.push(b); return { ok: true, status: 200, json: async () => ({ id: 'x' }) }; };
const root = require('path').resolve(__dirname, '..') + '/';
const auth = require(root + 'api/_handlers/auth'), db = require(root + 'api/_lib/db'), A = require(root + 'api/_lib/auth');
let n = 0;
function call(body, token) {
  return new Promise(r => {
    const res = { headers: {}, status(c) { this.code = c; return this; }, json(x) { r({ code: this.code, body: x }); }, end(x) { r({ code: this.code, body: x }); }, setHeader() {} };
    auth({ method: 'POST', url: '/api/auth', headers: Object.assign({ host: 'x', 'x-forwarded-for': '7.7.7.' + (++n % 250) }, token ? { authorization: 'Bearer ' + token } : {}), body, query: {} }, res);
  });
}
let fails = 0; const ok = (name, cond, extra) => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); if (!cond) fails++; };
const OLD = 'guest@work.example', NEW = 'guest@home.example';
const lastCode = () => { const m = sent.filter(s => /change code/.test(s.subject)).pop(); return m && (m.subject.match(/(\d{6})/) || [])[1]; };

(async () => {
  await db.setCollection('users', [
    { id: 'u1', name: 'Test Guest', email: OLD, role: 'user', passwordHash: A.hashPassword('Guest12345!'), points: 120, createdAt: '2026-01-01' },
    { id: 'u2', name: 'Other Guest', email: 'other@example.com', role: 'user', passwordHash: A.hashPassword('Other12345!'), createdAt: '2026-01-01' }
  ]);
  await db.setCollection('club-interests', [{ id: 'i1', email: OLD, userId: 'u1', ref: 'TC-1' }, { id: 'i2', email: 'other@example.com', ref: 'TC-2' }]);
  await db.setCollection('signed-waivers', [{ id: 'w1', email: OLD, name: 'Test Guest' }]);
  await db.setCollection('passport-requests', [{ id: 'p1', email: 'other@example.com', contacts: [{ name: 'Mum', email: OLD }] }]);
  await db.setDoc('team-events/summit-challenge', { id: 'summit-challenge', members: [{ name: 'Test', team: 'g', email: OLD }, { name: 'Other', team: 'o', email: 'other@example.com' }] });
  const tok = A.tokenFor((await db.getCollection('users'))[0]);

  ok('a visitor cannot ask for a change', (await call({ action: 'email-change-request', newEmail: NEW })).code === 401);
  ok('a bad address is refused', (await call({ action: 'email-change-request', newEmail: 'nope', password: 'Guest12345!' }, tok)).code === 400);
  ok('a wrong password is refused', (await call({ action: 'email-change-request', newEmail: NEW, password: 'Wrong12345!' }, tok)).code === 401);
  ok('an address another account uses is refused', (await call({ action: 'email-change-request', newEmail: 'other@example.com', password: 'Guest12345!' }, tok)).code === 409);

  let r = await call({ action: 'email-change-request', newEmail: NEW, password: 'Guest12345!' }, tok);
  ok('the code request is accepted', r.code === 200 && r.body.ok === true);
  const mail = sent.filter(s => /change code/.test(s.subject)).pop();
  ok('the code goes to the NEW address only', mail && mail.to.length === 1 && mail.to[0] === NEW);
  ok('nothing changes before the code is entered', (await db.getCollection('users'))[0].email === OLD);
  const code = lastCode();
  ok('the code is six digits', /^\d{6}$/.test(code || ''));
  ok('a wrong code is refused', (await call({ action: 'email-change-confirm', code: code === '123456' ? '654321' : '123456' }, tok)).code === 400);
  ok('another person cannot use the code', (await call({ action: 'email-change-confirm', code }, A.tokenFor((await db.getCollection('users'))[1]))).code === 400);

  r = await call({ action: 'email-change-confirm', code }, tok);
  ok('the right code changes the email', r.code === 200 && r.body.user.email === NEW);
  ok('a fresh sign-in token comes back', typeof r.body.token === 'string' && r.body.token.length > 20);
  ok('the code is never sent back to the page', !JSON.stringify(r.body).includes(code) && !('emailChange' in r.body.user));
  const users = await db.getCollection('users');
  ok('the account keeps its id, points and password', users[0].id === 'u1' && users[0].points === 120 && A.verifyPassword('Guest12345!', users[0].passwordHash));
  ok('the trip request moved', (await db.getCollection('club-interests'))[0].email === NEW && (await db.getCollection('club-interests'))[0].userId === 'u1');
  ok('the signed waiver moved', (await db.getCollection('signed-waivers'))[0].email === NEW);
  const ev = await db.getDoc('team-events/summit-challenge');
  ok('the Summit team place moved', ev.members[0].email === NEW && ev.members[0].team === 'g');
  ok('other guests were not touched', (await db.getCollection('club-interests'))[1].email === 'other@example.com' && ev.members[1].email === 'other@example.com' && users[1].email === 'other@example.com');
  ok('an emergency contact is never changed', (await db.getCollection('passport-requests'))[0].contacts[0].email === OLD);
  ok('the old address is told', sent.some(s => /was changed/.test(s.subject) && s.to[0] === OLD));
  ok('the code cannot be used twice', (await call({ action: 'email-change-confirm', code }, r.body.token)).code === 400);
  ok('the old sign-in no longer works for this account', (await call({ action: 'signin', email: OLD, password: 'Guest12345!' })).code !== 200);
  ok('the new address signs in with the same password', (await call({ action: 'signin', email: NEW, password: 'Guest12345!' })).code === 200);

  console.log(fails ? '\n' + fails + ' FAILED' : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})();
