// Procedural mesh construction toolkit.
// Vertex layout everywhere in this project: pos(3) nrm(3) uv(2) ao(1) = 9 floats.
import { v3, m4, q4, clamp, lerp, TAU } from '../core/math.js';
import { fbm3, ridged3, worley3, noise3 } from '../core/noise.js';

export const VERT_FLOATS = 9;

export class Geo {
  constructor() { this.v = []; this.idx = []; }
  get vertexCount() { return this.v.length / VERT_FLOATS; }

  /** push a vertex, returns its index */
  vert(px, py, pz, nx = 0, ny = 1, nz = 0, u = 0, w = 0, ao = 1) {
    this.v.push(px, py, pz, nx, ny, nz, u, w, ao);
    return this.v.length / VERT_FLOATS - 1;
  }
  vertP(p, n, uv, ao = 1) { return this.vert(p[0], p[1], p[2], n[0], n[1], n[2], uv[0], uv[1], ao); }
  tri(a, b, c) { this.idx.push(a, b, c); return this; }
  quad(a, b, c, d) { this.idx.push(a, b, c, a, c, d); return this; }

  getPos(i, out = [0, 0, 0]) {
    const o = i * VERT_FLOATS;
    out[0] = this.v[o]; out[1] = this.v[o + 1]; out[2] = this.v[o + 2]; return out;
  }
  setPos(i, x, y, z) { const o = i * VERT_FLOATS; this.v[o] = x; this.v[o + 1] = y; this.v[o + 2] = z; }
  getNrm(i, out = [0, 0, 0]) {
    const o = i * VERT_FLOATS + 3;
    out[0] = this.v[o]; out[1] = this.v[o + 1]; out[2] = this.v[o + 2]; return out;
  }
  setNrm(i, x, y, z) { const o = i * VERT_FLOATS + 3; this.v[o] = x; this.v[o + 1] = y; this.v[o + 2] = z; }
  setAO(i, a) { this.v[i * VERT_FLOATS + 8] = a; }
  getAO(i) { return this.v[i * VERT_FLOATS + 8]; }

  /** Recompute smooth, area-weighted normals. */
  computeNormals() {
    const n = this.vertexCount;
    const acc = new Float32Array(n * 3);
    const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0], e1 = [0, 0, 0], e2 = [0, 0, 0], cr = [0, 0, 0];
    for (let i = 0; i < this.idx.length; i += 3) {
      const i0 = this.idx[i], i1 = this.idx[i + 1], i2 = this.idx[i + 2];
      this.getPos(i0, a); this.getPos(i1, b); this.getPos(i2, c);
      v3.sub(e1, b, a); v3.sub(e2, c, a); v3.cross(cr, e1, e2);   // magnitude = 2*area
      for (const k of [i0, i1, i2]) { acc[k * 3] += cr[0]; acc[k * 3 + 1] += cr[1]; acc[k * 3 + 2] += cr[2]; }
    }
    for (let i = 0; i < n; i++) {
      const l = Math.hypot(acc[i * 3], acc[i * 3 + 1], acc[i * 3 + 2]) || 1;
      this.setNrm(i, acc[i * 3] / l, acc[i * 3 + 1] / l, acc[i * 3 + 2] / l);
    }
    return this;
  }

  /** Split every triangle into its own vertices -> hard faceted shading (chipped stone). */
  facet() {
    const out = new Geo();
    const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0], e1 = [0, 0, 0], e2 = [0, 0, 0], nr = [0, 0, 0];
    for (let i = 0; i < this.idx.length; i += 3) {
      const i0 = this.idx[i], i1 = this.idx[i + 1], i2 = this.idx[i + 2];
      this.getPos(i0, a); this.getPos(i1, b); this.getPos(i2, c);
      v3.sub(e1, b, a); v3.sub(e2, c, a); v3.cross(nr, e1, e2); v3.normalize(nr, nr);
      const src = [i0, i1, i2], P = [a, b, c];
      const base = out.vertexCount;
      for (let k = 0; k < 3; k++) {
        const o = src[k] * VERT_FLOATS;
        out.vert(P[k][0], P[k][1], P[k][2], nr[0], nr[1], nr[2], this.v[o + 6], this.v[o + 7], this.v[o + 8]);
      }
      out.tri(base, base + 1, base + 2);
    }
    return out;
  }

  /** Weld near-duplicate vertices (grid hash). Keeps first-seen attributes. */
  weld(eps = 1e-4) {
    const map = new Map(), remap = new Int32Array(this.vertexCount);
    const out = new Geo();
    const inv = 1 / eps;
    for (let i = 0; i < this.vertexCount; i++) {
      const o = i * VERT_FLOATS;
      const key = `${Math.round(this.v[o] * inv)},${Math.round(this.v[o + 1] * inv)},${Math.round(this.v[o + 2] * inv)}`;
      if (map.has(key)) { remap[i] = map.get(key); continue; }
      const ni = out.vertexCount;
      for (let k = 0; k < VERT_FLOATS; k++) out.v.push(this.v[o + k]);
      map.set(key, ni); remap[i] = ni;
    }
    for (let i = 0; i < this.idx.length; i += 3) {
      const a = remap[this.idx[i]], b = remap[this.idx[i + 1]], c = remap[this.idx[i + 2]];
      if (a !== b && b !== c && a !== c) out.tri(a, b, c);
    }
    return out;
  }

  /** Displace along normal by fbm — weathering/erosion pass. */
  displace(amp, freq, seedOffset = 0, octaves = 4, mode = 'fbm') {
    const p = [0, 0, 0], n = [0, 0, 0];
    for (let i = 0; i < this.vertexCount; i++) {
      this.getPos(i, p); this.getNrm(i, n);
      const x = p[0] * freq + seedOffset, y = p[1] * freq + seedOffset * 1.7, z = p[2] * freq + seedOffset * 0.3;
      let d;
      if (mode === 'ridged') d = (ridged3(x, y, z, octaves) - 0.5) * 2;
      else if (mode === 'worley') d = (worley3(x, y, z) - 0.5) * 2;
      else d = fbm3(x, y, z, octaves);
      this.setPos(i, p[0] + n[0] * d * amp, p[1] + n[1] * d * amp, p[2] + n[2] * d * amp);
    }
    return this;
  }

  /** Bake a cheap cavity term into the AO slot from local curvature. */
  bakeCavity(strength = 0.65, radiusScale = 1.0) {
    const n = this.vertexCount;
    const adj = Array.from({ length: n }, () => []);
    for (let i = 0; i < this.idx.length; i += 3) {
      const t = [this.idx[i], this.idx[i + 1], this.idx[i + 2]];
      for (const a of t) for (const b of t) if (a !== b) adj[a].push(b);
    }
    const p = [0, 0, 0], q = [0, 0, 0], nr = [0, 0, 0], d = [0, 0, 0];
    const res = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const nb = adj[i];
      if (!nb.length) { res[i] = 1; continue; }
      this.getPos(i, p); this.getNrm(i, nr);
      let conv = 0, cnt = 0;
      for (const j of nb) {
        this.getPos(j, q); v3.sub(d, q, p);
        const len = v3.len(d) || 1e-6;
        conv += v3.dot(d, nr) / len;                     // >0 concave, <0 convex
        cnt++;
      }
      conv /= cnt;
      res[i] = clamp(1 - Math.max(0, conv) * strength * 2.2 * radiusScale, 0.18, 1);
    }
    for (let i = 0; i < n; i++) this.setAO(i, res[i]);
    return this;
  }

  /** Multiply AO by a caller-supplied f(pos, nrm) -> 0..1 */
  shadeAO(fn) {
    const p = [0, 0, 0], n = [0, 0, 0];
    for (let i = 0; i < this.vertexCount; i++) {
      this.getPos(i, p); this.getNrm(i, n);
      this.setAO(i, clamp(this.getAO(i) * fn(p, n), 0, 1));
    }
    return this;
  }

  transform(mat) {
    const nm = new Float32Array(9); m4.normalMat3(nm, mat);
    const p = [0, 0, 0], n = [0, 0, 0], o = [0, 0, 0];
    for (let i = 0; i < this.vertexCount; i++) {
      this.getPos(i, p); v3.transformMat4(o, p, mat); this.setPos(i, o[0], o[1], o[2]);
      this.getNrm(i, n);
      const nx = nm[0] * n[0] + nm[3] * n[1] + nm[6] * n[2];
      const ny = nm[1] * n[0] + nm[4] * n[1] + nm[7] * n[2];
      const nz = nm[2] * n[0] + nm[5] * n[1] + nm[8] * n[2];
      const l = Math.hypot(nx, ny, nz) || 1;
      this.setNrm(i, nx / l, ny / l, nz / l);
    }
    return this;
  }

  merge(other, mat = null) {
    const base = this.vertexCount;
    if (!mat) {
      for (let k = 0; k < other.v.length; k++) this.v.push(other.v[k]);
    } else {
      const nm = new Float32Array(9); m4.normalMat3(nm, mat);
      const p = [0, 0, 0], o = [0, 0, 0];
      for (let i = 0; i < other.vertexCount; i++) {
        const oi = i * VERT_FLOATS;
        p[0] = other.v[oi]; p[1] = other.v[oi + 1]; p[2] = other.v[oi + 2];
        v3.transformMat4(o, p, mat);
        const n0 = other.v[oi + 3], n1 = other.v[oi + 4], n2 = other.v[oi + 5];
        const nx = nm[0] * n0 + nm[3] * n1 + nm[6] * n2;
        const ny = nm[1] * n0 + nm[4] * n1 + nm[7] * n2;
        const nz = nm[2] * n0 + nm[5] * n1 + nm[8] * n2;
        const l = Math.hypot(nx, ny, nz) || 1;
        this.v.push(o[0], o[1], o[2], nx / l, ny / l, nz / l, other.v[oi + 6], other.v[oi + 7], other.v[oi + 8]);
      }
    }
    for (let k = 0; k < other.idx.length; k++) this.idx.push(other.idx[k] + base);
    return this;
  }

  bounds() {
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < this.vertexCount; i++) {
      const o = i * VERT_FLOATS;
      for (let k = 0; k < 3; k++) {
        mn[k] = Math.min(mn[k], this.v[o + k]);
        mx[k] = Math.max(mx[k], this.v[o + k]);
      }
    }
    return { min: mn, max: mx };
  }

  data() { return new Float32Array(this.v); }
  indices() { return new Uint32Array(this.idx); }
  get triCount() { return this.idx.length / 3; }
}

/* ============================ generators ============================ */

/** Revolve a 2-D profile [[radius, y], ...] about +Y. CCW-outward winding. */
export function lathe(profile, segs = 24, opts = {}) {
  const { arc = TAU, uScale = 1, vScale = 1, capBottom = false, capTop = false, aoFn = null } = opts;
  const g = new Geo();
  const closed = Math.abs(arc - TAU) < 1e-6;
  const cols = closed ? segs : segs + 1;
  // profile-space normals
  const pn = [];
  for (let i = 0; i < profile.length; i++) {
    const prev = profile[Math.max(0, i - 1)], next = profile[Math.min(profile.length - 1, i + 1)];
    let dx = next[0] - prev[0], dy = next[1] - prev[1];
    const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    pn.push([dy, -dx]);                        // outward for upward-going profile
  }
  let vLen = 0; const vAcc = [0];
  for (let i = 1; i < profile.length; i++) {
    vLen += Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]);
    vAcc.push(vLen);
  }
  for (let j = 0; j < profile.length; j++) {
    const [r, y] = profile[j], [nr, ny] = pn[j];
    for (let i = 0; i < cols; i++) {
      const t = (i / segs) * arc, ct = Math.cos(t), st = Math.sin(t);
      const px = r * ct, pz = r * st;
      let nx = nr * ct, nz = nr * st, nyy = ny;
      const l = Math.hypot(nx, nyy, nz) || 1;
      const ao = aoFn ? aoFn([px, y, pz], j / (profile.length - 1)) : 1;
      g.vert(px, y, pz, nx / l, nyy / l, nz / l, (i / segs) * arc * uScale, (vAcc[j] / (vLen || 1)) * vScale, ao);
    }
  }
  for (let j = 0; j < profile.length - 1; j++) {
    for (let i = 0; i < segs; i++) {
      const i0 = i, i1 = closed ? (i + 1) % cols : i + 1;
      const a = j * cols + i0, b = j * cols + i1, c = (j + 1) * cols + i1, d = (j + 1) * cols + i0;
      g.quad(a, d, c, b);
    }
  }
  if (capBottom) fanCap(g, profile[0], segs, arc, closed, -1);
  if (capTop) fanCap(g, profile[profile.length - 1], segs, arc, closed, 1);
  return g;
}

function fanCap(g, ring, segs, arc, closed, dir) {
  const [r, y] = ring;
  if (r < 1e-6) return;
  const cIdx = g.vert(0, y, 0, 0, dir, 0, 0.5, 0.5, 1);
  const first = g.vertexCount;
  const cols = closed ? segs : segs + 1;
  for (let i = 0; i < cols; i++) {
    const t = (i / segs) * arc;
    g.vert(r * Math.cos(t), y, r * Math.sin(t), 0, dir, 0, 0.5 + 0.5 * Math.cos(t), 0.5 + 0.5 * Math.sin(t), 1);
  }
  for (let i = 0; i < segs; i++) {
    const a = first + i, b = first + ((i + 1) % cols);
    if (dir > 0) g.tri(cIdx, a, b); else g.tri(cIdx, b, a);
  }
}

/** Parallel-transport frames along a polyline — no twisting. */
export function frames(path, up0 = [0, 1, 0]) {
  const n = path.length, T = [], N = [], B = [];
  for (let i = 0; i < n; i++) {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(n - 1, i + 1)];
    T.push(v3.normalize(v3.create(), v3.sub(v3.create(), b, a)));
  }
  let nrm = v3.cross(v3.create(), up0, T[0]);
  if (v3.sqrLen(nrm) < 1e-8) nrm = v3.cross(v3.create(), [1, 0, 0], T[0]);
  if (v3.sqrLen(nrm) < 1e-8) nrm = v3.cross(v3.create(), [0, 0, 1], T[0]);
  v3.normalize(nrm, nrm);
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      const axis = v3.cross(v3.create(), T[i - 1], T[i]);
      const s = v3.len(axis);
      if (s > 1e-7) {
        const ang = Math.atan2(s, v3.dot(T[i - 1], T[i]));
        v3.normalize(axis, axis);
        const q = q4.fromAxisAngle(q4.create(), axis, ang);
        nrm = v3.transformQuat(v3.create(), nrm, q);
      }
      // re-orthogonalize against drift
      v3.addScaled(nrm, nrm, T[i], -v3.dot(nrm, T[i]));
      v3.normalize(nrm, nrm);
    }
    N.push(v3.copy(v3.create(), nrm));
    B.push(v3.normalize(v3.create(), v3.cross(v3.create(), T[i], nrm)));
  }
  return { T, N, B };
}

/** Sweep a 2-D cross-section [[x,y],...] along a 3-D path. */
export function sweep(path, section, opts = {}) {
  const { closedSection = true, scaleFn = null, uScale = 1, vScale = 1, capEnds = false, aoFn = null } = opts;
  const g = new Geo();
  const { T, N, B } = frames(path, opts.up || [0, 1, 0]);
  const m = section.length;
  const cols = closedSection ? m : m;
  let vLen = 0; const vAcc = [0];
  for (let i = 1; i < path.length; i++) { vLen += v3.dist(path[i], path[i - 1]); vAcc.push(vLen); }
  for (let i = 0; i < path.length; i++) {
    const s = scaleFn ? scaleFn(i / (path.length - 1)) : 1;
    for (let j = 0; j < m; j++) {
      const [sx, sy] = section[j];
      const px = path[i][0] + N[i][0] * sx * s + B[i][0] * sy * s;
      const py = path[i][1] + N[i][1] * sx * s + B[i][1] * sy * s;
      const pz = path[i][2] + N[i][2] * sx * s + B[i][2] * sy * s;
      // section-space normal from neighbours
      const pj = section[(j - 1 + m) % m], nj = section[(j + 1) % m];
      let dx = nj[0] - pj[0], dy = nj[1] - pj[1];
      const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
      const lnx = dy, lny = -dx;
      const nx = N[i][0] * lnx + B[i][0] * lny;
      const ny = N[i][1] * lnx + B[i][1] * lny;
      const nz = N[i][2] * lnx + B[i][2] * lny;
      const nl = Math.hypot(nx, ny, nz) || 1;
      const ao = aoFn ? aoFn([px, py, pz], i / (path.length - 1), j / m) : 1;
      g.vert(px, py, pz, nx / nl, ny / nl, nz / nl, (j / m) * uScale, (vAcc[i] / (vLen || 1)) * vScale, ao);
    }
  }
  for (let i = 0; i < path.length - 1; i++) {
    for (let j = 0; j < (closedSection ? m : m - 1); j++) {
      const j1 = (j + 1) % m;
      const a = i * m + j, b = i * m + j1, c = (i + 1) * m + j1, d = (i + 1) * m + j;
      g.quad(a, b, c, d);
    }
  }
  if (capEnds) {
    for (const [pi, dir] of [[0, -1], [path.length - 1, 1]]) {
      const base = pi * m;
      const cx = path[pi];
      const nrm = [T[pi][0] * dir, T[pi][1] * dir, T[pi][2] * dir];
      const cIdx = g.vert(cx[0], cx[1], cx[2], nrm[0], nrm[1], nrm[2], 0.5, 0.5, 0.9);
      const ring = [];
      for (let j = 0; j < m; j++) {
        const o = (base + j) * VERT_FLOATS;
        ring.push(g.vert(g.v[o], g.v[o + 1], g.v[o + 2], nrm[0], nrm[1], nrm[2], 0.5, 0.5, 0.9));
      }
      for (let j = 0; j < m; j++) {
        const a = ring[j], b = ring[(j + 1) % m];
        if (dir > 0) g.tri(cIdx, a, b); else g.tri(cIdx, b, a);
      }
    }
  }
  return g;
}

/** Circle cross-section helper. */
export const circleSection = (r, n = 10) =>
  Array.from({ length: n }, (_, i) => [r * Math.cos(i / n * TAU), r * Math.sin(i / n * TAU)]);

/** Rounded-rectangle cross-section (mouldings, ribs). */
export function roundRectSection(w, h, r, per = 4) {
  const pts = [];
  const corners = [[w - r, h - r, 0], [-w + r, h - r, Math.PI / 2], [-w + r, -h + r, Math.PI], [w - r, -h + r, -Math.PI / 2]];
  for (const [cx, cy, a0] of corners)
    for (let i = 0; i <= per; i++) {
      const a = a0 + (i / per) * (Math.PI / 2);
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  return pts;
}

/** Box with chamfered edges and optional subdivision (masonry blocks). */
export function block(w, h, d, opts = {}) {
  const { bevel = 0.02, sub = 1, ao = 1 } = opts;
  const g = new Geo();
  const hx = w / 2, hy = h / 2, hz = d / 2;
  const faces = [
    { n: [1, 0, 0],  u: [0, 0, 1],  vv: [0, 1, 0],  c: [hx, 0, 0],  su: hz, sv: hy },
    { n: [-1, 0, 0], u: [0, 0, -1], vv: [0, 1, 0],  c: [-hx, 0, 0], su: hz, sv: hy },
    { n: [0, 1, 0],  u: [1, 0, 0],  vv: [0, 0, -1], c: [0, hy, 0],  su: hx, sv: hz },
    { n: [0, -1, 0], u: [1, 0, 0],  vv: [0, 0, 1],  c: [0, -hy, 0], su: hx, sv: hz },
    { n: [0, 0, 1],  u: [-1, 0, 0], vv: [0, 1, 0],  c: [0, 0, hz],  su: hx, sv: hy },
    { n: [0, 0, -1], u: [1, 0, 0],  vv: [0, 1, 0],  c: [0, 0, -hz], su: hx, sv: hy },
  ];
  for (const f of faces) {
    const base = g.vertexCount;
    const iu = f.su - bevel, iv = f.sv - bevel;
    for (let j = 0; j <= sub; j++) for (let i = 0; i <= sub; i++) {
      const a = (i / sub) * 2 - 1, b = (j / sub) * 2 - 1;
      const px = f.c[0] + f.u[0] * a * iu + f.vv[0] * b * iv;
      const py = f.c[1] + f.u[1] * a * iu + f.vv[1] * b * iv;
      const pz = f.c[2] + f.u[2] * a * iu + f.vv[2] * b * iv;
      // darken toward block edges to read the mortar joint
      const edge = Math.max(Math.abs(a), Math.abs(b));
      g.vert(px, py, pz, f.n[0], f.n[1], f.n[2], (i / sub) * f.su, (j / sub) * f.sv, ao * lerp(1, 0.72, Math.pow(edge, 6)));
    }
    // winding must follow the face basis, not the iteration order
    const cx = f.u[1] * f.vv[2] - f.u[2] * f.vv[1];
    const cy = f.u[2] * f.vv[0] - f.u[0] * f.vv[2];
    const cz = f.u[0] * f.vv[1] - f.u[1] * f.vv[0];
    const ccw = (cx * f.n[0] + cy * f.n[1] + cz * f.n[2]) > 0;
    for (let j = 0; j < sub; j++) for (let i = 0; i < sub; i++) {
      const a = base + j * (sub + 1) + i, b = a + 1, c = a + sub + 2, d = a + sub + 1;
      if (ccw) g.quad(a, b, c, d); else g.quad(a, d, c, b);
    }
  }
  return g;
}

/** Subdivided icosphere — base for rubble and statue blockforms. */
export function icosphere(radius = 1, subdiv = 2) {
  const t = (1 + Math.sqrt(5)) / 2;
  let verts = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ].map(p => v3.normalize(v3.create(), p));
  let faces = [
    [0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],
    [3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1],
  ];
  for (let s = 0; s < subdiv; s++) {
    const mid = new Map(), nf = [];
    const getMid = (a, b) => {
      const k = a < b ? `${a}_${b}` : `${b}_${a}`;
      if (mid.has(k)) return mid.get(k);
      const m = v3.normalize(v3.create(), v3.lerp(v3.create(), verts[a], verts[b], 0.5));
      verts.push(m); mid.set(k, verts.length - 1); return verts.length - 1;
    };
    for (const [a, b, c] of faces) {
      const ab = getMid(a, b), bc = getMid(b, c), ca = getMid(c, a);
      nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    faces = nf;
  }
  const g = new Geo();
  for (const p of verts) {
    const u = 0.5 + Math.atan2(p[2], p[0]) / TAU, w = 0.5 - Math.asin(clamp(p[1], -1, 1)) / Math.PI;
    g.vert(p[0] * radius, p[1] * radius, p[2] * radius, p[0], p[1], p[2], u, w, 1);
  }
  for (const [a, b, c] of faces) g.tri(a, b, c);
  return g;
}

/** Irregular stone chunk: icosphere + anisotropic scale + layered erosion. */
export function rubbleChunk(rng, size = 0.4, detail = 2) {
  const g = icosphere(size, detail);
  const sx = rng.f(0.6, 1.5), sy = rng.f(0.45, 1.1), sz = rng.f(0.6, 1.5);
  g.transform(m4.fromScale(m4.create(), [sx, sy, sz]));
  const seed = rng.f(0, 100);
  g.displace(size * 0.30, 2.1 / size, seed, 3, 'fbm');
  g.displace(size * 0.13, 5.5 / size, seed + 31, 3, 'ridged');
  g.computeNormals();
  // flatten a random "fracture" plane so chunks read as broken, not eroded pebbles
  const pl = rng.unitVec3(), off = rng.f(-0.25, 0.25) * size;
  const p = [0, 0, 0];
  for (let i = 0; i < g.vertexCount; i++) {
    g.getPos(i, p);
    const d = p[0] * pl[0] + p[1] * pl[1] + p[2] * pl[2] - off;
    if (d > 0) g.setPos(i, p[0] - pl[0] * d, p[1] - pl[1] * d, p[2] - pl[2] * d);
  }
  const out = g.weld(size * 0.012).facet();
  out.bakeCavity(0.5);
  return out;
}

/** Catenary between two anchors — hanging chains. Solved by bisection:
 *  f(A) = 2A*sinh(dx/2A) is monotonically decreasing from +inf to dx, so a
 *  bracketed search is unconditionally stable where Newton is not. */
export function catenary(a, b, slack = 1.25, steps = 16) {
  const pts = [];
  const dx = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const dy = b[1] - a[1];
  const L = Math.max(v3.dist(a, b) * slack, 1e-4);
  const S = Math.sqrt(Math.max(L * L - dy * dy, 0));
  // taut (or degenerate) — fall back to a straight run
  if (dx < 1e-5 || S <= dx * (1 + 1e-6)) {
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      pts.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]);
    }
    return pts;
  }
  const f = (A) => 2 * A * Math.sinh(dx / (2 * A));
  let lo = 1e-4, hi = 1e4;
  for (let k = 0; k < 90; k++) {
    const mid = 0.5 * (lo + hi);
    if (f(mid) > S) lo = mid; else hi = mid;    // f decreasing in A
  }
  const A = 0.5 * (lo + hi);
  const cosh0 = Math.cosh(dx / (2 * A));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const s = (t - 0.5) * dx;
    const sag = A * (Math.cosh(s / A) - cosh0);
    const y = lerp(a[1], b[1], t) + sag;
    pts.push([lerp(a[0], b[0], t), isFinite(y) ? y : lerp(a[1], b[1], t), lerp(a[2], b[2], t)]);
  }
  return pts;
}

/** Interlocking torus links along a path — a real chain, not a tube. */
export function chain(path, linkLen = 0.17, linkR = 0.055, wire = 0.018, seg = 8, ring = 6) {
  const g = new Geo();
  const { T, N, B } = frames(path);
  // resample path by arclength
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + v3.dist(path[i], path[i - 1]));
  const total = cum[cum.length - 1];
  const n = clamp(Math.floor(total / Math.max(linkLen * 0.62, 1e-4)), 1, 512);
  for (let k = 0; k < n; k++) {
    const s = (k + 0.5) * (total / n);
    let i = 1; while (i < cum.length - 1 && cum[i] < s) i++;
    const t = (s - cum[i - 1]) / Math.max(cum[i] - cum[i - 1], 1e-6);
    const c = v3.lerp(v3.create(), path[i - 1], path[i], t);
    const tg = v3.normalize(v3.create(), v3.lerp(v3.create(), T[i - 1], T[i], t));
    const nn = v3.normalize(v3.create(), v3.lerp(v3.create(), N[i - 1], N[i], t));
    const bb = v3.normalize(v3.create(), v3.cross(v3.create(), tg, nn));
    const flip = k % 2 === 0;
    const majorAx = flip ? nn : bb;              // alternate 90° like real chain
    // stadium-shaped link: torus stretched along tangent
    const link = new Geo();
    for (let a = 0; a < seg; a++) {
      const ang = (a / seg) * TAU;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const stretch = linkLen * 0.5 - linkR;
      const cxT = ca * (linkR + Math.max(0, stretch) * Math.sign(ca) * Math.abs(ca));
      const cx = ca * linkR + Math.sign(ca) * stretch * Math.abs(ca) ** 0.4;
      const cy = sa * linkR;
      for (let b2 = 0; b2 < ring; b2++) {
        const br = (b2 / ring) * TAU;
        const rx = Math.cos(br) * wire, ry = Math.sin(br) * wire;
        // local frame: x along tangent, y along majorAx, z along the third
        const ox = cx + rx * ca, oy = cy + rx * sa, oz = ry;
        const third = v3.cross(v3.create(), tg, majorAx);
        const px = c[0] + tg[0] * ox + majorAx[0] * oy + third[0] * oz;
        const py = c[1] + tg[1] * ox + majorAx[1] * oy + third[1] * oz;
        const pz = c[2] + tg[2] * ox + majorAx[2] * oy + third[2] * oz;
        link.vert(px, py, pz, 0, 1, 0, a / seg, b2 / ring, 0.82);
      }
    }
    for (let a = 0; a < seg; a++) for (let b2 = 0; b2 < ring; b2++) {
      const a1 = (a + 1) % seg, b1 = (b2 + 1) % ring;
      link.quad(a * ring + b2, a1 * ring + b2, a1 * ring + b1, a * ring + b1);
    }
    link.computeNormals();
    g.merge(link);
  }
  return g;
}
