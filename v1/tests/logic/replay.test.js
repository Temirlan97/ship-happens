// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { replay, SIM_VERSION } from '../../../functions/v1/_shared/sim.js';
import { playRun } from '../helpers/playRun.js';
import { createHash } from 'node:crypto';

const { Core, Config, Replay } = globalThis.window.Game;
const sliced = (run, budget) => {
  let state = null, r, slices = 0;
  do { r = replay({ ...run, state, budget }); state = r.done ? null : JSON.parse(JSON.stringify(r.state)); slices++; } while (!r.done && !r.caughtUp);
  return { ...r, slices };
};

describe('replaying a run', () => {
  it.each([[11, 5, 2], [-12, 8, 4], [13, 3, 1]])('reaches exactly the result the player saw (seed %d)', (seed, desks, level) => {
    const run = playRun(seed, { desks, level });
    expect(replay(run)).toMatchObject({ ok: true, sprint: run.sprint, money: run.money, ticks: run.ticks });
  });

  it('gives the same answer in one go or frozen and thawed in small slices', () => {
    const run = playRun(21, { desks: 8, level: 3 }), r = sliced(run, 1500);
    expect(r.slices).toBeGreaterThan(50);
    expect(r).toMatchObject({ ok: true, sprint: run.sprint, money: run.money, ticks: run.ticks });
  });

  // If this fails, the rules changed: runs in progress in players' browsers no
  // longer match the server. Bump Config.SIM_VERSION and update both values.
  it('has the rules that belong to this SIM_VERSION', () => {
    const run = playRun(31, { desks: 8, level: 3 });
    const print = createHash('sha256').update(JSON.stringify([run.log, run.ticks, run.sprint, run.money])).digest('hex').slice(0, 12);
    expect({ version: SIM_VERSION, print }).toMatchInlineSnapshot(`
      {
        "print": "1402ecc9d2fb",
        "version": 1,
      }
    `);
  });

  it('replays speed changes, and only speeds the button offers', () => {
    const run = playRun(5);
    expect(run.log.filter((c, i) => i % 2 && c > 5 && c < 10)).toEqual([7, 8]);
    for (const code of [5 + 5, 5 + 60]) expect(replay({ seed: 1, log: [5, code], ticks: 1e5 })).toMatchObject({ why: 'impossible_action' });
  });

  it('steps 60 times a second, which the time check in runLog.js relies on', () => {
    expect(Config.STEP).toBe(1 / 60);
  });
});

describe('cheated runs', () => {
  it('conjured money buys nothing: the replay ends where an honest company would', () => {
    const run = playRun(41, { desks: 12, level: 4, cheat: (c) => { if (c.tick === 60) c.budget += 5e6; } });
    const r = replay(run);
    expect(r.ok && r.sprint >= run.sprint).toBe(false);
  });
  it('invincible teammates do not carry over', () => {
    const run = playRun(42, { cheat: (c) => { if (c.waves.waveIndex < 24) c.enemies.forEach((e) => { e.hp = Math.min(e.hp, 1); }); } });
    const r = replay(run);
    expect(r.ok && r.sprint >= run.sprint).toBe(false);
  });
  it('rejects a run cut off before it ended', () => {
    const run = playRun(43);
    expect(replay({ ...run, ticks: run.ticks - 1 })).toMatchObject({ caughtUp: true });
  });
  it.each([
    ['selling with no offer open', Replay.ACCEPT], ['declining nothing', Replay.DECLINE],
    ['upgrading an empty desk', 100], ['firing nobody', 200], ['a desk that does not exist', 1000 + 13 * 10],
    ['a role that does not exist', 1007], ['a coffee machine at a desk', 1004], ['an engineer on the coffee spot', 1120],
    ['an unknown action', 50], ['a huge code', 9999]
  ])('rejects %s', (_, code) => {
    expect(replay({ seed: 1, log: [5, code], ticks: 1e5 })).toEqual({ done: true, ok: false, why: 'impossible_action' });
  });
  it('an offer must be answered', () => {
    const run = playRun(44);
    const state = { ...replay({ ...run, budget: 100 }).state };
    state.core = state.core.slice(); state.core[2] = 4e6; // state, speed, budget, tick, ...
    expect(replay({ ...run, state })).toMatchObject({ why: 'offer_unanswered' });
    state.next = 0;
    const tick = state.core[3] + 1;
    expect(replay({ seed: 1, log: [tick, Replay.ACCEPT], ticks: 1e6, state })).toMatchObject({ ok: true, reason: 'acquired' });
    expect(replay({ seed: 1, log: [tick, Replay.DECLINE], ticks: tick + 9, state })).toMatchObject({ caughtUp: true });
  });
  it('hiring outside the desks is not something a log can say', () => {
    expect(Replay.hire(3, 3, 'engineer')).toBe(-1);
    expect(Replay.hire(2, 0, 'constructor')).toBe(-1);
    expect(Replay.upgrade({ col: 3, row: 3 })).toBe(-1);
    expect(Core.log).toBe(null);
  });
});
