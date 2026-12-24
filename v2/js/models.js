// Every model in the game, sculpted in code from rounded boxes, cylinders,
// tori and capsules (see js/gl.js's Drawer). Each function draws ONE thing at
// the origin, standing on y=0 and facing +z, in units where 1 = one board
// cell. Animation is just maths on the `t` that gets passed in — there are
// no keyframes, sprites or files.
(function () {
  const TAU = Math.PI * 2;
  const sin = Math.sin, cos = Math.cos, abs = Math.abs, max = Math.max, min = Math.min;
  const clamp = (v, a, b) => max(a, min(b, v));
  const ease = (t) => t * t * (3 - 2 * t);

  const C = {
    ink: '#1b2440', white: '#fff8ea', paper: '#fdf3dc', steel: '#8fa0b5', dark: '#2a3350', black: '#141a2c',
    wood: '#b9763d', woodDark: '#7c4a26', woodLite: '#e2a869', gold: '#ffc532', coral: '#ff5d4d', red: '#e2382f',
    teal: '#19c8b0', blue: '#3d86ff', orange: '#ff9330', yellow: '#ffcf3f', purple: '#9a6bf2', green: '#43c465',
    leaf: '#2fae5a', leaf2: '#53cf6c', pot: '#e8703f', glass: '#9fe3ff', skin: '#f2bd94'
  };
  const SKINS = ['#ffd2ae', '#f0b48a', '#d99466', '#a8683f', '#7a4629', '#ffdcc4'];
  const HAIRS = ['#2b1b16', '#5b341c', '#a4632b', '#e8b04b', '#1d2238', '#c4492d', '#6d6f7d'];

  // --------------------------------------------------------------- people --
  // o: { skin, hair, hairStyle, shirt, pants, sleeve, t, phase, seated,
  //      armL, armR ([x,y,z] hand targets), mood, extra(d) on the head }
  function person(d, o) {
    const t = o.t || 0, ph = o.phase || 0, breathe = sin(t * 2.2 + ph) * 0.008;
    const skin = o.skin || C.skin, shirt = o.shirt || C.blue, sleeve = o.sleeve || shirt, pants = o.pants || C.ink;
    d.save();
    let hip = 0.27;
    if (o.seated) {
      hip = 0.36;
      [-1, 1].forEach((s) => { d.limb(s * 0.075, hip - 0.02, 0.02, s * 0.085, hip - 0.03, 0.2, 0.058, pants); d.limb(s * 0.085, hip - 0.05, 0.21, s * 0.085, 0.07, 0.22, 0.05, pants); d.box(s * 0.085, 0.035, 0.25, 0.11, 0.07, 0.17, o.shoe || C.white, 0.034); });
    } else {
      const w = o.walk || 0;
      [-1, 1].forEach((s) => { const k = sin(t * 9) * 0.11 * w * s; d.limb(s * 0.075, hip, 0, s * 0.085, 0.08, k, 0.06, pants); d.box(s * 0.085, 0.036, 0.03 + k, 0.115, 0.072, 0.18, o.shoe || C.white, 0.035); });
    }
    d.at(0, hip + breathe + (o.bounce || 0), 0);
    if (o.lean) d.rx(o.lean);
    // torso
    d.box(0, 0.15, 0, 0.29, 0.33, 0.2, shirt, 0.09);
    if (o.belly) d.ell(0, 0.1, 0.05, 0.16, 0.14, 0.12, shirt);
    if (o.torso) o.torso(d);
    // arms
    const arm = (s, hand) => {
      const sx = s * 0.155, sy = 0.25, h = hand || [s * 0.2, 0.02, 0.05];
      const ex = (sx + h[0]) / 2 + s * 0.05, ey = (sy + h[1]) / 2 - 0.045, ez = h[2] / 2 - 0.02;
      d.limb(sx, sy, 0, ex, ey, ez, 0.047, sleeve); d.limb(ex, ey, ez, h[0], h[1], h[2], 0.042, o.bare ? skin : sleeve);
      d.ball(h[0], h[1], h[2] + 0.02, 0.055, o.glove || skin);
    };
    arm(-1, o.armL); arm(1, o.armR);
    // head
    d.at(0, 0.36, 0.01);
    if (o.nod) d.rx(o.nod);
    if (o.turn) d.ry(o.turn);
    d.cyl(0, 0, 0, 0.055, 0.055, 0.08, skin);
    d.at(0, 0.19, 0);
    d.box(0, 0, 0, 0.39, 0.35, 0.34, skin, 0.155);
    [-1, 1].forEach((s) => d.ball(s * 0.195, -0.01, 0, 0.045, skin));
    face(d, o, t, ph);
    hair(d, o);
    if (o.extra) o.extra(d);
    d.restore();
  }

  function face(d, o, t, ph) {
    const blink = ((t * 0.31 + ph * 1.7) % 1) > 0.965 ? 0.12 : 1, m = o.mood || 0; // -1 worried .. 1 happy
    [-1, 1].forEach((s) => {
      d.ell(s * 0.085, 0.005, 0.163, 0.03, 0.042 * blink, 0.016, C.ink);
      if (blink === 1) d.ball(s * 0.085 + 0.01, 0.02, 0.177, 0.0095, '#ffffff', 0.4);
      d.save().at(s * 0.085, 0.076 + m * 0.006, 0.168).rz(s * (m < 0 ? -0.35 : 0.08)); d.box(0, 0, 0, 0.068, 0.016, 0.014, o.hair || HAIRS[0], 0.007); d.restore();
      d.ell(s * 0.125, -0.055, 0.146, 0.03, 0.018, 0.012, '#ff8d7a');
    });
    d.ball(0, -0.028, 0.176, 0.021, o.skin || C.skin);
    if (m < 0) d.ell(0, -0.092, 0.155, 0.026, 0.02, 0.014, '#6b2226');
    else {
      const w = 0.036 + m * 0.01;
      d.box(0, -0.088, 0.163, w * 1.7, 0.02 + m * 0.014, 0.012, '#7c2a2c', 0.008);
      [-1, 1].forEach((s) => { d.save().at(s * w, -0.078, 0.162).rz(s * 0.75); d.box(0, 0, 0, 0.034, 0.016, 0.012, '#7c2a2c', 0.007); d.restore(); });
    }
  }

  function hair(d, o) {
    const c = o.hair || HAIRS[0], st = o.hairStyle;
    if (st === 'bald') return;
    d.save().at(0, 0.055, -0.022);
    if (st !== 'mohawk') { d.box(0, 0.065, -0.008, 0.415, 0.2, 0.36, c, 0.095); d.box(0, -0.06, -0.12, 0.41, 0.2, 0.14, c, 0.065); }
    if (st === 'short') { [-0.12, -0.03, 0.07].forEach((x, i) => { d.save().at(x, 0.1, 0.15).rz(0.35 - i * 0.12); d.box(0, 0, 0, 0.13, 0.085, 0.09, c, 0.04); d.restore(); }); d.save().at(0.04, 0.19, 0.04).rz(-0.3); d.box(0, 0, 0, 0.14, 0.07, 0.12, c, 0.034); d.restore(); }
    if (st === 'side') { d.save().at(-0.05, 0.12, 0.13).rz(0.2); d.box(0, 0, 0, 0.32, 0.1, 0.12, c, 0.05); d.restore(); d.box(0.15, 0.1, 0.12, 0.1, 0.08, 0.1, c, 0.04); }
    if (st === 'bob') { [-1, 1].forEach((s) => d.box(s * 0.185, -0.1, -0.005, 0.095, 0.34, 0.27, c, 0.047)); d.box(0, -0.12, -0.13, 0.4, 0.32, 0.13, c, 0.06); d.box(0, 0.105, 0.15, 0.34, 0.08, 0.07, c, 0.034); }
    if (st === 'bun') { d.ball(0, 0.22, -0.07, 0.1, c); d.torus(0, 0.155, -0.07, 0.07, 0.018, C.coral); d.box(0, 0.11, 0.145, 0.33, 0.07, 0.07, c, 0.034); }
    if (st === 'pony') { d.box(0.02, 0.11, 0.145, 0.33, 0.08, 0.07, c, 0.034); d.torus(0, 0.08, -0.2, 0.045, 0.02, C.yellow); d.limb(0, 0.07, -0.22, 0, -0.19, -0.3, 0.062, c); }
    if (st === 'curly') { for (let i = 0; i < 9; i++) { const a = i / 9 * TAU; d.ball(cos(a) * 0.17, 0.1 + (i % 2) * 0.035, sin(a) * 0.14, 0.085, c); } d.ball(0, 0.18, 0, 0.12, c); }
    if (st === 'long') { [-1, 1].forEach((s) => d.box(s * 0.18, -0.16, -0.03, 0.1, 0.44, 0.24, c, 0.05)); d.box(0, -0.2, -0.14, 0.4, 0.5, 0.12, c, 0.058); d.save().at(-0.07, 0.11, 0.14).rz(0.3); d.box(0, 0, 0, 0.24, 0.08, 0.08, c, 0.036); d.restore(); d.save().at(0.1, 0.11, 0.14).rz(-0.3); d.box(0, 0, 0, 0.2, 0.08, 0.08, c, 0.036); d.restore(); }
    if (st === 'mohawk') for (let i = 0; i < 5; i++) d.box(0, 0.13 - abs(i - 1.6) * 0.02, 0.13 - i * 0.075, 0.075, 0.17, 0.09, i % 2 ? c : C.coral, 0.034);
    d.restore();
  }
  const beard = (d, c) => { d.box(0, -0.13, 0.05, 0.36, 0.14, 0.27, c, 0.065); d.box(0, -0.052, 0.172, 0.15, 0.03, 0.03, c, 0.014); };
  const specs = (d, c, e) => { [-1, 1].forEach((s) => { d.save().at(s * 0.085, 0.005, 0.178).rx(Math.PI / 2); d.torus(0, 0, 0, 0.05, 0.011, c, e); d.restore(); }); d.box(0, 0.01, 0.185, 0.05, 0.014, 0.012, c, 0.005); };
  const shades = (d) => { [-1, 1].forEach((s) => d.box(s * 0.088, 0.005, 0.176, 0.13, 0.085, 0.035, C.black, 0.017)); d.box(0, 0.025, 0.182, 0.08, 0.02, 0.02, C.black, 0.008); [-1, 1].forEach((s) => d.box(s * 0.19, 0.02, 0.08, 0.014, 0.022, 0.2, C.black, 0.006)); d.box(-0.1, 0.022, 0.195, 0.045, 0.012, 0.004, '#ffffff', 0.002, 0.5); };
  const headphones = (d, c, glow) => { d.save().at(0, 0.02, 0).rx(Math.PI / 2); d.torus(0, 0, 0, 0.225, 0.02, C.dark); d.restore(); [-1, 1].forEach((s) => { d.save().at(s * 0.215, -0.01, 0).rz(Math.PI / 2); d.cyl(0, 0, 0, 0.075, 0.075, 0.06, c); d.torus(0, s * -0.035, 0, 0.05, 0.012, glow || c, glow ? 2 : 0); d.restore(); }); };
  const crown = (d) => { d.cyl(0, 0.2, 0, 0.135, 0.15, 0.09, C.gold, 0.25); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; d.cyl(cos(a) * 0.135, 0.28, sin(a) * 0.135, 0.032, 0.003, 0.09, C.gold, 0.3); d.ball(cos(a) * 0.146, 0.2, sin(a) * 0.146, 0.017, i % 2 ? C.coral : C.teal, 0.8); } };
  const captainHat = (d, fancy) => {
    d.cyl(0, 0.165, -0.01, 0.19, 0.205, 0.09, C.ink); d.cyl(0, 0.245, -0.02, 0.215, 0.24, 0.085, '#ffffff'); d.ell(0, 0.285, -0.02, 0.23, 0.05, 0.23, '#ffffff');
    d.torus(0, 0.205, -0.01, 0.203, 0.013, C.gold, 0.2); d.save().at(0, 0.14, 0.17).rx(0.28); d.box(0, 0, 0.03, 0.3, 0.025, 0.16, C.ink, 0.012); d.restore();
    d.ball(0, 0.225, 0.205, 0.036, C.gold, 0.4); if (fancy) [-1, 1].forEach((s) => d.ell(s * 0.07, 0.225, 0.196, 0.04, 0.014, 0.012, C.gold, 0.4));
  };

  // ------------------------------------------------------------ furniture --
  function chair(d, c, fancy) {
    d.cyl(0, 0.13, 0, 0.03, 0.03, 0.2, C.dark);
    for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; d.limb(0, 0.05, 0, cos(a) * 0.17, 0.035, sin(a) * 0.17, 0.018, C.dark); d.ball(cos(a) * 0.17, 0.025, sin(a) * 0.17, 0.025, C.black); }
    d.box(0, 0.25, 0, 0.36, 0.08, 0.34, c, 0.038);
    d.save().at(0, 0.5, -0.19).rx(-0.1); d.box(0, 0, 0, 0.36, 0.46, 0.08, c, 0.038);
    if (fancy) { d.box(0, 0.24, 0.01, 0.24, 0.14, 0.09, c, 0.04); [-1, 1].forEach((s) => d.box(s * 0.12, -0.02, 0.044, 0.025, 0.36, 0.012, C.gold, 0.005, 1)); }
    d.restore();
  }
  function laptop(d, c, seed, e) {
    d.box(0, 0.012, 0, 0.3, 0.024, 0.2, '#cfd6e2', 0.01); d.box(0, 0.026, 0.01, 0.26, 0.004, 0.12, C.dark, 0.002);
    d.save().at(0, 0.02, 0.1).rx(0.28); d.box(0, 0.1, 0.008, 0.3, 0.2, 0.016, '#cfd6e2', 0.008);
    d.ball(0, 0.105, 0.017, 0.02, c, e === undefined ? 2 : e);
    d.save().ry(Math.PI); d.box(0, 0.1, 0.004, 0.27, 0.17, 0.012, '#5fa8ff', 0.002, 0, 3 + seed); d.restore();
    d.restore();
  }
  // Monitor whose back (with a glowing brand strip) faces the camera.
  function monitor(d, w, c, seed) {
    d.cyl(0, 0.01, 0, 0.075, 0.07, 0.02, C.dark); d.box(0, 0.09, 0, 0.03, 0.16, 0.03, C.dark);
    d.box(0, 0.26, 0, w, 0.24, 0.03, '#39435f', 0.012);
    d.box(0, 0.26, 0.018, w * 0.5, 0.018, 0.006, c, 0.003, 2.4);
    d.save().at(0, 0.26, 0).ry(Math.PI); d.box(0, 0, 0.012, w - 0.03, 0.21, 0.012, '#5fa8ff', 0.002, 0, 3 + seed); d.restore();
  }
  function mug(d, c, t) { d.cyl(0, 0.035, 0, 0.03, 0.034, 0.07, c); d.save().at(0.038, 0.035, 0).rx(Math.PI / 2); d.torus(0, 0, 0, 0.02, 0.007, c); d.restore(); if (t !== undefined) for (let i = 0; i < 2; i++) { const k = (t * 0.5 + i * 0.5) % 1; d.glow(sin(t * 2 + i * 3) * 0.02, 0.1 + k * 0.16, 0, 0.05 + k * 0.03, '#ffffff', 0.16 * (1 - k)); } }
  function deskPlant(d, s) { d.cyl(0, 0.035 * s, 0, 0.032 * s, 0.045 * s, 0.07 * s, C.pot); for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; d.limb(0, 0.07 * s, 0, cos(a) * 0.055 * s, 0.17 * s, sin(a) * 0.055 * s, 0.017 * s, i % 2 ? C.leaf : C.leaf2); } }

  // The desk a level-N teammate works at. Accent colour = role colour.
  function desk(d, level, c, t, seed) {
    if (level === 1) { // crates and a door — classic garage startup
      [-1, 1].forEach((s) => crate(d.save().at(s * 0.27, 0, 0), 0.24) || d.restore());
      d.box(0, 0.29, 0, 0.86, 0.045, 0.36, C.woodLite, 0.014);
      d.at(0, 0.312, 0);
      return;
    }
    const top = level === 4 ? '#2b3252' : level === 3 ? '#f7ecd6' : C.wood;
    [-1, 1].forEach((s) => d.box(s * 0.38, 0.155, 0, 0.075, 0.31, 0.32, level >= 3 ? c : C.woodDark, 0.024));
    d.box(0, 0.17, 0.12, 0.72, 0.2, 0.03, level === 4 ? '#3a4470' : level === 3 ? '#eadcc0' : '#9c6232', 0.012);
    d.box(0, 0.315, 0, 0.92, 0.05, 0.4, top, 0.02);
    if (level === 4) { d.box(0, 0.318, 0.2, 0.9, 0.018, 0.012, C.gold, 0.005, 1.1); d.box(0, 0.09, 0.138, 0.68, 0.014, 0.008, c, 0.004, 2.6); }
    d.at(0, 0.34, 0);
  }
  function rankStuds(d, level, c) { for (let i = 0; i < level; i++) d.ball((i - (level - 1) / 2) * 0.09, level === 1 ? -0.09 : -0.15, level === 1 ? 0.13 : 0.142, 0.028, C.gold, 0.9); }

  // ---------------------------------------------------------------- team --
  // tw: { type, level, t, aim (radians, 0 = toward camera), fire 0..1, seed }
  function teammate(d, tw) {
    const t = tw.t, L = tw.level, k = tw.fire || 0, sd = tw.seed || 0;
    const skin = SKINS[sd % SKINS.length], hc = HAIRS[(sd >> 2) % HAIRS.length], ph = sd % 7;
    const s = 0.94 + L * 0.045;
    d.save().sc(s);
    if (tw.type === 'coffee') { coffeeMachine(d, tw); d.restore(); return; }
    ({ engineer, sre, qa, pm })[tw.type](d, { t, L, k, skin, hc, ph, sd, aim: tw.aim || 0, c: ROLE[tw.type] });
    d.restore();
  }
  const ROLE = { engineer: C.blue, sre: C.orange, qa: C.teal, pm: C.yellow, coffee: C.purple };
  const STYLES = ['short', 'bob', 'curly', 'side', 'pony', 'bun', 'mohawk', 'long'];

  function engineer(d, o) {
    const { t, L, k, c } = o, type1 = sin(t * 15 + o.ph) * 0.018, type2 = cos(t * 17 + o.ph) * 0.018;
    d.save().at(0, 0, -0.27).ry(o.aim); chair(d, L === 4 ? C.ink : L > 1 ? '#4d5a80' : C.woodDark, L === 4);
    person(d, {
      t, phase: o.ph, seated: true, skin: o.skin, hair: o.hc, hairStyle: STYLES[o.sd % 8], shirt: L === 4 ? '#22305c' : c, sleeve: L === 4 ? '#22305c' : c, pants: '#33406b', lean: 0.06 - k * 0.16, mood: 0.4,
      armL: [-0.11, 0.04 + type1 + k * 0.16, 0.27], armR: [0.11, 0.04 + type2 + k * 0.24, 0.27 + k * 0.06],
      torso: (q) => { q.box(0, 0.07, 0.1, 0.17, 0.075, 0.03, L === 4 ? c : '#2f6fe0', 0.014); q.box(0, 0.3, -0.09, 0.22, 0.09, 0.1, L === 4 ? c : '#2f6fe0', 0.042); [-1, 1].forEach((s) => q.limb(s * 0.03, 0.29, 0.1, s * 0.035, 0.2, 0.112, 0.007, C.white)); },
      extra: (q) => { headphones(q, L > 2 ? C.white : C.coral, L > 2 ? '#58b2ff' : null); if (L > 1) specs(q, C.black); }
    });
    d.restore();
    d.save().at(0, 0, 0.1); desk(d, L, c, t, o.ph);
    rankStuds(d, L);
    laptop(d.save().at(0, 0, 0.03), c, 0.13); d.restore();
    if (L >= 2) { monitor(d.save().at(-0.3, 0, 0.02).ry(0.5), 0.3, c, 0.3); d.restore(); }
    if (L >= 3) { monitor(d.save().at(0.3, 0, 0.02).ry(-0.5), 0.3, c, 0.6); d.restore(); }
    if (L >= 2) { mug(d.save().at(0.2, 0, 0.14), C.coral, t); d.restore(); } else { mug(d.save().at(0.28, 0, 0.05), C.white, t); d.restore(); }
    if (L === 4) hologram(d, 0.62, c, t);
    // floating keycap ready to launch
    d.save().at(0, 0.48 + sin(t * 3) * 0.02 + k * 0.1, 0.1).ry(t * 1.4).rx(0.4); keycap(d, 0.055 + L * 0.006, c); d.restore();
    d.restore();
  }
  function keycap(d, s, c) { d.box(0, 0, 0, s * 2, s * 1.3, s * 2, C.white, s * 0.42, 0.25); d.box(0, s * 0.62, 0, s * 1.25, s * 0.2, s * 1.25, c, s * 0.1, 1.6); }
  function hologram(d, y, c, t) { d.layer = 1; for (let i = 0; i < 4; i++) { const h = 0.05 + 0.08 * (0.5 + 0.5 * sin(t * 1.7 + i * 1.4)); d.box(-0.12 + i * 0.08, y + h / 2, -0.02, 0.05, h, 0.012, c, 0.004, 0.8); } d.layer = 0; }

  function sre(d, o) {
    const { t, L, k, c } = o;
    // server rack
    d.save().at(-0.36, 0, -0.12).ry(0.3); rack(d, 0.52 + L * 0.09, c, t, o.ph); d.restore();
    if (L >= 3) { d.save().at(0.42, 0, -0.26).ry(-0.35); rack(d, 0.5 + L * 0.06, c, t + 3, o.ph + 2); d.restore(); }
    d.save().at(0.02, 0, -0.1).ry(o.aim);
    person(d, {
      t, phase: o.ph, skin: o.skin, hair: o.hc, hairStyle: ['short', 'pony', 'side', 'bob'][o.sd % 4], shirt: '#39507e', pants: '#4b3f38', shoe: '#6b4a2d', mood: 0.2, lean: -k * 0.2, bounce: -k * 0.03, glove: C.yellow,
      armL: [-0.09, 0.1 + k * 0.1, 0.24], armR: [0.12, 0.13 + k * 0.1, 0.18],
      torso: (q) => { q.box(0, 0.16, 0, 0.305, 0.25, 0.215, c, 0.07); [-1, 1].forEach((s) => q.box(s * 0.08, 0.17, 0.1, 0.03, 0.24, 0.024, '#fff3a8', 0.01, 0.7)); q.box(0, 0.09, 0, 0.312, 0.03, 0.222, '#fff3a8', 0.012, 0.7); },
      extra: (q) => { q.ell(0, 0.125, -0.01, 0.225, 0.17, 0.215, L === 4 ? C.gold : c); q.cyl(0, 0.115, 0.02, 0.25, 0.235, 0.025, L === 4 ? C.gold : c); q.box(0, 0.24, -0.02, 0.06, 0.11, 0.3, L === 4 ? '#fff' : '#ffb05c', 0.028); if (L > 1) q.ball(0, 0.17, 0.21, 0.034, '#fff6c8', 3); if (o.sd % 3 === 0) beard(q, o.hc); }
    });
    // rollback cannon, cradled at the hip
    d.save().at(0.03, 0.42 - k * 0.02, 0.24 - k * 0.12).rx(-0.55 + k * 0.25);
    const r = 0.075 + L * 0.009;
    d.save().rx(Math.PI / 2); d.cyl(0, 0.05, 0, r, r * 1.12, 0.4, L === 4 ? C.gold : '#5d6b86'); d.torus(0, 0.25, 0, r * 1.15, 0.024, c, 0.3); d.torus(0, -0.02, 0, r * 1.05, 0.018, c, 0.3); d.cyl(0, 0.252, 0, r * 0.85, r * 0.85, 0.01, C.black); d.restore();
    d.ball(0, 0, -0.16, r, C.dark); d.restore();
    if (k > 0.4) d.glow(0, 0.55, 0.5, 0.35 * k, '#ffb347', 1.6);
    d.restore();
    if (L >= 2) { d.save().at(0.33, 0, 0.17); extinguisher(d, 1); d.restore(); }
    if (L < 3) { d.save().at(0.34, 0, -0.2).ry(0.4); crate(d, 0.27); d.restore(); }
    d.save().at(0, 0.1, 0.26); d.box(0, -0.055, 0, 0.42, 0.09, 0.07, C.dark, 0.02); for (let i = 0; i < L; i++) d.ball((i - (L - 1) / 2) * 0.09, -0.05, 0.037, 0.025, C.gold, 0.9); d.restore();
  }
  function rack(d, h, c, t, ph) {
    d.box(0, h / 2, 0, 0.32, h, 0.3, '#28304a', 0.025);
    const n = Math.floor(h / 0.1);
    for (let i = 0; i < n; i++) {
      const y = 0.07 + i * 0.1; if (y > h - 0.04) break;
      d.box(0, y, 0.145, 0.27, 0.07, 0.03, '#46527a', 0.01);
      for (let j = 0; j < 3; j++) d.box(-0.09 + j * 0.05, y, 0.163, 0.022, 0.018, 0.008, sin(t * (4 + j) + i * 2.1 + ph) > -0.2 ? (j === 2 ? c : '#5cffa0') : '#20304a', 0.004, 2.2);
      d.box(0.08, y, 0.162, 0.08, 0.012, 0.006, '#141a2c', 0.003);
    }
  }
  function extinguisher(d, s) { d.save().sc(s); d.cyl(0, 0.12, 0, 0.065, 0.065, 0.2, C.red); d.ell(0, 0.22, 0, 0.065, 0.045, 0.065, C.red); d.cyl(0, 0.27, 0, 0.02, 0.02, 0.05, C.dark); d.limb(0, 0.29, 0, 0.07, 0.27, 0, 0.012, C.dark); d.box(0, 0.13, 0.06, 0.07, 0.06, 0.012, C.white, 0.005); d.restore(); }

  function qa(d, o) {
    const { t, L, k, c } = o;
    // tesla test-rig
    d.save().at(0.34, 0, -0.08); tesla(d, 0.52 + L * 0.11, c, t, k, L); d.restore();
    if (L >= 3) { d.save().at(-0.4, 0, -0.22); tesla(d, 0.4 + L * 0.08, c, t + 1, k, L); d.restore(); }
    d.save().at(-0.08, 0, -0.14).ry(o.aim * 0.9);
    person(d, {
      t, phase: o.ph, skin: o.skin, hair: o.hc, hairStyle: ['bun', 'curly', 'short', 'long', 'side'][o.sd % 5], shirt: '#ffffff', pants: '#2c5f68', mood: 0.5, bounce: k * 0.03,
      armL: [-0.13, 0.12, 0.2], armR: [0.2, 0.2 + k * 0.24, 0.2 + k * 0.05], glove: c,
      torso: (q) => { q.box(0, -0.02, 0, 0.31, 0.2, 0.225, '#ffffff', 0.06); q.box(0, 0.2, 0.093, 0.1, 0.2, 0.025, c, 0.01); q.box(0.09, 0.08, 0.112, 0.08, 0.06, 0.012, '#e3ecf2', 0.005); q.box(0.09, 0.12, 0.118, 0.016, 0.06, 0.012, C.coral, 0.005); },
      extra: (q) => { q.save().at(0, L > 1 ? 0.0 : 0.13, 0); q.box(0, 0, 0.0, 0.41, 0.045, 0.36, C.dark, 0.02); [-1, 1].forEach((s) => { q.save().at(s * 0.085, 0, 0.178).rx(Math.PI / 2); q.cyl(0, 0, 0, 0.062, 0.056, 0.05, C.dark); q.cyl(0, 0.027, 0, 0.044, 0.044, 0.008, L === 4 ? C.gold : c, 1.5 + k * 3); q.restore(); }); q.restore(); }
    });
    d.restore();
    // clipboard + bench
    d.save().at(-0.18, 0, 0.2); d.box(0, 0.13, 0, 0.42, 0.26, 0.2, L > 2 ? '#eef7f6' : C.wood, 0.024); d.box(0, 0.27, 0, 0.48, 0.03, 0.25, L > 2 ? c : C.woodLite, 0.012);
    for (let i = 0; i < L; i++) d.ball((i - (L - 1) / 2) * 0.085, 0.14, 0.104, 0.026, C.gold, 0.9);
    [[-0.14, C.coral], [-0.05, c], [0.04, C.purple]].slice(0, min(3, L + 1)).forEach(([x, col], i) => { d.cyl(x, 0.32, 0, 0.034, 0.014, 0.08, col, 0.7); d.cyl(x, 0.375, 0, 0.013, 0.013, 0.05, C.glass, 0.3); const b = (t * 0.7 + i * 0.37) % 1; d.ball(x, 0.4 + b * 0.12, 0, 0.012 * (1 - b), col, 1.2); });
    d.restore();
  }
  function tesla(d, h, c, t, k, L) {
    d.cyl(0, 0.035, 0, 0.13, 0.11, 0.07, '#39435f'); d.cyl(0, h / 2, 0, 0.032, 0.024, h, '#c77d3d');
    for (let i = 0; i < 6; i++) d.torus(0, 0.11 + i * (h - 0.2) / 6, 0, 0.052 - i * 0.003, 0.012, '#f09a4c', 0.15);
    d.torus(0, h, 0, 0.095, 0.036, L === 4 ? C.gold : '#dfe8f2'); d.ball(0, h + 0.05, 0, 0.055, c, 1.6 + k * 5 + sin(t * 7) * 0.3);
    d.glow(0, h + 0.05, 0, 0.2 + k * 0.3, c, 0.5 + k * 1.6);
  }

  function pm(d, o) {
    const { t, L, k, c } = o;
    // kanban wall
    d.save().at(-0.28, 0, -0.16).ry(0.32);
    [-1, 1].forEach((s) => d.limb(s * 0.2, 0.03, 0, s * 0.2, 0.85, 0, 0.018, C.steel));
    d.box(0, 0.56, 0.01, 0.52, 0.42, 0.035, L > 2 ? '#26304f' : '#ffffff', 0.016);
    const notes = ['#ff7a5c', '#ffd04a', '#5fd08a', '#64a8ff', '#c08bff', '#ff9ed0'];
    for (let i = 0; i < 3 + L * 2; i++) { const col = i % 3, row = Math.floor(i / 3), wob = sin(t * 1.4 + i) * 0.03; d.save().at(-0.16 + col * 0.16, 0.69 - row * 0.105, 0.036).rz(wob); d.box(0, 0, 0, 0.115, 0.08, 0.008, notes[i % 6], 0.003, L > 2 ? 0.7 : 0.05); d.restore(); }
    d.restore();
    d.save().at(0.18, 0, -0.08).ry(o.aim);
    person(d, {
      t, phase: o.ph, skin: o.skin, hair: o.hc, hairStyle: ['side', 'long', 'bob', 'short', 'pony'][o.sd % 5], shirt: L > 2 ? '#30406e' : c, pants: L > 2 ? '#30406e' : '#5a4a7a', shoe: '#5b3620', mood: 1, bounce: abs(sin(k * Math.PI)) * 0.1,
      armL: [-0.24, 0.3 + sin(t * 3) * 0.05 + k * 0.15, 0.1], armR: [0.14, 0.12 + k * 0.3, 0.19],
      torso: (q) => { q.box(0, 0.2, 0.09, 0.09, 0.2, 0.03, C.white, 0.012); q.box(0, 0.16, 0.112, 0.034, 0.17, 0.012, L > 2 ? C.gold : C.coral, 0.005); if (L > 2) [-1, 1].forEach((s) => { q.save().at(s * 0.055, 0.22, 0.103).rz(s * -0.25); q.box(0, 0, 0, 0.04, 0.17, 0.018, '#3f5290', 0.008); q.restore(); }); },
      extra: (q) => { if (L > 1) specs(q, L === 4 ? C.gold : C.coral, L === 4 ? 0.4 : 0); if (L === 4) { q.box(0.2, -0.05, 0.1, 0.02, 0.02, 0.16, C.dark, 0.008); q.ball(0.17, -0.07, 0.18, 0.02, C.dark); } }
    });
    d.restore();
    // coin stack grows with rank
    d.save().at(0.36, 0, 0.18); for (let i = 0; i < 2 + L * 2; i++) d.cyl(sin(i * 2.1) * 0.008, 0.02 + i * 0.034, cos(i * 1.7) * 0.008, 0.075, 0.075, 0.029, C.gold, 0.22); d.restore();
    if (L >= 2) { d.save().at(0.22, 0, 0.26); for (let i = 0; i < L; i++) d.cyl(0, 0.02 + i * 0.034, 0, 0.065, 0.065, 0.029, C.gold, 0.22); d.restore(); }
    d.save().at(-0.12, 0.07, 0.28); d.box(0, -0.03, 0, 0.4, 0.075, 0.06, C.dark, 0.02); for (let i = 0; i < L; i++) d.ball((i - (L - 1) / 2) * 0.09, -0.02, 0.032, 0.024, C.gold, 0.9); d.restore();
  }

  function coffeeMachine(d, tw) {
    const { t, level: L } = tw, k = tw.fire || 0, c = C.purple, h = 0.62 + L * 0.06, body = tw.broken ? '#8b8f9c' : L === 4 ? '#3a2b63' : c;
    d.box(0, 0.06, 0, 0.72, 0.12, 0.5, C.woodDark, 0.03);
    d.box(0, 0.12 + h / 2, -0.09, 0.62, h, 0.3, body, 0.07);
    d.box(0, 0.12 + h - 0.05, 0.05, 0.62, 0.16, 0.42, body, 0.06); d.box(0, 0.16, 0.08, 0.56, 0.05, 0.36, C.steel, 0.018);
    d.box(0, 0.12 + h - 0.05, 0.262, 0.3, 0.07, 0.014, tw.broken ? '#3b4157' : '#ffe2a0', 0.006, tw.broken ? 0 : 1.6);
    [-0.13, 0.13].forEach((x) => { d.cyl(x, 0.12 + h - 0.16, 0.14, 0.03, 0.045, 0.07, C.steel); d.limb(x, 0.12 + h - 0.16, 0.16, x, 0.12 + h - 0.18, 0.3, 0.016, C.black); });
    d.ell(0, 0.14 + h, -0.05, 0.26, 0.06, 0.16, C.steel);
    d.cyl(0, 0.2 + h, -0.05, 0.14, 0.18, 0.16, C.glass, tw.broken ? 0 : 0.15); d.cyl(0, 0.17 + h, -0.05, 0.13, 0.155, 0.09, '#4a2a18');
    if (tw.broken) { d.save().at(0.06, 0.16, 0.12); d.ell(0, 0.025, 0, 0.14, 0.008, 0.1, '#4a2a18'); d.restore(); d.save().at(0.22, 0.45, 0.075).rz(0.5); d.box(0, 0, 0, 0.2, 0.05, 0.01, C.paper, 0.003); d.restore(); return; }
    [-0.13, 0.13].forEach((x) => { mug(d.save().at(x, 0.185, 0.14), C.white); d.restore(); d.box(x, 0.32, 0.14, 0.012, 0.2 * (0.5 + 0.5 * sin(t * 5 + x * 9)), 0.012, '#5a3218', 0.005); });
    for (let i = 0; i < L; i++) d.ball((i - (L - 1) / 2) * 0.1, 0.06, 0.253, 0.027, C.gold, 0.9);
    [-1, 1].forEach((s) => { d.limb(s * 0.31, 0.5, 0.02, s * 0.37, 0.42, 0.14, 0.014, C.steel); });
    for (let i = 0; i < 5; i++) { const q = (t * 0.45 + i / 5) % 1; d.glow(sin(i * 4 + t) * 0.06, 0.32 + h + q * 0.55, -0.05, 0.1 + q * 0.16, '#ffffff', 0.28 * (1 - q) + k * 0.4 * (1 - q)); }
    if (L >= 3) [-1, 1].forEach((s) => d.box(s * 0.315, 0.45, -0.09, 0.012, h - 0.16, 0.2, C.gold, 0.005, 0.6));
  }

  // ------------------------------------------------------------- the CEO --
  // state 0..5: crisis, bootstrapping, growing, established, successful, tycoon
  function ceo(d, o) {
    const t = o.t, st = o.state, f = o.gender === 'female', cast = o.cast || 0, wheel = o.wheel !== false;
    const turn = sin(t * 0.8) * 0.5 + cast * t * 3;
    if (wheel) { // helm podium
      d.cyl(0, 0.05, 0, 0.56, 0.52, 0.1, C.woodDark); d.torus(0, 0.1, 0, 0.52, 0.022, C.gold, 0.25); d.cyl(0, 0.105, 0, 0.5, 0.5, 0.02, C.woodLite);
      d.save().at(0, 0.11, 0.27); d.box(0, 0.16, 0, 0.1, 0.32, 0.09, C.woodDark, 0.03);
      d.at(0, 0.36, 0).rx(Math.PI / 2 - 0.25); d.ry(turn); d.torus(0, 0, 0, 0.17, 0.021, C.wood); d.torus(0, 0, 0, 0.1, 0.012, C.gold, 0.3); d.cyl(0, 0, 0, 0.04, 0.04, 0.05, C.gold, 0.3);
      for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; d.limb(0, 0, 0, cos(a) * 0.235, 0, sin(a) * 0.235, 0.012, C.wood); d.ball(cos(a) * 0.235, 0, sin(a) * 0.235, 0.021, C.woodLite); }
      d.restore();
      d.save().at(0, 0.11, -0.06);
    } else d.save();
    const suit = ['#8d7a66', '#5b7fd6', '#3d5a8a', '#2b3f6b', '#1d2a52', '#5a2585'][st];
    const w = sin(t * 2) * 0.02;
    person(d, {
      t, phase: 1, skin: o.skin || (f ? '#f0b48a' : '#ffd2ae'), hair: f ? '#8a3b22' : '#43291b', hairStyle: f ? (st > 2 ? 'bun' : 'long') : (st > 2 ? 'side' : 'short'),
      shirt: suit, pants: st === 0 ? '#ff9ecf' : st > 2 ? suit : '#3a4666', shoe: st > 2 ? '#2b1b16' : st ? C.white : '#c98d5c',
      mood: st === 0 ? -1 : st > 3 ? 1 : 0.4, bounce: cast * abs(sin(t * 12)) * 0.08,
      armL: cast ? [-0.26, 0.52, 0.02] : [-0.13, 0.14 + w, 0.24], armR: cast ? [0.26, 0.52, 0.02] : (wheel ? [0.13, 0.14 - w, 0.24] : [0.26, 0.42 + sin(t * 7) * 0.05, 0.08]),
      torso: (q) => {
        if (st === 0) { q.save().at(0, 0.06, 0); q.cyl(0, 0, 0, 0.17, 0.19, 0.24, C.wood); q.torus(0, 0.08, 0, 0.187, 0.012, C.steel); q.torus(0, -0.08, 0, 0.178, 0.012, C.steel); q.restore(); [-1, 1].forEach((s) => q.limb(s * 0.09, 0.33, 0.02, s * 0.1, 0.17, 0.12, 0.012, C.woodDark)); }
        if (st === 1) { q.box(0, 0.07, 0.1, 0.17, 0.075, 0.03, '#4467bb', 0.014); q.box(0, 0.3, -0.09, 0.22, 0.09, 0.1, '#4467bb', 0.042); }
        if (st >= 2) { q.box(0, 0.2, 0.088, 0.1, 0.22, 0.03, C.white, 0.012); [-1, 1].forEach((s) => { q.save().at(s * 0.062, 0.21, 0.1).rz(s * -0.28); q.box(0, 0, 0, 0.045, 0.2, 0.022, suit, 0.01); q.restore(); }); }
        if (st >= 3) { q.box(0, 0.19, 0.11, 0.036, 0.19, 0.014, st === 5 ? C.gold : C.coral, 0.006, st === 5 ? 0.5 : 0); [-1, 1].forEach((s) => { q.box(s * 0.155, 0.292, 0, 0.1, 0.03, 0.14, C.gold, 0.014, 0.2); }); }
        if (st >= 4) for (let i = 0; i < 4; i++) q.ball(i % 2 ? 0.05 : -0.05, i < 2 ? 0.03 : 0.09, 0.105, 0.013, C.gold, 0.6);
      },
      extra: (q) => {
        if (st === 0) { q.box(0.1, 0.12, 0.155, 0.12, 0.04, 0.02, C.white, 0.008); q.ell(-0.15, 0.04 - ((t * 0.7) % 1) * 0.16, 0.16, 0.015, 0.025, 0.012, '#8fd8ff', 0.4); }
        if (st === 5) { crown(q); shades(q); } else if (st >= 1) captainHat(q, st >= 4);
        if (st === 4) specs(q, C.gold, 0.3);
      }
    });
    if (st === 5) { // cape
      d.save().at(0, 0.36, -0.13).rx(0.16 + sin(t * 3) * 0.05); d.box(0, 0.02, 0, 0.36, 0.48, 0.03, C.red, 0.014); d.box(0, -0.2, 0, 0.38, 0.06, 0.04, C.white, 0.018); d.restore();
    }
    d.restore();
    // what a founder keeps nearby, by wealth
    if (!wheel) return;
    d.save().at(0.62, 0, -0.18);
    if (st === 0) { d.cyl(0, 0.12, 0, 0.1, 0.13, 0.24, C.steel); for (let i = 0; i < 4; i++) { const q = (t * 1.2 + i / 4) % 1; d.ell(sin(i * 3 + t * 3) * 0.05, 0.27 + q * 0.24, 0, 0.06 * (1 - q), 0.09 * (1 - q), 0.06 * (1 - q), i % 2 ? '#ff7b2e' : '#ffc83d', 2.4); } }
    else if (st === 1) { [0, 1, 2].forEach((i) => { d.cyl(0, 0.05 + i * 0.09, 0, 0.055, 0.075, 0.085, C.coral); d.cyl(0, 0.095 + i * 0.09, 0, 0.078, 0.078, 0.008, C.white); }); d.save().at(0, 0.28, 0); [-1, 1].forEach((s) => d.limb(s * 0.02, 0, 0, s * 0.03 + 0.05, 0.16, 0, 0.007, C.woodLite)); d.restore(); }
    else if (st === 2) { deskPlant(d, 2.2); }
    else if (st === 3) { plant(d, 0.85, t); }
    else if (st === 4) { d.cyl(0, 0.05, 0, 0.11, 0.09, 0.1, C.ink); d.cyl(0, 0.15, 0, 0.02, 0.03, 0.12, C.gold, 0.3); d.cyl(0, 0.29, 0, 0.05, 0.13, 0.18, C.gold, 0.3); [-1, 1].forEach((s) => { d.save().at(s * 0.13, 0.31, 0).rx(Math.PI / 2); d.torus(0, 0, 0, 0.05, 0.014, C.gold, 0.3); d.restore(); }); }
    else { for (let i = 0; i < 26; i++) { const a = i * 2.4, r = 0.22 * Math.sqrt((26 - i) / 26); d.save().at(cos(a) * r, 0.02 + i * 0.011, sin(a) * r).rx(sin(i * 5) * 0.4).rz(cos(i * 3) * 0.4); d.cyl(0, 0, 0, 0.06, 0.06, 0.022, C.gold, 0.35); d.restore(); } d.box(0.02, 0.33, 0, 0.09, 0.09, 0.09, '#58d8ff', 0.02, 1.4); }
    d.restore();
  }

  // ------------------------------------------------------------- enemies --
  // e: { t, phase (walk), hurt 0..1, slow bool, seed }
  function bug(d, e) {
    const w = e.phase, hop = abs(sin(w)) * 0.045, shell = ['#38c95f', '#2fbf8f', '#7ccf3a'][e.seed % 3], darkS = ['#14803a', '#0f7a63', '#4a8f16'][e.seed % 3];
    d.save().at(0, 0.03 + hop, 0).rz(sin(w) * 0.07).sc(1.05);
    for (let i = 0; i < 3; i++) [-1, 1].forEach((s) => { const k = sin(w + i * 2.1 + (s > 0 ? Math.PI : 0)) * 0.07, z = 0.13 - i * 0.13; d.limb(s * 0.13, 0.13, z, s * 0.27, 0.17 + abs(k) * 0.4, z + k, 0.02, C.ink); d.limb(s * 0.27, 0.17 + abs(k) * 0.4, z + k, s * 0.32, -0.02 - hop + max(0, k) * 0.5, z + k * 1.3, 0.017, C.ink); });
    d.ell(0, 0.17, -0.05, 0.215, 0.15, 0.25, '#232c4a');
    const open = sin(e.t * 22) * 0.05 + 0.05;
    [-1, 1].forEach((s) => { d.save().at(s * 0.012, 0.21, 0.08).rz(-s * open).ry(s * open * 0.7); d.ell(s * 0.1, 0, -0.14, 0.12, 0.14, 0.23, shell); d.ball(s * 0.135, 0.095, -0.06, 0.044, darkS); d.ball(s * 0.125, 0.1, -0.2, 0.036, darkS); d.ball(s * 0.18, 0.06, -0.14, 0.03, darkS); d.restore(); });
    d.ell(0, 0.2, 0.2, 0.145, 0.125, 0.12, '#2d3860');
    [-1, 1].forEach((s) => {
      d.ball(s * 0.075, 0.265, 0.265, 0.064, '#ffffff', 0.25); d.ball(s * 0.07, 0.262, 0.315, 0.03, C.black); d.ball(s * 0.08, 0.278, 0.336, 0.009, '#ffffff', 1);
      d.save().at(s * 0.075, 0.325, 0.28).rz(s * -0.45); d.box(0, 0, 0, 0.11, 0.028, 0.05, darkS, 0.012); d.restore();
      const a = sin(w * 0.7 + s) * 0.04; d.limb(s * 0.05, 0.3, 0.2, s * 0.13 + a, 0.45, 0.25, 0.011, C.ink); d.ball(s * 0.13 + a, 0.46, 0.25, 0.028, shell, 1.4);
    });
    d.box(0, 0.165, 0.31, 0.1, 0.024, 0.03, '#ff6f61', 0.01); [-1, 1].forEach((s) => d.box(s * 0.03, 0.15, 0.32, 0.02, 0.03, 0.015, '#ffffff', 0.005));
    if (e.slow) slowMark(d, 0.42, e.t);
    d.restore();
  }
  // A loan-shark-grade competitor: suit, tie, rocket skateboard.
  function competitor(d, e) {
    const t = e.t, lean = sin(e.phase * 0.8) * 0.08;
    d.save().at(0, 0.02 + abs(sin(e.phase * 2)) * 0.012, 0).rz(lean);
    d.box(0, 0.085, 0, 0.2, 0.03, 0.58, C.coral, 0.014); d.box(0, 0.105, 0, 0.17, 0.012, 0.5, C.ink, 0.005);
    [[-1, 0.19], [1, 0.19], [-1, -0.19], [1, -0.19]].forEach(([s, z]) => { d.save().at(s * 0.09, 0.045, z).rz(Math.PI / 2); d.cyl(0, 0, 0, 0.045, 0.045, 0.045, C.yellow); d.restore(); });
    [-1, 1].forEach((s) => { d.save().at(s * 0.07, 0.11, -0.3).rx(Math.PI / 2); d.cyl(0, 0, 0, 0.05, 0.034, 0.13, C.steel); d.restore(); for (let i = 0; i < 3; i++) { const k = (t * 5 + i / 3) % 1; d.ell(s * 0.07, 0.11, -0.4 - k * 0.24, 0.05 * (1 - k), 0.05 * (1 - k), 0.08 * (1 - k), k < 0.4 ? '#fff2b0' : '#ff8b2b', 3); } });
    d.glow(0, 0.11, -0.46, 0.26, '#ff8b2b', 0.8);
    d.at(0, 0.11, 0).rx(0.22);
    const skin = '#6f8fb8', bellyC = '#eaf2fa';
    d.ell(0, 0.27, -0.02, 0.165, 0.26, 0.17, skin); d.ell(0, 0.23, 0.05, 0.125, 0.2, 0.13, bellyC);
    d.box(0, 0.12, 0, 0.32, 0.19, 0.3, '#28345c', 0.075); d.box(0, 0.15, 0.135, 0.09, 0.14, 0.04, C.white, 0.014); d.box(0, 0.13, 0.16, 0.036, 0.14, 0.014, C.red, 0.006); d.box(0, 0.215, 0.158, 0.05, 0.034, 0.022, C.red, 0.009);
    d.ell(0, 0.45, 0.09, 0.15, 0.115, 0.24, skin); d.ell(0, 0.415, 0.11, 0.128, 0.08, 0.2, bellyC);
    d.box(0, 0.395, 0.2, 0.19, 0.035, 0.16, '#8e2430', 0.016); for (let i = 0; i < 5; i++) d.cyl(-0.07 + i * 0.035, 0.413, 0.272 - abs(i - 2) * 0.012, 0.002, 0.014, 0.036, '#ffffff', 0.3);
    [-1, 1].forEach((s) => { d.ball(s * 0.105, 0.5, 0.18, 0.036, '#ffffff', 0.2); d.ball(s * 0.117, 0.498, 0.205, 0.019, C.black); d.save().at(s * 0.105, 0.54, 0.185).rz(s * -0.5); d.box(0, 0, 0, 0.09, 0.022, 0.06, '#4c678f', 0.01); d.restore(); d.limb(s * 0.15, 0.24, 0.02, s * 0.25, 0.17 + lean * s, 0.1, 0.035, '#28345c'); });
    d.save().at(0, 0.52, -0.08).rx(-0.5); d.cyl(0, 0.07, 0, 0.07, 0.006, 0.18, skin); d.restore();
    d.box(0.27, 0.12, 0.12, 0.05, 0.13, 0.18, '#7a4a28', 0.018); d.box(0.27, 0.13, 0.12, 0.056, 0.02, 0.05, C.gold, 0.006, 0.3);
    if (e.slow) slowMark(d, 0.62, t);
    d.restore();
  }
  // An incident: a server rack that is very much on fire, and knows it.
  function incident(d, e) {
    const t = e.t, st = sin(e.phase * 0.7);
    d.save().at(0, 0.02, 0).rz(st * 0.07).sc(1.06);
    [-1, 1].forEach((s) => { const lift = max(0, s * st) * 0.09; d.limb(s * 0.13, 0.17, 0, s * 0.15, 0.07 + lift, 0.03, 0.055, '#3a2430'); d.box(s * 0.15, 0.04 + lift, 0.05, 0.16, 0.08, 0.22, '#53303a', 0.035); });
    d.at(0, 0.12, 0);
    d.box(0, 0.33, 0, 0.5, 0.56, 0.4, '#3d2531', 0.05); d.box(0, 0.33, 0.19, 0.42, 0.48, 0.04, '#20131b', 0.018);
    [-1, 1].forEach((s) => { d.save().at(s * 0.1, 0.43, 0.212).rz(s * 0.32); d.box(0, 0, 0, 0.13, 0.075, 0.02, '#ffdd4a', 0.01, 3); d.box(-s * 0.012, -0.004, 0.012, 0.03, 0.05, 0.01, '#7a1408', 0.004); d.restore(); d.limb(s * 0.26, 0.4, 0, s * 0.37, 0.24 + st * 0.05 * s, 0.13, 0.05, '#3d2531'); d.ball(s * 0.38, 0.22 + st * 0.05 * s, 0.16, 0.075, '#ff5a2a', 0.8); });
    d.box(0, 0.25, 0.212, 0.26, 0.09, 0.02, '#ff6a1e', 0.012, 2.2); for (let i = 0; i < 5; i++) d.box(-0.1 + i * 0.05, i % 2 ? 0.225 : 0.275, 0.224, 0.028, 0.04, 0.012, '#20131b', 0.004);
    for (let i = 0; i < 4; i++) d.box(-0.12 + i * 0.08, 0.14, 0.213, 0.03, 0.02, 0.012, sin(t * 14 + i * 2) > 0 ? '#ff3b30' : '#53202a', 0.004, 2.5);
    for (let i = 0; i < 11; i++) { const k = (t * 1.5 + i * 0.137) % 1, a = i * 2.4, r = 0.17 * (1 - k * 0.55), s = (1 - k) * (0.13 + (i % 3) * 0.025); d.ell(cos(a) * r, 0.6 + k * 0.42, sin(a) * r * 0.8, s * 0.72, s * 1.25, s * 0.72, k < 0.25 ? '#ffe98a' : k < 0.6 ? '#ff9a2c' : '#f0421c', 2.6 - k * 1.4); }
    d.glow(0, 0.68, 0, 0.75, '#ff6a1e', 0.75 + sin(t * 17) * 0.12);
    d.save().at(0.16, 0.63, 0.12); d.cyl(0, 0, 0, 0.05, 0.05, 0.03, C.dark); d.ball(0, 0.04, 0, 0.045, '#ff2f2f', sin(t * 12) > 0 ? 4 : 0.6); d.restore();
    if (e.slow) slowMark(d, 0.95, t);
    d.restore();
  }
  function slowMark(d, y, t) { for (let i = 0; i < 3; i++) { const a = t * 4 + i / 3 * TAU; d.save().at(cos(a) * 0.24, y, sin(a) * 0.24).ry(a * 2).rx(0.8); d.box(0, 0, 0, 0.055, 0.055, 0.055, '#7bfff0', 0.012, 1.8); d.restore(); } }

  // -------------------------------------------------------- props & ship --
  function crate(d, s) { d.box(0, s / 2, 0, s, s, s, C.woodLite, 0.012); [-1, 1].forEach((y) => [-1, 1].forEach((k) => { d.box(0, s / 2 + y * s * 0.42, k * s * 0.5, s * 1.03, s * 0.16, s * 0.07, C.wood, 0.008); d.box(k * s * 0.5, s / 2 + y * s * 0.42, 0, s * 0.07, s * 0.16, s * 1.03, C.wood, 0.008); })); }
  function barrel(d, c) { d.cyl(0, 0.11, 0, 0.13, 0.16, 0.22, c || C.wood); d.cyl(0, 0.33, 0, 0.16, 0.13, 0.22, c || C.wood); [0.06, 0.22, 0.38].forEach((y) => d.torus(0, y, 0, y === 0.22 ? 0.158 : 0.143, 0.014, C.steel)); d.cyl(0, 0.44, 0, 0.12, 0.12, 0.01, C.woodDark); }
  function container(d, w, c, label) {
    d.box(0, 0.3, 0, w, 0.56, 0.62, c, 0.018, 0, 2.3);
    [-1, 1].forEach((x) => [-1, 1].forEach((z) => d.box(x * (w / 2 - 0.02), 0.3, z * 0.3, 0.06, 0.6, 0.05, C.ink, 0.012)));
    [0.03, 0.57].forEach((y) => [-1, 1].forEach((z) => d.box(0, y, z * 0.305, w, 0.05, 0.035, C.ink, 0.01)));
    if (label !== undefined) d.label(0, 0.3, 0.325, min(w * 0.8, 1.3), min(w * 0.2, 0.32), label, '#ffffff', 0.15);
  }
  function plant(d, s, t) {
    d.save().sc(s); d.cyl(0, 0.13, 0, 0.12, 0.16, 0.26, C.white); d.cyl(0, 0.255, 0, 0.14, 0.14, 0.02, '#4a2a18');
    for (let i = 0; i < 9; i++) { const a = i * 2.4, r = 0.2 + (i % 3) * 0.05, h = 0.5 + (i % 4) * 0.11, w = sin((t || 0) * 1.3 + i) * 0.015; d.limb(0, 0.26, 0, cos(a) * r * 0.6, h * 0.85, sin(a) * r * 0.6, 0.012, C.leaf); d.save().at(cos(a) * r + w, h, sin(a) * r).ry(-a).rz(-0.5); d.ell(0, 0, 0, 0.14, 0.025, 0.07, i % 2 ? C.leaf : C.leaf2); d.restore(); }
    d.restore();
  }
  function lamp(d, on) { d.cyl(0, 0.04, 0, 0.09, 0.07, 0.08, C.ink); d.cyl(0, 0.55, 0, 0.026, 0.02, 1.0, C.ink); d.limb(0, 1.05, 0, 0, 1.12, 0.14, 0.016, C.ink); d.cyl(0, 1.06, 0.17, 0.09, 0.04, 0.07, C.ink); d.ball(0, 1.015, 0.17, 0.055, '#ffd98a', 0.25 + on * 5); }
  function beanbag(d, c) { d.ell(0, 0.13, 0, 0.27, 0.16, 0.27, c); d.ell(0, 0.27, -0.12, 0.2, 0.17, 0.14, c); }
  function pingpong(d, t) {
    [-1, 1].forEach((x) => [-1, 1].forEach((z) => d.box(x * 0.62, 0.15, z * 0.3, 0.05, 0.3, 0.05, C.dark, 0.012)));
    d.box(0, 0.32, 0, 1.45, 0.04, 0.82, '#177a63', 0.012); d.box(0, 0.342, 0, 1.42, 0.006, 0.02, C.white, 0.002); [-1, 1].forEach((z) => d.box(0, 0.342, z * 0.39, 1.45, 0.006, 0.02, C.white, 0.002)); d.box(0, 0.39, 0, 0.015, 0.1, 0.88, C.white, 0.004);
    const k = (t * 0.9) % 2, x = k < 1 ? -0.6 + k * 1.2 : 0.6 - (k - 1) * 1.2, q = k % 1; d.ball(x, 0.37 + abs(sin(q * Math.PI * 1.5)) * 0.22, sin(t) * 0.15, 0.026, '#ffffff', 0.5);
    d.save().at(-0.55, 0.36, 0.25).ry(0.5); d.cyl(0, 0, 0, 0.075, 0.075, 0.016, C.red); d.box(0, 0, 0.1, 0.03, 0.02, 0.08, C.wood, 0.006); d.restore();
  }
  function hotTub(d, t) {
    d.cyl(0, 0.17, 0, 0.6, 0.62, 0.34, C.wood); for (let i = 0; i < 18; i++) { const a = i / 18 * TAU; d.save().at(cos(a) * 0.615, 0.17, sin(a) * 0.615).ry(-a); d.box(0, 0, 0, 0.02, 0.33, 0.17, i % 2 ? C.woodLite : C.wood, 0.006); d.restore(); }
    d.torus(0, 0.35, 0, 0.6, 0.045, C.white); d.cyl(0, 0.3, 0, 0.56, 0.56, 0.04, '#3fd6e8', 0.35);
    for (let i = 0; i < 10; i++) { const a = i * 2.4, r = 0.45 * Math.sqrt(i / 10), k = (t * 0.8 + i * 0.31) % 1; d.ball(cos(a) * r, 0.325 + k * 0.02, sin(a) * r, 0.05 * (1 - k), '#d9fbff', 0.5); }
    d.save().at(cos(t * 0.3) * 0.25, 0.32 + sin(t * 2) * 0.01, sin(t * 0.3) * 0.25).ry(-t * 0.3).sc(0.13); duck(d, {}); d.restore();
    for (let i = 0; i < 3; i++) { const k = (t * 0.3 + i / 3) % 1; d.glow(sin(i * 5) * 0.3, 0.45 + k * 0.4, cos(i * 5) * 0.3, 0.2 + k * 0.15, '#ffffff', 0.12 * (1 - k)); }
  }
  // Rubber-duck debugging, at scale: the ship's figurehead. ~2 units tall.
  function duck(d, o) {
    const y = '#ffcf1f';
    d.ell(0, 0.55, -0.05, 0.72, 0.55, 0.9, y); d.save().at(0, 0.8, -0.82).rx(-0.7); d.ell(0, 0, 0, 0.3, 0.16, 0.32, y); d.restore();
    [-1, 1].forEach((s) => { d.save().at(s * 0.64, 0.68, -0.1).rz(s * -0.2).rx(-0.25); d.ell(0, 0, 0, 0.16, 0.3, 0.5, '#ffbe0a'); d.restore(); });
    d.save().at(0, 1.38, 0.38); if (o.nod) d.rx(o.nod); if (o.turn) d.ry(o.turn);
    d.ball(0, 0, 0, 0.5, y); d.ell(0, -0.1, 0.52, 0.25, 0.075, 0.24, '#ff7a1a'); d.ell(0, -0.17, 0.48, 0.2, 0.05, 0.19, '#e85f0c'); d.ell(0, 0.48, -0.06, 0.09, 0.14, 0.12, y);
    if (o.shades) { [-1, 1].forEach((s) => { d.save().at(s * 0.21, 0.1, 0.43).ry(s * 0.35); d.box(0, 0, 0, 0.36, 0.23, 0.08, C.black, 0.05); d.box(-0.08, 0.05, 0.044, 0.1, 0.03, 0.006, '#ffffff', 0.003, 0.8); d.restore(); d.box(s * 0.44, 0.14, 0.12, 0.05, 0.05, 0.5, C.black, 0.02); }); d.box(0, 0.15, 0.49, 0.14, 0.05, 0.05, C.black, 0.02); }
    else [-1, 1].forEach((s) => { d.ball(s * 0.22, 0.12, 0.42, 0.085, C.black); d.ball(s * 0.2, 0.155, 0.492, 0.026, '#ffffff', 0.8); });
    if (o.hat) { d.save().at(0, 0.27, 0).sc(1.75); captainHat(d, true); d.restore(); }
    d.restore();
  }

  // The Product: a rocket that gets built up as the company raises money.
  function product(d, o) {
    const { t, stage, health } = o, hit = o.hit || 0, hc = health > 0.5 ? '#3dffa0' : health > 0.2 ? '#ffb13d' : '#ff4637';
    d.cyl(0, 0.05, 0, 0.62, 0.56, 0.1, '#39435f'); d.torus(0, 0.1, 0, 0.53, 0.03, hc, 2.2 + sin(t * 3) * 0.6 + hit * 4); d.cyl(0, 0.106, 0, 0.5, 0.5, 0.01, '#28304a');
    for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; d.save().at(cos(a) * 0.4, 0.113, sin(a) * 0.4).ry(-a); d.box(0, 0, 0, 0.12, 0.008, 0.07, i % 2 ? C.yellow : C.ink, 0.002); d.restore(); }
    // gantry
    if (stage < 5) { d.save().at(0, 0, -0.44); [-1, 1].forEach((s) => d.box(s * 0.09, 0.75, 0, 0.035, 1.3, 0.035, C.coral, 0.008)); for (let i = 0; i < 7; i++) { d.save().at(0, 0.24 + i * 0.18, 0).rz(i % 2 ? 0.75 : -0.75); d.box(0, 0, 0, 0.23, 0.022, 0.022, C.coral, 0.006); d.restore(); } d.box(0, 1.1, 0.14, 0.13, 0.03, 0.28, C.coral, 0.01); d.restore(); }
    const s = 1.0 + stage * 0.06;
    d.save().at(sin(t * 60) * hit * 0.03, 0.12 + (stage >= 5 ? 0.16 + sin(t * 2) * 0.05 : 0), 0).sc(s).ry(0.5 + (stage >= 5 ? t * 0.5 : 0));
    const body = stage === 0 ? '#c89a63' : C.white, nose = stage >= 4 ? C.gold : C.coral;
    d.cyl(0, 0.1, 0, 0.13, 0.19, 0.1, C.dark); d.cyl(0, 0.3, 0, 0.2, 0.25, 0.32, body); d.cyl(0, 0.6, 0, 0.25, 0.21, 0.3, body); d.torus(0, 0.46, 0, 0.247, 0.016, nose, stage >= 4 ? 0.4 : 0);
    if (stage >= 1) { d.cyl(0, 0.84, 0, 0.21, 0.11, 0.2, nose); d.ell(0, 0.94, 0, 0.11, 0.12, 0.11, nose); d.ball(0, 1.08, 0, 0.032, hc, 2.6); }
    else { d.torus(0, 0.75, 0, 0.205, 0.02, C.woodDark); d.label(0, 0.34, 0.246, 0.34, 0.1, 6, C.ink); }
    d.save().at(0, 0.62, 0.215).rx(Math.PI / 2 - 0.1); d.cyl(0, 0, 0, 0.1, 0.1, 0.045, nose); d.cyl(0, 0.022, 0, 0.074, 0.074, 0.015, '#7fe0ff', 0.9); d.restore();
    const fins = stage >= 2 ? 4 : 3; for (let i = 0; i < fins; i++) { d.save().ry(i / fins * TAU + 0.4); d.save().at(0, 0.2, 0.25).rx(-0.35); d.box(0, 0, 0, 0.045, 0.32, 0.2, nose, 0.02); d.restore(); d.restore(); }
    if (stage >= 3) [-1, 1].forEach((k) => { d.cyl(k * 0.3, 0.27, 0, 0.07, 0.07, 0.36, body); d.cyl(k * 0.3, 0.51, 0, 0.07, 0.01, 0.13, nose); d.cyl(k * 0.3, 0.07, 0, 0.06, 0.04, 0.06, C.dark); });
    if (stage >= 5) for (let i = 0; i < 6; i++) { const k = (t * 3 + i / 6) % 1; d.ell(0, 0.06 - k * 0.24, 0, 0.12 * (1 - k), 0.12 * (1 - k), 0.12 * (1 - k), k < 0.3 ? '#bff4ff' : '#4db4ff', 3); }
    d.restore();
    d.layer = 1; d.cyl(0, 0.85, 0, 0.5, 0.6, 1.5, hc, 0.1 + hit * 0.5, 9); d.layer = 0;
    d.glow(0, 0.25, 0, 0.9, hc, 0.28 + hit * 1.4);
  }

  // The Backlog: an infested cargo container enemies pour out of.
  function backlog(d, t, open) {
    d.save().ry(Math.PI / 2);
    d.box(0, 0.62, -0.98, 1.16, 1.2, 0.06, '#5b2f8a', 0.02, 0, 2.4); [-1, 1].forEach((s) => d.box(s * 0.56, 0.62, -0.45, 0.06, 1.2, 1.1, '#7a41b5', 0.02, 0, 2.2)); d.box(0, 1.2, -0.45, 1.18, 0.07, 1.14, '#7a41b5', 0.02, 0, 2.6); d.box(0, 0.03, -0.45, 1.1, 0.04, 1.08, C.black, 0.01);
    [-1, 1].forEach((s) => { d.box(s * 0.56, 0.62, 0.1, 0.09, 1.24, 0.09, C.yellow, 0.02); d.save().at(s * 0.58, 0.62, 0.14).ry(s * (2.0 + sin(t * 1.5) * 0.04)); d.box(-s * 0.27, 0, 0, 0.52, 1.1, 0.05, '#7a41b5', 0.015, 0, 2.1); d.restore(); });
    d.box(0, 1.22, 0.1, 1.24, 0.12, 0.1, C.yellow, 0.02);
    d.save().at(0, 1.47, 0.1); d.box(0, 0, 0, 1.28, 0.32, 0.07, C.ink, 0.03); d.label(0, 0, 0.045, 1.14, 0.285, 0, '#9dff6b', 1.5 + sin(t * 9) * 0.3); d.restore();
    d.ell(0, 0.6, -0.8, 0.45, 0.5, 0.08, '#4dff5e', 0.35 + open * 0.9);
    for (let i = 0; i < 4; i++) { const b = sin(t * 1.7 + i * 2.2); if (b > -0.4) [-1, 1].forEach((s) => d.ball(-0.3 + i * 0.2 + s * 0.035, 0.32 + ((i * 7) % 4) * 0.17, -0.68, 0.022, '#eaff6b', 3)); }
    d.glow(0, 0.55, -0.1, 1.0, '#4dff5e', 0.3 + open * 0.5);
    for (let i = 0; i < 5; i++) { const k = (t * 0.4 + i / 5) % 1; d.glow(sin(i * 4 + t) * 0.4, 0.1 + k * 0.9, 0.15 + k * 0.4, 0.2, '#4dff5e', 0.18 * (1 - k)); }
    d.restore();
  }

  // Empty desk with a bouncing "+" beacon.
  function emptyDesk(d, t, hover, seed) {
    const s = 1 + hover * 0.08; d.save().sc(s);
    d.save().at(0, 0, -0.24).ry(sin(seed) * 0.6); chair(d, C.woodDark); d.restore();
    d.save().at(0, 0, 0.1); desk(d, 1); d.box(0.2, 0.02, 0, 0.18, 0.04, 0.13, C.paper, 0.008); d.save().at(-0.18, 0.05, 0).ry(0.3); d.box(0, 0, 0, 0.2, 0.1, 0.16, '#d6a366', 0.008); d.box(0, 0.052, 0, 0.05, 0.004, 0.16, '#f2dcb0', 0.001); d.restore(); d.restore();
    plus(d, 1.16 + sin(t * 2.6 + seed) * 0.05, t + seed, '#18d873', hover); d.restore();
  }
  function plus(d, y, t, c, hover) {
    d.save().at(0, y, 0).ry(sin(t * 0.9) * 0.4).rx(-0.5).sc(1.45 + hover * 0.4);
    d.box(0, 0, 0, 0.26, 0.085, 0.085, c, 0.035, 1.1 + hover * 1.2); d.box(0, 0, 0, 0.085, 0.26, 0.085, c, 0.035, 1.1 + hover * 1.2); d.glow(0, 0, 0, 0.34, c, 0.32 + hover * 0.6); d.restore();
  }

  function gull(d, t) { const f = sin(t * 7) * 0.5; d.ell(0, 0, 0, 0.1, 0.09, 0.22, '#ffffff'); d.ball(0, 0.06, 0.2, 0.075, '#ffffff'); d.cyl(0, 0.05, 0.29, 0.012, 0.02, 0.03, C.orange); d.ell(0, 0.05, 0.28, 0.02, 0.015, 0.06, C.orange); [-1, 1].forEach((s) => { d.save().at(s * 0.06, 0.03, 0).rz(s * f); d.ell(s * 0.2, 0, 0, 0.2, 0.018, 0.09, '#ffffff'); d.save().at(s * 0.38, 0, 0).rz(s * f * 0.8); d.ell(s * 0.14, 0, -0.03, 0.16, 0.014, 0.06, '#6d7a90'); d.restore(); d.restore(); }); }
  function dolphin(d) { const c = '#5b8fc9'; d.ell(0, 0, 0, 0.26, 0.28, 0.85, c); d.ell(0, -0.08, 0.06, 0.2, 0.22, 0.7, '#e4f1fb'); d.ell(0, -0.02, 0.86, 0.09, 0.075, 0.26, c); d.save().at(0, 0.26, -0.1).rx(-0.6); d.cyl(0, 0.1, 0, 0.12, 0.01, 0.32, c); d.restore(); [-1, 1].forEach((s) => { d.ball(s * 0.19, 0.07, 0.56, 0.035, C.black); d.save().at(s * 0.24, -0.1, 0.25).rz(-s * 0.7); d.ell(0, 0, 0, 0.2, 0.03, 0.1, c); d.restore(); d.save().at(s * 0.18, 0, -0.88).ry(s * 0.5); d.ell(0, 0, 0, 0.24, 0.03, 0.12, c); d.restore(); }); }
  function buoy(d, t, on) { d.save().rz(sin(t * 1.3) * 0.12).rx(cos(t) * 0.1); d.cyl(0, 0.05, 0, 0.5, 0.6, 0.4, C.red); d.torus(0, 0.24, 0, 0.55, 0.07, C.white); d.cyl(0, 0.75, 0, 0.32, 0.1, 1.1, C.red); d.cyl(0, 0.8, 0, 0.22, 0.17, 0.25, C.white); d.ball(0, 1.4, 0, 0.13, '#ffe08a', 0.4 + on * (sin(t * 3) > 0.3 ? 5 : 0.4)); d.restore(); }
  function island(d, kind, t, night) {
    d.ell(0, -0.6, 0, 5.2, 1.5, 4, '#f3d79b'); d.ell(0.4, 0.1, -0.3, 3.7, 1.5, 2.8, '#5fc46a'); d.ell(-1.2, 0.5, -0.5, 1.8, 1.6, 1.6, '#48ad5c');
    if (kind) { d.cyl(1.4, 2.7, 0, 0.75, 0.5, 3.2, C.white); d.cyl(1.4, 2.4, 0, 0.705, 0.64, 0.7, C.red); d.cyl(1.4, 3.6, 0, 0.602, 0.545, 0.6, C.red); d.cyl(1.4, 4.4, 0, 0.7, 0.7, 0.12, C.ink); d.cyl(1.4, 4.75, 0, 0.36, 0.36, 0.6, '#ffe9a8', 0.6 + night * 5); d.cyl(1.4, 5.3, 0, 0.6, 0.04, 0.5, C.red); d.glow(1.4, 4.75, 0, 2 + night * 2, '#ffd98a', 0.15 + night * 0.9); }
    else [[-0.6, 0.3], [1.5, -0.5], [0.5, 1.1]].forEach(([x, z], i) => { const h = 2.6 + i * 0.5, b = 0.35 * (i - 1) + sin(t + i) * 0.05; for (let k = 0; k < 5; k++) d.limb(x + b * (k / 5) ** 2 * 2, 1 + h * k / 5, z, x + b * ((k + 1) / 5) ** 2 * 2, 1 + h * (k + 1) / 5, z, 0.15 - k * 0.012, C.wood); d.save().at(x + b * 2, 1 + h, z); for (let k = 0; k < 7; k++) { d.save().ry(k / 7 * TAU + sin(t + k) * 0.05).rx(0.45); d.ell(0, 0, 0.85, 0.24, 0.05, 0.95, k % 2 ? C.leaf : C.leaf2); d.restore(); } d.ball(0.14, -0.1, 0.1, 0.14, C.woodDark); d.ball(-0.12, -0.12, 0.05, 0.14, C.woodDark); d.restore(); });
  }

  // ---- chunky 3D lettering for the title, on a 5x5 grid ----
  const FONT = { S: ['01111', '11000', '01110', '00011', '11110'], H: ['11011', '11011', '11111', '11011', '11011'], I: ['111', '111', '111', '111', '111'], P: ['11110', '11011', '11110', '11000', '11000'], A: ['01110', '11011', '11111', '11011', '11011'], E: ['11111', '11000', '11110', '11000', '11111'], N: ['11011', '11111', '11111', '11111', '11011'], '!': ['11', '11', '11', '00', '11'] };
  FONT.I = ['11', '11', '11', '11', '11']; FONT.N = ['110011', '111011', '111111', '110111', '110011'];
  function wordWidth(w) { return [...w].reduce((s, ch) => s + FONT[ch][0].length + 0.75, -0.75); }
  // Draws `word` centred, letters 5 units tall; colours cycle per letter.
  function word(d, w, t, colors) {
    let x = -wordWidth(w) / 2;
    [...w].forEach((ch, li) => {
      const g = FONT[ch], n = g[0].length, c = colors[li % colors.length];
      d.save().at(x + n / 2, sin(t * 1.7 + li * 0.75) * 0.22, 0).rz(sin(t * 1.3 + li) * 0.045).rx(sin(t * 1.1 + li * 0.6) * 0.06);
      // horizontal runs merge into one block, so strokes read as solid
      const runs = (count, len, on, put) => { for (let i = 0; i < count; i++) { let k = 0; while (k < len) { if (!on(i, k)) { k++; continue; } let e = k; while (e < len && on(i, e)) e++; put(i, (k + e) / 2, e - k); k = e; } } };
      // vertical runs overlap the horizontal ones so no seams show
      runs(5, n, (r, k) => g[r][k] === '1', (r, mid, len) => { d.box(mid - n / 2, 2 - r, 0, len + 0.14, 1.14, 1.25, c, 0.2, 0.2); d.box(mid - n / 2, 2 - r, -0.55, len + 0.6, 1.62, 1.0, C.ink, 0.3); });
      // fill the dimples where four rounded cells meet
      for (let r = 0; r < 4; r++) for (let k = 0; k < n - 1; k++) if (g[r][k] + g[r][k + 1] + g[r + 1][k] + g[r + 1][k + 1] === '1111') d.box(k + 1 - n / 2, 1.5 - r, 0, 1, 1, 1.29, c, 0.01);
      runs(n, 5, (k, r) => g[r][k] === '1', (k, mid, len) => { if (len > 1) d.box(k + 0.5 - n / 2, 2.5 - mid, 0, 1.14, len + 0.14, 1.25, c, 0.2, 0.2); });
      d.restore(); x += n + 0.75;
    });
  }

  // Seated/standing figure of the acquirer for the offer dialog.
  function acquirer(d, t) {
    person(d, {
      t, skin: '#f0b48a', hair: '#6d6f7d', hairStyle: 'side', shirt: '#1c2340', pants: '#1c2340', shoe: '#2b1b16', mood: 1, belly: true, armL: [-0.28, 0.2, 0.18], armR: [0.28, 0.2, 0.18],
      torso: (q) => { q.box(0, 0.2, 0.1, 0.1, 0.2, 0.03, C.white, 0.012); q.box(0, 0.24, 0.125, 0.09, 0.035, 0.02, C.red, 0.01); },
      extra: (q) => { beard(q, '#6d6f7d'); q.cyl(0, 0.19, -0.01, 0.27, 0.27, 0.022, C.black); q.cyl(0, 0.34, -0.01, 0.175, 0.19, 0.3, C.black); q.cyl(0, 0.225, -0.01, 0.18, 0.182, 0.05, C.gold, 0.3); q.save().at(0.088, 0.005, 0.18).rx(Math.PI / 2); q.torus(0, 0, 0, 0.052, 0.011, C.gold, 0.4); q.restore(); }
    });
    d.save().at(0.34, 0.45, 0.24).ry(-0.3); d.box(0, 0, 0, 0.34, 0.24, 0.1, '#7a4a28', 0.02); d.box(0, 0.14, 0, 0.12, 0.03, 0.03, C.gold, 0.012); for (let i = 0; i < 3; i++) d.box(-0.1 + i * 0.1, 0.12, 0.0, 0.08, 0.05, 0.09, '#57c46d', 0.008, 0.2); d.restore();
  }

  window.Game = window.Game || {};
  window.Game.Models = { C, ROLE, TAU, clamp, ease, person, teammate, ceo, bug, competitor, incident, crate, barrel, container, plant, lamp, beanbag, pingpong, hotTub, duck, product, backlog, emptyDesk, plus, keycap, extinguisher, mug, rack, gull, dolphin, buoy, island, word, wordWidth, acquirer };
})();
