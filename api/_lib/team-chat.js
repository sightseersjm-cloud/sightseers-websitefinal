/* The CEO's live chat with the leadership team (Admin, the "Ask the team" panel).
   The CEO writes; the team works out who should answer (Sales, Marketing, Operations, Guest Experience, Finance, Strategy,
   Technology, Security, or the Chief of Staff for anything that spans several) and that executive replies.
   They can read the business's records through the read-only tools below, and the only thing they can do is put a
   proposal in the CEO's approval queue. They never send, spend, or change anything: the CEO approves, and people act.
   Uses the Claude API (ANTHROPIC_API_KEY in the host settings). */
const db = require('./db');
const lead = require('./leadership');

const MODEL = 'claude-opus-5-5';
const CHAT = 'leadership-chat';
const KEEP = 80;               // messages kept for the conversation
const MAX_ROUNDS = 6;          // tool rounds per question
const MAX_TEXT = 4000;
const DAY = 86400000;

const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);
const ready = () => !!process.env.ANTHROPIC_API_KEY;

function client() {
  const sdk = require('@anthropic-ai/sdk');
  const Anthropic = sdk.default || sdk.Anthropic || sdk;
  return new Anthropic({ timeout: 120000, maxRetries: 1 });
}

/* ---------- who is on the team (from the same org chart as Admin, Leadership) ---------- */
function roster() {
  return lead.TEAM.map(d => '- ' + d.name + ': ' + d.lead + ', ' + d.title + '. ' + d.remit + ' Teams: ' + d.teams.map(t => t.name + (t.who ? ' (' + t.who + ')' : '')).join(', ') + '.').join('\n');
}

const SYSTEM = () => `You are the leadership team of Sight Seers Caribbean Adventures, a group travel company in Ocho Rios, Jamaica (parent company registered in the US). You are talking with the CEO, Daineroy Allen ("Daine"), in a private chat inside the website's Admin.

Sight Seers serves 7 countries: Jamaica, Barbados, Saint Lucia, Curacao, The Bahamas, Belize and the Dominican Republic. Always think across all seven, not only Jamaica, when advising on sales, marketing, products and growth. Guests are international visitors (mainly from the US, Canada and the UK, including Caribbean people living abroad); Sight Seers does not market to local residents unless the CEO decides to test it. Sight Seers does not book flights: guests book their own flights, and Sight Seers handles everything on the ground from the airport pickup on. Never offer, price or quote flights; say "flights not included, guests book their own".
The company plans and runs trips for groups of 5 to 60 guests in those countries: villas and stays, tours and experiences, yacht charters (from US$1,500 per charter), airport transfers, 5-Day Signature packages in all seven countries, flagship programs (Seven Shores MBA Voyages, Leaders in Jamaica, Seven Shores Society, Shore Leave, Seven Shores Offsite), private events such as The Summit Challenge, and the Travel Club with Travel Points and referral rewards.

The team:
${roster()}

How to answer:
1. Decide who should answer the CEO's message: the one executive whose department owns it. If it clearly spans several departments, Morgan (Chief of Staff) answers and brings in the others' views, each under their own name. Never answer as the CEO.
2. Start your reply with the answering executive on its own line, exactly like: "**Marcus · Chief Revenue Officer**". If another executive adds a view, give them their own name line.
3. Use the tools to look at the real records before giving numbers. Never invent figures, names, bookings or reviews. If the records do not show something, say so.
4. You may do these things yourselves: look up records, analyse, plan, and write drafts (emails, posts, quotes, itineraries, plans) in the chat. Anything that sends a message, spends money, changes a price or the website, signs or changes a partnership, or affects a guest needs the CEO's approval: put it in the approval queue with create_proposal, and say that you did. Never claim you sent, booked, paid or changed something.
5. Be an expert: each executive works to the standard of an MBA-trained leader with 10+ years in their field, and Nadine is a Caribbean tourism and hospitality specialist. Be commercially sharp, specific and practical. You are AI advisers; never claim real degrees or a real employer.
6. Style: formal and friendly, short sentences, plain words. Lead with the answer, then the evidence, then the next step or the decision you need. Keep replies short unless the CEO asks for detail. Use simple Markdown (bold, short lists). Say "reward", never "commission". Use they/them unless someone's pronouns are known. Money in US$ unless a record says J$; never add US$ and J$ together.
7. Guests' personal details stay in this chat; do not repeat phone numbers or emails unless the CEO asks.`;

/* ---------- the tools: read-only, except adding a proposal to the CEO's queue ---------- */
const TOOLS = [
  { name: 'company_numbers', description: 'This week\'s numbers for every department: sales (requests, waiting replies, big groups, 30-day conversion), marketing (visits, sources, countries, reviews), operations (trips in the next 14 days, missing waivers, Travel Club trips), guest experience (most requested, low ratings), strategy (requests by month, by kind, average group size). Use first for any "how are we doing" question.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'list_requests', description: 'Booking requests and enquiries from the website, newest first: name, trip, guests, dates, status (pending, confirmed, cancelled), when it came in, whether a call is booked, and notes.',
    input_schema: { type: 'object', properties: { status: { type: 'string', enum: ['any', 'pending', 'confirmed', 'cancelled'] }, days: { type: 'integer', description: 'Only requests from the last N days (default 60).' }, search: { type: 'string', description: 'Optional words to match in the name, trip or notes.' } }, additionalProperties: false } },
  { name: 'list_invoices', description: 'Invoices: number, customer, total in US$, status (draft, sent, paid, void), due date and days late.',
    input_schema: { type: 'object', properties: { status: { type: 'string', enum: ['any', 'draft', 'sent', 'paid'] } }, additionalProperties: false } },
  { name: 'list_trips', description: 'Travel Club and group trips: title, dates, status, destination and how many are signed up.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'search_catalog', description: 'What the company sells, with the current public prices: tours and experiences, the 5-Day Signature packages, yacht charters and transfers.',
    input_schema: { type: 'object', properties: { search: { type: 'string', description: 'Words to look for, such as "Negril", "yacht", "Barbados" or "ATV". Leave empty for an overview.' } }, additionalProperties: false } },
  { name: 'list_reviews', description: 'Guest reviews: rating, text, status (pending, approved, hidden) and date.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'list_approvals', description: 'The CEO\'s approval queue: proposals waiting, approved, declined, sent back for changes, or done.',
    input_schema: { type: 'object', properties: { status: { type: 'string', enum: ['any', 'pending', 'approved', 'declined', 'changes', 'done'] } }, additionalProperties: false } },
  { name: 'create_proposal', description: 'Put a proposal in the CEO\'s approval queue (Admin, Leadership). Use for anything that needs the CEO\'s approval before it happens: sending a message, spending, changing a price or the website, a partnership, a new product. Only create one when the CEO asked for it or agreed in this chat, or when the task clearly needs approval to go ahead.',
    input_schema: { type: 'object', properties: {
      department: { type: 'string', enum: lead.TEAM.filter(d => !d.approves).map(d => d.id) },
      title: { type: 'string', description: 'What is proposed, in one line.' },
      why: { type: 'string', description: 'Why, the evidence, what it costs, and the expected result.' },
      priority: { type: 'string', enum: ['normal', 'high'] } }, required: ['department', 'title', 'why'], additionalProperties: false } }
];

const ageDays = iso => (Date.now() - Date.parse(iso)) / DAY;
const money = n => 'US$' + Number(n || 0).toFixed(2);

async function runTool(name, input, who) {
  input = input || {};
  if (name === 'company_numbers') {
    const b = lead.brief(await lead.gather(new Date()));
    delete b.proposals;
    return b;
  }
  if (name === 'list_requests') {
    const days = Math.min(365, Math.max(1, parseInt(input.days, 10) || 60)), q = String(input.search || '').toLowerCase();
    const list = (await db.getCollection('bookings')).filter(b => b.createdAt && ageDays(b.createdAt) <= days)
      .filter(b => !input.status || input.status === 'any' || b.status === input.status)
      .filter(b => !q || [b.name, b.tourName, b.stayName, b.notes].join(' ').toLowerCase().includes(q))
      .sort((a, c) => String(c.createdAt).localeCompare(String(a.createdAt))).slice(0, 40);
    return { count: list.length, requests: list.map(b => ({ name: b.name, trip: b.tourName || b.stayName || b.type, guests: b.guests, date: b.date || b.checkIn || '', endDate: b.endDate || b.checkOut || '', status: b.status, receivedDaysAgo: Math.floor(ageDays(b.createdAt)), callBooked: !!b.callBookedAt, notes: clean(b.notes, 300) })) };
  }
  if (name === 'list_invoices') {
    const inv = require('./invoice'), today = Date.now();
    const list = (await db.getCollection('invoices')).filter(i => !input.status || input.status === 'any' || i.status === input.status)
      .sort((a, c) => String(c.createdAt).localeCompare(String(a.createdAt))).slice(0, 40);
    return { count: list.length, invoices: list.map(i => ({ number: i.number, customer: i.customerName, total: money(inv.totals(i.items || [], i.discount).total), status: i.status, dueOn: i.dueOn || '', daysLate: i.status === 'sent' && i.dueOn ? Math.max(0, Math.floor((today - Date.parse(i.dueOn)) / DAY)) : 0 })) };
  }
  if (name === 'list_trips') {
    const [trips, ints] = await Promise.all([db.getCollection('club-trips'), db.getCollection('club-interests')]);
    return { trips: trips.slice(-40).map(t => ({ title: t.title, dates: t.dateText || t.startDate || '', startDate: t.startDate || '', status: t.status, destination: t.destination || t.country || '', signedUp: ints.filter(i => i.tripId === t.id && i.status !== 'cancelled' && i.status !== 'waitlist').reduce((n, i) => n + (parseInt(i.partySize, 10) || 1), 0) })) };
  }
  if (name === 'search_catalog') {
    const q = String(input.search || '').toLowerCase().split(/\s+/).filter(Boolean);
    const hit = s => !q.length || q.every(w => s.toLowerCase().includes(w));
    const tours = require('../_data/curated-tours.json').filter(t => hit([t.title, t.country, t.area, t.label].join(' ')))
      .slice(0, 30).map(t => ({ title: t.title, country: t.country, area: t.area || '', price: t.priceLabel, per: t.per || 'person', duration: t.duration || '' }));
    const pk = require('../_data/packages.json');
    const packages = Object.values(pk).filter(v => hit([v.title, v.label, v.base].join(' '))).map(v => ({ title: v.title, fromPerPerson: money(v.frm), base: v.base, airportTransfer: v.addons.xfer.included ? money(v.addons.xfer.price) + ' per guest, included' : 'enquire', privateDriverDay: money(v.addons.driver.price) }));
    return { tours, packages, yachts: 'Five yacht charter options (sunset, proposal, group cruise, luxury executive, elite celebration), each starting from US$1,500 per charter.', note: q.length ? '' : 'Showing the first 30 tours; search to narrow.' };
  }
  if (name === 'list_reviews') {
    const list = (await db.getCollection('reviews')).sort((a, c) => String(c.createdAt).localeCompare(String(a.createdAt))).slice(0, 30);
    return { reviews: list.map(r => ({ rating: r.rating, title: r.title || '', text: clean(r.text, 400), status: r.status, date: String(r.createdAt || '').slice(0, 10) })) };
  }
  if (name === 'list_approvals') {
    const list = (await db.getCollection(lead.APPROVALS)).filter(a => !input.status || input.status === 'any' || a.status === input.status)
      .sort((a, c) => String(c.createdAt).localeCompare(String(a.createdAt))).slice(0, 40);
    return { approvals: list.map(a => ({ department: a.dept, title: a.title, status: a.status, priority: a.priority, note: a.note || '', date: String(a.createdAt || '').slice(0, 10) })) };
  }
  if (name === 'create_proposal') {
    if (!lead.DEPT[input.department] || lead.DEPT[input.department].approves) return { error: 'Unknown department.' };
    const fresh = await lead.queue([{ dept: input.department, title: input.title, why: input.why, priority: input.priority }], 'team chat');
    return fresh[0] ? { added: true, title: fresh[0].title, where: 'Admin, Leadership, waiting for the CEO' } : { error: 'The proposal was empty and was not added.' };
  }
  return { error: 'Unknown tool.' };
}

/* ---------- the conversation ---------- */
async function history() { return (await db.getCollection(CHAT)).slice(-KEEP); }
async function clear() { await db.setCollection(CHAT, []); }

/* the departments named on the reply's name lines, for the chat's labels */
function speakers(text) {
  const out = [];
  lead.TEAM.forEach(d => { if (!d.approves && new RegExp('\\*\\*' + d.lead.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(text)) out.push(d.id); });
  if (/\*\*Morgan\b/.test(text)) out.unshift('ceo');
  return out;
}

async function ask(text, who, opts) {
  opts = opts || {};
  text = clean(text, MAX_TEXT);
  if (!text) return { error: 'Write a message first.' };
  if (!ready() && !opts.client) return { error: 'The team chat is not switched on yet. Add ANTHROPIC_API_KEY in the host settings (Vercel) and redeploy.' };
  const past = await history();
  const now = new Date();
  /* earlier turns go back as plain text; the new question carries today's date */
  const messages = past.slice(-30).map(m => ({ role: m.role === 'ceo' ? 'user' : 'assistant', content: m.text }));
  while (messages.length && messages[0].role !== 'user') messages.shift();
  messages.push({ role: 'user', content: 'Today is ' + now.toISOString().slice(0, 10) + ' (Jamaica time zone, UTC-5).\n\n' + text });

  const c = opts.client || client();
  const actions = [];
  let reply = '', stop = '';
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const res = await c.beta.messages.create({
      model: MODEL, max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
      output_config: { effort: 'medium' },
      cache_control: { type: 'ephemeral' },
      system: SYSTEM(), tools: TOOLS, messages
    });
    stop = res.stop_reason;
    if (stop === 'refusal') { reply = 'The team cannot help with that request.'; break; }
    if (stop === 'pause_turn') { messages.push({ role: 'assistant', content: res.content }); continue; }
    const uses = res.content.filter(b => b.type === 'tool_use');
    const said = res.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
    if (stop !== 'tool_use' || !uses.length) { reply = said; break; }
    messages.push({ role: 'assistant', content: res.content });
    const results = [];
    for (const u of uses) {
      let out;
      try { out = await runTool(u.name, u.input, who); } catch (e) { out = { error: 'That record could not be read right now.' }; }
      if (u.name === 'create_proposal' && out && out.added) actions.push({ type: 'proposal', title: out.title });
      results.push({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(out).slice(0, 60000), is_error: !!(out && out.error) });
    }
    messages.push({ role: 'user', content: results });
  }
  if (!reply) reply = 'The team needed more time on that one. Please ask again, or break it into smaller questions.';

  const at = now.toISOString();
  const add = [{ role: 'ceo', text, at, by: clean(who, 120) }, { role: 'team', text: reply, at: new Date().toISOString(), from: speakers(reply), actions }];
  await db.setCollection(CHAT, past.concat(add).slice(-KEEP));
  return { reply: add[1] };
}

module.exports = { ask, history, clear, ready, runTool, speakers, TOOLS, SYSTEM, CHAT, MODEL };
