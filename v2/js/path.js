// Board geometry. The simulation runs in a flat "pixel" space laid out as a
// classic 2:1 isometric projection (that's what every speed and range in
// config.js is tuned in, and what the leaderboard's history was played on);
// the 3D view converts into board units with toBoard/fromBoard.
//
//   pixel:  x = originX + (col-row)*(TILE_W/2),  y = originY + (col+row)*(TILE_H/2)
//   board:  x = col - 7.5, z = row - 4.5  (1 unit = 1 cell, +x = toward the bow)
(function () {
  const CFG = window.Game.Config;
  const { COLS, ROWS } = CFG;
  const TILE_W = 132, TILE_H = 66;
  // Pixels per cell for true ground distances. 66 keeps the AREA a tower
  // covers identical to the old screen-space circles, but as an honest circle
  // on the deck instead of one squashed by the projection.
  const CELL_PX = 66;
  const HALF_COLS = (COLS - 1) / 2, HALF_ROWS = (ROWS - 1) / 2;

  // Math.hypot is allowed to round differently in each browser engine, sqrt is
  // not. The server replays runs, so every gameplay distance must be exact.
  function hypot(a, b) { return Math.sqrt(a * a + b * b); }

  let originX = 0, originY = 0;
  let BOARD_W = 0, BOARD_H = 0;
  const waypoints = [];

  function cellCenter(col, row) {
    return { x: originX + (col - row) * (TILE_W / 2), y: originY + (col + row) * (TILE_H / 2) };
  }
  // Inverse of cellCenter, unrounded.
  function toCell(x, y) {
    const a = (x - originX) / (TILE_W / 2), b = (y - originY) / (TILE_H / 2);
    return { col: (a + b) / 2, row: (b - a) / 2 };
  }
  function screenToCell(x, y) {
    const c = toCell(x, y);
    return { col: Math.round(c.col), row: Math.round(c.row) };
  }
  function toBoard(x, y) { const c = toCell(x, y); return { x: c.col - HALF_COLS, z: c.row - HALF_ROWS }; }
  function fromBoard(x, z) { return cellCenter(x + HALF_COLS, z + HALF_ROWS); }
  // Distance along the deck between two pixel-space points.
  function dist(ax, ay, bx, by) {
    const a = (ax - bx) / (TILE_W / 2), b = (ay - by) / (TILE_H / 2);
    return hypot((a + b) / 2, (b - a) / 2) * CELL_PX;
  }

  const TURNS = [[0, 1], [13, 1], [13, 4], [2, 4], [2, 8], [15, 8]];
  const key = (c, r) => c + ',' + r;
  const blocked = new Set();
  for (let i = 0; i < TURNS.length - 1; i++) {
    const [c0, r0] = TURNS[i], [c1, r1] = TURNS[i + 1];
    for (let c = Math.min(c0, c1); c <= Math.max(c0, c1); c++) for (let r = Math.min(r0, r1); r <= Math.max(r0, r1); r++) blocked.add(key(c, r));
  }
  function isBuildable(col, row) {
    if (col < 0 || row < 0 || col >= COLS || row >= ROWS) return false;
    return !blocked.has(key(col, row));
  }

  // Lays the board out inside a w x h pixel space. Called once at boot with a
  // fixed size; window resizes only ever move the camera.
  function relayout(w, h) {
    BOARD_W = w; BOARD_H = h;
    originX = w / 2 - (COLS - ROWS) * TILE_W / 4;
    originY = h / 2 - (COLS + ROWS - 2) * TILE_H / 4 + 28.5;
    // Mutated in place: enemies hold a reference to this array.
    waypoints.length = 0;
    TURNS.forEach(([c, r]) => waypoints.push(cellCenter(c, r)));
  }

  // Where the CEO stands: at the helm, beside the final stretch of the route.
  function ceoAnchor() {
    const end = waypoints[waypoints.length - 1];
    return { x: end.x - 60, y: end.y - 150 };
  }

  window.Game.Path = {
    hypot,
    init: relayout, relayout, cellCenter, screenToCell, toBoard, fromBoard, dist, isBuildable, CELL_PX, TURNS,
    get waypoints() { return waypoints; },
    get BOARD_W() { return BOARD_W; },
    get BOARD_H() { return BOARD_H; },
    get ceoAnchor() { return ceoAnchor(); }
  };
})();
