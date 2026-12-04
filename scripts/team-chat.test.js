/* The CEO's team chat: the tool loop, the read-only tools, proposals into the approval queue, the saved conversation,
   and that the endpoint is for the owner only. The AI itself is replaced by a stand-in, so nothing is billed.
   Run with:  npm run test:team-chat */
const path = require('path');
const store = {};
const dbPath = require.resolve(path.join(__dirname, '../api/_lib/db'));
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: {
  getCollection: async n => JSON.parse(JSON.stringify(store[n] || [])),
  setCollection: async (n, v) => { store[n] = JSON.parse(JSON.stringify(v)); },
  getDoc: async n => store[n] || null, setDoc: async (n, v) => { store[n] = v; }
} };
const chat = require('../api/_lib/team-chat');
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const ago = d => new Date(Date.now() - d * 86400000).toISOString();

store.bookings = [
  { id: 'b1', name: 'Ann Lee', email: 'a@x.com', phone: '876', tourName: 'Island Group Cruise', guests: 20, status: 'pending', createdAt: ago(3) },
  { id: 'b2', name: 'Old', tourName: 'Dunn\'s River', guests: 4, status: 'confirmed', createdAt: ago(200) }
];

/* a stand-in for the Claude API: first asks for the requests, then files a proposal, then answers */
function fake(script) {
  const calls = [];
  return { calls, beta: { messages: { create: async req => { calls.push(JSON.parse(JSON.stringify(req))); return script[calls.length - 1]; } } } };
}

(async () => {
  delete process.env.ANTHROPIC_API_KEY;
  ok(/not switched on/.test((await chat.ask('hello', 'Daine')).error), 'without the AI key the chat says it is not switched on');
  ok(/Write a message/.test((await chat.ask('   ', 'Daine', { client: fake([]) })).error), 'an empty message is refused');

  const c = fake([
    { stop_reason: 'tool_use', content: [{ type: 'text', text: 'Checking.' }, { type: 'tool_use', id: 't1', name: 'list_requests', input: { status: 'pending' } }] },
    { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't2', name: 'create_proposal', input: { department: 'sales', title: 'Quote Ann Lee\'s group of 20', why: 'Largest open request.', priority: 'high' } }] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: '**Marcus · Chief Revenue Officer**\nAnn Lee has a group of 20 waiting. I have put a quote in your approvals.' }] }
  ]);
  const r = await chat.ask('Who is waiting on a reply?', 'Daine', { client: c });
  ok(r.reply && /Ann Lee/.test(r.reply.text), 'the team answers');
  ok(r.reply.from[0] === 'sales', 'the answer is labelled with the department that gave it');
  ok(c.calls.length === 3, 'the tool loop runs until the team has finished');
  const first = c.calls[0];
  ok(first.model === 'claude-opus-5-5' && first.fallbacks === 'default' && first.betas.includes('server-side-fallback-2026-07-01'), 'the request names the model and turns on refusal fallbacks');
  ok(first.tools.every(t => t.name !== 'send_email' && t.name !== 'update_price'), 'no tool can send, spend or change anything');
  ok(/Today is \d{4}-\d{2}-\d{2}/.test(first.messages[first.messages.length - 1].content), 'the question carries today\'s date');
  const tr = c.calls[1].messages[c.calls[1].messages.length - 1].content[0];
  const seen = JSON.parse(tr.content);
  ok(seen.count === 1 && seen.requests[0].name === 'Ann Lee' && !('phone' in seen.requests[0]) && !('email' in seen.requests[0]), 'the requests tool returns the pending request without phone or email');
  ok(JSON.stringify(c.calls[1].messages[1].content) === JSON.stringify(c.calls[0] && [{ type: 'text', text: 'Checking.' }, { type: 'tool_use', id: 't1', name: 'list_requests', input: { status: 'pending' } }]), 'the team\'s own turn is passed back unchanged');
  const q = store['ceo-approvals'] || [];
  ok(q.length === 1 && q[0].status === 'pending' && q[0].dept === 'sales' && q[0].by === 'team chat', 'a proposal from the chat waits in the CEO\'s approvals');
  ok(r.reply.actions.length === 1 && r.reply.actions[0].title === 'Quote Ann Lee\'s group of 20', 'the reply shows the proposal it added');
  const h = await chat.history();
  ok(h.length === 2 && h[0].role === 'ceo' && h[1].role === 'team', 'the conversation is saved');

  const c2 = fake([{ stop_reason: 'end_turn', content: [{ type: 'text', text: '**Morgan · Chief of Staff**\nHere is the plan.\n\n**Priya · Chief Strategy Officer**\nFocus on MBA season.' }] }]);
  const r2 = await chat.ask('What should we focus on?', 'Daine', { client: c2 });
  ok(c2.calls[0].messages.length === 3 && c2.calls[0].messages[0].role === 'user' && c2.calls[0].messages[1].role === 'assistant', 'earlier turns are sent back as the conversation');
  ok(r2.reply.from[0] === 'ceo' && r2.reply.from.includes('strategy'), 'a cross-department answer from the Chief of Staff names each speaker');

  const c3 = fake([{ stop_reason: 'refusal', content: [] }]);
  ok(/cannot help/.test((await chat.ask('something odd', 'Daine', { client: c3 })).reply.text), 'a declined request gets a plain answer');
  ok((await chat.runTool('create_proposal', { department: 'ceo', title: 'x', why: 'y' })).error, 'nobody can file a proposal as the CEO');
  ok((await chat.runTool('search_catalog', { search: 'yacht' })).yachts.includes('US$1,500'), 'the catalog tool knows the yacht price');
  await chat.clear();
  ok((await chat.history()).length === 0, 'a new chat clears the conversation');

  const src = require('fs').readFileSync(path.join(__dirname, '../api/_handlers/leadership.js'), 'utf8');
  ok(src.indexOf('await requireOwner(req, res)') < src.indexOf("view === 'chat'") && src.indexOf('await requireOwner(req, res)') < src.indexOf("action === 'chat'"), 'the chat needs the owner sign-in before anything is read or asked');
  console.log(fails ? '\n' + fails + ' FAILED' : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})();
