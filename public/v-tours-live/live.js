/* V-Tours Live: the live channel. Chat, viewer count, "Steer the walk" votes and the guide's camera.
   Two ways to carry messages, with one interface:
   - Supabase Realtime, for real audiences (the project the site already uses for V-Tours chat)
   - BroadcastChannel, for rehearsing a guide tab and a viewer tab on one computer, with nothing sent out
   Everything the guide says is signed with a key made for that session. The public half is published by the
   signed-in Go Live request, so a stranger in the room cannot pretend to be the guide or swap the video. */

const enc = new TextEncoder(), KEY = { name: 'ECDSA', namedCurve: 'P-256' }, SIG = { name: 'ECDSA', hash: 'SHA-256' };
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))), un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const uid = () => [...crypto.getRandomValues(new Uint8Array(9))].map(b => b.toString(36).padStart(2, '0')).join('').slice(0, 14);
export const MAX_DIRECT = 8;
const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };

function script(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(s); }); }

class LocalBus {
  constructor(room, me) { this.me = me; this.ch = new BroadcastChannel('vtl:' + room); this.peers = new Map(); this.fns = {};
    this.ch.onmessage = e => { const m = e.data; if (m.type === '_hb') { this.peers.set(m.id, Date.now()); this.count(); return; } if (m.type === '_bye') { this.peers.delete(m.id); this.count(); return; } (this.fns[m.type] || []).forEach(f => f(m.payload)); }; }
  async open() { const hb = () => { this.ch.postMessage({ type: '_hb', id: this.me }); const old = Date.now() - 7000; this.peers.forEach((t, k) => { if (t < old) this.peers.delete(k); }); this.count(); }; hb(); this.t = setInterval(hb, 2000); this.bye = () => this.ch.postMessage({ type: '_bye', id: this.me }); addEventListener('pagehide', this.bye); }
  count() { if (this.onCount) this.onCount(this.peers.size + 1); }
  on(t, f) { (this.fns[t] = this.fns[t] || []).push(f); }
  send(type, payload) { this.ch.postMessage({ type, payload }); }
  close() { clearInterval(this.t); if (this.bye) { removeEventListener('pagehide', this.bye); this.bye(); } this.ch.close(); }
}
let supa = null;
class SupaBus {
  constructor(room, me, cfg) { this.room = room; this.me = me; this.cfg = cfg; this.fns = {}; }
  async open() {
    if (!window.supabase) await script('/vendor/supabase/supabase.min.js');
    supa = supa || window.supabase.createClient(this.cfg.url, this.cfg.anonKey, { auth: { persistSession: false } });
    const ch = this.ch = supa.channel('vtl:' + this.room, { config: { broadcast: { self: false }, presence: { key: this.me } } });
    ['chat', 'sig', 'host', 'react', 'vote'].forEach(t => ch.on('broadcast', { event: t }, m => (this.fns[t] || []).forEach(f => f(m.payload))));
    ch.on('presence', { event: 'sync' }, () => { if (this.onCount) this.onCount(Object.keys(ch.presenceState()).length); });
    await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('The live chat did not answer.')), 12000); ch.subscribe(st => { if (st === 'SUBSCRIBED') { clearTimeout(t); ch.track({ on: 1 }); res(); } else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') { clearTimeout(t); rej(new Error('The live chat could not connect.')); } }); });
  }
  on(t, f) { (this.fns[t] = this.fns[t] || []).push(f); }
  send(type, payload) { this.ch.send({ type: 'broadcast', event: type, payload }); }
  close() { if (this.ch) supa.removeChannel(this.ch); }
}
export function makeBus(room, me, realtime) { return realtime ? new SupaBus(room, me, realtime) : new LocalBus(room, me); }

export async function makeKeys() { const k = await crypto.subtle.generateKey(KEY, false, ['sign', 'verify']); const j = await crypto.subtle.exportKey('jwk', k.publicKey); return { priv: k.privateKey, pub: j.x + '.' + j.y }; }
async function seal(priv, body) { const p = JSON.stringify(body); return { p, s: b64(await crypto.subtle.sign(SIG, priv, enc.encode(p))) }; }
async function unseal(key, m) { if (!m || typeof m.p !== 'string' || typeof m.s !== 'string' || m.p.length > 60000) return null; try { return await crypto.subtle.verify(SIG, key, un64(m.s), enc.encode(m.p)) ? JSON.parse(m.p) : null; } catch (e) { return null; } }
function importPub(pub) { const [x, y] = String(pub).split('.'); return crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x, y, ext: true }, KEY, false, ['verify']); }
const gathered = pc => new Promise(r => { if (pc.iceGatheringState === 'complete') return r(); const t = setTimeout(r, 2500); pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); r(); } }); });
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, n);

/* ---------- the guide's side ---------- */
export class Host {
  constructor({ room, realtime, keys, stream, on }) { Object.assign(this, { room, keys, stream, on }); this.id = 'guide-' + uid(); this.n = 0; this.pcs = new Map(); this.muted = new Set(); this.bus = makeBus(room, this.id, realtime); this.poll = null; }
  async open() {
    const b = this.bus; b.onCount = n => { this.viewers = Math.max(0, n - 1); this.on.count(this.viewers); };
    b.on('chat', m => { const from = clean(m && m.id, 20), text = clean(m && m.t, 200); if (!from || !text || this.muted.has(from) || flood(this, from)) return; this.on.chat({ mid: clean(m.mid, 20), from, name: clean(m.n, 24) || 'Guest', text }); });
    b.on('react', m => this.on.react(m));
    b.on('vote', m => { const p = this.poll; if (!p || !m || m.poll !== p.id || !(m.o >= 0 && m.o < p.options.length)) return; const k = clean(m.id, 20); if (p.votes.size > 5000 || p.votes.has(k)) return; p.votes.set(k, m.o | 0); this.tally(); });
    b.on('sig', m => this.signal(m).catch(e => console.warn('signal', e.message)));
    await b.open(); this.beat = setInterval(() => this.say('here', {}), 15000);
  }
  /* one at a time, in order: viewers ignore anything older than what they already have */
  say(k, d) { return this.sq = (this.sq || Promise.resolve()).then(async () => this.bus.send('host', await seal(this.keys.priv, { k, d, r: this.room, n: ++this.n, t: Date.now() }))).catch(e => console.warn('say', e.message)); }
  async signal(m) {
    if (!m || m.to !== 'guide') return; const vid = clean(m.id, 20); if (!vid) return;
    if (m.k === 'join' && this.stream) {
      this.pcs.forEach((o, k) => { if (/closed|failed|disconnected/.test(o.pc.connectionState)) { o.pc.close(); this.pcs.delete(k); } });
      const old = this.pcs.get(vid); if (old) { old.pc.close(); this.pcs.delete(vid); }
      if (this.pcs.size >= MAX_DIRECT) return this.say('full', { to: vid, nonce: clean(m.nonce, 40) });
      const pc = new RTCPeerConnection(ICE), slot = { pc }; this.pcs.set(vid, slot);
      this.stream.getTracks().forEach(t => pc.addTrack(t, this.stream));
      pc.getSenders().filter(s => s.track && s.track.kind === 'video').forEach(s => { const p = s.getParameters(); if (p.encodings && p.encodings[0]) { p.encodings[0].maxBitrate = 2200000; s.setParameters(p).catch(() => {}); } });
      pc.onconnectionstatechange = () => { if (/closed|failed/.test(pc.connectionState) && this.pcs.get(vid) === slot) { pc.close(); this.pcs.delete(vid); } this.on.peers([...this.pcs.values()].filter(o => o.pc.connectionState === 'connected').length); };
      await pc.setLocalDescription(await pc.createOffer()); await gathered(pc);
      if (this.pcs.get(vid) === slot) await this.say('offer', { to: vid, nonce: clean(m.nonce, 40), sdp: pc.localDescription.sdp });
    } else if (m.k === 'answer') { const o = this.pcs.get(vid); if (o && o.pc.signalingState === 'have-local-offer') await o.pc.setRemoteDescription({ type: 'answer', sdp: String(m.sdp || '') }); }
  }
  chat(text) { const t = clean(text, 300); if (t) this.say('chat', { t, mid: uid() }); return t; }
  hide(mid) { this.say('hide', { mid }); }
  mute(from) { this.muted.add(from); this.say('mute', { from }); }
  ask(q, options, secs) { this.poll = { id: uid(), q: clean(q, 80), options: options.map(o => clean(o, 40)).filter(Boolean).slice(0, 4), votes: new Map(), ends: Date.now() + secs * 1000, secs }; clearTimeout(this.pt); this.pt = setTimeout(() => this.finish(), secs * 1000); this.tally(true); }
  totals() { const c = this.poll.options.map(() => 0); this.poll.votes.forEach(o => c[o]++); return c; }
  tally(now) { if (this.tt && !now) return; const go = () => { this.tt = null; const p = this.poll; if (!p) return; const d = { id: p.id, q: p.q, options: p.options, counts: this.totals(), left: Math.max(0, Math.round((p.ends - Date.now()) / 1000)) }; this.on.poll(d); this.say('poll', d); }; if (now) go(); else this.tt = setTimeout(go, 700); }
  finish() { const p = this.poll; if (!p) return; clearTimeout(this.tt); this.tt = null; clearTimeout(this.pt); const counts = this.totals(), d = { id: p.id, q: p.q, options: p.options, counts, left: 0, done: true }; this.poll = null; this.on.poll(d); this.say('poll', d); }
  async close() { clearInterval(this.beat); clearTimeout(this.pt); clearTimeout(this.tt); await this.say('end', {}); this.pcs.forEach(o => o.pc.close()); this.pcs.clear(); setTimeout(() => this.bus.close(), 300); }
}
function flood(o, from) { const now = Date.now(), m = o.seen = o.seen || new Map(), a = (m.get(from) || []).filter(t => now - t < 10000); a.push(now); m.set(from, a); if (m.size > 2000) m.clear(); return a.length > 8; }

/* ---------- the viewer's side ---------- */
export class Viewer {
  constructor({ room, realtime, pub, direct, on }) { Object.assign(this, { room, pub, direct, on }); this.id = uid(); this.n = 0; this.gone = new Set(); this.bus = makeBus(room, this.id, realtime); }
  async open() {
    this.key = await importPub(this.pub); const b = this.bus;
    b.onCount = n => this.on.count(Math.max(1, n - 1));
    b.on('chat', m => { const from = clean(m && m.id, 20), text = clean(m && m.t, 200); if (!from || !text || this.gone.has(from) || flood(this, from)) return; this.on.chat({ mid: clean(m.mid, 20), name: clean(m.n, 24) || 'Guest', text }); });
    b.on('react', () => this.on.react());
    b.on('host', m => { this.q = (this.q || Promise.resolve()).then(() => this.host(m)).catch(e => console.warn('host', e.message)); });
    await b.open(); if (this.direct) this.join();
  }
  async host(m) {
    const h = await unseal(this.key, m); if (!h || h.r !== this.room || !(h.n > this.n)) return; this.n = h.n; this.heard = Date.now(); const d = h.d || {};
    if (h.k === 'chat') this.on.chat({ mid: d.mid, name: 'Guide', text: clean(d.t, 300), guide: true });
    else if (h.k === 'hide') this.on.hide(d.mid); else if (h.k === 'mute') this.gone.add(d.from);
    else if (h.k === 'poll') this.on.poll(d); else if (h.k === 'end') this.on.end();
    else if (h.k === 'full' && d.to === this.id && d.nonce === this.nonce) { clearTimeout(this.rt); this.on.state('full'); this.rt = setTimeout(() => this.join(), 20000); }
    else if (h.k === 'offer' && d.to === this.id && d.nonce === this.nonce) await this.answer(d.sdp);
    else if (h.k === 'here' && this.direct && !this.pc && !this.rt) this.join();
  }
  join() { if (this.closed) return; clearTimeout(this.rt); this.nonce = uid() + uid(); if (this.pc) { this.pc.close(); this.pc = null; } this.on.state('connecting'); this.bus.send('sig', { to: 'guide', k: 'join', id: this.id, nonce: this.nonce }); this.rt = setTimeout(() => { this.rt = null; this.on.state('waiting'); this.rt = setTimeout(() => this.join(), 4000); }, 9000); }
  async answer(sdp) {
    const pc = this.pc = new RTCPeerConnection(ICE);
    pc.ontrack = e => { if (this.pc === pc && e.streams[0]) this.on.stream(e.streams[0]); };
    pc.onconnectionstatechange = () => { if (this.pc !== pc || this.closed) return; const s = pc.connectionState; if (s === 'connected') { clearTimeout(this.rt); this.rt = null; this.on.state('live'); } else if (s === 'failed') this.join(); else if (s === 'disconnected') { this.on.state('waiting'); clearTimeout(this.rt); this.rt = setTimeout(() => this.join(), 5000); } };
    await pc.setRemoteDescription({ type: 'offer', sdp }); await pc.setLocalDescription(await pc.createAnswer()); await gathered(pc);
    if (this.pc === pc) this.bus.send('sig', { to: 'guide', k: 'answer', id: this.id, sdp: pc.localDescription.sdp });
  }
  chat(name, text) { const now = Date.now(); if (now - (this.ct || 0) < 1500) return null; const t = clean(text, 200); if (!t) return null; this.ct = now; const m = { id: this.id, mid: uid(), n: clean(name, 24) || 'Guest', t }; this.bus.send('chat', m); return { mid: m.mid, name: m.n, text: t, me: true }; }
  react() { const now = Date.now(); if (now - (this.rtm || 0) < 350) return false; this.rtm = now; this.bus.send('react', {}); return true; }
  vote(poll, o) { this.bus.send('vote', { poll, o, id: this.id }); }
  close() { this.closed = true; clearTimeout(this.rt); if (this.pc) this.pc.close(); this.bus.close(); }
}

/* ---------- where the live session is announced ---------- */
export const rehearsing = new URLSearchParams(location.search).has('rehearse');
const LOCAL = 'vtl_rehearsal';
export async function readLive() {
  if (rehearsing) { let l = null; try { l = JSON.parse(localStorage.getItem(LOCAL) || 'null'); } catch (e) {} return { ok: true, live: l, schedule: [], realtime: null }; }
  const r = await fetch('/api/vt-live', { headers: { Accept: 'application/json' } }); if (!r.ok) throw new Error('The live schedule is not answering.'); return r.json();
}
export async function writeLive(action, body) {
  if (rehearsing) { if (action === 'start') { const live = Object.assign({}, body, { room: 'r-' + uid(), startedAt: new Date().toISOString() }); localStorage.setItem(LOCAL, JSON.stringify(live)); return { ok: true, live, realtime: null }; } if (action === 'end') localStorage.removeItem(LOCAL); return { ok: true, live: null, schedule: [] }; }
  let token = ''; try { token = localStorage.getItem('ss_auth_token') || ''; } catch (e) {}
  const r = await fetch('/api/vt-live', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(Object.assign({ action }, body)) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'That did not save. Please try again.'); return j;
}
export async function playHls(video, url) {
  if (video.canPlayType('application/vnd.apple.mpegurl')) { video.src = url; return () => { video.removeAttribute('src'); video.load(); }; }
  if (!window.Hls) await script('/vendor/hls/hls.light.min.js');
  if (!window.Hls.isSupported()) throw new Error('This browser cannot play the stream.');
  const h = new window.Hls({ lowLatencyMode: true }); h.loadSource(url); h.attachMedia(video);
  h.on(window.Hls.Events.ERROR, (e, d) => { if (!d.fatal) return; if (d.type === 'networkError') setTimeout(() => h.startLoad(), 3000); else if (d.type === 'mediaError') h.recoverMediaError(); });
  return () => h.destroy();
}
export const jamaicaTime = d => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Jamaica', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d);
