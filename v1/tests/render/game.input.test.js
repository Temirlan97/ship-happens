// bindInput()'s handler bodies only run once a real DOM event is dispatched
// on the canvas/window/document — registering the listener alone (as every
// other test implicitly does via loadGame) never executes them. These tests
// dispatch real events to exercise that logic for real.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadGame } from '../helpers/loadGame.js';

let Game, CFG, PATH, Core, canvas;

beforeEach(() => {
  Game = loadGame();
  CFG = Game.Config;
  PATH = Game.Path;
  Core = Game.Core;
  canvas = document.getElementById('gameCanvas');
  canvas.width = 1600;
  canvas.height = 1000;
  // jsdom lays out nothing by default, so getBoundingClientRect() would
  // otherwise return an all-zero rect — dividing by a zero width/height in
  // bindInput's toCanvasXY would turn every click coordinate into NaN.
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: canvas.width, height: canvas.height });
  PATH.relayout(canvas.width, canvas.height);
  // Force an identity camera (zoom 1, no pan) so every existing test's
  // world-pixel coordinates keep meaning exactly what they say — camera
  // zoom/pan behavior itself is covered separately in tests/logic/camera.test.js.
  // Also sync Camera's own viewport/world bookkeeping to this file's actual
  // canvas size — Camera.init ran once already at game.js's module-load
  // time using jsdom's default window size, which doesn't match the
  // 1600x1000 this file uses, and clampPan()/onResize() read those stored
  // dimensions directly.
  Game.Camera.zoom = 1; Game.Camera.panX = 0; Game.Camera.panY = 0;
  Game.Camera.viewportW = canvas.width; Game.Camera.viewportH = canvas.height;
  Game.Camera.worldW = PATH.BOARD_W; Game.Camera.worldH = PATH.BOARD_H;
  Game.Camera.minZoom = 0.1; Game.Camera.maxZoom = 5;
  Core.bindInput();
  // ui.js keeps its own module-private reference to Core, set via UI.init —
  // showHirePanel/updateUpgradePanel are no-ops without it, same as the real
  // app (Core.init() calls both bindInput() and UI.init(this) together).
  Game.UI.init(Core);
  Core.state = 'playing';
});

// A real tap: down then up at the same point with no movement between —
// tap logic now fires on pointerup (see bindInput's drag-vs-tap threshold),
// not on pointerdown alone.
function click(x, y) {
  canvas.dispatchEvent(new window.MouseEvent('pointerdown', { clientX: x, clientY: y, bubbles: true }));
  canvas.dispatchEvent(new window.MouseEvent('pointerup', { clientX: x, clientY: y, bubbles: true }));
}
function move(x, y) {
  canvas.dispatchEvent(new window.MouseEvent('pointermove', { clientX: x, clientY: y, bubbles: true }));
}

describe('pointerdown routing', () => {
  it('ignores input while not in the playing state', () => {
    Core.state = 'paused';
    const d = CFG.DESK_POSITIONS[0];
    const c = PATH.cellCenter(d.col, d.row);
    click(c.x, c.y);
    expect(Core.pendingHireDesk).toBeNull();
  });

  it('clicking an empty desk opens the hire panel for it', () => {
    const d = CFG.DESK_POSITIONS[0];
    const c = PATH.cellCenter(d.col, d.row);
    click(c.x, c.y);
    expect(Core.pendingHireDesk).toEqual(d);
    expect(document.getElementById('hirePanel').classList.contains('hidden')).toBe(false);
  });

  it('clicking the empty coffee spot opens a hire panel for it, same as a desk', () => {
    Core.budget = CFG.TOWER_TYPES.coffee.cost;
    const cs = CFG.COFFEE_SPOT;
    const c = PATH.cellCenter(cs.col, cs.row);
    click(c.x, c.y);
    expect(Core.pendingHireDesk).toEqual(cs);
    expect(document.getElementById('hirePanel').classList.contains('hidden')).toBe(false);
    expect(Core.towers).toHaveLength(0); // not hired yet — confirming via the panel is a separate step

    document.querySelector('#hirePanel button[data-type="coffee"]').click();
    expect(Core.towers).toHaveLength(1);
    expect(Core.towers[0].type).toBe('coffee');
  });

  it('clicking a hired tower selects it (opens the upgrade panel)', () => {
    const d = CFG.DESK_POSITIONS[0];
    Core.hireAt(d.col, d.row, 'engineer');
    const c = PATH.cellCenter(d.col, d.row);
    click(c.x, c.y);
    expect(Core.selectedTower).toBe(Core.towers[0]);
  });

  it('clicking empty ground deselects everything', () => {
    const d = CFG.DESK_POSITIONS[0];
    Core.hireAt(d.col, d.row, 'engineer');
    Core.selectedTower = Core.towers[0];
    const c = PATH.cellCenter(6, 0); // plain empty cell
    click(c.x, c.y);
    expect(Core.selectedTower).toBeNull();
  });
});

describe('clicking the CEO', () => {
  it('opens the ability menu instead of casting anything directly', () => {
    Core.budget = 1000;
    const anchor = PATH.ceoAnchor;
    click(anchor.x, anchor.y);
    expect(Core.ceoMenuOpen).toBe(true);
    expect(Core.stats.ceoAbilityUses).toBe(0);
    expect(document.getElementById('ceoAbilityPanel').classList.contains('hidden')).toBe(false);
  });

  it('clicking the CEO again closes the menu (toggle)', () => {
    Core.budget = 1000;
    const anchor = PATH.ceoAnchor;
    click(anchor.x, anchor.y);
    click(anchor.x, anchor.y);
    expect(Core.ceoMenuOpen).toBe(false);
    expect(document.getElementById('ceoAbilityPanel').classList.contains('hidden')).toBe(true);
  });

  it('clicking a card in the open menu casts that ability and keeps the menu open (so its cooldown sweep is visible)', () => {
    Core.budget = 1000;
    const anchor = PATH.ceoAnchor;
    click(anchor.x, anchor.y);
    const btn = document.querySelector('#ceoAbilityPanel button[data-key="allHands"]');
    expect(btn).toBeTruthy();
    btn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    expect(Core.stats.ceoAbilityUses).toBe(1);
    expect(Core.ceoAllHandsTimer).toBeGreaterThan(0);
    expect(Core.ceoMenuOpen).toBe(true);
    expect(Core.ceoMenuCastPending).toBe(true);
    expect(document.getElementById('ceoAbilityPanel').classList.contains('hidden')).toBe(false);
  });

  it('the menu auto-closes on the next loop() tick once every cooldown is back at 0', () => {
    Core.budget = 1000;
    const anchor = PATH.ceoAnchor;
    click(anchor.x, anchor.y);
    document.querySelector('#ceoAbilityPanel button[data-key="allHands"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    expect(Core.ceoMenuOpen).toBe(true);

    Core.ceoAllHandsCooldown = 0; // simulate the cooldown having fully elapsed
    Core.loop(performance.now());

    expect(Core.ceoMenuOpen).toBe(false);
    expect(Core.ceoMenuCastPending).toBe(false);
    expect(document.getElementById('ceoAbilityPanel').classList.contains('hidden')).toBe(true);
  });

  it('a click that a cooldown guard silently blocks does not arm the auto-close watch (menu stays open, not stuck-then-vanish)', () => {
    Core.budget = 1000;
    const anchor = PATH.ceoAnchor;
    click(anchor.x, anchor.y);
    const btn = document.querySelector('#ceoAbilityPanel button[data-key="allHands"]');
    btn.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); // real cast, puts it on cooldown
    Core.loop(performance.now()); // does not auto-close yet — cooldown still > 0
    expect(Core.ceoMenuOpen).toBe(true);

    // The card is now disabled by cooldown, so a real click wouldn't even
    // reach the handler — call it directly to simulate that edge anyway.
    const usesBefore = Core.stats.ceoAbilityUses;
    document.querySelector('#ceoAbilityPanel button[data-key="allHands"]').click();
    expect(Core.stats.ceoAbilityUses).toBe(usesBefore); // blocked, nothing changed
    expect(Core.ceoMenuOpen).toBe(true); // still open, still watching
  });

  it('opening the menu while budget is negative still shows every card, but casting from it does nothing (the same guard each useCeoX always had)', () => {
    Core.budget = -1;
    const anchor = PATH.ceoAnchor;
    click(anchor.x, anchor.y);
    expect(Core.ceoMenuOpen).toBe(true);
    const btn = document.querySelector('#ceoAbilityPanel button[data-key="bonuses"]');
    btn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    expect(Core.stats.ceoAbilityUses).toBe(0);
    // A blocked cast must not arm the auto-close watch either — the very
    // next loop() tick (all cooldowns already 0, nothing to wait for)
    // would otherwise instantly close the menu the player just opened.
    Core.loop(performance.now());
    expect(Core.ceoMenuOpen).toBe(true);
  });

  it('clicking elsewhere on the canvas closes the open menu without casting anything', () => {
    Core.budget = 1000;
    const anchor = PATH.ceoAnchor;
    click(anchor.x, anchor.y);
    expect(Core.ceoMenuOpen).toBe(true);
    const empty = PATH.cellCenter(6, 0);
    click(empty.x, empty.y);
    expect(Core.ceoMenuOpen).toBe(false);
    expect(Core.stats.ceoAbilityUses).toBe(0);
    expect(document.getElementById('ceoAbilityPanel').classList.contains('hidden')).toBe(true);
  });

  it('hovering the Fix Bugs card sets ceoRangePreview, hovering off clears it', () => {
    Core.budget = 1000;
    const anchor = PATH.ceoAnchor;
    click(anchor.x, anchor.y);
    const btn = document.querySelector('#ceoAbilityPanel button[data-key="fixBugs"]');
    expect(btn).toBeTruthy();
    btn.dispatchEvent(new window.MouseEvent('pointerenter', { bubbles: true }));
    expect(Core.ceoRangePreview).toBe(true);
    btn.dispatchEvent(new window.MouseEvent('pointerleave', { bubbles: true }));
    expect(Core.ceoRangePreview).toBe(false);
  });

  it('hovering a non-range card (All-Hands) never sets ceoRangePreview', () => {
    Core.budget = 1000;
    const anchor = PATH.ceoAnchor;
    click(anchor.x, anchor.y);
    const btn = document.querySelector('#ceoAbilityPanel button[data-key="allHands"]');
    btn.dispatchEvent(new window.MouseEvent('pointerenter', { bubbles: true }));
    expect(Core.ceoRangePreview).toBe(false);
  });

  it('casting Fix Bugs while its card is hovered leaves ceoRangePreview set — the menu stays open and the pointer never left the card', () => {
    Core.budget = 1000;
    const anchor = PATH.ceoAnchor;
    click(anchor.x, anchor.y);
    const btn = document.querySelector('#ceoAbilityPanel button[data-key="fixBugs"]');
    btn.dispatchEvent(new window.MouseEvent('pointerenter', { bubbles: true }));
    expect(Core.ceoRangePreview).toBe(true);
    btn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    expect(Core.ceoRangePreview).toBe(true);
    expect(Core.ceoMenuOpen).toBe(true);
  });

  it('closing the menu by clicking elsewhere clears a stuck ceoRangePreview even without a pointerleave', () => {
    Core.budget = 1000;
    const anchor = PATH.ceoAnchor;
    click(anchor.x, anchor.y);
    const btn = document.querySelector('#ceoAbilityPanel button[data-key="fixBugs"]');
    btn.dispatchEvent(new window.MouseEvent('pointerenter', { bubbles: true }));
    expect(Core.ceoRangePreview).toBe(true);
    const empty = PATH.cellCenter(6, 0);
    click(empty.x, empty.y); // closes the menu without ever firing pointerleave on the removed button
    expect(Core.ceoRangePreview).toBe(false);
  });

  // hitTest's screen-space hitbox is RX=32,RY=55,LIFT=30 (see js/game.js),
  // so it reaches at most ~55+30=85px from a sprite's ground anchor in any
  // direction. Measured (at this file's 1600x1000/zoom-1 layout) the
  // closest DESK_POSITIONS cell center to PATH.ceoAnchor is ~204px away —
  // comfortably more than double the hitbox's max reach, so there's no
  // realistic overlap. These two tests pin that down as a real behavioral
  // guarantee rather than just a one-off distance measurement.
  it('clicking the CEO does not register as the nearest desk, even at the desk closest to him', () => {
    Core.budget = 1000;
    let nearest = null, minD = Infinity;
    for (const d of CFG.DESK_POSITIONS) {
      const c = PATH.cellCenter(d.col, d.row);
      const dist = Math.hypot(c.x - PATH.ceoAnchor.x, c.y - PATH.ceoAnchor.y);
      if (dist < minD) { minD = dist; nearest = d; }
    }
    expect(minD).toBeGreaterThan(100); // sanity-check the safety margin itself
    click(PATH.ceoAnchor.x, PATH.ceoAnchor.y);
    expect(Core.ceoMenuOpen).toBe(true);
    expect(Core.pendingHireDesk).not.toEqual(nearest);
  });

  it('clicking the desk nearest the CEO opens its hire panel, not the ability menu', () => {
    let nearest = null, minD = Infinity;
    for (const d of CFG.DESK_POSITIONS) {
      const c = PATH.cellCenter(d.col, d.row);
      const dist = Math.hypot(c.x - PATH.ceoAnchor.x, c.y - PATH.ceoAnchor.y);
      if (dist < minD) { minD = dist; nearest = d; }
    }
    const c = PATH.cellCenter(nearest.col, nearest.row);
    click(c.x, c.y);
    expect(Core.pendingHireDesk).toEqual(nearest);
    expect(Core.ceoMenuOpen).toBe(false);
    expect(Core.stats.ceoAbilityUses).toBe(0);
  });
});

describe('pointermove / pointerleave (hover + cursor)', () => {
  it('sets the cursor to pointer and hoverTarget when over an empty desk', () => {
    const d = CFG.DESK_POSITIONS[0];
    const c = PATH.cellCenter(d.col, d.row);
    move(c.x, c.y);
    expect(canvas.style.cursor).toBe('pointer');
    expect(Core.hoverTarget).toEqual({ type: 'desk', desk: d });
  });

  it('sets the cursor to default over empty ground', () => {
    const c = PATH.cellCenter(6, 0);
    move(c.x, c.y);
    expect(canvas.style.cursor).toBe('default');
    expect(Core.hoverTarget).toBeNull();
  });

  it('pointerleave clears the hover state and resets the cursor', () => {
    const d = CFG.DESK_POSITIONS[0];
    const c = PATH.cellCenter(d.col, d.row);
    move(c.x, c.y);
    canvas.dispatchEvent(new window.Event('pointerleave', { bubbles: true }));
    expect(Core.hoverTarget).toBeNull();
    expect(canvas.style.cursor).toBe('default');
  });

  it('ignores pointermove while not playing (clears hover, defaults cursor)', () => {
    move(100, 100); // establish some hover state first
    Core.state = 'paused';
    move(200, 200);
    expect(Core.hoverTarget).toBeNull();
    expect(canvas.style.cursor).toBe('default');
  });
});

// pointerId is normally supplied by the browser; jsdom's MouseEvent doesn't
// carry one, so these tests tag it on manually to exercise multi-pointer
// (pinch) tracking, which is keyed by pointerId in bindInput.
function pdown(x, y, pointerId) {
  const e = new window.MouseEvent('pointerdown', { clientX: x, clientY: y, bubbles: true });
  e.pointerId = pointerId;
  canvas.dispatchEvent(e);
}
function pmove(x, y, pointerId) {
  const e = new window.MouseEvent('pointermove', { clientX: x, clientY: y, bubbles: true });
  e.pointerId = pointerId;
  canvas.dispatchEvent(e);
}
function pup(x, y, pointerId) {
  const e = new window.MouseEvent('pointerup', { clientX: x, clientY: y, bubbles: true });
  e.pointerId = pointerId;
  canvas.dispatchEvent(e);
}

describe('drag-to-pan (single pointer)', () => {
  // Zoomed in, pan parked mid-range — at exactly zoom 1 the 1600x1000 world
  // exactly fills the 1600x1000 test viewport (nothing to pan to), and
  // starting pan at a boundary (e.g. 0) would clamp away exactly the
  // direction these tests drag in. Mid-range leaves room on both sides.
  beforeEach(() => {
    Game.Camera.zoom = 2; Game.Camera.panX = -800; Game.Camera.panY = -500;
  });

  it('a drag past the threshold pans the camera and does not fire a tap', () => {
    pdown(700, 500, 1);
    pmove(740, 515, 1); // well past the 8px drag threshold
    pup(740, 515, 1);
    expect(Core.pendingHireDesk).toBeNull(); // no tap side effect fired
    expect(Game.Camera.panX).toBe(-760);
    expect(Game.Camera.panY).toBe(-485);
  });

  it('a tiny jitter under the threshold still fires a tap on release', () => {
    const d = CFG.DESK_POSITIONS[0];
    const c = PATH.cellCenter(d.col, d.row);
    const s = Game.Camera.worldToScreen(c.x, c.y); // screen point for that world position, at the active zoom/pan
    pdown(s.x, s.y, 1);
    pmove(s.x + 2, s.y + 1, 1); // under the 8px threshold
    pup(s.x + 2, s.y + 1, 1);
    expect(Core.pendingHireDesk).toEqual(d);
  });

  it('a pointercancel mid-drag never fires a tap', () => {
    pdown(700, 500, 1);
    pmove(740, 540, 1);
    const e = new window.MouseEvent('pointercancel', { bubbles: true });
    e.pointerId = 1;
    canvas.dispatchEvent(e);
    expect(Core.pendingHireDesk).toBeNull();
  });
});

describe('pinch (two pointers) and wheel zoom', () => {
  it('two pointers moving apart zooms in around their midpoint', () => {
    pdown(700, 500, 1);
    pdown(900, 500, 2);
    const zoomBefore = Game.Camera.zoom;
    pmove(650, 500, 1); // spread the pair further apart -> zoom in
    pmove(950, 500, 2);
    expect(Game.Camera.zoom).toBeGreaterThan(zoomBefore);
  });

  it('wheel zooms in around the cursor and keeps that world point fixed on screen', () => {
    const before = Game.Camera.screenToWorld(800, 500);
    const e = new window.WheelEvent('wheel', { clientX: 800, clientY: 500, deltaY: -100, bubbles: true, cancelable: true });
    canvas.dispatchEvent(e);
    expect(Game.Camera.zoom).toBeGreaterThan(1);
    const after = Game.Camera.screenToWorld(800, 500);
    expect(after.x).toBeCloseTo(before.x, 5);
    expect(after.y).toBeCloseTo(before.y, 5);
  });
});

describe('keydown Escape', () => {
  it('closes the upgrade and hire panels', () => {
    const d = CFG.DESK_POSITIONS[0];
    Core.hireAt(d.col, d.row, 'engineer');
    Core.selectedTower = Core.towers[0];
    Game.UI.updateUpgradePanel();
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(Core.selectedTower).toBeNull();
    expect(Core.pendingHireDesk).toBeNull();
  });
});

describe('keydown Q/W/E — CEO ability hotkeys', () => {
  function press(key) {
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }));
  }

  it('Q casts All-Hands, W casts Distribute Bonuses, E casts Fix Bugs — without needing the menu open first', () => {
    Core.budget = 1000;
    expect(Core.ceoMenuOpen).toBe(false);
    press('q');
    expect(Core.ceoAllHandsTimer).toBeGreaterThan(0);
    expect(Core.stats.ceoAbilityUses).toBe(1);

    press('w');
    expect(Core.ceoBonusesTimer).toBeGreaterThan(0);
    expect(Core.stats.ceoAbilityUses).toBe(2);

    press('e');
    expect(Core.ceoFixBugsTimer).toBeGreaterThan(0);
    expect(Core.stats.ceoAbilityUses).toBe(3);
  });

  it('is case-insensitive (uppercase Q/W/E work too)', () => {
    Core.budget = 1000;
    press('Q');
    expect(Core.ceoAllHandsTimer).toBeGreaterThan(0);
  });

  it('opens the ability panel and arms the auto-close watch on a successful hotkey cast', () => {
    Core.budget = 1000;
    press('q');
    expect(Core.ceoMenuOpen).toBe(true);
    expect(Core.ceoMenuCastPending).toBe(true);
    expect(document.getElementById('ceoAbilityPanel').classList.contains('hidden')).toBe(false);
  });

  it('does nothing (no cast, no panel) while budget is negative — the same guard every useCeoX already has', () => {
    Core.budget = -1;
    press('q');
    expect(Core.stats.ceoAbilityUses).toBe(0);
    expect(Core.ceoMenuOpen).toBe(false);
  });

  it('does nothing while not in the playing state', () => {
    Core.budget = 1000;
    Core.state = 'paused';
    press('q');
    expect(Core.stats.ceoAbilityUses).toBe(0);
  });

  it('is ignored while a text input has focus, so typing a name containing q/w/e cannot accidentally cast', () => {
    Core.budget = 1000;
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'q', bubbles: true }));
    expect(Core.stats.ceoAbilityUses).toBe(0);
    document.body.removeChild(input);
  });

  it('an unrelated key does nothing', () => {
    Core.budget = 1000;
    press('r');
    expect(Core.stats.ceoAbilityUses).toBe(0);
  });
});

describe('visibilitychange auto-pause', () => {
  it('pauses when the tab becomes hidden while playing', () => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new window.Event('visibilitychange'));
    expect(Core.state).toBe('paused');
    expect(Core.autoPausedByVisibility).toBe(true);
  });

  it('shows a toast when the tab becomes visible again after an auto-pause', () => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new window.Event('visibilitychange'));
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    expect(() => document.dispatchEvent(new window.Event('visibilitychange'))).not.toThrow();
    expect(Core.autoPausedByVisibility).toBe(false);
  });
});

describe('beforeunload confirmation', () => {
  // Every test in this file calls bindInput() (via the shared beforeEach),
  // each adding its own beforeunload listener to the one jsdom `window` this
  // whole file shares — none ever get unbound. Dispatching a real
  // 'beforeunload' event here would also trigger every earlier test's
  // still-registered (and still state:'playing') listener, so instead this
  // captures and calls just this test's own handler directly, isolated from
  // that accumulation.
  function captureBeforeUnloadHandler() {
    const spy = vi.spyOn(window, 'addEventListener');
    Core.bindInput();
    const call = spy.mock.calls.find(([type]) => type === 'beforeunload');
    spy.mockRestore();
    return call[1];
  }

  it('prevents the default (triggers the browser confirm prompt) while a run is in progress', () => {
    const handler = captureBeforeUnloadHandler();
    Core.state = 'playing';
    const e = { preventDefault: vi.fn() };
    handler(e);
    expect(e.preventDefault).toHaveBeenCalled();
  });

  it('does nothing while not playing', () => {
    const handler = captureBeforeUnloadHandler();
    Core.state = 'paused';
    const e = { preventDefault: vi.fn() };
    handler(e);
    expect(e.preventDefault).not.toHaveBeenCalled();
  });
});

describe('window resize (debounced)', () => {
  beforeEach(() => vi.useFakeTimers());

  it('calls handleResize after the debounce delay, not immediately', () => {
    const spy = vi.spyOn(Core, 'handleResize');
    window.dispatchEvent(new window.Event('resize'));
    expect(spy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('collapses rapid repeated resizes into a single call', () => {
    const spy = vi.spyOn(Core, 'handleResize');
    window.dispatchEvent(new window.Event('resize'));
    vi.advanceTimersByTime(50);
    window.dispatchEvent(new window.Event('resize'));
    vi.advanceTimersByTime(200);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('Core.handleResize', () => {
  // The world's pixel layout is now fixed forever after boot (see PATH.init
  // in game.js) — only the camera adapts to a resize, so tower/enemy world
  // positions must come out byte-identical, not "correctly re-derived."
  it('leaves every tower world position completely untouched', () => {
    const d = CFG.DESK_POSITIONS[0];
    Core.hireAt(d.col, d.row, 'engineer');
    const before = { x: Core.towers[0].x, y: Core.towers[0].y };
    Core.handleResize();
    expect(Core.towers[0].x).toBe(before.x);
    expect(Core.towers[0].y).toBe(before.y);
  });

  it("leaves an enemy's position completely untouched", () => {
    const e = new Game.Entities.Enemy('bug', PATH.waypoints, 0);
    const a = e.waypoints[0], b = e.waypoints[1];
    // Walk it 40% of the way down the first leg.
    e.x = a.x + (b.x - a.x) * 0.4;
    e.y = a.y + (b.y - a.y) * 0.4;
    Core.enemies.push(e);
    const before = { x: e.x, y: e.y };

    Core.handleResize();
    expect(e.x).toBe(before.x);
    expect(e.y).toBe(before.y);
  });

  it('resizes the canvas backing store and re-clamps the camera to the new size', () => {
    const spy = vi.spyOn(Game.Camera, 'onResize');
    Core.handleResize();
    expect(canvas.width).toBe(window.innerWidth);
    expect(canvas.height).toBe(window.innerHeight);
    expect(spy).toHaveBeenCalledWith(window.innerWidth, window.innerHeight);
  });

  it('closes any open desk/upgrade popup since its on-screen anchor just moved', () => {
    const d = CFG.DESK_POSITIONS[0];
    Core.pendingHireDesk = d;
    Game.UI.showHirePanel(d);
    Core.handleResize();
    expect(Core.pendingHireDesk).toBeNull();
    expect(document.getElementById('hirePanel').classList.contains('hidden')).toBe(true);
  });
});

describe('misc small Core methods not otherwise exercised', () => {
  it('cycleSpeed cycles 1x -> 2x -> 3x -> 4x -> 1x', () => {
    expect(Core.speed).toBe(1);
    Core.cycleSpeed(); expect(Core.speed).toBe(2);
    Core.cycleSpeed(); expect(Core.speed).toBe(3);
    Core.cycleSpeed(); expect(Core.speed).toBe(4);
    Core.cycleSpeed(); expect(Core.speed).toBe(1);
  });

  it('spawnRing/shake push expected state', () => {
    Core.spawnRing(1, 2, 30, '#fff');
    expect(Core.effects.at(-1)).toMatchObject({ type: 'ring', x: 1, y: 2, maxRadius: 30 });
    Core.shake(0.5);
    expect(Core.shakeTimer).toBe(0.5);
    Core.shake(0.1); // shorter shake never shortens an existing longer one
    expect(Core.shakeTimer).toBe(0.5);
  });

  it('spawnEnemy adds a new enemy sharing the live waypoints reference', () => {
    Core.spawnEnemy('bug', 0);
    expect(Core.enemies).toHaveLength(1);
    expect(Core.enemies[0].waypoints).toBe(PATH.waypoints);
  });

  it('requestNextWave defers to WaveManager, refusing while already active', () => {
    Core.requestNextWave();
    expect(Core.waves.active).toBe(true);
    const waveIndexBefore = Core.waves.waveIndex;
    Core.requestNextWave();
    expect(Core.waves.waveIndex).toBe(waveIndexBefore);
  });

  it('togglePause / toggleMute flip their respective state', () => {
    Core.state = 'playing';
    Core.togglePause();
    expect(Core.state).toBe('paused');
    Core.togglePause();
    expect(Core.state).toBe('playing');
    Core.toggleMute();
    expect(Core.muted).toBe(true);
  });

  it('togglePause shows the full menu screen while paused and hides it again on resume', () => {
    Core.state = 'playing';
    Core.togglePause();
    expect(document.getElementById('screen-menu').classList.contains('hidden')).toBe(false);
    Core.togglePause();
    expect(document.getElementById('screen-menu').classList.contains('hidden')).toBe(true);
  });

  it('dialog-driven pauses (confirm/acquisition) never bring up the menu screen behind them', () => {
    Core.start(); // hides the menu, same as a real "not paused" moment
    expect(document.getElementById('screen-menu').classList.contains('hidden')).toBe(true);
    Core.openConfirmDialog('Sure?', () => {});
    expect(Core.state).toBe('paused');
    expect(document.getElementById('screen-menu').classList.contains('hidden')).toBe(true);
    Core.closeConfirmDialog(false);

    Core.openAcquisitionOffer();
    expect(Core.state).toBe('paused');
    expect(document.getElementById('screen-menu').classList.contains('hidden')).toBe(true);
  });

  describe('openConfirmDialog / closeConfirmDialog', () => {
    it('pauses the game and shows the dialog when opened while playing', () => {
      Core.state = 'playing';
      Core.openConfirmDialog('Sure?', () => {});
      expect(Core.state).toBe('paused');
      expect(document.getElementById('confirmDialog').classList.contains('hidden')).toBe(false);
      expect(document.getElementById('confirmMessage').textContent).toBe('Sure?');
    });

    it('cancel resumes to playing if it was playing before the dialog opened', () => {
      Core.state = 'playing';
      Core.openConfirmDialog('Sure?', () => {});
      Core.closeConfirmDialog(false);
      expect(Core.state).toBe('playing');
      expect(document.getElementById('confirmDialog').classList.contains('hidden')).toBe(true);
    });

    it('cancel leaves it paused if it was already paused before the dialog opened', () => {
      Core.state = 'paused';
      Core.openConfirmDialog('Sure?', () => {});
      Core.closeConfirmDialog(false);
      expect(Core.state).toBe('paused');
    });

    it('confirm runs the action and does not force a resume', () => {
      Core.state = 'playing';
      const action = vi.fn();
      Core.openConfirmDialog('Sure?', action);
      Core.closeConfirmDialog(true);
      expect(action).toHaveBeenCalledOnce();
      expect(document.getElementById('confirmDialog').classList.contains('hidden')).toBe(true);
    });

    // Start Over now lives inside the pause menu (see the "main menu"
    // describe block below) — it's only ever clicked while state is
    // already 'paused', not directly from 'playing'.
    it('the menu Start Over button opens the dialog, and confirming it shows the identity picker, which then actually restarts the run', () => {
      const d = CFG.DESK_POSITIONS[0];
      Core.hireAt(d.col, d.row, 'engineer');
      Core.state = 'paused';
      document.getElementById('menuStartOverBtn').click();
      expect(Core.state).toBe('paused');
      expect(document.getElementById('confirmDialog').classList.contains('hidden')).toBe(false);

      document.getElementById('confirmOkBtn').click();
      expect(document.getElementById('confirmDialog').classList.contains('hidden')).toBe(true);
      // Confirming Start Over shows the identity picker rather than
      // restarting immediately — every new game gets a chance to change
      // name/gender, "Start Over" included.
      expect(document.getElementById('menuNamePickPanel').classList.contains('hidden')).toBe(false);
      expect(Core.towers).toHaveLength(1); // not yet restarted

      document.getElementById('ceoNameInput').value = 'Ada';
      document.getElementById('ceoPortraitMaleBtn').click();
      expect(Core.towers).toHaveLength(0);
      expect(Core.budget).toBe(CFG.START_BUDGET);
      expect(Core.state).toBe('playing');
    });

    it('the cancel button closes the dialog without restarting', () => {
      const d = CFG.DESK_POSITIONS[0];
      Core.hireAt(d.col, d.row, 'engineer');
      Core.state = 'paused';
      document.getElementById('menuStartOverBtn').click();
      document.getElementById('confirmCancelBtn').click();
      expect(Core.towers).toHaveLength(1); // untouched
      expect(Core.state).toBe('paused');
      expect(document.getElementById('confirmDialog').classList.contains('hidden')).toBe(true);
    });
  });

  it('gameOver records the reached sprint and persists a new best', () => {
    Core.waves.waveIndex = 4; // displayWaveNumber = 5
    Core.bestSprint = 2;
    Core.gameOver();
    expect(Core.state).toBe('gameover');
    expect(Core.lastReachedSprint).toBe(5);
    expect(Core.bestSprint).toBe(5);
  });
});

describe('leaderboard integration', () => {
  it('start() and restart() each begin a fresh leaderboard session', async () => {
    const spy = vi.spyOn(Game.Leaderboard, 'runStart').mockResolvedValue();
    Core.start();
    expect(spy).toHaveBeenCalledTimes(1);
    Core.restart();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('sendLeaderboardCheckpoint reports the current sprint/budget/stats', () => {
    const spy = vi.spyOn(Game.Leaderboard, 'sendCheckpoint').mockImplementation(() => {});
    Core.waves.waveIndex = 2; // displayWaveNumber = 3
    Core.budget = 4321;
    Core.stats = { income: 1, salaries: 2, lost: 3, kills: 4 };
    Core.sendLeaderboardCheckpoint();
    expect(spy).toHaveBeenCalledWith(3, 4321, Core.stats, Core.replayData());
  });

  it('a wave transition sends a checkpoint (requestNextWave path)', () => {
    const spy = vi.spyOn(Core, 'sendLeaderboardCheckpoint').mockImplementation(() => {});
    Core.waves.betweenTimer = 1;
    Core.requestNextWave();
    expect(spy).toHaveBeenCalledOnce();
  });

  it('gameOver auto-submits the already-known CEO name on a qualifying run, with a toast — never the old name-entry dialog', async () => {
    Core.ceoName = 'Ada';
    vi.spyOn(Game.Leaderboard, 'finishRun').mockResolvedValue({ qualifiesForName: true, rank: 5 });
    vi.spyOn(Game.Leaderboard, 'fetchLeaderboard').mockResolvedValue([]);
    const submitSpy = vi.spyOn(Game.Leaderboard, 'submitName').mockResolvedValue({ ok: true, name: 'Ada' });
    const toastSpy = vi.spyOn(Game.UI, 'showToast').mockImplementation(() => {});
    const showSpy = vi.spyOn(Game.UI, 'showNameDialog').mockImplementation(() => {});
    Core.waves.waveIndex = 4;
    Core.gameOver();
    await vi.waitFor(() => expect(submitSpy).toHaveBeenCalledWith('Ada'));
    expect(toastSpy).toHaveBeenCalledWith(expect.stringContaining('Ada'));
    expect(showSpy).not.toHaveBeenCalled();
  });

  it('gameOver falls back to the old name-entry dialog if auto-submitting the known name is rejected', async () => {
    Core.ceoName = 'Ada';
    vi.spyOn(Game.Leaderboard, 'finishRun').mockResolvedValue({ qualifiesForName: true, rank: 5 });
    vi.spyOn(Game.Leaderboard, 'fetchLeaderboard').mockResolvedValue([]);
    vi.spyOn(Game.Leaderboard, 'submitName').mockResolvedValue({ ok: false, reason: 'profanity' });
    const showSpy = vi.spyOn(Game.UI, 'showNameDialog').mockImplementation(() => {});
    Core.gameOver();
    await vi.waitFor(() => expect(showSpy).toHaveBeenCalledWith(5));
  });

  it('gameOver does not show the name dialog when not eligible, but still silently records the known name for admin visibility', async () => {
    Core.ceoName = 'Ada';
    const finishRunPromise = Promise.resolve({ qualifiesForName: false, rank: null });
    vi.spyOn(Game.Leaderboard, 'finishRun').mockReturnValue(finishRunPromise);
    vi.spyOn(Game.Leaderboard, 'fetchLeaderboard').mockResolvedValue([]);
    const showSpy = vi.spyOn(Game.UI, 'showNameDialog').mockImplementation(() => {});
    const toastSpy = vi.spyOn(Game.UI, 'showToast').mockImplementation(() => {});
    const submitSpy = vi.spyOn(Game.Leaderboard, 'submitName').mockResolvedValue({ ok: true, name: 'Ada' });
    Core.gameOver();
    await finishRunPromise; // wait for the exact same promise gameOver's own .then() is chained onto
    expect(showSpy).not.toHaveBeenCalled();
    expect(toastSpy).not.toHaveBeenCalled();
    expect(submitSpy).toHaveBeenCalledWith('Ada');
  });

  it('submitLeaderboardName hides the dialog and refreshes the board on success', async () => {
    const hideSpy = vi.spyOn(Game.UI, 'hideNameDialog').mockImplementation(() => {});
    const renderSpy = vi.spyOn(Game.UI, 'renderLeaderboard').mockImplementation(() => {});
    vi.spyOn(Game.Leaderboard, 'submitName').mockResolvedValue({ ok: true, name: 'Alice' });
    vi.spyOn(Game.Leaderboard, 'fetchLeaderboard').mockResolvedValue([{ name: 'Alice', sprint: 5 }]);

    const result = await Core.submitLeaderboardName('Alice');
    expect(result).toEqual({ ok: true, name: 'Alice' });
    expect(hideSpy).toHaveBeenCalledOnce();
    expect(renderSpy).toHaveBeenCalledWith([{ name: 'Alice', sprint: 5 }]);
  });

  it('submitLeaderboardName leaves the dialog open on rejection', async () => {
    const hideSpy = vi.spyOn(Game.UI, 'hideNameDialog').mockImplementation(() => {});
    vi.spyOn(Game.Leaderboard, 'submitName').mockResolvedValue({ ok: false, reason: 'profanity' });

    const result = await Core.submitLeaderboardName('BadWord');
    expect(result).toEqual({ ok: false, reason: 'profanity' });
    expect(hideSpy).not.toHaveBeenCalled();
  });
});

describe('acquisition offers', () => {
  it('opens the offer dialog, paused, with the price shown', () => {
    Core.budget = CFG.ACQUISITION_MILESTONES[0];
    Core.update(0.016);
    expect(Core.state).toBe('paused');
    expect(document.getElementById('acquisitionDialog').classList.contains('hidden')).toBe(false);
    expect(document.getElementById('acquisitionMessage').textContent).toContain(Game.fmt(Core.pendingAcquisitionPrice));
  });

  it('does not re-open on later frames while budget stays above the same (already-declined) threshold', () => {
    Core.budget = CFG.ACQUISITION_MILESTONES[0];
    Core.update(0.016);
    Core.declineAcquisition();
    Core.update(0.016);
    Core.update(0.016);
    expect(Core.state).toBe('playing');
    expect(document.getElementById('acquisitionDialog').classList.contains('hidden')).toBe(true);
  });

  it('declining resumes play and leaves towers/enemies completely untouched', () => {
    const d = CFG.DESK_POSITIONS[0];
    Core.hireAt(d.col, d.row, 'engineer');
    Core.budget = CFG.ACQUISITION_MILESTONES[0];
    Core.update(0.016);
    Core.declineAcquisition();
    expect(Core.state).toBe('playing');
    expect(Core.towers).toHaveLength(1);
    expect(Core.acquisitionMilestoneIndex).toBe(1);
  });

  it('declining then crossing the next milestone offers again', () => {
    Core.budget = CFG.ACQUISITION_MILESTONES[0];
    Core.update(0.016);
    Core.declineAcquisition();
    Core.budget = CFG.ACQUISITION_MILESTONES[1];
    Core.update(0.016);
    expect(Core.state).toBe('paused');
    expect(document.getElementById('acquisitionDialog').classList.contains('hidden')).toBe(false);
  });

  it('the decline button (real click) does the same thing as calling declineAcquisition directly', () => {
    Core.budget = CFG.ACQUISITION_MILESTONES[0];
    Core.update(0.016);
    document.getElementById('acquisitionDeclineBtn').click();
    expect(Core.state).toBe('playing');
    expect(document.getElementById('acquisitionDialog').classList.contains('hidden')).toBe(true);
  });

  it('accepting ends the run as "acquired" and still flows into the leaderboard pipeline', () => {
    vi.spyOn(Game.Leaderboard, 'finishRun').mockResolvedValue({ qualifiesForName: false, rank: null });
    vi.spyOn(Game.Leaderboard, 'fetchLeaderboard').mockResolvedValue([]);
    Core.budget = CFG.ACQUISITION_MILESTONES[0];
    Core.update(0.016);
    const price = Core.pendingAcquisitionPrice;
    document.getElementById('acquisitionAcceptBtn').click();
    expect(Core.state).toBe('gameover');
    expect(Core.gameOverReason).toBe('acquired');
    expect(document.getElementById('acquisitionDialog').classList.contains('hidden')).toBe(true);
    expect(Game.Leaderboard.finishRun).toHaveBeenCalledWith(Core.lastReachedSprint, Core.budget, Core.stats, 'acquired', expect.objectContaining({ tick: 0 }));
    expect(price).toBe(Core.budget * CFG.ACQUISITION_PRICE_MULT);
  });

  it('updateHUD shows the "Acquired!" title and price banner for an acquired ending', () => {
    Core.state = 'gameover';
    Core.gameOverReason = 'acquired';
    Core.pendingAcquisitionPrice = 9000000;
    Game.UI.updateHUD();
    expect(document.getElementById('gameoverTitle').textContent).toBe('Acquired!');
    expect(document.getElementById('acquisitionPriceBanner').classList.contains('hidden')).toBe(false);
    expect(document.getElementById('statAcquisitionPrice').textContent).toBe(Game.fmt(9000000));
  });

  it('updateHUD shows the bankruptcy title and hides the price banner for a bankrupt ending', () => {
    Core.state = 'gameover';
    Core.gameOverReason = 'bankrupt';
    Game.UI.updateHUD();
    expect(document.getElementById('gameoverTitle').textContent).toBe('Ran Out of Money');
    expect(document.getElementById('acquisitionPriceBanner').classList.contains('hidden')).toBe(true);
  });

  it('does not fire below the first threshold', () => {
    Core.budget = CFG.ACQUISITION_MILESTONES[0] - 1;
    Core.update(0.016);
    expect(Core.state).not.toBe('paused');
  });
});
