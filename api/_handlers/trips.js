/**
 * api/_handlers/trips.js
 * Travel Club: approved group trips (Join a Trip) and the organizers who recruit for them (Lead a Trip).
 *
 *   GET  /api/trips                    public: the departures that are open (or full, as a waitlist)
 *   GET  /api/trips?slug=<slug>        public: one departure
 *   GET  /api/trips?mine=1             signed in: my applications, the trips I lead (with counts), and my own interest requests
 *   GET  /api/trips?admin=1            admin: every trip, application and interest request
 *   POST { action:'interest' }         public: ask to join a trip, or ask to hear when one opens
 *   POST { action:'apply' }            public: apply to lead a trip
 *   POST { action:'application-invite' } signed in: change the number of people you would invite (your own application only)
 *   GET  /api/trips?partners=1         public: the travel insurance and eSIM referral links (as the admin set them)
 *   POST { action:'partners-save' }    admin: set the referral links, titles and notes
 *   POST { action:'trip-save' }        admin: create or update a trip
 *   POST { action:'trip-delete-mine' } signed in (the trip's leader): delete their own trip, its requests and the application it came from; booked travelers block it
 *   POST { action:'application-delete-mine' } signed in: delete their own application and any trip made from it
 *   POST { action:'account-reset' }    admin: clear one account's applications, trips and requests and keep the account (booked travelers are never removed)
 *   POST { action:'trip-delete' }      admin: delete a trip, its requests and the leader application it was drafted from
 *   POST { action:'application-review' } admin: approve, decline or ask for more information (optionally drafts the trip)
 *   POST { action:'interest-update' }  admin: move a traveler through new, contacted, confirmed, booked, cancelled, waitlist
 *   POST { action:'trip-group-link' }  signed in (the trip's leader): add the WhatsApp group or channel link; joiners are emailed it
 *   POST { action:'notice-seen' }      signed in: mark a dashboard popup (approved, trip live, group link) as seen
 *   POST { action:'payout-add' }       admin: record a reward paid to a leader for a trip (amount, method, reference); the leader sees it on their trip card
 *   POST { action:'payout-delete' }    admin: remove a payout record
 *   POST { action:'trip-info-save' }   signed in (the trip's leader, or the owner): set the summary, details, included and not-included lists shown on the public trip page
 *   POST { action:'checklist-tick' }   signed in: tick (or untick) a before-you-go item on my own trip request
 *   POST { action:'destination-save' } admin: save or approve entry information for a destination (general card, or one passport)
 *   POST { action:'destination-reset' } admin: put a destination back to its research draft
 *   POST { action:'trip-update-post' } signed in (the trip's leader, or the owner): post an update on a trip; everyone who joined is emailed and sees it on their dashboard
 *   POST { action:'trip-update-delete' } signed in: take an update down (its author, or the owner)
 *   POST { action:'advisory-post' }    admin: preview ({dryRun:true}) or send an advisory to every upcoming trip set to a country
 *   POST { action:'automation-save' }  admin: switch the automatic emails (waitlist promotion, reminders, leader digest) on or off
 *   POST { action:'trip-announce' }    admin: email the 'Be first to hear about new trips' list about an open trip (once per trip)
 *   GET  ?unsub=<id>&k=<signature>     the one-click link in that email: takes the address off the list
 *   POST { action:'automation-run' }   admin: preview what would send today ({dryRun:true}), or run the daily job now
 *   POST { action:'trip-photo-upload' } signed in (the trip's leader or co-leader): upload one photo (JPG, PNG or WebP, resized in the browser)
 *   POST { action:'trip-photos-save' }  signed in (the trip's leader or co-leader, or the owner): set the banner photo and the photo section
 *   POST { action:'co-invite' }        signed in (the trip's main leader): invite one co-leader by email
 *   POST { action:'co-respond' }       signed in (the invited person): accept or decline; an accepted co-leader waits for the owner's approval
 *   POST { action:'co-remove' }        signed in (the main leader, or the owner): cancel the invitation or remove the co-leader
 *   POST { action:'co-review' }        admin: approve or decline a co-leader who accepted
 *
 * Co-leaders: a trip has one main leader and at most one co-leader. Once the owner approves them, a co-leader can edit the trip
 * details, post updates and add the group link, gets the same trip emails, and is shown on the trip page. Only the main leader
 * can delete the trip or change the co-leader. Rewards are paid to the main leader, who shares them with the co-leader.
 *
 * Nothing here invents a price, a seat count, a reward or a departure: a trip only exists when an admin enters it,
 * seats are only shown when an admin sets them, and an organizer's reward is private text an admin writes per trip.
 * Travelers are never charged here. Sight Seers confirms availability and payment terms with them first.
 */

const db = require('../_lib/db');
const { getUser, requireAdmin, uid, hashPassword, validatePassword, createToken, requirePerm, requireOwner } = require('../_lib/auth');
const crypto = require('crypto');
const { sendEmail, BUSINESS_EMAIL } = require('../_lib/email');
const trip = require('../_lib/trip');
const inboxLib = require('../_lib/inbox');
const { geo } = require('../_lib/geo');
const auto = require('../_lib/club-auto');
const updates = require('../_lib/club-updates');
const entryLib = require('../_lib/club-entry');
const teamDraw = require('../_lib/team-draw');
const payouts = require('../_lib/club-payouts');

const TRIPS = 'club-trips';
const APPS = 'club-applications';
const INTERESTS = 'club-interests';
const SETTINGS = 'club-settings';
const ACTIVITY = 'club-activity';
const SITE = (process.env.SITE_URL || 'https://www.sightseerscaribbean.com').replace(/\/+$/, '');

const TRIP_STATUS = ['draft', 'open', 'full', 'closed'];
const APP_STATUS = ['pending', 'needs_info', 'approved', 'declined'];
const INTEREST_STATUS = ['new', 'contacted', 'confirmed', 'booked', 'cancelled', 'waitlist'];
const REWARD_STATUS = ['not_set', 'agreed', 'earned', 'paid'];
const COMMUNITY_TYPES = ['Creator or influencer', 'Birthday or celebration organizer', 'Alumni or school representative', 'Club or association', 'Fitness instructor or coach', 'Faith or community group', 'Other group leader'];
const GROUP_SIZES = ['5 to 10', '11 to 20', '21 to 40', '41 or more', 'Not sure yet'];
const AUDIENCE_SIZES = ['Fewer than 25', '25 to 100', '100 to 500', '500 to 2,000', '2,000 to 10,000', 'More than 10,000'];
const CHANNELS = ['Instagram', 'TikTok', 'YouTube', 'WhatsApp or group chat', 'Email list', 'Events or in person', 'Other'];
const EXPERIENCE = ['I have organized group trips', 'I have organized events, not trips', 'This would be my first'];
const STYLES = ['Adventure and excursions', 'Villa and relaxation', 'Celebration or party', 'Wellness or fitness', 'Culture and food', 'Group retreat or learning'];
/* a trip's theme, shown as a tag on the departures board and the trip page; a fixed list so the tags stay tidy */
const THEMES = ['Yacht and party', 'Girls trip', 'Guys trip', 'Festival', 'Birthday', 'Family', 'Wellness', 'Adventure', 'Food and culture', 'Alumni and Greek life'];
const PAYMENT_NOTE = 'We confirm availability and payment terms with you by email before anything is charged.';

/* ---------- small helpers ---------- */
function str(v, max) { return String(v == null ? '' : v).trim().slice(0, max || 200); }
function lower(v, max) { return str(v, max).toLowerCase(); }
function isEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || '')); }
function int(v, min, max, dflt) {
  const n = parseInt(v, 10);
  if (isNaN(n)) return dflt;
  return Math.min(max, Math.max(min, n));
}
function oneOf(v, list, dflt) { return list.indexOf(v) > -1 ? v : dflt; }
/* the day-by-day plan: up to 14 days, each a short title and a line or two about it */
function cleanDays(v) {
  let arr = v;
  if (typeof arr === 'string') { try { arr = JSON.parse(arr); } catch (e) { arr = []; } }
  if (!Array.isArray(arr)) return [];
  return arr.map(d => ({ title: str(d && d.title, 80), text: String(d && d.text != null ? d.text : '').replace(/\r\n/g, '\n').trim().slice(0, 400) }))
    .filter(d => d.title || d.text).slice(0, 14);
}
function manyOf(v, list, max) {
  const arr = Array.isArray(v) ? v : (v == null || v === '' ? [] : [v]);
  const out = [];
  arr.forEach(x => { const t = str(x, 60); if (list.indexOf(t) > -1 && out.indexOf(t) === -1) out.push(t); });
  return out.slice(0, max || list.length);
}
function slugify(v) {
  return String(v || '').toLowerCase().replace(/[‘’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}
/* arrival and what to bring: three short sections the leader or Sight Seers fills in; blank sections are dropped */
function arrivalClean(v) {
  let a = v;
  if (typeof a === 'string') { try { a = JSON.parse(a); } catch (e) { a = {}; } }
  if (!a || typeof a !== 'object') return null;
  const pick = k => String(a[k] == null ? '' : a[k]).replace(/\r\n/g, '\n').trim().slice(0, 1500);
  const out = { getting: pick('getting'), bring: pick('bring'), before: pick('before') };
  return (out.getting || out.bring || out.before) ? out : null;
}
function lines(v, maxItems, maxLen) {
  return String(v == null ? '' : (Array.isArray(v) ? v.join('\n') : v)).split(/\r?\n/).map(x => x.trim()).filter(Boolean).slice(0, maxItems || 12).map(x => x.slice(0, maxLen || 160));
}
function paragraphs(v) {
  return String(v == null ? '' : v).split(/\r?\n\s*\r?\n/).map(x => x.trim()).filter(Boolean).slice(0, 12).map(x => x.slice(0, 1400));
}
/* a sponsor's logo: one of our own files, or a full https link */
function logoUrl(v) {
  const u = str(v, 500);
  if (!u) return '';
  if (/^\/(logos|assets)\/[\w\-./]+$/.test(u)) return u;
  if (/^https:\/\/[^\s"'<>]+$/.test(u)) return u;
  return '';
}
function cleanSponsors(list) {
  const out = [];
  const rows = Array.isArray(list) ? list.slice(0, 6) : [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || {};
    const name = str(r.name, 80), logo = logoUrl(r.logo), url = str(r.url, 400), note = str(r.note, 160);
    if (!name && !r.logo && !url && !note) continue;          /* an empty row is ignored */
    if (!name) return { error: 'Sponsor ' + (i + 1) + ' needs a name, or remove that row.' };
    if (r.logo && !logo) return { error: name + ': the logo must be one of our logo files (starting with /logos/) or a full https:// link.' };
    if (url && !/^https:\/\/[^\s"'<>]+$/.test(url)) return { error: name + ': the link must start with https://' };
    out.push({ name, logo, url, note });
  }
  return { value: out };
}
function safeUrl(v) {
  const u = str(v, 500);
  if (!u) return '';
  if (/^\/assets\/[\w\-./]+$/.test(u)) return u;
  /* a photo uploaded through the admin image changer is served from the site's private store */
  if (/^\/api\/images\?file=[a-z-]+\/[0-9a-f-]{36}\.(jpg|png|webp|gif)$/.test(u)) return u;
  if (/^https:\/\/[^\s"'<>]+$/.test(u)) return u;
  return '';
}
function groupLinkOf(v) {
  const u = str(v, 400);
  if (!u) return '';
  try { const x = new URL(u); return x.protocol === 'https:' && x.hostname.indexOf('.') > 0 ? x.toString() : ''; } catch (e) { return ''; }
}
function isoDate(v) {
  const s = str(v, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}
function ip(req) {
  return String((req.headers && (req.headers['x-forwarded-for'] || req.headers['x-real-ip'])) || '').split(',')[0].trim() || 'unknown';
}

/* a light per-address limit on the public forms (the serverless instance keeps it, like the sign-in limit) */
const hits = new Map();
function allow(key, max, windowMs) {
  const now = Date.now(), rec = hits.get(key);
  if (!rec || now - rec.start > windowMs) { hits.set(key, { start: now, count: 1 }); return true; }
  rec.count++;
  return rec.count <= max;
}

function mail(to, subject, heading, body) {
  return sendEmail({ to, replyTo: BUSINESS_EMAIL, subject, html: trip.shell(heading, body, ' ') });
}
/* an email must never break the request that caused it */
async function safe(label, p) { try { await p; } catch (e) { console.error('club ' + label + ' email', e && e.message); } }
function button(url, label) {
  return '<p style="margin:18px 0"><a href="' + trip.esc(url) + '" style="display:inline-block;background:#063a63;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px">' + trip.esc(label) + '</a></p>';
}
function adminMail(subject, heading, body, replyTo) {
  return sendEmail({ replyTo: replyTo || undefined, subject, html: trip.shell(heading, body, ' ') });
}
/* a running log the admin overview reads: who did what, and when */
async function log(type, text, ref) {
  try {
    await db.addToCollection(ACTIVITY, { id: uid(), type, text: str(text, 300), ref: str(ref, 40), at: new Date().toISOString() });
  } catch (e) { console.error('club activity', e && e.message); }
}
function joinedPeople(list) {
  return list.filter(i => i.status !== 'cancelled' && i.status !== 'waitlist').reduce((n, i) => n + (i.partySize || 1), 0);
}
/* a place may have opened: let the automatic waitlist step run (it checks the owner's switch itself, and never breaks the request) */
/* a trip just opened: the 'Be first to hear about new trips' list gets one email about it (if the owner has that switched on) */
async function announceSafe(tripId) {
  try { return await require('../_lib/club-announce').announceTrip(tripId); } catch (e) { console.error('club announce', e && e.message); return null; }
}
async function promoteSafe(tripId) {
  if (!tripId) return [];
  try { return await auto.promoteWaitlist(tripId); } catch (e) { console.error('club waitlist', e && e.message); return []; }
}
function activeJoiners(list) { return list.filter(i => i.status !== 'cancelled' && i.status !== 'waitlist'); }
function hasGroupLink(t) { return !!(t && t.groupLink); }

/* ---------- shaping ---------- */
function travelersCounted(interests, tripId) {
  return interests.filter(i => i.tripId === tripId && (i.status === 'confirmed' || i.status === 'booked'))
    .reduce((n, i) => n + (i.partySize || 1), 0);
}

/* the leader's own account (photo and intro), found by id or by the organizer email */
function leaderOf(t, users) {
  if (!users || !users.length) return null;
  return users.find(u => t.organizerUserId && u.id === t.organizerUserId) || users.find(u => t.organizerEmail && lower(u.email, 120) === t.organizerEmail) || null;
}
function coLeaderOf(t, users) {
  const c = t && t.coLeader;
  if (!c || c.status !== 'approved' || !users || !users.length) return null;
  return users.find(u => c.userId && u.id === c.userId) || users.find(u => c.email && lower(u.email, 120) === c.email) || null;
}
function publicTrip(t, interests, leader, coUser) {
  const co = t.coLeader && t.coLeader.status === 'approved' ? t.coLeader : null;
  const coName = co ? (co.name || (coUser && coUser.name) || '') : '';
  const total = t.seatsTotal || 0;
  const taken = total ? travelersCounted(interests, t.id) : 0;
  return {
    id: t.id,
    slug: t.slug,
    title: t.title,
    destination: t.privateEvent ? '' : t.destination,
    country: t.privateEvent ? '' : t.country,
    private: !!t.privateEvent,
    arrival: t.arrival || null,
    dateText: t.dateText,
    /* a trip can keep its exact date off the public site (dateHidden); the stored date still drives the reminders and the passport stamp */
    startDate: t.dateHidden ? '' : t.startDate,
    endDate: t.dateHidden ? '' : t.endDate,
    summary: t.summary,
    description: paragraphs(t.description),
    included: t.included || [],
    notIncluded: t.notIncluded || [],
    itinerary: t.itinerary || [],
    theme: t.theme || '',
    image: t.image,
    imageAlt: t.imageAlt || t.title,
    priceText: t.priceText,
    paymentNote: t.paymentNote || PAYMENT_NOTE,
    status: t.status,
    seats: total ? { total, left: Math.max(0, total - taken) } : null,
    led: !t.privateEvent && !!(t.organizerName || t.organizerEmail),
    sponsors: t.sponsors || [],
    gallery: t.gallery || [],
    organizer: t.showOrganizer && t.organizerName ? { name: t.organizerName + (coName ? ' & ' + coName : ''), mainName: t.organizerName, coName: coName, coPhoto: (coUser && coUser.avatarUrl) || '', community: t.organizerCommunity || '', bio: (leader && leader.bio) || t.organizerBio || '', photo: (leader && leader.avatarUrl) || '' } : null
  };
}

function cleanTrip(b, existing, all) {
  const title = str(b.title, 120);
  if (title.length < 3) return { error: 'Give the trip a title.' };
  const status = oneOf(b.status, TRIP_STATUS, existing ? existing.status : 'draft');
  let slug = slugify(b.slug || (existing && existing.slug) || title);
  if (!slug) return { error: 'The trip needs a web address (slug).' };
  if (all.some(t => t.slug === slug && (!existing || t.id !== existing.id))) return { error: 'Another trip already uses that web address. Change the slug.' };
  const out = {
    title, slug, status,
    destination: str(b.destination, 80),
    country: str(b.country, 60),
    dateText: str(b.dateText, 80),
    startDate: isoDate(b.startDate),
    endDate: isoDate(b.endDate),
    summary: str(b.summary, 300),
    description: String(b.description == null ? '' : b.description).trim().slice(0, 6000),
    included: lines(b.included, 14, 140),
    /* an older admin screen that does not send the list keeps what is there */
    notIncluded: b.notIncluded !== undefined ? lines(b.notIncluded, 10, 140) : ((existing && existing.notIncluded) || []),
    itinerary: b.itinerary !== undefined ? cleanDays(b.itinerary) : ((existing && existing.itinerary) || []),
    theme: b.theme !== undefined ? oneOf(b.theme, THEMES, '') : ((existing && existing.theme) || ''),
    image: safeUrl(b.image),
    imageAlt: str(b.imageAlt, 140),
    priceText: str(b.priceText, 120),
    paymentNote: str(b.paymentNote, 300) || PAYMENT_NOTE,
    seatsTotal: int(b.seatsTotal, 0, 500, 0),
    organizerName: str(b.organizerName, 80),
    organizerCommunity: str(b.organizerCommunity, 100),
    organizerBio: str(b.organizerBio, 600),
    organizerEmail: lower(b.organizerEmail, 120),
    showOrganizer: !!b.showOrganizer,
    /* a private event: the place is not shown on the public site (the owner still sees it) */
    privateEvent: b.privateEvent !== undefined ? !!b.privateEvent : !!(existing && existing.privateEvent),
    reward: str(b.reward, 600),
    rewardStatus: oneOf(b.rewardStatus, REWARD_STATUS, 'not_set'),
    internalNote: str(b.internalNote, 1000),
    groupLink: groupLinkOf(b.groupLink),
  };
  /* extra photos for the trip page (optional, up to twelve) */
  if (b.gallery !== undefined) {
    const g = [];
    const rows = Array.isArray(b.gallery) ? b.gallery.slice(0, 12) : [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] || {};
      if (!str(r.url, 500)) continue;
      const url = safeUrl(r.url);
      if (!url) return { error: 'Photo ' + (i + 1) + ' is not a photo from the site library or a full https:// link.' };
      g.push({ url, alt: str(r.alt, 140) });
    }
    out.gallery = g;
  } else out.gallery = (existing && existing.gallery) || [];
  /* brands that back this trip (optional, up to six): shown on the trip page, the departures list and the leader's dashboard */
  if (b.sponsors !== undefined) {
    const sp = cleanSponsors(b.sponsors);
    if (sp.error) return { error: sp.error };
    out.sponsors = sp.value;
  } else out.sponsors = (existing && existing.sponsors) || [];
  if (b.groupLink && !out.groupLink) return { error: 'The group link must start with https://, for example your WhatsApp invite link.' };
  if (out.organizerEmail && !isEmail(out.organizerEmail)) return { error: 'The organizer email is not a valid address.' };
  if (status === 'open' || status === 'full') {
    if (!out.summary) return { error: 'Add a short summary before the trip opens.' };
    if (!out.dateText && !out.startDate) return { error: 'Add the dates before the trip opens.' };
  }
  return { value: out };
}

function statusCounts(list) {
  const c = { total: list.length, new: 0, contacted: 0, confirmed: 0, booked: 0, cancelled: 0, waitlist: 0, travelers: 0 };
  list.forEach(i => { c[i.status] = (c[i.status] || 0) + 1; if (i.status === 'confirmed' || i.status === 'booked') c.travelers += (i.partySize || 1); });
  return c;
}

/* the main leader: the account the trip was made for */
function isMainLeader(t, user) {
  if (!user) return false;
  const mail_ = lower(user.email, 120);
  return (t.organizerUserId && t.organizerUserId === user.id) || (!!t.organizerEmail && !!mail_ && t.organizerEmail === mail_);
}
/* an approved co-leader (an invitation, or one waiting for the owner, gives no access) */
function isCoLeader(t, user) {
  const c = t && t.coLeader;
  if (!user || !c || c.status !== 'approved') return false;
  const mail_ = lower(user.email, 120);
  return (c.userId && c.userId === user.id) || (!!c.email && !!mail_ && c.email === mail_);
}
/* who may run the trip day to day: its main leader or its approved co-leader */
function ownsTrip(t, user) { return isMainLeader(t, user) || isCoLeader(t, user); }
/* everyone who leads the trip, for the trip emails */
function leaderEmails(t) {
  const out = [];
  if (t && t.organizerEmail) out.push(t.organizerEmail);
  const c = t && t.coLeader;
  if (c && c.status === 'approved' && c.email && out.indexOf(c.email) < 0) out.push(c.email);
  return out;
}
const CO_STATUS = ['invited', 'accepted', 'approved', 'declined', 'rejected'];
function coActive(c) { return !!(c && (c.status === 'invited' || c.status === 'accepted' || c.status === 'approved')); }
function publicCo(c) { return c ? { name: c.name || '', email: c.email || '', status: CO_STATUS.indexOf(c.status) > -1 ? c.status : 'invited', invitedAt: c.invitedAt || '', approvedAt: c.approvedAt || '' } : null; }

/* ---------- emails ---------- */
function firstName(n) { return String(n || '').trim().split(/\s+/)[0] || 'there'; }
function rosterLine(rec) {
  const withGuests = (rec.guests && rec.guests.length) ? [['Also travelling', rec.guests.join(', ')]] : [];
  return (rec.shareContact
    ? [['Name', rec.name], ['Email', rec.email], ['Phone / WhatsApp', rec.phone], ['Travelers', String(rec.partySize)]]
    : [['Name', firstName(rec.name)], ['Travelers', String(rec.partySize)]]).concat(withGuests);
}
function interestMails(rec, t, extra) {
  extra = extra || {};
  const guestOnly = !!extra.guestOnly;
  const rows = [['Reference', rec.ref], ['Trip', rec.tripTitle || 'No trip chosen yet: wants to hear when one opens'], ['Name', rec.name], ['Email', rec.email], ['Phone / WhatsApp', rec.phone],
    ['Travelers', String(rec.partySize)], ['Also travelling', (rec.guests || []).join(', ')], ['Message', rec.message], ['Came from', rec.source], ['Led by', t && t.organizerName], ['Shares contact with leader', t ? (rec.shareContact ? 'Yes' : 'No') : '']];
  const led = t && t.organizerName ? ' It is led by ' + trip.esc(t.organizerName) + '.' : '';
  const guestBody = t
    ? `<p>Thanks, ${trip.esc(firstName(rec.name))}. You are in for <b>${trip.esc(t.title)}</b>.${led} ${teamDraw.byTrip(t.slug) ? 'Everything is taken care of by your company. ' + spinStep(teamDraw.byTrip(t.slug)) : trip.esc(t.paymentNote || PAYMENT_NOTE)}</p>${trip.detailTable([['Reference', rec.ref], ['Trip', t.title], ['Dates', t.dateText], ['Travelers', String(rec.partySize)], ['Also travelling', (rec.guests || []).join(', ')]])}<p>${rec.status === 'waitlist' ? 'The trip is full, so you are on the waitlist and we will email you if a place opens.' : (hasGroupLink(t) ? 'The group chat is ready. Open your dashboard to join it.' : 'When the group chat is ready, we will email you the link and it will also show on your dashboard.')}</p>${button(SITE + '/account', 'Open my dashboard')}`
    : `<p>Thanks, ${trip.esc(firstName(rec.name))}. We will email you as soon as a Travel Club departure opens. Nothing is charged and there is nothing else you need to do.</p>${trip.detailTable([['Reference', rec.ref], ['Travelers', String(rec.partySize)]])}`;
  const jobs = [
    ...(extra.noGuest ? [] : [safe('interest guest', mail(rec.email, t ? 'You are in: ' + t.title : 'You are on the Travel Club list', t ? 'Your trip request' : 'Travel Club', guestBody))]),
    ...(guestOnly ? [] : [safe('interest admin', adminMail('[' + rec.ref + '] Travel Club ' + (t ? 'request: ' + t.title : 'departure alert'), 'New Travel Club request', `<p>A traveler asked to join${t ? '' : ' a future'} trip.</p>${trip.detailTable(rows)}`, rec.email))])
  ];
  if (!guestOnly && t) leaderEmails(t).filter(e => e !== rec.email).forEach(leaderEmail => {
    jobs.push(safe('interest leader', mail(leaderEmail, 'New traveler on ' + t.title, 'Someone joined your trip',
      `<p>${trip.esc(firstName(rec.name))} ${rec.status === 'waitlist' ? 'joined the waitlist for' : 'joined'} <b>${trip.esc(t.title)}</b>${rec.source ? ' (from your link tagged <b>' + trip.esc(rec.source) + '</b>)' : ''}.</p>${trip.detailTable(rosterLine(rec).concat(extra.goalLine ? [['Your goal', extra.goalLine]] : []))}${rec.shareContact ? '' : '<p style="color:#555">This traveler chose not to share contact details. Add your group chat link in your dashboard so they can join it.</p>'}${button(SITE + '/account', 'Open my dashboard')}`)));
  });
  return Promise.all(jobs);
}

function goalMails(t, goal, asked) {
  const body = `<p>Your group has reached its goal: <b>${asked}</b> of <b>${goal}</b> people have joined <b>${trip.esc(t.title)}</b>.</p>${button(SITE + '/account', 'Open my dashboard')}`;
  const jobs = [safe('goal admin', adminMail('Goal reached: ' + t.title, 'Invite goal reached', `<p><b>${trip.esc(t.organizerName || 'A leader')}</b> reached their invite goal on <b>${trip.esc(t.title)}</b> (${asked} of ${goal}).</p>`))];
  leaderEmails(t).forEach(e => jobs.push(safe('goal leader', mail(e, 'Your group reached its goal', 'Goal reached', body))));
  return Promise.all(jobs);
}

function groupLinkMails(t, joiners) {
  const jobs = joiners.map(i => safe('group link', mail(i.email, 'Join the group chat for ' + t.title, 'Your group chat is ready',
    `<p>Hi ${trip.esc(firstName(i.name))},</p><p>${t.organizerName ? trip.esc(t.organizerName) + ' has set up' : 'The group chat is ready for'} <b>${trip.esc(t.title)}</b>. Join to meet the group and get every update in one place.</p>${button(t.groupLink, 'Join the group chat')}<p style="color:#555">You can also find it on your dashboard.</p>`)));
  jobs.push(safe('group link admin', adminMail('Group chat added: ' + t.title, 'Group chat added', `<p>${trip.esc(t.organizerName || 'The leader')} added a group chat link to <b>${trip.esc(t.title)}</b>. ${joiners.length} traveler${joiners.length === 1 ? ' was' : 's were'} emailed.</p>${trip.detailTable([['Link', t.groupLink]])}`)));
  if (t.organizerEmail) jobs.push(safe('group link leader', mail(t.organizerEmail, 'Your group chat link is saved', 'Group chat saved', `<p>Your link is saved on <b>${trip.esc(t.title)}</b> and ${joiners.length} traveler${joiners.length === 1 ? ' has' : 's have'} been emailed it. New travelers see it as soon as they join.</p>`)));
  return Promise.all(jobs);
}

function tripRemovedMails(t, travelers, leader) {
  const who = (leader && (leader.name || leader.email)) || t.organizerName || 'The leader';
  const jobs = [safe('trip removed admin', adminMail('Leader removed a trip: ' + t.title, 'A leader removed their trip', `<p><b>${trip.esc(who)}</b> deleted <b>${trip.esc(t.title)}</b> from their dashboard.${travelers.length ? ' ' + travelers.length + ' traveler' + (travelers.length === 1 ? ' was' : 's were') + ' emailed.' : ''}</p>`))];
  travelers.forEach(i => jobs.push(safe('trip removed traveler', mail(i.email, 'Update on your trip: ' + t.title, 'This trip is no longer going ahead',
    `<p>Hi ${trip.esc(firstName(i.name))},</p><p>The group leader has withdrawn <b>${trip.esc(t.title)}</b>, so your request is closed. Nothing was charged.</p><p>You are welcome to look at the other Travel Club departures.</p>${button(SITE + '/travel-club', 'See departures')}`))));
  return Promise.all(jobs);
}

const INTEREST_COPY = {
  contacted: ['We are following up on your trip', 'A member of our team has started on your request and will be in touch with the details.'],
  confirmed: ['Your place is confirmed', 'Your place on this trip is confirmed. We will email you the next steps and payment details. Nothing has been charged yet.'],
  booked: ['Your trip is booked', 'You are booked. Everything for the trip will be shared with you by email and on your dashboard.'],
  cancelled: ['Your trip request was cancelled', 'Your request for this trip has been cancelled. If this is a surprise, just reply to this email and we will sort it out.'],
  waitlist: ['You are on the waitlist', 'The trip is full right now. You are on the waitlist and we will email you the moment a place opens.']
};
/* the next step for someone who has joined an event with a team spin */
function spinStep(c) {
  const link = '<a href="' + teamDraw.spinUrl(c) + '">the team page</a>';
  return teamDraw.notYet(c) ? 'Your team spin opens on ' + c.opensText + ' on ' + link + '.' : 'Your next step is to spin for your team' + (c.noShirts ? '' : ' and choose your shirt size') + ' on ' + link + '.';
}
/* The Summit Challenge: a confirmed traveller's email shows their team, or a button to spin for one */
async function summitTeamBlock(i, t) {
  const slug = (t && t.slug) || i.tripSlug || '';
  const c = teamDraw.byTrip(slug);
  if (!c || (i.status !== 'confirmed' && i.status !== 'booked')) return '';
  let ev = null;
  try { ev = await db.getDoc('team-events/' + c.id); } catch (e) { ev = null; }
  return teamDraw.confirmationBlock(Object.assign({ members: [] }, ev || {}, c, ev ? { teams: ev.teams, members: ev.members || [], wildTeam: ev.wildTeam } : {}), i.email, i.name);
}
async function interestStatusMails(i, t) {
  const c = INTEREST_COPY[i.status];
  if (!c) return;
  const teamBlock = await summitTeamBlock(i, t).catch(() => '');
  /* The Summit Challenge is paid for by the company, so its confirmation says nothing about payment, only the next step */
  const flow = teamDraw.byTrip((t && t.slug) || i.tripSlug || '');
  const line = teamBlock ? 'Your place on ' + flow.title + ' on ' + flow.dateText + ' is confirmed, and everything is already taken care of.' + (/Spin for your team/.test(teamBlock) ? (teamDraw.notYet(flow) ? ' Your team spin opens on ' + flow.opensText + '.' : ' Your next step is to spin for your team.') : ' Your team is below.') : c[1];
  const jobs = [safe('interest status', mail(i.email, c[0] + (i.tripTitle ? ': ' + i.tripTitle : ''), c[0], `<p>Hi ${trip.esc(firstName(i.name))},</p><p>${line}</p>${teamBlock}${(i.status === 'confirmed' || i.status === 'booked') ? trip.welcomeNote() : ''}${trip.detailTable([['Reference', i.ref], ['Trip', i.tripTitle], ['Travelers', String(i.partySize)]])}${i.status !== 'cancelled' && t && hasGroupLink(t) ? '<p>Your group chat:</p>' + button(t.groupLink, 'Join the group chat') : ''}${button(SITE + '/account', 'Open my dashboard')}`))];
  if (i.status === 'booked' && t) leaderEmails(t).filter(e => e !== i.email).forEach(leaderEmail => {
    jobs.push(safe('booked leader', mail(leaderEmail, 'A traveler booked: ' + t.title, 'A traveler booked', `<p>${trip.esc(firstName(i.name))} is now booked on <b>${trip.esc(t.title)}</b>.</p>${trip.detailTable([['Travelers', String(i.partySize)]])}`)));
  });
  return Promise.all(jobs);
}

function tripLiveMail(t) {
  if (!t.organizerEmail) return Promise.resolve();
  const link = SITE + '/trip/' + t.slug;
  if (t.status === 'open') {
    return safe('trip live', mail(t.organizerEmail, 'Your trip page is live: ' + t.title, 'Your trip is live',
      `<p>Good news${t.organizerName ? ', ' + trip.esc(firstName(t.organizerName)) : ''}. Your trip page is open and ready to share.</p>${trip.detailTable([['Trip', t.title], ['Dates', t.dateText], ['Your link', link]])}${button(link, 'Open my trip page')}<p>Share the link with your community. Open the <b>Invite kit</b> on your dashboard for a ready message, a WhatsApp share, a QR code and a share card. Travelers who join are counted there too, and you can add your WhatsApp group or channel link so everyone lands in the same place.</p>${button(SITE + '/account', 'Open my dashboard')}`));
  }
  if (t.status === 'full') {
    return safe('trip full', mail(t.organizerEmail, 'Your trip is full: ' + t.title, 'Your trip is full', `<p><b>${trip.esc(t.title)}</b> is full. New travelers join the waitlist.</p>${button(SITE + '/account', 'Open my dashboard')}`));
  }
  if (t.status === 'closed') {
    return safe('trip closed', mail(t.organizerEmail, 'Your trip has closed: ' + t.title, 'Your trip has closed', `<p><b>${trip.esc(t.title)}</b> is closed to new travelers. Thank you for leading it with us.</p>`));
  }
  return Promise.resolve();
}

function applicationMails(rec) {
  const rows = [['Reference', rec.ref], ['Name', rec.name], ['Email', rec.email], ['Phone / WhatsApp', rec.phone], ['City and country', rec.city], ['Who they lead', rec.communityType],
    ['Community or group', rec.communityName], ['Link', rec.link], ['Community size', rec.audienceSize], ['How they reach them', (rec.channels || []).join(', ')], ['Organized trips before', rec.experience],
    ['Destination', rec.destination], ['People they would invite', rec.inviteCount != null ? String(rec.inviteCount) : rec.groupSize], ['Kind of trip', (rec.styles || []).join(', ')], ['Timing', rec.timing], ['In their words', rec.message], ['Anything else', rec.notes]];
  return Promise.all([
    mail(rec.email, 'We have your Travel Club application', 'Lead a trip',
      `<p>Thanks, ${trip.esc(rec.name.split(' ')[0])}. We have your application to lead a trip with Sight Seers. A member of the team will review it and get back to you by email. Every trip is approved by Sight Seers before it opens, and nothing is promoted until the package and your reward are agreed in writing.</p>${trip.detailTable([['Reference', rec.ref], ['Who you lead', rec.communityType], ['Community or group', rec.communityName], ['People they would invite', rec.inviteCount != null ? String(rec.inviteCount) : rec.groupSize]])}`),
    sendEmail({ replyTo: rec.email, subject: '[' + rec.ref + '] Travel Club application: ' + rec.communityName, html: trip.shell('New application to lead a trip', `<p>Review it in the website manager (/manage) under Trips and Travel Club.</p>${trip.detailTable(rows)}`, ' ') })
  ]);
}

const DECISION_COPY = {
  approved: ['Your Travel Club application is approved', 'Good news. We would like to build a trip with you. We will be in touch to agree the package, the dates and your reward in writing before anything is promoted.'],
  declined: ['About your Travel Club application', 'Thank you for applying. We are not able to move forward with this one right now.'],
  needs_info: ['A question about your Travel Club application', 'Thanks for applying. Before we decide, we need a little more from you.']
};
function decisionMail(app) {
  const copy = DECISION_COPY[app.status];
  if (!copy) return Promise.resolve();
  const reply = app.reply ? `<p style="white-space:pre-wrap;background:#f6faf7;border-left:4px solid #70c257;padding:10px 14px">${trip.esc(app.reply)}</p>` : '';
  const next = app.status === 'approved'
    ? '<p>Sign in to your dashboard to see your approval. Your trip page and your link to share will appear there once the package, dates and reward are agreed. From the dashboard you will also be able to see everyone who joins and add your WhatsApp group or channel link.</p>' + button(SITE + '/account', 'Open my dashboard')
    : (app.status === 'needs_info' ? button(SITE + '/account', 'Open my dashboard') : '');
  return mail(app.email, copy[0], 'Your application', `<p>Hi ${trip.esc(app.name.split(' ')[0])},</p><p>${copy[1]}</p>${reply}${trip.detailTable([['Reference', app.ref]])}${next}`);
}

/* ---------- referral links (travel insurance, eSIM): written by an admin, never invented ---------- */
const PARTNER_DEFAULTS = {
  insurance: { title: 'TME Travel Insurance', note: 'Cover for cancellations, delays and medical care while you travel. Offered by TME; we are an affiliate partner and do not handle coverage or claims, so please call TME at (928) 563-5900.', cta: 'Get a quote', url: 'https://tmetravelinsurance.com/?referrer=sscaribbean', logo: '/logos/tme-travel-insurance.webp' },
  esim: { title: 'Saily eSIM', note: 'Land connected, without swapping your SIM or paying roaming.', cta: 'Get an eSIM', url: 'https://go.saily.site/aff_c?offer_id=101&aff_id=14170', logo: '/logos/saily.png' },
  esim2: { title: 'Maya Mobile eSIM', note: 'Travel data plans so you land connected, without swapping your SIM or paying roaming.', cta: 'Get an eSIM', url: 'https://mayamobile.pxf.io/m4KkQ7', logo: '/logos/maya-mobile.png' }
};
const PARTNER_KEYS = ['insurance', 'esim', 'esim2'];
const PARTNER_LABEL = { insurance: 'Travel insurance', esim: 'eSIM (Saily)', esim2: 'eSIM (Maya Mobile)' };
const DEFAULT_DISCLOSURE = 'These are referral links. Sight Seers may receive a reward if you sign up through them.';
function cleanPartner(src) {
  src = src && typeof src === 'object' ? src : {};
  const url = str(src.url, 600);
  if (url) {
    let ok = false;
    try { const u = new URL(url); ok = u.protocol === 'https:' && !!u.hostname && u.hostname.indexOf('.') > 0; } catch (e) { ok = false; }
    if (!ok) return { error: 'use a full link that starts with https://' };
  }
  return { value: { url, title: str(src.title, 60), note: str(src.note, 200) } };
}
function publicPartners(doc) {
  doc = doc || {};
  const out = {};
  PARTNER_KEYS.forEach(k => {
    const d = doc[k] || {}, f = PARTNER_DEFAULTS[k];
    out[k] = { url: d.url || f.url, title: d.title || f.title, note: d.note || f.note, cta: f.cta, logo: f.logo };
  });
  out.disclosure = doc.disclosure || DEFAULT_DISCLOSURE;
  return out;
}
async function getPartnersDoc() { return (await db.getCollection(SETTINGS)).find(x => x.id === 'partners') || null; }

/* ---------- handler ---------- */
module.exports = async function handler(req, res) {
  try {
    if (req.method === 'OPTIONS') return res.status(200).end();

    /* ===== reads ===== */
    if (req.method === 'GET') {
      const q = req.query || {};
      const url = new URL(req.url || '/', 'http://x');
      const get = k => (q[k] != null ? q[k] : url.searchParams.get(k));

      if (get('unsub')) {
        const r = await require('../_lib/club-announce').unsubscribe(String(get('unsub')).slice(0, 80), String(get('k') || '').slice(0, 64));
        const msg = r.ok ? 'You will not get any more new trip emails from Sight Seers. You can sign up again on the Travel Club page at any time.' : 'That link did not work. Reply to any of our emails and we will take you off the list.';
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.status(r.ok ? 200 : 400).end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sight Seers</title><body style="margin:0;font-family:Arial,sans-serif;background:#f4f8fb;color:#062e4b"><div style="max-width:520px;margin:12vh auto;padding:28px;background:#fff;border-top:4px solid #ef8731"><h1 style="font-size:22px;margin:0 0 12px">' + (r.ok ? 'You are off the list' : 'Something went wrong') + '</h1><p style="line-height:1.6;color:#4a5d6e">' + msg + '</p><p><a href="/travel-club" style="color:#d96f12;font-weight:bold">Go to the Travel Club</a></p></div></body>');
      }

      /* Sight Seers' own departures that ship with the site are added to the list once */
      try { await require('../_lib/club-seed').ensureSeeds(); } catch (e) { console.error('club seed', e && e.message); }

      /* public pages (no sign-in) may be served from the edge for a couple of minutes: each answer costs several storage reads */
      const edge = () => { if (!(req.headers && req.headers.authorization)) res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=120, stale-while-revalidate=900'); };

      if (get('partners')) {
        edge();
        return res.status(200).json({ ok: true, partners: publicPartners(await getPartnersDoc()) });
      }

      if (get('admin')) {
        const admin = await requirePerm(req, res, 'trips');
        if (!admin) return;
        const [trips, applications, interests, partnersDoc, activity, users] = await Promise.all([db.getCollection(TRIPS), db.getCollection(APPS), db.getCollection(INTERESTS), getPartnersDoc(), db.getCollection(ACTIVITY), db.getCollection('users')]);
        /* every account, with what we hold on it (never the password): the owner's contact list for the Travel Club */
        const accounts = users.map(u => {
          const e = lower(u.email, 120);
          const apps = applications.filter(a => a.email === e || (a.userId && a.userId === u.id));
          const led = trips.filter(t => (t.organizerUserId && t.organizerUserId === u.id) || (t.organizerEmail && t.organizerEmail === e));
          const joined = interests.filter(i => i.email === e || (i.userId && i.userId === u.id));
          const latest = apps.slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
          return { id: u.id, name: u.name || '', email: u.email || '', phone: u.phone || (latest && latest.phone) || '', role: u.role || 'guest', source: u.provider || 'sign-up', createdAt: u.createdAt || '',
            country: u.country || '', city: u.city || '', basedIn: latest ? (latest.city || '') : '', applicationStatus: latest ? latest.status : '', applicationRef: latest ? latest.ref : '', community: latest ? latest.communityName : '', tripsLed: led.length, tripsJoined: joined.filter(i => i.status !== 'cancelled').length };
        }).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
        return res.status(200).json({ ok: true, accounts, trips, applications, interests, activity: activity.slice().sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 150), partners: publicPartners(partnersDoc), partnersRaw: partnersDoc || {}, automation: await auto.getSettings(), newsletter: await require('../_lib/newsletter').list(), alertList: require('../_lib/club-announce').recipients({ id: '' }, interests).length, payouts: (await db.getCollection(payouts.PAYOUTS)).sort((a, b) => String(b.paidOn).localeCompare(String(a.paidOn))), destinations: await entryLib.all(), passportDemand: entryLib.demand(users, interests, await entryLib.all()), updates: (await db.getCollection('club-updates')).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 150), statuses: { trip: TRIP_STATUS, application: APP_STATUS, interest: INTEREST_STATUS, reward: REWARD_STATUS } });
      }

      if (get('mine')) {
        const user = getUser(req);
        if (!user) return res.status(401).json({ error: 'Sign in required' });
        const mailAddr = lower(user.email, 120);
        const [trips, applications, interests] = await Promise.all([db.getCollection(TRIPS), db.getCollection(APPS), db.getCollection(INTERESTS)]);
        const myApps = applications.filter(a => a.email === mailAddr || (a.userId && a.userId === user.id))
          .map(a => ({
            ref: a.ref, status: a.status, communityName: a.communityName, reply: a.status === 'pending' ? '' : (a.reply || ''), createdAt: a.createdAt, seenApproved: !!a.seenApproved,
            communityType: a.communityType || '', city: a.city || '', link: a.link || '', audienceSize: a.audienceSize || '', channels: a.channels || [], experience: a.experience || '',
            inviteCount: a.inviteCount != null ? a.inviteCount : null, destination: a.destination || '', styles: a.styles || [], timing: a.timing || '', message: a.message || '', notes: a.notes || ''
          }));
        let vset = new Set(); try { vset = await require('../_lib/verified').verifiedSet(interests.map(i => i.email)); } catch (e) { /* the badge is optional */ }
        const allPayouts = await db.getCollection(payouts.PAYOUTS);
        const usersForPhotos = await db.getCollection('users');
        const photoOf = i => { const u = usersForPhotos.find(x => (i.userId && x.id === i.userId) || (i.email && lower(x.email, 120) === i.email)); return u && u.avatarUrl ? u.avatarUrl : ''; };
        const allUpdates = await db.getCollection('club-updates');
        const updatesOf = id => allUpdates.filter(u => u.tripId === id).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 20).map(updates.publicUpdate);
        const myTrips = trips.filter(t => ownsTrip(t, user)).map(t => {
          const list = interests.filter(i => i.tripId === t.id);
          const main = isMainLeader(t, user);
          return {
            role: main ? 'main' : 'co', mainLeaderName: t.organizerName || '', coLeader: main ? publicCo(t.coLeader) : null,
            sponsors: t.sponsors || [],
            gallery: t.gallery || [], image: t.image || '', leaderCard: t.leaderCard || null, launchKit: t.launchKit || null,
            id: t.id, slug: t.slug, title: t.title, status: t.status, dateText: t.dateText, destination: t.destination, country: t.country || '', image: t.image || '', startDate: t.startDate || '',
            url: '/trip/' + t.slug, counts: statusCounts(list), seatsTotal: t.seatsTotal || 0,
            inviteGoal: (() => { const a = t.applicationId ? applications.find(x => x.id === t.applicationId) : null; return a && a.inviteCount != null ? a.inviteCount : null; })(),
            reward: main ? { status: t.rewardStatus || 'not_set', text: t.reward || '' } : null,
            groupLink: t.groupLink || '', joined: joinedPeople(list), updates: updatesOf(t.id),
            summary: t.summary || '', descriptionText: t.description || '', included: t.included || [], notIncluded: t.notIncluded || [], itinerary: t.itinerary || [], arrival: t.arrival || null, theme: t.theme || '', themes: THEMES,
            payouts: main ? allPayouts.filter(p => p.tripId === t.id).sort((a, b) => String(b.paidOn).localeCompare(String(a.paidOn))).map(payouts.publicPayout) : [],
            travelers: list.filter(i => i.status !== 'cancelled').slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
              .map(i => Object.assign({ photo: photoOf(i), verified: vset.has(lower(i.email, 120)), firstName: i.name.split(' ')[0], partySize: i.partySize, guests: i.guests || [], status: i.status, source: i.source || '', createdAt: i.createdAt, shared: !!i.shareContact },
                i.shareContact ? { name: i.name, email: i.email, phone: i.phone || '' } : {}))
          };
        });
        const coInvites = trips.filter(t => t.coLeader && t.coLeader.status === 'invited' && t.coLeader.email === mailAddr && !isMainLeader(t, user))
          .map(t => ({ tripId: t.id, title: t.title, dateText: t.dateText || '', destination: t.destination || '', mainLeaderName: t.organizerName || '' }));
        const me = (await db.getCollection('users')).find(u => u.id === user.id) || {};
        const dests = await entryLib.all();
        const myInterests = interests.filter(i => i.email === mailAddr || (i.userId && i.userId === user.id))
          .map(i => {
            const t = trips.find(x => x.id === i.tripId);
            const passport = me.passportCountry || i.passportCountry || '', expiry = me.passportExpiry || i.passportExpiry || '';
            const open = i.status !== 'cancelled' && i.status !== 'waitlist';
            return { guests: i.guests || [], ref: i.ref, tripSlug: i.tripSlug, tripTitle: i.tripTitle, status: i.status, partySize: i.partySize, createdAt: i.createdAt,
              waiverSignedAt: i.waiverSignedAt || '', waiverEvent: t && t.slug === teamDraw.FIELD_DAY.tripSlug ? 'field-day' : t && /summit/i.test((t.slug || '') + ' ' + (t.title || '')) && !/field day/i.test(t.title || '') && t.privateEvent ? 'summit' : 'group-trip',
              leaderName: t && t.organizerName ? t.organizerName : '', dateText: t ? t.dateText || '' : '', groupLink: open && t ? t.groupLink || '' : '', shareContact: !!i.shareContact,
              tripCountry: t ? t.country || '' : '', tripStart: t ? t.startDate || '' : '', tripEnd: t ? t.endDate || '' : '', tripImage: t ? t.image || '' : '', tripDestination: t ? t.destination || '' : '', tripTheme: t ? t.theme || '' : '', passport, passportExpiry: expiry, checklist: i.checklist || {},
              entry: t && open ? entryLib.pick(dests, t.country, passport) : null,
              updates: i.tripId && ['new', 'contacted', 'confirmed', 'booked'].indexOf(i.status) > -1 ? updatesOf(i.tripId).slice(0, 8) : [] };
          });
        /* popups for the dashboard: an approval, a trip going live, a group chat ready to join; for the owner, each new application and new website requests */
        const notices = [];
        if (user.role === 'admin') {
          try {
            const items = (await inboxLib.collect(db)).filter(i => i.status === 'new');
            const seenDoc = (await db.getCollection(SETTINGS)).find(x => x.id === 'inboxSeen');
            const since = seenDoc ? String(seenDoc.at || '') : '';
            const fresh = items.filter(i => String(i.createdAt) > since);
            if (fresh.length) notices.push({ key: 'inbox:' + fresh[0].createdAt, kind: 'inbox', count: fresh.length, types: Object.keys(fresh.reduce((m, i) => { m[i.type] = 1; return m; }, {})).slice(0, 4) });
          } catch (e) { console.error('inbox notice', e && e.message); }
        }
        if (user.role === 'admin') {
          /* one popup for all the applications waiting, never one per application */
          const waiting = applications.filter(a => (a.status === 'pending') && !a.adminSeen).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
          if (waiting.length) notices.push({ key: 'adm:' + waiting.slice(0, 50).map(a => a.ref).join(','), kind: 'adminapps', count: waiting.length,
            items: waiting.slice(0, 6).map(a => ({ name: a.name, community: a.communityName, ref: a.ref, invite: a.inviteCount != null ? a.inviteCount : null, destination: a.destination || '' })) });
        }
        myApps.forEach(a => { if (a.status === 'approved' && !a.seenApproved) notices.push({ key: 'app:' + a.ref, kind: 'approved', community: a.communityName, ref: a.ref }); });
        trips.filter(t => ownsTrip(t, user) && (t.status === 'open' || t.status === 'full') && !t.liveSeen).forEach(t => notices.push({ key: 'trip:' + t.id, kind: 'live', title: t.title, url: '/trip/' + t.slug, slug: t.slug }));
        interests.filter(i => (i.email === mailAddr || (i.userId && i.userId === user.id)) && i.status !== 'cancelled' && i.status !== 'waitlist' && !i.linkSeen).forEach(i => {
          const t = trips.find(x => x.id === i.tripId);
          if (t && t.groupLink) notices.push({ key: 'join:' + i.ref, kind: 'group', title: t.title, groupLink: t.groupLink, leaderName: t.organizerName || '' });
        });
        notices.sort((x, y) => (y.kind === 'adminapps' ? 1 : 0) - (x.kind === 'adminapps' ? 1 : 0));   /* the owner's applications come first */
        /* the showcase account: sample led trips with travellers, an approved application and joined trips, only for itself */
        let demoSet = null; try { const dm = require('../_lib/demo'); if (dm.isDemo(me && me.email ? me : user)) demoSet = dm.groupTrips(); } catch (e) { demoSet = null; }
        return res.status(200).json({ ok: true, profile: { passportCountry: me.passportCountry || '', passportExpiry: me.passportExpiry || '' }, applications: demoSet ? demoSet.applications : myApps, trips: demoSet ? demoSet.trips : myTrips, coInvites, interests: demoSet ? demoSet.interests : myInterests, notices: demoSet ? [] : notices, partners: publicPartners(await getPartnersDoc()) });
      }

      const [trips, interests, usersAll] = await Promise.all([db.getCollection(TRIPS), db.getCollection(INTERESTS), db.getCollection('users')]);
      const slug = get('slug');
      if (slug) {
        const t = trips.find(x => x.slug === String(slug));
        if (!t || (t.status !== 'open' && t.status !== 'full')) return res.status(404).json({ error: 'That trip is not open right now.' });
        edge();
        return res.status(200).json({ ok: true, trip: publicTrip(t, interests, leaderOf(t, usersAll), coLeaderOf(t, usersAll)) });
      }
      const open = trips.filter(t => t.status === 'open' || t.status === 'full')
        .sort((a, b) => String(a.startDate || '9999').localeCompare(String(b.startDate || '9999')))
        .map(t => publicTrip(t, interests, leaderOf(t, usersAll), coLeaderOf(t, usersAll)));
      edge();
      return res.status(200).json({ ok: true, trips: open });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const body = req.body || {};
    const action = body.action;

    /* ===== public: ask to join a trip, or to hear when one opens ===== */
    if (action === 'interest') {
      if (str(body.website, 80)) return res.status(200).json({ ok: true });   /* the hidden field only a bot fills in */
      if (!allow('interest:' + ip(req), 10, 10 * 60 * 1000)) return res.status(429).json({ error: 'Too many requests. Please try again in a few minutes.' });
      const contact = trip.cleanContact({ name: body.name, email: body.email, phone: body.phone });
      if (contact.error) return res.status(400).json({ error: contact.error });
      if (!body.consent) return res.status(400).json({ error: 'Please agree to be contacted about this trip.' });
      /* one person per request: friends and teammates each join for themselves through the same trip page */
      const partySize = 1;
      const guests = [];
      const [trips, interests] = await Promise.all([db.getCollection(TRIPS), db.getCollection(INTERESTS)]);
      let t = null;
      const slug = str(body.tripSlug, 80);
      if (slug) {
        t = trips.find(x => x.slug === slug);
        if (!t || (t.status !== 'open' && t.status !== 'full')) return res.status(404).json({ error: 'That trip is not open right now.' });
      }
      const dupe = interests.find(i => i.email === contact.email && (i.tripId || null) === (t ? t.id : null) && i.status !== 'cancelled');
      if (dupe) {
        /* someone who is already on the list and asks again gets their confirmation sent once more (at most one per address every 10 minutes), and nobody else is emailed */
        const last = Date.parse(dupe.confirmResentAt || dupe.createdAt || '') || 0;
        let resent = false;
        if (Date.now() - last > 10 * 60 * 1000) {
          resent = true;
          await db.updateInCollection(INTERESTS, dupe.id, { confirmResentAt: new Date().toISOString() });
          await interestMails(dupe, t, { guestOnly: true });
        }
        return res.status(200).json({ ok: true, already: true, resent, ref: dupe.ref });
      }
      let user = getUser(req);
      /* a guest who is not signed in gets a Sight Seers account for their email (the same as applying), so the request is on their profile */
      let newAccount = false, session = null;
      if (!user) {
        try {
          const users = await db.getCollection('users');
          const found = users.find(u => lower(u.email, 120) === contact.email);
          if (found) user = found;
          else {
            const pw = typeof body.password === 'string' ? body.password : '';
            /* The Summit Challenge: a new joiner creates a password, so they are signed in and part of the Travel Club */
            if (!pw && t && teamDraw.byTrip(t.slug)) return res.status(400).json({ error: 'Please create a password of at least 8 characters for your Sight Seers account.' });
            if (pw) { const pwErr = validatePassword(pw); if (pwErr) return res.status(400).json({ error: pwErr }); }
            const acct = { id: uid(), name: contact.name, email: contact.email, passwordHash: hashPassword(pw || (crypto.randomBytes(18).toString('hex') + 'Aa1')), phone: contact.phone || '', style: 'Adventure', role: 'guest', provider: pw ? 'trip-request' : 'trip-request-link', country: geo(req).country, city: geo(req).city, createdAt: new Date().toISOString() };
            await db.addToCollection('users', acct);
            user = acct; newAccount = true;
            if (pw) { const tokenStr = createToken({ id: acct.id, email: acct.email, name: acct.name, role: acct.role }); if (tokenStr) { const { passwordHash, ...safeUser } = acct; session = { token: tokenStr, user: safeUser }; } }
          }
        } catch (e) { console.error('trip request account', e && e.message); }
      }
      const full = t && (t.status === 'full' || (t.seatsTotal && travelersCounted(interests, t.id) + partySize > t.seatsTotal));
      const rec = {
        id: uid(), ref: trip.ref('TC'), kind: t ? 'trip' : 'alert',
        tripId: t ? t.id : null, tripSlug: t ? t.slug : '', tripTitle: t ? t.title : '',
        name: contact.name, email: contact.email, phone: contact.phone, partySize, guests: partySize > 1 ? guests : [],
        message: str(body.message, 1200), source: str(body.source, 40), shareContact: !!body.shareContact,
        passportCountry: entryLib.cleanPassport(body.passportCountry), passportExpiry: entryLib.cleanExpiry(body.passportExpiry),
        userId: user ? user.id : null,
        status: full ? 'waitlist' : 'new', note: '', createdAt: new Date().toISOString()
      };
      /* The Summit Challenge is a private company event: everyone who asks to join through its page is confirmed straight away */
      const flow = t ? teamDraw.byTrip(t.slug) : null;
      const autoConfirm = !!(flow && rec.status === 'new');
      /* the confirmation waits for the spin only when the spin is already open */
      if (autoConfirm) { rec.status = 'confirmed'; rec.confirmedAt = rec.createdAt; rec.confirmMailPending = !teamDraw.notYet(flow); }
      await db.addToCollection(INTERESTS, rec);
      if (autoConfirm && !rec.confirmMailPending) await safe('event confirmation', interestStatusMails(Object.assign({}, rec), t));
      let goalLine = '', goalHit = null;
      if (t) {
        const all = interests.concat([rec]).filter(i => i.tripId === t.id);
        const asked = joinedPeople(all);
        const apps = t.applicationId ? await db.getCollection(APPS) : [];
        const app = t.applicationId ? apps.find(x => x.id === t.applicationId) : null;
        const goal = app && app.inviteCount != null ? app.inviteCount : null;
        if (goal) {
          goalLine = asked + ' of ' + goal;
          if (asked >= goal && !t.goalNotified && rec.status !== 'waitlist') { goalHit = { asked, goal }; await db.updateInCollection(TRIPS, t.id, { goalNotified: true }); }
        }
      }
      await log('joined', rec.name + ' ' + (rec.status === 'waitlist' ? 'joined the waitlist for ' : 'joined ') + (t ? t.title : 'the departure alert list') + (rec.partySize > 1 ? ' (' + rec.partySize + ' travelers)' : ''), rec.ref);
      /* a confirmed Summit joiner gets the confirmation in place of the request email; the team is still told.
         It waits for their spin, so it can show their team: it goes when they spin, when they leave the page without spinning,
         or with the daily job */
      await interestMails(rec, t, { goalLine, noGuest: autoConfirm });
      if (newAccount) {
        const how = session
          ? '<p>Your password is the one you chose.</p>'
          : '<p><b>To sign in, set your password first:</b> open the sign-in page, choose <b>Forgot password</b>, and enter <b>' + trip.esc(rec.email) + '</b>. We will email you a code.</p>';
        await safe('trip account', mail(rec.email, 'Your Sight Seers account is ready', 'Your account is ready', '<p>Hi ' + trip.esc(firstName(rec.name)) + ',</p><p>We opened a Sight Seers account for you with this email address, so your trip request is on your profile.</p>' + how));
      }
      if (goalHit) { await log('goal', (t.organizerName || 'A leader') + ' reached the invite goal on ' + t.title, rec.ref); await goalMails(t, goalHit.goal, goalHit.asked); }
      return res.status(200).json(Object.assign({ ok: true, ref: rec.ref, waitlist: rec.status === 'waitlist', account: newAccount ? 'created' : (user ? 'linked' : 'none') }, session ? { token: session.token, user: session.user } : {}));
    }

    /* ===== public: apply to lead a trip ===== */
    if (action === 'apply') {
      if (str(body.website, 80)) return res.status(200).json({ ok: true });
      if (!allow('apply:' + ip(req), 10, 30 * 60 * 1000)) return res.status(429).json({ error: 'Too many requests. Please try again later.' });
      const contact = trip.cleanContact({ name: body.name, email: body.email, phone: body.phone });
      if (contact.error) return res.status(400).json({ error: contact.error });
      if (!str(body.communityName, 120)) return res.status(400).json({ error: 'Tell us the name of your community or group.' });
      if (!str(body.message, 2000) || str(body.message, 2000).length < 20) return res.status(400).json({ error: 'Tell us a little about your group and the trip you have in mind.' });
      if (!body.consent) return res.status(400).json({ error: 'Please agree to be contacted about your application.' });
      const apps = await db.getCollection(APPS);
      const open = apps.find(a => a.email === contact.email && (a.status === 'pending' || a.status === 'needs_info'));
      if (open) return res.status(200).json({ ok: true, already: true, ref: open.ref });
      let inviteCount = null;
      const rawInvite = body.inviteCount;
      if (rawInvite !== undefined && rawInvite !== null && String(rawInvite).trim() !== '') {
        const n = (typeof rawInvite === 'number' || typeof rawInvite === 'string') ? Number(rawInvite) : NaN;
        if (!Number.isInteger(n) || n < 1 || n > 1000) return res.status(400).json({ error: 'Enter the number of people you would invite as a whole number from 1 to 1000.' });
        inviteCount = n;
      }
      const user = getUser(req);
      const rec = {
        id: uid(), ref: trip.ref('TL'),
        name: contact.name, email: contact.email, phone: contact.phone, city: str(body.city, 100),
        communityType: oneOf(str(body.communityType, 60), COMMUNITY_TYPES, 'Other group leader'),
        communityName: str(body.communityName, 120), link: str(body.link, 300),
        audienceSize: oneOf(str(body.audienceSize, 30), AUDIENCE_SIZES, ''),
        channels: manyOf(body.channels, CHANNELS), experience: oneOf(str(body.experience, 60), EXPERIENCE, ''),
        inviteCount, groupSize: oneOf(str(body.groupSize, 20), GROUP_SIZES, ''), styles: manyOf(body.styles, STYLES),
        destination: str(body.destination, 120), timing: str(body.timing, 120), message: str(body.message, 2000), notes: str(body.notes, 600),
        userId: user ? user.id : null,
        status: 'pending', reply: '', note: '', tripId: null, createdAt: new Date().toISOString()
      };
      /* applying also opens a Sight Seers account for that email (if there is none) and signs the applicant in, so they
         land on their dashboard with the application pending. They choose the password on the form. An applicant who
         is already signed in, or who already has an account, keeps theirs. */
      let newAccount = false, session = null;
      const pw = typeof body.password === 'string' ? body.password : '';
      if (!rec.userId) {
        try {
          const users = await db.getCollection('users');
          const found = users.find(u => lower(u.email, 200) === rec.email);
          if (found) rec.userId = found.id;
          else {
            if (pw) { const pwErr = validatePassword(pw); if (pwErr) return res.status(400).json({ error: pwErr }); }
            const acct = { id: uid(), name: rec.name, email: rec.email, passwordHash: hashPassword(pw || (crypto.randomBytes(18).toString('hex') + 'Aa1')), phone: rec.phone || '', style: 'Adventure', role: 'guest', provider: pw ? 'application' : 'application-link', country: geo(req).country, city: geo(req).city, createdAt: new Date().toISOString() };
            await db.addToCollection('users', acct);
            rec.userId = acct.id;
            newAccount = true;
            if (pw) {
              const tokenStr = createToken({ id: acct.id, email: acct.email, name: acct.name, role: acct.role });
              if (tokenStr) { const { passwordHash, ...safeUser } = acct; session = { token: tokenStr, user: safeUser }; }
            }
          }
        } catch (e) { console.error('club apply account', e && e.message); }
      }
      await db.addToCollection(APPS, rec);
      if (newAccount) {
        const how = session
          ? '<p><b>To sign in later,</b> use this email address and the password you chose.</p>'
          : `<p><b>To sign in, set your password first:</b> open the sign-in page, choose <b>Forgot password</b>, and enter <b>${trip.esc(rec.email)}</b>. We will email you a code.</p>`;
        await safe('apply account', mail(rec.email, 'Your Sight Seers account is ready', 'Your account is ready',
          `<p>Hi ${trip.esc(firstName(rec.name))},</p><p>We opened a Sight Seers account for you with this email address, so you can follow your application to lead a trip. A member of the team is reviewing it now.</p>${how}${button(SITE + '/account', 'Open my account')}`));
      }
      await log('application', rec.name + ' applied to lead a trip: ' + rec.communityName, rec.ref);
      try { await applicationMails(rec); } catch (e) { console.error('club application email', e && e.message); }
      return res.status(200).json(Object.assign({ ok: true, ref: rec.ref, account: newAccount ? 'created' : 'existing' }, session ? { token: session.token, user: session.user } : {}));
    }

    /* ===== signed in: the applicant changes the number of people they would invite ===== */
    if (action === 'application-invite') {
      const user = getUser(req);
      if (!user) return res.status(401).json({ error: 'Sign in with your account to change this.' });
      const raw = body.inviteCount;
      const n = (typeof raw === 'number' || typeof raw === 'string') && String(raw).trim() !== '' ? Number(raw) : NaN;
      if (!Number.isInteger(n) || n < 1 || n > 1000) return res.status(400).json({ error: 'Enter the number of people you would invite as a whole number from 1 to 1000.' });
      const mailAddr = lower(user.email, 120);
      const apps = await db.getCollection(APPS);
      const a = apps.find(x => x.ref === str(body.ref, 40) && (x.email === mailAddr || (x.userId && x.userId === user.id)));
      if (!a) return res.status(404).json({ error: 'We could not find that application.' });
      if (a.status === 'declined') return res.status(400).json({ error: 'This application is closed.' });
      const saved = await db.updateInCollection(APPS, a.id, { inviteCount: n });
      return res.status(200).json({ ok: true, inviteCount: saved.inviteCount });
    }

    /* ===== signed in: the leader deletes their own trip, or their own application (with any trip made from it) ===== */
    if (action === 'trip-delete-mine' || action === 'application-delete-mine') {
      const user = getUser(req);
      if (!user) return res.status(401).json({ error: 'Sign in with your account to do this.' });
      const mailAddr = lower(user.email, 120);
      const [tripsAll, apps, ints] = await Promise.all([db.getCollection(TRIPS), db.getCollection(APPS), db.getCollection(INTERESTS)]);
      const isMine = a => a.email === mailAddr || (a.userId && a.userId === user.id);
      let app = null, led = [];
      if (action === 'application-delete-mine') {
        app = apps.find(a => a.ref === str(body.ref, 40) && isMine(a)) || null;
        if (!app) return res.status(404).json({ error: 'We could not find that application.' });
        led = tripsAll.filter(t => t.applicationId === app.id || t.id === app.tripId);
      } else {
        const t = tripsAll.find(x => x.id === str(body.id, 80) && isMainLeader(x, user));
        if (!t) return res.status(404).json({ error: 'We could not find that trip.' });
        led = [t];
        app = apps.find(a => (a.id === t.applicationId || a.tripId === t.id) && isMine(a)) || null;
      }
      const ledIds = led.map(t => t.id);
      if (ints.some(i => ledIds.indexOf(i.tripId) > -1 && i.status === 'booked')) return res.status(409).json({ error: 'This trip has booked travelers, so it cannot be deleted here. Please contact Sight Seers and we will sort it out together.' });
      const gone = ints.filter(i => ledIds.indexOf(i.tripId) > -1);
      for (const i of gone) await db.removeFromCollection(INTERESTS, i.id);
      for (const t of led) { await db.removeFromCollection(TRIPS, t.id); await updates.removeForTrip(t.id); }
      if (app) await db.removeFromCollection(APPS, app.id);
      for (const t of led) await tripRemovedMails(t, gone.filter(i => i.tripId === t.id && i.status !== 'cancelled' && i.email), user);
      if (!led.length && app) await safe('application withdrawn', adminMail('Application withdrawn: ' + app.communityName, 'A leader withdrew their application', `<p><b>${trip.esc(app.name)}</b> (${trip.esc(app.communityName)}) deleted their application ${trip.esc(app.ref)} from their dashboard.</p>`));
      if (led.length) await log('trip-deleted', 'Trip deleted by its leader: ' + led.map(t => t.title).join(', ') + (gone.length ? ' (with ' + gone.length + ' request' + (gone.length === 1 ? '' : 's') + ')' : '') + (app ? ' and the application it came from' : ''), ledIds[0]);
      else await log('application-deleted', 'Application deleted by its leader: ' + app.communityName + ' (' + app.name + ')', app.ref);
      return res.status(200).json({ ok: true, tripsRemoved: led.length, applicationRemoved: !!app });
    }

    /* ===== signed in: the leader writes what their trip involves (summary, details, what is and is not included); it shows on the public trip page at once ===== */
    if (action === 'trip-info-save') {
      const user = getUser(req);
      if (!user) return res.status(401).json({ error: 'Sign in with your account to do this.' });
      if (!allow('info:' + user.id, 30, 60 * 60 * 1000)) return res.status(429).json({ error: 'That is a lot of edits in an hour. Please wait a little and try again.' });
      const t = (await db.getCollection(TRIPS)).find(x => x.id === str(body.id, 80));
      const isOwner = user.role === 'admin';
      if (!t || (!isOwner && !ownsTrip(t, user))) return res.status(404).json({ error: 'We could not find that trip.' });
      const summary = str(body.summary, 300);
      const description = String(body.description == null ? '' : body.description).replace(/\r\n/g, '\n').trim().slice(0, 6000);
      const included = lines(body.included, 14, 140);
      const notIncluded = body.notIncluded !== undefined ? lines(body.notIncluded, 10, 140) : (t.notIncluded || []);
      const itinerary = body.itinerary !== undefined ? cleanDays(body.itinerary) : (t.itinerary || []);
      const theme = body.theme !== undefined ? oneOf(body.theme, THEMES, '') : (t.theme || '');
      const arrival = body.arrival !== undefined ? arrivalClean(body.arrival) : (t.arrival || null);
      if ((t.status === 'open' || t.status === 'full') && summary.length < 10) return res.status(400).json({ error: 'Write a short summary of the trip, at least a sentence, because it shows under the trip title.' });
      const now = new Date().toISOString();
      const patch = { summary, description, included, notIncluded, itinerary, theme, arrival, infoUpdatedAt: now, infoUpdatedBy: isOwner ? 'owner' : 'leader' };
      /* the owner hears about leader edits, but at most once an hour per trip so a long editing session is one email */
      const notifyOwner = !isOwner && (!t.infoMailedAt || Date.now() - new Date(t.infoMailedAt).getTime() > 3600000);
      if (notifyOwner) patch.infoMailedAt = now;
      await db.updateInCollection(TRIPS, t.id, patch);
      await log('trip-info', (isOwner ? 'Sight Seers' : (t.organizerName || 'A leader')) + ' updated the trip details for ' + t.title, t.id);
      if (notifyOwner) await safe('trip info', adminMail('Leader updated trip details: ' + t.title, 'A leader updated their trip page', `<p><b>${trip.esc(t.organizerName || 'A leader')}</b> changed what travelers see on <b>${trip.esc(t.title)}</b>. It is live now${t.status === 'open' || t.status === 'full' ? '' : ' (the trip itself is not open yet)'}.</p>${trip.detailTable([['Summary', summary], ['Details', description.slice(0, 400) + (description.length > 400 ? '...' : '')], ['Included', included.join(', ')]])}${button(SITE + '/trip/' + t.slug, 'View the trip page')}<p>Edit or remove anything under Trips in the master admin.</p>`));
      return res.status(200).json({ ok: true, url: '/trip/' + t.slug, summary, descriptionText: description, included, notIncluded, itinerary, theme });
    }

    /* ===== signed in: tick a before-you-go checklist item on one of my own trip requests ===== */
    if (action === 'checklist-tick') {
      const user = getUser(req);
      if (!user) return res.status(401).json({ error: 'Sign in with your account to do this.' });
      const key = str(body.key, 20);
      if (['passport', 'entry', 'insurance', 'esim', 'chat'].indexOf(key) < 0) return res.status(400).json({ error: 'Unknown checklist item.' });
      const mailAddr = lower(user.email, 120);
      const i = (await db.getCollection(INTERESTS)).find(x => x.ref === str(body.ref, 40) && (x.email === mailAddr || (x.userId && x.userId === user.id)));
      if (!i) return res.status(404).json({ error: 'We could not find that trip request.' });
      const checklist = Object.assign({}, i.checklist || {}, { [key]: !!body.done });
      await db.updateInCollection(INTERESTS, i.id, { checklist });
      return res.status(200).json({ ok: true, checklist });
    }

    /* ===== signed in: post an update on a trip (its leader, or the owner), or take one down ===== */
    if (action === 'trip-update-post' || action === 'trip-update-delete') {
      const user = getUser(req);
      if (!user) return res.status(401).json({ error: 'Sign in with your account to do this.' });
      const isOwner = user.role === 'admin';
      if (action === 'trip-update-post') {
        if (!allow('update:' + user.id, 12, 60 * 60 * 1000)) return res.status(429).json({ error: 'That is a lot of updates in an hour. Please wait a little before posting another.' });
        const t = (await db.getCollection(TRIPS)).find(x => x.id === str(body.tripId, 80));
        if (!t || (!isOwner && !ownsTrip(t, user))) return res.status(404).json({ error: 'We could not find that trip.' });
        if (t.status === 'draft') return res.status(400).json({ error: 'The trip is not live yet, so nobody has joined to send an update to.' });
        const r = await updates.postTripUpdate(t, user, { title: body.title, body: body.body, notify: body.notify });
        if (r.error) return res.status(400).json({ error: r.error });
        return res.status(200).json({ ok: true, update: updates.publicUpdate(r.update), emailed: r.update.emailed });
      }
      const u = (await db.getCollection('club-updates')).find(x => x.id === str(body.id, 80));
      if (!u) return res.status(404).json({ error: 'We could not find that update.' });
      const t = (await db.getCollection(TRIPS)).find(x => x.id === u.tripId);
      const mine = u.authorRole === 'leader' && (u.authorId === user.id || (t && ownsTrip(t, user)));
      if (!isOwner && !mine) return res.status(404).json({ error: 'We could not find that update.' });
      await db.removeFromCollection('club-updates', u.id);
      return res.status(200).json({ ok: true });
    }

    /* ===== signed in: the leader adds their WhatsApp group or channel link; joiners are emailed it ===== */
    if (action === 'trip-group-link') {
      const user = getUser(req);
      if (!user) return res.status(401).json({ error: 'Sign in with your account to do this.' });
      const link = groupLinkOf(body.groupLink);
      if (str(body.groupLink, 400) && !link) return res.status(400).json({ error: 'Paste the full invite link, starting with https://' });
      const [trips, interests] = await Promise.all([db.getCollection(TRIPS), db.getCollection(INTERESTS)]);
      const t = trips.find(x => x.id === str(body.id, 60));
      if (!t || !ownsTrip(t, user)) return res.status(404).json({ error: 'We could not find that trip.' });
      const changed = link !== (t.groupLink || '');
      const saved = await db.updateInCollection(TRIPS, t.id, { groupLink: link, groupLinkAt: new Date().toISOString() });
      if (changed && link) {
        const joiners = activeJoiners(interests.filter(i => i.tripId === t.id));
        await log('group-link', (t.organizerName || 'A leader') + ' added the group chat for ' + t.title, t.id);
        await groupLinkMails(saved, joiners);
      }
      return res.status(200).json({ ok: true, groupLink: saved.groupLink || '' });
    }

    /* ===== trip photos: a leader uploads photos and sets the banner and the photo section ===== */
    if (action === 'kit-save') {
      /* the WhatsApp launch kit: the leader's own wording for each of the ten messages, saved with the trip */
      const user = getUser(req);
      if (!user) return res.status(401).json({ error: 'Sign in with your account to do this.' });
      const isOwner = user.role === 'admin';
      const t = (await db.getCollection(TRIPS)).find(x => x.id === str(body.id, 80));
      if (!t || (!isOwner && !ownsTrip(t, user))) return res.status(404).json({ error: 'We could not find that trip.' });
      const list = Array.isArray(body.messages) ? body.messages.slice(0, 10) : [];
      const messages = list.map(m => String(m == null ? '' : m).slice(0, 2000));
      if (!messages.length) return res.status(400).json({ error: 'Nothing to save.' });
      const kit = { messages, savedAt: new Date().toISOString() };
      await db.updateInCollection(TRIPS, t.id, { launchKit: kit });
      return res.status(200).json({ ok: true, launchKit: kit });
    }

    if (action === 'card-save') {
      /* the Team Leader card: the name, zoom and position are small and saved with the trip; the picture is an uploaded photo */
      const user = getUser(req);
      if (!user) return res.status(401).json({ error: 'Sign in with your account to do this.' });
      const isOwner = user.role === 'admin';
      const t = (await db.getCollection(TRIPS)).find(x => x.id === str(body.id, 80));
      if (!t || (!isOwner && !ownsTrip(t, user))) return res.status(404).json({ error: 'We could not find that trip.' });
      const name = str(body.name, 16).toUpperCase().replace(/[^A-Z0-9 .'&-]/g, '').trim();
      const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
      const photo = /^\/api\/images\?file=[a-z-]+\/[0-9a-f-]{36}\.(jpg|png|webp|gif)$/.test(String(body.photo || '')) ? String(body.photo) : '';
      if (body.photo && !photo) return res.status(400).json({ error: 'The picture must be a photo uploaded through the site.' });
      const card = { name, zoom: num(body.zoom, 1, 3, 1), ox: num(body.ox, -1, 1, 0), oy: num(body.oy, -1, 1, 0), photo, savedAt: new Date().toISOString() };
      await db.updateInCollection(TRIPS, t.id, { leaderCard: card });
      return res.status(200).json({ ok: true, leaderCard: card });
    }

    if (action === 'trip-photo-upload' || action === 'trip-photos-save') {
      const user = getUser(req);
      if (!user) return res.status(401).json({ error: 'Sign in with your account to do this.' });
      const isOwner = user.role === 'admin';
      const t = (await db.getCollection(TRIPS)).find(x => x.id === str(body.id, 80));
      if (!t || (!isOwner && !ownsTrip(t, user))) return res.status(404).json({ error: 'We could not find that trip.' });
      if (action === 'trip-photo-upload') {
        if (!allow('photo:' + user.id, 40, 60 * 60 * 1000)) return res.status(429).json({ error: 'That is a lot of photos in an hour. Please wait a little and try again.' });
        const m = /^data:(image\/(jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data || ''));
        if (!m) return res.status(400).json({ error: 'Please choose a JPG, PNG or WebP photo.' });
        const buf = Buffer.from(m[3], 'base64');
        if (!buf.length) return res.status(400).json({ error: 'That photo was empty.' });
        if (buf.length > 3 * 1024 * 1024) return res.status(413).json({ error: 'That photo is too large. Please use one under 3MB.' });
        /* the bytes must really be the image type they claim */
        const jpg = buf[0] === 0xff && buf[1] === 0xd8, png = buf.slice(0, 4).toString('hex') === '89504e47', webp = buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP';
        const ext = jpg ? 'jpg' : png ? 'png' : webp ? 'webp' : '';
        if (!ext) return res.status(400).json({ error: 'That file is not a photo we can use. Please choose a JPG, PNG or WebP.' });
        const saved = await require('../_lib/siteImages').save('tours', ext, buf, ext === 'jpg' ? 'image/jpeg' : 'image/' + ext);
        return res.status(200).json({ ok: true, url: saved.url });
      }
      /* trip-photos-save */
      const image = body.image === undefined ? (t.image || '') : safeUrl(body.image);
      if (body.image && !image) return res.status(400).json({ error: 'The banner photo must be an uploaded photo or a full https:// link.' });
      const rows = Array.isArray(body.gallery) ? body.gallery.slice(0, 12) : (t.gallery || []);
      const gallery = [];
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i] || {};
        if (!str(r.url, 500)) continue;
        const url = safeUrl(r.url);
        if (!url) return res.status(400).json({ error: 'Photo ' + (i + 1) + ' is not an uploaded photo or a full https:// link.' });
        gallery.push({ url, alt: str(r.alt, 140) });
      }
      const now = new Date().toISOString();
      const patch = { image, gallery, photosUpdatedAt: now, photosUpdatedBy: isOwner ? 'owner' : 'leader' };
      /* the owner hears about leader photo changes, at most once an hour per trip */
      const notifyOwner = !isOwner && (!t.photosMailedAt || Date.now() - new Date(t.photosMailedAt).getTime() > 3600000);
      if (notifyOwner) patch.photosMailedAt = now;
      await db.updateInCollection(TRIPS, t.id, patch);
      await log('trip-photos', (isOwner ? 'Sight Seers' : (user.name || t.organizerName || 'A leader')) + ' updated the photos for ' + t.title, t.id);
      if (notifyOwner) await safe('trip photos', adminMail('Leader updated trip photos: ' + t.title, 'A leader updated their trip photos', `<p><b>${trip.esc(user.name || t.organizerName || 'A leader')}</b> changed the photos on <b>${trip.esc(t.title)}</b>: ${image ? 'a banner photo and ' : 'no banner photo and '}${gallery.length} photo${gallery.length === 1 ? '' : 's'} in the photo section.</p>${button(SITE + '/trip/' + t.slug, 'View the trip page')}<p style="color:#5b6b76;font-size:13px">You can change or remove any photo in the admin portal under Trips and Travel Club.</p>`));
      return res.status(200).json({ ok: true, image, gallery });
    }

    /* ===== co-leaders: the main leader invites one, the invitee accepts, the owner approves ===== */
    if (action === 'co-invite' || action === 'co-respond' || action === 'co-remove') {
      const user = getUser(req);
      if (!user) return res.status(401).json({ error: 'Sign in with your account to do this.' });
      const isOwner = user.role === 'admin';
      const t = (await db.getCollection(TRIPS)).find(x => x.id === str(body.id, 80));
      const now = new Date().toISOString();
      if (action === 'co-invite') {
        if (!t || (!isMainLeader(t, user) && !isOwner)) return res.status(404).json({ error: 'We could not find that trip.' });
        if (!allow('coinvite:' + user.id, 10, 60 * 60 * 1000)) return res.status(429).json({ error: 'That is a lot of invitations in an hour. Please wait a little.' });
        if (t.status === 'closed') return res.status(400).json({ error: 'This trip is closed.' });
        if (coActive(t.coLeader)) return res.status(409).json({ error: 'This trip already has a co-leader. Remove them first to invite someone else.' });
        const email = lower(body.email, 120), name = str(body.name, 80);
        if (!isEmail(email)) return res.status(400).json({ error: 'Enter your co-leader\'s email address.' });
        if (email === t.organizerEmail || (email === lower(user.email, 120) && !isOwner)) return res.status(400).json({ error: 'You are already the main leader. Invite someone else.' });
        const coLeader = { email, name, status: 'invited', invitedAt: now, invitedBy: user.id };
        await db.updateInCollection(TRIPS, t.id, { coLeader });
        await log('co-invite', (t.organizerName || 'A leader') + ' invited ' + (name || email) + ' to co-lead ' + t.title, t.id);
        await safe('co invite', mail(email, 'You are invited to co-lead ' + t.title, 'Co-lead a Travel Club trip',
          `<p>Hi ${trip.esc(firstName(name))},</p><p><b>${trip.esc(t.organizerName || 'A Travel Club leader')}</b> has invited you to co-lead <b>${trip.esc(t.title)}</b>${t.dateText ? ' (' + trip.esc(t.dateText) + ')' : ''} with Sight Seers Caribbean.</p><p>Sign in, or create your account with this email address, and accept the invitation on your dashboard under Group trips. Sight Seers then approves you before you can manage the trip.</p>${button(SITE + '/account', 'Open my dashboard')}`));
        return res.status(200).json({ ok: true, coLeader: publicCo(coLeader) });
      }
      if (action === 'co-respond') {
        const mailAddr = lower(user.email, 120);
        if (!t || !t.coLeader || t.coLeader.status !== 'invited' || t.coLeader.email !== mailAddr) return res.status(404).json({ error: 'We could not find that invitation.' });
        const accept = body.accept === true;
        const coLeader = Object.assign({}, t.coLeader, accept
          ? { status: 'accepted', userId: user.id, name: t.coLeader.name || str(user.name, 80), acceptedAt: now }
          : { status: 'declined', declinedAt: now });
        await db.updateInCollection(TRIPS, t.id, { coLeader });
        const who = coLeader.name || coLeader.email;
        await log(accept ? 'co-accepted' : 'co-declined', who + (accept ? ' accepted' : ' declined') + ' the invitation to co-lead ' + t.title, t.id);
        if (accept) {
          await safe('co accepted admin', adminMail('Co-leader to approve: ' + t.title, 'A co-leader is waiting for approval',
            `<p><b>${trip.esc(who)}</b> (${trip.esc(coLeader.email)}) accepted ${trip.esc(t.organizerName || 'the leader')}'s invitation to co-lead <b>${trip.esc(t.title)}</b>.</p><p>Approve or decline them in the admin portal under Trips and Travel Club, Leader applications.</p>`));
          if (t.organizerEmail) await safe('co accepted leader', mail(t.organizerEmail, who + ' accepted your invitation', 'Your co-leader accepted',
            `<p><b>${trip.esc(who)}</b> accepted your invitation to co-lead <b>${trip.esc(t.title)}</b>. Sight Seers will approve them shortly, and you will be emailed when they can help run the trip.</p>`));
        } else if (t.organizerEmail) {
          await safe('co declined leader', mail(t.organizerEmail, who + ' declined your invitation', 'Co-leader invitation declined',
            `<p><b>${trip.esc(who)}</b> declined the invitation to co-lead <b>${trip.esc(t.title)}</b>. You can invite someone else from your dashboard.</p>`));
        }
        return res.status(200).json({ ok: true, status: coLeader.status });
      }
      /* co-remove */
      if (!t || !t.coLeader || (!isMainLeader(t, user) && !isOwner)) return res.status(404).json({ error: 'We could not find that co-leader.' });
      const old = t.coLeader;
      await db.updateInCollection(TRIPS, t.id, { coLeader: null });
      await log('co-removed', (old.name || old.email) + ' is no longer co-leading ' + t.title, t.id);
      if (old.email && (old.status === 'accepted' || old.status === 'approved' || old.status === 'invited')) {
        await safe('co removed', mail(old.email, 'Update on ' + t.title, 'Co-leader update',
          `<p>Hi ${trip.esc(firstName(old.name))},</p><p>${old.status === 'invited' ? 'The invitation to co-lead' : 'You are no longer a co-leader on'} <b>${trip.esc(t.title)}</b>${old.status === 'invited' ? ' was cancelled' : ''}. If this is a surprise, reply to this email.</p>`));
      }
      return res.status(200).json({ ok: true });
    }

    /* ===== signed in: mark a dashboard popup as seen ===== */
    if (action === 'notice-seen') {
      const user = getUser(req);
      if (!user) return res.status(401).json({ error: 'Sign in required' });
      const key = str(body.key, 80), mailAddr = lower(user.email, 120);
      if (key.indexOf('inbox:') === 0) {
        if (user.role === 'admin') {
          const at = key.slice(6), doc = (await db.getCollection(SETTINGS)).find(x => x.id === 'inboxSeen');
          if (doc) await db.updateInCollection(SETTINGS, 'inboxSeen', { at });
          else await db.addToCollection(SETTINGS, { id: 'inboxSeen', at });
        }
      } else if (key.indexOf('adm:') === 0) {
        if (user.role === 'admin') {
          const refs = key.slice(4).split(',').slice(0, 50), all = await db.getCollection(APPS);
          for (const a of all.filter(x => refs.indexOf(x.ref) > -1)) await db.updateInCollection(APPS, a.id, { adminSeen: true });
        }
      } else if (key.indexOf('app:') === 0) {
        const a = (await db.getCollection(APPS)).find(x => x.ref === key.slice(4) && (x.email === mailAddr || (x.userId && x.userId === user.id)));
        if (a) await db.updateInCollection(APPS, a.id, { seenApproved: true });
      } else if (key.indexOf('trip:') === 0) {
        const t = (await db.getCollection(TRIPS)).find(x => x.id === key.slice(5));
        if (t && ownsTrip(t, user)) await db.updateInCollection(TRIPS, t.id, { liveSeen: true });
      } else if (key.indexOf('join:') === 0) {
        const i = (await db.getCollection(INTERESTS)).find(x => x.ref === key.slice(5) && (x.email === mailAddr || (x.userId && x.userId === user.id)));
        if (i) await db.updateInCollection(INTERESTS, i.id, { linkSeen: true });
      }
      return res.status(200).json({ ok: true });
    }

    /* ===== admin ===== */
    if (action === 'account-delete') {
      const admin = await requireOwner(req, res);
      if (!admin) return;
      const users = await db.getCollection('users');
      const u = users.find(x => x.id === str(body.id, 80));
      if (!u) return res.status(404).json({ error: 'Account not found.' });
      if (u.role === 'admin') return res.status(400).json({ error: 'Admin accounts cannot be deleted here.' });
      const em = lower(u.email, 120);
      const [tripsAll, apps, ints] = await Promise.all([db.getCollection(TRIPS), db.getCollection(APPS), db.getCollection(INTERESTS)]);
      if (tripsAll.some(t => (t.organizerUserId && t.organizerUserId === u.id) || (t.organizerEmail && t.organizerEmail === em))) return res.status(409).json({ error: 'This account leads a trip. Close or reassign the trip first.' });
      const theirApps = apps.filter(a => a.email === em || (a.userId && a.userId === u.id));
      const keepApps = theirApps.filter(a => a.status === 'approved');
      /* an approved leader application is kept on record; everything else of theirs goes with the account */
      for (const a of theirApps) { if (a.status !== 'approved') await db.removeFromCollection(APPS, a.id); }
      for (const i of ints.filter(i => (i.email === em || (i.userId && i.userId === u.id)) && i.status !== 'booked')) await db.removeFromCollection(INTERESTS, i.id);
      await db.setCollection('users', users.filter(x => x.id !== u.id));
      await log('account-deleted', 'Account removed: ' + (u.name || u.email), u.id);
      return res.status(200).json({ ok: true, keptApplications: keepApps.length });
    }
    if (action === 'account-reset') {
      const admin = await requireOwner(req, res);
      if (!admin) return;
      const users = await db.getCollection('users');
      const u = users.find(x => x.id === str(body.id, 80));
      if (!u) return res.status(404).json({ error: 'Account not found.' });
      const em = lower(u.email, 120);
      const [tripsAll, apps, ints] = await Promise.all([db.getCollection(TRIPS), db.getCollection(APPS), db.getCollection(INTERESTS)]);
      const theirApps = apps.filter(a => a.email === em || (a.userId && a.userId === u.id));
      const led = tripsAll.filter(t => (t.organizerUserId && t.organizerUserId === u.id) || (t.organizerEmail && t.organizerEmail === em) || theirApps.some(a => a.id === t.applicationId || a.tripId === t.id));
      const ledIds = led.map(t => t.id);
      if (ints.some(i => ledIds.indexOf(i.tripId) > -1 && i.status === 'booked')) return res.status(409).json({ error: 'A trip this account leads has booked travelers. Delete that trip from the Trips tab first, so you decide what happens to them.' });
      const own = ints.filter(i => i.email === em || (i.userId && i.userId === u.id));
      const reqIds = new Set(own.filter(i => i.status !== 'booked').concat(ints.filter(i => ledIds.indexOf(i.tripId) > -1)).map(i => i.id));
      for (const id of reqIds) await db.removeFromCollection(INTERESTS, id);
      for (const t of led) { await db.removeFromCollection(TRIPS, t.id); await updates.removeForTrip(t.id); }
      for (const a of theirApps) await db.removeFromCollection(APPS, a.id);
      const keptBooked = own.filter(i => i.status === 'booked').length;
      await log('account-reset', 'Travel Club data cleared for ' + (u.name || u.email) + ': ' + theirApps.length + ' application(s), ' + led.length + ' trip(s), ' + reqIds.size + ' request(s)', u.id);
      return res.status(200).json({ ok: true, applications: theirApps.length, trips: led.length, requests: reqIds.size, keptBooked });
    }
    if (action === 'co-review') {
      const admin = await requirePerm(req, res, 'trips');
      if (!admin) return;
      const t = (await db.getCollection(TRIPS)).find(x => x.id === str(body.id, 80));
      if (!t || !t.coLeader || t.coLeader.status !== 'accepted') return res.status(404).json({ error: 'There is no co-leader waiting for approval on that trip.' });
      const approve = body.approve === true, now = new Date().toISOString();
      const coLeader = Object.assign({}, t.coLeader, approve ? { status: 'approved', approvedAt: now, approvedBy: admin.id } : { status: 'rejected', rejectedAt: now });
      await db.updateInCollection(TRIPS, t.id, { coLeader });
      const who = coLeader.name || coLeader.email;
      await log(approve ? 'co-approved' : 'co-rejected', who + (approve ? ' approved as co-leader of ' : ' was not approved as co-leader of ') + t.title, t.id);
      const reason = str(body.reply, 600);
      await safe('co review', mail(coLeader.email, approve ? 'You are now co-leading ' + t.title : 'About co-leading ' + t.title, approve ? 'You are approved as co-leader' : 'Co-leader request',
        approve
          ? `<p>Hi ${trip.esc(firstName(coLeader.name))},</p><p>Sight Seers approved you as co-leader of <b>${trip.esc(t.title)}</b>. The trip is now on your dashboard: you can edit the trip details, post updates for the group and add the group chat link, and you get the trip emails too. Rewards are paid to ${trip.esc(t.organizerName || 'the main leader')}, who shares them with you.</p>${button(SITE + '/account', 'Open my dashboard')}`
          : `<p>Hi ${trip.esc(firstName(coLeader.name))},</p><p>We have not approved the request for you to co-lead <b>${trip.esc(t.title)}</b> for now.${reason ? ' ' + trip.esc(reason) : ''} If you have questions, reply to this email.</p>`));
      if (t.organizerEmail) await safe('co review leader', mail(t.organizerEmail, approve ? who + ' is now your co-leader' : 'About your co-leader', approve ? 'Your co-leader is approved' : 'Co-leader not approved',
        approve ? `<p><b>${trip.esc(who)}</b> is approved as co-leader of <b>${trip.esc(t.title)}</b>. They can now help run the trip from their dashboard. Only you can delete the trip or change the co-leader, and rewards are paid to you to share as you agree.</p>`
          : `<p>Sight Seers has not approved <b>${trip.esc(who)}</b> as co-leader of <b>${trip.esc(t.title)}</b>.${reason ? ' ' + trip.esc(reason) : ''} You can invite someone else from your dashboard.</p>`));
      return res.status(200).json({ ok: true, coLeader: publicCo(coLeader) });
    }

    if (action === 'trip-save' || action === 'trip-status' || action === 'trip-announce' || action === 'trip-delete' || action === 'application-delete' || action === 'interest-delete' || action === 'activity-delete' || action === 'application-review' || action === 'interest-update' || action === 'partners-save' || action === 'automation-save' || action === 'automation-run' || action === 'advisory-post' || action === 'destination-save' || action === 'destination-reset' || action === 'payout-add' || action === 'payout-delete') {
      const admin = await requirePerm(req, res, 'trips');
      if (!admin) return;

      if (action === 'trip-save') {
        const trips = await db.getCollection(TRIPS);
        const existing = body.id ? trips.find(t => t.id === body.id) : null;
        if (body.id && !existing) return res.status(404).json({ error: 'Trip not found.' });
        const c = cleanTrip(body, existing, trips);
        if (c.error) return res.status(400).json({ error: c.error });
        let saved;
        if (existing) saved = await db.updateInCollection(TRIPS, existing.id, c.value);
        else {
          saved = Object.assign({ id: uid(), createdAt: new Date().toISOString(), applicationId: str(body.applicationId, 60) || null }, c.value);
          await db.addToCollection(TRIPS, saved);
        }
        if ((!existing || existing.status !== saved.status) && ['open', 'full', 'closed'].indexOf(saved.status) > -1 && body.notify !== false) {
          await log('trip-' + saved.status, saved.title + ' is now ' + saved.status, saved.id);
          await tripLiveMail(saved);
          if (saved.status === 'open') await announceSafe(saved.id);
        }
        if (existing && (existing.seatsTotal !== saved.seatsTotal || existing.status !== saved.status)) await promoteSafe(saved.id);
        return res.status(200).json({ ok: true, trip: saved });
      }

      if (action === 'application-delete') {
        const apps = await db.getCollection(APPS), a = apps.find(x => x.id === str(body.id, 80));
        if (!a) return res.status(404).json({ error: 'Application not found.' });
        await db.removeFromCollection(APPS, a.id);
        /* a draft that never opened and has no requests goes with it; a trip that is live (or has travelers) stays, no longer pointing back at the application */
        const allInterests = await db.getCollection(INTERESTS);
        let tripsRemoved = 0;
        for (const t of (await db.getCollection(TRIPS)).filter(x => x.applicationId === a.id || x.id === a.tripId)) {
          if (t.status === 'draft' && !allInterests.some(i => i.tripId === t.id)) { await db.removeFromCollection(TRIPS, t.id); tripsRemoved++; }
          else await db.updateInCollection(TRIPS, t.id, { applicationId: null });
        }
        await log('application-deleted', 'Application deleted: ' + a.communityName + ' (' + a.name + ')' + (tripsRemoved ? ' and its draft trip' : ''), a.ref);
        return res.status(200).json({ ok: true, tripsRemoved });
      }

      if (action === 'activity-delete') {
        await db.removeFromCollection(ACTIVITY, str(body.id, 80));
        return res.status(200).json({ ok: true });
      }

      if (action === 'interest-delete') {
        const ints = await db.getCollection(INTERESTS), i = ints.find(x => x.id === str(body.id, 80));
        if (!i) return res.status(404).json({ error: 'Request not found.' });
        await db.removeFromCollection(INTERESTS, i.id);
        await log('request-deleted', 'Request deleted: ' + i.name + (i.tripTitle ? ' on ' + i.tripTitle : ''), i.ref);
        await promoteSafe(i.tripId);
        return res.status(200).json({ ok: true });
      }

      if (action === 'trip-status') {
        const trips = await db.getCollection(TRIPS), t = trips.find(x => x.id === str(body.id, 80));
        if (!t) return res.status(404).json({ error: 'Trip not found.' });
        const status = oneOf(body.status, TRIP_STATUS, null);
        if (!status) return res.status(400).json({ error: 'Choose a status.' });
        if ((status === 'open' || status === 'full') && !t.summary) return res.status(400).json({ error: 'Add a short summary to the trip before it opens.' });
        if ((status === 'open' || status === 'full') && !t.dateText && !t.startDate) return res.status(400).json({ error: 'Add the dates to the trip before it opens.' });
        const saved = await db.updateInCollection(TRIPS, t.id, { status });
        if (t.status !== status && ['open', 'full', 'closed'].indexOf(status) > -1) { await log('trip-' + status, saved.title + ' is now ' + status, saved.id); if (body.notify !== false) { await tripLiveMail(saved); if (status === 'open') await announceSafe(saved.id); } }
        if (t.status !== status) await promoteSafe(t.id);
        return res.status(200).json({ ok: true, trip: saved });
      }

      if (action === 'trip-delete') {
        const trips = await db.getCollection(TRIPS), t = trips.find(x => x.id === body.id);
        if (!t) return res.status(404).json({ error: 'Trip not found.' });
        const interests = await db.getCollection(INTERESTS);
        const theirs = interests.filter(i => i.tripId === t.id);
        if (theirs.length && !body.force) return res.status(409).json({ error: 'This trip has traveler requests. Close it instead, or delete it together with its requests.', requests: theirs.length });
        for (const i of theirs) await db.removeFromCollection(INTERESTS, i.id);
        /* the leader's application card ("Trip page being set up") is what their account shows for this trip, so it goes with it */
        const linkedApps = (await db.getCollection(APPS)).filter(a => a.tripId === t.id || (t.applicationId && a.id === t.applicationId));
        for (const a of linkedApps) await db.removeFromCollection(APPS, a.id);
        await db.removeFromCollection(TRIPS, t.id);
        await updates.removeForTrip(t.id);
        await log('trip-deleted', 'Trip deleted: ' + t.title + (theirs.length ? ' (with ' + theirs.length + ' request' + (theirs.length === 1 ? '' : 's') + ')' : '') + (linkedApps.length ? ' and the leader application it came from' : ''), t.id);
        return res.status(200).json({ ok: true, applicationsRemoved: linkedApps.length });
      }

      if (action === 'application-review') {
        const apps = await db.getCollection(APPS), app = apps.find(a => a.id === body.id);
        if (!app) return res.status(404).json({ error: 'Application not found.' });
        const status = oneOf(body.status, APP_STATUS, null);
        if (!status) return res.status(400).json({ error: 'Choose a decision.' });
        const updates = { status, reply: str(body.reply, 1500), note: str(body.note, 1000), reviewedBy: admin.email || admin.id, reviewedAt: new Date().toISOString() };
        let drafted = null;
        if (status === 'approved' && body.createTrip && !app.tripId) {
          const trips = await db.getCollection(TRIPS);
          let slug = slugify(app.communityName + '-' + (app.destination || 'trip')) || 'trip';
          let n = 2, base = slug;
          while (trips.some(t => t.slug === slug)) slug = base + '-' + n++;
          /* the draft starts from what the leader wrote, so it can go straight on the departure board */
          const draftSummary = str(app.message, 240).replace(/\s+/g, ' ');
          const draftDates = str(app.timing, 80) || 'Dates to be announced';
          const goLive = !!body.publish && draftSummary.length >= 10;
          drafted = {
            id: uid(), createdAt: new Date().toISOString(), applicationId: app.id, slug, status: goLive ? 'open' : 'draft',
            title: (app.communityName + (app.destination ? ': ' + app.destination : '')).slice(0, 120), destination: app.destination || '', country: '', dateText: draftDates, startDate: '', endDate: '',
            summary: draftSummary, description: '', included: [], notIncluded: [], itinerary: [], theme: '', image: '', imageAlt: '', priceText: '', paymentNote: PAYMENT_NOTE, seatsTotal: 0,
            organizerName: app.name, organizerCommunity: app.communityName, organizerBio: '', organizerEmail: app.email, organizerUserId: app.userId || null, showOrganizer: true,
            reward: '', rewardStatus: 'not_set', internalNote: 'Drafted from application ' + app.ref
          };
          await db.addToCollection(TRIPS, drafted);
          updates.tripId = drafted.id;
        }
        const saved = await db.updateInCollection(APPS, app.id, updates);
        if (drafted && drafted.status === 'open') { await log('trip-open', drafted.title + ' is now open', drafted.id); if (body.notify !== false) { await tripLiveMail(drafted); await announceSafe(drafted.id); } }
        await log('decision', app.communityName + ' (' + app.name + ') ' + status.replace('_', ' '), app.ref);
        if (body.notify !== false) { try { await decisionMail(saved); } catch (e) { console.error('club decision email', e && e.message); } }
        return res.status(200).json({ ok: true, application: saved, trip: drafted });
      }

      if (action === 'partners-save') {
        const doc = { id: 'partners' };
        for (const k of PARTNER_KEYS) {
          const c = cleanPartner(body[k]);
          if (c.error) return res.status(400).json({ error: PARTNER_LABEL[k] + ': ' + c.error + '.' });
          doc[k] = c.value;
        }
        doc.disclosure = str(body.disclosure, 300);
        doc.updatedBy = admin.email || admin.id;
        const cur = await getPartnersDoc();
        const saved = cur ? await db.updateInCollection(SETTINGS, 'partners', doc) : await db.addToCollection(SETTINGS, Object.assign({ createdAt: new Date().toISOString() }, doc));
        return res.status(200).json({ ok: true, partners: publicPartners(saved), partnersRaw: saved });
      }

      if (action === 'payout-add') {
        const r = await payouts.add(admin, { tripId: body.tripId, amount: body.amount, currency: body.currency, method: body.method, reference: body.reference, paidOn: body.paidOn, note: body.note, notify: body.notify, markPaid: body.markPaid });
        if (r.error) return res.status(400).json({ error: r.error });
        return res.status(200).json({ ok: true, payout: r.payout, emailed: r.emailed, rewardStatus: body.markPaid ? 'paid' : undefined });
      }
      if (action === 'payout-delete') {
        const r = await payouts.remove(admin, body.id);
        if (r.error) return res.status(404).json({ error: r.error });
        return res.status(200).json({ ok: true });
      }

      if (action === 'destination-save') {
        const r = await entryLib.save({ country: body.country, scope: body.scope, passport: body.passport, fields: body.fields, status: body.status }, admin.email || admin.id);
        if (r.error) return res.status(400).json({ error: r.error });
        await log('destination', (body.status === 'approved' ? 'Approved ' : 'Saved a draft of ') + (body.scope === 'general' ? 'the general card for ' : 'entry info for ' + str(body.passport, 60) + ' passports to ') + str(body.country, 80), '');
        return res.status(200).json({ ok: true, destinations: await entryLib.all() });
      }

      if (action === 'destination-reset') {
        await entryLib.reset(body.country);
        await log('destination', 'Reset ' + str(body.country, 80) + ' to the research draft', '');
        return res.status(200).json({ ok: true, destinations: await entryLib.all() });
      }

      if (action === 'advisory-post') {
        /* the preview names every trip and person an advisory would reach; sending is a second, deliberate call */
        const r = await updates.postAdvisory(admin, { country: body.country, title: body.title, body: body.body, dryRun: !!body.dryRun, notify: body.notify });
        if (r.error) return res.status(400).json({ error: r.error });
        return res.status(200).json(Object.assign({ ok: true }, r));
      }

      if (action === 'automation-save') {
        const settings = await auto.saveSettings({ waitlist: body.waitlist, reminders: body.reminders, digest: body.digest, newTrips: body.newTrips }, admin.email || admin.id);
        await log('automation', 'Automatic emails: waitlist ' + (settings.waitlist ? 'on' : 'off') + ', reminders ' + (settings.reminders ? 'on' : 'off') + ', leader digest ' + (settings.digest ? 'on' : 'off') + ', new trip emails ' + (settings.newTrips ? 'on' : 'off'), '');
        return res.status(200).json({ ok: true, automation: settings });
      }

      if (action === 'trip-announce') {
        const t = (await db.getCollection(TRIPS)).find(x => x.id === str(body.id, 80));
        if (!t) return res.status(404).json({ error: 'Trip not found.' });
        if (t.status !== 'open') return res.status(400).json({ error: 'Open the trip first. The email goes out for open trips only.' });
        if (t.announcedAt) return res.status(400).json({ error: 'The list already had the email about this trip.' });
        const r = await require('../_lib/club-announce').announceTrip(t.id, { manual: true });
        return res.status(200).json({ ok: true, result: r });
      }

      if (action === 'automation-run') {
        /* a preview lists what would go out today (even with a switch off); a real run follows the switches, as the daily job does */
        const summary = await auto.runDaily({ dryRun: !!body.dryRun, force: !!body.dryRun });
        return res.status(200).json({ ok: true, summary, automation: await auto.getSettings() });
      }

      if (action === 'interest-update') {
        const interests = await db.getCollection(INTERESTS), i = interests.find(x => x.id === body.id);
        if (!i) return res.status(404).json({ error: 'Request not found.' });
        const status = oneOf(body.status, INTEREST_STATUS, null);
        if (!status) return res.status(400).json({ error: 'Choose a status.' });
        const patch = { status, note: str(body.note, 1000) };
        /* the roster columns the owner fills in: shirt size, and whether the waiver and medical form has come back */
        if (body.shirtSize !== undefined) patch.shirtSize = str(body.shirtSize, 12);
        if (body.formsDone !== undefined) patch.formsDone = !!body.formsDone;
        const saved = await db.updateInCollection(INTERESTS, i.id, patch);
        if (status !== i.status) {
          await log('traveler', i.name + ' is now ' + status + ' on ' + (i.tripTitle || 'a departure alert'), i.ref);
          if (body.notify !== false) { const tt = i.tripId ? (await db.getCollection(TRIPS)).find(x => x.id === i.tripId) : null; await interestStatusMails(saved, tt); }
          await promoteSafe(i.tripId);
        }
        return res.status(200).json({ ok: true, interest: saved });
      }
    }

    return res.status(400).json({ error: 'Unknown action' });
  } catch (e) {
    console.error('trips handler', e && e.stack || e);
    return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
};

/* The Summit Challenge confirmation that waits for the spin. match: { email, ref }; olderThanMs: for the daily job */
async function sendSummitConfirmations(match, olderThanMs) {
  match = match || {};
  const email = String(match.email || '').trim().toLowerCase(), ref = String(match.ref || '').trim();
  const list = await db.getCollection(INTERESTS);
  const due = list.filter(i => i.confirmMailPending && teamDraw.byTrip(i.tripSlug) && i.status === 'confirmed' &&
    (olderThanMs != null ? (Date.now() - (Date.parse(i.createdAt) || 0) > olderThanMs) : ((email && String(i.email || '').toLowerCase() === email) || (ref && i.ref === ref))));
  if (!due.length) return 0;
  const trips = await db.getCollection(TRIPS);
  for (const i of due) {
    await db.updateInCollection(INTERESTS, i.id, { confirmMailPending: false, confirmMailSentAt: new Date().toISOString() });
    await interestStatusMails(Object.assign({}, i, { confirmMailPending: false }), trips.find(x => x.id === i.tripId) || null);
  }
  return due.length;
}
module.exports.sendSummitConfirmations = sendSummitConfirmations;

module.exports.constants = { TRIP_STATUS, APP_STATUS, INTEREST_STATUS, REWARD_STATUS, COMMUNITY_TYPES, GROUP_SIZES, AUDIENCE_SIZES, CHANNELS, EXPERIENCE, STYLES, PAYMENT_NOTE };
