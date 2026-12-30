/* The V-Tours window: a large view of a real place in Jamaica with dark glass controls floating on it.
   Nothing 3D is downloaded until the V-Tours page is actually open. */
const host = document.getElementById('vt-window');
const page = document.getElementById('p-vtours');
if (host && page) {
  const open = () => page.classList.contains('on');
  if (open()) start(); else { const mo = new MutationObserver(() => { if (open()) { mo.disconnect(); start(); } }); mo.observe(page, { attributes: true, attributeFilter: ['class'] }); }
}

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const icon = id => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('class', 'vw-i'); s.setAttribute('aria-hidden', 'true'); const u = document.createElementNS(s.namespaceURI, 'use'); u.setAttribute('href', '/v-tours-live/icons.svg#' + id); s.append(u); return s; };
const button = (cls, label, ic, fn) => { const b = el('button', cls); b.type = 'button'; if (ic) b.append(icon(ic)); if (label) b.append(el('span', '', label)); b.onclick = fn; return b; };

async function start() {
  if (!document.querySelector('link[data-vw]')) { const l = el('link'); l.rel = 'stylesheet'; l.href = '/v-tours-live/window.css'; l.dataset.vw = 1; document.head.append(l); await new Promise(r => { l.onload = l.onerror = r; }); }
  let data, mod, live;
  try { [data, mod, live] = await Promise.all([fetch('/v-tours-live/parishes.json').then(r => r.json()), import('./engine.js'), import('./live.js')]); }
  catch (e) { host.textContent = 'The view did not load. Please refresh the page.'; return; }

  const stage = el('div', 'vw-stage'), canvas = el('canvas'); canvas.tabIndex = 0; canvas.setAttribute('aria-label', 'View of the place. Drag, or use the arrow keys, to look around.'); stage.append(canvas);
  let eng; try { eng = new mod.Engine(canvas, data, { reduced: matchMedia('(prefers-reduced-motion: reduce)').matches }); } catch (e) { host.textContent = 'This device cannot show the 3D view. Please try a newer phone or browser.'; return; }

  /* top bar */
  const bar = el('div', 'vw-bar'), clock = el('span', 'vw-clock');
  const tick = () => { clock.textContent = 'Jamaica ' + new Intl.DateTimeFormat('en-US', { timeZone: 'America/Jamaica', hour: 'numeric', minute: '2-digit' }).format(new Date()); }; tick(); setInterval(tick, 15000);
  const file = el('input'); file.type = 'file'; file.accept = 'image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime'; file.hidden = true;
  const vr = button('vw-btn', 'Headset', 'vr-cardboard', async () => { if (!await eng.xrSupported()) return say('Open this page in the browser of a Meta Quest or Apple Vision Pro to step inside.'); try { await eng.enterVR(); } catch (e) { say('The headset view did not start. Please try again.'); } });
  const full = button('vw-btn vw-ic', '', 'expand', () => { if (document.fullscreenElement) document.exitFullscreen(); else if (stage.requestFullscreen) stage.requestFullscreen(); }); full.setAttribute('aria-label', 'Full screen');
  const go = node => node.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
  const guideLink = (cls) => { const a = el('a', cls); a.href = '/v-tours-live/studio/'; a.append(icon('user-tie'), el('span', '', 'Guide Portal')); return a; };
  const widgets = el('div', 'vw-widgets'), status = el('span', '', 'Checking'), w1 = el('div', 'vw-widget'), w2 = el('div', 'vw-widget'), lamp = el('i', 'vw-dot');
  w1.append(clock); w2.append(lamp, status); widgets.append(w1, w2);
  const tabs = el('div', 'vw-tabs'), here = el('span', 'vw-tab on'); here.append(icon('compass'), el('span', '', 'Explorer Dashboard')); tabs.append(here, guideLink('vw-tab'));
  bar.append(el('strong', 'vw-logo', 'V-Tours'), el('span', 'vw-portal', 'Explorer Portal'), full);

  /* what you are looking at */
  const info = el('div', 'vw-glass vw-info'), name = el('h3'), where = el('p'), book = el('a', 'vw-btn vw-go', 'See tours'); book.href = '/tours';
  const arrows = el('div', 'vw-row'); const prev = button('vw-btn vw-ic', '', 'chevron-left', () => { if (!joined) eng.step(-1); }), next = button('vw-btn vw-ic', '', 'chevron-right', () => { if (!joined) eng.step(1); }); prev.setAttribute('aria-label', 'Previous place'); next.setAttribute('aria-label', 'Next place');
  arrows.append(book, prev, next); info.append(where, name, arrows);

  /* live panel: only what is really happening */
  const side = el('aside', 'vw-glass vw-side');
  const note = el('p', 'vw-note'); note.setAttribute('role', 'status'); let timer;
  function say(t) { note.textContent = t; clearTimeout(timer); timer = setTimeout(() => { note.textContent = ''; }, 7000); }
  let ended = null, joined = null, viewer = null, stopHls = null, frame = null, last = 'portland';
  async function paint() {
    if (joined) { let now = null; try { now = (await live.readLive()).live; } catch (e) { return; } if (!joined || (now && now.room === joined)) return; leave(); }
    let d = { live: null, schedule: [] }; try { d = await live.readLive(); } catch (e) {}
    if (d.live && d.live.room === ended) d.live = null;
    status.textContent = d.live ? 'Live now' : 'No live walk right now'; lamp.className = d.live ? 'vw-dot on' : 'vw-dot';
    side.replaceChildren(); const head = el('h4'), dot = el('i', d.live ? 'vw-dot on' : 'vw-dot'); head.append(dot, d.live ? 'Live now' : 'Live walks'); side.append(head);
    if (d.live) { side.append(el('p', 'vw-strong', d.live.title), el('p', '', d.live.guide ? 'With ' + d.live.guide : '')); side.append(button('vw-btn vw-go', 'Join the walk', 'video', () => join(d.live, d.realtime))); }
    else if (d.schedule && d.schedule.length) d.schedule.slice(0, 3).forEach(s => side.append(el('p', 'vw-strong', s.title), el('p', '', live.jamaicaTime(new Date(s.at)) + ', Jamaica time')));
    else side.append(el('p', 'vw-strong', 'No one is live right now'), el('p', '', 'When a guide goes live, you can watch here, ask questions and vote on where they walk next.'));
    side.append(note);
  }

  function leave() {
    joined = null; if (viewer) viewer.close(); if (stopHls) stopHls(); if (frame) frame.remove(); viewer = stopHls = frame = null; side.classList.remove('vw-on'); session.classList.remove('vw-on'); liveSlot.append(side); eng.showPhoto(last);
  }
  /* watching a guide: video in the large view, chat and votes in the panel */
  async function join(L, realtime) {
    joined = L.room; let heard = false;
    const v = el('video'); v.playsInline = true; v.autoplay = true; v.muted = true;
    const count = el('p'), state = el('p'), poll = el('div'), log = el('div', 'vw-log'); log.setAttribute('role', 'log');
    const input = el('input'); input.maxLength = 200; input.placeholder = 'Ask the guide'; input.setAttribute('aria-label', 'Your message');
    const add = m => { const p = el('p', m.guide ? 'vw-guide' : ''); p.dataset.id = m.mid || ''; p.append(el('b', '', m.name + ' '), m.text); log.append(p); while (log.children.length > 60) log.firstChild.remove(); log.scrollTop = log.scrollHeight; };
    const form = el('form', 'vw-say'); form.onsubmit = e => { e.preventDefault(); if (!viewer) return; const m = viewer.chat('Guest', input.value); if (m) { add(m); input.value = ''; } };
    const send = el('button', 'vw-btn vw-ic'); send.type = 'submit'; send.setAttribute('aria-label', 'Send'); send.append(icon('paper-plane'));
    const love = button('vw-btn vw-ic', '', 'heart', () => { if (viewer) viewer.react(); }); love.setAttribute('aria-label', 'Send love');
    form.append(input, send, love);
    const sound = button('vw-btn', 'Turn sound on', 'volume-high', () => { v.muted = false; v.play().catch(() => {}); sound.remove(); });
    const head = el('h4'); head.append(el('i', 'vw-dot on'), live.rehearsing ? 'Rehearsal' : 'Live now');
    side.classList.add('vw-on'); session.classList.add('vw-on'); session.append(side); go(session); side.replaceChildren(head, el('p', 'vw-strong', L.title), count, state, note);
    if (L.source !== 'twitch') side.append(sound);
    const show = () => { if (joined === L.room && v.videoWidth) eng.showMedia(v, L.projection || 'flat', L.title); };
    v.onloadedmetadata = () => { show(); v.play().catch(() => {}); };
    if (L.source === 'twitch') { frame = el('iframe', 'vw-frame'); frame.src = 'https://player.twitch.tv/?channel=' + encodeURIComponent(L.twitch) + '&parent=' + encodeURIComponent(location.hostname); frame.allow = 'autoplay; fullscreen'; frame.title = 'Live video from Twitch'; canvas.after(frame); }
    if (L.source === 'hls') live.playHls(v, L.hls).then(stop => { if (joined === L.room) stopHls = stop; else stop(); }).catch(e => say(e.message));
    if (L.pub && (live.rehearsing || realtime)) {
      side.append(poll, log, form);
      const mine = viewer = new live.Viewer({ room: L.room, realtime, pub: L.pub, direct: L.source === 'camera', on: {
        count: n => { count.textContent = n + ' watching'; }, chat: add, react: () => {}, hide: id => log.querySelectorAll('p').forEach(p => { if (p.dataset.id === id) p.remove(); }),
        state: s => { state.textContent = { connecting: 'Connecting to the guide', waiting: 'Waiting for the guide', full: 'This walk is full. We will try again.' }[s] || ''; },
        stream: st => { v.srcObject = st; }, end: () => { if (joined === L.room) { ended = L.room; leave(); paint().then(() => say('The walk has ended. Thank you for coming.')); } },
        view: p => { if (p && p !== L.projection) { L.projection = p; show(); } }, muted: () => say('The guide has turned off your chat.'),
        poll: p => { const total = p.counts.reduce((a, b) => a + b, 0); const voted = poll.dataset.voted === p.id; poll.replaceChildren(el('p', 'vw-strong', p.q), ...p.options.map((o, i) => { const b = button('vw-btn vw-opt', o + (voted || p.done ? '  ' + (total ? Math.round(p.counts[i] / total * 100) : 0) + '%' : ''), '', () => { poll.dataset.voted = p.id; mine.vote(p.id, i); b.classList.add('vw-go'); poll.querySelectorAll('button').forEach(x => { x.disabled = true; }); }); b.disabled = voted || !!p.done; return b; })); if (p.done) setTimeout(() => { poll.replaceChildren(); }, 6000); }
      } });
      try { await mine.open(); } catch (e) { say('Chat could not connect.'); }
    }
    if (joined === L.room) side.append(button('vw-btn', 'Leave', 'xmark', () => { leave(); paint(); }));
  }

  /* the places */
  const strip = el('div', 'vw-grid');
  data.parishes.forEach(p => { const b = button('vw-place', '', '', () => { if (joined) return say('Leave the walk to look at other places.'); eng.showPhoto(p.id).catch(() => say('That photo did not load.')); go(session); }); b.dataset.id = p.id; const im = el('img'); im.src = p.card; im.alt = ''; im.loading = 'lazy'; b.append(im, el('b', '', p.place), el('small', '', p.name), el('em', '', 'Look around')); strip.append(b); });
  const all = button('vw-link', 'See all ' + data.parishes.length + ' places', '', () => { const open = strip.classList.toggle('vw-all'); all.textContent = open ? 'Show fewer' : 'See all ' + data.parishes.length + ' places'; });

  eng.on('mode', ({ mode, id }) => {
    if (id) last = id; arrows.hidden = !!joined;
    const p = data.parishes.find(x => x.id === id);
    where.textContent = p ? p.name : mode === 'media' ? (joined ? 'With your guide' : 'Your file, shown only on this device') : 'Jamaica';
    name.textContent = p ? p.place : mode === 'media' ? (joined ? 'Live walk' : '360 view') : 'Pick a place';
    strip.querySelectorAll('button').forEach(b => { const on = b.dataset.id === id; b.setAttribute('aria-pressed', on); });
  });
  eng.on('pick', id => eng.showPhoto(id)); eng.on('leave', () => eng.showIsland());

  file.onchange = () => {
    const f = file.files[0]; file.value = ''; if (!f) return; const url = URL.createObjectURL(f);
    const flat = (w, h) => Math.abs(w / h - 2) < .05 ? '360' : 'flat';
    if (f.type.startsWith('video')) { const v = el('video'); v.src = url; v.loop = v.playsInline = v.muted = true; v.onloadeddata = () => { v.play().catch(() => {}); eng.showMedia(v, flat(v.videoWidth, v.videoHeight), f.name); }; v.onerror = () => say('This browser cannot play that video. MP4 works best.'); }
    else { const im = new Image(); im.onload = () => eng.showMedia(im, flat(im.width, im.height), f.name); im.onerror = () => say('That file did not open. Please use a JPG, PNG or WebP picture.'); im.src = url; }
  };

  const session = el('div', 'vw-session'), liveSlot = el('div'); stage.append(info); session.append(stage); liveSlot.append(side);
  const nav = el('nav', 'vw-nav'); nav.setAttribute('aria-label', 'V-Tours menu');
  const head = el('div', 'vw-head'), actions = el('div', 'vw-actions'), browse = el('a', 'vw-btn', 'Browse Tours'), plan = el('a', 'vw-btn vw-go', 'Plan a Trip'); browse.href = '/tours'; plan.href = '/booking';
  actions.append(browse, plan); head.append(el('h3', '', 'Explore Jamaica'), actions);
  const places = el('div', 'vw-title'); places.append(el('h4', '', 'Places'), all);
  const own = el('div', 'vw-title'), tools = el('div', 'vw-actions'); tools.append(button('vw-btn', 'My photo or video', 'camera', () => file.click()), vr, file); own.append(el('h4', '', 'Your view'), tools);
  nav.append(button('vw-item on', 'Explore', 'compass', () => go(head)), button('vw-item', 'Live walks', 'video', () => go(side)), button('vw-item', 'Places', 'map', () => go(places)), button('vw-item', 'My photo', 'camera', () => file.click()), button('vw-item', 'Headset', 'vr-cardboard', () => vr.click()), guideLink('vw-item'));
  const main = el('div', 'vw-main'); main.append(head, liveSlot, places, strip, own, session);
  const body = el('div', 'vw-body'); body.append(nav, main);
  const portal = el('div', 'vw-portal-box'); portal.append(bar, body);
  host.replaceChildren(widgets, tabs, portal);
  eng.showPhoto('portland').catch(() => say('That photo did not load.'));
  paint(); setInterval(() => { if (page.classList.contains('on') && !document.hidden) paint(); }, 30000);
}
