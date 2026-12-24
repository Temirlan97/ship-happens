import { describe, it, expect, beforeEach } from 'vitest';
import { loadGame } from '../helpers/loadGame.js';

let Camera, PATH;

beforeEach(() => {
  const Game = loadGame();
  Camera = Game.Camera; PATH = Game.Path;
  PATH.relayout(1600, 1000);
  Camera.init(1600, 1000);
});

const SIZES = [[1600, 1000], [900, 900], [390, 844], [844, 390]];

describe('Camera.init', () => {
  it.each(SIZES)('shows every cell of the board at %i x %i', (w, h) => {
    Camera.init(w, h);
    expect(Camera.zoom).toBe(1);
    for (const [c, r] of [[0, 0], [15, 0], [0, 9], [15, 9]]) {
      const p = PATH.cellCenter(c, r), s = Camera.worldToScreen(p.x, p.y);
      expect(s.x).toBeGreaterThan(0); expect(s.x).toBeLessThan(w);
      expect(s.y).toBeGreaterThan(0); expect(s.y).toBeLessThan(h);
    }
  });
});

describe('Camera.worldToScreen / screenToWorld', () => {
  it('are inverses on the deck across zoom, pan and orbit', () => {
    const check = () => {
      for (const [x, y] of [[800, 500], [400, 420], [1100, 700]]) {
        const s = Camera.worldToScreen(x, y), w = Camera.screenToWorld(s.x, s.y);
        expect(w.x).toBeCloseTo(x, 5); expect(w.y).toBeCloseTo(y, 5);
      }
    };
    check();
    Camera.zoomAround(2, 500, 500); check();
    Camera.panBy(80, -40); check();
    Camera.rotateBy(0.6, -0.1); check();
  });

  it('puts taller things higher on screen', () => {
    expect(Camera.worldToScreen(800, 500, 1).y).toBeLessThan(Camera.worldToScreen(800, 500).y);
  });

  it('viewProj agrees with project', () => {
    const b = Camera.basis(), m = Camera.viewProj(b, 0.5, 400), s = Camera.project(2, 1, -3, b);
    const v = [2, 1, -3, 1], row = (i) => v.reduce((t, q, k) => t + q * m[k * 4 + i], 0);
    expect((row(0) / row(3) + 1) / 2 * 1600).toBeCloseTo(s.x, 1);
    expect((1 - row(1) / row(3)) / 2 * 1000).toBeCloseTo(s.y, 1);
  });
});

describe('Camera.zoomAround', () => {
  it('keeps the point under the cursor fixed', () => {
    const before = Camera.screenToWorld(850, 520);
    Camera.zoomAround(1.8, 850, 520);
    const after = Camera.screenToWorld(850, 520);
    expect(after.x).toBeCloseTo(before.x, 4); expect(after.y).toBeCloseTo(before.y, 4);
  });

  it('never goes past its limits', () => {
    Camera.zoomAround(1000, 800, 500);
    const max = Camera.zoom;
    expect(max).toBeGreaterThan(3);
    Camera.zoomAround(1000, 800, 500);
    expect(Camera.zoom).toBe(max);
    Camera.zoomAround(0.0001, 800, 500);
    expect(Camera.zoom).toBe(1);
  });
});

describe('Camera.panBy / rotateBy limits', () => {
  it('cannot pan while the whole ship is in view', () => {
    const { tx, tz } = Camera;
    Camera.panBy(500, 500);
    expect(Camera.tx).toBe(tx); expect(Camera.tz).toBe(tz);
  });

  it('cannot lose the ship when zoomed in', () => {
    Camera.zoomAround(4, 800, 500);
    for (let i = 0; i < 50; i++) Camera.panBy(-900, -900);
    expect(Math.abs(Camera.tx - Camera.home.tx)).toBeLessThanOrEqual(12);
    expect(Math.abs(Camera.tz - Camera.home.tz)).toBeLessThanOrEqual(7);
  });

  it('cannot tip below the horizon or over the top', () => {
    Camera.rotateBy(0, -10); expect(Camera.pitch).toBeGreaterThan(0.3);
    Camera.rotateBy(0, 10); expect(Camera.pitch).toBeLessThan(Math.PI / 2);
  });
});

describe('Camera.onResize', () => {
  it("keeps the player's own zoom", () => {
    Camera.zoomAround(2, 800, 500);
    Camera.onResize(1600, 940);
    expect(Camera.zoom).toBeCloseTo(2, 6);
  });

  it('stays fully zoomed out if it was', () => {
    Camera.onResize(390, 844);
    expect(Camera.zoom).toBeCloseTo(1, 6);
  });
});

describe('resizing while the title shot is showing', () => {
  it.each([1, 0.5])('still frames the ship correctly (cine %d)', (cine) => {
    Camera.init(1400, 800);
    Camera.cinePose = { ...Camera.pose(), dist: 35, yaw: 0.86, pitch: 0.16, shiftX: 0.34 };
    Camera.cine = cine;
    Camera.onResize(2000, 1106);
    expect(Camera.cine).toBe(cine);
    const { tx, tz, dist } = Camera;
    Camera.cine = 0;
    Camera.init(2000, 1106);
    expect(tx).toBeCloseTo(Camera.tx, 6); expect(tz).toBeCloseTo(Camera.tz, 6); expect(dist).toBeCloseTo(Camera.dist, 6);
  });
});

describe('Camera.pose', () => {
  it('blends toward the cinematic pose', () => {
    Camera.cinePose = { ...Camera.pose(), dist: Camera.dist + 10 };
    Camera.cine = 0.5;
    expect(Camera.pose().dist).toBeCloseTo(Camera.dist + 5, 9);
  });
});
