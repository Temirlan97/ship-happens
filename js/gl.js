// A tiny hand-written WebGL2 renderer — no libraries. Everything on screen is
// built from five instanced primitives (rounded box, cylinder/cone, torus,
// quad, plus one custom hull mesh), so a whole character is just a few dozen
// `d.box(...)` calls and the entire scene is ~15 draw calls per pass.
//
//   Game.GL.create(canvas)  -> renderer (or null when WebGL2 is unavailable)
//   Game.GL.Drawer          -> immediate-mode recorder used by js/models.js
//
// The Drawer never touches WebGL itself (it only fills Float32Arrays), which
// is what lets the tests run every model function in jsdom.
(function () {
  const STRIDE = 24; // floats per instance: 3 matrix rows, params, colour+emissive, extras
  const KINDS = ['boxHi', 'boxLo', 'cyl', 'torus', 'quad'];

  // ------------------------------------------------------------- colours --
  const colorCache = new Map();
  function rgb(hex) {
    if (Array.isArray(hex)) return hex;
    let c = colorCache.get(hex);
    if (!c) {
      const n = parseInt(hex.slice(1, 7), 16);
      const lin = (v) => Math.pow(v / 255, 2.2);
      c = [lin((n >> 16) & 255), lin((n >> 8) & 255), lin(n & 255)];
      colorCache.set(hex, c);
    }
    return c;
  }

  // ------------------------------------------------------------- Drawer --
  class Bucket {
    constructor() { this.data = new Float32Array(STRIDE * 128); this.n = 0; }
    next() {
      if ((this.n + 1) * STRIDE > this.data.length) {
        const bigger = new Float32Array(this.data.length * 2);
        bigger.set(this.data);
        this.data = bigger;
      }
      return this.n++ * STRIDE;
    }
  }

  class Drawer {
    constructor() {
      this.layers = [0, 1].map(() => KINDS.map(() => new Bucket()));
      this.stack = [];
      this.right = [1, 0, 0]; this.up = [0, 1, 0]; // camera basis, for billboards
      this.reset();
    }
    reset() {
      this.layers.forEach((l) => l.forEach((b) => { b.n = 0; }));
      this.m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
      this.stack.length = 0;
      this.layer = 0; this.flash = 0; this.gray = 0; this.spec = 0.25;
    }
    save() { this.stack.push(this.m.slice()); return this; }
    restore() { this.m = this.stack.pop(); return this; }
    at(x, y, z) {
      const m = this.m;
      m[3] += m[0] * x + m[1] * y + m[2] * z;
      m[7] += m[4] * x + m[5] * y + m[6] * z;
      m[11] += m[8] * x + m[9] * y + m[10] * z;
      return this;
    }
    // Rotation mixing columns i and j.
    _rot(i, j, a) {
      const m = this.m, c = Math.cos(a), s = Math.sin(a);
      for (let r = 0; r < 12; r += 4) {
        const p = m[r + i], q = m[r + j];
        m[r + i] = p * c + q * s; m[r + j] = q * c - p * s;
      }
      return this;
    }
    rx(a) { return this._rot(1, 2, a); }
    ry(a) { return this._rot(2, 0, a); }
    rz(a) { return this._rot(0, 1, a); }
    sc(x, y, z) {
      if (y === undefined) { y = x; z = x; }
      const m = this.m;
      for (let r = 0; r < 12; r += 4) { m[r] *= x; m[r + 1] *= y; m[r + 2] *= z; }
      return this;
    }
    _emit(kind, x, y, z, p0, p1, p2, p3, color, e, pattern) {
      const b = this.layers[this.layer][kind], o = b.next(), a = b.data, m = this.m, c = rgb(color);
      a[o] = m[0]; a[o + 1] = m[1]; a[o + 2] = m[2]; a[o + 3] = m[3] + m[0] * x + m[1] * y + m[2] * z;
      a[o + 4] = m[4]; a[o + 5] = m[5]; a[o + 6] = m[6]; a[o + 7] = m[7] + m[4] * x + m[5] * y + m[6] * z;
      a[o + 8] = m[8]; a[o + 9] = m[9]; a[o + 10] = m[10]; a[o + 11] = m[11] + m[8] * x + m[9] * y + m[10] * z;
      a[o + 12] = p0; a[o + 13] = p1; a[o + 14] = p2; a[o + 15] = p3;
      a[o + 16] = c[0]; a[o + 17] = c[1]; a[o + 18] = c[2]; a[o + 19] = e || 0;
      a[o + 20] = this.spec; a[o + 21] = pattern || 0; a[o + 22] = this.flash; a[o + 23] = this.gray;
      return this;
    }
    // Box centred at x,y,z with full size w,h,d and corner radius r.
    box(x, y, z, w, h, d, color, r, e, pattern) {
      const max = Math.min(w, h, d) / 2;
      r = r === undefined ? Math.min(0.02, max * 0.6) : Math.min(r, max);
      return this._emit(r > 0.055 ? 0 : 1, x, y, z, w / 2, h / 2, d / 2, r, color, e, pattern);
    }
    ball(x, y, z, r, color, e) { return this._emit(r > 0.045 ? 0 : 1, x, y, z, r, r, r, r, color, e); }
    ell(x, y, z, rx, ry, rz, color, e) {
      this.save().at(x, y, z).sc(rx, ry, rz);
      this._emit(Math.max(rx, ry, rz) > 0.05 ? 0 : 1, 0, 0, 0, 1, 1, 1, 1, color, e);
      return this.restore();
    }
    cyl(x, y, z, rb, rt, h, color, e, pattern) { return this._emit(2, x, y, z, rb, rt, h / 2, 0, color, e, pattern); }
    torus(x, y, z, R, r, color, e) { return this._emit(3, x, y, z, R, r, 0, 0, color, e); }
    // Capsule between two points.
    limb(x1, y1, z1, x2, y2, z2, r, color, e) {
      const dx = x2 - x1, dy = y2 - y1, dz = z2 - z1, len = Math.hypot(dx, dy, dz) || 1e-4;
      const yaw = Math.atan2(dx, dz), tilt = Math.acos(Math.max(-1, Math.min(1, dy / len)));
      this.save().at((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2).ry(yaw).rx(tilt);
      this._emit(r > 0.05 ? 0 : 1, 0, 0, 0, r, len / 2 + r, r, r, color, e);
      return this.restore();
    }
    // Text/label quad: `cell` indexes the renderer's text atlas.
    label(x, y, z, w, h, cell, color, e) { return this._emit(4, x, y, z, w / 2, h / 2, cell, 0, color, e, 7); }
    // Additive soft glow, always facing the camera.
    glow(x, y, z, size, color, strength) {
      const m = this.m, wx = m[3] + m[0] * x + m[1] * y + m[2] * z, wy = m[7] + m[4] * x + m[5] * y + m[6] * z, wz = m[11] + m[8] * x + m[9] * y + m[10] * z;
      const R = this.right, U = this.up, layer = this.layer;
      this.save();
      this.m = [R[0], U[0], 0, wx, R[1], U[1], 0, wy, R[2], U[2], 1, wz];
      this.layer = 1;
      this._emit(4, 0, 0, 0, size, size, 0, 0, color, strength === undefined ? 1 : strength, 6);
      this.layer = layer;
      return this.restore();
    }
  }

  // ----------------------------------------------------------- geometry --
  // A sphere whose octants are pulled apart: aPos holds the corner sign, aNor
  // the sphere normal, so one mesh is every box, pill, capsule and ball.
  function roundedBoxGeo(n) {
    const pos = [], nor = [], idx = [], rows = [], half = Math.PI / 2;
    const lats = [], lons = [];
    for (let i = 0; i <= n; i++) lats.push([half * i / n, 1]);
    for (let i = 0; i <= n; i++) lats.push([half + half * i / n, -1]);
    for (let q = 0; q < 4; q++) for (let i = 0; i <= n; i++) lons.push([q * half + half * i / n, q]);
    lons.push([Math.PI * 2, 0]);
    const sx = [1, -1, -1, 1], sz = [1, 1, -1, -1];
    lats.forEach(([a, sy]) => {
      const row = [];
      lons.forEach(([b, q]) => {
        row.push(pos.length / 3);
        pos.push(sx[q], sy, sz[q]);
        nor.push(Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b));
      });
      rows.push(row);
    });
    for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < lons.length - 1; j++) {
      const a = rows[i][j], b = rows[i][j + 1], c = rows[i + 1][j], d = rows[i + 1][j + 1];
      idx.push(a, b, c, b, d, c);
    }
    const k = n + 1, top = rows[0], bot = rows[rows.length - 1];
    idx.push(top[0], top[2 * k], top[k], top[0], top[3 * k], top[2 * k]);
    idx.push(bot[0], bot[k], bot[2 * k], bot[0], bot[2 * k], bot[3 * k]);
    return { pos, nor, idx };
  }
  function cylinderGeo(n) {
    const pos = [], nor = [], idx = [];
    for (let i = 0; i <= n; i++) {
      const a = i / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      pos.push(c, -1, s, c, 1, s); nor.push(c, 0, s, c, 0, s);
      if (i < n) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    [-1, 1].forEach((y) => {
      const c0 = pos.length / 3;
      pos.push(0, y, 0); nor.push(0, y, 0);
      for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2; pos.push(Math.cos(a), y, Math.sin(a)); nor.push(0, y, 0); }
      for (let i = 1; i <= n; i++) idx.push(c0, c0 + i, c0 + i + 1);
    });
    return { pos, nor, idx };
  }
  function torusGeo(n, k) {
    const pos = [], nor = [], idx = [];
    for (let i = 0; i <= n; i++) for (let j = 0; j <= k; j++) {
      const a = i / n * Math.PI * 2, b = j / k * Math.PI * 2;
      pos.push(Math.cos(a), 0, Math.sin(a));
      nor.push(Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b));
      if (i < n && j < k) { const p = i * (k + 1) + j; idx.push(p, p + 1, p + k + 1, p + 1, p + k + 2, p + k + 1); }
    }
    return { pos, nor, idx };
  }

  // ---- the ship's hull: half-width as a function of x, shared (in JS and
  // GLSL) by the mesh, the deck outline and the foam line in the water ----
  const HULL = { stern: -11.6, bow: 14.6, shoulder: 7.6, width: 5.75, waterY: -1.55 };
  function hullHalfWidth(x) {
    if (x > HULL.shoulder) {
      const t = Math.min(1, (x - HULL.shoulder) / (HULL.bow - HULL.shoulder));
      return HULL.width * Math.pow(Math.max(0, 1 - t * t), 0.62);
    }
    const s = Math.max(0, (-7 - x) / 4.6);
    return HULL.width - 0.75 * s * s;
  }
  // aNor.w-ish material id is smuggled through aPos→pattern via a third
  // attribute; kept simple by storing it in aMat.
  function hullGeo() {
    const pos = [], nor = [], idx = [], mat = [];
    const N = 72, xs = [];
    for (let i = 0; i <= N; i++) { const t = i / N; xs.push(HULL.stern + (HULL.bow - HULL.stern) * (1 - Math.pow(1 - t, 1.5))); }
    const strip = (profile, m) => { // profile(x, side) -> list of [x,y,z] down the section
      [1, -1].forEach((side) => {
        const base = pos.length / 3, sections = xs.map((x) => profile(x, side)), K = sections[0].length;
        sections.forEach((sec, i) => sec.forEach((p, k) => {
          const a = sections[Math.max(0, i - 1)][k], b = sections[Math.min(N, i + 1)][k];
          const c = sec[Math.max(0, k - 1)], d = sec[Math.min(K - 1, k + 1)];
          const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - c[0], d[1] - c[1], d[2] - c[2]];
          let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
          const l = Math.hypot(...n) || 1; n = n.map((q) => q / l * side * (m === 2 ? -1 : 1));
          if (m === 1 || m === 3) n = [0, 1, 0];
          pos.push(...p); nor.push(...n); mat.push(m);
          if (i < N && k < K - 1) { const q = base + i * K + k; idx.push(q, q + 1, q + K, q + 1, q + K + 1, q + K); }
        }));
      });
    };
    const top = (x) => 0.34 + 0.5 * Math.pow(Math.max(0, (x - 6) / 8.6), 2) + 0.2 * Math.pow(Math.max(0, (-7 - x) / 4.6), 2);
    const inner = (x) => Math.max(0, hullHalfWidth(x) - 0.2);
    strip((x, s) => { // outer skin, raked at the bow
      const out = [];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8, w = hullHalfWidth(x) * (1 - 0.3 * t * t), rake = Math.pow(Math.max(0, (x - 4) / 10.6), 2) * 2.6 * t;
        out.push([x - rake, top(x) + (-2.5 - top(x)) * t, w * s]);
      }
      return out;
    }, 0);
    strip((x, s) => [[x, top(x), hullHalfWidth(x) * s], [Math.min(x, HULL.bow - 0.25), top(x), inner(x) * s]], 1);
    strip((x, s) => [[Math.min(x, HULL.bow - 0.25), top(x), inner(x) * s], [Math.min(x, HULL.bow - 0.25), -0.02, inner(x) * s]], 2);
    strip((x, s) => [[Math.min(x, HULL.bow - 0.25), 0, inner(x) * s], [Math.min(x, HULL.bow - 0.25), 0, 0]], 3);
    // transom
    const b = pos.length / 3, w = hullHalfWidth(HULL.stern), y = top(HULL.stern);
    [[y, w], [y, -w], [-2.5, w * 0.7], [-2.5, -w * 0.7]].forEach(([py, pz]) => { pos.push(HULL.stern, py, pz); nor.push(-1, 0, 0); mat.push(0); });
    idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    return { pos, nor, idx, mat };
  }

  // ------------------------------------------------------------ shaders --
  const HEAD = '#version 300 es\nprecision highp float;\nprecision highp int;\n';
  const VS_CORE = `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in float aMat;
layout(location=3) in vec4 i0; layout(location=4) in vec4 i1; layout(location=5) in vec4 i2;
layout(location=6) in vec4 iP; layout(location=7) in vec4 iC; layout(location=8) in vec4 iX;
uniform int uKind;
void shape(out vec3 p, out vec3 n){
  if(uKind<=1){ p=aPos*(iP.xyz-iP.w)+aNor*iP.w; n=aNor; }
  else if(uKind==2){ float r=mix(iP.x,iP.y,aPos.y*.5+.5); p=vec3(aPos.x*r,aPos.y*iP.z,aPos.z*r);
    n=aNor.y==0.?normalize(vec3(aNor.x,(iP.x-iP.y)/max(2.*iP.z,1e-4),aNor.z)):aNor; }
  else if(uKind==3){ p=aPos*iP.x+aNor*iP.y; n=aNor; }
  else if(uKind==4){ p=vec3(aPos.xy*iP.xy,0.); n=vec3(0.,0.,1.); }
  else { p=aPos; n=aNor; }
}
vec3 world(vec3 p){ return uKind==5?p:vec3(dot(i0.xyz,p)+i0.w,dot(i1.xyz,p)+i1.w,dot(i2.xyz,p)+i2.w); }
`;
  const VS_MAIN = HEAD + VS_CORE + `
uniform mat4 uVP;
out vec3 vW; out vec3 vN; out vec3 vL; out vec3 vLN; out vec2 vUV; flat out vec4 vC; flat out vec4 vX; flat out vec4 vP; out float vMat;
void main(){
  vec3 p,n; shape(p,n); vW=world(p); vL=p; vLN=n; vUV=aPos.xy*.5+.5; vMat=aMat;
  if(uKind==5){ vN=n; vC=vec4(1.,1.,1.,0.); vX=vec4(.35,8.,0.,0.); vP=vec4(0.); }
  else {
    vec3 s=vec3(i0.x*i0.x+i1.x*i1.x+i2.x*i2.x,i0.y*i0.y+i1.y*i1.y+i2.y*i2.y,i0.z*i0.z+i1.z*i1.z+i2.z*i2.z);
    vec3 q=n/max(s,1e-9); vN=vec3(dot(i0.xyz,q),dot(i1.xyz,q),dot(i2.xyz,q)); vC=iC; vX=iX; vP=iP;
  }
  gl_Position=uVP*vec4(vW,1.);
}`;
  const VS_SHADOW = HEAD + VS_CORE + `uniform mat4 uVP; void main(){ vec3 p,n; shape(p,n); gl_Position=uVP*vec4(world(p),1.); }`;
  const FS_SHADOW = HEAD + 'out vec4 o; void main(){ o=vec4(1.); }';

  const GLSL_ENV = `
uniform vec3 uEye,uSunDir,uSunCol,uSkyAmb,uGndAmb,uSkyTop,uSkyHor,uSeaDeep,uSeaLit; uniform float uTime,uNight,uStorm;
uniform mat4 uSVP; uniform highp sampler2DShadow uShadow;
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*noise(p); p=p*2.03+17.; a*=.5; } return s; }
float shadowAt(vec3 w){
  vec4 q=uSVP*vec4(w,1.); vec3 c=q.xyz*.5+.5; if(c.x<0.||c.x>1.||c.y<0.||c.y>1.||c.z>1.) return 1.;
  float s=0.; const float t=1./2048.;
  for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) s+=texture(uShadow,vec3(c.xy+vec2(x,y)*t*1.3,c.z-.0012));
  return s/9.;
}
vec3 skyColor(vec3 d){
  float h=max(d.y,0.); vec3 c=mix(uSkyHor,uSkyTop,pow(min(h*1.9,1.),.62));
  float s=max(dot(d,uSunDir),0.); c+=uSunCol*(pow(s,900.)*7.+pow(s,24.)*.16+pow(s,5.)*.07)*(1.-uStorm*.8);
  return c;
}
`;
  const FS_MAIN = HEAD + GLSL_ENV + `
in vec3 vW; in vec3 vN; in vec3 vL; in vec3 vLN; in vec2 vUV; flat in vec4 vC; flat in vec4 vX; flat in vec4 vP; in float vMat;
uniform vec4 uLp[8]; uniform vec4 uLc[8]; uniform sampler2D uAtlas; uniform int uAdd; uniform float uDirect;
out vec4 o;
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
void main(){
  vec3 N=normalize(vN), V=normalize(uEye-vW), base=vC.rgb; float em=vC.a, spec=vX.x;
  int pat=int(floor(vX.y+.001)); float seed=fract(vX.y);
  if(uAdd==1){
    float a=1.;
    if(pat==6){ float r=length(vUV*2.-1.); a=pow(max(0.,1.-r),2.2); }
    else if(pat==5){ a=.25+.75*pow(1.-abs(dot(N,V)),2.); a*=.75+.25*sin(vW.y*60.-uTime*6.); }
    else if(pat==9){ a=smoothstep(-vP.z,vP.z,-vL.y); a*=a; }
    o=vec4(base*em*a,0.); return;
  }
  if(pat==7){ float cell=vP.z; vec2 uv=vec2((mod(cell,2.)+vUV.x)*.5,1.-(floor(cell/2.)+1.-vUV.y)/8.);
    uv.y=(floor(cell/2.)+(1.-vUV.y))/8.; float a=texture(uAtlas,uv).a; if(a<.4) discard; if(!gl_FrontFacing) N=-N; }
  if(pat==1){ // deck planks
    float row=vW.z*2.6; float id=floor(row), f=fract(row); float off=hash(vec2(id,3.))*7.;
    float seg=floor((vW.x+off)/3.2), sf=fract((vW.x+off)/3.2)*3.2; float tone=hash(vec2(id,seg));
    base*=.86+.26*tone; base=mix(base,base*vec3(1.08,.96,.84),noise(vec2(vW.x*1.5,vW.z*22.)));
    base*=mix(.52,1.,smoothstep(.0,.06,f)*smoothstep(1.,.94,f))*mix(.6,1.,smoothstep(0.,.035,sf));
  } else if(pat==2){ // corrugated steel
    float c=abs(vLN.z)>.5?vL.x:vL.z; if(abs(vLN.y)<.5){ float s=sin(c*46.); base*=.86+.14*s; }
    base*=.92+.12*noise(vL.xy*9.+seed*40.);
  } else if(pat==3){ // code on a screen
    vec2 g=vec2(vL.x/(vP.x)*.5+.5, vL.y/(vP.y)*.5+.5); if(vLN.z>.7){
      float ln=floor(g.y*9.-uTime*(.5+seed)); float w=.25+.6*hash(vec2(ln,seed*91.)); float ind=.08+.18*floor(hash(vec2(ln,seed*17.))*3.)/2.;
      float on=step(ind,g.x)*step(g.x,min(.92,ind+w*.7))*step(.3,fract(g.y*9.-uTime*(.5+seed)))*step(.12,hash(vec2(ln,5.)));
      vec3 hue=.6+.4*cos(6.28*(hash(vec2(ln,2.))*.5+seed)+vec3(0.,2.,4.)); base=mix(base*.12,hue,on); em=mix(.5,2.1,on); }
  } else if(pat==4){ // grass-green putting turf / rug weave
    base*=.82+.3*noise(vW.xz*26.);
  } else if(pat==8){ // the hull, by material strip
    int m=int(vMat+.5);
    if(m==0){ float y=vW.y+sin(vW.x*.0)*0.; base=y>-.02?vec3(.93,.90,.82):y>-.16?vec3(.95,.55,.08):y>-1.28?vec3(.72,.055,.045):y>-1.42?vec3(.9,.88,.8):vec3(.025,.045,.12);
      float pl=fract(vW.y*3.2+.1); base*=mix(.8,1.,smoothstep(0.,.05,pl)); spec=.55; }
    else if(m==1){ base=vec3(.95,.92,.84); }
    else if(m==2){ base=vec3(.80,.74,.62); }
    else { float row=vW.z*2.6; float id=floor(row), f=fract(row); float off=hash(vec2(id,3.))*7.;
      float seg=floor((vW.x+off)/3.2), sf=fract((vW.x+off)/3.2)*3.2; float tone=hash(vec2(id,seg));
      base=mix(vec3(.46,.21,.075),vec3(.66,.36,.145),tone); base*=.86+.28*noise(vec2(vW.x*1.7,vW.z*24.));
      base*=mix(.42,1.,smoothstep(.0,.07,f)*smoothstep(1.,.93,f))*mix(.5,1.,smoothstep(0.,.04,sf)); spec=.22; }
  }
  float sh=uDirect>.5?1.:shadowAt(vW+N*.03);
  float ndl=dot(N,uSunDir), d=max(ndl,0.)*.88+max(ndl*.5+.5,0.)*.12; d*=mix(.12,1.,sh);
  vec3 L=mix(uGndAmb,uSkyAmb,N.y*.5+.5);
  if(uDirect<.5&&vW.y>-.3) L*=mix(.58,1.,smoothstep(-.02,.42,vW.y+max(N.y,0.)*.42));
  L+=uSunCol*d;
  vec3 sp=uSunCol*pow(max(dot(N,normalize(uSunDir+V)),0.),46.)*spec*sh*1.4;
  for(int i=0;i<8;i++){ if(uLc[i].w<=0.) continue; vec3 q=uLp[i].xyz-vW; float r=length(q); float a=max(0.,1.-r/uLp[i].w); a*=a;
    L+=uLc[i].rgb*a*(max(dot(N,q/max(r,.01)),0.)*.8+.2); }
  float fr=pow(1.-max(dot(N,V),0.),3.);
  vec3 c=base*L+sp+uSkyAmb*fr*(.16+spec*.35)*(.4+.6*sh);
  c+=base*em*1.5;
  c=mix(c,vec3(1.7),vX.z); float g=dot(c,vec3(.3,.55,.15)); c=mix(c,vec3(g)*vec3(.75,.82,.95),vX.w);
  if(uDirect>.5){ o=vec4(pow(aces(c*.92),vec3(1./2.2)),1.); return; }
  float fog=1.-exp(-max(0.,length(uEye-vW)-48.)*.007); c=mix(c,uSkyHor,clamp(fog,0.,1.));
  o=vec4(c,1.);
}`;

  const WAVES = `
uniform float uChop;
float hullW(float x){ if(x>7.6){ float t=min(1.,(x-7.6)/7.); return 5.75*pow(max(0.,1.-t*t),.62);} float s=max(0.,(-7.-x)/4.6); return 5.75-.75*s*s; }
vec3 wave(vec2 p){ // height, dx, dz
  vec3 r=vec3(0.); vec2 q=p+vec2(uTime*2.6,0.);
  vec4 A=vec4(.16,.11,.07,.045)*uChop;
  vec2 k; float a;
  k=vec2(.34,.16); a=dot(q,k)+uTime*.5; r+=A.x*vec3(sin(a),cos(a)*k);
  k=vec2(-.28,.52); a=dot(q,k)+uTime*.9; r+=A.y*vec3(sin(a),cos(a)*k);
  k=vec2(.85,-.55); a=dot(q,k)+uTime*1.2; r+=A.z*vec3(sin(a),cos(a)*k);
  k=vec2(.6,1.5); a=dot(q,k)-uTime*1.5; r+=A.w*vec3(sin(a),cos(a)*k);
  return r;
}`;
  const VS_SEA = HEAD + 'layout(location=0) in vec3 aPos; uniform mat4 uVP; uniform vec3 uCenter; uniform float uTime,uLevel; out vec3 vW;' + WAVES + `
void main(){ vec2 p=aPos.xz+uCenter.xz; vec3 w=wave(p); vW=vec3(p.x,uLevel+w.x,p.y); gl_Position=uVP*vec4(vW,1.); }`;
  const FS_SEA = HEAD + GLSL_ENV + WAVES + `
in vec3 vW; out vec4 o; uniform vec4 uLp[8]; uniform vec4 uLc[8];
float cells(vec2 p){ vec2 i=floor(p),f=fract(p); float a=9.,b=9.;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); vec2 h=vec2(hash(i+g),hash(i+g+31.7)); h=.5+.42*sin(uTime*.9+6.28*h); float d=length(g+h-f); if(d<a){b=a;a=d;} else if(d<b) b=d; }
  return b-a; }
void main(){
  vec2 p=vW.xz, q=p+vec2(uTime*2.6,0.); vec3 w=wave(p); float dist=length(uEye-vW);
  float det=exp(-dist*.018);
  vec2 rip=vec2(noise(q*1.9+uTime*.5)-noise(q*1.9+vec2(.35,0.)+uTime*.5),noise(q*1.9+uTime*.5)-noise(q*1.9+vec2(0.,.35)+uTime*.5))*.55*det;
  vec3 N=normalize(vec3(-w.y+rip.x,1.,-w.z+rip.y)), V=normalize(uEye-vW);
  float sh=shadowAt(vW), ndl=max(dot(N,uSunDir),0.);
  float fr=.03+.97*pow(1.-max(dot(N,V),0.),5.);
  vec3 body=mix(uSeaDeep,uSeaLit,clamp(.36+w.x*1.5+.45*(noise(q*.16)-.5)+rip.x*.8,0.,1.));
  float caus=smoothstep(.10,.0,cells(q*.62+fbm(q*.4)*.8)); body+=uSeaLit*caus*.34*det*(1.-uStorm*.5);
  body*=mix(.55,1.,sh);
  vec3 R=reflect(-V,N); R.y=abs(R.y); vec3 c=mix(body,skyColor(R),fr*.75);
  c+=uSunCol*pow(max(dot(N,normalize(uSunDir+V)),0.),220.)*1.6*sh*(1.-uStorm);
  c+=uSunCol*step(.985,noise(q*7.+uTime))*step(.35,ndl)*det*.55*sh*(1.-uStorm);
  // foam: hull line, bow wave, wake
  float cx=clamp(p.x,-11.7,12.6), hw=hullW(cx)*.84, side=abs(p.y)-hw;
  float d=p.x==cx?side:length(vec2(p.x-cx,max(0.,side)));
  float n=fbm(q*vec2(1.1,1.7)+vec2(uTime*.6,0.));
  d=mix(d,abs(d)*1.6,smoothstep(-1.3,-.3,vW.y-w.x));
  float foam=smoothstep(.95,.0,d+ (n-.5)*1.5);
  float aft=max(0.,-11.-p.x), wk=abs(p.y)-(3.6+aft*.09); float wake=smoothstep(1.6,-1.8,wk)*exp(-aft*.03)*step(.001,aft);
  foam=max(foam,wake*smoothstep(.42,.66,fbm(q*vec2(.55,1.25)))*1.);
  float v=abs(abs(p.y)-(13.2-p.x)*.42-.2); float vk=smoothstep(.75,0.,v+(n-.5)*1.2)*smoothstep(13.4,10.5,p.x)*exp(-(13.4-p.x)*.045)*step(hw,abs(p.y));
  foam=max(foam,vk*.8);
  foam=max(foam,smoothstep(.30,.46,w.x*uChop*.6+ (n-.62)*.6)*smoothstep(.40,.66,fbm(q*vec2(1.6,4.)))*uStorm*.8);
  foam=smoothstep(.35,.62,foam);
  c=mix(c,(uSkyAmb*1.1+uSunCol*.62*mix(.35,1.,sh))*.92,foam*.9);
  for(int i=0;i<8;i++){ if(uLc[i].w<=0.) continue; vec3 l=uLp[i].xyz-vW; float a=max(0.,1.-length(l)/(uLp[i].w*1.7)); c+=uLc[i].rgb*a*a*(.10+foam*.35); }
  float fog=1.-exp(-max(0.,dist-48.)*.0075); c=mix(c,uSkyHor,clamp(fog,0.,1.));
  o=vec4(c,1.);
}`;
  const VS_TRI = HEAD + 'out vec2 uv; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); uv=p; gl_Position=vec4(p*2.-1.,1.,1.); }';
  const FS_SKY = HEAD + GLSL_ENV + `
in vec2 uv; out vec4 o; uniform vec3 uR,uU,uF; uniform vec4 uProj;
void main(){ vec2 n=uv*2.-1.; vec3 d=normalize(uF+uR*(n.x-uProj.z)*uProj.x+uU*(n.y-uProj.w)*uProj.y);
  vec3 c=skyColor(d);
  if(d.y>.0){ vec2 q=d.xz/(d.y+.16);
    float cl=fbm(q*1.15+vec2(-uTime*.012,uTime*.004)); cl=smoothstep(.50-uStorm*.28,.80,cl+.05)*smoothstep(.0,.14,d.y);
    vec3 lit=mix(uSkyHor*1.05+uSunCol*.10,vec3(.07,.09,.13),uStorm*.75); c=mix(c,lit,cl*.78);
    vec2 g=q*46.; float st=step(.988,hash(floor(g)))*smoothstep(.42,.0,length(fract(g)-.5)); c+=st*uNight*(1.-uStorm)*(1.-cl)*(.6+.6*sin(uTime*2.+hash(floor(g))*40.));
    float au=fbm(vec2(q.x*1.3+uTime*.05,q.y*.35)); c+=uNight*(1.-uStorm)*smoothstep(.45,.75,au)*smoothstep(.02,.2,d.y)*smoothstep(.8,.2,d.y)*mix(vec3(.05,.75,.5),vec3(.5,.2,.9),noise(q*1.5))*.42;
  }
  o=vec4(c,1.); }`;
  const FS_DOWN = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D t; uniform vec2 px; uniform float uFirst;
void main(){ vec3 c=texture(t,uv).rgb*4.; c+=texture(t,uv+px*vec2(1,1)).rgb+texture(t,uv+px*vec2(-1,1)).rgb+texture(t,uv+px*vec2(1,-1)).rgb+texture(t,uv+px*vec2(-1,-1)).rgb; c/=8.;
  if(uFirst>.5){ c=min(c,vec3(9.)); float l=max(c.r,max(c.g,c.b)); c*=max(0.,l-1.0)/max(l,1e-3); } o=vec4(c,1.); }`;
  const FS_UP = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D t; uniform vec2 px;
void main(){ vec3 c=vec3(0.); for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) c+=texture(t,uv+px*vec2(x,y)).rgb*(x==0?2.:1.)*(y==0?2.:1.); o=vec4(c/16.,1.); }`;
  const FS_FINAL = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D t,b; uniform float uBloom,uVig,uTime,uHurt,uExpo;
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
void main(){ vec3 c=texture(t,uv).rgb+texture(b,uv).rgb*uBloom; c*=uExpo; vec2 q=uv-.5; float v=dot(q,q);
  c*=1.-v*uVig; c=aces(c*.82); float l=dot(c,vec3(.3,.59,.11)); c=mix(vec3(l),c,1.14);
  c=pow(max(c,0.),vec3(1./2.2)); c=mix(c,vec3(.85,.10,.08),uHurt*smoothstep(.12,.5,v)*.8);
  c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.98,78.23))+uTime)*43758.5)-.5)/200.; o=vec4(c,1.); }`;

  // ----------------------------------------------------------- renderer --
  // Text atlas cells — see Drawer.label. Order is the cell index.
  const LABELS = ['BACKLOG', 'SHIP HAPPENS', 'SHIP IT', 'BUGS INSIDE', 'S.S. RUNWAY', '$', 'YOLO', 'V 1.0', 'H', 'PROD', 'HOT FIX', 'IPO?'];

  function create(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl || typeof gl.createVertexArray !== 'function') return null;
    const hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    gl.getExtension('OES_texture_float_linear');
    const FMT = hdr ? [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE];

    const compile = (type, src) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error('shader: ' + gl.getShaderInfoLog(s));
      return s;
    };
    const program = (vs, fs) => {
      const p = gl.createProgram();
      gl.attachShader(p, compile(gl.VERTEX_SHADER, vs)); gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('link: ' + gl.getProgramInfoLog(p));
      const u = {};
      for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) {
        const name = gl.getActiveUniform(p, i).name; u[name.replace('[0]', '')] = gl.getUniformLocation(p, name);
      }
      return { p, u };
    };
    const P = {
      main: program(VS_MAIN, FS_MAIN), shadow: program(VS_SHADOW, FS_SHADOW), sea: program(VS_SEA, FS_SEA), sky: program(VS_TRI, FS_SKY),
      down: program(VS_TRI, FS_DOWN), up: program(VS_TRI, FS_UP), final: program(VS_TRI, FS_FINAL)
    };
    const emptyVao = gl.createVertexArray();

    const buf = (target, data) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; };
    const makeGeo = (g) => ({
      pos: buf(gl.ARRAY_BUFFER, new Float32Array(g.pos)), nor: buf(gl.ARRAY_BUFFER, new Float32Array(g.nor)),
      mat: g.mat ? buf(gl.ARRAY_BUFFER, new Float32Array(g.mat)) : null,
      idx: buf(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(g.idx)), count: g.idx.length
    });
    const geos = [roundedBoxGeo(5), roundedBoxGeo(2), cylinderGeo(20), torusGeo(32, 8), { pos: [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], nor: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], idx: [0, 1, 2, 0, 2, 3] }].map(makeGeo);
    const bindGeo = (g) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, g.pos); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, g.nor); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
      if (g.mat) { gl.bindBuffer(gl.ARRAY_BUFFER, g.mat); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 0, 0); }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.idx);
    };
    // One uploadable copy of a Drawer's buckets.
    const makeBatch = (usage) => {
      const parts = [0, 1].map(() => geos.map((g) => {
        const vao = gl.createVertexArray(), vbo = gl.createBuffer();
        gl.bindVertexArray(vao); bindGeo(g); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
        for (let i = 0; i < 6; i++) { gl.enableVertexAttribArray(3 + i); gl.vertexAttribPointer(3 + i, 4, gl.FLOAT, false, STRIDE * 4, i * 16); gl.vertexAttribDivisor(3 + i, 1); }
        return { vao, vbo, n: 0, cap: 0, count: g.count };
      }));
      return {
        upload(d) {
          d.layers.forEach((layer, l) => layer.forEach((b, k) => {
            const p = parts[l][k]; p.n = b.n; if (!b.n) return;
            gl.bindBuffer(gl.ARRAY_BUFFER, p.vbo);
            const bytes = b.data.byteLength;
            if (bytes > p.cap) { gl.bufferData(gl.ARRAY_BUFFER, bytes, usage); p.cap = bytes; }
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, b.data, 0, b.n * STRIDE);
          }));
        },
        draw(layer, prog, skipQuads) {
          parts[layer].forEach((p, k) => {
            if (!p.n || (skipQuads && k === 4)) return;
            gl.uniform1i(prog.u.uKind, k); gl.bindVertexArray(p.vao);
            gl.drawElementsInstanced(gl.TRIANGLES, p.count, gl.UNSIGNED_SHORT, 0, p.n);
          });
        }
      };
    };
    const dynamic = makeBatch(gl.DYNAMIC_DRAW), fixed = makeBatch(gl.STATIC_DRAW), portraitBatch = makeBatch(gl.DYNAMIC_DRAW);

    const hull = makeGeo(hullGeo()), hullVao = gl.createVertexArray();
    gl.bindVertexArray(hullVao); bindGeo(hull);
    const drawHull = (prog) => { gl.uniform1i(prog.u.uKind, 5); gl.bindVertexArray(hullVao); gl.drawElements(gl.TRIANGLES, hull.count, gl.UNSIGNED_SHORT, 0); };

    // Sea: a disc with rings that widen toward the horizon.
    const sea = (() => {
      const pos = [0, 0, 0], idx = [], R = 76, S = 120;
      for (let i = 1; i <= R; i++) { const r = 0.42 * i + 260 * Math.pow(i / R, 5); for (let j = 0; j < S; j++) { const a = j / S * Math.PI * 2; pos.push(Math.cos(a) * r, 0, Math.sin(a) * r); } }
      for (let j = 0; j < S; j++) idx.push(0, 1 + j, 1 + (j + 1) % S);
      for (let i = 0; i < R - 1; i++) for (let j = 0; j < S; j++) { const a = 1 + i * S + j, b = 1 + i * S + (j + 1) % S; idx.push(a, a + S, b, b, a + S, b + S); }
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      buf(gl.ARRAY_BUFFER, new Float32Array(pos)); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      buf(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx));
      return { vao, count: idx.length };
    })();
    gl.bindVertexArray(null);

    // Text atlas: 2 x 8 cells of 512 x 128.
    const atlas = gl.createTexture();
    {
      const c = document.createElement('canvas'); c.width = 1024; c.height = 1024;
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
      LABELS.forEach((s, i) => {
        x.font = '900 104px ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Arial Black", Arial, sans-serif';
        x.save(); x.translate((i % 2) * 512 + 256, Math.floor(i / 2) * 128 + 68); const w = x.measureText(s).width; if (w > 490) x.scale(490 / w, 1); x.fillText(s, 0, 0); x.restore();
      });
      gl.bindTexture(gl.TEXTURE_2D, atlas); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    }

    const SH = 2048, shTex = gl.createTexture(), shFbo = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, shTex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SH, SH);
    [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]].forEach(([k, v]) => gl.texParameteri(gl.TEXTURE_2D, k, v));
    gl.bindFramebuffer(gl.FRAMEBUFFER, shFbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shTex, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);

    const target = (w, h) => {
      const tex = gl.createTexture(), fbo = gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, FMT[0], w, h, 0, FMT[1], FMT[2], null);
      [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(([k, v]) => gl.texParameteri(gl.TEXTURE_2D, k, v));
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return { tex, fbo, w, h };
    };
    let rt = null;
    const free = (t) => { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); };
    function resize(w, h) {
      if (rt && rt.w === w && rt.h === h) return;
      if (rt) { gl.deleteRenderbuffer(rt.col); gl.deleteRenderbuffer(rt.dep); gl.deleteFramebuffer(rt.ms); free(rt.res); rt.mips.forEach(free); }
      const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
      const ms = gl.createFramebuffer(), col = gl.createRenderbuffer(), dep = gl.createRenderbuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, ms);
      gl.bindRenderbuffer(gl.RENDERBUFFER, col); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, FMT[0], w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, col);
      gl.bindRenderbuffer(gl.RENDERBUFFER, dep); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, dep);
      const mips = []; let mw = w, mh = h;
      for (let i = 0; i < 5; i++) { mw = Math.max(2, mw >> 1); mh = Math.max(2, mh >> 1); mips.push(target(mw, mh)); }
      rt = { w, h, ms, col, dep, res: target(w, h), mips };
    }
    const bindTex = (unit, tex) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); };

    function setEnv(prog, f) {
      const u = prog.u, e = f.env;
      gl.useProgram(prog.p);
      if (u.uVP) gl.uniformMatrix4fv(u.uVP, false, f.viewProj);
      if (u.uSVP) gl.uniformMatrix4fv(u.uSVP, false, f.shadowVP);
      if (u.uEye) gl.uniform3fv(u.uEye, f.eye);
      gl.uniform3fv(u.uSunDir, e.sunDir); gl.uniform3fv(u.uSunCol, e.sun); gl.uniform3fv(u.uSkyAmb, e.amb);
      if (u.uGndAmb) gl.uniform3fv(u.uGndAmb, e.gnd);
      if (u.uSkyTop) gl.uniform3fv(u.uSkyTop, e.top);
      if (u.uSkyHor) gl.uniform3fv(u.uSkyHor, e.hor);
      if (u.uSeaDeep) gl.uniform3fv(u.uSeaDeep, e.deep);
      if (u.uSeaLit) gl.uniform3fv(u.uSeaLit, e.lit);
      if (u.uTime) gl.uniform1f(u.uTime, f.time);
      if (u.uNight) gl.uniform1f(u.uNight, e.night);
      if (u.uStorm) gl.uniform1f(u.uStorm, e.storm);
      if (u.uShadow) gl.uniform1i(u.uShadow, 0);
      if (u.uLp) { gl.uniform4fv(u.uLp, f.lightPos); gl.uniform4fv(u.uLc, f.lightCol); }
    }

    function render(f, d) {
      dynamic.upload(d);
      gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.depthMask(true); gl.depthFunc(gl.LEQUAL);
      // 1. shadow map
      gl.bindFramebuffer(gl.FRAMEBUFFER, shFbo); gl.viewport(0, 0, SH, SH); gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(P.shadow.p); gl.uniformMatrix4fv(P.shadow.u.uVP, false, f.shadowVP);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.6, 3);
      fixed.draw(0, P.shadow, true); dynamic.draw(0, P.shadow, true); drawHull(P.shadow);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      // 2. scene
      gl.bindFramebuffer(gl.FRAMEBUFFER, rt.ms); gl.viewport(0, 0, rt.w, rt.h); gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
      bindTex(0, shTex); bindTex(1, atlas);
      setEnv(P.main, f); gl.uniform1i(P.main.u.uAtlas, 1); gl.uniform1i(P.main.u.uAdd, 0); gl.uniform1f(P.main.u.uDirect, 0);
      drawHull(P.main); fixed.draw(0, P.main); dynamic.draw(0, P.main);
      setEnv(P.sea, f); gl.uniform1f(P.sea.u.uChop, f.env.chop); gl.uniform3fv(P.sea.u.uCenter, f.seaCenter); gl.uniform1f(P.sea.u.uLevel, f.seaLevel);
      gl.bindVertexArray(sea.vao); gl.drawElements(gl.TRIANGLES, sea.count, gl.UNSIGNED_SHORT, 0);
      setEnv(P.sky, f); gl.uniform3fv(P.sky.u.uR, f.right); gl.uniform3fv(P.sky.u.uU, f.up); gl.uniform3fv(P.sky.u.uF, f.forward); gl.uniform4fv(P.sky.u.uProj, f.proj);
      gl.bindVertexArray(emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
      setEnv(P.main, f); gl.uniform1i(P.main.u.uAdd, 1);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
      fixed.draw(1, P.main); dynamic.draw(1, P.main);
      gl.disable(gl.BLEND); gl.depthMask(true); gl.disable(gl.DEPTH_TEST);
      // 3. resolve + bloom + grade
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, rt.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, rt.res.fbo);
      gl.blitFramebuffer(0, 0, rt.w, rt.h, 0, 0, rt.w, rt.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindVertexArray(emptyVao);
      const pass = (prog, src, dst) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo); gl.viewport(0, 0, dst.w, dst.h); bindTex(0, src.tex);
        gl.uniform1i(prog.u.t, 0); gl.uniform2f(prog.u.px, 1 / src.w, 1 / src.h); gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      gl.useProgram(P.down.p);
      rt.mips.forEach((m, i) => { gl.uniform1f(P.down.u.uFirst, i === 0 ? 1 : 0); pass(P.down, i ? rt.mips[i - 1] : rt.res, m); });
      gl.useProgram(P.up.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = rt.mips.length - 1; i > 0; i--) pass(P.up, rt.mips[i], rt.mips[i - 1]);
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(P.final.p); bindTex(0, rt.res.tex); bindTex(1, rt.mips[0].tex);
      const u = P.final.u; gl.uniform1i(u.t, 0); gl.uniform1i(u.b, 1); gl.uniform1f(u.uBloom, 0.17); gl.uniform1f(u.uVig, 0.62); gl.uniform1f(u.uTime, f.time % 10); gl.uniform1f(u.uHurt, f.hurt || 0); gl.uniform1f(u.uExpo, f.env.expo);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // Renders a Drawer on a transparent background and copies it into a 2D
    // canvas — this is how the DOM cards get their pictures (plain canvas
    // pixels, so the site's strict img-src/style-src CSP never matters).
    const PS = 384;
    let pf = null;
    function portrait(d, f, out) {
      if (!pf) {
        const fbo = gl.createFramebuffer(), tex = gl.createTexture(), dep = gl.createRenderbuffer();
        gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, PS, PS);
        gl.bindRenderbuffer(gl.RENDERBUFFER, dep); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, PS, PS);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, dep);
        const c = document.createElement('canvas'); c.width = c.height = PS;
        pf = { fbo, px: new Uint8Array(PS * PS * 4), c, x: c.getContext('2d') };
      }
      portraitBatch.upload(d);
      gl.bindFramebuffer(gl.FRAMEBUFFER, pf.fbo); gl.viewport(0, 0, PS, PS);
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      bindTex(0, shTex); bindTex(1, atlas); setEnv(P.main, f); gl.uniform1i(P.main.u.uAtlas, 1); gl.uniform1i(P.main.u.uAdd, 0); gl.uniform1f(P.main.u.uDirect, 1);
      portraitBatch.draw(0, P.main);
      gl.readPixels(0, 0, PS, PS, gl.RGBA, gl.UNSIGNED_BYTE, pf.px);
      const img = pf.x.createImageData(PS, PS);
      for (let y = 0; y < PS; y++) img.data.set(pf.px.subarray((PS - 1 - y) * PS * 4, (PS - y) * PS * 4), y * PS * 4);
      pf.x.putImageData(img, 0, 0);
      const x = out.getContext('2d'); x.imageSmoothingQuality = 'high'; x.clearRect(0, 0, out.width, out.height); x.drawImage(pf.c, 0, 0, out.width, out.height);
    }

    return { gl, resize, render, portrait, setStatic: (d) => fixed.upload(d) };
  }

  window.Game = window.Game || {};
  window.Game.GL = { create, Drawer, rgb, HULL, hullHalfWidth, LABELS };
})();
