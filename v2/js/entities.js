// Enemy, Projectile and Tower: simulation only. How they look lives in
// js/models.js, placed on the deck by js/view.js. Positions are pixel-space
// ground points; `h` is height above the deck in board units. Attack kinds:
//   bolt      -> Software Engineer: fast homing single-target fix
//   lob       -> SRE/DevOps: arcing rollback that splash-resolves several bugs
//   lightning -> QA Engineer: instant test-run hit that also flags a 2nd bug
//   income    -> Product Manager: generates Budget over time (scales w/ rank)
//   aura      -> Coffee Machine: no attack of its own — instead, every
//                coffeeIntervalMs it hands a personal, timed damage/fire-
//                rate buff to a handful of random OTHER towers (see
//                Core.deliverCoffee in game.js), tracked per-recipient via
//                coffeeBuffTimer/coffeeDmgMult/coffeeRateMult below rather
//                than a single company-wide multiplier.
(function () {
  const CFG = window.Game.Config;
  const PATH = window.Game.Path;
  const hypot = PATH.hypot; // not Math.hypot, see path.js

  // ---------------------------------------------------------------- Enemy --
  class Enemy {
    constructor(type, waypoints, tier) {
      const def = CFG.ENEMY_TYPES[type];
      const hpMult = 1 + (tier || 0) * CFG.ENDLESS_HP_GROWTH;
      const spMult = 1 + (tier || 0) * CFG.ENDLESS_SPEED_GROWTH;
      this.type = type;
      this.def = def;
      this.maxHp = def.hp * hpMult;
      this.hp = this.maxHp;
      this.speed = def.speed * spMult;
      this.leakCost = def.leakCost;
      this.bounty = def.bounty;
      this.radius = def.radius;
      this.color = def.color;
      this.glow = def.glow;
      this.waypoints = waypoints;
      this.wpIndex = 0;
      this.x = waypoints[0].x;
      this.y = waypoints[0].y;
      this.slowTimer = 0;
      this.slowFactor = 0;
      this.dead = false;
      this.reachedEnd = false;
      this.hitFlash = 0;
      this.walkPhase = Math.random() * Math.PI * 2;
      this.seed = Math.floor(Math.random() * 997);
      this.dir = { x: 1, y: 0 }; // unit pixel-space heading, for the model's yaw
    }
    get effectiveSpeed() { return this.slowTimer > 0 ? this.speed * (1 - this.slowFactor) : this.speed; }
    applySlow(factor, duration) {
      if (factor > this.slowFactor || this.slowTimer <= 0) this.slowFactor = factor;
      this.slowTimer = Math.max(this.slowTimer, duration / 1000);
    }
    takeDamage(dmg) {
      this.hp -= dmg;
      this.hitFlash = 0.14;
      if (this.hp <= 0) this.dead = true;
    }
    update(dt) {
      if (this.slowTimer > 0) { this.slowTimer -= dt; if (this.slowTimer < 0) this.slowTimer = 0; }
      if (this.hitFlash > 0) this.hitFlash -= dt;
      this.walkPhase += dt * 5;
      const target = this.waypoints[this.wpIndex + 1];
      if (!target) { this.reachedEnd = true; return; }
      const dx = target.x - this.x, dy = target.y - this.y;
      const dist = hypot(dx, dy);
      if (dist > 0.5) this.dir = { x: dx / dist, y: dy / dist };
      const step = this.effectiveSpeed * dt;
      if (step >= dist) {
        this.x = target.x; this.y = target.y;
        this.wpIndex++;
        if (this.wpIndex >= this.waypoints.length - 1) this.reachedEnd = true;
      } else {
        this.x += (dx / dist) * step;
        this.y += (dy / dist) * step;
      }
    }
  }

  // ----------------------------------------------------------- Projectile --
  // Handles 'bolt' (homing light shard, Engineer) and 'lob' (arcing rollback, SRE).
  class Projectile {
    constructor(opts) {
      Object.assign(this, opts);
      this.dead = false;
      this.h = 0.6; // height above the deck, board units
      this.elapsed = 0;
      if (this.kind === 'lob') {
        const dist = hypot(this.targetX - this.x, this.targetY - this.y);
        this.duration = Math.max(0.15, dist / this.speed);
        this.startX = this.x; this.startY = this.y;
        this.arcHeight = 0.9 + dist * 0.004; // board units
      }
    }
    update(dt, enemies, particles) {
      if (this.kind === 'lob') {
        this.elapsed += dt;
        const t = Math.min(1, this.elapsed / this.duration);
        this.x = this.startX + (this.targetX - this.startX) * t;
        this.y = this.startY + (this.targetY - this.startY) * t;
        this.h = 0.65 * (1 - t) + 0.15 * t + this.arcHeight * Math.sin(Math.PI * t);
        if (t >= 1) { this.impact(enemies); this.dead = true; }
        return;
      }

      // 'bolt': homes toward live target, fast, fading trail
      let tx, ty;
      if (this.target && !this.target.dead && !this.target.reachedEnd) {
        tx = this.target.x; ty = this.target.y;
        this.lastX = tx; this.lastY = ty;
      } else {
        tx = this.lastX !== undefined ? this.lastX : this.x;
        ty = this.lastY !== undefined ? this.lastY : this.y;
      }
      const dx = tx - this.x, dy = ty - this.y;
      const dist = hypot(dx, dy);
      if (this.startDist === undefined) this.startDist = Math.max(1, dist);
      this.h = 0.28 + 0.34 * Math.min(1, dist / this.startDist);
      const step = this.speed * dt;
      if (step >= dist || dist < 4) { this.impact(enemies); this.dead = true; }
      else { this.x += (dx / dist) * step; this.y += (dy / dist) * step; }
    }
    impact(enemies) {
      const audio = window.Game.Audio;
      const core = window.Game.Core;
      if (this.kind === 'lob') {
        audio.sreImpact();
        core.spawnRing(this.x, this.y, this.splash, this.glow);
        core.spawnParticles(this.x, this.y, this.color, 14, 90);
        core.shake(0.22);
        for (const e of enemies) {
          if (e.dead || e.reachedEnd) continue;
          const d = PATH.dist(e.x, e.y, this.x, this.y);
          if (d <= this.splash) e.takeDamage(this.damage * (d > this.splash * 0.55 ? 0.55 : 1));
        }
      } else {
        audio.engineerImpact();
        core.spawnParticles(this.x, this.y, this.glow, 5, 60);
        if (this.target && !this.target.dead) this.target.takeDamage(this.damage);
      }
    }
  }

  // ----------------------------------------------------------------- Tower --
  // A "Tower" here is a hired teammate. `damage`/`fireRate` getters compose
  // rank multipliers with the EM aura bonus (read live from Core, see below),
  // a run-wide perk multiplier, and — for fireRate only — the Tech Debt tax.
  class Tower {
    constructor(type, col, row, center) {
      const def = CFG.TOWER_TYPES[type];
      this.type = type; this.def = def; this.col = col; this.row = row;
      this.x = center.x; this.y = center.y;
      this.level = 1;
      this.baseRange = def.range; this.baseDamage = def.damage; this.baseFireRate = def.fireRate;
      this.cooldownTimer = 0; this.angle = -Math.PI / 2; this.incomeTimer = 0;
      this.stunTimer = 0;
      // Coffee machine only: coffeeTimer paces its own delivery cycle;
      // coffeeBuffTimer/coffeeDmgMult/coffeeRateMult are what a RECIPIENT
      // tower carries after being handed a coffee (see Core.deliverCoffee).
      this.coffeeTimer = 0;
      this.coffeeBuffTimer = 0; this.coffeeDmgMult = 1; this.coffeeRateMult = 1;
      // Deterministic per-hire look — same desk always gets the same person,
      // but teammates of one role aren't visual clones (see js/models.js).
      this.seed = (col * 7 + row * 13 + type.length * 31) % 997;
      this.fireAnim = 0; // 1 the instant they act, easing to 0 — recoil pose
    }
    get mult() { return CFG.UPGRADE_MULT[this.level]; }
    get rank() { return this.def.ranks[this.level - 1]; }
    get range() { return this.baseRange * this.mult.range; }
    get damage() {
      const core = window.Game.Core;
      // Two independent sources can boost a tower: the CEO's company-wide
      // Distribute Bonuses buff (read live from Core) and this specific
      // tower's own personal coffee buff (its own timer/value, set once by
      // Core.deliverCoffee when it was handed a coffee) — best of both wins.
      // The coffee machine itself never reads .damage/.fireRate in practice
      // (its attack === 'aura' branch in update() returns before either
      // would be used), but it's excluded here too, not just from the
      // effect/marker in useCeoBonuses/view.js's "$" badge — it's equipment,
      // not a teammate Distribute Bonuses could plausibly boost, so the
      // getter itself shouldn't silently disagree if anything ever reads it.
      const ceoMult = (core && this.type !== 'coffee') ? core.auraDmgMultFor() : 1;
      const coffeeMult = this.coffeeBuffTimer > 0 ? this.coffeeDmgMult : 1;
      return this.baseDamage * this.mult.dmg * Math.max(ceoMult, coffeeMult);
    }
    get fireRate() {
      const core = window.Game.Core;
      const ceoMult = (core && this.type !== 'coffee') ? core.auraRateMultFor() : 1;
      const coffeeMult = this.coffeeBuffTimer > 0 ? this.coffeeRateMult : 1;
      return this.baseFireRate * this.mult.rate * Math.min(ceoMult, coffeeMult);
    }
    // The coffee machine's own per-dose strength — read once by
    // Core.deliverCoffee at the moment a coffee is handed out, then
    // snapshotted onto the recipient (coffeeDmgMult/coffeeRateMult above),
    // same cast-time-snapshot pattern the CEO's own abilities use.
    get auraLevelMult() { return CFG.AURA_LEVEL_MULT[this.level]; }
    get auraDmgMultValue() { return 1 + (this.def.auraDmgMult || 0) * this.auraLevelMult; }
    get auraRateMultValue() { return Math.max(0.4, 1 - (this.def.auraRateMult || 0) * this.auraLevelMult); }
    get salary() {
      const core = window.Game.Core;
      const tier = core ? core.waves.tier : 0;
      return Math.round(this.def.salaryBase * CFG.SALARY_MULT[this.level] * (1 + tier * CFG.SALARY_ENDLESS_GROWTH));
    }
    canUpgrade() { return this.level < CFG.MAX_TOWER_LEVEL; }
    upgradeCost() {
      return Math.round(this.def.cost * CFG.UPGRADE_BASE_COST_FACTOR * (this.level + 1));
    }
    upgrade() { if (this.canUpgrade()) this.level++; }

    findTarget(enemies) {
      let best = null, bestProgress = -1;
      for (const e of enemies) {
        if (e.dead || e.reachedEnd) continue;
        const d = PATH.dist(e.x, e.y, this.x, this.y);
        if (d <= this.range && e.wpIndex > bestProgress) { bestProgress = e.wpIndex; best = e; }
      }
      return best;
    }
    findChainTarget(primary, enemies) {
      let best = null, bestDist = this.def.chainRange;
      for (const e of enemies) {
        if (e === primary || e.dead || e.reachedEnd) continue;
        const d = PATH.dist(e.x, e.y, primary.x, primary.y);
        if (d <= bestDist) { bestDist = d; best = e; }
      }
      return best;
    }

    update(dt, enemies, projectiles, effects) {
      // Decrements regardless of what branch this tower takes below (even
      // while stunned) so a personal coffee buff always expires on time.
      if (this.coffeeBuffTimer > 0) {
        this.coffeeBuffTimer -= dt * 1000;
        if (this.coffeeBuffTimer < 0) this.coffeeBuffTimer = 0;
      }
      if (this.fireAnim > 0) this.fireAnim = Math.max(0, this.fireAnim - dt * 4.5);
      if (this.stunTimer > 0) {
        this.stunTimer -= dt * 1000;
        if (this.stunTimer < 0) this.stunTimer = 0;
        return; // firefighting mode: no firing, no income, while stunned
      }
      if (this.def.attack === 'aura') {
        this.coffeeTimer += dt * 1000;
        if (this.coffeeTimer >= this.def.coffeeIntervalMs) {
          this.coffeeTimer -= this.def.coffeeIntervalMs;
          this.fireAnim = 1;
          window.Game.Core.deliverCoffee(this);
        }
        return;
      }

      if (this.def.income) {
        const core = window.Game.Core;
        const interval = this.def.interval * this.mult.rate;
        this.incomeTimer += dt * 1000;
        if (this.incomeTimer >= interval) {
          this.incomeTimer -= interval;
          const amount = Math.round(this.def.income * this.mult.dmg);
          this.fireAnim = 1;
          core.addBudget(amount, this.x, this.y);
          window.Game.Core.emit('coins', { x: this.x, y: this.y, h: 1, n: 3 + this.level });
          effects.push({ type: 'floatText', x: this.x, y: this.y, h: 1.5, life: 1.1, maxLife: 1.1, text: '+' + window.Game.fmt(amount), color: '#5fe37f' });
        }
        return;
      }

      this.cooldownTimer -= dt * 1000;
      const target = this.findTarget(enemies);
      if (target) { this.angle = Math.atan2(target.y - this.y, target.x - this.x); this.aimAt = { x: target.x, y: target.y }; }
      if (!target || this.cooldownTimer > 0) return;
      this.cooldownTimer = this.fireRate;
      this.fireAnim = 1;

      if (this.def.attack === 'lightning') {
        window.Game.Audio.qaShoot();
        target.takeDamage(this.damage);
        target.applySlow(this.def.slow, this.def.slowDuration);
        effects.push({ type: 'lightning', life: 0.16, maxLife: 0.16, from: { x: this.x, y: this.y, h: 1.05 }, to: { x: target.x, y: target.y, h: 0.3 }, color: this.def.core, glow: this.def.glow });
        effects.push({ type: 'flash', life: 0.18, maxLife: 0.18, x: target.x, y: target.y, r: 16, color: this.def.glow });
        const chain = this.findChainTarget(target, enemies);
        if (chain) {
          const dmg = this.damage * this.def.chainFalloff;
          chain.takeDamage(dmg);
          chain.applySlow(this.def.slow * 0.7, this.def.slowDuration * 0.7);
          effects.push({ type: 'lightning', life: 0.16, maxLife: 0.16, from: { x: target.x, y: target.y, h: 0.3 }, to: { x: chain.x, y: chain.y, h: 0.3 }, color: this.def.core, glow: this.def.glow });
          effects.push({ type: 'flash', life: 0.18, maxLife: 0.18, x: chain.x, y: chain.y, r: 12, color: this.def.glow });
        }
        return;
      }

      if (this.def.attack === 'lob') {
        window.Game.Audio.sreShoot();
        const flightTime = hypot(target.x - this.x, target.y - this.y) / this.def.projectileSpeed;
        const dirTarget = target.waypoints[target.wpIndex + 1];
        let px = target.x, py = target.y;
        if (dirTarget) {
          const dx = dirTarget.x - target.x, dy = dirTarget.y - target.y;
          const d = hypot(dx, dy) || 1;
          px += (dx / d) * target.effectiveSpeed * flightTime;
          py += (dy / d) * target.effectiveSpeed * flightTime;
        }
        projectiles.push(new Projectile({
          kind: 'lob', x: this.x, y: this.y, targetX: px, targetY: py,
          speed: this.def.projectileSpeed, damage: this.damage, splash: this.def.splash,
          color: this.def.color, glow: this.def.glow
        }));
        return;
      }

      window.Game.Audio.engineerShoot();
      projectiles.push(new Projectile({
        kind: 'bolt', x: this.x, y: this.y, target, level: this.level,
        speed: this.def.projectileSpeed, damage: this.damage,
        color: this.def.color, glow: this.def.glow
      }));
    }
  }

  window.Game.Entities = { Enemy, Projectile, Tower };
})();
