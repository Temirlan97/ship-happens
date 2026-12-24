// @vitest-environment node
// Both games are judged inside one Cloudflare Worker. Each must keep judging by
// its own rules, however their work interleaves.
import { it, expect } from 'vitest';
import * as v1 from '../functions/v1/_shared/sim.js';
import * as v2 from '../functions/v2/_shared/sim.js';

const hire = (desk, role) => 1000 + desk * 10 + role;
const log = [5, hire(0, 0), 200, hire(1, 3), 700, hire(2, 0), 1500, 100, 2600, 0, 5000, 101];
const run = { seed: 7, log, ticks: 2e5 };
const sliced = function* (sim) {
  let state = null, r;
  do { r = sim.replay({ ...run, state, budget: 3000 }); state = r.state && JSON.parse(JSON.stringify(r.state)); yield r; } while (!r.done);
};

it('gives each game its own result, alone or taking turns', () => {
  const a = v1.replay(run), b = v2.replay(run);
  expect([a.ok, b.ok]).toEqual([true, true]);
  expect([a.ticks, a.sprint, a.money]).not.toEqual([b.ticks, b.sprint, b.money]);
  const one = sliced(v1), two = sliced(v2);
  let x, y, slices = 0;
  while (!x?.done || !y?.done) { if (!x?.done) x = one.next().value; if (!y?.done) y = two.next().value; slices++; }
  expect(slices).toBeGreaterThan(5);
  expect([x.ticks, x.sprint, x.money, x.stats.kills]).toEqual([a.ticks, a.sprint, a.money, a.stats.kills]);
  expect([y.ticks, y.sprint, y.money, y.stats.kills]).toEqual([b.ticks, b.sprint, b.money, b.stats.kills]);
});
