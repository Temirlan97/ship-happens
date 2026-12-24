import { describe, it, expect, beforeEach } from 'vitest';
import { loadGame } from '../helpers/loadGame.js';

let PATH;

beforeEach(() => {
  const Game = loadGame(['config.js', 'path.js']);
  PATH = Game.Path;
  PATH.init(1600, 1000);
});

describe('PATH.cellCenter / screenToCell', () => {
  it('round-trips every playable cell exactly', () => {
    for (let col = 0; col < 16; col++) {
      for (let row = 0; row < 10; row++) {
        const c = PATH.cellCenter(col, row);
        expect(PATH.screenToCell(c.x, c.y)).toEqual({ col, row });
      }
    }
  });

  it('moves diagonally down-right on screen as col increases (isometric x/y both grow)', () => {
    const a = PATH.cellCenter(3, 3);
    const b = PATH.cellCenter(4, 3);
    expect(b.x).toBeGreaterThan(a.x);
    expect(b.y).toBeGreaterThan(a.y);
  });
});

describe('PATH.isBuildable', () => {
  it('is false for cells on the enemy path', () => {
    expect(PATH.isBuildable(5, 1)).toBe(false); // top horizontal run
    expect(PATH.isBuildable(13, 3)).toBe(false); // right vertical run
  });

  it('is true for a plain off-path cell', () => {
    expect(PATH.isBuildable(0, 0)).toBe(true);
  });

  it('is false outside the board bounds', () => {
    expect(PATH.isBuildable(-1, 0)).toBe(false);
    expect(PATH.isBuildable(0, -1)).toBe(false);
    expect(PATH.isBuildable(16, 0)).toBe(false);
    expect(PATH.isBuildable(0, 10)).toBe(false);
  });
});

describe('board units and deck distances', () => {
  it('reports the pixel space it was laid out in', () => {
    expect([PATH.BOARD_W, PATH.BOARD_H]).toEqual([1600, 1000]);
    expect(PATH.ceoAnchor.x).toBeLessThan(PATH.waypoints.at(-1).x);
  });

  it('toBoard and fromBoard are inverses, one unit per cell', () => {
    const a = PATH.cellCenter(3, 3), b = PATH.cellCenter(4, 3);
    expect(PATH.toBoard(b.x, b.y).x - PATH.toBoard(a.x, a.y).x).toBeCloseTo(1, 9);
    const g = PATH.toBoard(a.x + 7, a.y - 5), p = PATH.fromBoard(g.x, g.z);
    expect(p.x).toBeCloseTo(a.x + 7, 9);
    expect(p.y).toBeCloseTo(a.y - 5, 9);
  });

  it('measures the same distance for one cell along either axis', () => {
    const o = PATH.cellCenter(5, 5), c = PATH.cellCenter(6, 5), r = PATH.cellCenter(5, 6);
    expect(PATH.dist(o.x, o.y, c.x, c.y)).toBeCloseTo(PATH.CELL_PX, 9);
    expect(PATH.dist(o.x, o.y, r.x, r.y)).toBeCloseTo(PATH.CELL_PX, 9);
  });
});

describe('PATH.relayout', () => {
  it('keeps the same waypoints array reference across relayouts (Enemy instances hold this reference)', () => {
    const ref = PATH.waypoints;
    PATH.relayout(1200, 800);
    expect(PATH.waypoints).toBe(ref);
  });

  it('always produces exactly 6 waypoints: Backlog, 3 turns, and the Product', () => {
    PATH.relayout(1200, 800);
    expect(PATH.waypoints).toHaveLength(6);
  });

  it('recenters waypoint positions when the viewport size changes', () => {
    PATH.relayout(1600, 1000);
    const before = { x: PATH.waypoints[0].x, y: PATH.waypoints[0].y };
    PATH.relayout(800, 500);
    const after = { x: PATH.waypoints[0].x, y: PATH.waypoints[0].y };
    expect(after).not.toEqual(before);
  });

  it('the first waypoint is the Backlog spawn cell and the last is the Product cell', () => {
    const first = PATH.cellCenter(0, 1);
    const last = PATH.cellCenter(15, 8);
    expect(PATH.waypoints[0]).toEqual(first);
    expect(PATH.waypoints.at(-1)).toEqual(last);
  });
});
