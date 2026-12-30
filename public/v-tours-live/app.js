import { Engine, PROJECTIONS } from './engine.js';
import { Viewer, readLive, playHls, jamaicaTime, rehearsing } from './live.js';
const $ = id => document.getElementById(id), q = new URLSearchParams(location.search), kiosk = q.has('kiosk');
const el = (t, props = {}, ...kids) => { const n = Object.assign(document.createElement(t), props); kids.flat().forEach(k => k != null && n.append(k)); return n; };
const icon = d => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('class', 'i'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', d); s.append(p); return s; };
const HEART = 'M12 20S4 15 4 9a4 4 0 018-1 4 4 0 018 1c0 6-8 11-8 11z';
let eng, parishes, session = null, viewer = null, stopHls = null, sheet = null, own = null, schedule = [], lastFocus = null, checked = false;
const vid = $('vid');

function toast(t) { document.querySelectorAll('.toast').forEach(n => n.remove()); const n = el('div', { className: 'toast glass', textContent: t }); n.setAttribute('role', 'status'); document.body.append(n); setTimeout(() => n.remove(), 4200); }
const press = (id, on) => $(id).setAttribute('aria-pressed', on ? 'true' : 'false');
function docks() { press('dIsland', eng.mode === 'island' && !sheet); press('dLive', sheet === 'live'); press('dOwn', sheet === 'own'); }

/* ---------- side panel ---------- */
function openSheet(name, title, build) { if (sheet === name) return closeSheet(); if (!sheet) lastFocus = document.activeElement; sheet = name; $('sheet').hidden = false; $('sheet').style.animation = 'none'; void $('sheet').offsetWidth; $('sheet').style.animation = ''; document.body.classList.add('sheeted'); $('sheet').classList.toggle('tall', name === 'live' && !!(session && session.joined)); $('sTitle').textContent = title; $('sBody').replaceChildren(); build($('sBody')); docks(); $('sClose').focus({ preventScroll: true }); }
function closeSheet() { if (!sheet) return; sheet = null; $('sheet').hidden = true; document.body.classList.remove('sheeted'); $('sBody').replaceChildren(); ui = {}; docks(); if (lastFocus && lastFocus.isConnected) lastFocus.focus({ preventScroll: true }); }

/* ---------- parishes ---------- */
function visit(id) { leaveMedia(); eng.showPhoto(id).catch(() => toast('That photo did not load. Please try again.')); }
function onMode(m) {
  document.body.dataset.mode = m.mode; const p = m.mode === 'photo' && parishes.find(x => x.id === m.id);
  $('card').hidden = !p; if (p) { $('cName').textContent = p.name; $('cPlace').textContent = p.place; $('cText').textContent = p.summary; $('cGem').textContent = 'Hidden gem: ' + p.gem; }
  document.querySelectorAll('#strip button').forEach(b => { const on = b.dataset.id === m.id; b.setAttribute('aria-pressed', on); if (on) b.scrollIntoView({ block: 'nearest', inline: 'center' }); });
  $('strip').hidden = m.mode === 'media'; docks();
}
function leaveMedia() { if (own) { vid.pause(); vid.removeAttribute('src'); vid.load(); URL.revokeObjectURL(own.url); own = null; } if (session && session.joined) leaveLive(); }
function goIsland() { leaveMedia(); closeSheet(); eng.showIsland(); }
async function postcard() {
  const p = parishes.find(x => x.id === eng.current); const blob = await eng.postcard(p ? p.name + ', Jamaica' : 'Jamaica', p ? p.place + ' | V-Tours Live' : 'V-Tours Live', $('logo')); if (!blob) return toast('The postcard could not be made.');
  const f = new File([blob], 'jamaica-postcard.jpg', { type: 'image/jpeg' });
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = el('a', { href: URL.createObjectURL(blob), download: f.name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast('Postcard saved.');
}

/* ---------- your own 360 ---------- */
function ownSheet(b) {
  const input = el('input', { type: 'file', accept: 'image/*,video/*,.jpg,.jpeg,.png,.webp,.mp4,.mov,.webm', className: 'sr' });
  const drop = el('label', { className: 'drop' }, input, el('b', { textContent: 'Choose a photo or video' }), el('span', { textContent: 'It opens on this device only. Nothing is uploaded.' }));
  const sel = el('select', { className: 'field', id: 'proj', disabled: !own }, PROJECTIONS.map(([v, l]) => el('option', { value: v, textContent: l }))); if (own) sel.value = own.proj;
  sel.onchange = () => { if (own) { own.proj = sel.value; eng.showMedia(own.source, own.proj, own.name); } };
  input.onchange = () => { if (input.files[0]) openFile(input.files[0], sel); };
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); }; drop.ondragleave = () => drop.classList.remove('over'); drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) openFile(e.dataTransfer.files[0], sel); };
  b.append(el('div', { className: 'body' }, el('p', { textContent: 'Step inside footage from a DJI Osmo 360, an Insta360, a drone, smart glasses or a phone.' }), drop,
    el('label', { className: 'lab', htmlFor: 'proj', textContent: 'How it was filmed' }), sel,
    el('h3', { textContent: 'From a 360 camera' }), el('p', { textContent: 'Export it first from DJI Mimo, DJI Studio or the Insta360 app as a 360 (2:1) JPG or MP4. The camera’s own raw file (.osv or .insv) will not open in a browser.' }),
    el('p', { className: 'fine' }, el('button', { className: 'btn alt', textContent: 'Cameras and headsets', onclick: () => openSheet('gear', 'Cameras and headsets', gearSheet) }))));
}
async function openFile(file, sel) {
  if (/\.(osv|insv|insp|dng|heic|heif)$/i.test(file.name)) return toast('Please export that file as a JPG or MP4 first.');
  const url = URL.createObjectURL(file), isVid = file.type.startsWith('video') || /\.(mp4|mov|webm)$/i.test(file.name);
  try {
    let source; leaveMedia();
    if (isVid) { vid.muted = false; vid.loop = true; vid.srcObject = null; vid.src = url; await new Promise((r, j) => { vid.onloadeddata = r; vid.onerror = () => j(new Error()); setTimeout(() => j(new Error()), 20000); }); await vid.play().catch(() => { vid.muted = true; return vid.play(); }); source = vid; }
    else { source = new Image(); source.src = url; await source.decode(); }
    const a = (source.videoWidth || source.naturalWidth) / (source.videoHeight || source.naturalHeight), proj = Math.abs(a - 2) < .04 ? '360' : 'flat';
    own = { url, source, proj, name: file.name }; if (sel) { sel.disabled = false; sel.value = proj; } eng.showMedia(source, proj, ''); if (innerWidth < 761) closeSheet();
  } catch (e) { URL.revokeObjectURL(url); toast('This browser could not open that file. Try a JPG or an H.264 MP4.'); }
  finally { vid.onerror = vid.onloadeddata = null; }
}
const GEAR = [
  ['Watch', [
    ['Phone or laptop', 'Ready', 'Any current browser. On a phone, tap Move and turn around to look around.'],
    ['Meta Quest', 'Ready', 'Open this page in the Quest browser and choose Headset. Point and pull the trigger, or pinch.'],
    ['Apple Vision Pro', 'Ready', 'Open this page in Safari and choose Headset. Look at a parish and pinch. Needs visionOS 2 or later.']]],
  ['Film and go live', [
    ['Phone', 'Ready', 'A guide goes live from the browser in the Guide Studio. No app needed.'],
    ['Insta360 with webcam mode', 'Ready', 'Connect by USB, choose the 360 webcam view, and the Guide Studio sends true live 360.'],
    ['DJI Osmo 360', '360 footage', 'Exported 360 photos and video open in Your 360. DJI lists its live mode as single lens, so live shows as a flat screen.'],
    ['DJI drones, Action and Pocket', 'Through Twitch', 'Stream from the DJI app to your Twitch channel, then choose Twitch in the Guide Studio.'],
    ['Ray-Ban Meta glasses', 'Footage', 'Recordings open in Your 360 as a flat screen. Live from the glasses needs a companion app, which is not built yet.']]]
];
function gearSheet(b) { b.append(el('div', { className: 'body' }, GEAR.map(([h, list]) => [el('h3', { textContent: h }), ...list.map(([n, s, t]) => el('div', { className: 'gear' }, el('strong', {}, n, el('em', { className: s === 'Ready' ? 'ok' : '', textContent: s })), el('p', { textContent: t })))]).flat())); }

/* ---------- live ---------- */
let ui = {}, log = [], poll = null, voted = {}, viewers = null, state = '';
function liveSheet(b) {
  ui = {}; const L = session;
  if (!L) {
    const list = schedule.map(s => { const d = new Date(s.at); return el('div', { className: 'walk' }, el('strong', { textContent: s.title }), el('span', { textContent: [jamaicaTime(d) + ' Jamaica time', (parishes.find(p => p.id === s.parish) || {}).name, s.guide].filter(Boolean).join(' · ') }), el('button', { className: 'btn alt', textContent: 'Add to calendar', onclick: () => ics(s) })); });
    b.append(el('div', { className: 'body' }, el('p', { textContent: 'No guide is live right now.' }), schedule.length ? [el('h3', { textContent: 'Coming up' }), ...list] : el('p', { textContent: 'When a guide goes live, this button shows a red dot and you can join from here.' }),
      el('h3', { textContent: 'What happens in a live walk' }), el('p', { textContent: 'You see what the guide sees. Ask questions in the chat, and vote on where the walk goes next.' }),
      el('p', { className: 'fine' }, el('button', { className: 'btn alt', textContent: 'Cameras and headsets', onclick: () => openSheet('gear', 'Cameras and headsets', gearSheet) })))); return;
  }
  ui.count = el('span'); ui.state = el('span', { role: 'status' });
  b.append(el('div', { className: 'meta' }, el('span', { className: 'live-tag', textContent: rehearsing ? 'REHEARSAL' : 'LIVE' }), el('span', { textContent: [L.guide, (parishes.find(p => p.id === L.parish) || {}).name].filter(Boolean).join(' · ') }), ui.count, ui.state));
  if (!L.joined) { b.append(el('div', { className: 'body' }, el('p', { textContent: L.title }), el('p', { className: 'fine' }, el('button', { className: 'btn main', textContent: 'Join the walk', onclick: joinLive })))); return; }
  ui.poll = el('div'); ui.chat = el('div', { className: 'chat', role: 'log', ariaLabel: 'Live chat' }); ui.input = el('input', { className: 'field', maxLength: 200, placeholder: 'Ask the guide', autocomplete: 'off' }); ui.input.setAttribute('aria-label', 'Your message');
  const form = el('form', { className: 'say' }, ui.input, el('button', { className: 'sq', type: 'submit', ariaLabel: 'Send' }, icon('M4 12l16-7-6 15-3-6z')), el('button', { className: 'sq', type: 'button', ariaLabel: 'Big up the guide', title: 'Big up the guide', onclick: () => { if (viewer && viewer.react()) heart(); } }, icon(HEART)));
  form.onsubmit = e => { e.preventDefault(); const t = ui.input.value.trim(); if (!t || !viewer) return; let n = sessionStorage.getItem('vtl_name'); if (n === null) { n = (prompt('What name should the chat show?') || 'Guest').slice(0, 24); sessionStorage.setItem('vtl_name', n); } const m = viewer.chat(n, t); if (m) { ui.input.value = ''; addMsg(m); } else toast('One moment before the next message.'); };
  if (!L.chatOff) b.append(ui.poll, ui.chat, form); else b.append(el('div', { className: 'body' }, el('p', { textContent: 'Chat is on the guide’s Twitch channel for this walk.' })));
  log.forEach(drawMsg); drawPoll(); drawMeta();
}
function drawMeta() { if (!ui.count) return; ui.count.textContent = viewers ? viewers + ' watching' : ''; ui.state.textContent = state; }
function addMsg(m) { log.push(m); if (log.length > 120) log.shift(); drawMsg(m); }
function drawMsg(m) { if (!ui.chat) return; const near = ui.chat.scrollHeight - ui.chat.scrollTop - ui.chat.clientHeight < 80; const n = el('div', { className: 'msg' + (m.guide ? ' guide' : m.note ? ' note' : '') }, m.note ? null : el('b', { textContent: m.name }), m.text); n.dataset.mid = m.mid || ''; ui.chat.append(n); while (ui.chat.children.length > 120) ui.chat.firstChild.remove(); if (near) ui.chat.scrollTop = 1e9; }
function drawPoll() {
  if (!ui.poll) return; const p = poll; if (!p) { ui.poll.replaceChildren(); return; } const total = p.counts.reduce((a, b) => a + b, 0), mine = voted[p.id], best = Math.max(...p.counts), focus = ui.poll.contains(document.activeElement) ? document.activeElement.dataset.o : null;
  ui.poll.replaceChildren(el('div', { className: 'poll' }, el('strong', { textContent: p.q }), p.options.map((o, i) => { const bar = el('i'); bar.style.transform = `scaleX(${total ? p.counts[i] / total : 0})`; const x = el('button', { className: 'opt', disabled: p.done || mine != null, onclick: () => { voted[p.id] = i; viewer.vote(p.id, i); drawPoll(); } }, bar, el('span', { textContent: o + (p.done && total && p.counts[i] === best ? ' (chosen)' : '') }), el('span', { textContent: total ? Math.round(p.counts[i] / total * 100) + '%' : '' })); x.dataset.o = i; x.setAttribute('aria-pressed', mine === i); return x; })));
  if (focus != null) { const f = ui.poll.querySelector(`[data-o="${focus}"]`); if (f) f.focus(); }
}
function heart() { if ($('hearts').childElementCount > 24) return; const h = icon(HEART); h.style.setProperty('--x', (Math.random() * 80 - 60) + 'px'); $('hearts').append(h); setTimeout(() => h.remove(), 2400); }
async function joinLive() {
  if (own) leaveMedia(); const L = session; if (!L || L.joined) return; L.joined = true; log = []; poll = null; voted = {}; viewers = null; state = 'Connecting';
  sheet = null; openSheet('live', L.title, liveSheet); vid.muted = false; vid.loop = false;
  const show = () => { if (session === L && L.joined) eng.showMedia(vid, L.projection || 'flat', L.title); };
  if (L.source === 'twitch') { $('twitch').replaceChildren(el('iframe', { src: `https://player.twitch.tv/?channel=${encodeURIComponent(L.twitch)}&parent=${encodeURIComponent(location.hostname)}`, allow: 'autoplay; fullscreen', allowFullscreen: true, title: 'Live video from Twitch' })); $('twitch').hidden = false; state = ''; document.body.dataset.mode = 'media'; }
  if (L.source === 'hls') { vid.onloadeddata = () => { state = ''; drawMeta(); show(); }; try { const stop = await playHls(vid, L.hls); if (!L.joined) return stop(); stopHls = stop; vid.play().catch(needTap); } catch (e) { state = e.message; drawMeta(); } }
  if (L.pub && (rehearsing || realtime)) {
    viewer = new Viewer({ room: L.room, realtime, pub: L.pub, direct: L.source === 'camera', on: {
      count: n => { viewers = n; drawMeta(); }, chat: addMsg, react: heart, poll: p => { const fresh = !poll || poll.id !== p.id; poll = p; drawPoll(); if (fresh && sheet !== 'live') toast('Vote now: ' + p.q); if (p.done) setTimeout(() => { if (poll === p) { poll = null; drawPoll(); } }, 9000); },
      hide: mid => { log = log.filter(m => m.mid !== mid); if (ui.chat) ui.chat.querySelectorAll('.msg').forEach(n => { if (mid && n.dataset.mid === mid) n.remove(); }); },
      state: s => { state = { connecting: 'Connecting', waiting: 'Waiting for the guide', full: 'This walk is full. We will keep trying.', live: '' }[s]; drawMeta(); },
      stream: st => { vid.srcObject = st; vid.onloadeddata = show; vid.play().catch(needTap); }, end: () => { toast('The walk has ended. Thanks for coming along.'); endLive(); } } });
    try { await viewer.open(); } catch (e) { state = e.message; drawMeta(); }
  } else { L.chatOff = true; const s = sheet; if (s === 'live') { sheet = null; openSheet('live', L.title, liveSheet); } }
}
function needTap() { vid.muted = true; vid.play().catch(() => {}); addMsg({ note: true, text: 'Sound is off.' }); const b = el('button', { className: 'btn main', textContent: 'Turn sound on', onclick: () => { vid.muted = false; vid.play(); b.remove(); } }); if (ui.poll) ui.poll.before(el('div', { className: 'meta' }, b)); }
function leaveLive() { if (!session) return; session.joined = false; if (viewer) { viewer.close(); viewer = null; } if (stopHls) { stopHls(); stopHls = null; } vid.onloadeddata = null; vid.srcObject = null; vid.removeAttribute('src'); vid.load(); $('twitch').hidden = true; $('twitch').replaceChildren(); }
function endLive() { const was = session && session.joined; leaveLive(); session = null; $('liveDot').hidden = true; eng.setLive(null); if (sheet === 'live') closeSheet(); if (was) eng.showIsland(); }
let realtime = null;
async function check() {
  if (document.hidden) return; let d; try { d = await readLive(); } catch (e) { return; } realtime = d.realtime || null; const list = JSON.stringify(d.schedule || []), changed = list !== JSON.stringify(schedule); schedule = d.schedule || [];
  if (d.live && (!session || session.room !== d.live.room)) { if (session) endLive(); session = d.live; $('liveDot').hidden = false; eng.setLive(session.parish); if (sheet === 'live') { sheet = null; openSheet('live', session.title, liveSheet); } else if (checked) toast(session.guide ? session.guide + ' is live now.' : 'A guide is live now.'); if (q.has('join')) toast('Tap Live to join.'); }
  else if (!d.live && session) endLive(); else if (changed && sheet === 'live' && !session) { sheet = null; openSheet('live', 'Live walks', liveSheet); } checked = true;
}
function ics(s) { const f = d => new Date(d).toISOString().replace(/[-:]|\.\d+/g, ''), e = t => String(t || '').replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, ' '); const t = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Sight Seers//V-Tours Live//EN', 'BEGIN:VEVENT', 'UID:' + s.id + '@v-tours-live', 'DTSTAMP:' + f(Date.now()), 'DTSTART:' + f(s.at), 'DTEND:' + f(+new Date(s.at) + 45 * 6e4), 'SUMMARY:' + e('V-Tours Live: ' + s.title), 'URL:' + location.origin + '/v-tours-live/', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n'); const a = el('a', { href: URL.createObjectURL(new Blob([t], { type: 'text/calendar' })), download: 'v-tours-live.ics' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }

/* ---------- kiosk: a screen in an airport, an embassy or a trade show runs itself ---------- */
async function startKiosk() {
  document.body.classList.add('kiosk'); let i = -1, t; const gap = Math.max(4, Math.min(60, +q.get('every') || 12)) * 1000;
  const next = () => { i = (i + 1) % (parishes.length + 1); (i === parishes.length ? Promise.resolve(eng.showIsland()) : eng.showPhoto(parishes[i].id)).catch(() => {}); t = setTimeout(next, gap); };
  eng.on('touch', () => { clearTimeout(t); t = setTimeout(next, 45000); }); eng.on('pick', id => { i = parishes.findIndex(p => p.id === id); }); t = setTimeout(next, gap);
  try { if (navigator.wakeLock) { const w = () => document.hidden || navigator.wakeLock.request('screen').catch(() => {}); w(); document.addEventListener('visibilitychange', w); } } catch (e) {}
  const s = el('script', { src: '/vendor/qrcode.js' }); s.onload = () => { try { const qr = window.qrcode(0, 'M'); qr.addData(location.origin + '/v-tours-live/'); qr.make(); const box = el('div'); box.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); document.body.append(el('div', { className: 'qr glass' }, box, 'Take Jamaica with you')); } catch (e) { console.warn('qr', e.message); } }; document.head.append(s);
}

async function boot() {
  let data; try { data = await (await fetch('/v-tours-live/parishes.json')).json(); await Promise.race([document.fonts.load('800 46px Raleway'), new Promise(r => setTimeout(r, 1500))]); } catch (e) { if (!data) { $('loadText').textContent = 'The island did not load. Please refresh the page.'; return; } }
  parishes = data.parishes; const reduced = matchMedia('(prefers-reduced-motion:reduce)').matches;
  try { eng = new Engine($('c'), data, { reduced }); } catch (e) { console.error(e); $('loadText').textContent = 'This device cannot show 3D. Please try a newer phone or browser.'; return; }
  window.vtl = eng;
  parishes.forEach(p => { const b = el('button', { textContent: p.name, onclick: () => visit(p.id) }); b.dataset.id = p.id; b.setAttribute('aria-pressed', 'false'); b.onfocus = b.onmouseenter = () => { if (eng.mode === 'island') eng.setHover(p.id); }; b.onmouseleave = b.onblur = () => eng.setHover(null); $('strip').append(b); });
  eng.on('pick', visit); eng.on('mode', onMode); eng.on('leave', goIsland);
  $('dIsland').onclick = goIsland; $('dLive').onclick = () => openSheet('live', session ? session.title : 'Live walks', liveSheet); $('dOwn').onclick = () => openSheet('own', 'Your 360', ownSheet); $('sClose').onclick = closeSheet;
  $('prev').onclick = () => eng.step(-1).catch(() => {}); $('next').onclick = () => eng.step(1).catch(() => {}); $('post').onclick = postcard;
  $('dVR').onclick = async () => { if (await eng.xrSupported()) { try { if (session && session.joined && session.source === 'twitch') return toast('Twitch video cannot play inside a headset view.'); await eng.enterVR(); } catch (e) { toast('No headset answered. Put it on, then try again.'); } } else openSheet('gear', 'Cameras and headsets', gearSheet); };
  const touch = matchMedia('(pointer:coarse)').matches && 'DeviceOrientationEvent' in window; $('dMove').hidden = !touch;
  $('dMove').onclick = async () => { const on = !eng.gyro, ok = await eng.setGyro(on); press('dMove', ok); if (on && !ok) return toast('Motion is turned off on this phone.'); if (ok && eng.mode === 'island') toast('Pick a parish, then turn around to look.'); };
  addEventListener('keydown', e => { if (e.key !== 'Escape') return; if (sheet) closeSheet(); else if (eng.mode !== 'island') goIsland(); });
  addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); if (!e.target.closest('.drop') && e.dataTransfer.files[0]) openFile(e.dataTransfer.files[0]); });
  const tick = () => { $('clock').textContent = 'Jamaica ' + new Intl.DateTimeFormat('en-US', { timeZone: 'America/Jamaica', hour: 'numeric', minute: '2-digit' }).format(new Date()); }; tick(); setInterval(tick, 10000);
  document.body.dataset.ready = '1'; $('load').classList.add('off'); setTimeout(() => $('load').remove(), 900);
  if (kiosk) return startKiosk();
  const start = q.get('parish'); if (start && parishes.some(p => p.id === start)) visit(start);
  check(); setInterval(check, rehearsing ? 2000 : 30000); document.addEventListener('visibilitychange', check);
}
boot();
