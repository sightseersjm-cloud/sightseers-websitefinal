/**
 * api/_lib/email-move.js
 * When a guest changes the email on their account, everything the site keeps under their OLD address moves to the new one,
 * so their trips, waivers, team place and updates all still show up. Only a field whose whole value is the old address is
 * changed (an emergency contact or another person's address is never touched), and a collection that cannot be read is
 * left alone rather than overwritten.
 */
const db = require('./db');

/* the records that hold a guest's own address. Receipts, invoices and the contact inbox stay exactly as they were issued. */
const COLLECTIONS = ['club-interests', 'signed-waivers', 'waiver-invites', 'club-trips', 'group-trips', 'bookings', 'trip-preferences', 'trip-consultations'];
const DOCS = ['team-events/summit-challenge'];

const norm = v => String(v == null ? '' : v).trim().toLowerCase();

/* walk a record; change every field called *email* whose whole value is the old address. Returns how many were changed. */
function swap(node, from, to, depth) {
  if (!node || typeof node !== 'object' || depth > 5) return 0;
  let n = 0;
  if (Array.isArray(node)) { node.forEach(x => { n += swap(x, from, to, depth + 1); }); return n; }
  Object.keys(node).forEach(k => {
    const v = node[k];
    if (typeof v === 'string' && /email/i.test(k) && norm(v) === from) { node[k] = to; n++; }
    else if (v && typeof v === 'object') n += swap(v, from, to, depth + 1);
  });
  return n;
}

async function moveEmail(oldEmail, newEmail) {
  const from = norm(oldEmail), to = norm(newEmail);
  const report = {};
  if (!from || !to || from === to) return report;
  for (const name of COLLECTIONS) {
    let items;
    try { items = await db.getCollectionForWrite(name); } catch (e) { report[name] = 'skipped'; continue; }
    const n = swap(items, from, to, 0);
    if (n) { await db.setCollection(name, items); report[name] = n; }
  }
  for (const name of DOCS) {
    let doc = null;
    try { doc = await db.getDoc(name); } catch (e) { doc = null; }
    if (!doc) continue;
    const n = swap(doc, from, to, 0);
    if (n) { await db.setDoc(name, doc); report[name] = n; }
  }
  return report;
}

module.exports = { moveEmail, swap, COLLECTIONS, DOCS };
