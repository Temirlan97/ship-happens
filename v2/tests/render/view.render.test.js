// Runs the whole 3D scene code against a fake renderer: every role, enemy,
// sky, effect and portrait has to build without throwing or producing a NaN.
import { describe, it, expect, beforeEach } from 'vitest';
import { loadGame } from '../helpers/loadGame.js';
import { attachFakeRenderer } from '../helpers/fakeRenderer.js';

let Game, CFG, Core, View, log;

beforeEach(() => {
  Game = loadGame();
  ({ Config: CFG, Core, View } = Game);
  Game.Path.relayout(1600, 1000);
  Game.Camera.init(1600, 1000);
  log = attachFakeRenderer(Game);
  Core.state = 'playing';
  Core.budget = 5e5;
});

const frames = (n) => { for (let i = 0; i < n; i++) { Core.gameTime += 0.016; Core.render(); } };
const soundFrame = () => {
  const f = log.frames.at(-1);
  expect([...f.viewProj].every(Number.isFinite)).toBe(true);
  expect(f.eye.every(Number.isFinite)).toBe(true);
};
function hireEveryone(level) {
  ['engineer', 'sre', 'qa', 'pm'].forEach((type, i) => {
    Core.cardCooldowns[type] = 0;
    Core.hireAt(CFG.DESK_POSITIONS[i].col, CFG.DESK_POSITIONS[i].row, type);
  });
  Core.hireAt(CFG.COFFEE_SPOT.col, CFG.COFFEE_SPOT.row, 'coffee');
  Core.towers.forEach((t) => { t.level = level; });
}

describe('View', () => {
  it('builds the ship once and draws the title scene', () => {
    Core.state = 'start';
    frames(3);
    expect(log.statics).toBeGreaterThan(0);
    soundFrame();
  });

  it.each([1, 2, 3, 4])('draws a full crew at level %i, idle, firing and on fire', (level) => {
    hireEveryone(level);
    expect(Core.towers).toHaveLength(5);
    frames(1);
    Core.towers.forEach((t) => { t.fireAnim = 1; t.aimAt = { x: 700, y: 400 }; t.coffeeBuffTimer = 900; });
    Core.selectedTower = Core.towers[0];
    frames(1);
    Core.towers.forEach((t) => { t.stunTimer = 900; });
    Core.useCeoBonuses(); Core.useCeoFixBugs(); Core.useCeoAllHands();
    frames(2); soundFrame();
  });

  it.each(['bug', 'competitor', 'incident'])('draws a %s healthy, hurt and slowed', (type) => {
    const e = new Game.Entities.Enemy(type, Game.Path.waypoints, 0);
    Core.enemies.push(e);
    frames(1);
    e.takeDamage(1); e.applySlow(0.4, 1000);
    frames(1); soundFrame();
  });

  it.each([-1, 0, 3, 5, 7, 9, 14])('draws the sky for sprint index %i', (i) => {
    Core.waves.waveIndex = i;
    frames(30); soundFrame();
  });

  it('draws projectiles in flight', () => {
    const { Enemy, Projectile } = Game.Entities;
    const target = new Enemy('bug', Game.Path.waypoints, 0);
    Core.projectiles.push(
      new Projectile({ kind: 'lob', x: 500, y: 400, targetX: 700, targetY: 450, speed: 200, damage: 1, splash: 40, color: '#fff', glow: '#fff' }),
      new Projectile({ kind: 'bolt', x: 500, y: 400, target, speed: 200, damage: 1, color: '#fff', glow: '#fff' }));
    Core.projectiles.forEach((p) => p.update(0.05, [target], Core.particles));
    frames(1); soundFrame();
  });

  it('sinks the ship on bankruptcy and celebrates a sale', () => {
    hireEveryone(2); frames(1);
    const before = log.frames.at(-1).seaLevel;
    Core.gameOverReason = 'bankrupt'; Core.state = 'gameover';
    frames(5);
    expect(log.frames.at(-1).seaLevel).toBeGreaterThanOrEqual(before);
    Core.gameOverReason = 'acquired';
    frames(5); soundFrame();
  });

  it('draws a portrait for every picture the UI asks for, and caches it', () => {
    const keys = [...document.querySelectorAll('[data-shot]')].map((n) => n.dataset.shot);
    for (const r of ['engineer', 'sre', 'qa', 'pm', 'coffee']) for (let l = 1; l <= 4; l++) keys.push(r + '_' + l);
    for (let s = 0; s < 6; s++) keys.push('ceo_male_' + s, 'ceo_female_' + s);
    const unique = new Set(keys);
    unique.forEach((k) => expect(View.icon(k).dataset.key).toBe(k));
    expect(log.portraits).toBe(unique.size);
    View.icon('engineer_1');
    expect(log.portraits).toBe(unique.size);
  });

  it('plays through several real sprints, drawing every frame', () => {
    hireEveryone(1);
    let seen = 0;
    for (let i = 0; i < 4500 && Core.state === 'playing'; i++) {
      Core.update(1 / 30);
      if (i % 6 === 0) Core.render();
      if (i === 600) Core.useCeoAllHands();
      if (i === 900) { Core.selectedTower = Core.towers[0]; Core.budget = 5e5; Core.upgradeSelected(); }
      seen = Math.max(seen, Core.enemies.length);
    }
    expect(seen).toBeGreaterThan(0);
    expect(Core.stats.kills).toBeGreaterThan(0);
    expect(Core.waves.waveIndex).toBeGreaterThan(1);
    soundFrame();
  });

  it('reacts to leaks, funding, blasts and resizes', () => {
    const e = new Game.Entities.Enemy('incident', Game.Path.waypoints, 0);
    Core.emit('leak', e); Core.emit('kill', e); Core.emit('funding', { amount: 1 });
    Core.emit('boom', { x: 500, y: 400, radius: 60, color: '#fff' }); Core.emit('resize');
    frames(30); soundFrame();
  });

  it('starts nothing when WebGL is missing', () => {
    Game.GL.create = () => null;
    expect(View.init()).toBe(false);
    expect(() => Core.render()).not.toThrow();
  });
});

describe('music', () => {
  it('starts once on the first gesture', () => {
    expect(() => { Game.Audio.startMusic(); Game.Audio.startMusic(); Game.Audio.thunder(); Game.Audio.setMuted(true); }).not.toThrow();
  });
});
