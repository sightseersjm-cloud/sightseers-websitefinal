/**
 * api/_lib/club-seed.js
 * Departures that Sight Seers itself runs and that ship with the site. Each one is added to the trips list once, the first time
 * the site asks for the list, and is then an ordinary trip: the owner edits, closes or deletes it in the admin. A deleted one is
 * not added again (the marker below remembers it was already added).
 */
const db = require('./db');
const { uid } = require('./auth');

const TRIPS = 'club-trips';
const MARKER = 'club-seeds';

/* the first wording of each seeded event, so a copy that has not been edited can be upgraded to the current wording */
const SUMMIT_V1 = {
  summary: 'A private team challenge led by Sight Seers: six challenges, two teams and one Summit Champion. Ten places.',
  description: 'A team challenge where nobody wins alone. Every challenge needs the whole team to plan, communicate and back each other up, while the Sight Seers Team Lead keeps the score. About four hours on site.\n\nTwo teams compete across six challenges. The team with the most points is crowned Summit Champions, with awards for Most Valuable Player, Best Team Spirit and Safe Rider.',
  included: [
    'Six team challenges: climbing wall relay, laser tag missions, a guided ATV convoy (not a race), a farm train tour with a team quiz, and team games',
    'A Sight Seers Team Lead to guide the day and keep the score',
    'Round trip coach transport',
    'A branded team shirt'
  ]
};

const SUMMIT_V2 = {
  summary: 'A private, Sight Seers led team challenge: climbing, laser tag, ATVs, a farm train and team games, scored across six challenges. Ten places.',
  description: 'The Summit Challenge turns a day out into a team sport. Two teams, six challenges and one rule that never changes: nobody wins alone. Every station asks the whole team to plan, communicate and back each other up, from the first team chant to the final round.\n\nYou will tackle a climbing wall in a relay, plot your tactics through laser tag missions, ride a guided ATV convoy where teamwork counts and racing does not, take a farm train tour with a team quiz, and settle the score over giant Jenga, cornhole and table tennis. Your Sight Seers Team Lead guides every step and keeps the scoreboard, so the day runs smoothly and you can focus on the game.\n\nPoints are earned at every station for speed, accuracy and teamwork, and the closing round counts double, so there is always a comeback to chase. When the final scores are in, the Summit Champions are crowned, with awards for Most Valuable Player, Best Team Spirit and Safe Rider. Allow about four hours on site.',
  included: [
    'Six scored team challenges: a climbing wall relay, laser tag missions, a guided ATV convoy (a ride, not a race), a farm train tour with a team quiz, and a final round of team games',
    'A Sight Seers Team Lead to guide the day and keep the score',
    'Round trip coach transport',
    'A branded team shirt'
    
  ]
};

const SUMMIT_V3 = {
  summary: 'A private, Sight Seers led team challenge: climbing, laser tag, ATVs, a farm train and team games, scored across six challenges. Ten places.',
  description: 'The Summit Challenge turns a day out into a team sport. Two teams, six challenges and one rule: nobody wins alone. Every station needs the whole team to plan, communicate and back each other up, with your Sight Seers Team Lead guiding the day and keeping score.\n\nPoints are earned for speed, accuracy and teamwork, and the closing round counts double, so there is always a comeback to chase. The Summit Champions are crowned at the end, with awards for Most Valuable Player, Best Team Spirit and Safe Rider. About four hours on site.',
  included: [
    'Six scored team challenges: a climbing wall relay, laser tag missions, a guided ATV convoy (a ride, not a race), a farm train tour with a team quiz, and a final round of team games',
    'A Sight Seers Team Lead to guide the day and keep the score',
    'Round trip coach transport',
    'A branded team shirt'
    
  ]
};

/* The Summit Challenge: Field Day. A private corporate version of the challenge played as a field day at a park: listed so people can see
   what it is and ask about it. The venue, the date and the prices are kept off the public page (quoted per request). */
/* the first wording (before the streamlined proposal): a copy still showing it, field by field, is brought up to date */
const FIELD_DAY_V1 = {
  summary: 'A private, Sight Seers led team challenge played as a field day: sixteen scored events, two teams and a trophy. By request.',
  description: 'The Summit Challenge: Field Day is a private team event played as a field day. Two teams, sixteen scored events and one rule: nobody wins alone. Your Sight Seers Team Leads run the day and keep the score, and the winning team takes home the Summit Champions trophy.\n\nThis event is planned around your team. Tell us your group size and date, and we will send a proposal.',
  included: ['Sixteen scored team events and 575 points up for grabs', 'Field day classics and team games, run by Sight Seers Team Leads', 'A complimentary DJ and MC, and the Summit Champions trophy', 'A first aid responder on site and an ambulance on standby'],
  notIncluded: ['Lunch and drinks', 'Team shirts and coach transport (optional extras)'],
  itinerary: [{ title: 'Field day', text: 'Teams are drawn on arrival, then take on relays, games and the final tug of war, with a short team debrief over lunch. The trophy is presented to the winning team at the close.' }]
};
const FIELD_DAY = {
  key: 'summit-challenge-field-day',
  rev: 3,
  previous: [],
  migrations: [{ rev: 3, patch: (cur, next) => (/Tell us your group size and date, and we will send a proposal\.$/.test(cur.description || '') && /eleven scored events/.test(cur.description || '') ? { description: next.description } : {}) }, { rev: 2, patch: (cur, next) => {
    const out = {};
    Object.keys(FIELD_DAY_V1).forEach(k => { if (JSON.stringify(cur[k]) === JSON.stringify(FIELD_DAY_V1[k])) out[k] = next[k]; });
    return out;
  } }],
  sameLeaderAs: { slug: 'legend-escape-weekend-jamaica', title: /legend escape weekend/i },
  trip: {
    title: 'The Summit Challenge: Field Day',
    slug: 'the-summit-challenge-field-day',
    status: 'open',
    destination: '',
    country: 'Jamaica',
    dateText: 'January 28, 2027',
    startDate: '2027-01-28', endDate: '2027-01-28',
    summary: 'A private, Sight Seers led team challenge played as a field day: eleven scored events, two teams and a trophy. By request.',
    description: 'The Summit Challenge: Field Day is a private team event played as a field day. Two teams, eleven scored events and one rule: nobody wins alone. Your Sight Seers Team Leads run the day and keep the score, and the winning team takes home the Summit Champions trophy.\n\nPart of the team? Join on this page with your own email and create a password. The team spin opens on Thursday 21 January.',
    included: [
      'Eleven scored team events and 420 points up for grabs',
      'Field day classics, team games and a closing dance-off, run by Sight Seers Team Leads',
      'A live team draw on our website and a live scoreboard',
      'The Summit Champions trophy for the winning team'
    ],
    notIncluded: ['Lunch and drinks', 'Coach transport and team sweatbands (optional extras)'],
    itinerary: [{ title: 'Field day', text: 'Teams are drawn before the day with a live spin on our website. They take on relay races and games in the morning, break for lunch and a team meeting, then finish with mini golf, tic tac toe and a dance-off. The trophy is presented to the winning team at the close.' }],
    theme: 'Adventure',
    image: '', imageAlt: '',
    priceText: '',
    paymentNote: '',
    seatsTotal: 0,
    organizerName: 'Sight Seers Caribbean Adventures',
    organizerCommunity: '',
    organizerBio: '',
    organizerEmail: '',
    showOrganizer: true,
    reward: '', rewardStatus: 'not_set',
    internalNote: 'Private event: the location is hidden on the public site. Listed for information. Prices are quoted per request, so none are shown.',
    privateEvent: true,
    arrival: {
      getting: 'The meeting point and time are shared once your team is confirmed.',
      bring: 'Comfortable activewear\n!Closed toe athletic shoes\nA refillable water bottle\nSunscreen and insect repellent\nA hat or cap',
      before: 'Complete a short waiver and medical form before the day.'
    },
    groupLink: '', sponsors: [], gallery: []
  }
};

/* Adventure Day: a private group day the invited guests join here, so each of them earns the passport stamp. The client, the places
   visited, the group size and the price are left out of every field. The exact date is stored (the stamp needs it) but dateHidden keeps
   it off the public site. */
const ADVENTURE_DAY = {
  key: 'private-adventure-day',
  rev: 1,
  previous: [],
  migrations: [],
  trip: {
    title: 'Adventure Day',
    slug: 'private-adventure-day',
    status: 'open',
    destination: '',
    country: 'Jamaica',
    dateText: 'January 2027',
    startDate: '2027-01-21', endDate: '2027-01-21', dateHidden: true,
    summary: 'A private group day planned by Sight Seers: a waterfall climb in the morning and a private yacht in the afternoon.',
    description: 'Adventure Day is a private day for one invited group. The morning is a waterfall climb. The afternoon is on a private yacht, with snorkelling and time to relax on the water.\n\nPart of the group? Ask for a place with your own email. Once you are confirmed, this trip is on your Sight Seers account, and you earn a Travel Club passport stamp after the day.',
    included: [
      'Entry to a waterfall',
      'A private yacht for the group',
      'Complimentary snorkelling',
      'A Travel Club passport stamp after the trip'
    ],
    notIncluded: ['Food and drinks, planned around each group'],
    itinerary: [{ title: 'Falls and yacht', text: 'Climb the falls in the morning, take a break, then board the yacht for an afternoon of snorkelling and relaxing on the water.' }],
    theme: 'Adventure',
    image: '', imageAlt: '',
    priceText: '',
    paymentNote: '',
    seatsTotal: 0,
    organizerName: 'Sight Seers Caribbean Adventures',
    organizerCommunity: '',
    organizerBio: '',
    organizerEmail: '',
    showOrganizer: true,
    reward: '', rewardStatus: 'not_set',
    internalNote: 'Private group. Confirm only the invited guests: a guest must be Confirmed or Booked to earn the stamp, which lands the day after the trip. This page is public, so keep the client name, exact date, places, group size and price off it. If the date moves, change the start and end dates here.',
    privateEvent: true,
    groupLink: '', sponsors: [], gallery: []
  }
};

const SEEDS = [{
  key: 'summit-challenge',
  rev: 7,
  previous: [SUMMIT_V1, SUMMIT_V2, SUMMIT_V3],
  /* rev 4: the date, a Day by day entry, and no inherited community line. Each change is only made where the field still has
     the value it was seeded with, so anything the owner changed is left alone. */
  migrations: [{ rev: 4, patch: (have, trip) => {
    const out = {};
    if ((have.dateText === 'TBA, date to be announced') && !have.startDate) { out.dateText = trip.dateText; out.startDate = trip.startDate; out.endDate = trip.endDate; }
    if (!Array.isArray(have.itinerary) || !have.itinerary.length) out.itinerary = trip.itinerary;
    if (have.organizerCommunity === 'Legend Escape Weekend') out.organizerCommunity = '';
    return out;
  } }, { rev: 6, patch: (have, trip) => {
    /* rev 6: the shoes line in What to bring shows in red (a line starting with ! is highlighted), only if the list is unchanged */
    const arr = have.arrival || {};
    const old = 'Comfortable activewear\nClosed toe athletic shoes\nA refillable water bottle\nSunscreen and insect repellent\nSnacks';
    return arr.bring === old ? { arrival: Object.assign({}, arr, { bring: trip.arrival.bring }) } : {};
  } }, { rev: 7, patch: (have, trip) => {
    /* rev 7: Before the day points the group to the team spin, only if that list is unchanged */
    const arr = have.arrival || {};
    const old = 'Complete a short waiver and medical form before the day.\nShare your shirt size when your place is confirmed.';
    return arr.before === old ? { arrival: Object.assign({}, arr, { before: trip.arrival.before }) } : {};
  } }],
  /* led by the same account that leads this trip (found by its web address, or by its title) */
  sameLeaderAs: { slug: 'legend-escape-weekend-jamaica', title: /legend escape weekend/i },
  trip: {
    title: 'The Summit Challenge',
    slug: 'the-summit-challenge',
    status: 'open',
    destination: '',
    country: 'Jamaica',
    dateText: 'December 10, 2026',
    startDate: '2026-12-10', endDate: '2026-12-10',
    summary: 'A private, Sight Seers led team challenge: climbing, laser tag, ATVs, a farm train and team games, scored across six challenges. Ten places.',
    description: 'The Summit Challenge turns a day out into a team sport. Two teams, six challenges and one rule: nobody wins alone. Every station needs the whole team to plan, communicate and back each other up, with your Sight Seers Team Lead guiding the day and keeping score.\n\nPoints are earned for speed, accuracy and teamwork, and the closing round counts double, so there is always a comeback to chase. The winning team is crowned the Summit Champions at the end of the day. About four hours on site.',
    included: [
      'Six scored team challenges: a climbing wall relay, laser tag missions, a guided ATV convoy (a ride, not a race), a farm train tour with a team quiz, and a final round of team games',
      'A Sight Seers Team Lead to guide the day and keep the score',
      'Round trip coach transport',
      'A branded team shirt'
    ],
    notIncluded: ['Meals and refreshments'],
    itinerary: [{ title: 'Challenge day', text: 'Meet at the meeting point shared once you are confirmed and ride the coach to base camp. Set your team chant, then take on the climbing wall relay, laser tag missions, the guided ATV convoy, the farm train quiz and the final round of team games. Final scores are announced and the Summit Champions are crowned.' }],
    theme: 'Adventure',
    image: '', imageAlt: '',
    priceText: '',
    paymentNote: '',
    seatsTotal: 10,
    organizerName: 'Sight Seers Caribbean Adventures',
    organizerCommunity: '',
    organizerBio: '',
    organizerEmail: '',
    showOrganizer: true,
    reward: '', rewardStatus: 'not_set',
    internalNote: 'Private event: the location is hidden on the public site. Add the date and the price in the admin when they are set.',
    privateEvent: true,
    arrival: {
      getting: 'The meeting point is shared once your place is confirmed. Please arrive 15 minutes before departure.',
      bring: 'Comfortable activewear\n!Closed toe athletic shoes\nA refillable water bottle\nSunscreen and insect repellent\nSnacks',
      before: 'Complete a short waiver and medical form before the day.\nShare your shirt size when your place is confirmed.\nSign in to your Sight Seers account and spin for your team at sightseerscaribbean.com/team-draw'
    },
    groupLink: '', sponsors: [], gallery: []
  }
}, FIELD_DAY, ADVENTURE_DAY];

let checked = false;
async function ensureSeeds() {
  if (checked) return;
  const doc = (await db.getDoc(MARKER)) || {};
  const done = Array.isArray(doc.done) ? doc.done.slice() : [];
  const trips = await db.getCollection(TRIPS);
  let changed = false;
  const same = (a, b) => JSON.stringify([a.summary || '', a.description || '', a.included || []]) === JSON.stringify([b.summary || '', b.description || '', b.included || []]);
  for (const s of SEEDS) {
    /* a copy that still has the wording it was created with (nobody has edited it) is brought up to the current wording */
    const have = trips.find(x => x.slug === s.trip.slug);
    const revWas = have && (have.seedRev || 1);   // read before the wording update below moves it on
    if (have && (have.seedRev || 1) < s.rev && (s.previous || []).concat(have.seedSnap ? [have.seedSnap] : []).some(p => same(have, p))) {
      const now = { summary: s.trip.summary, description: s.trip.description, included: s.trip.included };
      await db.updateInCollection(TRIPS, have.id, Object.assign({ seedRev: s.rev, seedSnap: now }, now));
    }
    const cur = trips.find(x => x.slug === s.trip.slug);
    if (cur) {
      const fromRev = revWas || cur.seedRev || 1;
      let patch = null;
      (s.migrations || []).filter(m => m.rev > fromRev && m.rev <= s.rev).forEach(m => { patch = Object.assign(patch || {}, m.patch(cur, s.trip)); });
      if (patch !== null) await db.updateInCollection(TRIPS, cur.id, Object.assign({ seedRev: s.rev }, patch));
    }
    if (done.indexOf(s.key) > -1) continue;
    if (!trips.some(t => t.slug === s.trip.slug)) {
      const rec = Object.assign({ id: uid(), createdAt: new Date().toISOString(), applicationId: null, seedRev: s.rev, seedSnap: { summary: s.trip.summary, description: s.trip.description, included: s.trip.included } }, s.trip);
      /* take the leader details from the trip it should share a leader with, so that account runs this one too */
      const src = s.sameLeaderAs && (trips.find(t => t.slug === s.sameLeaderAs.slug) || trips.find(t => s.sameLeaderAs.title.test(String(t.title || ''))));
      if (src && (src.organizerUserId || src.organizerEmail || src.organizerName)) {
        ['organizerUserId', 'organizerEmail', 'organizerName', 'organizerBio'].forEach(k => { if (src[k] !== undefined) rec[k] = src[k]; });
        rec.showOrganizer = true;
      }
      await db.addToCollection(TRIPS, rec);
    }
    done.push(s.key); changed = true;
  }
  if (changed) await db.setDoc(MARKER, { done });
  checked = true;
}
function resetForTests() { checked = false; }

module.exports = { ensureSeeds, resetForTests, SEEDS };
