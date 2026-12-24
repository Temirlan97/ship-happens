// Game state machine + main loop: input, payroll/economy, funding-round
// progression, perk choices, desk-based hiring, and the endless Scale-Up
// flow. This is the file that carries the "feels like running a startup,
// not a fantasy TD" systems — see the integration-order comment on
// Core.update for why the steps are ordered the way they are.
(function () {
  const CFG = window.Game.Config;
  const PATH = window.Game.Path;
  const { Enemy, Tower, strokeGlowPath, jaggedPoints } = window.Game.Entities;
  const { WaveManager } = window.Game.Waves;

  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  // The world's own pixel layout is fixed forever at this one reference
  // size (matches every direct PATH.relayout(1600,1000) call in the test
  // suite, so the default desktop look is unchanged) — only the camera
  // adapts to whatever real viewport/zoom/pan the player has from here on.
  PATH.init(1600, 1000);
  window.Game.Camera.init(canvas.width, canvas.height, PATH.BOARD_W, PATH.BOARD_H);

  function loadBestSprint() {
    try { return parseInt(localStorage.getItem('ship_happens_best_sprint') || '0', 10) || 0; }
    catch (e) { return 0; }
  }
  function saveBestSprint(n) {
    try { localStorage.setItem('ship_happens_best_sprint', String(n)); } catch (e) { /* file:// storage can be unavailable */ }
  }
  // A preference, not run state — persists across restarts, unlike everything
  // else the CEO tracks. Defaults to a coin flip on first-ever load rather
  // than always defaulting to one gender.
  function loadCeoGender() {
    try {
      const v = localStorage.getItem('ship_happens_ceo_gender');
      if (v === 'male' || v === 'female') return v;
    } catch (e) { /* file:// storage can be unavailable */ }
    return Math.random() < 0.5 ? 'male' : 'female';
  }
  function saveCeoGender(g) {
    try { localStorage.setItem('ship_happens_ceo_gender', g); } catch (e) { /* file:// storage can be unavailable */ }
  }
  function loadCeoName() {
    try { return localStorage.getItem('ship_happens_ceo_name') || ''; }
    catch (e) { return ''; }
  }
  function saveCeoName(n) {
    try { localStorage.setItem('ship_happens_ceo_name', n); } catch (e) { /* file:// storage can be unavailable */ }
  }
  const Core = {
    state: 'start', // start | playing | paused | gameover
    budget: CFG.START_BUDGET,
    enemies: [], towers: [], projectiles: [], particles: [], effects: [],
    selectedTower: null,
    pendingHireDesk: null, // {col,row} of an empty desk awaiting a role pick
    hoverTarget: null, // whatever hitTest() last found under the pointer — drives cursor + hover highlight
    cardCooldowns: {},
    lastTs: 0,
    muted: false,
    speed: 1,
    waves: new WaveManager(),
    shakeTimer: 0,
    bestSprint: loadBestSprint(),
    lastReachedSprint: 1,
    // Cumulative totals for the end-of-run stats card — every source of
    // Budget gain/loss during a run feeds exactly one of these, so the card
    // adds up to a real receipt of the run rather than a vibes-based summary.
    // The ceo* fields aren't shown on that card (or anywhere) yet — they
    // ride along in the same payload to functions/api/runs/finish.js purely
    // as telemetry for later.
    stats: { income: 0, salaries: 0, lost: 0, kills: 0, ceoGender: null, ceoAbilityUses: 0, ceoCrisisMs: 0, ceoPeakState: 0 },
    // CEO run state — cooldown/buff timers and per-run counters reset on
    // restart(); ceoGender/ceoName do not, they're persisted preferences
    // (see loadCeoGender/loadCeoName above) used only to pre-fill the
    // picker — set here once at boot. The picker itself shows before
    // EVERY game (see beginNewGame in ui.js), not just the first ever;
    // persistence is purely a convenience default, not a skip-it flag.
    ceoGender: loadCeoGender(),
    ceoName: loadCeoName(),
    // 'start' | 'restart' — which action the currently-open identity
    // picker should perform on confirm (see ui.js's beginNewGame).
    pendingGameAction: 'start',
    // Whether the ability-select popup (mirrors the hire/upgrade panels)
    // is currently open — toggled by clicking the CEO, force-closed by
    // clicking elsewhere (see runTap/closeCeoMenu). Casting a card no
    // longer closes it immediately — see ceoMenuCastPending below.
    ceoMenuOpen: false,
    // Armed (true) the moment a cast actually succeeds while the menu is
    // open (card click or Q/W/E — see ui.js/bindInput), so the player can
    // watch that ability's cooldown sweep finish instead of the panel
    // vanishing the instant they cast. loop() auto-closes the menu once
    // EVERY cooldown is back at 0 — since an ability never touched this
    // session stays at cooldown 0 the whole time, this doubles as "wait
    // for every ability actually cast this session," not just the last
    // one, with no need to track which keys were cast individually.
    ceoMenuCastPending: false,
    // True while the pointer is hovering the Fix Bugs card in the open
    // menu — draws that ability's range ring on the board (see render()).
    // Reset whenever the panel opens/closes (showCeoAbilityPanel in ui.js)
    // so it can't get stuck true after the button itself is removed from
    // the DOM mid-hover (pointerleave isn't guaranteed to fire then).
    ceoRangePreview: false,
    ceoIncomeTimer: 0,
    // 3 fully independent abilities — each own cooldown + active-effect
    // timer, no shared/mutual-exclusion state. See CFG.CEO.abilities.
    ceoAllHandsCooldown: 0,
    ceoAllHandsTimer: 0,     // ms remaining in the current channel, 0 = inactive
    ceoAllHandsTickTimer: 0, // internal sub-timer for the periodic strikes
    ceoBonusesCooldown: 0,
    ceoBonusesTimer: 0,      // ms remaining on the team-wide buff, 0 = inactive
    ceoFixBugsCooldown: 0,
    ceoFixBugsTimer: 0,      // ms remaining in personal-attacker mode, 0 = inactive
    ceoFixBugsFireCooldown: 0,
    // Snapshotted at cast time (see the 3 useCeo* methods) — an ability's
    // power doesn't drift mid-effect if budget crosses a threshold while
    // it's still running. Defaults here are inert (0 damage/range, no-op
    // multipliers) until the first real cast.
    ceoAllHandsDamage: 0,
    ceoBonusesDmgMult: 1,
    ceoBonusesFireRateMult: 1,
    ceoFixBugsDamage: 0,
    ceoFixBugsRange: 0,
    // The actual cooldown duration applied at cast time (runwayRatio-
    // scaled, so it varies) — needed to render an accurate cooldown-bar
    // fraction; cooldownMaxMs alone wouldn't match a shorter real cooldown.
    ceoAllHandsCooldownTotal: 1,
    ceoBonusesCooldownTotal: 1,
    ceoFixBugsCooldownTotal: 1,
    // Seconds remaining to claw Budget back above zero before the run ends —
    // 0 means "not currently in the red." Set the moment Budget dips below
    // zero, cleared the moment it recovers; see the check at the end of update().
    negativeBudgetTimer: 0,
    autoPausedByVisibility: false,
    // Confirmation-dialog bookkeeping — see openConfirmDialog/closeConfirmDialog.
    pendingConfirmAction: null,
    dialogResumeToPlaying: false,
    // Acquisition-offer bookkeeping — see openAcquisitionOffer/acceptAcquisition/
    // declineAcquisition. An ever-incrementing index (never re-derived from
    // budget) so a declined offer can't re-trigger just because budget is
    // still above that same threshold next frame.
    acquisitionMilestoneIndex: 0,
    pendingAcquisitionPrice: null,
    gameOverReason: 'bankrupt', // 'bankrupt' | 'acquired'
    // Advances only inside update() (which only runs while state==='playing'),
    // so every decorative animation that reads this instead of
    // performance.now() freezes exactly where it was when paused.
    gameTime: 0,

    // Everything the server needs to replay this run (see js/replay.js):
    // how many fixed steps have been simulated, and which action was taken at
    // which step. Chance that affects gameplay comes from rand(), seeded by
    // the server; Math.random is for looks only.
    tick: 0,
    log: [],
    rngState: null,
    rngUnseeded: false, // chance was needed before a seed arrived: not replayable
    stepBank: 0, // real seconds not yet simulated
    lastHudStep: true,
    rand() {
      if (this.rngState === null) { this.rngUnseeded = true; return Math.random(); }
      const r = window.Game.Replay.next(this.rngState);
      this.rngState = r.state;
      return r.value;
    },
    record(code) { if (this.log && code >= 0) this.log.push(this.tick, code); },
    beginLeaderboardRun() {
      this.tick = 0; this.log = []; this.rngState = null; this.rngUnseeded = false; this.stepBank = 0;
      if (this.speed !== 1) this.record(window.Game.Replay.SPEED + this.speed);
      const log = this.log;
      window.Game.Leaderboard.runStart((seed) => {
        if (this.log === log && !this.rngUnseeded) this.rngState = seed;
      });
    },

    init() {
      Object.keys(CFG.TOWER_TYPES).forEach(t => (this.cardCooldowns[t] = 0));
      this.stats.ceoGender = this.ceoGender;
      this.bindInput();
      window.Game.UI.init(this);
      requestAnimationFrame(this.loop.bind(this));
    },

    // The identity picker's confirm action (see the menuNamePick panel /
    // ui.js's beginNewGame) — shown before every game, not just the first
    // ever, so the player always gets a chance to change name/gender
    // rather than being stuck with whatever they picked once. Name is
    // purely cosmetic/local (used in a couple of flavor toasts, see
    // updateCeo), never sent anywhere, so no filtering needed the way the
    // leaderboard's player_name gets — still persisted, purely so the
    // picker can pre-fill with last time's choice as a convenience.
    // Dispatches to start() or restart() based on pendingGameAction,
    // which whichever button opened the picker (Play vs. Start Over) set
    // beforehand — this method IS that action, not a separate step before it.
    confirmIdentity(name, gender) {
      const g = (gender === 'male' || gender === 'female') ? gender : this.ceoGender;
      const trimmedName = (typeof name === 'string' ? name.trim() : '').slice(0, 20);
      this.ceoGender = g;
      this.ceoName = trimmedName;
      this.stats.ceoGender = g;
      saveCeoGender(g);
      saveCeoName(trimmedName);
      if (this.pendingGameAction === 'restart') this.restart();
      else this.start();
    },

    // 0-5, driven entirely by state Core already tracks for other reasons —
    // no new economy thresholds. Crisis overrides everything else; above
    // that, funding stage carries the early/mid tiers and acquisition
    // milestones carry the top ones, since by the time a run is crossing
    // those it's already well past what funding stage alone communicates.
    get ceoStateIndex() {
      if (this.budget < 0) return 0; // Crisis
      const t = CFG.CEO.wealthThresholds;
      if (this.budget < t[0]) return 1; // Bootstrapping
      if (this.budget < t[1]) return 2; // Growing
      if (this.budget < t[2]) return 3; // Established
      if (this.budget < t[3]) return 4; // Successful
      return 5; // Tycoon
    },

    // "Paydays of runway" the current Budget covers at the current burn
    // rate, 0-1 — the single number driving both the Product kiosk's
    // health-tint glow (see path.js's drawProduct) and the CEO's combat
    // strength, so "the company looks healthy" and "the company defends
    // itself well" are always the same fact, not two separately-tuned ones.
    get runwayRatio() {
      const payroll = this.projectedPayroll;
      return payroll > 0 ? Math.min(1, Math.max(0, this.budget / (payroll * 3))) : 1;
    },

    // Shared by all 3 abilities: longer cooldown while the company is
    // struggling (runwayRatio near 0), shorter while thriving (ratio 1) —
    // same lerp shape the single ability used to use.
    ceoAbilityCooldownFor(abilityCfg) {
      const ratio = this.runwayRatio;
      return abilityCfg.cooldownMaxMs - (abilityCfg.cooldownMaxMs - abilityCfg.cooldownMinMs) * ratio;
    },

    // Single source of truth for the ability-menu panel's per-card
    // cooldown display (ui.js) — mirrors getCardState's shape for the
    // hire panel (locked/cooldownFraction), minus "affordable"/"roleLocked"
    // since abilities are free and never role-gated.
    getCeoAbilityState(key) {
      const map = {
        allHands: [this.ceoAllHandsCooldown, this.ceoAllHandsCooldownTotal],
        bonuses: [this.ceoBonusesCooldown, this.ceoBonusesCooldownTotal],
        fixBugs: [this.ceoFixBugsCooldown, this.ceoFixBugsCooldownTotal]
      };
      const [cooldownMs, total] = map[key];
      // affordable/roleLocked are always true/false — abilities are free
      // and never role-gated — purely so this shares cardClassFor/
      // cooldownLabel with the hire panel's cards verbatim (ui.js).
      return { locked: cooldownMs > 0, cooldownMs, cooldownFraction: Math.min(1, cooldownMs / total), affordable: true, roleLocked: false };
    },

    // Every ability's magnitude is snapshotted at cast time (below), not
    // re-read live during the channel/buff — so a budget swing mid-effect
    // (combat losses, a funding injection landing) can't make an
    // already-cast ability quietly get stronger or weaker partway through.
    // What you cast is what you get for its whole duration.
    useCeoAllHands() {
      if (this.state !== 'playing') return;
      if (this.budget < 0 || this.ceoAllHandsCooldown > 0) return;
      const cfg = CFG.CEO.abilities.allHands;
      const stateIndex = this.ceoStateIndex;
      this.ceoAllHandsTimer = cfg.durationByState[stateIndex];
      this.ceoAllHandsTickTimer = 0;
      this.ceoAllHandsDamage = cfg.damageByState[stateIndex];
      this.ceoAllHandsCooldown = this.ceoAllHandsCooldownTotal = this.ceoAbilityCooldownFor(cfg);
      this.stats.ceoAbilityUses++;
      this.record(window.Game.Replay.ALL_HANDS);
      this.triggerAllHandsEffect(PATH.ceoAnchor);
    },

    useCeoBonuses() {
      if (this.state !== 'playing') return;
      if (this.budget < 0 || this.ceoBonusesCooldown > 0) return;
      const cfg = CFG.CEO.abilities.bonuses;
      const stateIndex = this.ceoStateIndex;
      this.ceoBonusesTimer = cfg.durationByState[stateIndex];
      this.ceoBonusesDmgMult = cfg.dmgMultByState[stateIndex];
      this.ceoBonusesFireRateMult = cfg.fireRateMultByState[stateIndex];
      this.ceoBonusesCooldown = this.ceoBonusesCooldownTotal = this.ceoAbilityCooldownFor(cfg);
      this.stats.ceoAbilityUses++;
      this.record(window.Game.Replay.BONUSES);
      const anchor = PATH.ceoAnchor;
      // One flying "$" per hired tower — further towers take a moment
      // longer to reach, same idea as Projectile's 'lob' kind interpolating
      // over its own travel time. The coffee machine is excluded: it's
      // equipment, not a teammate whose own damage/fire-rate this ability
      // could plausibly boost — giving it a cash bonus (or a "$" marker,
      // see drawBonusMarkers) would just be a visual non-sequitur.
      for (const t of this.towers) {
        if (t.type === 'coffee') continue;
        const dist = Math.hypot(t.x - anchor.x, t.y - anchor.y);
        const travel = 0.3 + Math.min(0.5, dist / 900);
        this.effects.push({
          type: 'cashFly', life: travel, maxLife: travel,
          x: anchor.x, y: anchor.y - 20, targetX: t.x, targetY: t.y - 20
        });
      }
      window.Game.Audio.budgetGain();
      window.Game.UI.showToast(`${this.ceoDisplayName} distributes bonuses to the team!`);
    },

    useCeoFixBugs() {
      if (this.state !== 'playing') return;
      if (this.budget < 0 || this.ceoFixBugsCooldown > 0) return;
      const cfg = CFG.CEO.abilities.fixBugs;
      const stateIndex = this.ceoStateIndex;
      this.ceoFixBugsTimer = cfg.durationByState[stateIndex];
      this.ceoFixBugsFireCooldown = 0;
      this.ceoFixBugsDamage = cfg.damageByState[stateIndex];
      this.ceoFixBugsRange = cfg.rangeByState[stateIndex];
      this.ceoFixBugsCooldown = this.ceoFixBugsCooldownTotal = this.ceoAbilityCooldownFor(cfg);
      this.stats.ceoAbilityUses++;
      this.record(window.Game.Replay.FIX_BUGS);
      window.Game.UI.showToast(`${this.ceoDisplayName} rolls up sleeves to fix bugs personally!`);
    },

    // A long cooldown deserves a moment that actually reads as a big deal —
    // a screen shake, a 3-ring shockwave out from the CEO, a bright flash,
    // a large gold particle burst, and a dead-center banner (same rendering
    // as a funding-round's bigPayday text, just gold instead of green and
    // no dollar amount), plus a distinct fanfare instead of reusing
    // fundingRound()'s cue. Fires once on cast, not per-tick — the actual
    // damage happens in updateCeoAllHands below.
    triggerAllHandsEffect(anchor) {
      const GOLD = '#ffd76b';
      const ringRadius = 220; // purely decorative now — All-Hands hits every bug map-wide, not enemies-in-radius
      this.shakeTimer = Math.max(this.shakeTimer, 0.6);
      window.Game.Audio.allHands();
      [0.5, 0.8, 1.1].forEach((mult, i) => {
        this.effects.push({
          type: 'ring', x: anchor.x, y: anchor.y,
          life: 0.5 + i * 0.2, maxLife: 0.5 + i * 0.2,
          maxRadius: ringRadius * mult, color: GOLD
        });
      });
      this.effects.push({ type: 'flash', life: 0.3, maxLife: 0.3, x: anchor.x, y: anchor.y, r: 140, color: GOLD });
      this.effects.push({
        type: 'bigPayday', x: canvas.width / 2, y: canvas.height / 2,
        life: 1.8, maxLife: 1.8, text: 'ALL-HANDS!', color: GOLD
      });
      this.spawnParticles(anchor.x, anchor.y, GOLD, 40, 130);
    },

    get ceoDisplayName() {
      return this.ceoName || 'The founder';
    },

    // The one place that actually hides the ability panel — every call
    // site that used to inline `ceoMenuOpen = false; UI.showCeoAbilityPanel
    // (false);` now goes through here so ceoMenuCastPending always gets
    // cleared alongside it (an earlier version reset it only in some of
    // those spots and left the flag stuck true after others).
    closeCeoMenu() {
      this.ceoMenuOpen = false;
      this.ceoMenuCastPending = false;
      window.Game.UI.showCeoAbilityPanel(false);
    },

    // Channeled: every tickIntervalMs while active, strike every currently
    // -alive enemy on the board (bugs, competitors, AND incidents — a true
    // "all hands" response, not bug-triage-only) with a lightning bolt from
    // the CEO. Damage was fixed at cast time (see useCeoAllHands).
    updateCeoAllHands(dt) {
      if (this.ceoAllHandsTimer <= 0) return;
      this.ceoAllHandsTimer = Math.max(0, this.ceoAllHandsTimer - dt * 1000);
      const cfg = CFG.CEO.abilities.allHands;
      this.ceoAllHandsTickTimer += dt * 1000;
      if (this.ceoAllHandsTickTimer < cfg.tickIntervalMs) return;
      this.ceoAllHandsTickTimer -= cfg.tickIntervalMs;
      const anchor = PATH.ceoAnchor;
      let struck = false;
      for (const e of this.enemies) {
        if (e.dead || e.reachedEnd) continue;
        e.takeDamage(this.ceoAllHandsDamage);
        this.effects.push({ type: 'lightning', life: 0.16, maxLife: 0.16, points: jaggedPoints(anchor.x, anchor.y - 20, e.x, e.y, 6, 14), color: '#fff8dc', glow: '#ffd76b' });
        struck = true;
      }
      // One zap per tick (not per bug hit) even if this tick struck several
      // bugs at once — several simultaneous zaps would just be a louder,
      // muddier version of the same sound, not a more informative one.
      if (struck) window.Game.Audio.ceoAllHandsZap();
    },

    // Not a real Tower instance (the CEO staying architecturally separate
    // from Tower is deliberate — see CLAUDE.md) — a small bespoke
    // targeting loop instead, same shape as the QA tower's chain-lightning
    // attack (findTarget's "furthest along the path wins" rule, chain to
    // one nearby enemy), just inlined rather than shared. Damage/range were
    // fixed at cast time (see useCeoFixBugs); chainRange/chainFalloff/
    // slow/slowDuration/fireRateMs are flat config, not state-scaled.
    updateCeoFixBugs(dt) {
      if (this.ceoFixBugsTimer <= 0) return;
      this.ceoFixBugsTimer = Math.max(0, this.ceoFixBugsTimer - dt * 1000);
      if (this.ceoFixBugsFireCooldown > 0) this.ceoFixBugsFireCooldown -= dt * 1000;
      if (this.ceoFixBugsFireCooldown > 0) return;

      const cfg = CFG.CEO.abilities.fixBugs;
      const anchor = PATH.ceoAnchor;
      const range = this.ceoFixBugsRange;
      let target = null, bestProgress = -1;
      for (const e of this.enemies) {
        if (e.dead || e.reachedEnd) continue;
        const d = PATH.hypot(e.x - anchor.x, e.y - anchor.y);
        if (d <= range && e.wpIndex > bestProgress) { bestProgress = e.wpIndex; target = e; }
      }
      if (!target) return;

      this.ceoFixBugsFireCooldown = cfg.fireRateMs;
      const damage = this.ceoFixBugsDamage;
      target.takeDamage(damage);
      target.applySlow(cfg.slow, cfg.slowDuration);
      window.Game.Audio.ceoFixBugsZap();
      this.effects.push({ type: 'lightning', life: 0.16, maxLife: 0.16, points: jaggedPoints(anchor.x, anchor.y - 20, target.x, target.y, 6, 14), color: '#fff8dc', glow: '#5fe37f' });
      this.effects.push({ type: 'flash', life: 0.18, maxLife: 0.18, x: target.x, y: target.y, r: 16, color: '#5fe37f' });

      let chain = null, chainDist = cfg.chainRange;
      for (const e of this.enemies) {
        if (e === target || e.dead || e.reachedEnd) continue;
        const d = PATH.hypot(e.x - target.x, e.y - target.y);
        if (d <= chainDist) { chainDist = d; chain = e; }
      }
      if (chain) {
        chain.takeDamage(damage * cfg.chainFalloff);
        chain.applySlow(cfg.slow * 0.7, cfg.slowDuration * 0.7);
        this.effects.push({ type: 'lightning', life: 0.16, maxLife: 0.16, points: jaggedPoints(target.x, target.y, chain.x, chain.y, 5, 12), color: '#fff8dc', glow: '#5fe37f' });
        this.effects.push({ type: 'flash', life: 0.18, maxLife: 0.18, x: chain.x, y: chain.y, r: 12, color: '#5fe37f' });
      }
    },

    updateCeo(dt) {
      const dtMs = dt * 1000;
      if (this.ceoAllHandsCooldown > 0) this.ceoAllHandsCooldown = Math.max(0, this.ceoAllHandsCooldown - dtMs);
      if (this.ceoBonusesCooldown > 0) this.ceoBonusesCooldown = Math.max(0, this.ceoBonusesCooldown - dtMs);
      if (this.ceoFixBugsCooldown > 0) this.ceoFixBugsCooldown = Math.max(0, this.ceoFixBugsCooldown - dtMs);
      if (this.ceoBonusesTimer > 0) this.ceoBonusesTimer = Math.max(0, this.ceoBonusesTimer - dtMs);
      this.updateCeoAllHands(dt);
      this.updateCeoFixBugs(dt);

      if (this.budget >= 0) {
        this.ceoIncomeTimer += dt * 1000;
        if (this.ceoIncomeTimer >= CFG.CEO.incomeIntervalMs) {
          this.ceoIncomeTimer -= CFG.CEO.incomeIntervalMs;
          const amount = CFG.CEO.incomeByState[this.ceoStateIndex];
          if (amount > 0) {
            const anchor = PATH.ceoAnchor;
            this.addBudget(amount, anchor.x, anchor.y - 26);
            this.effects.push({ type: 'floatText', x: anchor.x, y: anchor.y - 50, life: 1.1, maxLife: 1.1, text: '+' + window.Game.fmt(amount), color: '#5fe37f' });
          }
        }
      } else {
        this.stats.ceoCrisisMs += dt * 1000;
      }

      // Milestone toasts — only on a genuinely NEW high-water mark for this
      // run, never on every threshold crossing, so budget hovering right at
      // a boundary can't spam repeated toasts back and forth. Crisis (0)
      // and Bootstrapping (1, the starting tier) aren't "achievements" —
      // Crisis gets its own toast where it's detected (see the negative-
      // budget grace check above), Bootstrapping gets none.
      const CEO_MILESTONE_TOASTS = {
        2: "'s startup is starting to take off.",
        3: "'s company looks properly established now.",
        4: ' just became a certified Successful founder.',
        5: ' has gone full Tycoon.'
      };
      const state = this.ceoStateIndex;
      if (state > this.stats.ceoPeakState && CEO_MILESTONE_TOASTS[state]) {
        window.Game.UI.showToast(this.ceoDisplayName + CEO_MILESTONE_TOASTS[state]);
      }
      this.stats.ceoPeakState = Math.max(this.stats.ceoPeakState, state);
    },

    bindInput() {
      const Camera = window.Game.Camera;
      // World-space (post-camera) coords — hitTest/screenToCell keep
      // operating in world-pixel space exactly as before this file gained
      // a camera at all.
      const toCanvasXY = (e) => {
        const rect = canvas.getBoundingClientRect();
        const sx = (e.clientX - rect.left) * (canvas.width / rect.width);
        const sy = (e.clientY - rect.top) * (canvas.height / rect.height);
        return Camera.screenToWorld(sx, sy);
      };
      // Screen-space (pre-camera) coords — only used for gesture bookkeeping
      // (drag-distance thresholds, pinch distance/midpoint, wheel anchor),
      // never fed into hitTest.
      const toScreenXY = (e) => {
        const rect = canvas.getBoundingClientRect();
        return {
          x: (e.clientX - rect.left) * (canvas.width / rect.width),
          y: (e.clientY - rect.top) * (canvas.height / rect.height)
        };
      };

      const runTap = (x, y) => {
        const hit = this.hitTest(x, y);

        if (hit && hit.type === 'ceo') {
          this.selectedTower = null; window.Game.UI.updateUpgradePanel();
          this.pendingHireDesk = null; window.Game.UI.showHirePanel(null);
          // A second click on him closes the menu again, same toggle feel
          // clicking an already-selected tower doesn't have, but fits a
          // menu better than a persistent one-way-open popup would. This is
          // a manual close and always wins immediately, regardless of
          // ceoMenuCastPending — see closeCeoMenu.
          if (this.ceoMenuOpen) {
            this.closeCeoMenu();
          } else {
            this.ceoMenuOpen = true;
            this.ceoMenuCastPending = false; // fresh open — nothing cast yet this session
            window.Game.UI.showCeoAbilityPanel(true);
          }
          return;
        }

        if (hit && hit.type === 'tower') {
          this.pendingHireDesk = null;
          window.Game.UI.showHirePanel(null);
          this.closeCeoMenu();
          this.selectedTower = hit.tower;
          window.Game.UI.updateUpgradePanel();
          return;
        }

        if (hit && hit.type === 'coffee') {
          this.selectedTower = null; window.Game.UI.updateUpgradePanel();
          this.closeCeoMenu();
          this.pendingHireDesk = CFG.COFFEE_SPOT;
          window.Game.UI.showHirePanel(CFG.COFFEE_SPOT, ['coffee']);
          return;
        }

        if (hit && hit.type === 'desk') {
          this.selectedTower = null; window.Game.UI.updateUpgradePanel();
          this.closeCeoMenu();
          this.pendingHireDesk = hit.desk;
          window.Game.UI.showHirePanel(hit.desk);
          return;
        }

        this.selectedTower = null; window.Game.UI.updateUpgradePanel();
        this.pendingHireDesk = null; window.Game.UI.showHirePanel(null);
        this.closeCeoMenu();
      };

      // A tap must survive a real down-then-up with (near-)zero movement in
      // between, or it's a drag-to-pan instead — see pointermove/pointerup.
      const DRAG_THRESHOLD = 8; // screen px
      const activePointers = new Map(); // pointerId -> {startX,startY,lastX,lastY,moved}
      let pinchStartDist = null;

      canvas.addEventListener('pointerdown', (e) => {
        if (this.state !== 'playing') return;
        if (e.pointerType === 'mouse' && e.button !== 0) return; // left-click/touch/pen only
        const s = toScreenXY(e);
        activePointers.set(e.pointerId, { startX: s.x, startY: s.y, lastX: s.x, lastY: s.y, moved: false });
        if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
        if (activePointers.size === 2) {
          const [a, b] = [...activePointers.values()];
          pinchStartDist = Math.hypot(a.lastX - b.lastX, a.lastY - b.lastY);
        }
      });

      canvas.addEventListener('pointermove', (e) => {
        if (this.state !== 'playing') { this.hoverTarget = null; canvas.style.cursor = 'default'; return; }

        const p = activePointers.get(e.pointerId);
        if (!p) {
          // No button/touch down — plain hover, unchanged from before.
          const { x, y } = toCanvasXY(e);
          const hit = this.hitTest(x, y);
          this.hoverTarget = hit;
          canvas.style.cursor = hit ? 'pointer' : 'default';
          return;
        }

        const s = toScreenXY(e);

        if (activePointers.size >= 2) {
          // Pinch: distance-based zoom around the pinch midpoint, plus pan
          // by however much that midpoint itself drifted (two-finger pan).
          p.moved = true;
          this.hoverTarget = null;
          const [[idA, a], [idB, b]] = [...activePointers.entries()];
          const other = e.pointerId === idA ? b : a;
          const midBeforeX = (p.lastX + other.lastX) / 2, midBeforeY = (p.lastY + other.lastY) / 2;
          p.lastX = s.x; p.lastY = s.y;
          const midAfterX = (p.lastX + other.lastX) / 2, midAfterY = (p.lastY + other.lastY) / 2;
          const dist = Math.hypot(p.lastX - other.lastX, p.lastY - other.lastY);
          if (pinchStartDist) {
            Camera.zoomAround(dist / pinchStartDist, midAfterX, midAfterY);
            pinchStartDist = dist;
          }
          Camera.panBy(midAfterX - midBeforeX, midAfterY - midBeforeY);
          return;
        }

        // Single pointer: drag-vs-tap disambiguation.
        const dx = s.x - p.lastX, dy = s.y - p.lastY;
        if (!p.moved && Math.hypot(s.x - p.startX, s.y - p.startY) > DRAG_THRESHOLD) {
          p.moved = true;
          this.hoverTarget = null;
        }
        p.lastX = s.x; p.lastY = s.y;
        if (p.moved) Camera.panBy(dx, dy);
      });

      const endPointer = (e, allowTap) => {
        const p = activePointers.get(e.pointerId);
        activePointers.delete(e.pointerId);
        if (activePointers.size < 2) pinchStartDist = null;
        if (allowTap && p && !p.moved && this.state === 'playing') {
          const { x, y } = toCanvasXY(e);
          runTap(x, y);
        }
      };
      canvas.addEventListener('pointerup', (e) => endPointer(e, true));
      canvas.addEventListener('pointercancel', (e) => endPointer(e, false));

      canvas.addEventListener('pointerleave', () => {
        this.hoverTarget = null;
        canvas.style.cursor = 'default';
      });

      canvas.addEventListener('wheel', (e) => {
        if (this.state !== 'playing') return;
        e.preventDefault();
        const s = toScreenXY(e);
        Camera.zoomAround(Math.pow(1.0015, -e.deltaY), s.x, s.y);
      }, { passive: false });

      // Q/W/E cast the CEO's 3 abilities directly, no need to open the menu
      // first — mirrors CEO_ABILITIES' own hotkey field in ui.js (kept in
      // sync manually, see its comment). Ignored while typing in any text
      // field (name entry, feedback, leaderboard dialog) — belt-and-
      // suspenders on top of each useCeoX's own `state !== 'playing'` guard,
      // which already covers every one of those screens today, in case a
      // future one ever opens while 'playing'.
      const CEO_HOTKEYS = { q: 'useCeoAllHands', w: 'useCeoBonuses', e: 'useCeoFixBugs' };
      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          this.selectedTower = null;
          this.pendingHireDesk = null;
          window.Game.UI.updateUpgradePanel();
          window.Game.UI.showHirePanel(null);
          return;
        }
        const tag = e.target && e.target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        const method = CEO_HOTKEYS[e.key.toLowerCase()];
        if (!method) return;
        // Same "only arm the auto-close watch on an actual cast" guard the
        // panel's own card click uses (see ui.js) — a hotkey pressed while
        // an ability is still on cooldown must not pop the menu open only
        // to have it slam shut again next frame.
        const usesBefore = this.stats.ceoAbilityUses;
        this[method]();
        if (this.stats.ceoAbilityUses > usesBefore) {
          this.ceoMenuOpen = true;
          this.ceoMenuCastPending = true;
          window.Game.UI.showCeoAbilityPanel(true);
        }
      });

      // requestAnimationFrame is throttled/suspended for hidden tabs by every
      // browser, so the sim would otherwise just silently freeze mid-frame.
      // Pause explicitly instead, and surface why once the player is back
      // looking at the tab — a payday or incident landing while you weren't
      // watching would otherwise feel like it came out of nowhere.
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          if (this.state === 'playing') {
            this.state = 'paused';
            this.autoPausedByVisibility = true;
            window.Game.UI.showScreen('menu');
            window.Game.UI.updateHUD();
          }
        } else if (this.autoPausedByVisibility) {
          this.autoPausedByVisibility = false;
          window.Game.UI.showToast('Paused while the tab was inactive — hit Resume to keep going.');
        }
      });

      // The board is sized to the viewport; keep it that way live. Debounced
      // since resize fires continuously while dragging a window edge.
      let resizeTimer = null;
      window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => this.handleResize(), 200);
      });

      // A run in progress is real, unsaved state (budget, hires, sprint
      // progress) — closing the tab loses all of it, so confirm first.
      // Browsers ignore any custom message these days and just show their
      // own generic prompt; setting returnValue is still what triggers it.
      window.addEventListener('beforeunload', (e) => {
        if (this.state !== 'playing') return;
        e.preventDefault();
        e.returnValue = '';
      });
    },

    // The world's pixel layout is fixed forever (see PATH.init at boot) —
    // resizing only ever needs to resize the canvas backing store and let
    // the camera re-clamp to the new viewport. Towers/enemies never move
    // (their world coordinates didn't change), so there's nothing to
    // re-derive here anymore. Still closes any open desk/upgrade popup
    // since its on-screen anchor just moved.
    handleResize() {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      window.Game.Camera.onResize(canvas.width, canvas.height);
      this.selectedTower = null; window.Game.UI.updateUpgradePanel();
      this.pendingHireDesk = null; window.Game.UI.showHirePanel(null);
    },

    // ---- roles / hiring ----
    roleUnlocked(type) {
      const def = CFG.TOWER_TYPES[type];
      if (!def.unlockRequiresStage) return true;
      const requiredIdx = CFG.FUNDING_STAGES.findIndex(s => s.key === def.unlockRequiresStage);
      return this.waves.stageIndex >= requiredIdx;
    },

    hireCostFor(type) {
      return CFG.TOWER_TYPES[type].cost;
    },

    getCardState(type) {
      const def = CFG.TOWER_TYPES[type];
      const cd = this.cardCooldowns[type] || 0;
      const cost = this.hireCostFor(type);
      return {
        roleLocked: !this.roleUnlocked(type),
        locked: cd > 0,
        cooldownMs: cd,
        cooldownFraction: Math.min(1, cd / def.cooldown),
        affordable: this.budget >= cost,
        cost
      };
    },

    towerAt(col, row) {
      return this.towers.find(t => t.col === col && t.row === row) || null;
    },

    // Single source of truth for "what's under this screen point" — shared
    // by click handling and hover tracking so the cursor/highlight always
    // agree exactly with what a click would do. Precedence: an existing
    // tower (own hit radius, then falling back to desk-cell occupancy for
    // clicks that land near a tile edge) beats the empty coffee spot, which
    // beats an empty desk.
    hitTest(x, y) {
      const zoom = window.Game.Camera.zoom;
      // Character/desk/coffee sprites are drawn tall and anchored at their
      // FEET (near the tile's own ground point), extending far upward from
      // there (~80-96px) — a hit test centered on the ground point alone
      // badly undershoots the visible sprite, especially near the head/top,
      // which is exactly where people intuitively click. An ellipse offset
      // upward toward the sprite's visual center, taller than it is wide,
      // matches what's actually on screen far better than a small centered
      // circle did. Kept in constant SCREEN space (divided by zoom) so it
      // doesn't shrink to unusable once the camera zooms out on a phone.
      const RX = 32 / zoom, RY = 55 / zoom, LIFT = 30 / zoom;
      const inSpriteHitbox = (cx, cy) => {
        const dx = (x - cx) / RX, dy = (y - (cy - LIFT)) / RY;
        return dx * dx + dy * dy < 1;
      };

      // The CEO is checked first — clicking him opens his 3-ability menu
      // (see runTap below), the deliberate replacement for a HUD button so
      // the abilities feel like they come from him, styled like the
      // existing hire/upgrade popups rather than a persistent HUD control.
      const anchor = PATH.ceoAnchor;
      if (inSpriteHitbox(anchor.x, anchor.y)) return { type: 'ceo' };

      const hitTower = this.towers.find(t => inSpriteHitbox(t.x, t.y));
      if (hitTower) return { type: 'tower', tower: hitTower };

      // Same generous hitbox for empty desks/coffee spot — their sprites are
      // just as tall, checked before falling back to strict tile membership.
      for (const d of CFG.DESK_POSITIONS) {
        if (this.towerAt(d.col, d.row)) continue;
        const c = PATH.cellCenter(d.col, d.row);
        if (inSpriteHitbox(c.x, c.y)) return { type: 'desk', desk: d };
      }
      const cs = CFG.COFFEE_SPOT;
      if (!this.towerAt(cs.col, cs.row)) {
        const cc = PATH.cellCenter(cs.col, cs.row);
        if (inSpriteHitbox(cc.x, cc.y)) return { type: 'coffee' };
      }

      // Fallback: strict tile membership, for clicks the generous hitbox
      // above doesn't cover (e.g. the wide lower corners of a tile diamond).
      const cell = PATH.screenToCell(x, y);
      const occupied = this.towerAt(cell.col, cell.row);
      if (occupied) return { type: 'tower', tower: occupied };

      if (cell.col === cs.col && cell.row === cs.row) return { type: 'coffee' };

      const desk = CFG.DESK_POSITIONS.find(d => d.col === cell.col && d.row === cell.row);
      return desk ? { type: 'desk', desk } : null;
    },

    // Hires `type` at a specific desk (col,row) — desks are pre-placed valid
    // spots, so unlike the old free-placement flow there's no buildable
    // check needed here. The occupancy check IS still needed: the caller is
    // expected to only ever offer this for an empty desk, but this is the
    // one check that must hold regardless of caller, since two teammates
    // sharing a cell means they render stacked on top of each other.
    hireAt(col, row, type) {
      const def = CFG.TOWER_TYPES[type];
      if (!def || this.towerAt(col, row)) return;
      const s = this.getCardState(type);
      if (s.roleLocked || s.locked || !s.affordable) { window.Game.Audio.error(); return; }
      const center = PATH.cellCenter(col, row);
      this.record(window.Game.Replay.hire(col, row, type));
      this.budget -= s.cost;
      this.cardCooldowns[type] = def.cooldown;
      this.towers.push(new Tower(type, col, row, center));
      window.Game.Audio.place();
      this.spawnParticles(center.x, center.y, def.glow, 10, 70);
      this.pendingHireDesk = null;
      window.Game.UI.showHirePanel(null);
      if (type === 'coffee') {
        window.Game.UI.showToast(`${def.name} hired — periodically hands out coffees that boost a teammate's damage and fire rate.`);
      }
    },

    upgradeSelected() {
      const tower = this.selectedTower;
      if (!tower || !tower.canUpgrade()) return;
      const cost = tower.upgradeCost();
      if (this.budget < cost) { window.Game.Audio.error(); return; }
      this.record(window.Game.Replay.upgrade(tower));
      this.budget -= cost;
      tower.upgrade();
      window.Game.Audio.promote();
      this.spawnParticles(tower.x, tower.y - 20, tower.def.glow, 16, 90);
      window.Game.UI.updateUpgradePanel();
    },

    // Firing costs severance up front — a real budget hit, not a free undo
    // of a hire — scaled off the tower's own current (rank-scaled) salary,
    // so letting go of someone senior costs more than a junior. Frees their
    // desk immediately, same as it was before they were ever hired.
    // The coffee machine isn't a person on payroll — it's unplugged for
    // free, not given a severance package.
    severanceCostFor(tower) {
      if (tower.type === 'coffee') return 0;
      return Math.round(tower.salary * CFG.SEVERANCE_SALARY_MULT);
    },
    fireSelectedTower() {
      const tower = this.selectedTower;
      if (!tower) return;
      const severance = this.severanceCostFor(tower);
      if (this.budget < severance) { window.Game.Audio.error(); return; }
      this.record(window.Game.Replay.fire(tower));
      this.budget -= severance;
      this.stats.salaries += severance;
      this.towers = this.towers.filter(t => t !== tower);
      this.selectedTower = null;
      window.Game.Audio.payday();
      this.spawnParticles(tower.x, tower.y - 10, '#ff6b6b', 10, 70);
      if (severance > 0) {
        this.effects.push({ type: 'floatText', x: tower.x, y: tower.y - 50, life: 1.1, maxLife: 1.1, text: '-' + window.Game.fmt(severance), color: '#ff6b6b' });
      }
      window.Game.UI.updateUpgradePanel();
      const message = tower.type === 'coffee'
        ? `${tower.def.name} removed.`
        : `${tower.def.name} let go — ${window.Game.fmt(severance)} severance paid.`;
      window.Game.UI.showToast(message);
    },

    cycleSpeed() {
      this.speed = this.speed === 1 ? 2 : (this.speed === 2 ? 3 : (this.speed === 3 ? 4 : 1));
      this.record(window.Game.Replay.SPEED + this.speed);
      window.Game.UI.updateHUD();
    },

    // ---- CEO "Distribute Bonuses" boost: company-wide (every hired
    // teammate, no matter where they sit), read live (not cached) so
    // there's no staleness to manage. The coffee machine's boost is NOT
    // folded in here anymore — it's a personal, timed buff carried by each
    // recipient tower itself (coffeeBuffTimer/coffeeDmgMult/coffeeRateMult
    // in entities.js), combined with this company-wide multiplier via
    // Math.max/min directly in Tower.damage/fireRate. ----
    auraDmgMultFor() {
      return this.ceoBonusesTimer > 0 ? this.ceoBonusesDmgMult : 1;
    },
    auraRateMultFor() {
      return this.ceoBonusesTimer > 0 ? this.ceoBonusesFireRateMult : 1;
    },

    // Called by Tower.update (entities.js) when a coffee machine's own
    // delivery cycle elapses. Hands a personal, timed buff to a batch of
    // random OTHER hired towers — batch size scales with the machine's own
    // level (coffeeCountByLevel) — each visualized with a flying-cup effect
    // that mirrors the CEO's Distribute Bonuses cashFly animation. The buff
    // itself is applied immediately (not on the cup's arrival) — same
    // "cosmetic flight, instant effect" choice Distribute Bonuses already
    // makes — so timing here doesn't depend on the animation's travel time.
    deliverCoffee(coffeeTower) {
      const eligible = this.towers.filter((t) => t !== coffeeTower);
      if (eligible.length === 0) return;
      const count = Math.min(coffeeTower.def.coffeeCountByLevel[coffeeTower.level], eligible.length);
      const dmgMult = coffeeTower.auraDmgMultValue;
      const rateMult = coffeeTower.auraRateMultValue;
      const duration = coffeeTower.def.coffeeDurationMs;
      for (let i = 0; i < count; i++) {
        const t = eligible.splice(Math.floor(this.rand() * eligible.length), 1)[0];
        t.coffeeBuffTimer = duration;
        t.coffeeDmgMult = dmgMult;
        t.coffeeRateMult = rateMult;
        const dist = Math.hypot(t.x - coffeeTower.x, t.y - coffeeTower.y);
        const travel = 0.3 + Math.min(0.5, dist / 900);
        this.effects.push({
          type: 'coffeeFly', life: travel, maxLife: travel,
          x: coffeeTower.x, y: coffeeTower.y - 20, targetX: t.x, targetY: t.y - 20
        });
      }
    },

    // ---- economy ----
    addBudget(amount, x, y) {
      this.budget += amount;
      this.stats.income += amount;
      window.Game.Audio.budgetGain();
      if (x !== undefined) this.spawnParticles(x, y, '#f2c94c', 6, 50);
    },
    stealBudget(pct) {
      const lost = Math.round(this.budget * pct);
      this.budget = Math.max(0, this.budget - lost);
      this.stats.lost += lost;
      window.Game.Audio.budgetStolen();
    },
    // The coffee machine isn't a teammate an incident can pull away to
    // firefight — it's excluded from the stun pool entirely.
    stunRandomTeammate(ms) {
      const eligible = this.towers.filter(t => t.type !== 'coffee');
      if (!eligible.length) return;
      const v = eligible[Math.floor(this.rand() * eligible.length)];
      v.stunTimer = Math.max(v.stunTimer || 0, ms);
      window.Game.Audio.stun();
      this.spawnParticles(v.x, v.y - 10, '#ff9d3d', 8, 60);
      window.Game.UI.showToast(`Incident! ${v.def.name} is firefighting for ${Math.round(ms / 1000)}s (stunned, grayed out).`);
    },
    // A leaked enemy costs Budget directly — the sole consequence now that
    // there's no separate Users pool. Going negative doesn't end the run on
    // the spot; see the grace-period check at the end of update().
    onEnemyLeaked(enemy) {
      const def = enemy.def;
      this.budget -= enemy.leakCost;
      this.stats.lost += enemy.leakCost;
      window.Game.Audio.leak();
      this.shakeTimer = Math.max(this.shakeTimer, 0.25);
      this.spawnParticles(enemy.x, enemy.y, '#ff6b6b', 10, 80);
      this.effects.push({ type: 'floatText', x: enemy.x, y: enemy.y - 20, life: 1.1, maxLife: 1.1, text: '-' + window.Game.fmt(enemy.leakCost), color: '#ff6b6b' });
      if (enemy.type === 'competitor') this.stealBudget(def.budgetStealPct || 0);
      if (enemy.type === 'incident') this.stunRandomTeammate(def.stunMs || 0);
    },

    get projectedPayroll() {
      return this.towers.reduce((s, t) => s + t.salary, 0);
    },
    processPayday() {
      const total = this.projectedPayroll;
      if (total > 0) {
        this.budget -= total;
        this.stats.salaries += total;
        window.Game.Audio.payday();
        for (const t of this.towers) {
          const s = t.salary;
          if (s > 0) this.effects.push({ type: 'floatText', x: t.x, y: t.y - 50, life: 1.1, maxLife: 1.1, text: '-' + window.Game.fmt(s), color: '#ff6b6b' });
        }
      }
    },

    // ---- funding rounds ----
    applyStageTransition(stage) {
      const amount = stage.budgetInjection;
      this.budget += amount;
      if (amount > 0) {
        this.stats.income += amount;
        window.Game.Audio.fundingRound();
        this.spawnBigPayday(amount);
      }
      window.Game.UI.showToast(`${stage.name} closed! +${window.Game.fmt(amount)} Budget.`);
    },
    applyScaleUpMilestone(loopIndex) {
      const amount = Math.round(CFG.SCALEUP_INJECTION_BASE + CFG.SCALEUP_INJECTION_GROWTH * (loopIndex - 1));
      this.budget += amount;
      this.stats.income += amount;
      window.Game.Audio.fundingRound();
      this.spawnBigPayday(amount);
      window.Game.UI.showToast(`Scale-Up milestone: +${window.Game.fmt(amount)} Budget.`);
    },
    spawnBigPayday(amount) {
      this.effects.push({
        type: 'bigPayday', x: canvas.width / 2, y: canvas.height / 2,
        life: 2.4, maxLife: 2.4, text: '+' + window.Game.fmt(amount)
      });
    },

    spawnParticles(x, y, color, n, speed) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = (speed || 60) * (0.5 + Math.random() * 0.7);
        this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.5, maxLife: 0.5, color });
      }
    },
    spawnRing(x, y, maxRadius, color) {
      this.effects.push({ type: 'ring', x, y, maxRadius, life: 0.35, maxLife: 0.35, color });
    },
    shake(amount) { this.shakeTimer = Math.max(this.shakeTimer, amount); },

    spawnEnemy(type, tier) { this.enemies.push(new Enemy(type, PATH.waypoints, tier)); },

    // Sprints auto-start on their own countdown now — this just lets the
    // player skip the wait early instead of being the only way to begin.
    requestNextWave() {
      const w = this.waves;
      if (w.active || w.betweenTimer <= 0) return;
      this.record(window.Game.Replay.NEXT_WAVE);
      w.startNextWave(() => { this.processPayday(); this.sendLeaderboardCheckpoint(); });
    },

    start() {
      this.state = 'playing';
      window.Game.Audio.init();
      window.Game.UI.showScreen(null);
      window.Game.UI.updateHUD();
      this.beginLeaderboardRun();
    },

    sendLeaderboardCheckpoint() {
      window.Game.Leaderboard.sendCheckpoint(this.waves.displayWaveNumber, this.budget, this.stats, this.replayData());
    },

    // `ok` is false when chance ran unseeded (offline start): the run is still
    // recorded, just never ranked.
    replayData() { return { tick: this.tick, log: this.log, ok: this.rngState !== null }; },

    togglePause() {
      if (this.state === 'playing') { this.state = 'paused'; window.Game.UI.showScreen('menu'); }
      else if (this.state === 'paused') { this.state = 'playing'; window.Game.UI.showScreen(null); }
      window.Game.UI.updateHUD();
    },

    // Any confirmation dialog goes through here so the game is always
    // paused behind it — nothing should keep ticking (budget, sprint
    // countdown, enemies) while the player hasn't answered a prompt yet.
    // Remembers whether it was actually playing (vs. already paused) so
    // cancel restores exactly what was true before, rather than always
    // resuming.
    openConfirmDialog(message, onConfirm) {
      this.dialogResumeToPlaying = this.state === 'playing';
      if (this.state === 'playing') this.state = 'paused';
      this.pendingConfirmAction = onConfirm;
      window.Game.UI.showConfirmDialog(message);
      window.Game.UI.updateHUD();
    },
    closeConfirmDialog(confirmed) {
      window.Game.UI.hideConfirmDialog();
      const action = this.pendingConfirmAction;
      this.pendingConfirmAction = null;
      if (confirmed && action) { action(); return; }
      if (this.dialogResumeToPlaying) this.state = 'playing';
      this.dialogResumeToPlaying = false;
      window.Game.UI.updateHUD();
    },

    // Unlike openConfirmDialog, this only ever opens from the end-of-frame
    // check in update() (see there), which only ever runs while
    // state==='playing' — so there's no "was it already paused" case to
    // track, unlike Start Over which can be clicked from either state.
    openAcquisitionOffer() {
      this.state = 'paused';
      this.pendingAcquisitionPrice = Math.round(this.budget * CFG.ACQUISITION_PRICE_MULT);
      window.Game.UI.showAcquisitionDialog();
      window.Game.UI.updateHUD();
    },
    acceptAcquisition() {
      this.record(window.Game.Replay.ACCEPT);
      window.Game.UI.hideAcquisitionDialog();
      this.gameOver('acquired');
    },
    declineAcquisition() {
      this.record(window.Game.Replay.DECLINE);
      window.Game.UI.hideAcquisitionDialog();
      this.acquisitionMilestoneIndex++;
      this.state = 'playing';
      window.Game.UI.updateHUD();
    },

    toggleMute() {
      this.muted = !this.muted;
      window.Game.Audio.setMuted(this.muted);
      window.Game.UI.updateHUD();
    },

    restart() {
      this.budget = CFG.START_BUDGET;
      this.enemies = []; this.towers = []; this.projectiles = []; this.particles = []; this.effects = [];
      this.selectedTower = null; this.pendingHireDesk = null;
      this.speed = 1;
      this.negativeBudgetTimer = 0;
      this.autoPausedByVisibility = false;
      this.acquisitionMilestoneIndex = 0;
      this.pendingAcquisitionPrice = null;
      this.gameOverReason = 'bankrupt';
      this.stats = { income: 0, salaries: 0, lost: 0, kills: 0, ceoGender: this.ceoGender, ceoAbilityUses: 0, ceoCrisisMs: 0, ceoPeakState: 0 };
      this.ceoIncomeTimer = 0;
      this.closeCeoMenu();
      this.ceoRangePreview = false;
      this.ceoAllHandsCooldown = 0; this.ceoAllHandsCooldownTotal = 1; this.ceoAllHandsTimer = 0; this.ceoAllHandsTickTimer = 0; this.ceoAllHandsDamage = 0;
      this.ceoBonusesCooldown = 0; this.ceoBonusesCooldownTotal = 1; this.ceoBonusesTimer = 0; this.ceoBonusesDmgMult = 1; this.ceoBonusesFireRateMult = 1;
      this.ceoFixBugsCooldown = 0; this.ceoFixBugsCooldownTotal = 1; this.ceoFixBugsTimer = 0; this.ceoFixBugsFireCooldown = 0; this.ceoFixBugsDamage = 0; this.ceoFixBugsRange = 0;
      Object.keys(this.cardCooldowns).forEach(k => (this.cardCooldowns[k] = 0));
      this.waves = new WaveManager();
      this.state = 'playing';
      window.Game.UI.updateUpgradePanel();
      window.Game.UI.showHirePanel(null);
      window.Game.UI.showScreen(null);
      window.Game.UI.updateHUD();
      this.beginLeaderboardRun();
    },

    gameOver(reason = 'bankrupt') {
      this.state = 'gameover';
      this.gameOverReason = reason;
      this.closeCeoMenu();
      this.ceoRangePreview = false;
      this.lastReachedSprint = Math.max(1, this.waves.displayWaveNumber);
      if (this.lastReachedSprint > this.bestSprint) { this.bestSprint = this.lastReachedSprint; saveBestSprint(this.lastReachedSprint); }
      window.Game.Audio.gameOver();
      window.Game.UI.showScreen('gameover');
      window.Game.UI.updateHUD();

      // Both fire-and-forget from gameOver's own point of view — the game-
      // over screen doesn't wait on either. The name is already known (the
      // pre-game picker requires one — see confirmIdentity), so a
      // qualifying run submits it automatically instead of asking again;
      // the old name-entry dialog is kept only as a fallback for the rare
      // case the server-side name filter rejects it (the picker's name
      // isn't filtered client-side, only the leaderboard submission is).
      window.Game.Leaderboard.finishRun(this.lastReachedSprint, this.budget, this.stats, reason, this.replayData()).then((res) => {
        if (!res) return;
        if (res.qualifiesForName) {
          this.submitLeaderboardName(this.ceoName).then((r) => {
            if (r && r.ok) window.Game.UI.showToast(`Added to the leaderboard as ${this.ceoDisplayName}!`);
            else if (this.state === 'gameover') window.Game.UI.showNameDialog(res.rank); // not over a new game
          });
        } else {
          // Doesn't qualify for the public top 10, so no toast/dialog — but
          // the admin dashboard lists every run, not just leaderboard
          // qualifiers, and shouldn't be blind to who played a run just
          // because it didn't rank. Silent, best-effort only.
          window.Game.Leaderboard.submitName(this.ceoName);
        }
      });
      window.Game.Leaderboard.fetchLeaderboard().then((entries) => window.Game.UI.renderLeaderboard(entries));
    },

    submitLeaderboardName(name) {
      return window.Game.Leaderboard.submitName(name).then((res) => {
        if (res && res.ok) {
          window.Game.UI.hideNameDialog();
          window.Game.Leaderboard.fetchLeaderboard().then((entries) => window.Game.UI.renderLeaderboard(entries));
        }
        return res;
      });
    },

    // Order: (1) wave scheduling fires payroll via a synchronous callback
    // strictly before that sprint's first spawn. (2) a stage transition
    // always applies its flat injection, no interruption. (3) leaks cost
    // Budget directly. (4) towers act. (5) once the frame's economy is
    // settled, the negative-Budget grace timer is checked — see the comment
    // above the check below for why that's deferred to the end of the frame.
    update(dt) {
      this.gameTime += dt;

      Object.keys(this.cardCooldowns).forEach(k => {
        if (this.cardCooldowns[k] > 0) this.cardCooldowns[k] = Math.max(0, this.cardCooldowns[k] - dt * 1000);
      });

      this.waves.update(dt, (t, tier) => this.spawnEnemy(t, tier), this.enemies.filter(e => !e.dead && !e.reachedEnd).length, () => { this.processPayday(); this.sendLeaderboardCheckpoint(); });

      if (this.waves.justEnteredStage >= 0) {
        const stage = CFG.FUNDING_STAGES[this.waves.justEnteredStage];
        this.applyStageTransition(stage);
        this.waves.justEnteredStage = -1;
      }
      if (this.waves.justHitScaleUpMilestone) {
        this.applyScaleUpMilestone(this.waves.justHitScaleUpMilestone);
        this.waves.justHitScaleUpMilestone = false;
      }

      for (const e of this.enemies) {
        if (e.dead || e.reachedEnd) continue;
        e.update(dt);
        if (e.reachedEnd) this.onEnemyLeaked(e);
      }

      for (const t of this.towers) t.update(dt, this.enemies, this.projectiles, this.effects);

      for (const p of this.projectiles) p.update(dt, this.enemies, this.particles);
      this.projectiles = this.projectiles.filter(p => !p.dead);

      for (const e of this.enemies) {
        if (e.dead) {
          this.addBudget(e.bounty, e.x, e.y - 10);
          this.stats.kills++;
          window.Game.Audio.death();
          this.spawnParticles(e.x, e.y, e.glow, 10, 90);
        }
      }
      this.enemies = this.enemies.filter(e => !e.dead && !e.reachedEnd);

      for (const p of this.particles) {
        p.life -= dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.vx *= 0.92; p.vy *= 0.92;
      }
      this.particles = this.particles.filter(p => p.life > 0);

      if (this.shakeTimer > 0) this.shakeTimer -= dt;

      // Deferred to the end of the frame rather than checked at each
      // individual money-losing event (payday, a leak, a competitor's
      // steal) so all of a frame's economy resolves before the grace
      // countdown starts/ticks/ends — one clean checkpoint instead of three
      // scattered ones that could each trigger it independently.
      if (this.budget < 0) {
        const justWentNegative = this.negativeBudgetTimer <= 0;
        this.negativeBudgetTimer = this.negativeBudgetTimer > 0 ? this.negativeBudgetTimer - dt : CFG.NEGATIVE_BUDGET_GRACE;
        if (this.negativeBudgetTimer <= 0) { this.gameOver('bankrupt'); return; }
        if (justWentNegative) window.Game.UI.showToast(`${this.ceoDisplayName}: we need to talk about runway.`);
      } else if (this.negativeBudgetTimer > 0) {
        this.negativeBudgetTimer = 0;
        window.Game.UI.showToast('Back in the black — crisis averted.');
      }

      this.updateCeo(dt);

      // Pruned here, after every effect-producing step this frame (towers'
      // own update() above, and updateCeo's lightning bolts just above) —
      // an effect pushed by updateCeo must not sit un-decremented for an
      // extra frame just because it was created after an earlier prune pass.
      for (const fx of this.effects) fx.life -= dt;
      this.effects = this.effects.filter(fx => fx.life > 0);

      // Same deferred-to-end-of-frame reasoning as the negative-budget check
      // above. Uses an ever-incrementing index (never re-derived from
      // budget) so a declined offer can't re-trigger merely because budget
      // is still above that threshold. If a single frame's budget jump
      // overshoots multiple thresholds at once (unlikely with current
      // injection sizes, not impossible in Scale-Up), only the next unmet
      // one is offered here; declining resumes play, and the very next
      // frame's check immediately offers the following one too — that's
      // intentional chaining, not a bug.
      const nextAcquisitionThreshold = window.Game.acquisitionThresholdFor(this.acquisitionMilestoneIndex);
      if (this.budget >= nextAcquisitionThreshold) { this.openAcquisitionOffer(); return; }

      if (this.lastHudStep) window.Game.UI.updateHUD();
    },

    // The machine hands out coffees to random recipients elsewhere on the
    // board rather than boosting a fixed area, so a big catchment circle
    // around it would be misleading — just a tight ambient glow on the
    // machine itself to read as "running/brewing."
    drawAuraCircles(ctx) {
      const t = this.gameTime;
      for (const tower of this.towers) {
        if (tower.type !== 'coffee' || tower.stunTimer > 0) continue;
        const pulse = 0.7 + Math.sin(t * 1.6) * 0.3;
        ctx.save();
        const g = ctx.createRadialGradient(tower.x, tower.y, 0, tower.x, tower.y, 36);
        g.addColorStop(0, `rgba(176,131,240,${0.22 * pulse})`);
        g.addColorStop(1, 'rgba(176,131,240,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(tower.x, tower.y, 36, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    },

    // The CEO's "Distribute Bonuses" buff — a small "$" badge hovering
    // over every hired tower (except the coffee machine — see useCeoBonuses)
    // for its duration, same marker style the empty-desk "+" affordance
    // already uses (see drawDesks).
    drawBonusMarkers(ctx) {
      if (this.ceoBonusesTimer <= 0) return;
      const t = this.gameTime;
      for (const tower of this.towers) {
        if (tower.type === 'coffee') continue;
        const pulse = 0.7 + Math.sin(t * 2.2 + tower.x * 0.01) * 0.3;
        const markerY = tower.y - 70;
        ctx.save();
        ctx.shadowColor = '#5fe37f'; ctx.shadowBlur = 8 * pulse;
        ctx.fillStyle = 'rgba(95,227,127,0.9)';
        ctx.beginPath(); ctx.arc(tower.x, markerY, 7, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#08150e';
        ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('$', tower.x, markerY + 1);
        ctx.restore();
      }
    },

    // The same real coffee-cup art already used as the CEO's own "Growing"
    // wealth-tier decoration (see path.js's CEO_PROP_KEYS) — reused here
    // rather than a thin procedural silhouette, which read as too faint/
    // hard-to-notice at real display size. Shared by the flying
    // 'coffeeFly' effect (drawEffects) and the persistent per-recipient
    // marker (drawCoffeeMarkers) below so both use the exact same art.
    // Falls back to a small procedural cup only if that art hasn't loaded.
    drawCoffeeCup(ctx, x, y, scale) {
      const img = window.Game.Assets.get('prop_ceo_coffee');
      if (img) {
        const h = 30 * scale;
        const w = h * (img.naturalWidth / img.naturalHeight);
        ctx.drawImage(img, x - w / 2, y - h / 2, w, h);
        return;
      }
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-3, -9); ctx.quadraticCurveTo(-5, -14, -3, -17);
      ctx.moveTo(2, -9); ctx.quadraticCurveTo(0, -14, 2, -17);
      ctx.stroke();
      ctx.fillStyle = '#caa06a';
      ctx.beginPath();
      ctx.moveTo(-6, -7); ctx.lineTo(6, -7); ctx.lineTo(5, 4);
      ctx.quadraticCurveTo(0, 7, -5, 4);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#caa06a'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(7, -2, 3, -Math.PI * 0.5, Math.PI * 0.5); ctx.stroke();
      ctx.restore();
    },

    // The coffee machine's personal buff — a small cup icon hovering over
    // each currently-buffed recipient, same marker convention
    // drawBonusMarkers uses for the CEO's Distribute Bonuses badge, just
    // per-tower (coffeeBuffTimer) instead of one shared timer.
    drawCoffeeMarkers(ctx) {
      const t = this.gameTime;
      for (const tower of this.towers) {
        if (tower.coffeeBuffTimer <= 0) continue;
        const pulse = 0.8 + Math.sin(t * 2.4 + tower.x * 0.01) * 0.2;
        // Stacked well above the "$" bonus badge's y-70 (not just matching
        // it) — the two can be active on the same tower at once, and
        // sitting at nearly the same height visually merged them into one
        // unreadable blob right over the character's face.
        this.drawCoffeeCup(ctx, tower.x, tower.y - 92, pulse);
      }
    },

    // Empty desks + the Coffee Machine spot render here (not in path.js's
    // background) since "occupied or not" is live game state — an occupied
    // desk just shows nothing here and the tower itself draws over it in
    // the normal depth-sorted pass below.
    drawDesks(ctx) {
      const t = this.gameTime;
      const Assets = window.Game.Assets;
      const deskSprite = Assets.get('prop_desk_empty');
      const hover = this.hoverTarget;
      for (const d of CFG.DESK_POSITIONS) {
        if (this.towers.some(tw => tw.col === d.col && tw.row === d.row)) continue;
        const c = PATH.cellCenter(d.col, d.row);
        const pulse = 0.5 + Math.sin(t * 2 + d.col * 3 + d.row * 5) * 0.2;
        const isHovered = hover && hover.type === 'desk' && hover.desk.col === d.col && hover.desk.row === d.row;
        const hoverMult = isHovered ? 1.12 : 1;
        ctx.save();
        ctx.translate(c.x, c.y);
        if (isHovered) { ctx.shadowColor = '#ffffff'; ctx.shadowBlur = 16; }
        let markerY = -12;
        if (deskSprite) {
          const h = 72 * hoverMult, w = h * (deskSprite.naturalWidth / deskSprite.naturalHeight);
          // Source art faces the opposite way from the seated-teammate art
          // (chair top-left vs. bottom-right) — mirrored to match so an
          // empty desk doesn't visibly "turn around" once someone's hired.
          ctx.save();
          ctx.scale(-1, 1);
          ctx.drawImage(deskSprite, -w / 2, 14 - h, w, h);
          ctx.restore();
          markerY = 14 - h - 6;
        } else {
          ctx.fillStyle = 'rgba(0,0,0,0.22)';
          ctx.beginPath(); ctx.ellipse(0, 10, 20, 7, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#9c7a52';
          ctx.fillRect(-16, -4, 32, 10);
          ctx.fillStyle = '#6b4f30';
          ctx.fillRect(-15, 5, 4, 8); ctx.fillRect(11, 5, 4, 8);
        }
        ctx.shadowBlur = 0;
        ctx.shadowColor = '#39ff88'; ctx.shadowBlur = 10 * pulse;
        ctx.fillStyle = `rgba(57,255,136,${0.5 + pulse * 0.35})`;
        ctx.beginPath(); ctx.arc(0, markerY, 7, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#08150e';
        ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('+', 0, markerY + 1);
        ctx.restore();
      }

      // Same "+" pulsing marker as an empty desk (no floating price tag) —
      // the coffee spot now opens a confirm-to-hire panel just like a desk
      // does, instead of hiring instantly, so it gets the identical
      // no-cost-shown-on-canvas treatment.
      const cs = CFG.COFFEE_SPOT;
      if (!this.towers.some(tw => tw.col === cs.col && tw.row === cs.row)) {
        const c = PATH.cellCenter(cs.col, cs.row);
        const coffeeSprite = Assets.get('prop_coffee_broken');
        const coffeeHovered = hover && hover.type === 'coffee';
        const coffeeMult = coffeeHovered ? 1.12 : 1;
        const coffeePulse = 0.5 + Math.sin(t * 2 + cs.col * 3 + cs.row * 5) * 0.2;
        ctx.save();
        ctx.translate(c.x, c.y);
        if (coffeeHovered) { ctx.shadowColor = '#ffffff'; ctx.shadowBlur = 16; }
        let markerY = -12;
        if (coffeeSprite) {
          const h = 78 * coffeeMult, w = h * (coffeeSprite.naturalWidth / coffeeSprite.naturalHeight);
          ctx.drawImage(coffeeSprite, -w / 2, 14 - h, w, h);
          markerY = 14 - h - 6;
          ctx.shadowBlur = 0;
        } else {
          ctx.fillStyle = 'rgba(0,0,0,0.25)';
          ctx.beginPath(); ctx.ellipse(0, 10, 18, 6, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#2c2a28';
          ctx.fillRect(-12, -30, 24, 34);
          if (Math.sin(t * 8) > 0.6) {
            ctx.strokeStyle = '#ffe27a'; ctx.lineWidth = 1.5;
            ctx.shadowColor = '#ffe27a'; ctx.shadowBlur = 8;
            ctx.beginPath(); ctx.moveTo(8, -26); ctx.lineTo(14, -20); ctx.lineTo(9, -18); ctx.lineTo(15, -12); ctx.stroke();
            ctx.shadowBlur = 0;
          }
        }
        ctx.shadowBlur = 0;
        ctx.shadowColor = '#39ff88'; ctx.shadowBlur = 10 * coffeePulse;
        ctx.fillStyle = `rgba(57,255,136,${0.5 + coffeePulse * 0.35})`;
        ctx.beginPath(); ctx.arc(0, markerY, 7, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#08150e';
        ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('+', 0, markerY + 1);
        ctx.restore();
      }
    },

    drawEffects() {
      for (const fx of this.effects) {
        if (fx.type === 'bigPayday') continue; // drawn in drawScreenEffects instead — see there
        const a = Math.max(0, fx.life / fx.maxLife);
        ctx.save();
        ctx.globalAlpha = a;
        if (fx.type === 'lightning') {
          strokeGlowPath(ctx, fx.points, fx.color, fx.glow, 2.4);
        } else if (fx.type === 'flash') {
          ctx.shadowColor = fx.color; ctx.shadowBlur = 20;
          const g = ctx.createRadialGradient(fx.x, fx.y, 0, fx.x, fx.y, fx.r);
          g.addColorStop(0, '#ffffff'); g.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(fx.x, fx.y, fx.r, 0, Math.PI * 2); ctx.fill();
        } else if (fx.type === 'ring') {
          const r = fx.maxRadius * (1 - a) + fx.maxRadius * 0.15;
          ctx.strokeStyle = fx.color;
          ctx.shadowColor = fx.color; ctx.shadowBlur = 14;
          ctx.lineWidth = 4 * a + 1;
          ctx.beginPath(); ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2); ctx.stroke();
        } else if (fx.type === 'floatText') {
          // GTA-pickup styling: bold outlined text with a quick pop-in scale.
          const riseY = fx.y - (1 - a) * 34;
          const popT = Math.min(1, (fx.maxLife - fx.life) / 0.15);
          const scale = 1 + (1 - popT) * 0.35;
          ctx.translate(fx.x, riseY);
          ctx.scale(scale, scale);
          ctx.font = 'bold 16px "Arial Black", Arial, sans-serif';
          ctx.textAlign = 'center';
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(0,0,0,0.55)';
          ctx.strokeText(fx.text, 0, 0);
          ctx.shadowColor = fx.color; ctx.shadowBlur = 8;
          ctx.fillStyle = fx.color;
          ctx.fillText(fx.text, 0, 0);
        } else if (fx.type === 'cashFly') {
          // A "$" traveling from the CEO to a tower (Distribute Bonuses) —
          // straight-line lerp with a small arc lift, same spirit as
          // Projectile's 'lob' kind arcing toward its target.
          const progress = 1 - a;
          const x = fx.x + (fx.targetX - fx.x) * progress;
          const y = fx.y + (fx.targetY - fx.y) * progress - Math.sin(Math.PI * progress) * 40;
          ctx.translate(x, y);
          ctx.font = 'bold 15px "Arial Black", Arial, sans-serif';
          ctx.textAlign = 'center';
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = 'rgba(0,0,0,0.55)';
          ctx.strokeText('$', 0, 0);
          ctx.shadowColor = '#5fe37f'; ctx.shadowBlur = 8;
          ctx.fillStyle = '#5fe37f';
          ctx.fillText('$', 0, 0);
        } else if (fx.type === 'coffeeFly') {
          // A coffee cup traveling from the machine to its recipient — same
          // lerp-with-arc-lift shape as cashFly above, just a drawn cup
          // instead of a "$" glyph (see drawCoffeeCup).
          const progress = 1 - a;
          const x = fx.x + (fx.targetX - fx.x) * progress;
          const y = fx.y + (fx.targetY - fx.y) * progress - Math.sin(Math.PI * progress) * 40;
          this.drawCoffeeCup(ctx, x, y, 1);
        }
        ctx.restore();
      }
    },

    // bigPayday is authored in raw viewport coordinates (dead center of the
    // screen, always — see below) rather than world coordinates, so unlike
    // every other effect it must draw OUTSIDE the camera transform. render()
    // calls this after ctx.restore(), once the camera transform is gone.
    drawScreenEffects() {
      for (const fx of this.effects) {
        if (fx.type !== 'bigPayday') continue;
        const a = Math.max(0, fx.life / fx.maxLife);
        ctx.save();
        ctx.globalAlpha = a;
        // A big funding injection landing (stage close / Scale-Up
        // milestone) is a bigger deal than a per-tower pickup — dead
        // center of the screen, large, and drifting up slowly as it fades
        // rather than the quick small pop-up used for per-tower amounts.
        const riseY = fx.y - (1 - a) * 70;
        const popT = Math.min(1, (fx.maxLife - fx.life) / 0.25);
        const scale = 0.85 + popT * 0.15;
        ctx.translate(fx.x, riseY);
        ctx.scale(scale, scale);
        ctx.font = 'bold 64px "Arial Black", Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 6;
        ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        ctx.strokeText(fx.text, 0, 0);
        const color = fx.color || '#39ff88';
        ctx.shadowColor = color; ctx.shadowBlur = 28;
        ctx.fillStyle = color;
        ctx.fillText(fx.text, 0, 0);
        ctx.restore();
      }
    },

    render() {
      ctx.save();
      if (this.shakeTimer > 0 && this.state === 'playing') {
        const mag = this.shakeTimer * 18;
        // Screen-space shake, applied BEFORE the camera transform below —
        // if it were applied after, its visual magnitude would get scaled
        // by zoom (invisible zoomed-out on a phone, huge zoomed-in).
        ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
      }
      window.Game.Camera.applyTransform(ctx);
      PATH.drawBackground(ctx);
      this.drawAuraCircles(ctx);
      this.drawDesks(ctx);

      const hoveredTower = this.hoverTarget && this.hoverTarget.type === 'tower' ? this.hoverTarget.tower : null;
      for (const t of this.towers) t.hovered = t === hoveredTower;

      // Painter's algorithm: towers and enemies must draw back-to-front by
      // screen-Y for the isometric board to occlude correctly (a teammate
      // "in front" needs to overlap one "behind" them as enemies walk past).
      const depthSorted = this.towers.concat(this.enemies).sort((a, b) => a.y - b.y);
      for (const obj of depthSorted) obj.draw(ctx);

      // Floating badges (bonuses "$" / coffee cup) draw AFTER every tower's
      // own sprite, not before — some roles' art reaches high enough above
      // their anchor point to otherwise paint over a badge drawn earlier in
      // the painter's-algorithm pass (a code-review catch: QA/PM specifically
      // were being covered when this used to run before drawDesks above).
      this.drawBonusMarkers(ctx);
      this.drawCoffeeMarkers(ctx);

      if (this.ceoRangePreview) {
        const anchor = PATH.ceoAnchor;
        const range = CFG.CEO.abilities.fixBugs.rangeByState[this.ceoStateIndex];
        ctx.save();
        // A plain low-alpha stroke (matching the selected-tower range ring's
        // styling) read as basically invisible against this board's busy
        // wood/path art at real display size — a glow + higher contrast is
        // needed for a hover preview to actually read as "here's the range."
        ctx.strokeStyle = 'rgba(255,255,255,0.65)';
        ctx.lineWidth = 2;
        ctx.shadowColor = '#ffffff'; ctx.shadowBlur = 10;
        ctx.setLineDash([6, 6]);
        ctx.beginPath(); ctx.arc(anchor.x, anchor.y, range, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }

      for (const p of this.projectiles) p.draw(ctx);
      this.drawEffects();
      for (const p of this.particles) {
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      }

      if (this.selectedTower) {
        const st = this.selectedTower;
        const pulse = 3 + Math.sin(this.gameTime * 5) * 2;
        ctx.strokeStyle = '#ffffff';
        ctx.setLineDash([5, 5]);
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(st.x, st.y, 28 + pulse, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        // Coffee has no range ring — it hands coffees to random towers
        // anywhere on the board, not a fixed catchment area, so there's no
        // distance to visualize.
        if (st.range) {
          ctx.strokeStyle = 'rgba(255,255,255,0.25)';
          ctx.beginPath(); ctx.arc(st.x, st.y, st.range, 0, Math.PI * 2); ctx.stroke();
        }
      }
      ctx.restore();

      this.drawScreenEffects();
    },

    // One fixed step. The only way time passes in a real run, in the browser
    // and in the server's replay alike.
    step() {
      this.tick++;
      this.update(CFG.STEP * this.speed);
    },

    // Runs as many whole steps as `seconds` of real time covers and banks the
    // rest, so a run never depends on the player's screen or computer.
    advance(seconds) {
      this.stepBank += seconds;
      while (this.stepBank >= CFG.STEP && this.state === 'playing') {
        this.stepBank -= CFG.STEP;
        for (const list of [this.enemies, this.projectiles]) for (const o of list) { o.px = o.x; o.py = o.y; }
        this.lastHudStep = this.stepBank < CFG.STEP;
        this.step();
      }
      this.lastHudStep = true;
      if (this.state !== 'playing') this.stepBank = 0;
    },

    // Draws moving things between their last two steps so motion stays smooth
    // on any refresh rate, then puts the true positions back.
    renderSmooth() {
      const k = this.stepBank / CFG.STEP, back = [];
      for (const list of [this.enemies, this.projectiles]) for (const o of list) {
        if (o.px === undefined) continue;
        back.push(o, o.x, o.y);
        o.x = o.px + (o.x - o.px) * k; o.y = o.py + (o.y - o.py) * k;
      }
      const gameTime = this.gameTime;
      this.gameTime += this.stepBank * this.speed;
      this.render();
      this.gameTime = gameTime;
      for (let i = 0; i < back.length; i += 3) { back[i].x = back[i + 1]; back[i].y = back[i + 2]; }
    },

    loop(ts) {
      const rawDt = Math.min(0.05, (ts - (this.lastTs || ts)) / 1000);
      this.lastTs = ts;
      if (this.state === 'playing') this.advance(rawDt);
      this.renderSmooth();
      if (this.selectedTower) {
        window.Game.UI.updateUpgradePanel();
        window.Game.UI.positionUpgradePanel(this.selectedTower, canvas);
      }
      if (this.pendingHireDesk) window.Game.UI.refreshHirePanel();
      if (this.ceoMenuOpen) {
        window.Game.UI.refreshCeoAbilityPanel();
        window.Game.UI.positionCeoAbilityPanel(canvas);
        // Auto-close once every cooldown is back at 0 — see
        // ceoMenuCastPending's own comment for why checking all 3
        // unconditionally is equivalent to "every ability actually cast
        // this session is ready again."
        if (this.ceoMenuCastPending && this.ceoAllHandsCooldown <= 0 && this.ceoBonusesCooldown <= 0 && this.ceoFixBugsCooldown <= 0) {
          this.closeCeoMenu();
        }
      }
      requestAnimationFrame(this.loop.bind(this));
    }
  };

  window.Game.Core = Core;
})();
