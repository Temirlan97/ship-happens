// A simple scripted player: plays a full run through the real Core and
// returns what a browser would have logged.
import { replay } from '../../../functions/v1/_shared/sim.js';

export function playRun(seed, { desks = 5, level = 2, cheat = null } = {}) {
  const { Core, Config } = globalThis.window.Game;
  replay({ seed, log: [], ticks: 0 }); // resets Core
  Core.log = []; Core.rngState = seed;
  const plan = ['engineer', 'pm', 'engineer', 'sre', 'pm', 'qa', 'engineer', 'sre'];
  while (Core.state !== 'gameover') {
    if (Core.state === 'paused') Core.declineAcquisition();
    if (cheat) cheat(Core);
    if (Core.tick === 900 || Core.tick === 1800) Core.cycleSpeed();
    if (Core.tick % 30 === 0) {
      const n = Core.towers.length, pay = Core.projectedPayroll;
      if (n < desks) {
        const spot = Config.DESK_POSITIONS.find((d) => !Core.towerAt(d.col, d.row));
        const card = Core.getCardState(plan[n % 8]);
        if (card.affordable && !card.locked && Core.budget - card.cost > pay * 1.2 + 1500) Core.hireAt(spot.col, spot.row, plan[n % 8]);
      } else {
        const t = Core.towers[(Core.tick / 30) % n];
        if (t.level < level && Core.budget - t.upgradeCost() > pay * 1.5) { Core.selectedTower = t; Core.upgradeSelected(); Core.selectedTower = null; }
      }
      if (Core.enemies.length > 4) { Core.useCeoAllHands(); Core.useCeoFixBugs(); Core.useCeoBonuses(); }
      if (Core.tick % 1200 === 0) Core.requestNextWave();
      if (Core.waves.waveIndex > 24 && n) { Core.selectedTower = Core.towers[0]; Core.fireSelectedTower(); } // keeps tests short
    }
    Core.step();
  }
  return { seed, log: Core.log.slice(), ticks: Core.tick, sprint: Core.waves.displayWaveNumber, money: Core.budget, stats: { ...Core.stats } };
}
