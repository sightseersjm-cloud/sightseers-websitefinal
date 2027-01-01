// Team draw: equal teams, gender balanced, Wild Card only for odd groups, input checks.
const T = require('../api/_lib/team-draw.js');
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL ' + m); } };
const ppl = (f, m) => [...Array(f)].map((_, i) => ({ name: 'F' + i, gender: 'F' })).concat([...Array(m)].map((_, i) => ({ name: 'M' + i, gender: 'M' })));
const cnt = (t, g) => t.filter(p => p.gender === g).length;
for (const [f, m] of [[5, 4], [4, 5], [3, 6], [9, 0], [2, 7], [4, 4], [3, 5], [5, 5], [1, 2], [6, 7], [0, 3]]) {
  for (let k = 0; k < 300; k++) {
    const r = T.draw(ppl(f, m)), n = f + m;
    ok(!!r.wildCard === (n % 2 === 1), `wild card only when odd (${f}F ${m}M)`);
    ok(r.g.length === r.o.length, `teams level (${f}F ${m}M): ${r.g.length} v ${r.o.length}`);
    ok(Math.abs(cnt(r.g, 'F') - cnt(r.o, 'F')) <= 1 && Math.abs(cnt(r.g, 'M') - cnt(r.o, 'M')) <= 1, `gender balanced (${f}F ${m}M)`);
    const all = r.g.concat(r.o, r.wildCard ? [r.wildCard] : []).map(p => p.name).sort();
    ok(all.join() === ppl(f, m).map(p => p.name).sort().join(), 'everyone placed exactly once');
    ok(r.reveal.length === r.g.length + r.o.length, 'reveal lists every team member');
    if (n % 2 === 1 && (f % 2 === 1)) ok(r.wildCard.gender === 'F', 'wild card comes from the odd gender');
  }
}
// 5 women and 4 men: always 2 and 2 per team, Wild Card a woman
for (let k = 0; k < 200; k++) { const r = T.draw(ppl(5, 4)); ok(cnt(r.g, 'F') === 2 && cnt(r.g, 'M') === 2 && r.wildCard.gender === 'F', '5F 4M gives 2+2 each and a female Wild Card'); }
// the Wild Card is spread across the odd group
const seen = new Set(); for (let k = 0; k < 400; k++) seen.add(T.draw(ppl(5, 4)).wildCard.name); ok(seen.size === 5, 'any of the five can be the Wild Card');
// input checks
ok(T.parse({ people: ppl(1, 1) }).error, 'needs 3 people');
ok(T.parse({ people: [{ name: 'A', gender: 'F' }, { name: 'a', gender: 'M' }, { name: 'B', gender: 'M' }] }).error, 'duplicate names refused');
ok(T.parse({ people: [{ name: 'A' }, { name: 'B', gender: 'M' }, { name: 'C', gender: 'M' }] }).error, 'gender required');
ok(T.parse({ team1: 'X', team2: 'x', people: ppl(2, 2) }).error, 'team names must differ');
const p = T.parse({ title: '<b>Summit</b>', team1: 'Green Giants', team2: 'Orange Blaze', people: ppl(2, 2).concat([{ name: '  Kim  ', gender: 'F' }]) });
ok(!p.error && p.title === 'bSummit/b' && p.people[4].name === 'Kim', 'cleans names and titles');
ok(/^[A-Za-z0-9]{10}$/.test(T.makeId()), 'draw ids are 10 letters and digits');

// sign-up spins: 9 places, 4 + 4 + Wild Card, gender split as evenly as possible, everyone equally likely to be the Wild Card
const wcAt = Array(9).fill(0);
for (let k = 0; k < 3000; k++) {
  const ev = Object.assign({ members: [] }, T.SUMMIT, { wildName: '' });
  const genders = ['F','F','M','F','M','M','F','M','F'];
  genders.forEach((gd, i) => { const r = T.join(ev, { name: 'P' + i, gender: gd }); if (r.error) ok(false, 'join error ' + r.error); });
  const t = x => ev.members.filter(m => m.team === x);
  ok(t('g').length === 4 && t('o').length === 4 && t('wc').length === 1, 'sign-ups fill 4 + 4 + 1');
  const fg = t('g').filter(m => m.gender === 'F').length, fo = t('o').filter(m => m.gender === 'F').length;
  ok(Math.abs(fg - fo) <= 1, 'women split evenly between the teams (' + fg + ' v ' + fo + ')');
  wcAt[ev.members.findIndex(m => m.team === 'wc')]++;
  ok(T.join(ev, { name: 'Late', gender: 'F' }).error, 'a tenth person is told the places are taken');
  ok(T.join(ev, { name: 'p3', gender: 'F' }).already, 'signing up again shows the same team');
}
ok(wcAt[8] === 3000 && wcAt.slice(0, 8).every(c => c === 0), 'the last person to spin is always the Wild Card: ' + wcAt.join(','));
ok(T.newEvent({ size: 2 }).error && !T.newEvent({ size: 9, team1: 'A', team2: 'B' }).error, 'new sign-up checks the size');
ok(T.caps({ size: 8 }).wc === 0 && T.caps({ size: 9 }).wc === 1, 'Wild Card only for odd groups');

// accounts: one spin per account, the name comes from the account
{ const ev = Object.assign({ members: [] }, T.SUMMIT, { wildName: '' });
  const a = T.join(ev, { gender: 'F', name: 'ignored' }, { id: 'u1', name: 'Kimberly Brown' });
  ok(a.member && a.member.name === 'Kimberly Brown' && a.member.userId === 'u1', 'name comes from the account');
  ok(T.join(ev, { gender: 'M' }, { id: 'u1', name: 'Kimberly Brown' }).already, 'the same account cannot spin twice');
  ok(T.join(ev, { gender: 'F' }, { id: 'u2', name: 'kimberly brown' }).error, 'a second account with the same name is asked to add a surname');
  ok(!T.join(ev, {}, { id: 'u3', name: 'Ann' }).error, 'no gender question: an unlisted person is still placed'); }
// the private roster gives the gender, by email or by name
{ const ev = Object.assign({ members: [] }, T.SUMMIT, { roster: { 'kim@x.com': 'F', 'Andre Hall': 'M' } });
  ok(T.rosterGender(ev, { email: 'KIM@x.com' }, '') === 'F' && T.rosterGender(ev, {}, 'andre hall') === 'M' && T.rosterGender(ev, {}, 'Zed') === '', 'roster lookup by email or name');
  ok(T.join(ev, {}, { id: 'k', name: 'Kim', email: 'kim@x.com' }).member.gender === 'F', 'spin uses the roster gender'); }
// shirt sizes
{ const ev = Object.assign({ members: [] }, T.SUMMIT, { wildName: '' });
  T.join(ev, {}, { id: 'a', name: 'Amy' });
  ok(T.setSize(ev, { id: 'a' }, 'm').member.shirtSize === 'M', 'shirt size saved, upper case');
  ok(T.setSize(ev, { id: 'a' }, 'XXXL').error, 'unknown size refused');
  ok(T.setSize(ev, { id: 'zz' }, 'M').error, 'size needs a spin first'); }
// the admin places the Wild Card
{ const ev = Object.assign({ members: [] }, T.SUMMIT, { wildName: '' });
  ok(T.setWildTeam(ev, 'g').error, 'no Wild Card yet');
  ev.members.push({ name: 'W', team: 'wc' });
  ok(T.setWildTeam(ev, 'x').error && !T.setWildTeam(ev, 'o').error && T.publicEvent(ev).wildTeam === 'o', 'Wild Card joins the chosen team'); }
{ const ev = Object.assign({ members: [{ name: 'Kurt Stout', team: 'g', email: 'k@x.com', userId: 'u', gender: 'M', shirtSize: 'L' }] }, T.SUMMIT);
  const pm = T.publicEvent(ev).members[0];
  ok(pm.name === 'Kurt' && !pm.email && !pm.gender && !pm.shirtSize && !pm.userId, 'the page shows first names only, nothing private'); }
// the Wild Card's team comes from the spin
{ let seen = new Set();
  for (let k = 0; k < 200; k++) { const ev = Object.assign({ members: [] }, T.SUMMIT, { wildName: '' });
    for (let i = 0; i < 9; i++) T.join(ev, {}, { id: 'u' + i, name: 'P' + i });
    ok(ev.wildTeam === 'g' || ev.wildTeam === 'o', 'the Wild Card gets a team from the spin'); seen.add(ev.wildTeam); }
  ok(seen.size === 2, 'either team can get the Wild Card'); }
// confirmation email block
{ const ev = Object.assign({ members: [{ name: 'Kurt Stout', email: 'K@x.com', team: 'o', shirtSize: 'L' }, { name: 'W', email: 'w@x.com', team: 'wc' }], wildTeam: 'g' }, T.SUMMIT);
  const a = T.confirmationBlock(ev, 'k@x.com'), b2 = T.confirmationBlock(ev, 'new@x.com'), w = T.confirmationBlock(ev, 'w@x.com');
  ok(/Orange Blaze/.test(a) && /Shirt size L/.test(a) && !/Spin for your team/.test(a) && /See the teams/.test(a) && /team-draw/.test(a), 'a spun traveller sees their team, size and a link to the board');
  ok(/Spin for your team/.test(b2) && /team-draw/.test(b2), 'a traveller who has not spun gets the spin button');
  ok(/Wild Card, joining the Green Giants/.test(w) && /Choose your size/.test(w), 'the Wild Card sees their team and a size button'); }
// the first eight spins are mixed up: the order of teams varies, but they still finish 4 and 4
{ const orders = new Set();
  for (let k = 0; k < 500; k++) { const ev = Object.assign({ members: [] }, T.SUMMIT, { wildName: '' });
    for (let i = 0; i < 9; i++) T.join(ev, {}, { id: 'u' + i, name: 'P' + i });
    orders.add(ev.members.slice(0, 8).map(m => m.team).join('')); }
  ok(orders.size > 30, 'many different team orders across the first eight spins (' + orders.size + ')');
  ok([...orders].some(o => o.startsWith('gg')) && [...orders].some(o => o.startsWith('oo')), 'two in a row to the same team can happen'); }
// the owner named the Summit Wild Card: Natilda gets it whenever she spins, and nobody else does
{ const seven = () => { const ev = Object.assign({ members: [] }, JSON.parse(JSON.stringify(T.SUMMIT))); ev.roster = T.SUMMIT.roster;
    [['Kurt', 'g', 'XL'], ['Romane', 'g', 'L'], ['Rohane', 'g', 'L'], ['Levene', 'g', 'M'], ['Carole', 'o', 'M'], ['Lowenfield', 'o', 'XL'], ['Allecia', 'o', 'S']]
      .forEach(([n, t, z], i) => ev.members.push({ name: n, team: t, shirtSize: z, userId: 'u' + i, at: '2026-11-30T00:00:00Z' })); return ev; };
  for (let k = 0; k < 50; k++) {
    const a = seven(); const na = T.join(a, {}, { id: 'n', name: 'Natilda Brown' }), sa = T.join(a, {}, { id: 's', name: 'Sam Other' });
    ok(na.member.team === 'wc' && sa.member.team === 'o', 'Natilda first: she is the Wild Card, the last person fills Orange');
    ok(a.wildTeam === 'g', 'her team evens the women out (Green had fewer)');
    const b = seven(); const sb = T.join(b, {}, { id: 's', name: 'Sam Other' }), nb = T.join(b, {}, { id: 'n', name: 'Natilda Brown' });
    ok(sb.member.team === 'o' && nb.member.team === 'wc', 'Natilda last: still the Wild Card');
  }
  const c = seven(); c.members.find(m => m.name === 'Allecia').team = 'g'; c.members.find(m => m.name === 'Kurt').team = 'o';
  T.join(c, {}, { id: 's', name: 'Sam Other' });
  ok(T.join(c, {}, { id: 'z', name: 'Zed' }).error, 'with the team places full, only Natilda can take the Wild Card');
  const d = seven(); d.members.push({ name: 'Sam', team: 'o', userId: 's' }); d.members.push({ name: 'Natilda', team: 'wc', userId: 'n' });
  const r = T.balance(d), st = T.teamStats(d, r.assign);
  ok(Math.abs(st.g.M - st.o.M) <= 1 && Math.abs(st.g.F - st.o.F) <= 1 && r.assign[8] === undefined, 'balancing evens men and women and leaves the Wild Card alone');
  ok(T.suggestWildTeam(d, 'F', r.assign) === (st.g.F < st.o.F ? 'g' : st.o.F < st.g.F ? 'o' : T.suggestWildTeam(d, 'F', r.assign)), 'the Wild Card goes where there are fewer women');
  const sw = T.setWildPerson(d, 0);
  ok(d.members[0].team === 'wc' && d.members[8].team === 'g' && sw.swapped.name === 'Natilda', 'the owner can move the Wild Card to someone else, who swaps places'); }
// the owner can keep someone on a team while the rest are balanced
{ const ev = Object.assign({ members: [] }, JSON.parse(JSON.stringify(T.SUMMIT))); ev.roster = T.SUMMIT.roster;
  [['Kurt','g'],['Romane','g'],['Rohane','g'],['Levene','g'],['Carole','o'],['Lowenfield','o'],['Allecia','o'],['Chereece','o'],['Natilda','wc']].forEach(([n,t],i)=>ev.members.push({ name: n, team: t, userId: 'u'+i }));
  for (let k = 0; k < 30; k++) { const r = T.balance(ev, { 7: 'o' }), st = T.teamStats(ev, r.assign);
    ok(r.assign[7] === 'o' && st.g.M === 2 && st.g.F === 2 && st.o.M === 2 && st.o.F === 2, 'Chereece stays on Orange and both teams are 2 and 2'); } }
// someone placed by hand before their email was on file still gets their team in the confirmation
{ const ev = Object.assign({ members: [{ name: 'Chereece Williams', team: 'o', shirtSize: 'M' }], wildTeam: 'o' }, T.SUMMIT);
  const c = T.confirmationBlock(ev, 'c@x.com', 'Chereece Williams'), n = T.confirmationBlock(ev, 'z@x.com', 'Zed Other');
  ok(/Orange Blaze/.test(c) && /Shirt size M/.test(c) && !/Spin for your team/.test(c), 'matched by name: shows her team, not the spin');
  ok(/Spin for your team/.test(n), 'someone not on the board still gets the spin button'); }
// Field Day: 35 places split 17 and 18 with the Wild Card, no shirt sizes, Red Phoenix and Blue Thunder
{ const fd = Object.assign({ members: [] }, T.FIELD_DAY);
  for (let k = 0; k < 35; k++) T.join(fd, {}, { id: 'u' + k, name: 'P' + k + ' Test', email: 'p' + k + '@x.com' });
  const n = t => fd.members.filter(m => m.team === t).length;
  ok(n('g') === 17 && n('o') === 17 && n('wc') === 1 && (fd.wildTeam === 'g' || fd.wildTeam === 'o'), 'field day gives 17 and 17 plus a Wild Card who joins one team');
  ok(T.setSize(fd, { id: 'u0' }, 'M').error, 'field day takes no shirt size');
  const h = T.confirmationBlock(fd, 'p0@x.com', 'P0 Test');
  ok(/Red Phoenix|Blue Thunder|Wild Card/.test(h) && !/[Ss]hirt/.test(h) && /e=field-day/.test(h), 'field day confirmation shows the team, no shirts, its own page'); }

console.log(fails ? fails + ' failed' : 'team draw: all passed');
process.exit(fails ? 1 : 0);
