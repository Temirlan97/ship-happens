// All sound effects are synthesized with the Web Audio API at runtime — no
// audio files. Every action layers 2-3 primitives (tone/sweep/noise) with
// slight randomization so repeated sounds (shots, hits) don't feel robotic.
(function () {
  let ctx = null;
  let muted = false;

  function ensureCtx() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended' && !document.hidden) ctx.resume();
    return ctx;
  }

  // Everything runs through one compressed master bus, so a screen full of
  // explosions gets denser instead of clipping.
  let master = null, music = null;
  function out() {
    if (!master) {
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.9;
      const comp = ctx.createDynamicsCompressor();
      master.connect(comp).connect(ctx.destination);
    }
    return master;
  }

  function envGain(t0, attack, duration, peak) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    return g;
  }

  function tone(freq, duration, type, peak, opts) {
    if (muted || !ctx) return;
    opts = opts || {};
    const t0 = ctx.currentTime + (opts.delay || 0);
    const osc = ctx.createOscillator();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (opts.detune) osc.detune.value = opts.detune;
    const g = envGain(t0, opts.attack || 0.008, duration, peak || 0.25);
    let node = osc;
    if (opts.filterFreq) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = opts.filterFreq;
      node.connect(f); node = f;
    }
    node.connect(g).connect(out());
    osc.start(t0);
    osc.stop(t0 + duration + 0.03);
  }

  function sweep(freqStart, freqEnd, duration, type, peak, opts) {
    if (muted || !ctx) return;
    opts = opts || {};
    const t0 = ctx.currentTime + (opts.delay || 0);
    const osc = ctx.createOscillator();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freqStart, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), t0 + duration);
    const g = envGain(t0, opts.attack || 0.008, duration, peak || 0.25);
    osc.connect(g).connect(out());
    osc.start(t0);
    osc.stop(t0 + duration + 0.03);
  }

  function noiseBurst(duration, peak, filterFreq, opts) {
    if (muted || !ctx) return;
    opts = opts || {};
    const t0 = ctx.currentTime + (opts.delay || 0);
    const size = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, size, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < size; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / size);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = opts.filterType || 'lowpass';
    filter.frequency.setValueAtTime(filterFreq || 1500, t0);
    if (opts.filterSweepTo) filter.frequency.exponentialRampToValueAtTime(opts.filterSweepTo, t0 + duration);
    const g = envGain(t0, opts.attack || 0.004, duration, peak || 0.3);
    src.connect(filter).connect(g).connect(out());
    src.start(t0);
  }

  const rnd = (a, b) => a + Math.random() * (b - a);

  // ---- music and sea ----------------------------------------------------
  // A small generative band: plucked melody, bass, pad and brushes, composed
  // bar by bar. It listens to the game — drums join while a sprint is running,
  // and the storm and night legs of the voyage move to darker chords.
  const BRIGHT = [[0, 4, 7, 11], [9, 12, 16, 19], [5, 9, 12, 16], [7, 11, 14, 17]];
  const DARK = [[9, 12, 16, 19], [5, 9, 12, 16], [2, 5, 9, 12], [4, 8, 11, 14]];
  const STEP = 60 / 104 / 4;
  let nextStep = 0, step = 0, motif = [], timer = null, surf = null;
  const hz = (semi) => 130.81 * Math.pow(2, semi / 12);

  function note(freq, at, len, type, peak, attack, cutoff) {
    const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o.type = type; o.frequency.value = freq;
    f.type = 'lowpass'; f.frequency.value = cutoff;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(f).connect(g).connect(music);
    o.start(at); o.stop(at + len + 0.05);
  }
  let hiss = null;
  function brush(at, len, peak, freq) {
    const n = ctx.createBufferSource(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    n.buffer = hiss; f.type = 'highpass'; f.frequency.value = freq;
    g.gain.setValueAtTime(peak, at); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    n.connect(f).connect(g).connect(music);
    n.start(at, Math.random()); n.stop(at + len + 0.02);
  }
  function playStep(at) {
    const core = window.Game.Core, wave = core && core.waves ? core.waves.waveIndex : 0;
    const playing = core && core.state === 'playing', busy = playing && core.enemies.length > 0;
    const dark = wave >= 8, s = step % 16, bar = Math.floor(step / 16), chord = (dark ? DARK : BRIGHT)[bar % 4];
    if (s === 0) {
      // Same motif for two bars, then a variation, so it sounds written.
      if (bar % 2 === 0) motif = Array.from({ length: 16 }, (_, i) => (Math.random() < (i % 4 === 0 ? 0.75 : i % 2 ? 0.16 : 0.45) ? Math.floor(Math.random() * 4) : -1));
      chord.forEach((n, i) => note(hz(n) * (1 + i * 0.0015), at, STEP * 17, 'triangle', 0.022, 0.5, 900));
    }
    if (s === 0 || s === 6 || (busy && s === 10) || (s === 12 && bar % 2)) note(hz(chord[s === 12 ? 2 : 0] - 12), at, STEP * 3.2, 'triangle', 0.13, 0.012, 420);
    const m = motif[s];
    if (m >= 0) {
      const f = hz(chord[m] + 12);
      note(f, at, 0.42, 'sine', 0.055, 0.004, 5000);
      note(f * 4, at, 0.09, 'sine', 0.012, 0.002, 9000); // mallet tick
    }
    if (playing && s % 4 === 2) brush(at, 0.05, 0.022, 7000);
    if (busy) {
      if (s === 0 || s === 8 || s === 11) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(130, at); o.frequency.exponentialRampToValueAtTime(42, at + 0.12); g.gain.setValueAtTime(0.2, at); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.2); o.connect(g).connect(music); o.start(at); o.stop(at + 0.22); }
      if (s === 4 || s === 12) brush(at, 0.13, 0.07, 1800);
      if (s % 2 === 0) brush(at, 0.03, 0.018, 8500);
    }
    step++;
  }
  function tick() {
    if (!ctx || ctx.state !== 'running') return;
    const core = window.Game.Core, quiet = core && (core.state === 'paused' || core.state === 'gameover');
    music.gain.setTargetAtTime(quiet ? 0.18 : 0.75, ctx.currentTime, 0.4);
    const storm = core && core.waves && core.waves.waveIndex >= 8 && core.waves.waveIndex < 10;
    surf.gain.setTargetAtTime((storm ? 0.1 : 0.045) * (1 + 0.5 * Math.sin(ctx.currentTime * 0.7)), ctx.currentTime, 0.4);
    if (nextStep < ctx.currentTime) nextStep = ctx.currentTime + 0.06;
    while (nextStep < ctx.currentTime + 0.3) { playStep(nextStep); nextStep += STEP * (step % 2 ? 0.88 : 1.12); }
  }

  const SFX = {
    // Browsers only allow sound after a gesture; main.js calls this on the first one.
    startMusic() {
      if (timer) return;
      ensureCtx();
      music = ctx.createGain(); music.gain.value = 0.75; music.connect(out());
      hiss = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
      const data = hiss.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      const sea = ctx.createBufferSource(), f = ctx.createBiquadFilter();
      surf = ctx.createGain(); surf.gain.value = 0.0001;
      sea.buffer = hiss; sea.loop = true; f.type = 'lowpass'; f.frequency.value = 520;
      sea.connect(f).connect(surf).connect(out()); sea.start();
      timer = setInterval(tick, 90);
      document.addEventListener('visibilitychange', () => { if (document.hidden) ctx.suspend(); else ctx.resume(); });
    },
    thunder() {
      ensureCtx();
      noiseBurst(0.25, 0.22, 1400, { delay: 0.25, filterSweepTo: 300 });
      noiseBurst(2.4, 0.42, 260, { delay: 0.35, filterSweepTo: 60, attack: 0.08 });
    },
    init() { ensureCtx(); },
    setMuted(v) { muted = v; if (master) master.gain.setTargetAtTime(v ? 0 : 0.9, ctx.currentTime, 0.04); },
    isMuted() { return muted; },

    // ---- attacks ----
    engineerShoot() { // bolt — a keyboard-clack flourish is the primary sound here
      ensureCtx();
      const clicks = 3 + Math.floor(Math.random() * 2);
      for (let i = 0; i < clicks; i++) {
        noiseBurst(0.03, rnd(0.32, 0.4), rnd(2200, 3400), { delay: i * rnd(0.018, 0.03), filterType: 'bandpass', attack: 0.0008 });
        tone(rnd(1800, 2400), 0.02, 'square', 0.05, { delay: i * rnd(0.018, 0.03) + 0.002 });
      }
      sweep(rnd(1400, 1700), rnd(2400, 2800), 0.07, 'triangle', 0.06, { delay: clicks * 0.026 });
    },
    sreShoot() { // lob — a short "dispatch" beep-boop, then the rollback whoosh
      ensureCtx();
      tone(rnd(760, 820), 0.05, 'square', 0.09);
      tone(rnd(560, 600), 0.05, 'square', 0.09, { delay: 0.07 });
      noiseBurst(0.18, 0.22, 700, { filterSweepTo: 200, delay: 0.14 });
      tone(90, 0.16, 'sine', 0.22, { delay: 0.14 });
    },
    qaShoot() { // lightning — a quick "test pass" chime, then the zap
      ensureCtx();
      tone(1500, 0.05, 'sine', 0.09);
      tone(1900, 0.06, 'sine', 0.11, { delay: 0.05 });
      for (let i = 0; i < 4; i++) noiseBurst(0.04, 0.14, rnd(3000, 7000), { delay: 0.1 + i * 0.02, filterType: 'highpass' });
      sweep(2200, 3200, 0.08, 'sawtooth', 0.12, { delay: 0.1 });
      sweep(180, 60, 0.4, 'sine', 0.12, { delay: 0.12 });
    },

    // ---- impacts ----
    engineerImpact() {
      ensureCtx();
      tone(rnd(900, 1100), 0.07, 'sine', 0.14);
      noiseBurst(0.05, 0.1, 4000);
    },
    sreImpact() {
      ensureCtx();
      noiseBurst(0.32, 0.32, 900, { filterSweepTo: 150 });
      tone(55, 0.35, 'sine', 0.28);
      for (let i = 0; i < 3; i++) noiseBurst(0.03, 0.08, rnd(2000, 5000), { delay: 0.05 + i * 0.04, filterType: 'highpass' });
    },

    hit() { ensureCtx(); noiseBurst(0.05, 0.1, 2500); },
    death() {
      ensureCtx();
      sweep(rnd(420, 480), 120, 0.3, 'sine', 0.14);
      sweep(rnd(620, 700), 200, 0.3, 'sine', 0.08, { delay: 0.04, detune: 6 });
    },
    budgetGain() {
      ensureCtx();
      tone(1250, 0.07, 'sine', 0.13);
      tone(1660, 0.09, 'sine', 0.13, { delay: 0.05 });
    },
    place() {
      ensureCtx();
      tone(220, 0.09, 'square', 0.12);
      sweep(700, 1300, 0.12, 'sine', 0.12, { delay: 0.03 });
    },
    promote() {
      ensureCtx();
      [660, 880, 1100, 1320].forEach((f, i) => tone(f, 0.16, 'triangle', 0.16, { delay: i * 0.06 }));
    },
    error() { ensureCtx(); tone(140, 0.15, 'sawtooth', 0.15); },
    sprintStart() {
      ensureCtx();
      sweep(160, 90, 0.5, 'sawtooth', 0.16);
      tone(220, 0.5, 'triangle', 0.12, { delay: 0.05 });
    },
    fundingRound() {
      ensureCtx();
      [523, 659, 784, 988, 1175].forEach((f, i) => tone(f, 0.3, 'triangle', 0.18, { delay: i * 0.09 }));
    },
    leak() { // an enemy reached Production — a costly miss
      ensureCtx();
      noiseBurst(0.28, 0.26, 300);
      sweep(220, 55, 0.32, 'square', 0.18);
    },
    budgetStolen() {
      ensureCtx();
      sweep(500, 260, 0.22, 'sawtooth', 0.16);
      noiseBurst(0.12, 0.14, 1200);
    },
    payday() {
      ensureCtx();
      tone(330, 0.12, 'square', 0.1);
      tone(260, 0.14, 'square', 0.09, { delay: 0.08 });
    },
    stun() {
      ensureCtx();
      for (let i = 0; i < 5; i++) noiseBurst(0.03, 0.1, rnd(1500, 4000), { delay: i * 0.03, filterType: 'highpass' });
      sweep(700, 90, 0.3, 'square', 0.12);
    },
    gameOver() {
      ensureCtx();
      [220, 196, 174, 146].forEach((f, i) => tone(f, 0.5, 'triangle', 0.2, { delay: i * 0.22 }));
    },
    // The CEO's "All-Hands" — deliberately bigger than fundingRound() (a
    // long cooldown deserves a moment that actually sounds like one): a low
    // boom for weight, a rising sweep for anticipation, a noise punch on
    // the hit, then a wider triumphant chord than fundingRound's plain
    // arpeggio.
    allHands() {
      ensureCtx();
      tone(70, 0.5, 'sine', 0.3);
      sweep(300, 900, 0.18, 'sawtooth', 0.14);
      noiseBurst(0.15, 0.3, 2000, { delay: 0.16, filterType: 'bandpass' });
      [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.45, 'triangle', 0.22, { delay: 0.18 + i * 0.05 }));
      [261, 329, 392].forEach((f) => tone(f, 0.6, 'sine', 0.14, { delay: 0.18 }));
    },
    // Per-tick electric crackle for All-Hands' repeated bug strikes — kept
    // short and bright since it can repeat every tickIntervalMs for the
    // whole channel, unlike allHands()'s one-time cast fanfare above.
    ceoAllHandsZap() {
      ensureCtx();
      noiseBurst(0.05, 0.22, 6500, { filterType: 'highpass', attack: 0.001 });
      sweep(2600, 500, 0.1, 'sawtooth', 0.14);
    },
    // A single, slightly meatier zap for Fix Bugs — fires less often than
    // All-Hands' ticks (its own fireRateMs), so it can afford a bit more
    // weight (an added low thump) without becoming fatiguing.
    ceoFixBugsZap() {
      ensureCtx();
      noiseBurst(0.06, 0.26, 5500, { filterType: 'highpass', attack: 0.001 });
      sweep(2000, 300, 0.14, 'sawtooth', 0.16);
      tone(70, 0.1, 'sine', 0.16, { delay: 0.02 });
    }
  };

  window.Game = window.Game || {};
  window.Game.Audio = SFX;
})();
