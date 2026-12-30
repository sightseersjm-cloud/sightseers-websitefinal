import { Host, makeKeys, readLive, writeLive, jamaicaTime, rehearsing } from '../live.js';
import { PROJECTIONS } from '../engine.js';
const $ = id => document.getElementById(id);
const el = (t, props = {}, ...kids) => { const n = Object.assign(document.createElement(t), props); kids.flat().forEach(k => k != null && n.append(k)); return n; };
let src = 'camera', stream = null, host = null, live = null, parishes = [], realtime = null;
const fail = t => { $('err').textContent = t; $('err').hidden = !t; };
let user = null; try { user = JSON.parse(localStorage.getItem('ss_current_user') || 'null'); } catch (e) {}

document.querySelectorAll('.seg button').forEach(b => { b.onclick = () => { src = b.dataset.src; document.querySelectorAll('.seg button').forEach(x => x.setAttribute('aria-pressed', x === b)); $('fCamera').hidden = src !== 'camera'; $('fTwitch').hidden = src !== 'twitch'; $('fHls').hidden = src !== 'hls'; $('fProj').hidden = src === 'twitch'; if (src !== 'camera') stopCam(); fail(''); }; });
PROJECTIONS.forEach(([v, l]) => $('proj').append(el('option', { value: v, textContent: v === '360' ? '360 (a 2:1 picture from a 360 webcam)' : l })));

function stopCam() { if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; $('pv').srcObject = null; $('pv').hidden = true; $('camPick').hidden = true; $('camOn').hidden = false; }
async function camera(cam, mic) {
  fail(''); if (!navigator.mediaDevices) return fail('This browser cannot reach the camera. Please open the page on a secure (https) address.');
  const want = { video: Object.assign({ width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30, max: 30 } }, cam ? { deviceId: { exact: cam } } : { facingMode: { ideal: 'environment' } }), audio: mic === 'none' ? false : Object.assign({ echoCancellation: true, noiseSuppression: true }, mic ? { deviceId: { exact: mic } } : {}) };
  let next; if (stream) stream.getTracks().forEach(t => t.stop());
  try { next = await navigator.mediaDevices.getUserMedia(want); } catch (e) { stopCam(); return fail(e.name === 'NotAllowedError' ? 'The camera is blocked. Allow the camera and microphone for this site in your browser, then try again.' : e.name === 'NotFoundError' ? 'No camera was found on this device.' : 'The camera did not start. Close any other app that is using it, then try again.'); }
  stream = next; $('pv').srcObject = stream; $('pv').hidden = false; $('camOn').hidden = true; $('camPick').hidden = false;
  const list = await navigator.mediaDevices.enumerateDevices(), set = (id, kind, name) => { const cur = (stream.getTracks().find(t => t.kind === (kind === 'videoinput' ? 'video' : 'audio')) || { getSettings: () => ({}) }).getSettings().deviceId; $(id).replaceChildren(...list.filter(d => d.kind === kind).map((d, i) => el('option', { value: d.deviceId, textContent: d.label || name + ' ' + (i + 1), selected: d.deviceId === cur }))); };
  set('camSel', 'videoinput', 'Camera'); set('micSel', 'audioinput', 'Microphone'); $('micSel').append(el('option', { value: 'none', textContent: 'No sound', selected: mic === 'none' }));
  $('pv').onloadedmetadata = () => { if (Math.abs($('pv').videoWidth / $('pv').videoHeight - 2) < .04) $('proj').value = '360'; };
  stream.getVideoTracks()[0].onended = () => { if (host) { $('share').textContent = 'The camera was disconnected. End the walk, reconnect it and go live again.'; } else stopCam(); };
}
$('camOn').onclick = () => camera(); $('camSel').onchange = () => camera($('camSel').value, $('micSel').value); $('micSel').onchange = () => camera($('camSel').value, $('micSel').value);

$('go').onclick = async () => {
  fail(''); const b = { source: src, title: $('title').value.trim(), guide: $('guide').value.trim(), parish: $('parish').value, projection: src === 'twitch' ? 'flat' : $('proj').value };
  if (!b.title) { $('title').focus(); return fail('Give the walk a name.'); }
  if (src === 'camera' && !stream) return fail('Turn on the camera first.');
  if (src === 'twitch') { b.twitch = $('twitch').value.trim().replace(/^.*twitch\.tv\//i, '').replace(/[/?].*$/, ''); if (!/^\w{3,25}$/.test(b.twitch)) return fail('That does not look like a Twitch channel name.'); }
  if (src === 'hls') { b.hls = $('hls').value.trim(); if (!/^https:\/\/\S+\.m3u8(\?\S*)?$/i.test(b.hls)) return fail('The stream address should start with https:// and end in .m3u8.'); }
  $('go').disabled = true; $('go').textContent = 'Starting';
  try {
    if (src === 'camera' && !rehearsing && !realtime) throw new Error('The live channel is not set up yet, so camera walks cannot start. Twitch walks can.');
    const keys = await makeKeys(); b.pub = keys.pub; const r = await writeLive('start', b); live = r.live; realtime = r.realtime || realtime;
    if (rehearsing || realtime) { host = new Host({ room: live.room, realtime: rehearsing ? null : realtime, keys, stream: src === 'camera' ? stream : null, on: { count: n => { $('count').textContent = n + ' watching'; }, peers: () => {}, chat: addMsg, react: heart, poll: drawPoll } }); try { await host.open(); } catch (e) { host = null; if (src === 'camera') throw e; $('share').textContent = e.message; } }
    onAir(true);
  } catch (e) { if (live) { await writeLive('end', { room: live.room }).catch(() => {}); live = null; } fail(e.message); }
  $('go').disabled = false; $('go').textContent = rehearsing ? 'Start the rehearsal' : 'Go live';
};
function onAir(on) {
  $('setup').hidden = on; $('onair').hidden = !on; $('chatPane').hidden = !on || !host; $('planPane').hidden = on || rehearsing; $('ask').hidden = !host; if (!on) return;
  $('tag').textContent = rehearsing ? 'REHEARSAL' : 'LIVE'; $('chat').replaceChildren(); $('poll').replaceChildren(); $('pv2').hidden = src !== 'camera'; $('pv2').srcObject = src === 'camera' ? stream : null;
  const url = location.origin + '/live-360' + (rehearsing ? '?rehearse=1' : ''); $('share').replaceChildren(rehearsing ? 'Open the viewer in another tab of this browser: ' : 'Viewers join at ', el('a', { href: url, target: '_blank', rel: 'noopener', textContent: url })); if (!on) return;
  if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {});
}
async function end() { const l = live, h = host; if (!l) return; live = host = null; $('end').disabled = true; if (h) await h.close(); try { await writeLive('end', { room: l.room }); } catch (e) { fail(e.message); } $('end').disabled = false; stopCam(); onAir(false); refresh(); }
$('end').onclick = end;
addEventListener('pagehide', () => { if (live) writeLive('end', { room: live.room }).catch(() => {}); });
addEventListener('beforeunload', e => { if (live) e.preventDefault(); });

function addMsg(m) { const c = $('chat'), near = c.scrollHeight - c.scrollTop - c.clientHeight < 80, n = el('div', { className: 'msg' + (m.guide ? ' guide' : '') }); if (!m.guide) n.append(el('span', { className: 'tools' }, el('button', { type: 'button', textContent: 'Remove', onclick: () => { host.hide(m.mid); n.remove(); } }), el('button', { type: 'button', textContent: 'Mute', title: 'Remove and stop this person from chatting', onclick: () => { host.hide(m.mid); host.mute(m.from); n.remove(); } }))); n.append(el('b', { textContent: m.name }), m.text); c.append(n); while (c.children.length > 200) c.firstChild.remove(); if (near) c.scrollTop = 1e9; }
$('say').onsubmit = e => { e.preventDefault(); const t = host && host.chat($('msg').value); if (t) { addMsg({ guide: true, name: 'You', text: t }); $('msg').value = ''; } };
$('ask').onsubmit = e => { e.preventDefault(); const o = [$('o1').value.trim(), $('o2').value.trim()]; if (!host || !o[0] || !o[1]) return; host.ask($('q').value.trim() || 'Where should we go next?', o, 30); $('askGo').disabled = true; };
function drawPoll(p) { const total = p.counts.reduce((a, b) => a + b, 0); $('poll').replaceChildren(el('div', { className: 'poll', style: 'margin:0' }, el('strong', { textContent: p.q + (p.done ? ' Vote closed.' : '') }), p.options.map((o, i) => { const bar = el('i'); bar.style.transform = `scaleX(${total ? p.counts[i] / total : 0})`; return el('div', { className: 'opt' }, bar, el('span', { textContent: o }), el('span', { textContent: String(p.counts[i]) })); }))); if (p.done) $('askGo').disabled = false; }
function heart() { if ($('hearts').childElementCount > 24) return; const h = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); h.setAttribute('viewBox', '0 0 24 24'); h.innerHTML = '<path d="M12 20S4 15 4 9a4 4 0 018-1 4 4 0 018 1c0 6-8 11-8 11z"/>'; h.style.setProperty('--x', (Math.random() * 80 - 60) + 'px'); $('hearts').append(h); setTimeout(() => h.remove(), 2400); }

/* the schedule is kept in Jamaica time (UTC-5 all year) */
$('addPlan').onsubmit = async e => { e.preventDefault(); try { const at = new Date($('pw').value + ':00-05:00'); if (isNaN(at)) throw new Error('Please choose a date and time.'); plan((await writeLive('schedule-add', { title: $('pt').value.trim(), at: at.toISOString(), parish: $('pp').value, guide: $('guide').value.trim() })).schedule); $('pt').value = ''; } catch (x) { planErr(x.message); } };
const planErr = t => { $('plan').prepend(el('div', { className: 'err', role: 'alert', textContent: t })); };
function plan(list) { $('plan').replaceChildren(...(list && list.length ? list.map(s => el('div', { className: 'walk' }, el('strong', { textContent: s.title }), el('span', { textContent: jamaicaTime(new Date(s.at)) + ' · ' + ((parishes.find(p => p.id === s.parish) || {}).name || '') }), el('button', { className: 'btn alt', textContent: 'Remove', onclick: async () => { try { plan((await writeLive('schedule-remove', { id: s.id })).schedule); } catch (x) { planErr(x.message); } } }))) : [el('p', { className: 'fine', textContent: 'Nothing planned yet.' })])); }
async function refresh() {
  if (rehearsing) return; try { const d = await readLive(); realtime = d.realtime; plan(d.schedule); if (d.live && !live) { fail(''); $('err').replaceChildren('"' + d.live.title + '" is still marked as live. ', el('button', { className: 'btn stop', textContent: 'End it', onclick: async () => { try { await writeLive('end', { room: d.live.room }); fail(''); } catch (x) { fail(x.message); } } })); $('err').hidden = false; } } catch (e) { plan([]); }
}
(async () => {
  try { parishes = (await (await fetch('/v-tours-live/parishes.json')).json()).parishes; } catch (e) { return fail('The page did not load fully. Please refresh.'); }
  ['parish', 'pp'].forEach(id => $(id).append(...parishes.map(p => el('option', { value: p.id, textContent: p.name })))); if (user && user.name) $('guide').value = user.name;
  if (rehearsing) { $('lead').textContent = 'Rehearsal. Nothing is published: only this browser can see it. Start here, then open the viewer in a second tab.'; $('planPane').hidden = true; $('go').textContent = 'Start the rehearsal'; $('reh').textContent = 'Leave rehearsal'; $('reh').href = './'; }
  else { let t = ''; try { t = localStorage.getItem('ss_auth_token'); } catch (e) {} if (!t) { $('go').disabled = true; $('go').textContent = 'Sign in to go live'; $('planPane').hidden = true; $('lead').textContent = 'Sign in to your Sight Seers team account first, then come back to this page. You can rehearse without signing in.'; } }
  refresh();
})();

/* camera walks are rehearsal-only for now, so a real walk starts from Twitch or a stream address */
if (new URLSearchParams(location.search).get('rehearse') !== '1') { const cam = document.querySelector('.seg button[data-src="camera"]'); cam.hidden = true; document.querySelector('.seg button[data-src="twitch"]').click(); }
