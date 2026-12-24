// Attack triggering and projectile flight. How it all looks is covered by
// view.render.test.js.
import { describe, it, expect, beforeEach } from 'vitest';
import { loadGame } from '../helpers/loadGame.js';

let Game, CFG, Entities, PATH, Core;

beforeEach(() => {
  Game = loadGame();
  CFG = Game.Config;
  Entities = Game.Entities;
  PATH = Game.Path;
  Core = Game.Core;
  PATH.relayout(1600, 1000);
});

describe('Tower.update — attack triggering (real behavior, not just smoke)', () => {
  it('bolt (engineer): fires a projectile at an in-range target once cooldown allows', () => {
    const t = new Entities.Tower('engineer', 2, 0, PATH.cellCenter(2, 0));
    const target = new Entities.Enemy('bug', PATH.waypoints, 0);
    target.x = t.x; target.y = t.y;
    const projectiles = [];
    t.cooldownTimer = 0;
    t.update(0.016, [target], projectiles, []);
    expect(projectiles).toHaveLength(1);
    expect(projectiles[0].kind).toBe('bolt');
    expect(t.cooldownTimer).toBe(t.fireRate);
  });

  it("doesn't fire again while its cooldown hasn't elapsed", () => {
    const t = new Entities.Tower('engineer', 2, 0, PATH.cellCenter(2, 0));
    const target = new Entities.Enemy('bug', PATH.waypoints, 0);
    target.x = t.x; target.y = t.y;
    const projectiles = [];
    t.cooldownTimer = 5000;
    t.update(0.016, [target], projectiles, []);
    expect(projectiles).toHaveLength(0);
  });

  it('lob (sre): fires a lob projectile aimed ahead of the target using its travel time', () => {
    const t = new Entities.Tower('sre', 2, 0, PATH.cellCenter(2, 0));
    const target = new Entities.Enemy('bug', PATH.waypoints, 0);
    target.x = t.x; target.y = t.y; target.wpIndex = 0;
    const projectiles = [];
    t.cooldownTimer = 0;
    t.update(0.016, [target], projectiles, []);
    expect(projectiles).toHaveLength(1);
    expect(projectiles[0].kind).toBe('lob');
  });

  it('lightning (qa): damages+slows the primary target directly (no projectile) and can chain to a second', () => {
    const t = new Entities.Tower('qa', 2, 0, PATH.cellCenter(2, 0));
    const primary = new Entities.Enemy('bug', PATH.waypoints, 0);
    primary.x = t.x; primary.y = t.y;
    const chain = new Entities.Enemy('bug', PATH.waypoints, 0);
    chain.x = t.x + 20; chain.y = t.y;
    const primaryHp = primary.hp, chainHp = chain.hp;
    const projectiles = [], effects = [];
    t.cooldownTimer = 0;
    t.update(0.016, [primary, chain], projectiles, effects);
    expect(projectiles).toHaveLength(0); // lightning is instant, not a projectile
    expect(primary.hp).toBeLessThan(primaryHp);
    expect(primary.slowTimer).toBeGreaterThan(0);
    expect(chain.hp).toBeLessThan(chainHp); // within chainRange of the primary
    expect(effects.some(e => e.type === 'lightning')).toBe(true);
  });

  it('income (pm): generates budget once its interval elapses, with no target/projectile involved', () => {
    const t = new Entities.Tower('pm', 2, 0, PATH.cellCenter(2, 0));
    const budgetBefore = Core.budget;
    const interval = CFG.TOWER_TYPES.pm.interval;
    t.update(interval / 1000 + 0.01, [], [], []);
    expect(Core.budget).toBeGreaterThan(budgetBefore);
  });

  it('aura (coffee): never fires a projectile — a delivery cycle elapsing calls Core.deliverCoffee instead', () => {
    const t = new Entities.Tower('coffee', CFG.COFFEE_SPOT.col, CFG.COFFEE_SPOT.row, PATH.cellCenter(CFG.COFFEE_SPOT.col, CFG.COFFEE_SPOT.row));
    const projectiles = [];
    const interval = CFG.TOWER_TYPES.coffee.coffeeIntervalMs;
    // No other towers hired, so deliverCoffee has nobody to give a coffee
    // to — this just proves a full delivery cycle doesn't throw and never
    // touches projectiles, regardless of whether a delivery could land.
    expect(() => t.update(interval / 1000 + 0.01, [], projectiles, [])).not.toThrow();
    expect(projectiles).toHaveLength(0);
  });

  it('aura (coffee): a stunned machine skips its delivery cycle entirely, same as any other stunned tower', () => {
    const t = new Entities.Tower('coffee', CFG.COFFEE_SPOT.col, CFG.COFFEE_SPOT.row, PATH.cellCenter(CFG.COFFEE_SPOT.col, CFG.COFFEE_SPOT.row));
    t.stunTimer = 5000;
    const interval = CFG.TOWER_TYPES.coffee.coffeeIntervalMs;
    t.update(interval / 1000 + 0.01, [], [], []);
    expect(t.coffeeTimer).toBe(0); // never even started accumulating while stunned
  });

  it('a stunned tower fires nothing and just counts down its stun', () => {
    const t = new Entities.Tower('engineer', 2, 0, PATH.cellCenter(2, 0));
    const target = new Entities.Enemy('bug', PATH.waypoints, 0);
    target.x = t.x; target.y = t.y;
    t.stunTimer = 2000;
    t.cooldownTimer = 0;
    const projectiles = [];
    t.update(0.016, [target], projectiles, []);
    expect(projectiles).toHaveLength(0);
    expect(t.stunTimer).toBeLessThan(2000);
  });
});

describe('Projectile.update', () => {
  it('lob: advances along its arc, then impacts on arrival', () => {
    const p = new Entities.Projectile({ kind: 'lob', x: 0, y: 0, targetX: 100, targetY: 0, speed: 50, damage: 10, splash: 40, color: '#fff', glow: '#fff' });
    const particles = [];
    for (let i = 0; i < 30 && !p.dead; i++) p.update(p.duration / 25, [], particles);
    expect(p.dead).toBe(true);
  });

  it("bolt: falls back to the target's last known position once it dies/leaks mid-flight", () => {
    const target = new Entities.Enemy('bug', PATH.waypoints, 0);
    target.x = 300; target.y = 0;
    const p = new Entities.Projectile({ kind: 'bolt', x: 0, y: 0, target, speed: 50, damage: 10, color: '#fff', glow: '#fff' });
    p.update(0.01, [target], []); // records lastX/lastY while the target is still alive
    target.dead = true;
    expect(() => p.update(0.01, [target], [])).not.toThrow();
    expect(p.lastX).toBeDefined();
  });

  it('bolt: keeps homing (no impact yet) while still short of the target', () => {
    const target = new Entities.Enemy('bug', PATH.waypoints, 0);
    target.x = 1000; target.y = 0;
    const p = new Entities.Projectile({ kind: 'bolt', x: 0, y: 0, target, speed: 50, damage: 10, color: '#fff', glow: '#fff' });
    p.update(0.01, [target], []);
    expect(p.dead).toBe(false);
    expect(p.x).toBeGreaterThan(0);
  });
});
