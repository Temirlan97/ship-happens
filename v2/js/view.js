// The 3D view: turns the simulation's state into a frame. Owns the ship and
// its props, the sea and time of day, cosmetic particles, floating text, and
// the little portraits used by the DOM cards. Reads Core, never writes to it.
(function () {
  const G = window.Game, CFG = G.Config, PATH = G.Path, Camera = G.Camera, M = G.Models, GL = G.GL;
  const { C, TAU, clamp } = M;
  const sin = Math.sin, cos = Math.cos, rnd = (a, b) => a + Math.random() * (b - a);
  const lerp = (a, b, t) => a + (b - a) * t;
  const PX = PATH.CELL_PX;
  const reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const canvas = document.getElementById('gameCanvas'), overlay = document.getElementById('fxCanvas');
  let r = null, d = null, ox = null, broken = false;
  let time = 0, last = 0, scale = 1, slowFrames = 0, fastFrames = 0;
  let bits = [], flashes = [], hurt = 0, hit = 0, spawnGlow = 0, sink = 0, party = 0, lightningT = 6, boltFlash = 0, stageShown = -1;

  // ------------------------------------------------------- time of day --
  // The voyage: each funding stage has its own sky and sea.
  const mul = (hex, k) => GL.rgb(hex).map((v) => v * k);
  const norm = (v) => { const l = Math.hypot(...v); return v.map((q) => q / l); };
  const env = (sunDir, sun, sk, amb, ak, gnd, gk, top, hor, deep, lit, night, storm, chop, expo) => ({ sunDir: norm(sunDir), sun: mul(sun, sk), amb: mul(amb, ak), gnd: mul(gnd, gk), top: mul(top, 1), hor: mul(hor, 1), deep: mul(deep, 1), lit: mul(lit, 1), night, storm, chop, expo });
  const ENVS = [
    env([-0.12, 0.6, 0.8], '#ffc9a0', 2.2, '#a9b4ff', 0.75, '#c98a8a', 0.42, '#5b7fd6', '#ffc3a3', '#125a86', '#38b3bd', 0.12, 0, 0.8, 1.05),  // Pre-Seed: dawn
    env([-0.55, 0.9, 0.5], '#ffe9c4', 2.15, '#a8d2ff', 0.8, '#9db8a8', 0.4, '#2f86e0', '#c8ecff', '#0b6aa0', '#2cc6cf', 0, 0, 0.75, 1),          // Seed: morning
    env([-0.35, 1.1, 0.42], '#fff4d8', 2.2, '#a5dcff', 0.85, '#8fd0c4', 0.42, '#1b7fe6', '#bdf0ff', '#0590b0', '#3fe6d2', 0, 0, 0.6, 1),        // Series A: tropics
    env([-0.95, 0.42, 0.35], '#ff9a4d', 2.7, '#a78bd8', 0.72, '#b5607a', 0.45, '#5a4bb0', '#ff9d6b', '#3a3f86', '#e07f78', 0.42, 0, 0.9, 1.04), // Series B: sunset
    env([-0.5, 0.95, 0.4], '#a9c4e8', 1.05, '#7f9cc4', 0.62, '#3f5a70', 0.4, '#1c2a3f', '#4e6a82', '#0d2f44', '#2f6a78', 0.8, 1, 1.75, 1.18),   // Series C: storm
    env([0.45, 0.8, -0.35], '#9fb8ff', 1.35, '#6f7de8', 0.55, '#5a3f9e', 0.42, '#0b0f38', '#3a2f86', '#0b1450', '#2f49b8', 1, 0, 0.65, 1.22)    // Scale-Up: aurora night
  ];
  let sky = null;
  const mixEnv = (a, b, t) => { const o = {}; for (const k in a) o[k] = Array.isArray(a[k]) ? a[k].map((v, i) => lerp(v, b[k][i], t)) : lerp(a[k], b[k], t); return o; };

  const LAMPS = [[-8.5, -5.05], [-2.2, -5.2], [4.2, -5.2], [8.4, 4.6], [-5.4, 5.15]];

  // ------------------------------------------------------- static ship --
  function buildStatic() {
    const s = new GL.Drawer();
    // the route: a glowing edge with a dark conveyor belt on top
    const T = PATH.TURNS.map(([c, q]) => [c - 7.5, q - 4.5]);
    [[0.92, 0.018, '#25f2c8', 1.2], [0.80, 0.03, '#26304d', 0]].forEach(([w, y, c, e]) => {
      for (let i = 0; i < T.length - 1; i++) { const [ax, az] = T[i], [bx, bz] = T[i + 1]; s.box((ax + bx) / 2, y / 2, (az + bz) / 2, Math.abs(bx - ax) + w, y, Math.abs(bz - az) + w, c, 0.004, e); }
    });
    // deckhouse at the stern
    s.box(-10.35, 0.75, 0, 1.9, 1.5, 7.2, C.white, 0.09); s.box(-10.35, 1.53, 0, 2.15, 0.09, 7.5, C.coral, 0.04);
    s.box(-10.55, 2.1, -0.6, 1.4, 1.1, 4.2, C.white, 0.09); s.box(-10.55, 2.72, -0.6, 1.75, 0.1, 4.6, C.ink, 0.045);
    for (let i = 0; i < 6; i++) if (i !== 3) { const z = -2.9 + i * 1.15; s.save().at(-9.385, 0.85, z).rz(-Math.PI / 2); s.cyl(0, 0, 0, 0.27, 0.27, 0.05, C.gold, 0.05); s.cyl(0, 0.028, 0, 0.21, 0.21, 0.02, '#ffe3a0', 0.75); s.restore(); }
    s.box(-9.39, 0.55, 0.55, 0.05, 1.05, 0.62, C.wood, 0.02); s.ball(-9.34, 0.55, 0.36, 0.04, C.gold);
    for (let i = 0; i < 4; i++) s.box(-9.84, 2.2, -2.15 + i * 1.03, 0.04, 0.52, 0.86, '#8fe6ff', 0.02, 0.7);
    s.save().at(-9.36, 1.84, 2.3).ry(Math.PI / 2); s.box(0, 0, 0, 2.5, 0.52, 0.09, C.ink, 0.04); s.label(0, 0, 0.05, 2.3, 0.5, 1, C.yellow, 1.3); s.restore();
    s.cyl(-10.6, 2.35, 2.35, 0.48, 0.42, 1.7, C.coral); s.cyl(-10.6, 2.75, 2.35, 0.462, 0.442, 0.34, C.white); s.torus(-10.6, 3.2, 2.35, 0.4, 0.06, C.ink); s.cyl(-10.6, 3.19, 2.35, 0.36, 0.36, 0.04, C.black);
    s.cyl(-10.7, 3.9, -0.9, 0.055, 0.035, 2.4, C.ink); [0.5, 1.1].forEach((k) => s.box(-10.7, 3.4 + k, -0.9, 0.04, 0.04, 1.3 - k * 0.5, C.ink, 0.015));
    // the ship's name, both sides
    [1, -1].forEach((k) => { s.save().at(-3.2, -0.62, k * 5.72).ry(k > 0 ? 0 : Math.PI).rx(-0.07); s.label(0, 0, 0, 6.2, 0.98, 1, '#fff3d8', 0.15); s.restore(); });
    for (let i = 0; i < 7; i++) { const x = 3 + i * 0.95; [1, -1].forEach((k) => { s.save().at(x > 7.6 ? 0 : x, -0.55, k * 5.67).rx(Math.PI / 2); if (x <= 7.6) { s.cyl(0, 0, 0, 0.2, 0.2, 0.06, C.gold); s.cyl(0, k * 0.03, 0, 0.14, 0.14, 0.03, '#ffe3a0', 0.6); } s.restore(); }); }
    // railing with life rings
    const rail = []; for (let x = -9.1; x <= 13.4; x += 0.9) rail.push(x);
    [1, -1].forEach((k) => {
      let prev = null;
      rail.forEach((x, i) => { const w = GL.hullHalfWidth(x) - 0.1, y = 0.34 + 0.5 * Math.max(0, (x - 6) / 8.6) ** 2; s.cyl(x, y + 0.14, k * w, 0.03, 0.025, 0.3, C.white); s.ball(x, y + 0.31, k * w, 0.045, C.gold, 0.1); if (prev) s.limb(prev[0], prev[1] + 0.24, prev[2], x, y + 0.24, k * w, 0.014, C.woodLite); prev = [x, y, k * w];
        if (i % 6 === 3 && x < 7) { s.save().at(x + 0.45, 0.42, k * (GL.hullHalfWidth(x + 0.45) + 0.03)).rx(Math.PI / 2); s.torus(0, 0, 0, 0.23, 0.07, C.white); for (let j = 0; j < 4; j++) { s.save().ry(j / 4 * TAU + 0.78); s.box(0.23, 0, 0, 0.15, 0.15, 0.09, C.coral, 0.05); s.restore(); } s.restore(); } });
    });
    // cargo, plants and startup clutter on cells nobody needs
    const put = (x, z, ry, k, fn) => { s.save().at(x, 0, z).ry(ry); if (k !== 1) s.sc(k); fn(); s.restore(); };
    put(-7.55, -1.55, Math.PI / 2, 0.92, () => M.container(s, 1.7, C.coral, 6)); put(-6.6, 4.6, 0.02, 0.9, () => M.container(s, 1.7, '#1fa79a', 7)); put(-6.75, 4.6, -0.05, 0.9, () => { s.at(0, 0.61, 0); M.container(s, 1.3, C.yellow, 10); });
    put(0.55, 4.72, 0.05, 0.85, () => M.container(s, 1.8, '#3a78e0', 11));
    put(2.6, 2.35, 0.3, 1, () => { M.crate(s, 0.42); s.at(0.46, 0, 0.05).ry(0.4); M.crate(s, 0.34); }); put(2.72, 2.32, 0.7, 1, () => { s.at(0, 0.42, 0); M.crate(s, 0.28); });
    put(6.6, -4.75, 0, 1, () => M.barrel(s)); put(7.05, -4.55, 0, 0.9, () => M.barrel(s, '#a35f2c')); put(6.95, -5.0, 0, 0.8, () => M.barrel(s, C.coral));
    put(-3.7, 1.5, 0.35, 1, () => { [0, 0.4, 0.8].forEach((x, i) => { s.save().at(x, 0, 0); M.rack(s, 0.95 - i * 0.12, C.teal, 0.6 + i, i); s.restore(); }); });
    [[-4.3, -4.6, 1], [-1.0, -4.65, 0.85], [2.0, -4.6, 1], [7.4, 0.9, 0.95], [-1.9, 4.6, 0.9], [3.1, 4.7, 0.85], [-7.4, 0.7, 0.8], [3.7, -2.7, 0.9], [-1.4, 2.5, 0.75], [5.9, -1.55, 0.85], [8.3, -4.0, 0.9]].forEach(([x, z, k], i) => put(x, z, i * 1.3, k, () => M.plant(s, 1, i)));
    [[-0.95, -1.95, C.coral, 0.6], [-0.35, -1.45, C.teal, -0.5], [0.0, -2.2, C.yellow, 2.4]].forEach(([x, z, c, a]) => put(x, z, a, 0.9, () => M.beanbag(s, c)));
    s.cyl(-0.45, 0.008, -1.9, 0.95, 0.95, 0.016, '#7a4fc9', 0, 4); s.cyl(-0.45, 0.012, -1.9, 0.72, 0.72, 0.016, '#f4c95d', 0, 4);
    s.cyl(-0.5, 0.008, 1.5, 0.82, 0.82, 0.016, '#3d4d8a', 0, 4); s.cyl(-0.5, 0.012, 1.5, 0.68, 0.68, 0.016, '#6f86d6', 0, 4);
    // foredeck: helipad, anchor gear
    s.cyl(9.7, 0.008, -1.7, 1.25, 1.25, 0.016, '#31406a'); s.cyl(9.7, 0.012, -1.7, 1.12, 1.12, 0.016, C.yellow); s.cyl(9.7, 0.016, -1.7, 1.02, 1.02, 0.016, '#31406a');
    s.save().at(9.7, 0.03, -1.7).ry(0.4).rx(-Math.PI / 2); s.label(0, 0, 0, 3.4, 1.5, 8, C.yellow, 0.3); s.restore();
    [[9.9, 2.6], [10.6, 2.2]].forEach(([x, z], i) => { for (let k = 0; k < 4; k++) s.torus(x, 0.05 + k * 0.075, z, 0.3 - i * 0.05, 0.05, i ? C.coral : C.woodLite); });
    LAMPS.forEach(([x, z]) => { s.save().at(x, 0, z).ry(z > 0 ? Math.PI : 0); M.lamp(s, 0); s.restore(); });
    r.setStatic(s);
  }

  // ------------------------------------------------------------ helpers --
  const at3 = (x, y) => PATH.toBoard(x, y);
  function bit(o) { if (bits.length < 420) bits.push(Object.assign({ kind: 'cube', vx: 0, vy: 0, vz: 0, g: 9, size: 0.06, color: C.white, e: 0, spin: rnd(-8, 8), a: rnd(0, 6), age: 0, life: 1 }, o)); }
  function burst(n, fn) { for (let i = 0; i < n; i++) bit(fn(i, Math.random() * TAU)); }
  function light(x, y, z, color, power, radius, life) { flashes.push({ x, y, z, c: GL.rgb(color), power, radius, life, max: life }); if (flashes.length > 14) flashes.shift(); }
  const CONFETTI = [C.coral, C.yellow, C.teal, C.blue, C.purple, '#ff8fc7'];
  function firework() {
    const x = rnd(-8, 9), y = rnd(4.5, 7.5), z = rnd(-7, 1), c = CONFETTI[Math.floor(rnd(0, 6))];
    light(x, y, z, c, 5, 12, 0.5);
    for (let i = 0; i < 34; i++) { const a = rnd(0, TAU), b = Math.acos(rnd(-1, 1)), v = rnd(2.6, 3.6); bit({ kind: 'spark', x, y, z, vx: cos(a) * sin(b) * v, vy: cos(b) * v, vz: sin(a) * sin(b) * v, g: 1.6, drag: 1.6, size: 0.11, color: c, life: rnd(0.8, 1.4) }); }
  }
  function confetti(n) { burst(n, (i, a) => ({ kind: 'flat', x: rnd(-8, 9), y: rnd(4, 7), z: rnd(-5, 5), vx: rnd(-0.5, 0.5), vy: rnd(-1, 1), vz: rnd(-0.5, 0.5), g: 1.4, drag: 1.2, size: rnd(0.07, 0.12), color: CONFETTI[i % 6], life: rnd(2.2, 3.8), e: 0.3 })); }

  // Cosmetic reactions to things the simulation announces via Core.emit.
  const ON = {
    resize() { resize(); },
    coins(o) { const p = at3(o.x, o.y); burst(o.n, (i, a) => ({ kind: 'coin', x: p.x, y: o.h, z: p.z, vx: cos(a) * 0.9, vy: rnd(2.4, 3.8), vz: sin(a) * 0.9, size: 0.085, color: C.gold, e: 0.7, life: 0.85 })); },
    kill(e) {
      const p = at3(e.x, e.y); light(p.x, 0.6, p.z, e.glow, 1.6, 2.6, 0.22);
      burst(3, (i, a) => ({ kind: 'coin', x: p.x, y: 0.3, z: p.z, vx: cos(a) * 1.1, vy: rnd(3, 4.4), vz: sin(a) * 1.1, size: 0.08, color: C.gold, e: 0.7, life: 0.9 }));
      burst(e.type === 'incident' ? 12 : 6, (i, a) => ({ kind: 'puff', x: p.x, y: 0.25, z: p.z, vx: cos(a) * rnd(0.4, 1.3), vy: rnd(0.3, 1.2), vz: sin(a) * rnd(0.4, 1.3), g: -0.4, drag: 3, size: rnd(0.1, 0.2), color: e.type === 'incident' ? '#5c4a55' : e.type === 'bug' ? '#a5f58a' : '#dfe9f7', life: rnd(0.35, 0.7) }));
    },
    boom(o) {
      const p = at3(o.x, o.y); light(p.x, 0.7, p.z, '#ffab40', 4, 4.5, 0.32);
      burst(9, (i, a) => ({ kind: 'puff', x: p.x, y: 0.2, z: p.z, vx: cos(a) * rnd(0.8, 2.4), vy: rnd(0.6, 2), vz: sin(a) * rnd(0.8, 2.4), g: -0.3, drag: 3.4, size: rnd(0.16, 0.3), color: i % 3 ? '#ffd08a' : '#ff8a3a', e: i % 3 ? 0.4 : 1.6, life: rnd(0.3, 0.6) }));
      for (let i = 0; i < 2; i++) bit({ kind: 'glow', x: p.x, y: 0.4, z: p.z, g: 0, size: 1.5, color: '#ff9a3a', life: 0.18, e: 2.2 });
    },
    leak(e) { hit = 1; hurt = 1; const p = at3(e.x, e.y); light(p.x, 0.8, p.z, '#ff4030', 5, 5, 0.5); burst(16, (i, a) => ({ kind: 'puff', x: p.x, y: 0.5, z: p.z, vx: cos(a) * 2, vy: rnd(0.5, 2.4), vz: sin(a) * 2, g: 0, drag: 3, size: rnd(0.12, 0.26), color: i % 2 ? '#ff6a4d' : '#46384a', e: i % 2 ? 1 : 0, life: rnd(0.4, 0.9) })); },
    hire(o) { o.tower._born = time; const p = at3(o.x, o.y); burst(14, (i, a) => ({ kind: 'puff', x: p.x + cos(a) * 0.3, y: 0.08, z: p.z + sin(a) * 0.3, vx: cos(a) * 1.5, vy: 0.3, vz: sin(a) * 1.5, g: -0.2, drag: 4, size: rnd(0.09, 0.17), color: '#fff3dc', life: rnd(0.35, 0.6) })); },
    promote(o) { o.tower._born = time - 0.12; const p = at3(o.x, o.y); light(p.x, 1, p.z, C.gold, 4, 3.5, 0.6); burst(22, (i, a) => ({ kind: 'spark', x: p.x + cos(a) * 0.4, y: 0.1, z: p.z + sin(a) * 0.4, vy: rnd(1.4, 3.2), g: 0, drag: 0.7, size: 0.09, color: i % 3 ? C.gold : '#ffffff', life: rnd(0.6, 1.2) })); },
    funding() { party = 2.6; confetti(110); },
    allHands(a) { const p = at3(a.x, a.y); light(p.x, 2, p.z, C.gold, 7, 11, 0.9); },
    lightning(o) { flashes.push(o); }
  };

  // ------------------------------------------------------------- resize --
  function resize() {
    const w = window.innerWidth, h = window.innerHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(2, Math.round(w * dpr * scale)); canvas.height = Math.max(2, Math.round(h * dpr * scale));
    overlay.width = Math.round(w * dpr); overlay.height = Math.round(h * dpr);
    ox.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (r) r.resize(canvas.width, canvas.height);
    Camera.cinePose = titlePose(w, h);
  }
  // Keep it smooth: trade resolution for frame rate on weaker machines.
  function tune(dt) {
    if (document.hidden || dt > 0.12 || dt <= 0) return;
    if (dt > 0.024) { slowFrames++; fastFrames = 0; } else { fastFrames++; if (fastFrames > 30) slowFrames = 0; }
    if (slowFrames > 45 && scale > 0.5) { scale = Math.max(0.5, scale - 0.15); slowFrames = 0; resize(); }
  }

  // The title-screen shot: low over the water, ship under way.
  function titlePose(w, h) {
    const wide = w / h > 1.05;
    return wide ? { tx: 1.5, ty: 1.2, tz: 0, dist: 35, yaw: 0.86, pitch: 0.16, shiftX: 0.34, shiftY: -0.2 } : { tx: 1.5, ty: 1, tz: 0, dist: 37, yaw: 0.98, pitch: 0.2, shiftX: 0, shiftY: -0.08 };
  }
  function drawTitle(b, alpha) {
    const W = Camera.viewportW, H = Camera.viewportH, wide = W / H > 1.05, D = 12;
    const px = 2 * b.tanX * D / W; // board units per CSS pixel at depth D
    const width = wide ? Math.min(620, W * 0.42) : Math.min(460, W * 0.84), left = wide ? W * 0.07 : (W - width) / 2, top = H * (wide ? 0.12 : 0.09);
    const line = (word, k, cxPx, cyPx, colors) => {
      const x = ((cxPx / W) * 2 - 1 - b.shiftX) * b.tanX * D, y = (1 - (cyPx / H) * 2 - b.shiftY) * b.tanY * D + (1 - alpha) * 7;
      d.save();
      const R = b.right, U = b.up, F = b.forward, e = b.eye;
      d.m = [R[0], U[0], -F[0], e[0] + F[0] * D + R[0] * x + U[0] * y, R[1], U[1], -F[1], e[1] + F[1] * D + R[1] * x + U[1] * y, R[2], U[2], -F[2], e[2] + F[2] * D + R[2] * x + U[2] * y];
      d.sc(k); d.ry(wide ? 0.13 : 0).rx(-0.04); M.word(d, word, time, colors); d.restore();
    };
    const k2 = width * px / (M.wordWidth('HAPPENS') + 1), k1 = k2 * 1.55, h2 = 5.6 * k2 / px, h1 = 5.6 * k1 / px;
    const w1 = M.wordWidth('SHIP') * k1 / px;
    line('SHIP', k1, wide ? left + w1 / 2 : W / 2, top + h1 / 2, [C.coral, C.yellow, C.teal, C.blue]);
    line('HAPPENS', k2, left + width / 2, top + h1 + h2 * 0.62, [C.white]);
  }

  // ----------------------------------------------------- the crew, sea... --
  const demo = { towers: [], enemies: [], built: false };
  function demoScene(dt) { // the ship is staffed and busy behind the title
    if (!demo.built) {
      demo.built = true; const D = CFG.DESK_POSITIONS;
      [['engineer', 0, 2], ['qa', 1, 3], ['sre', 2, 3], ['pm', 3, 4], ['engineer', 6, 4], ['sre', 7, 2], ['qa', 10, 4], ['engineer', 11, 3], ['pm', 9, 2]].forEach(([type, i, level]) => { const t = new G.Entities.Tower(type, D[i].col, D[i].row, PATH.cellCenter(D[i].col, D[i].row)); t.level = level; demo.towers.push(t); });
      ['bug', 'bug', 'competitor', 'incident', 'bug', 'competitor'].forEach((type, i) => { const e = new G.Entities.Enemy(type, PATH.waypoints, 0); for (let k = 0; k < 40 + i * 90; k++) e.update(0.05); demo.enemies.push(e); });
    }
    demo.enemies.forEach((e) => { e.update(dt); if (e.reachedEnd) { e.reachedEnd = false; e.wpIndex = 0; e.x = e.waypoints[0].x; e.y = e.waypoints[0].y; } });
    demo.towers.forEach((t, i) => { t.fireAnim = Math.max(0, 1 - ((time * 0.7 + i * 0.37) % 1) * 4); });
  }

  function drawTower(t, gt, core, base, dt) {
    const p = at3(t.x, t.y), stunned = t.stunTimer > 0;
    let want = 0;
    if (t.aimAt && t.fireAnim > 0) { const q = at3(t.aimAt.x, t.aimAt.y); t._want = Math.atan2(q.x - p.x, q.z - p.z) - base; t._hold = gt + 1.2; }
    if (t._hold > gt) want = t._want;
    let diff = (want - (t._aim || 0)) % TAU; if (diff > Math.PI) diff -= TAU; if (diff < -Math.PI) diff += TAU;
    t._aim = (t._aim || 0) + diff * Math.min(1, dt * 14);
    const age = time - (t._born === undefined ? -9 : t._born), pop = age < 0.5 ? 1 + sin(Math.min(1, age / 0.5) * Math.PI * 2.2) * 0.28 * (1 - age / 0.5) : 1, hov = core.hoverTarget && core.hoverTarget.tower === t ? 0.06 : 0;
    d.save().at(p.x, age < 0.18 ? (0.18 - age) * 6 : 0, p.z).ry(base).sc((2 - pop) * (1 + hov), pop * (1 + hov), (2 - pop) * (1 + hov));
    d.gray = stunned ? 0.85 : 0; d.flash = hov ? 0.08 : 0;
    d.cyl(0, 0.012, 0.0, 0.62, 0.62, 0.024, C.ink); d.torus(0, 0.02, 0, 0.62, 0.022, M.ROLE[t.type], 0.9 + t.fireAnim * 2);
    M.teammate(d, { type: t.type, level: t.level, t: gt + t.seed, aim: t._aim, fire: t.fireAnim, seed: t.seed });
    d.gray = 0; d.flash = 0;
    if (stunned) { for (let i = 0; i < 6; i++) { const k = (gt * 1.6 + i / 6) % 1; d.ell(sin(i * 3) * 0.1, 1.05 + k * 0.35, cos(i * 3) * 0.1, 0.09 * (1 - k), 0.14 * (1 - k), 0.09 * (1 - k), i % 2 ? '#ff7b2e' : '#ffd23d', 2.6); } d.glow(0, 1.15, 0, 0.5, '#ff8a2e', 0.8); }
    let y = 1.42 + t.level * 0.04;
    if (core.ceoBonusesTimer > 0 && t.type !== 'coffee' && core.towers.includes(t)) { d.save().at(t.coffeeBuffTimer > 0 ? -0.15 : 0, y + sin(gt * 3 + t.seed) * 0.04, 0).ry(gt * 3).rx(Math.PI / 2); d.cyl(0, 0, 0, 0.12, 0.12, 0.04, C.gold, 0.8); d.torus(0, 0, 0, 0.115, 0.02, '#ffe48a', 0.8); d.restore(); }
    if (t.coffeeBuffTimer > 0) { d.save().at(core.ceoBonusesTimer > 0 ? 0.17 : 0, y - 0.06 + sin(gt * 3 + t.seed + 2) * 0.04, 0).sc(2.4); M.mug(d, C.purple, gt); d.restore(); }
    d.restore();
  }

  function drawEnemy(e, gt, dt) {
    const p = at3(e.x, e.y), q = at3(e.x + e.dir.x, e.y + e.dir.y), want = Math.atan2(q.x - p.x, q.z - p.z);
    if (e._yaw === undefined) { e._yaw = want; e._age = 0; }
    e._age += dt;
    let diff = (want - e._yaw) % TAU; if (diff > Math.PI) diff -= TAU; if (diff < -Math.PI) diff += TAU;
    e._yaw += diff * Math.min(1, dt * 9);
    const k = Math.min(1, 0.3 + e._age * 2.2), sq = e.hitFlash > 0 ? e.hitFlash / 0.14 : 0;
    d.save().at(p.x, 0.03, p.z).ry(e._yaw).sc(k * (1 + sq * 0.12), k * (1 - sq * 0.14), k * (1 + sq * 0.12));
    d.flash = sq * 0.55;
    M[e.type](d, { t: gt + e.seed, phase: e.walkPhase * (e.type === 'bug' ? 2 : 1.5), slow: e.slowTimer > 0, seed: e.seed });
    d.flash = 0; d.restore();
  }

  function bolt(a, b, color, core2, strength) {
    const n = 7, dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, len = Math.hypot(dx, dy, dz), j = Math.min(0.32, len * 0.1);
    let px = a.x, py = a.y, pz = a.z;
    for (let i = 1; i <= n; i++) {
      const t = i / n, o = i === n ? 0 : j, x = a.x + dx * t + rnd(-o, o), y = a.y + dy * t + rnd(-o, o), z = a.z + dz * t + rnd(-o, o);
      d.limb(px, py, pz, x, y, z, 0.017, core2, 5 * strength);
      d.layer = 1; d.limb(px, py, pz, x, y, z, 0.055, color, 0.55 * strength); d.layer = 0;
      if (i < n) d.glow(x, y, z, 0.32, color, 0.35 * strength);
      px = x; py = y; pz = z;
    }
    d.glow(b.x, b.y, b.z, 0.7, color, 1.3 * strength); d.glow(a.x, a.y, a.z, 0.4, color, 0.9 * strength);
  }

  function groundRing(p, radius, color, e, spin) {
    const n = Math.max(14, Math.round(radius * 11));
    for (let i = 0; i < n; i++) { const a = i / n * TAU + spin; d.save().at(p.x + cos(a) * radius, 0.05, p.z + sin(a) * radius).ry(-a); d.box(0, 0, 0, 0.035, 0.025, radius * TAU / n * 0.56, color, 0.01, e); d.restore(); }
    d.layer = 1; d.cyl(p.x, 0.045, p.z, radius, radius, 0.004, color, 0.075); d.layer = 0;
  }

  function drawEffects(core, gt) {
    for (const fx of core.effects) {
      const a = Math.max(0, fx.life / fx.maxLife);
      if (fx.type === 'lightning') { const f = at3(fx.from.x, fx.from.y), t = at3(fx.to.x, fx.to.y); bolt({ x: f.x, y: fx.from.h, z: f.z }, { x: t.x, y: fx.to.h, z: t.z }, fx.glow, '#ffffff', 0.4 + a * 0.6); if (!fx._lit) { fx._lit = true; light(t.x, 0.7, t.z, fx.glow, 2.4, 3, 0.2); } }
      else if (fx.type === 'flash') { const p = at3(fx.x, fx.y); d.glow(p.x, 0.4, p.z, fx.r / 34 * (1.4 - a * 0.4), fx.color, 1.6 * a); }
      else if (fx.type === 'ring') { const p = at3(fx.x, fx.y), rr = fx.maxRadius / PX * (1.05 - a * 0.85); d.torus(p.x, 0.1, p.z, rr, 0.05 * a + 0.008, fx.color, 2.2 * a); d.layer = 1; d.cyl(p.x, 0.09, p.z, rr, rr, 0.006, fx.color, 0.35 * a); d.layer = 0; }
      else if (fx.type === 'cashFly' || fx.type === 'coffeeFly') {
        const k = 1 - a, f = at3(fx.x, fx.y), t = at3(fx.targetX, fx.targetY), x = lerp(f.x, t.x, k), z = lerp(f.z, t.z, k), y = 1.1 + sin(Math.PI * k) * 1.5;
        d.save().at(x, y, z).ry(gt * 9);
        if (fx.type === 'cashFly') { d.box(0, 0, 0, 0.32, 0.14, 0.16, '#4fcf74', 0.03, 0.3); d.box(0, 0, 0, 0.09, 0.15, 0.17, '#f4ffe8', 0.02, 0.2); d.glow(0, 0, 0, 0.4, '#5fe37f', 0.6); } else { d.sc(2.7); M.mug(d, C.purple); }
        d.restore();
      }
    }
    for (const p of core.projectiles) {
      const q = at3(p.x, p.y);
      if (p.kind === 'lob') { d.save().at(q.x, p.h, q.z).ry(gt * 6).rx(gt * 11).sc(0.95); d.at(0, -0.14, 0); M.extinguisher(d, 1); d.restore(); d.glow(q.x, p.h, q.z, 0.4, '#ffb347', 0.7); if (Math.random() < 0.7) bit({ kind: 'puff', x: q.x, y: p.h, z: q.z, g: -0.2, size: 0.09, color: '#fff1d6', life: 0.35 }); }
      else { d.save().at(q.x, p.h, q.z).ry(gt * 14).rx(gt * 10); M.keycap(d, 0.06 + (p.level || 1) * 0.008, C.blue); d.restore(); d.glow(q.x, p.h, q.z, 0.42, '#4d9bff', 0.9); if (Math.random() < 0.8) bit({ kind: 'spark', x: q.x, y: p.h, z: q.z, g: 0, size: 0.09, color: '#4d9bff', life: 0.22 }); }
    }
    for (const p of core.particles) { const q = at3(p.x, p.y), k = p.life / p.maxLife, s = p.size * 2 * Math.min(1, k * 2); d.save().at(q.x, p.h, q.z).ry(p.vx * 0.05 + gt * 5).rx(gt * 7); d.box(0, 0, 0, s, s, s, p.color, s * 0.25, 0.8); d.restore(); }
  }

  function drawBits(dt) {
    for (const b of bits) {
      b.age += dt; const k = b.age / b.life; if (k >= 1) continue;
      const drag = Math.exp(-(b.drag || 0) * dt); b.vx *= drag; b.vy = b.vy * drag - b.g * dt; b.vz *= drag;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      if (b.y < 0.04 && b.kind !== 'drop' && Math.abs(b.z) < 5.6 && b.x > -11 && b.x < 13) { b.y = 0.04; b.vy *= -0.4; b.vx *= 0.7; b.vz *= 0.7; }
      const s = b.size, fade = 1 - k;
      if (b.kind === 'coin') { d.save().at(b.x, b.y, b.z).ry(b.a + b.age * b.spin).rx(Math.PI / 2); d.cyl(0, 0, 0, s, s, 0.03, b.color, b.e); d.restore(); }
      else if (b.kind === 'puff') d.ball(b.x, b.y, b.z, s * (0.6 + k * 0.9) * Math.sqrt(fade), b.color, b.e);
      else if (b.kind === 'spark' || b.kind === 'glow') d.glow(b.x, b.y, b.z, s * (b.kind === 'glow' ? 1 : 1.6), b.color, (b.kind === 'glow' ? b.e : 2.4) * fade);
      else if (b.kind === 'flat') { d.save().at(b.x, b.y, b.z).ry(b.a + b.age * b.spin * 0.4).rx(b.age * b.spin); d.box(0, 0, 0, s, 0.008, s * 1.5, b.color, 0.003, b.e); d.restore(); }
      else if (b.kind === 'drop') d.ball(b.x, b.y, b.z, s * fade, b.color, b.e);
    }
    bits = bits.filter((b) => b.age < b.life);
  }

  function drawWorld(core, gt, dt, base) {
    const night = sky.night, sea = -1.55 + sink * 2.6;
    LAMPS.forEach(([x, z], i) => { const s = z > 0 ? -1 : 1, on = night > 0.3 || sky.storm > 0.4 ? 1 : 0.12, fl = sky.storm > 0.5 && sin(time * 31 + i * 9) > 0.93 ? 0.3 : 1; d.ball(x, 1.015, z + 0.17 * s, 0.062, '#ffd98a', 0.4 + on * 4.5 * fl); if (on === 1) d.glow(x, 1.0, z + 0.17 * s, 0.9, '#ffc56b', 0.55 * fl); });
    // conveyor chevrons
    const T = PATH.TURNS.map(([c, q]) => [c - 7.5, q - 4.5]); let off = (gt * 0.9) % 0.8;
    for (let i = 0; i < T.length - 1; i++) {
      const [ax, az] = T[i], [bx, bz] = T[i + 1], len = Math.abs(bx - ax) + Math.abs(bz - az), ux = (bx - ax) / len, uz = (bz - az) / len, yaw = Math.atan2(ux, uz); let s = off;
      for (; s < len; s += 0.8) { d.save().at(ax + ux * s, 0.034, az + uz * s).ry(yaw); [-1, 1].forEach((k) => { d.save().at(k * 0.075, 0, 0).ry(k * -0.85 + Math.PI / 2); d.box(0, 0, 0, 0.2, 0.012, 0.05, '#25f2c8', 0.004, 0.55); d.restore(); }); d.restore(); }
      off = s - len;
    }
    spawnGlow = Math.max(0, spawnGlow - dt * 1.5);
    d.save().at(-7.55, 0, -3.5); M.backlog(d, gt, spawnGlow); d.restore();
    d.save().at(7.5, 0, 3.5).ry(base); M.product(d, { t: gt, stage: core.waves.stageIndex, health: core.runwayRatio, hit }); d.restore();
    d.save().at(1.55, 0, -2.05).ry(0.12).sc(0.95); M.pingpong(d, gt); d.restore();
    d.save().at(-5.0, 0, -2.0); M.hotTub(d, gt); d.restore();
    // figurehead: floats when the company doesn't
    d.save().at(11.35, Math.max(0, sea + 0.05 + sin(time * 1.3) * 0.1 * sink), 0).ry(Math.PI / 2 + sin(time * 0.7) * 0.04 * (1 + sink * 4)).rz(sin(time * 0.9) * 0.05 * sink).sc(0.92); M.duck(d, { shades: core.waves.stageIndex === 2 || core.waves.stageIndex === 5, hat: core.waves.stageIndex >= 3 && core.waves.stageIndex !== 5, nod: sin(time * 1.1) * 0.03, turn: sin(time * 0.45) * 0.12 }); d.restore();
    // courier drone over the helipad
    { const h = 1.1 + sin(time * 0.6) * 0.45; d.save().at(9.7, h, -1.7).ry(time * 0.4); d.box(0, 0, 0, 0.3, 0.1, 0.3, C.white, 0.045); d.ball(0, -0.02, 0.15, 0.04, '#39d6ff', 2); [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([x, z]) => { d.limb(0, 0, 0, x * 0.25, 0.04, z * 0.25, 0.018, C.ink); d.save().at(x * 0.25, 0.08, z * 0.25).ry(time * 40 * x); d.box(0, 0, 0, 0.3, 0.008, 0.028, C.coral, 0.003); d.restore(); }); d.at(0, -0.24, 0).sc(0.75); d.box(0, 0, 0, 0.26, 0.24, 0.26, '#d6a366', 0.015); d.box(0, 0, 0, 0.27, 0.245, 0.05, C.teal, 0.01); d.restore(); }
    // stern: smoke, radar, pennant, bunting
    for (let i = 0; i < 8; i++) { const k = (time * 0.22 + i / 8) % 1; d.ball(-10.6 - k * 3.6, 3.3 + k * 2.1 + sin(i * 4 + time) * 0.08, 2.35 + sin(i * 2.4) * k * 0.7, (0.16 + k * 0.5) * (1 - k * k), sky.storm > 0.5 ? '#6a7485' : '#f4f1ea', 0.05); }
    d.save().at(-10.7, 5.1, -0.9).ry(time * 1.5); d.box(0, 0, 0, 0.09, 0.14, 1.0, C.white, 0.04); d.box(0.05, 0, 0, 0.03, 0.05, 0.9, C.coral, 0.01); d.restore();
    for (let i = 0; i < 9; i++) { const w = sin(time * 6 - i * 0.7) * 0.035 * i; d.save().at(-10.78 - i * 0.13, 4.72 - i * 0.004, -0.9 + w).ry(cos(time * 6 - i * 0.7) * 0.4); d.box(0, 0, 0, 0.15, 0.56 - i * 0.045, 0.02, i % 2 ? C.coral : C.yellow, 0.005); d.restore(); }
    const bx = [[-10.7, 4.2, -0.9], [-2.2, 1.35, -5.2], [4.2, 1.35, -5.2], [11.2, 1.4, -2.9]];
    for (let s = 0; s < 3; s++) for (let i = 0; i < 13; i++) { const k = i / 13, a = bx[s], b = bx[s + 1], sag = 4 * k * (1 - k) * (s ? 0.42 : 1.1), x = lerp(a[0], b[0], k), y = lerp(a[1], b[1], k) - sag, z = lerp(a[2], b[2], k); const lit = night > 0.35 ? 3.4 : 0.25; if (i % 2) d.ball(x, y, z, 0.05, CONFETTI[(i + s * 2) % 6], lit); else { d.save().at(x, y - 0.09, z).ry(-Math.atan2(b[2] - a[2], b[0] - a[0])).rx(sin(time * 2.4 + i) * 0.35); d.box(0, 0, 0, 0.17, 0.19, 0.012, CONFETTI[(i + s) % 6], 0.004, 0.1); d.restore(); } if (lit > 1 && i % 2) d.glow(x, y, z, 0.26, CONFETTI[(i + s * 2) % 6], 0.5); }
    // the wide world drifting past
    const drift = (sp, span, o) => ((time * sp + o) % span) - span / 2;
    [[-34, 0, 150, 1.4], [-46, 1, 190, 1.25], [44, 0, 210, 1.7], [-62, 0, 230, 2.2]].forEach(([z, kind, span, k], i) => { const x = -drift(2.1, span, i * 61 + 38); if (Math.abs(x) < 100) { d.save().at(x, sea - 0.2, z).sc(k).ry(i); M.island(d, kind, time, night); d.restore(); } });
    [[-15, 70, 0], [13.5, 84, 44]].forEach(([z, span, o]) => { const x = -drift(2.6, span, o); d.save().at(x, sea - 0.15 + sin(time * 1.2 + o) * 0.14, z).sc(0.85); M.buoy(d, time + o, 0.3 + night); d.restore(); });
    if (sky.storm < 0.5) for (let i = 0; i < 3; i++) { const cyc = (time * 0.36 + i * 0.13) % 3.4; if (cyc < 1.15) { const k = cyc / 1.15, z = 9.4 + i * 1.5, x = -3 + i * 2.2 + k * 5.4; d.save().at(x, sea + sin(k * Math.PI) * 2.3 - 0.75, z).ry(Math.PI / 2).rx(-1.0 + k * 2).sc(0.8); M.dolphin(d); d.restore(); if (Math.random() < 0.8 && (k < 0.16 || k > 0.84)) for (let j = 0; j < 3; j++) bit({ kind: 'drop', x: x + rnd(-0.4, 0.4), y: sea + 0.1, z: z + rnd(-0.3, 0.3), vx: rnd(-1.2, 1.2), vy: rnd(1.5, 3.4), vz: rnd(-1, 1), size: rnd(0.05, 0.12), color: '#e8fbff', e: 0.3, life: 0.7 }); } }
    if (sky.storm < 0.5) for (let i = 0; i < 4; i++) { const a = time * (0.22 + i * 0.03) + i * 1.7, R = 12.5 + i * 1.6; d.save().at(cos(a) * R + 1, 4.2 + i * 0.6 + sin(time + i) * 0.4, sin(a) * R * 0.8 - 2).ry(-a).rz(0.3).sc(1.3); M.gull(d, time + i * 2); d.restore(); }
    // storm: rain and distant lightning
    if (sky.storm > 0.05) { const n = Math.round(170 * sky.storm); for (let i = 0; i < n; i++) { const h1 = (i * 0.6180339) % 1, h2 = (i * 0.7548776) % 1, y = 9 - ((time * 15 + i * 1.37) % 10.5), x = -13 + h1 * 29 - (9 - y) * 0.18; d.layer = 1; d.box(x, y, -9 + h2 * 19, 0.012, 0.5, 0.012, '#a8d4ff', 0.004, 0.5); d.layer = 0; } }
  }

  // ------------------------------------------------------------- overlay --
  const FONT = 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Nunito", system-ui, sans-serif';
  function text(s, x, y, size, color, alpha, stroke) {
    ox.globalAlpha = alpha === undefined ? 1 : alpha; ox.font = `900 ${size}px ${FONT}`; ox.textAlign = 'center'; ox.textBaseline = 'middle'; ox.lineJoin = 'round';
    ox.lineWidth = stroke || Math.max(3, size * 0.26); ox.strokeStyle = '#141b33'; ox.strokeText(s, x, y); ox.fillStyle = color; ox.fillText(s, x, y); ox.globalAlpha = 1;
  }
  function drawOverlay(core, b) {
    const W = Camera.viewportW, H = Camera.viewportH; ox.clearRect(0, 0, W, H);
    if (core.state === 'start' || Camera.cine > 0.5) return;
    const ui = clamp(Math.sqrt(Camera.zoom) * Math.min(1, W / 900 + 0.35), 0.62, 1.5);
    const px = (x, y, h) => { const p = at3(x, y); return Camera.project(p.x, h, p.z, b); };
    for (const e of core.enemies) {
      if (e.hp >= e.maxHp || e.dead) continue;
      const s = px(e.x, e.y, e.type === 'incident' ? 1.35 : e.type === 'competitor' ? 0.95 : 0.8), w = (e.type === 'incident' ? 46 : 32) * ui, h = 6 * ui, k = clamp(e.hp / e.maxHp, 0, 1);
      ox.fillStyle = '#141b33'; ox.beginPath(); ox.roundRect(s.x - w / 2 - 2, s.y - h / 2 - 2, w + 4, h + 4, h); ox.fill();
      ox.fillStyle = k > 0.55 ? '#4fe07f' : k > 0.28 ? '#ffc532' : '#ff5d4d'; ox.beginPath(); ox.roundRect(s.x - w / 2, s.y - h / 2, Math.max(h, w * k), h, h / 2); ox.fill();
    }
    const an = PATH.ceoAnchor, cs = px(an.x, an.y, 0); text(core.ceoDisplayName, cs.x, cs.y + 26 * ui, 12 * ui, '#fff3d6');
    const tag = core.selectedTower || (core.hoverTarget && core.hoverTarget.tower);
    if (tag) { const s = px(tag.x, tag.y, 0); text(tag.rank, s.x, s.y + 28 * ui, 13 * ui, tag.def.glow); }
    for (const fx of core.effects) {
      const a = Math.max(0, fx.life / fx.maxLife);
      if (fx.type === 'floatText') { const s = px(fx.x, fx.y, fx.h + (1 - a) * 0.8), pop = Math.min(1, (fx.maxLife - fx.life) / 0.12); text(fx.text, s.x, s.y, (13 + 6 * (1 - pop)) * ui, fx.color === '#ff6b6b' ? '#ff8a78' : '#8dffa9', Math.min(1, a * 2.2)); }
      else if (fx.type === 'bigPayday') { const age = fx.maxLife - fx.life, pop = age < 0.35 ? 1 + sin(age / 0.35 * Math.PI) * 0.3 : 1; text(fx.text, W / 2, H * 0.36 - (1 - a) * 40, Math.min(92, W * 0.12) * pop * Math.min(1, age / 0.12), fx.color || '#ffd64a', Math.min(1, a * 3), Math.min(20, W * 0.025)); }
    }
  }

  // --------------------------------------------------------------- frame --
  function shadowMatrix(dir) {
    const f = dir.map((v) => -v), rx = norm([f[2], 0, -f[0]].map((v) => -v)), u = [rx[1] * f[2] - rx[2] * f[1], rx[2] * f[0] - rx[0] * f[2], rx[0] * f[1] - rx[1] * f[0]];
    const S = 1 / 14.6, SZ = 1 / 34, c = [1.4, 0, 0], o = (a) => -(a[0] * c[0] + a[1] * c[1] + a[2] * c[2]);
    const U = u.map((v) => v * (u[1] < 0 ? -1 : 1));
    return new Float32Array([rx[0] * S, U[0] * S * 1.25, f[0] * SZ, 0, rx[1] * S, U[1] * S * 1.25, f[1] * SZ, 0, rx[2] * S, U[2] * S * 1.25, f[2] * SZ, 0, o(rx) * S, o(U) * S * 1.25, o(f) * SZ, 1]);
  }

  function render(core) {
    if (broken || !r) return;
    const now = performance.now() / 1000, dt = Math.min(0.05, last ? now - last : 0.016); tune(last ? now - last : 0); last = now; time += dt;
    const title = core.state === 'start', gt = title ? time : core.gameTime, moving = title || core.state === 'playing' ? dt : 0;
    // camera: title shot <-> play
    Camera.cine = title ? 1 : Math.max(0, Camera.cine - dt / (reduceMotion ? 0.01 : 1.7));
    const eased = Camera.cine, was = Camera.cine; Camera.cine = M.ease(eased);
    const stage = core.waves.stageIndex; sky = mixEnv(sky || ENVS[title ? 0 : stage], ENVS[title ? 0 : stage], Math.min(1, dt * 0.9));
    if (stageShown !== stage) stageShown = stage;
    const over = core.state === 'gameover';
    sink = lerp(sink, over && core.gameOverReason === 'bankrupt' ? 1 : 0, Math.min(1, dt * (over ? 0.55 : 6)));
    if (over && core.gameOverReason === 'acquired' && Math.random() < dt * 2.4) { firework(); confetti(6); }
    if (party > 0) { party -= dt; if (Math.random() < dt * 5) firework(); }
    hurt = Math.max(0, hurt - dt * 1.6); hit = Math.max(0, hit - dt * 2.2);
    if (sky.storm > 0.6 && !title) { lightningT -= dt; if (lightningT <= 0) { lightningT = rnd(5, 13); boltFlash = 1; if (G.Audio.thunder && core.state === 'playing') G.Audio.thunder(); } }
    boltFlash = Math.max(0, boltFlash - dt * 3.4);

    const b = Camera.basis();
    // sea-legs: a gentle roll, stronger in a storm and on the title screen
    if (!reduceMotion) {
      const roll = (sin(time * 0.62) * 0.5 + sin(time * 0.37 + 2) * 0.5) * (0.004 + 0.011 * Camera.cine + 0.007 * sky.storm + sink * 0.05), c = cos(roll), s = sin(roll), R = b.right, U = b.up;
      const right = R.map((v, i) => v * c + U[i] * s), up = U.map((v, i) => v * c - R[i] * s); b.right = right; b.up = up;
      if (core.shakeTimer > 0 && core.state === 'playing') { const m = Math.min(0.5, core.shakeTimer) * 0.42; b.eye = b.eye.map((v) => v + rnd(-m, m)); }
    }
    Camera.cine = was;
    const base = (Camera.home ? Camera.home.yaw : 0.4) * 0.75;

    d.reset(); d.right = b.right; d.up = b.up;
    drawWorld(core, gt, dt, base);
    let towers = core.towers, enemies = core.enemies;
    if (title) { demoScene(dt); towers = demo.towers; enemies = demo.enemies; }
    if (enemies.length > (render.count || 0)) spawnGlow = 1;
    render.count = enemies.length;
    towers.forEach((t) => drawTower(t, gt, core, base, dt));
    enemies.forEach((e) => drawEnemy(e, gt, moving));
    const hov = core.hoverTarget;
    CFG.DESK_POSITIONS.forEach((q, i) => {
      if (towers.some((t) => t.col === q.col && t.row === q.row)) return;
      const active = (hov && hov.type === 'desk' && hov.desk === q) || core.pendingHireDesk === q ? 1 : 0;
      d.save().at(q.col - 7.5, 0, q.row - 4.5).ry(base); M.emptyDesk(d, gt, active, i * 1.7); d.restore();
    });
    const cf = CFG.COFFEE_SPOT;
    if (!towers.some((t) => t.type === 'coffee')) { const active = (hov && hov.type === 'coffee') || core.pendingHireDesk === cf ? 1 : 0; d.save().at(cf.col - 7.5, 0, cf.row - 4.5).ry(base).sc(1 + active * 0.06); M.teammate(d, { type: 'coffee', level: 1, t: 0, broken: true }); if (!title) M.plus(d, 1.3 + sin(gt * 2.6) * 0.045, gt, '#c39bff', active); d.restore(); }
    // the CEO at the helm
    const an = at3(PATH.ceoAnchor.x, PATH.ceoAnchor.y), casting = core.ceoAllHandsTimer > 0 || core.ceoFixBugsTimer > 0 ? 1 : 0, hc = hov && hov.type === 'ceo' ? 1.07 : 1;
    d.save().at(an.x, 0, an.z).ry(base).sc(hc * 1.12); M.ceo(d, { t: gt, state: title ? 4 : core.ceoStateIndex, gender: core.ceoGender, cast: casting });
    if (!title && core.budget >= 0 && (core.ceoAllHandsCooldown <= 0 || core.ceoBonusesCooldown <= 0 || core.ceoFixBugsCooldown <= 0)) { d.save().at(0, 1.62 + sin(gt * 3) * 0.05, -0.06).ry(gt * 2); d.cyl(0, 0.055, 0, 0.09, 0.004, 0.11, C.gold, 1.4); d.cyl(0, -0.055, 0, 0.004, 0.09, 0.11, C.gold, 1.4); d.restore(); d.glow(0, 1.62, -0.06, 0.4, C.gold, 0.7); }
    if (casting) d.glow(0, 1.1, 0, 1.7, core.ceoAllHandsTimer > 0 ? C.gold : '#5fe37f', 0.8 + sin(gt * 20) * 0.2);
    d.restore();
    // range rings
    if (core.selectedTower) { const t = core.selectedTower, p = at3(t.x, t.y); if (t.range) groundRing(p, t.range / PX, M.ROLE[t.type], 1.5, gt * 0.25); d.torus(p.x, 0.05, p.z, 0.72 + sin(gt * 5) * 0.03, 0.028, C.white, 1.4); }
    if (core.pendingHireDesk && core.hirePreview) { const def = CFG.TOWER_TYPES[core.hirePreview]; if (def && def.range) groundRing({ x: core.pendingHireDesk.col - 7.5, z: core.pendingHireDesk.row - 4.5 }, def.range / PX, M.ROLE[core.hirePreview], 1.5, gt * 0.25); }
    if (core.ceoRangePreview) groundRing(an, CFG.CEO.abilities.fixBugs.rangeByState[core.ceoStateIndex] / PX, '#5fe37f', 1.7, gt * 0.25);
    if (core.ceoFixBugsTimer > 0) groundRing(an, core.ceoFixBugsRange / PX, '#5fe37f', 1.2, gt * 0.6);
    if (!title) drawEffects(core, gt);
    drawBits(dt);
    if (Camera.cine > 0) drawTitle(b, title ? 1 : M.ease(Math.max(0, Camera.cine * 2 - 1)));

    // lights: deck lamps, the product, then the strongest flashes
    const lp = new Float32Array(32), lc = new Float32Array(32); let n = 0;
    const add = (x, y, z, radius, c, k) => { if (n < 8 && k > 0.01) { lp.set([x, y, z, radius], n * 4); lc.set([c[0] * k, c[1] * k, c[2] * k, 1], n * 4); n++; } };
    flashes.forEach((f) => { f.life -= dt; }); flashes = flashes.filter((f) => f.life > 0).sort((p, q) => q.power * q.life / q.max - p.power * p.life / p.max);
    flashes.slice(0, 3).forEach((f) => add(f.x, f.y, f.z, f.radius, f.c, f.power * f.life / f.max));
    const lampOn = Math.max(sky.night, sky.storm * 0.8);
    if (lampOn > 0.2) LAMPS.forEach(([x, z]) => add(x, 1.25, z * 0.9, 5.4, GL.rgb('#ffb45c'), lampOn * 1.9));

    const e = Object.assign({}, sky);
    if (boltFlash > 0) { const k = boltFlash * (sin(time * 60) > -0.3 ? 1 : 0.3) * 1.5; e.amb = e.amb.map((v) => v + k * 0.6); e.hor = e.hor.map((v) => v + k * 0.4); }
    r.render({ env: e, time, eye: b.eye, right: b.right, up: b.up, forward: b.forward, proj: [b.tanX, b.tanY, b.shiftX, b.shiftY], viewProj: Camera.viewProj(b, 0.5, 420), shadowVP: shadowMatrix(sky.sunDir), lightPos: lp, lightCol: lc, seaCenter: [b.eye[0] + b.forward[0] * 14, 0, b.eye[2] + b.forward[2] * 14], seaLevel: -1.55 + sink * 2.6, hurt }, d);
    drawOverlay(core, b);
  }

  // ----------------------------------------------------------- portraits --
  const SHOTS = {
    ceo: [0.52, 1.36, 0.35], person: [0.59, 1.5, 0.42], tall: [0.7, 1.72, 0.42], wide: [0.62, 1.55, 0.45], bug: [0.24, 0.86, 0.6], shark: [0.38, 1.12, 0.6], fire: [0.55, 1.42, 0.45], thing: [0.45, 1.2, 0.5], rocket: [0.64, 1.62, 0.5]
  };
  function model(key, q) {
    const [kind, a, c] = key.split('_');
    if (M.ROLE[kind]) { M.teammate(q, { type: kind, level: +a || 1, t: 1.3, aim: 0, fire: 0, seed: { engineer: 9, sre: 4, qa: 8, pm: 1, coffee: 0 }[kind] }); return kind === 'coffee' ? 'wide' : +a > 2 ? 'tall' : 'person'; }
    if (kind === 'ceo') { M.ceo(q, { t: 1.6, state: +c || 2, gender: a, wheel: false }); return 'ceo'; }
    if (kind === 'bug') { M.bug(q, { t: 0, phase: 0.4, seed: 0 }); return 'bug'; }
    if (kind === 'competitor') { M.competitor(q, { t: 0.1, phase: 0.4, seed: 0 }); return 'shark'; }
    if (kind === 'incident') { M.incident(q, { t: 0.4, phase: 0.4, seed: 0 }); return 'fire'; }
    if (kind === 'acquirer') { M.acquirer(q, 0.9); return 'wide'; }
    if (kind === 'desk') { M.emptyDesk(q, 0, 0, 1); return 'rocket'; }
    if (kind === 'product') { q.sc(0.8); M.product(q, { t: 1, stage: 3, health: 1 }); return 'rocket'; }
    if (kind === 'allHands') { q.at(-0.08, 0.45, 0).ry(-0.7).rz(0.12); q.save().rx(Math.PI / 2 - 0.15); q.cyl(0, 0.18, 0, 0.09, 0.32, 0.5, C.coral); q.torus(0, 0.43, 0, 0.32, 0.035, C.white); q.cyl(0, 0.432, 0, 0.29, 0.29, 0.01, '#8e2a26'); q.cyl(0, -0.14, 0, 0.1, 0.1, 0.16, C.white); q.restore(); q.box(0, -0.2, 0.02, 0.07, 0.26, 0.09, C.ink, 0.03); [-0.5, 0, 0.5].forEach((k) => { q.save().at(0.36 + Math.abs(k) * -0.05, 0.12 + k * 0.42, 0.34).rz(k); q.box(0.08, 0, 0, 0.17, 0.05, 0.05, C.gold, 0.024, 0.8); q.restore(); }); return 'thing'; }
    if (kind === 'bonuses') { for (let s = 0; s < 3; s++) for (let i = 0; i < 3 + s * 2; i++) q.cyl((s - 1) * 0.32 + sin(i * 3) * 0.012, 0.05 + i * 0.075, (s === 1 ? 0.16 : 0), 0.16, 0.16, 0.065, C.gold, 0.2); q.save().at(-0.12, 0.62, 0.05).rz(0.25); q.box(0, 0, 0, 0.42, 0.2, 0.14, '#4fcf74', 0.03); q.box(0, 0, 0, 0.1, 0.21, 0.15, '#f4ffe8', 0.02); q.restore(); return 'thing'; }
    if (kind === 'fixBugs') { q.at(0, 0.42, 0).rz(-0.6); q.box(0, -0.1, 0, 0.13, 0.62, 0.08, C.steel, 0.036); [-1, 1].forEach((s) => { q.save().at(s * 0.1, 0.31, 0).rz(s * -0.25); q.box(0, 0, 0, 0.11, 0.28, 0.09, C.steel, 0.036); q.restore(); }); q.torus(0, 0, 0, 0.001, 0.001, C.steel); q.box(0, -0.28, 0, 0.15, 0.24, 0.1, C.teal, 0.04); q.ball(0, 0.18, 0, 0.13, C.steel); return 'thing'; }
    return 'thing';
  }
  const shots = new Map();
  // Draws `key`'s portrait into a <canvas class="shot">, creating it if needed.
  function icon(key, into) {
    const c = into || document.createElement('canvas');
    if (!into) { c.width = c.height = 224; c.className = 'shot'; }
    if (c.dataset.key === key) return c;
    c.dataset.key = key;
    if (!r || broken) return c;
    if (!shots.has(key)) {
      const q = new GL.Drawer(), [cy, size, yaw] = SHOTS[model(key, q)], D = 9, tan = size / 2 / D, f = [-sin(yaw) * cos(0.2), -sin(0.2), -cos(yaw) * cos(0.2)];
      const b = { forward: f, right: [cos(yaw), 0, -sin(yaw)], up: [-sin(yaw) * sin(0.2), cos(0.2), -cos(yaw) * sin(0.2)], tanX: tan, tanY: tan, shiftX: 0, shiftY: 0, eye: [-f[0] * D, cy - f[1] * D, -f[2] * D] };
      const lit = env([-0.45, 0.8, 0.75], '#fff1dc', 2.5, '#c5d4ff', 0.95, '#c9a08f', 0.6, '#000000', '#000000', '#000000', '#000000', 0, 0, 0, 1);
      const store = document.createElement('canvas'); store.width = store.height = 384;
      r.portrait(q, { env: lit, time: 1, eye: b.eye, viewProj: Camera.viewProj(b, 1, 30), shadowVP: shadowMatrix(lit.sunDir), lightPos: new Float32Array(32), lightCol: new Float32Array(32) }, store);
      shots.set(key, store);
    }
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.clearRect(0, 0, c.width, c.height); x.drawImage(shots.get(key), 0, 0, c.width, c.height);
    return c;
  }

  function init() {
    ox = overlay.getContext('2d');
    try { r = GL.create(canvas); } catch (e) { console.error(e); r = null; }
    if (!r) return false;
    d = new GL.Drawer();
    resize(); buildStatic();
    Camera.cine = 1;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); broken = true; });
    canvas.addEventListener('webglcontextrestored', () => { r = GL.create(canvas); shots.clear(); resize(); buildStatic(); broken = false; });
    return true;
  }

  G.View = { init, render, icon, on: (name, data) => { if (r && ON[name]) ON[name](data); }, get scale() { return scale; }, get env() { return sky; } };
})();
