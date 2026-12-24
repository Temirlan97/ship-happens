// The 3D orbit camera: an eye circling a target point on the deck. Pure maths
// (no WebGL), so projection, picking, zoom and pan are all unit-tested.
//
// The game's simulation still runs in its original flat pixel space (see
// js/path.js); worldToScreen/screenToWorld convert between that space and
// real screen pixels, everything else here speaks 3D board units.
(function () {
  const PATH = window.Game.Path;
  const FOV = 0.56; // vertical, radians — long-ish lens for a diorama feel
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // Everything that must stay visible when fully zoomed out.
  const FIT = [];
  [-8.7, 8.4].forEach((x) => [-5.6, 5.6].forEach((z) => { FIT.push([x, 0, z], [x, 1.5, z]); }));
  FIT.push([12, 0, 0], [12, 1.8, 0], [-10.6, 2, 0]);

  const Camera = {
    viewportW: 1, viewportH: 1,
    tx: 0, ty: 0, tz: 0, dist: 30, yaw: 0.42, pitch: 0.86, shiftX: 0, shiftY: 0,
    fitDist: 30, home: null,
    // While `cine` is above 0 the view is blended toward `cinePose` — used
    // for the title-screen shot and the swoop into the game.
    cine: 0, cinePose: null,

    init(w, h) { this.fit(w, h); },

    // Re-frames the whole deck, choosing an angle that suits the aspect ratio
    // (a phone held upright looks down the length of the ship).
    fit(w, h) {
      this.viewportW = w; this.viewportH = h;
      // Frame the game view itself, even if the title shot is on screen now:
      // slide/project below would otherwise measure through that other camera.
      const cineWas = this.cine; this.cine = 0;
      const aspect = w / h;
      this.yaw = aspect > 1.05 ? 0.3 : aspect > 0.8 ? 0.85 : 1.22;
      this.pitch = aspect > 1.05 ? 0.88 : 0.96;
      this.shiftX = 0; this.shiftY = 0; this.tx = 1; this.ty = 0; this.tz = 0;
      const small = Math.min(w, h) < 520, top = (aspect > 1.05 ? 84 : 128) * (small && aspect > 1 ? 0.6 : 1), side = 14, bottom = small ? 26 : 34;
      const bounds = () => {
        const b = [1e9, 1e9, -1e9, -1e9];
        for (const p of FIT) { const s = this.project(p[0], p[1], p[2]); b[0] = Math.min(b[0], s.x); b[1] = Math.min(b[1], s.y); b[2] = Math.max(b[2], s.x); b[3] = Math.max(b[3], s.y); }
        return b;
      };
      this.dist = 60;
      for (let i = 0; i < 14; i++) { // converge on the closest framing that fits
        let b = bounds();
        const k = Math.max((b[2] - b[0]) / (w - side * 2), (b[3] - b[1]) / (h - top - bottom));
        this.dist = clamp(this.dist * lerp(1, k, 0.85), 8, 160);
        b = bounds();
        this.slide(w / 2 - (b[0] + b[2]) / 2, top + (h - top - bottom) / 2 - (b[1] + b[3]) / 2);
      }
      this.fitDist = this.dist;
      this.home = { tx: this.tx, tz: this.tz, yaw: this.yaw, pitch: this.pitch };
      this.cine = cineWas;
    },
    // Re-frames for the new size but keeps the player's own zoom and pan — a
    // phone's address bar sliding away counts as a resize too.
    onResize(w, h) {
      const z = this.zoom, dx = this.tx - this.home.tx, dz = this.tz - this.home.tz;
      this.fit(w, h);
      this.dist = this.fitDist / z; this.tx += dx; this.tz += dz;
      this.clampPan();
    },

    // 1 = whole ship in view, larger = closer.
    get zoom() { return this.fitDist / this.dist; },

    pose() {
      const p = { tx: this.tx, ty: this.ty, tz: this.tz, dist: this.dist, yaw: this.yaw, pitch: this.pitch, shiftX: this.shiftX, shiftY: this.shiftY };
      if (this.cine > 0 && this.cinePose) for (const k in p) p[k] = lerp(p[k], this.cinePose[k], this.cine);
      return p;
    },
    basis() {
      const p = this.pose(), cy = Math.cos(p.yaw), sy = Math.sin(p.yaw), cp = Math.cos(p.pitch), sp = Math.sin(p.pitch);
      const forward = [-sy * cp, -sp, -cy * cp], right = [cy, 0, -sy], up = [-sy * sp, cp, -cy * sp];
      const tan = Math.tan(FOV / 2) * Math.max(1, 0.72 / (this.viewportW / this.viewportH));
      return { eye: [p.tx - forward[0] * p.dist, p.ty - forward[1] * p.dist, p.tz - forward[2] * p.dist], forward, right, up, tanX: tan * this.viewportW / this.viewportH, tanY: tan, shiftX: p.shiftX, shiftY: p.shiftY };
    },
    // Column-major matrix for WebGL.
    viewProj(b, near, far) {
      const { eye: e, forward: f, right: r, up: u } = b;
      const dot = (a, c) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2];
      const sx = 1 / b.tanX, sy = 1 / b.tanY, A = (far + near) / (far - near), B = -2 * far * near / (far - near);
      const row = (v, s, sh) => [v[0] * s + f[0] * sh, v[1] * s + f[1] * sh, v[2] * s + f[2] * sh, -(dot(v, e) * s + dot(f, e) * sh)];
      const X = row(r, sx, b.shiftX), Y = row(u, sy, b.shiftY), W = [f[0], f[1], f[2], -dot(f, e)], Z = [A * W[0], A * W[1], A * W[2], A * W[3] + B];
      return new Float32Array([X[0], Y[0], Z[0], W[0], X[1], Y[1], Z[1], W[1], X[2], Y[2], Z[2], W[2], X[3], Y[3], Z[3], W[3]]);
    },

    // 3D point -> screen pixels.
    project(x, y, z, b) {
      b = b || this.basis();
      const d = [x - b.eye[0], y - b.eye[1], z - b.eye[2]], dot = (a) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2];
      const w = Math.max(0.01, dot(b.forward));
      return { x: (dot(b.right) / w / b.tanX + b.shiftX + 1) / 2 * this.viewportW, y: (1 - dot(b.up) / w / b.tanY - b.shiftY) / 2 * this.viewportH, w };
    },
    // Screen pixels -> the deck plane (y = 0).
    ground(sx, sy) {
      const b = this.basis(), nx = (sx / this.viewportW * 2 - 1 - b.shiftX) * b.tanX, ny = (1 - sy / this.viewportH * 2 - b.shiftY) * b.tanY;
      const d = [0, 1, 2].map((i) => b.forward[i] + b.right[i] * nx + b.up[i] * ny);
      const t = -b.eye[1] / Math.min(d[1], -0.02);
      return { x: b.eye[0] + d[0] * t, z: b.eye[2] + d[2] * t };
    },

    worldToScreen(x, y, height) {
      const g = PATH.toBoard(x, y);
      return this.project(g.x, height || 0, g.z);
    },
    screenToWorld(sx, sy) {
      const g = this.ground(sx, sy);
      return PATH.fromBoard(g.x, g.z);
    },

    // Moves the picture by dx,dy pixels, keeping the deck stuck to the finger.
    slide(dx, dy) {
      const cx = this.viewportW / 2, cy = this.viewportH / 2, a = this.ground(cx, cy), b = this.ground(cx + dx, cy + dy);
      this.tx -= b.x - a.x; this.tz -= b.z - a.z;
    },
    panBy(dx, dy) { this.slide(dx, dy); this.clampPan(); },
    zoomAround(factor, sx, sy) {
      const before = this.ground(sx, sy);
      this.dist = clamp(this.dist / factor, this.fitDist * 0.24, this.fitDist);
      const after = this.ground(sx, sy);
      this.tx += before.x - after.x; this.tz += before.z - after.z;
      this.clampPan();
    },
    rotateBy(dYaw, dPitch) {
      this.yaw += dYaw;
      this.pitch = clamp(this.pitch + dPitch, 0.42, 1.38);
    },
    // The further in you are, the further you may roam from the home framing.
    clampPan() {
      const k = clamp(1.35 * (1 - this.dist / this.fitDist), 0, 1);
      this.tx = clamp(this.tx, this.home.tx - 11 * k, this.home.tx + 12 * k);
      this.tz = clamp(this.tz, this.home.tz - 7 * k, this.home.tz + 7 * k);
    }
  };

  window.Game.Camera = Camera;
})();
