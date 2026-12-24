// Makes a run replayable: numbers every action a player can take, and can
// freeze/thaw the simulation. The browser uses it to log what the player did;
// the server (functions/_shared/sim.js) loads this same file to play that log
// back and work out the real score, so nothing the browser claims is trusted.
//
// An action is one small integer. That is a security property: a log can only
// ever say "hire role R at desk D", never anything the real UI couldn't do.
(function () {
  const CFG = window.Game.Config;
  const PATH = window.Game.Path;

  const NEXT_WAVE = 0, ALL_HANDS = 1, BONUSES = 2, FIX_BUGS = 3, ACCEPT = 4, DECLINE = 5;
  const SPEED = 5; // + the new speed, 1 to 4
  const UPGRADE = 100, FIRE = 200, HIRE = 1000; // + spot, or + spot * 10 + role
  const ROLES = ['engineer', 'sre', 'qa', 'pm', 'coffee'];
  const SPOTS = CFG.DESK_POSITIONS.concat([CFG.COFFEE_SPOT]);
  const COFFEE = SPOTS.length - 1;

  const spotOf = (col, row) => SPOTS.findIndex((s) => s.col === col && s.row === row);
  const at = (base, col, row) => { const i = spotOf(col, row); return i < 0 ? -1 : base + i; };
  const upgrade = (t) => at(UPGRADE, t.col, t.row);
  const fire = (t) => at(FIRE, t.col, t.row);
  function hire(col, row, type) {
    const spot = spotOf(col, row), role = ROLES.indexOf(type);
    return spot < 0 || role < 0 ? -1 : HIRE + spot * 10 + role;
  }

  // Performs a logged action through the same Core methods the UI calls, so
  // prices, cooldowns and every other rule still apply. Returns false for a
  // code that no real client can produce.
  function apply(core, code) {
    if (code === NEXT_WAVE) core.requestNextWave();
    else if (code === ALL_HANDS) core.useCeoAllHands();
    else if (code === BONUSES) core.useCeoBonuses();
    else if (code === FIX_BUGS) core.useCeoFixBugs();
    else if (code > SPEED && code <= SPEED + 4) core.speed = code - SPEED;
    else if (code === ACCEPT || code === DECLINE) {
      if (core.state !== 'paused') return false; // only while an offer is open
      if (code === ACCEPT) core.acceptAcquisition(); else core.declineAcquisition();
    } else if (code >= HIRE) {
      const spot = SPOTS[Math.floor((code - HIRE) / 10)], role = ROLES[(code - HIRE) % 10];
      if (!spot || !role || (role === 'coffee') !== (spot === SPOTS[COFFEE])) return false;
      core.hireAt(spot.col, spot.row, role);
    } else {
      const base = code >= FIRE ? FIRE : UPGRADE, spot = SPOTS[code - base];
      const tower = spot && core.towerAt(spot.col, spot.row);
      if (!tower) return false;
      core.selectedTower = tower;
      if (base === FIRE) core.fireSelectedTower(); else core.upgradeSelected();
      core.selectedTower = null;
    }
    return true;
  }

  // mulberry32: pure 32-bit integer maths, so identical everywhere.
  function next(state) {
    const s = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return { state: s, value: ((t ^ (t >>> 14)) >>> 0) / 4294967296 };
  }

  // ---- freeze / thaw, so the server can replay a long run in small pieces ----
  const CORE_FIELDS = ['state', 'speed', 'budget', 'tick', 'rngState', 'negativeBudgetTimer', 'acquisitionMilestoneIndex', 'ceoIncomeTimer',
    'ceoAllHandsCooldown', 'ceoAllHandsTimer', 'ceoAllHandsTickTimer', 'ceoAllHandsDamage',
    'ceoBonusesCooldown', 'ceoBonusesTimer', 'ceoBonusesDmgMult', 'ceoBonusesFireRateMult',
    'ceoFixBugsCooldown', 'ceoFixBugsTimer', 'ceoFixBugsFireCooldown', 'ceoFixBugsDamage', 'ceoFixBugsRange'];
  const WAVE_FIELDS = ['waveIndex', 'timer', 'active', 'betweenTimer', 'justEnteredStage', 'justHitScaleUpMilestone'];
  const TOWER_FIELDS = ['type', 'col', 'row', 'level', 'cooldownTimer', 'incomeTimer', 'stunTimer', 'coffeeTimer', 'coffeeBuffTimer', 'coffeeDmgMult', 'coffeeRateMult'];
  const ENEMY_FIELDS = ['type', 'maxHp', 'hp', 'speed', 'x', 'y', 'wpIndex', 'slowTimer', 'slowFactor'];
  const SHOT_FIELDS = ['kind', 'x', 'y', 'speed', 'damage', 'splash', 'elapsed', 'targetX', 'targetY', 'duration', 'startX', 'startY', 'groundY', 'arcHeight', 'lastX', 'lastY', 'startDist'];
  const pick = (o, keys) => keys.map((k) => (o[k] === undefined ? null : o[k]));
  const put = (o, keys, values) => { keys.forEach((k, i) => { if (values[i] !== null) o[k] = values[i]; }); return o; };

  function freeze(core) {
    return {
      core: pick(core, CORE_FIELDS),
      waves: pick(core.waves, WAVE_FIELDS),
      queue: core.waves.queue.map((q) => [q.type, q.t, q.tier]),
      cooldowns: core.cardCooldowns, stats: core.stats,
      towers: core.towers.map((t) => pick(t, TOWER_FIELDS)),
      enemies: core.enemies.map((e) => pick(e, ENEMY_FIELDS)),
      // A target that already left the board acts exactly like no target.
      shots: core.projectiles.map((p) => [core.enemies.indexOf(p.target), pick(p, SHOT_FIELDS)])
    };
  }
  function thaw(core, s) {
    const { Enemy, Tower, Projectile } = window.Game.Entities;
    put(core, CORE_FIELDS, s.core);
    put(core.waves, WAVE_FIELDS, s.waves);
    core.waves.queue = s.queue.map(([type, t, tier]) => ({ type, t, tier }));
    core.cardCooldowns = { ...s.cooldowns }; core.stats = { ...s.stats };
    core.towers = s.towers.map((v) => put(new Tower(v[0], v[1], v[2], PATH.cellCenter(v[1], v[2])), TOWER_FIELDS, v));
    core.enemies = s.enemies.map((v) => put(new Enemy(v[0], PATH.waypoints, 0), ENEMY_FIELDS, v));
    core.projectiles = s.shots.map(([target, v]) => put(new Projectile({ target: core.enemies[target] || null }), SHOT_FIELDS, v));
  }

  window.Game.Replay = { NEXT_WAVE, ALL_HANDS, BONUSES, FIX_BUGS, ACCEPT, DECLINE, SPEED, hire, upgrade, fire, apply, next, freeze, thaw };
})();
