/* V-Tours: the 3D engine.
   One canvas, three things to show: a photo of a real place with real depth, a player for 360, 180 and flat
   pictures or video, and a map of the island for headsets. The same scene runs on a phone, a laptop and a headset (WebXR). */
import * as T from '/vendor/three/three.vtl.min.js';

const LON0 = -77.3, LAT0 = 18.13, K = 4, COS = Math.cos(18.1 * Math.PI / 180);
const px = lon => (lon - LON0) * COS * K, py = lat => (lat - LAT0) * K;
/* Kingston and St. Andrew sit almost on top of each other, so a few cards stand a little to one side */
const CARD_AT = { kingston: [.12, -.62], 'st-andrew': [.1, .12], hanover: [-.35, .28], westmoreland: [-.3, -.18], 'st-thomas': [.35, -.2], portland: [.4, .28],
  'st-mary': [.1, .3], 'st-catherine': [-.05, -.35], clarendon: [0, -.45], manchester: [-.05, -.35], 'st-elizabeth': [-.15, -.2], 'st-james': [0, .3], trelawny: [0, .3], 'st-ann': [0, .32] };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

export const PROJECTIONS = [
  ['flat', 'Flat screen'], ['360', '360'], ['180', '180'],
  ['360-tb', '360 3D, top and bottom'], ['360-sbs', '360 3D, side by side'], ['180-sbs', '180 3D, side by side']
];

export class Engine {
  constructor(canvas, data, { reduced = false } = {}) {
    this.canvas = canvas; this.parishes = data.parishes; this.reduced = reduced;
    this.handlers = {}; this.mode = 'start'; this.free = false; this.mouse = { x: 0, y: 0, sx: 0, sy: 0 }; this.push = 0; this.current = null; this.tweens = new Set();
    const r = this.renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    r.toneMapping = T.NoToneMapping;
    r.xr.enabled = true;
    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(42, 1, .05, 400);
    this.camera.layers.enable(1);
    this.orbit = { az: 0, pol: .92, dist: 9.6, taz: 0, tpol: .92, tdist: 9.6 };
    this.look = { yaw: 0, pitch: 0, fov: 66, tyaw: 0, tpitch: 0, tfov: 66 };
    this.gyro = null;
    this.loader = new T.TextureLoader();
    this.maxTex = r.capabilities.maxTextureSize;
    this.buildIsland(); this.buildRoom(); this.buildXR(); this.bindInput();
    this.resize();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas.parentElement);
    this.world.visible = false; this.seen = true; if (window.IntersectionObserver) new IntersectionObserver(e => { this.seen = e[e.length - 1].isIntersecting; }).observe(canvas);
    this.last = performance.now();
    r.setAnimationLoop(t => this.frame(t));
  }
  on(n, f) { (this.handlers[n] = this.handlers[n] || []).push(f); return this; }
  emit(n, v) { (this.handlers[n] || []).forEach(f => f(v)); }

  /* ---------- the island ---------- */
  buildIsland() {
    const world = this.world = new T.Group(); this.scene.add(world);
    const isle = this.isle = new T.Group(); world.add(isle);
    isle.add(new T.HemisphereLight(0xffffff, 0x2a7f8f, 2.1));
    const sun = new T.DirectionalLight(0xfff4e2, 2.6); sun.position.set(-5, 8, 4); isle.add(sun);

    const sky = this.sky = new T.Mesh(new T.SphereGeometry(180, 32, 20), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false,
      vertexShader: 'varying vec3 p;void main(){p=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: 'varying vec3 p;void main(){float h=p.y;vec3 a=vec3(.80,.93,.97),b=vec3(.20,.52,.76),c=vec3(.03,.24,.42);vec3 k=mix(a,b,smoothstep(0.,.45,h));k=mix(k,c,smoothstep(.4,1.,h));if(h<0.)k=vec3(.02,.20,.33);gl_FragColor=vec4(k,1.);}' }));
    world.add(sky);

    /* shallow water glows turquoise around the coast: the outline is drawn into a small picture the water reads */
    const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 512); g.lineJoin = 'round'; g.globalCompositeOperation = 'lighter';
    const path = () => { g.beginPath(); this.parishes.forEach(p => p.shape.forEach(([lo, la], i) => { const x = (px(lo) / 14 + .5) * 1024, y = (.5 - py(la) / 7) * 512; i ? g.lineTo(x, y) : g.moveTo(x, y); })); };
    for (let w = 84; w > 2; w -= 5) { path(); g.lineWidth = w; g.strokeStyle = 'rgb(15,15,15)'; g.stroke(); }
    const glow = new T.CanvasTexture(c);
    this.sea = new T.Mesh(new T.CircleGeometry(80, 64), new T.ShaderMaterial({ uniforms: { t: { value: 0 }, glow: { value: glow } },
      vertexShader: 'varying vec2 u;varying vec3 v;void main(){u=position.xy;vec4 m=modelViewMatrix*vec4(position,1.);v=m.xyz;gl_Position=projectionMatrix*m;}',
      fragmentShader: `uniform float t;uniform sampler2D glow;varying vec2 u;varying vec3 v;
        float n(vec2 p){return sin(p.x*3.1+t*.6)*sin(p.y*2.7-t*.45)+.5*sin(p.x*7.3-t*.9+p.y*4.1)+.25*sin(p.y*15.+t*1.3-p.x*9.);}
        void main(){vec2 q=vec2(u.x/14.+.5,u.y/7.+.5);float s=0.;if(q.x>0.&&q.x<1.&&q.y>0.&&q.y<1.)s=texture2D(glow,q).r;
        float d=length(u);vec3 deep=vec3(.012,.24,.40),mid=vec3(.02,.47,.60),shal=vec3(.32,.86,.82);
        vec3 k=mix(mid,deep,smoothstep(3.,15.,d));k=mix(k,shal,smoothstep(.05,.95,s));
        float w=n(u*1.6);k+=vec3(.05,.07,.07)*w*.35;k+=vec3(.9,1.,1.)*smoothstep(1.18,1.65,w)*.16;
        k=mix(k,vec3(.62,.84,.91),smoothstep(12.,60.,d)*.9);gl_FragColor=vec4(k,1.);}` }));
    this.sea.rotation.x = -Math.PI / 2; this.sea.position.y = -.02; isle.add(this.sea);

    this.pickables = []; this.items = new Map();
    const greens = [0x3f9d58, 0x57b063, 0x318c57, 0x6cbc63, 0x47a565];
    this.parishes.forEach((p, i) => {
      const pts = p.shape.slice(0, -1).map(([lo, la]) => new T.Vector2(px(lo), py(la)));
      const geo = new T.ExtrudeGeometry(new T.Shape(pts), { depth: .16, bevelEnabled: true, bevelThickness: .035, bevelSize: .018, bevelSegments: 3 });
      geo.rotateX(-Math.PI / 2);
      const mat = new T.MeshStandardMaterial({ color: greens[i % 5], roughness: .38, metalness: .06, emissive: 0x000000 });
      const land = new T.Mesh(geo, mat); land.userData = { parish: p.id }; isle.add(land); this.pickables.push(land);
      const line = new T.LineLoop(new T.BufferGeometry().setFromPoints(pts.map(v => new T.Vector3(v.x, .203, -v.y))), new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: .5 }));
      land.add(line);

      const [ox, oy] = CARD_AT[p.id] || [0, 0], x = px(p.center[0]), z = -py(p.center[1]);
      const cx = x + ox, cz = z - oy, h = 1.02 + (i % 3) * .1;
      const card = new T.Group(); card.position.set(cx, h, cz);
      const back = new T.Mesh(new T.PlaneGeometry(.98, .66), new T.MeshBasicMaterial({ color: 0xffffff }));
      const pic = new T.Mesh(new T.PlaneGeometry(.92, .46), new T.MeshBasicMaterial({ color: 0x9fc6d6 })); pic.position.set(0, .07, .006);
      const cap = new T.Mesh(new T.PlaneGeometry(.92, .13), new T.MeshBasicMaterial({ map: textTexture(p.name, 560, 80, { color: '#063a63', size: 46, weight: 800 }) })); cap.position.set(0, -.242, .006);
      card.add(back, pic, cap); [back, pic, cap].forEach(m => { m.userData = { parish: p.id }; this.pickables.push(m); });
      isle.add(card);
      const stem = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(x, .2, z), new T.Vector3(cx, h - .33, cz)]), new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: .85 }));
      isle.add(stem);
      const live = new T.Mesh(new T.PlaneGeometry(.3, .12), new T.MeshBasicMaterial({ map: textTexture('LIVE', 200, 80, { bg: '#d92d20', color: '#fff', size: 50, weight: 800 }) }));
      live.position.set(-.31, .24, .012); live.visible = false; card.add(live);
      this.items.set(p.id, { p, pic, land, card, stem, live, base: new T.Color(greens[i % 5]), hot: 0 });
    });
  }
  /* the map is not the first thing people see, so its pictures load only when it opens */
  mapPictures() { if (this.mapped) return; this.mapped = true; this.items.forEach(({ p, pic }) => this.loader.load(p.card, tx => { tx.colorSpace = T.SRGBColorSpace; tx.anisotropy = 4; cover(tx, 2); pic.material.color.set(0xffffff); pic.material.map = tx; pic.material.needsUpdate = true; })); }
  setLive(id) { this.items.forEach((it, k) => { it.live.visible = k === id; }); }
  setHover(id) { if (id === this.hover) return; this.hover = id; this.canvas.style.cursor = id ? 'pointer' : (this.mode === 'island' ? 'grab' : 'grab'); this.emit('hover', id); }

  /* ---------- photo rooms, 360 and video ---------- */
  buildRoom() {
    const room = this.room = new T.Group(); room.visible = false; this.scene.add(room);
    this.domeMat = new T.MeshBasicMaterial({ side: T.BackSide, depthWrite: false, transparent: true });
    this.dome = new T.Mesh(new T.SphereGeometry(60, 32, 20), this.domeMat); room.add(this.dome);
    this.screen = new T.Group(); room.add(this.screen);
  }
  clearScreen() {
    this.screen.children.slice().forEach(m => { this.screen.remove(m); m.geometry.dispose(); m.material.dispose(); });
    if (this.depthTex) { this.depthTex.dispose(); this.depthTex = null; }
    if (this.roomTex) { this.roomTex.dispose(); this.roomTex = null; }
    if (this.domeMat.map) { this.domeMat.map.dispose(); this.domeMat.map = null; }
  }
  /* a soft, blurred version of the picture wraps the whole room, so the photo sits in its own light and not on black */
  dressDome(img) {
    const c = document.createElement('canvas'); c.width = 64; c.height = 32; const g = c.getContext('2d');
    try { g.drawImage(img, 0, 0, 32, 32); g.save(); g.translate(64, 0); g.scale(-1, 1); g.drawImage(img, 0, 0, 32, 32); g.restore(); } catch (e) { g.fillStyle = '#0b4a6b'; g.fillRect(0, 0, 64, 32); }
    g.fillStyle = 'rgba(4,28,48,.34)'; g.fillRect(0, 0, 64, 32);
    const tx = new T.CanvasTexture(c); tx.colorSpace = T.SRGBColorSpace; this.domeMat.map = tx; this.domeMat.needsUpdate = true; this.dome.visible = true;
  }
  curved(tex, aspect, arcDeg, radius = 5) {
    const arc = T.MathUtils.degToRad(arcDeg), h = radius * arc / aspect;
    const geo = new T.CylinderGeometry(radius, radius, h, 64, 1, true, Math.PI - arc / 2, arc); geo.scale(-1, 1, 1);
    const m = new T.Mesh(geo, new T.MeshBasicMaterial({ map: tex, side: T.DoubleSide, transparent: true, opacity: 0 }));
    return m;
  }
  /* A photo with depth. Each point of the picture is moved nearer or farther along its own line of sight, so it looks
     untouched from the middle, and comes alive when the head (or the mouse) moves. In a headset each eye sees its own view. */
  spatial(tex, depth, aspect, arcDeg) {
    const R = 5, arc = T.MathUtils.degToRad(arcDeg), geo = new T.CylinderGeometry(R, R, R * arc / aspect, 320, 160, true, Math.PI - arc / 2, arc); geo.scale(-1, 1, 1);
    const mat = new T.ShaderMaterial({ side: T.DoubleSide, transparent: true, uniforms: { map: { value: tex }, dep: { value: depth }, o: { value: 0 }, px: { value: 1 / 768 } },
      vertexShader: 'uniform sampler2D dep;varying vec2 u;void main(){u=uv;float d=texture2D(dep,uv).r;float r=1./mix(1./9.,1./2.3,d);gl_Position=projectionMatrix*modelViewMatrix*vec4(position*(r/5.),1.);}',
      fragmentShader: 'uniform sampler2D map;uniform float o;varying vec2 u;void main(){vec4 c=texture2D(map,u);vec2 e=smoothstep(vec2(0.),vec2(.035,.06),u)*smoothstep(vec2(0.),vec2(.035,.06),1.-u);gl_FragColor=vec4(c.rgb,o*e.x*e.y);\n#include <colorspace_fragment>\n}' });
    Object.defineProperty(mat, 'opacity', { get: () => mat.uniforms.o.value, set: v => { if (mat.uniforms) mat.uniforms.o.value = v; } });
    const m = new T.Mesh(geo, mat); m.frustumCulled = false; return m;
  }
  sphere(tex, projection) {
    const half = projection.startsWith('180'), stereo = projection.endsWith('tb') ? 'tb' : projection.endsWith('sbs') ? 'sbs' : '';
    const make = eye => {
      const geo = new T.SphereGeometry(50, 96, 64, half ? Math.PI / 2 : 0, half ? Math.PI : Math.PI * 2); geo.scale(-1, 1, 1);
      if (stereo) { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) { if (stereo === 'tb') uv.setY(i, uv.getY(i) * .5 + (eye === 2 ? 0 : .5)); else uv.setX(i, uv.getX(i) * .5 + (eye === 2 ? .5 : 0)); } }
      const m = new T.Mesh(geo, new T.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0 })); m.rotation.y = -Math.PI / 2; if (stereo) m.layers.set(eye); return m;
    };
    return stereo ? [make(1), make(2)] : [make(0)];
  }
  enterRoom(meta) {
    const fromMap = this.mode === 'island'; this.mode = meta.mode; this.current = meta.id || null; this.setHover(null); this.push = this.reduced || meta.mode !== 'photo' ? 0 : 1;
    Object.assign(this.look, { yaw: 0, pitch: 0, tyaw: 0, tpitch: 0, fov: 74, tfov: meta.fov || 62 });
    this.room.visible = true; this.world.visible = fromMap; this.domeMat.opacity = 0;
    const mats = [this.domeMat, ...this.screen.children.map(m => m.material)];
    this.placeRoom();
    this.tween(this.reduced ? 1 : 650, k => mats.forEach(m => { m.opacity = k; }), () => { this.world.visible = false; });
    this.xrLabel(meta.title || '');
    this.emit('mode', { mode: this.mode, id: this.current });
  }
  async showPhoto(id) {
    const it = this.items.get(id); if (!it) return;
    const ticket = this.ticket = (this.ticket || 0) + 1;
    const at = '/v-tours-live/scenes/' + id;
    const [tex, depth] = await Promise.all([this.loader.loadAsync(at + '.webp').catch(() => this.loader.loadAsync(it.p.photo)), this.loader.loadAsync(at + '-depth.jpg').catch(() => null)]);
    if (ticket !== this.ticket) { tex.dispose(); if (depth) depth.dispose(); return; }
    tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 8;
    this.clearScreen(); this.roomTex = tex; this.dressDome(tex.image);
    this.depthTex = depth; const a = tex.image.width / tex.image.height; if (depth) { depth.generateMipmaps = false; depth.minFilter = T.LinearFilter; }
    this.screen.add(depth ? this.spatial(tex, depth, a, 96) : this.curved(tex, a, 96)); this.photoAspect = a;
    this.enterRoom({ mode: 'photo', id, title: it.p.place + ', ' + it.p.name, fov: 40 });
  }
  /* source: an <img>/<canvas> or a <video>. The caller owns the video element and its sound. */
  showMedia(source, projection = 'flat', title = '') {
    this.ticket = (this.ticket || 0) + 1;
    const video = source instanceof HTMLVideoElement, tex = video ? new T.VideoTexture(source) : new T.Texture(this.fit(source));
    tex.colorSpace = T.SRGBColorSpace; tex.minFilter = tex.magFilter = T.LinearFilter; tex.generateMipmaps = false; if (!video) tex.needsUpdate = true;
    this.clearScreen(); this.roomTex = tex; this.media = { source, projection, title };
    if (projection === 'flat') {
      const w = source.videoWidth || source.naturalWidth || source.width || 16, h = source.videoHeight || source.naturalHeight || source.height || 9, a = w / h;
      this.dressDome(source); this.screen.add(this.curved(tex, a, a < 1 ? 46 : 92));
    } else { this.dome.visible = projection.startsWith('180'); if (this.dome.visible) this.dressDome(source); this.sphere(tex, projection).forEach(m => this.screen.add(m)); }
    this.enterRoom({ mode: 'media', title, fov: projection === 'flat' ? (this.camera.aspect < 1 ? 58 : 50) : 74 });
  }
  /* very large 360 photos (DJI and Insta360 can export 60 to 120 megapixels) are reduced to what the device can hold */
  fit(img) {
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, phone = /iPhone|iPad|Android/i.test(navigator.userAgent), max = Math.min(this.maxTex, phone ? 4096 : 8192);
    if (Math.max(w, h) <= max) return img;
    const k = max / Math.max(w, h), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c;
  }
  showIsland() {
    this.mapPictures(); this.ticket = (this.ticket || 0) + 1; this.world.visible = true; const was = this.mode; this.mode = 'island'; this.current = null; this.media = null;
    const mats = [this.domeMat, ...this.screen.children.map(m => m.material)];
    const t = this.ticket;
    if (was !== 'island') this.tween(this.reduced ? 1 : 500, k => mats.forEach(m => { m.opacity = 1 - k; }), () => { if (t === this.ticket) { this.room.visible = false; this.clearScreen(); } });
    this.orbit.dist = this.orbit.tdist * .82; this.xrLabel(''); this.emit('mode', { mode: 'island' });
  }
  focus(id) { const it = this.items.get(id); if (!it) return; this.orbit.taz = clamp(it.card.position.x * .07, -.5, .5); this.setHover(id); }
  step(d) { const ids = this.parishes.map(p => p.id), i = ids.indexOf(this.current); return this.showPhoto(ids[(i + d + ids.length) % ids.length]); }

  /* ---------- pointer, touch, keys, phone movement ---------- */
  bindInput() {
    const el = this.canvas, pts = new Map(); let moved = 0, pinch = 0; const ray = this.ray = new T.Raycaster(), v = new T.Vector2();
    ray.layers.enable(1);
    const hit = e => { const b = el.getBoundingClientRect(); v.set((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2); ray.setFromCamera(v, this.camera); const h = ray.intersectObjects(this.pickables, false)[0]; return h ? h.object.userData.parish : null; };
    el.addEventListener('pointerdown', e => { pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; pinch = 0; try { el.setPointerCapture(e.pointerId); } catch (x) {} this.touched = performance.now(); this.emit('touch'); });
    el.addEventListener('pointermove', e => {
      const o = pts.get(e.pointerId);
      if (e.pointerType === 'mouse') { const b = el.getBoundingClientRect(); this.mouse.x = clamp((e.clientX - b.left) / b.width * 2 - 1, -1, 1); this.mouse.y = clamp(1 - (e.clientY - b.top) / b.height * 2, -1, 1); }
      if (!o) { if (this.mode === 'island' && e.pointerType === 'mouse') this.setHover(hit(e)); return; }
      const dx = e.clientX - o[0], dy = e.clientY - o[1]; o[0] = e.clientX; o[1] = e.clientY; moved += Math.abs(dx) + Math.abs(dy); this.touched = performance.now();
      if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) this.zoom(pinch / d); pinch = d; return; }
      if (this.mode === 'island') { this.orbit.taz -= dx * .004; this.orbit.tpol = clamp(this.orbit.tpol - dy * .003, .35, 1.32); }
      else { const k = this.look.fov / el.clientHeight * Math.PI / 180; this.look.tyaw += dx * k; if (!this.gyro) this.look.tpitch = clamp(this.look.tpitch + dy * k, -1.45, 1.45); }
    });
    const up = e => { const had = pts.delete(e.pointerId); if (had && e.type === 'pointerup' && moved < 8 && !pts.size && this.mode === 'island') { const id = hit(e); if (id) this.emit('pick', id); } else if (had && e.type === 'pointerup' && moved < 8 && !pts.size && this.mode === 'media') { const p = this.spot(e.clientX, e.clientY); if (p) this.emit('tap', Object.assign(p, { x: e.clientX, y: e.clientY })); } if (pts.size < 2) pinch = 0; };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', () => { this.mouse.x = this.mouse.y = 0; });
    /* on the page the wheel scrolls; it zooms only full screen, or with Ctrl held (which is also a trackpad pinch) */
    el.addEventListener('wheel', e => { if (!this.free && !e.ctrlKey) return; e.preventDefault(); this.touched = performance.now(); this.zoom(Math.exp(e.deltaY * .0011)); }, { passive: false });
    el.addEventListener('keydown', e => {
      const s = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (s) { e.preventDefault(); if (this.mode === 'island') { this.orbit.taz += s[0] * .14; this.orbit.tpol = clamp(this.orbit.tpol + s[1] * .09, .35, 1.32); } else { this.look.tyaw -= s[0] * .16; this.look.tpitch = clamp(this.look.tpitch - s[1] * .12, -1.45, 1.45); } }
      else if (e.key === '+' || e.key === '=') this.zoom(.88); else if (e.key === '-') this.zoom(1.14);
    });
  }
  /* where on the picture a point of the screen is, from 0 to 1 across and down. No answer for 3D pictures, which hold two. */
  spot(x, y) {
    if (this.mode !== 'media' || !this.media || /-/.test(this.media.projection) || !this.screen.children[0]) return null;
    const b = this.canvas.getBoundingClientRect(), v = new T.Vector2((x - b.left) / b.width * 2 - 1, 1 - (y - b.top) / b.height * 2); this.camera.updateMatrixWorld(); this.ray.setFromCamera(v, this.camera);
    const h = this.ray.intersectObjects(this.screen.children, false)[0]; return h && h.uv ? { u: h.uv.x, v: 1 - h.uv.y } : null;
  }
  gaze() {
    if (!this.media || !/^(360|180)$/.test(this.media.projection)) return null;
    const c = this.renderer.xr.isPresenting ? this.renderer.xr.getCamera() : this.camera, d = new T.Vector3(0, 0, -1).applyQuaternion(new T.Quaternion().setFromRotationMatrix(new T.Matrix4().extractRotation(c.matrixWorld)));
    const lon = Math.atan2(d.x, -d.z) / Math.PI, half = this.media.projection === '180' ? .5 : 1; return { u: clamp(.5 + lon / 2 / half, 0, 1), v: .5 - Math.asin(clamp(d.y, -1, 1)) / Math.PI };
  }
  zoom(k) { if (this.mode === 'island') this.orbit.tdist = clamp(this.orbit.tdist * k, this.minDist, this.fitDist * 1.35); else this.look.tfov = clamp(this.look.tfov * k, this.mode === 'photo' ? 20 : 26, this.mode === 'photo' ? 42 : 92); }
  async setGyro(on) {
    if (!on) { if (this.gyroFn) removeEventListener('deviceorientation', this.gyroFn); this.gyro = this.gyroFn = null; return false; }
    if (typeof DeviceOrientationEvent === 'undefined') return false;
    if (DeviceOrientationEvent.requestPermission) { try { if (await DeviceOrientationEvent.requestPermission() !== 'granted') return false; } catch (e) { return false; } }
    return new Promise(res => {
      const q1 = new T.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2), z = new T.Vector3(0, 0, 1), e = new T.Euler(), q0 = new T.Quaternion(), r = Math.PI / 180; let first = null;
      const t = setTimeout(() => { if (!this.gyro) { this.setGyro(false); res(false); } }, 1500);
      this.gyroFn = ev => { if (ev.alpha == null) return; const o = (screen.orientation ? screen.orientation.angle : window.orientation || 0) * r; if (first === null) first = ev.alpha;
        e.set(ev.beta * r, (ev.alpha - first) * r, -ev.gamma * r, 'YXZ'); const q = this.gyro || new T.Quaternion(); q.setFromEuler(e).multiply(q1).multiply(q0.setFromAxisAngle(z, -o)); if (!this.gyro) { this.gyro = q; clearTimeout(t); this.look.tpitch = 0; res(true); } };
      addEventListener('deviceorientation', this.gyroFn);
    });
  }

  /* ---------- headsets ---------- */
  buildXR() {
    const ui = this.xrUI = new T.Group(); ui.visible = false; this.scene.add(ui);
    this.xrTitle = new T.Mesh(new T.PlaneGeometry(1.3, .13), new T.MeshBasicMaterial({ transparent: true, depthTest: false })); this.xrTitle.position.y = .17; this.xrTitle.renderOrder = 12; ui.add(this.xrTitle);
    this.xrButtons = [['prev', 'Previous', -.44], ['map', 'Island', 0], ['next', 'Next', .44]].map(([a, l, x]) => {
      const m = new T.Mesh(new T.PlaneGeometry(.4, .14), new T.MeshBasicMaterial({ map: textTexture(l, 400, 140, { bg: '#063a63', color: '#fff', size: 58, weight: 700 }), depthTest: false })); m.position.x = x; m.renderOrder = 11; m.userData = { action: a }; ui.add(m); return m; });
    this.xrRays = [0, 1].map(i => {
      const c = this.renderer.xr.getController(i);
      const beam = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3(0, 0, -3)]), new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: .7 })); beam.renderOrder = 13; c.add(beam); c.visible = false;
      c.addEventListener('connected', e => { beam.visible = e.data.targetRayMode === 'tracked-pointer'; });
      c.addEventListener('select', () => { const h = this.xrHit(c); if (!h) return; if (h.parish) this.showPhoto(h.parish); else if (h.action === 'map') this.emit('leave'); else this.step(h.action === 'next' ? 1 : -1); });
      this.scene.add(c); return c;
    });
    this.renderer.xr.addEventListener('sessionstart', () => {
      this.world.scale.setScalar(.17); this.sky.scale.setScalar(6); this.sea.scale.setScalar(.22); this.world.position.set(0, .95, -1.15); this.world.rotation.x = .16; this.sky.rotation.x = -.16;
      this.xrFresh = true; this.xrUI.visible = this.mode !== 'island'; this.emit('xr', true);
    });
    this.renderer.xr.addEventListener('sessionend', () => {
      this.world.scale.setScalar(1); this.sky.scale.setScalar(1); this.sea.scale.setScalar(1); this.world.position.set(0, 0, 0); this.world.rotation.x = 0; this.sky.rotation.x = 0; this.room.position.set(0, 0, 0); this.xrUI.visible = false; this.resize(); this.emit('xr', false);
    });
  }
  xrLabel(t) { const m = this.xrTitle.material; if (m.map) m.map.dispose(); m.map = textTexture(t || ' ', 1300, 130, { color: '#fff', size: 62, weight: 700, shadow: true }); m.needsUpdate = true; if (this.renderer.xr.isPresenting) this.xrUI.visible = this.mode !== 'island'; }
  xrHit(c) {
    const m = new T.Matrix4().extractRotation(c.matrixWorld); this.ray.ray.origin.setFromMatrixPosition(c.matrixWorld); this.ray.ray.direction.set(0, 0, -1).applyMatrix4(m);
    const targets = this.mode === 'island' ? this.pickables : this.xrButtons.filter(b => this.mode === 'photo' || b.userData.action === 'map');
    const h = this.ray.intersectObjects(targets, false)[0]; return h ? h.object.userData : null;
  }
  placeRoom() {
    if (!this.renderer.xr.isPresenting) { this.room.position.set(0, 0, 0); return; }
    const p = new T.Vector3().setFromMatrixPosition(this.renderer.xr.getCamera().matrixWorld); if (p.y < .3) p.y = 1.5;
    this.room.position.copy(p); this.xrUI.position.set(p.x, p.y - .62, p.z - 1.5); this.xrUI.rotation.x = -.35;
  }
  async xrSupported() { try { return !!(navigator.xr && await navigator.xr.isSessionSupported('immersive-vr')); } catch (e) { return false; } }
  async enterVR() {
    const s = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'hand-tracking'] });
    try { await this.renderer.xr.setSession(s); } catch (e) { this.renderer.xr.setReferenceSpaceType('local'); await this.renderer.xr.setSession(s); }
    return s;
  }

  /* ---------- the loop ---------- */
  tween(ms, fn, done) { const o = { t0: performance.now(), ms, fn, done }; this.tweens.add(o); return o; }
  resize() {
    if (this.renderer.xr.isPresenting) return;
    const w = this.canvas.parentElement.clientWidth || 1, h = this.canvas.parentElement.clientHeight || 1; this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; const v = T.MathUtils.degToRad(42) / 2, hh = Math.atan(Math.tan(v) * this.camera.aspect);
    this.fitDist = clamp(this.camera.aspect > 1.15 ? 5.1 / Math.tan(hh) + .6 : 3 / Math.tan(hh) + 1.6, 8.4, 24); this.home = this.camera.aspect < .8 ? .95 : 0; this.minDist = this.fitDist * .4;
    if (!this.sized) { this.sized = true; this.orbit.taz = this.home; if (this.home) this.orbit.tpol = .72; this.orbit.tdist = this.fitDist; this.orbit.dist = this.fitDist * (this.reduced ? 1 : 1.7); this.orbit.az = this.home; this.orbit.pol = this.orbit.tpol; if (!this.reduced) { this.orbit.pol = .4; this.orbit.az = this.home - .5; } } else this.orbit.tdist = clamp(this.orbit.tdist, this.minDist, this.fitDist * 1.35);
    this.camera.updateProjectionMatrix();
  }
  frame(now) {
    const dt = Math.min(.05, (now - this.last) / 1000 || .016); this.last = now; const xr = this.renderer.xr.isPresenting, clock = performance.now();
    this.tweens.forEach(o => { const k = clamp((clock - o.t0) / o.ms, 0, 1); o.fn(ease(k)); if (k >= 1) { this.tweens.delete(o); if (o.done) o.done(); } });
    if (!this.reduced) this.sea.material.uniforms.t.value += dt;
    const s = 1 - Math.exp(-dt * (this.reduced ? 60 : 4.2)), o = this.orbit, l = this.look, c = this.camera;
    if (xr) {
      if (this.xrFresh) { const p = new T.Vector3().setFromMatrixPosition(this.renderer.xr.getCamera().matrixWorld); if (p.lengthSq() > 0) { this.xrFresh = false; if (p.y < .3) this.world.position.y = -.5; this.placeRoom(); } }
      if (this.mode === 'media' && this.media && this.media.projection !== 'flat') this.room.position.setFromMatrixPosition(this.renderer.xr.getCamera().matrixWorld);
      const h = this.xrRays.map(r => r.visible ? this.xrHit(r) : null).find(Boolean); this.hover = h && h.parish || null; this.xrButtons.forEach(b => b.scale.setScalar(h && h.action === b.userData.action ? 1.1 : 1));
    } else if (this.mode === 'island') {
      if (!this.reduced && clock - (this.touched || 0) > 6000) o.taz = this.home + Math.sin(clock * .00012) * (this.home ? .16 : .26);
      o.az += (o.taz - o.az) * s; o.pol += (o.tpol - o.pol) * s; o.dist += (o.tdist - o.dist) * s;
      const shift = this.offset || [0, 0]; c.fov += (42 - c.fov) * (this.reduced ? 1 : .2);
      c.position.set(Math.sin(o.az) * Math.sin(o.pol) * o.dist, Math.cos(o.pol) * o.dist, Math.cos(o.az) * Math.sin(o.pol) * o.dist); c.lookAt(shift[0], (this.home ? .1 : .62) + shift[1], 0); c.updateProjectionMatrix();
    } else {
      l.yaw += (l.tyaw - l.yaw) * Math.min(1, s * 2.4); l.pitch += (l.tpitch - l.pitch) * Math.min(1, s * 2.4); l.fov += (l.tfov - l.fov) * s;
      c.position.set(0, 0, 0); c.fov = l.fov; let ay = 0, ap = 0;
      if (this.mode === 'photo') {
        /* keep the picture in view, lean a little with the mouse, and drift gently when nobody is touching it */
        const hf = Math.atan(Math.tan(l.fov * Math.PI / 360) * c.aspect), my = Math.max(0, .84 - hf) + .06, mp = Math.max(0, .84 / this.photoAspect - l.fov * Math.PI / 360) + .02; if (!this.gyro) { l.tyaw = clamp(l.tyaw, -my, my); l.tpitch = clamp(l.tpitch, -mp, mp); }
        const m = this.mouse, calm = this.reduced ? 0 : 1, k = Math.min(1, dt * 3.2); m.sx += ((m.x * .34 + Math.sin(clock * .00042) * .12) * calm - m.sx) * k; m.sy += ((m.y * .16 + Math.sin(clock * .00031) * .04) * calm - m.sy) * k; this.push *= Math.exp(-dt * 1.3);
        c.position.set(m.sx, m.sy, this.push * .9); ay = Math.atan(m.sx / 4.6); ap = -Math.atan(m.sy / 4.6);
      }
      c.updateProjectionMatrix();
      if (this.gyro) c.quaternion.setFromAxisAngle(UP, l.yaw).multiply(this.gyro); else c.rotation.set(l.pitch + ap, l.yaw + ay, 0, 'YXZ');
    }
    if (this.world.visible) {
      const eye = new T.Vector3().setFromMatrixPosition((xr ? this.renderer.xr.getCamera() : c).matrixWorld); this.isle.worldToLocal(eye);
      this.items.forEach((it, id) => { it.hot += ((this.hover === id ? 1 : 0) - it.hot) * Math.min(1, dt * 10); if (xr) it.card.rotation.set(0, Math.atan2(eye.x - it.card.position.x, eye.z - it.card.position.z), 0); else it.card.quaternion.copy(c.quaternion); it.card.scale.setScalar(1 + it.hot * .32); it.land.position.y = it.hot * .14; it.land.material.color.copy(it.base).lerp(ORANGE, it.hot * .85); });
    }
    if (xr || this.seen) this.renderer.render(this.scene, c);
  }
  /* a branded postcard of exactly what is on screen */
  async postcard(title, sub, logo) {
    const src = this.canvas; this.renderer.render(this.scene, this.camera);
    const W = 1500, H = 1000, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); const bw = W - 60, bh = 780, k = Math.max(bw / src.width, bh / src.height), sw = bw / k, sh = bh / k;
    g.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 30, 30, bw, bh);
    g.fillStyle = '#063a63'; g.font = '700 58px "Playfair Display",serif'; g.textBaseline = 'middle'; g.fillText(title, 40, 872, W - 420); g.font = '600 27px Raleway,sans-serif'; g.fillStyle = '#4b6173'; g.fillText(sub, 42, 934, W - 420);
    if (logo && logo.naturalWidth) { const h = 96, w = Math.min(300, h * logo.naturalWidth / logo.naturalHeight); g.drawImage(logo, W - 40 - w, 852, w, w * logo.naturalHeight / logo.naturalWidth); }
    return new Promise(r => c.toBlob(r, 'image/jpeg', .92));
  }
}
const UP = new T.Vector3(0, 1, 0), ORANGE = new T.Color(0xef8731);

function cover(tx, aspect) { const a = tx.image.width / tx.image.height; if (a > aspect) { tx.repeat.x = aspect / a; tx.offset.x = (1 - tx.repeat.x) / 2; } else { tx.repeat.y = a / aspect; tx.offset.y = (1 - tx.repeat.y) / 2; } }
function textTexture(text, w, h, { color = '#fff', bg = '', size = 50, weight = 700, shadow = false } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); } else if (!shadow) { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); }
  g.fillStyle = color; g.font = `${weight} ${size}px Raleway,"Helvetica Neue",Arial,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; if (shadow) { g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 14; } g.fillText(text, w / 2, h / 2 + 2, w - 16);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}
