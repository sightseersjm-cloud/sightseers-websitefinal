/**
 * api/_handlers/leadership.js
 * GET  /api/leadership : the CEO only. The org chart, this week's numbers from each department and the approval queue.
 * POST /api/leadership : the CEO only. action = decide { id, decision: approved | declined | changes | done, note }
 *                                     | propose { dept, title, why, priority } (a proposal written in by hand)
 *                                     | chat { text } (ask the team; see api/_lib/team-chat.js) | chat-clear
 * GET  /api/leadership?view=chat : the CEO only. The conversation with the team, and whether the chat is switched on.
 * Nothing here sends, spends or changes anything on the site: a decision is recorded, and the team carries it out.
 */
const db = require('../_lib/db');
const { requireOwner } = require('../_lib/auth');
const lead = require('../_lib/leadership');

module.exports = async function handler(req, res) {
  try {
    if (req.method === 'OPTIONS') return res.status(200).end();
    const user = await requireOwner(req, res);
    if (!user) return;

    const chat = require('../_lib/team-chat');
    if (req.method === 'GET' && (req.query || {}).view === 'chat') {
      return res.status(200).json({ ok: true, ready: chat.ready(), messages: await chat.history() });
    }
    if (req.method === 'GET') {
      const [list, data] = await Promise.all([db.getCollection(lead.APPROVALS), lead.gather(new Date())]);
      const b = lead.brief(data);
      const fresh = await lead.queue(b.proposals, 'weekly brief');   /* the week's proposals appear as soon as the CEO looks, not only on Monday */
      const all = list.concat(fresh).sort((a, c) => String(c.createdAt).localeCompare(String(a.createdAt)));
      return res.status(200).json({ ok: true, team: lead.TEAM, brief: { sales: b.sales, marketing: b.marketing, operations: b.operations, experience: b.experience, strategy: b.strategy, finance: b.finance }, approvals: all.slice(0, 200) });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    const body = req.body || {};
    const who = String(user.name || user.email || 'CEO');
    if (body.action === 'decide') {
      const r = await lead.decide(String(body.id || ''), String(body.decision || ''), body.note, who);
      if (r.error) return res.status(400).json({ error: r.error });
      return res.status(200).json({ ok: true, item: r.item });
    }
    if (body.action === 'chat') {
      let r;
      try { r = await chat.ask(body.text, who); } catch (e) {
        const st = e && e.status;
        console.error('team chat', st, e && e.message);
        return res.status(502).json({ error: st === 401 ? 'The AI key in the host settings was not accepted. Check ANTHROPIC_API_KEY in Vercel.' : st === 429 || st === 529 ? 'The team is busy right now. Please try again in a minute.' : 'The team could not answer just now. Please try again.' });
      }
      if (r.error) return res.status(400).json({ error: r.error });
      return res.status(200).json({ ok: true, reply: r.reply });
    }
    if (body.action === 'chat-clear') {
      await chat.clear();
      return res.status(200).json({ ok: true });
    }
    if (body.action === 'propose') {
      if (!lead.DEPT[body.dept]) return res.status(400).json({ error: 'Choose a department.' });
      if (!String(body.title || '').trim()) return res.status(400).json({ error: 'Write what is proposed.' });
      const fresh = await lead.queue([{ dept: body.dept, title: body.title, why: body.why, priority: body.priority }], who);
      return res.status(200).json({ ok: true, item: fresh[0] || null });
    }
    return res.status(400).json({ error: 'Unknown action.' });
  } catch (e) {
    console.error('leadership', e && e.message);
    return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
};
