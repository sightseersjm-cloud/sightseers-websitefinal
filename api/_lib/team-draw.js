/**
 * Team draw for group challenges: two equal teams, balanced by gender, plus a Wild Card when the group is odd.
 * The draw runs here on the server, so whoever presses Draw cannot shape the result, and every draw is kept with its time.
 */
const crypto = require('crypto');

const MAX_PEOPLE = 60;
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

function rand(n) { return crypto.randomInt(n); }
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

/* checks what the page sends; returns { error } or the cleaned request */
function parse(body) {
  body = body || {};
  const title = clean(body.title, 80) || 'Team Draw';
  const teams = { g: clean(body.team1, 40) || 'Team 1', o: clean(body.team2, 40) || 'Team 2' };
  if (teams.g.toLowerCase() === teams.o.toLowerCase()) return { error: 'Give the two teams different names.' };
  const raw = Array.isArray(body.people) ? body.people : [];
  if (raw.length > MAX_PEOPLE) return { error: 'A draw can have up to ' + MAX_PEOPLE + ' people.' };
  const people = [], seen = new Set();
  for (const p of raw) {
    const name = clean(p && p.name, 40);
    if (!name) continue;
    const gender = p.gender === 'M' || p.gender === 'F' ? p.gender : '';
    if (!gender) return { error: 'Choose male or female for ' + name + '.' };
    const key = name.toLowerCase();
    if (seen.has(key)) return { error: name + ' is listed twice. Add a surname or initial to tell them apart.' };
    seen.add(key);
    people.push({ name, gender });
  }
  if (people.length < 3) return { error: 'Add at least 3 people.' };
  return { title, teams, people };
}

/* the draw: the Wild Card comes from whichever gender has an odd number, then each gender is dealt evenly across the teams */
function draw(people) {
  const groups = { F: shuffle(people.filter(p => p.gender === 'F')), M: shuffle(people.filter(p => p.gender === 'M')) };
  let wildCard = null;
  if (people.length % 2 === 1) {
    const odd = groups.F.length % 2 === 1 ? 'F' : 'M';
    wildCard = groups[odd].shift();
  }
  const g = [], o = [];
  const first = rand(2) ? 'g' : 'o';
  const order = rand(2) ? ['F', 'M'] : ['M', 'F'];
  let start = first;
  for (const gen of order) {
    const list = groups[gen];
    list.forEach((p, i) => ((i % 2 === 0) === (start === 'g') ? g : o).push(p));
    /* if this gender had an odd number, the next gender starts on the other team so the sizes stay level */
    if (list.length % 2 === 1) start = start === 'g' ? 'o' : 'g';
  }
  const gs = shuffle(g), os = shuffle(o), reveal = [];
  for (let i = 0; i < Math.max(gs.length, os.length); i++) {
    if (gs[i]) reveal.push({ name: gs[i].name, team: 'g' });
    if (os[i]) reveal.push({ name: os[i].name, team: 'o' });
  }
  return { wildCard, g: gs, o: os, reveal };
}

function makeId() { return crypto.randomBytes(8).toString('base64url').replace(/[^A-Za-z0-9]/g, '').slice(0, 10).padEnd(10, 'x'); }

function record(req) {
  const result = draw(req.people);
  return { id: makeId(), title: req.title, teams: req.teams, createdAt: new Date().toISOString(), count: req.people.length, result };
}

module.exports = { parse, draw, record, makeId, MAX_PEOPLE };

/* ---- sign-up spins: each person joins on their own and the server places them ---- */

/* The roster is kept here in the code and never shown on the site: each person's email (or full name) and M or F,
   so the spin can balance the teams without asking anyone. People not listed are placed by team size only. */
const SUMMIT_ROSTER = {
  /* first names match too, for people already on the board (set by the owner, 30 Nov 2026) */
  'Kurt': 'M', 'Romane': 'M', 'Carole': 'F', 'Carol': 'F', 'Lowenfield': 'M', 'Allecia': 'F', 'Alecia': 'F', 'Rohane': 'M', 'Levene': 'F', 'Natilda': 'F', 'Chereece': 'F',
};
/* wildName: the owner has chosen who the Wild Card is (whatever order people spin in) */
const SUMMIT = { id: 'summit-challenge', title: 'The Summit Challenge', teams: { g: 'Green Giants', o: 'Orange Blaze' }, size: 9, roster: SUMMIT_ROSTER, wildName: 'Natilda', tripSlug: 'the-summit-challenge', dateText: 'Thursday 10 December' };
/* the Field Day: 35 places (17, 18 and a Wild Card who joins one of them), no shirts, and the spin opens 7 days before */
const FIELD_DAY = { id: 'field-day', title: 'The Summit Challenge: Field Day', teams: { g: 'Red Phoenix', o: 'Blue Thunder' }, size: 35, roster: {}, wildName: '',
  tripSlug: 'the-summit-challenge-field-day', dateText: 'Thursday 28 January', colours: { g: '#c8362c', o: '#1d4a94' }, noShirts: true, membersOnly: true,
  opensAt: '2027-01-21T05:00:00Z', opensText: 'Thursday 21 January' };
const EVENTS = [SUMMIT, FIELD_DAY];
const config = id => EVENTS.find(e => e.id === id) || null;
const byTrip = slug => EVENTS.find(e => e.tripSlug === slug) || null;
/* true while the spin has not opened yet */
const notYet = ev => !!(ev && ev.opensAt && Date.now() < Date.parse(ev.opensAt));
const spinUrl = ev => 'https://www.sightseerscaribbean.com/team-draw' + (ev && ev.id && ev.id !== SUMMIT.id ? '?e=' + ev.id : '');

function rosterGender(ev, user, name) {
  const r = (ev && ev.roster) || {};
  const keys = Object.keys(r).reduce((m, k) => { m[k.trim().toLowerCase()] = r[k]; return m; }, {});
  const full = String(name || '').trim().toLowerCase(), first = full.split(' ')[0];
  const g = keys[String((user && user.email) || '').trim().toLowerCase()] || keys[full] || keys[first] || '';
  return g === 'M' || g === 'F' ? g : '';
}

function newEvent(body) {
  body = body || {};
  const size = Math.round(Number(body.size));
  if (!(size >= 3 && size <= MAX_PEOPLE)) return { error: 'Group size must be between 3 and ' + MAX_PEOPLE + '.' };
  const teams = { g: clean(body.team1, 40) || 'Team 1', o: clean(body.team2, 40) || 'Team 2' };
  if (teams.g.toLowerCase() === teams.o.toLowerCase()) return { error: 'Give the two teams different names.' };
  return { id: makeId(), title: clean(body.title, 80) || 'Team Draw', teams, size, createdAt: new Date().toISOString(), members: [] };
}

function SUMMIT_WILD(ev) { return ev && ev.id === 'summit-challenge' ? SUMMIT.wildName : ''; }
function caps(ev) { const per = Math.floor(ev.size / 2); return { g: per, o: per, wc: ev.size % 2 }; }

/* places one person: keeps the teams level and each gender split as evenly as it can,
   and makes the last person to spin the Wild Card */
function place(ev, person) {
  const c = caps(ev), m = ev.members || [];
  const n = t => m.filter(x => x.team === t).length;
  const ng = (t, gen) => m.filter(x => x.team === t && genderOf(ev, x) === gen).length;
  const left = ev.size - m.length;
  if (left <= 0) return { error: 'All the places are taken.' };
  /* the Wild Card is the last person to spin: everyone before them fills the two teams,
     unless the owner has named the Wild Card, who then always gets it and nobody else does */
  const wildName = String(('wildName' in ev ? ev.wildName : SUMMIT_WILD(ev)) || '').toLowerCase();
  const isWild = wildName && String(person.name || '').trim().toLowerCase().split(' ')[0] === wildName;
  if (isWild && c.wc && !m.some(x => x.team === 'wc')) return 'wc';
  let teams = ['g', 'o'].filter(t => n(t) < c[t]);
  if (!teams.length) return wildName && !isWild ? { error: 'All the team places are taken.' } : 'wc';
  /* the gender rule first (only when the private roster gives one) */
  if (person.gender) {
    const minG = Math.min(...teams.map(t => ng(t, person.gender)));
    teams = teams.filter(t => ng(t, person.gender) === minG);
  }
  /* then chance, weighted by the open places on each team: like drawing one of the remaining team slots from a hat,
     so the order is mixed up but the teams still finish level */
  if (teams.length === 1) return teams[0];
  const open = teams.map(t => c[t] - n(t)), total = open.reduce((a, b) => a + b, 0);
  let r = rand(total);
  for (let k = 0; k < teams.length; k++) { if (r < open[k]) return teams[k]; r -= open[k]; }
  return teams[teams.length - 1];
}

function join(ev, body, user) {
  const name = clean((user && user.name) || (body && body.name), 40);
  const uid = user && user.id ? String(user.id) : '';
  const found = (ev.members || []).find(x => (uid && x.userId === uid) || (!uid && x.name.toLowerCase() === name.toLowerCase()));
  if (found) return { member: found, already: true };
  if (!name) return { error: 'Add your name to your account first.' };
  if ((ev.members || []).some(x => x.name.toLowerCase() === name.toLowerCase())) return { error: 'Someone named ' + name + ' has already spun. Add your surname to your account name and try again.' };
  /* gender comes from the private roster in the code; a test or older caller may still pass it */
  const gender = rosterGender(ev, user, name) || (body && (body.gender === 'M' || body.gender === 'F') ? body.gender : '');
  const team = place(ev, { name, gender });
  if (team && team.error) return team;
  const member = { name, gender, team, at: new Date().toISOString() };
  /* the Wild Card's team is decided by the same spin: the team with fewer of their gender, otherwise chance */
  if (team === 'wc') {
    ev.wildTeam = suggestWildTeam(ev, gender); ev.wildTeamAt = member.at;
  }
  if (uid) member.userId = uid;
  if (user && user.email) member.email = String(user.email).slice(0, 120);
  ev.members = (ev.members || []).concat([member]);
  return { member };
}

const SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'];
function setSize(ev, user, size) {
  if (ev && ev.noShirts) return { error: 'There are no shirts for this event.' };
  const sz = String(size || '').trim().toUpperCase();
  if (SIZES.indexOf(sz) === -1) return { error: 'Choose a shirt size.' };
  const uid = user && user.id ? String(user.id) : '';
  const m = (ev.members || []).find(x => uid && x.userId === uid);
  if (!m) return { error: 'Spin for your team first.' };
  m.shirtSize = sz; m.sizeAt = new Date().toISOString();
  return { member: m };
}

/* the admin decides which team the Wild Card joins, after the coin flip or hand wrestle at pickup */
function setWildTeam(ev, team) {
  if (team !== 'g' && team !== 'o' && team !== '') return { error: 'Choose a team.' };
  if (!(ev.members || []).some(x => x.team === 'wc')) return { error: 'Nobody has the Wild Card yet.' };
  ev.wildTeam = team; ev.wildTeamAt = new Date().toISOString();
  return { ok: true, member: ev.members.find(x => x.team === 'wc') };
}

/* the line a Summit Challenge confirmation email carries: their team if they have spun, otherwise a way to spin */
function confirmationBlock(ev, email, name) {
  const esc = x => String(x == null ? '' : x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const key = String(email || '').trim().toLowerCase();
  const nm = String(name || '').trim().toLowerCase();
  /* by email; or, for someone the owner placed by hand before their email was on file, by full name */
  const m = ev ? ((key && (ev.members || []).find(x => String(x.email || '').toLowerCase() === key)) ||
    (nm && (ev.members || []).find(x => !x.email && String(x.name || '').trim().toLowerCase() === nm)) || null) : null;
  const box = inner => '<div style="margin:18px 0;padding:16px 18px;border-radius:12px;background:#f4fbf6;border:1px solid #dde8df;font-family:sans-serif">' + inner + '</div>';
  const btn = (url, label) => '<a href="' + url + '" style="display:inline-block;margin-top:10px;background:#ef8731;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px">' + label + '</a>';
  if (m) {
    const team = m.team === 'wc' ? 'Wild Card' + (ev.wildTeam ? ', joining the ' + ev.teams[ev.wildTeam] : '') : ev.teams[m.team];
    const link = m.shirtSize || ev.noShirts ? ['See the teams'] : ['Choose your size'];
    /* team on the left, the button on the right (a table, so it holds in every email app) */
    return box('<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>' +
      '<td style="vertical-align:middle;padding:0">' +
        '<div style="font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#4fae3f">Your team</div>' +
        '<div style="font-size:20px;font-weight:700;color:#063a63;margin-top:4px">' + esc(team) + '</div>' +
        (ev.noShirts ? '' : '<div style="font-size:14px;color:#5b6b76;margin-top:2px">' + (m.shirtSize ? 'Shirt size ' + esc(m.shirtSize) : 'Shirt size not chosen yet') + '</div>') +
      '</td>' +
      '<td style="vertical-align:middle;text-align:right;padding:0 0 0 12px;white-space:nowrap">' +
        '<a href="' + spinUrl(ev) + '" style="display:inline-block;background:#ef8731;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:11px 18px;border-radius:999px">' + link[0] + '</a>' +
      '</td></tr></table>');
  }
  return box('<div style="font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#4fae3f">Next step</div>' +
    '<div style="font-size:18px;font-weight:700;color:#063a63;margin-top:4px">Spin for your team</div>' +
    '<div style="font-size:14px;color:#5b6b76;margin-top:2px">' + (notYet(ev) ? 'The team spin opens on ' + esc(ev.opensText) + '. Then sign in' : 'Sign in') + ' to your Sight Seers account and spin once to join the ' + esc((ev && ev.teams || SUMMIT.teams).g) + ' or the ' + esc((ev && ev.teams || SUMMIT.teams).o) + (ev && ev.noShirts ? '.' : ', then choose your shirt size.') + '</div>' +
    btn(spinUrl(ev), notYet(ev) ? 'See the team page' : 'Spin for your team'));
}

/* what anyone with the link may see */
function publicEvent(ev) {
  return { id: ev.id, title: ev.title, teams: ev.teams, size: ev.size, colours: ev.colours || null, noShirts: !!ev.noShirts, notYet: notYet(ev), opensText: ev.opensText || '', tripSlug: ev.tripSlug || '', dateText: ev.dateText || '', createdAt: ev.createdAt, wildTeam: ev.wildTeam || '',
    /* first names only on the page; the full names go to the team by email */
    members: (ev.members || []).map(x => ({ name: String(x.name || '').split(' ')[0], team: x.team, at: x.at })) };
}

module.exports.SUMMIT = SUMMIT;
module.exports.FIELD_DAY = FIELD_DAY;
module.exports.config = config;
module.exports.byTrip = byTrip;
module.exports.notYet = notYet;
module.exports.spinUrl = spinUrl;
module.exports.rosterGender = rosterGender;
module.exports.setSize = setSize;
module.exports.setWildTeam = setWildTeam;
module.exports.confirmationBlock = confirmationBlock;
module.exports.SIZES = SIZES;
module.exports.newEvent = newEvent;
module.exports.place = place;
module.exports.join = join;
module.exports.caps = caps;
module.exports.publicEvent = publicEvent;

/* ---- balancing: so every challenge is a fair contest ----
   Spreads men and women as evenly as possible, then body build (from shirt size) and the owner's optional athletic
   level (1-3). Among the fairest splits it keeps the most people where they already are, then picks at random.
   The Wild Card stays the Wild Card. Gender, size and level stay private: they are never on the board or in emails. */
const SIZE_SCORE = { XS: 1, S: 2, M: 3, L: 4, XL: 5, '2XL': 6, '3XL': 7 };
function genderOf(ev, m) { return m.gender === 'M' || m.gender === 'F' ? m.gender : rosterGender(ev, { email: m.email }, m.name); }
function balance(ev, pins) {
  pins = pins || {};
  const c = caps(ev), all = (ev.members || []).map((m, i) => ({ i, m, gender: genderOf(ev, m), size: SIZE_SCORE[m.shirtSize] || 0, level: [1, 2, 3].indexOf(+m.level) > -1 ? +m.level : 0 }));
  const pool = all.filter(x => x.m.team === 'g' || x.m.team === 'o');
  if (pool.length > 22) return { error: 'Too many people to balance at once.' };
  const n = pool.length, per = c.g, results = [];
  /* a full team never takes more than its places; with places still open, keep the sizes as level as they can be */
  const target = Math.min(per, Math.ceil(n / 2)), other = n - target;
  if (other > per) return { error: 'There are more people than places.' };
  for (let mask = 0; mask < (1 << n); mask++) {
    let ng = 0; for (let k = 0; k < n; k++) if (mask & (1 << k)) ng++;
    if (!((ng === target && n - ng === other) || (ng === other && n - ng === target))) continue;
    /* someone the owner placed by hand stays on that team */
    if (pool.some((x, k) => pins[x.i] && pins[x.i] !== (mask & (1 << k) ? 'g' : 'o'))) continue;
    const t = { g: { M: 0, F: 0, size: 0, sized: 0, level: 0, lv: 0 }, o: { M: 0, F: 0, size: 0, sized: 0, level: 0, lv: 0 } };
    let moves = 0;
    pool.forEach((x, k) => {
      const team = mask & (1 << k) ? 'g' : 'o', s = t[team];
      if (x.gender) s[x.gender]++;
      if (x.size) { s.size += x.size; s.sized++; }
      if (x.level) { s.level += x.level; s.lv++; }
      if (x.m.team !== team) moves++;
    });
    const avg = (sum, cnt) => cnt ? sum / cnt : 0;
    const gender = Math.abs(t.g.M - t.o.M) + Math.abs(t.g.F - t.o.F);
    const build = (t.g.sized && t.o.sized) ? Math.abs(t.g.size - t.o.size) : 0;
    const ability = (t.g.lv && t.o.lv) ? Math.abs(t.g.level - t.o.level) : 0;
    /* gender matters most, then ability, then build */
    const score = gender * 100 + ability * 10 + build;
    results.push({ mask, score, moves, gender, build, ability });
  }
  if (!results.length) return { error: 'Nobody to balance yet.' };
  const best = Math.min(...results.map(r => r.score));
  const fair = results.filter(r => r.score === best);
  const fewest = Math.min(...fair.map(r => r.moves));
  const pickFrom = fair.filter(r => r.moves === fewest);
  const pick = pickFrom[rand(pickFrom.length)];
  const assign = {};
  pool.forEach((x, k) => { assign[x.i] = pick.mask & (1 << k) ? 'g' : 'o'; });
  return { assign, moves: pick.moves, gender: pick.gender, build: pick.build, ability: pick.ability };
}

/* what the owner sees in the private panel */
function adminView(ev) {
  return (ev.members || []).map((m, i) => ({ i, name: m.name, team: m.team, gender: genderOf(ev, m), shirtSize: m.shirtSize || '', level: m.level || '', email: m.email || '' }));
}
function teamStats(ev, assign) {
  const st = { g: { M: 0, F: 0, unknown: 0, sizes: [], level: 0 }, o: { M: 0, F: 0, unknown: 0, sizes: [], level: 0 } };
  (ev.members || []).forEach((m, i) => {
    const team = assign && assign[i] ? assign[i] : m.team; if (team !== 'g' && team !== 'o') return;
    const g = genderOf(ev, m); if (g) st[team][g]++; else st[team].unknown++;
    if (m.shirtSize) st[team].sizes.push(m.shirtSize);
    if (m.level) st[team].level += +m.level;
  });
  return st;
}
function setPrivate(ev, i, body) {
  const m = (ev.members || [])[i];
  if (!m) return { error: 'That person was not found.' };
  if ('gender' in body) { const g = body.gender; if (g !== 'M' && g !== 'F' && g !== '') return { error: 'Choose male or female.' }; m.gender = g; }
  if ('level' in body) { const l = String(body.level || ''); if (['', '1', '2', '3'].indexOf(l) === -1) return { error: 'Choose a level from 1 to 3.' }; m.level = l; }
  if ('shirtSize' in body) { const z = String(body.shirtSize || '').toUpperCase(); if (z && SIZES.indexOf(z) === -1) return { error: 'Choose a shirt size.' }; if (z) { m.shirtSize = z; m.sizeAt = new Date().toISOString(); } else { delete m.shirtSize; } }
  return { member: m };
}
/* applies a split the owner previewed: same people, teams within their places, Wild Card untouched */
function applyAssign(ev, assign) {
  const c = caps(ev), cnt = { g: 0, o: 0 }, moved = [];
  const ms = ev.members || [];
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i]; if (m.team !== 'g' && m.team !== 'o') continue;
    const t = assign && assign[i];
    if (t !== 'g' && t !== 'o') return { error: 'The preview is out of date. Preview again.' };
    cnt[t]++;
  }
  if (cnt.g > c.g || cnt.o > c.o) return { error: 'That split goes over a team\'s places.' };
  ms.forEach((m, i) => { if ((m.team === 'g' || m.team === 'o') && assign[i] !== m.team) { m.team = assign[i]; m.movedAt = new Date().toISOString(); moved.push(m); } });
  ev.balancedAt = new Date().toISOString();
  return { moved };
}
module.exports.balance = balance;
module.exports.adminView = adminView;
module.exports.teamStats = teamStats;
module.exports.setPrivate = setPrivate;
module.exports.applyAssign = applyAssign;
module.exports.SIZE_SCORE = SIZE_SCORE;

/* where the Wild Card fits best: the team with fewer of their gender, then the lower athletic level, then the
   smaller build, so the two sides stay as even as possible; chance only when it is a true tie */
function suggestWildTeam(ev, gender, assign) {
  const st = teamStats(ev, assign);
  const lv = t => st[t].level, sz = t => st[t].sizes.reduce((a, x) => a + (SIZE_SCORE[x] || 0), 0);
  let opts = ['g', 'o'];
  const keep = f => { const lo = Math.min(...opts.map(f)); opts = opts.filter(t => f(t) === lo); };
  if (gender) keep(t => st[t][gender]);
  if (opts.length > 1) keep(lv);
  if (opts.length > 1) keep(sz);
  return opts[rand(opts.length)];
}
/* the owner can make someone the Wild Card (if the named Wild Card did not spin last):
   the current Wild Card takes that person's team place */
function setWildPerson(ev, i) {
  const ms = ev.members || [], m = ms[i];
  if (!m) return { error: 'That person was not found.' };
  if (m.team === 'wc') return { member: m };
  const cur = ms.find(x => x.team === 'wc');
  if (cur) cur.team = m.team;
  m.team = 'wc';
  return { member: m, swapped: cur || null };
}
module.exports.suggestWildTeam = suggestWildTeam;
module.exports.setWildPerson = setWildPerson;
