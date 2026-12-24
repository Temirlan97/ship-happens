// The referee. Loads the very same game files the browser runs and plays a
// logged run back, so the leaderboard shows what the player's actions really
// lead to under the real rules, whatever their browser says happened.
import './simEnv.js';
import '../../../v1/js/config.js';
import '../../../v1/js/path.js';
import '../../../v1/js/entities.js';
import '../../../v1/js/waves.js';
import '../../../v1/js/replay.js';
import '../../../v1/js/game.js';

// The other game's referee runs in this same Worker with its own `window`.
// Game code looks things up on it as it runs, so replay() puts ours back first.
const page = globalThis.window;
const { Core, Replay, Config, Waves } = page.Game;
page.Game.fmt = () => ''; // only ever feeds on-screen text, and is slow
Core.spawnParticles = () => {};
Object.keys(Config.TOWER_TYPES).forEach((t) => (Core.cardCooldowns[t] = 0));
Core.state = 'playing';
const FRESH = JSON.stringify(Replay.freeze(Core));

export const SIM_VERSION = Config.SIM_VERSION;

// Advances a replay by about `budget` units of work and returns
//   { done: false, state }                                  call again with state
//   { done: false, caughtUp: true, state }                  no more log to play yet
//   { done: true, ok: true, sprint, money, stats, reason }  the real result
//   { done: true, ok: false, why }                          not a real run
// Synchronous on purpose: Core is one shared object, so nothing may interleave.
export function replay({ seed, log, ticks, state = null, budget = Infinity }) {
  globalThis.window = page;
  const saved = state || { ...JSON.parse(FRESH), next: 0 };
  Core.waves = new Waves.WaveManager();
  Core.effects = []; Core.particles = []; Core.selectedTower = null; Core.pendingHireDesk = null;
  Core.log = null; // don't record while replaying
  Replay.thaw(Core, saved);
  if (!state) Core.rngState = seed | 0;
  let i = saved.next, work = 0;
  const fail = (why) => ({ done: true, ok: false, why });

  for (;;) {
    while (i < log.length && log[i] === Core.tick && Core.state !== 'gameover') {
      if (!Replay.apply(Core, log[i + 1])) return fail('impossible_action');
      i += 2;
    }
    if (Core.state === 'gameover') {
      return {
        done: true, ok: true, sprint: Math.max(1, Core.waves.displayWaveNumber), money: Math.round(Core.budget),
        stats: Core.stats, reason: Core.gameOverReason, ticks: Core.tick
      };
    }
    if (Core.tick >= ticks) return { done: false, caughtUp: true, state: { ...Replay.freeze(Core), next: i } };
    if (Core.state !== 'playing') return fail('offer_unanswered');
    if (work >= budget) return { done: false, state: { ...Replay.freeze(Core), next: i } };
    Core.step();
    work += 4 + Core.towers.length + Core.enemies.length * (1 + Core.towers.length / 4);
  }
}
