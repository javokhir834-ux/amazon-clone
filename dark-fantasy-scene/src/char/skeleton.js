// Bone hierarchy, pose evaluation and linear-blend skinning matrices.
import { m4, q4, v3, clamp, lerp } from '../core/math.js';

/** Rest-pose skeleton for a 1.80 m figure, arms hanging in a relaxed A-pose. */
export const HUMANOID = [
  { name: 'root',      parent: null,       pos: [0, 0.00, 0] },
  { name: 'pelvis',    parent: 'root',     pos: [0, 0.98, 0] },
  { name: 'spine1',    parent: 'pelvis',   pos: [0, 1.10, 0.005] },
  { name: 'spine2',    parent: 'spine1',   pos: [0, 1.24, 0.005] },
  { name: 'chest',     parent: 'spine2',   pos: [0, 1.38, 0.000] },
  { name: 'neck',      parent: 'chest',    pos: [0, 1.52, 0.005] },
  { name: 'head',      parent: 'neck',     pos: [0, 1.62, 0.010] },
  { name: 'headTop',   parent: 'head',     pos: [0, 1.80, 0.010] },

  // Arms bind at 32 deg from vertical (a wide A-pose). Binding with the arms
  // down puts the hands beside the hips, where they capture torso vertices.
  { name: 'clavL',     parent: 'chest',    pos: [ 0.045, 1.470, 0.010] },
  { name: 'shoulderL', parent: 'clavL',    pos: [ 0.170, 1.455, 0.000] },
  { name: 'elbowL',    parent: 'shoulderL',pos: [ 0.3078, 1.2345, 0.012] },
  { name: 'wristL',    parent: 'elbowL',   pos: [ 0.4377, 1.0267, 0.024] },
  { name: 'handL',     parent: 'wristL',   pos: [ 0.4759, 0.9656, 0.028] },

  { name: 'clavR',     parent: 'chest',    pos: [-0.045, 1.470, 0.010] },
  { name: 'shoulderR', parent: 'clavR',    pos: [-0.170, 1.455, 0.000] },
  { name: 'elbowR',    parent: 'shoulderR',pos: [-0.3078, 1.2345, 0.012] },
  { name: 'wristR',    parent: 'elbowR',   pos: [-0.4377, 1.0267, 0.024] },
  { name: 'handR',     parent: 'wristR',   pos: [-0.4759, 0.9656, 0.028] },

  { name: 'hipL',      parent: 'pelvis',   pos: [ 0.092, 0.940, 0.000] },
  { name: 'kneeL',     parent: 'hipL',     pos: [ 0.096, 0.530, 0.012] },
  { name: 'ankleL',    parent: 'kneeL',    pos: [ 0.100, 0.100, -0.010] },
  { name: 'toeL',      parent: 'ankleL',   pos: [ 0.100, 0.030, 0.105] },

  { name: 'hipR',      parent: 'pelvis',   pos: [-0.092, 0.940, 0.000] },
  { name: 'kneeR',     parent: 'hipR',     pos: [-0.096, 0.530, 0.012] },
  { name: 'ankleR',    parent: 'kneeR',    pos: [-0.100, 0.100, -0.010] },
  { name: 'toeR',      parent: 'ankleR',   pos: [-0.100, 0.030, 0.105] },
];

export class Skeleton {
  constructor(defs = HUMANOID) {
    this.defs = defs;
    this.n = defs.length;
    this.names = defs.map(d => d.name);
    this.index = new Map(this.names.map((n, i) => [n, i]));
    this.parent = defs.map(d => (d.parent == null ? -1 : this.index.get(d.parent)));
    for (let i = 0; i < this.n; i++) {
      if (this.parent[i] >= i && this.parent[i] !== -1) {
        throw new Error(`Skeleton "${defs[i].name}" must come after its parent`);
      }
    }
    // rest pose
    this.restWorld = [];
    this.restLocal = [];
    this.invRestWorld = [];
    for (let i = 0; i < this.n; i++) {
      const w = m4.fromTranslation(m4.create(), defs[i].pos);
      this.restWorld.push(w);
      const p = this.parent[i];
      const local = p === -1 ? m4.copy(m4.create(), w)
        : m4.multiply(m4.create(), m4.invert(m4.create(), this.restWorld[p]), w);
      this.restLocal.push(local);
      this.invRestWorld.push(m4.invert(m4.create(), w));
    }
    // animated state
    this.localRot = Array.from({ length: this.n }, () => q4.create());
    this.localPos = defs.map(() => v3.create(0, 0, 0));   // additive offset on top of rest
    this.world = Array.from({ length: this.n }, () => m4.create());
    this.skin = new Float32Array(this.n * 16);
    this._tmp = m4.create();
    this._rot = m4.create();
    this.updateWorld();
  }

  id(name) {
    const i = this.index.get(name);
    if (i === undefined) throw new Error(`No bone "${name}"`);
    return i;
  }
  resetPose() {
    for (let i = 0; i < this.n; i++) { q4.identity(this.localRot[i]); v3.set(this.localPos[i], 0, 0, 0); }
  }
  setRot(name, q) { q4.copy(this.localRot[this.id(name)], q); }
  setPos(name, p) { v3.copy(this.localPos[this.id(name)], p); }

  updateWorld() {
    for (let i = 0; i < this.n; i++) {
      // local = restLocal * offset(localPos) * rot(localRot)
      const L = m4.copy(this._tmp, this.restLocal[i]);
      L[12] += this.localPos[i][0]; L[13] += this.localPos[i][1]; L[14] += this.localPos[i][2];
      m4.fromQuat(this._rot, this.localRot[i]);
      const local = m4.multiply(m4.create(), L, this._rot);
      const p = this.parent[i];
      if (p === -1) m4.copy(this.world[i], local);
      else m4.multiply(this.world[i], this.world[p], local);
    }
    for (let i = 0; i < this.n; i++) {
      const s = m4.multiply(m4.create(), this.world[i], this.invRestWorld[i]);
      this.skin.set(s, i * 16);
    }
    return this;
  }

  worldPos(name, out = v3.create()) {
    const m = this.world[this.id(name)];
    return v3.set(out, m[12], m[13], m[14]);
  }
  /** World-space direction of a bone's local axis. */
  worldDir(name, axis, out = v3.create()) {
    return v3.normalize(out, v3.transformDir(out, axis, this.world[this.id(name)]));
  }

  /** Bone segments (parent -> child) in world space; used for skinning and cloth collision. */
  segments(out = null) {
    const segs = out || [];
    segs.length = 0;
    for (let i = 0; i < this.n; i++) {
      const p = this.parent[i];
      if (p === -1) continue;
      const a = [this.world[p][12], this.world[p][13], this.world[p][14]];
      const b = [this.world[i][12], this.world[i][13], this.world[i][14]];
      segs.push({ a, b, bone: p, child: i, name: this.names[i] });
    }
    return segs;
  }
  restSegments() {
    const segs = [];
    for (let i = 0; i < this.n; i++) {
      const p = this.parent[i];
      if (p === -1) continue;
      segs.push({
        a: [this.restWorld[p][12], this.restWorld[p][13], this.restWorld[p][14]],
        b: [this.restWorld[i][12], this.restWorld[i][13], this.restWorld[i][14]],
        bone: p, child: i, name: this.names[i],
      });
    }
    return segs;
  }
}

/** Squared distance from point to segment, plus the parametric position. */
export function distToSegment(p, a, b) {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
  const apx = p[0] - a[0], apy = p[1] - a[1], apz = p[2] - a[2];
  const dd = abx * abx + aby * aby + abz * abz;
  const t = dd < 1e-9 ? 0 : clamp((apx * abx + apy * aby + apz * abz) / dd, 0, 1);
  const dx = apx - abx * t, dy = apy - aby * t, dz = apz - abz * t;
  return { d2: dx * dx + dy * dy + dz * dz, t };
}

/**
 * Automatic linear-blend skinning weights: each vertex binds to the bones whose
 * rest segments are nearest, with a smooth inverse-distance falloff.
 * `boneFilter` restricts which segments a vertex may bind to (e.g. hood -> head).
 * @returns {{ idx: Uint16Array, wgt: Float32Array }} 4 influences per vertex
 */
export function autoWeights(geo, skel, opts = {}) {
  const { maxInfluences = 4, falloff = 2.0, boneFilter = null, extraBias = null,
          cutoffRatio = 2.6 } = opts;
  const segs = skel.restSegments();
  const n = geo.vertexCount;
  const idx = new Uint16Array(n * 4);
  const wgt = new Float32Array(n * 4);
  const p = [0, 0, 0];
  const cand = [];
  const raw = [];
  for (let i = 0; i < n; i++) {
    geo.getPos(i, p);
    cand.length = 0; raw.length = 0;
    for (let s = 0; s < segs.length; s++) {
      const seg = segs[s];
      if (boneFilter && !boneFilter(seg, p, i)) continue;
      const { d2, t } = distToSegment(p, seg.a, seg.b);
      const dist = Math.sqrt(Math.max(d2, 1e-12));
      raw.push({ seg, t, dist });
    }
    // Compact support: weight falls smoothly to EXACTLY zero at the cutoff, so a
    // bone leaving the top-k set contributes nothing and cannot tear the mesh.
    let dmin = Infinity;
    for (const r of raw) dmin = Math.min(dmin, r.dist);
    const cutoff = Math.max(dmin * cutoffRatio, dmin + 1e-4);
    for (const { seg, t, dist } of raw) {
      if (dist >= cutoff) continue;
      let w = Math.pow(1 / Math.max(dist, 1e-5) - 1 / cutoff, falloff);
      if (extraBias) w *= extraBias(seg, p, t, i);
      if (!(w > 0)) continue;
      // Split the influence across BOTH ends of the segment by the parametric
      // position. Snapping to the nearer end instead puts a hard weight
      // discontinuity at every segment midpoint, which tears the mesh open.
      if (w > 0) {
        cand.push({ bone: seg.bone, w: w * (1 - t) });
        cand.push({ bone: seg.child, w: w * t });
      }
    }
    if (!cand.length) { idx[i * 4] = 0; wgt[i * 4] = 1; continue; }
    // accumulate per bone, then keep the strongest few
    const acc = new Map();
    for (const c of cand) acc.set(c.bone, (acc.get(c.bone) || 0) + c.w);
    const top = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, maxInfluences);
    let sum = 0;
    for (const [, w] of top) sum += w;
    for (let k = 0; k < maxInfluences; k++) {
      if (k < top.length) { idx[i * 4 + k] = top[k][0]; wgt[i * 4 + k] = top[k][1] / sum; }
      else { idx[i * 4 + k] = top[0][0]; wgt[i * 4 + k] = 0; }
    }
  }
  return { idx, wgt };
}

/** CPU skinning — used by the offline preview and by the cloth attachment ring. */
export function skinVertex(out, p, idx, wgt, skin, o) {
  let x = 0, y = 0, z = 0;
  for (let k = 0; k < 4; k++) {
    const w = wgt[o + k];
    if (w === 0) continue;
    const b = idx[o + k] * 16;
    x += w * (skin[b] * p[0] + skin[b + 4] * p[1] + skin[b + 8] * p[2] + skin[b + 12]);
    y += w * (skin[b + 1] * p[0] + skin[b + 5] * p[1] + skin[b + 9] * p[2] + skin[b + 13]);
    z += w * (skin[b + 2] * p[0] + skin[b + 6] * p[1] + skin[b + 10] * p[2] + skin[b + 14]);
  }
  out[0] = x; out[1] = y; out[2] = z;
  return out;
}

/**
 * Laplacian smoothing of the skin weight field across the mesh surface.
 *
 * Auto-generated weights are spatially noisy: neighbouring vertices can pick
 * different bone sets, and linear blend skinning turns that noise into visible
 * tearing. Diffusing the weights over the mesh graph makes the field coherent,
 * which is what actually removes the tears. Bone count is small, so the weight
 * field is held densely (verts x bones) and smoothed with plain array maths.
 */
export function smoothWeights(geo, idx, wgt, skel, opts = {}) {
  const { iterations = 6, lambda = 0.62, maxInfluences = 4 } = opts;
  const n = geo.vertexCount, B = skel.n;

  // dense weight field
  let W = new Float32Array(n * B);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 4; k++) W[i * B + idx[i * 4 + k]] += wgt[i * 4 + k];
  }

  // adjacency (CSR) from the triangle list
  const deg = new Uint32Array(n);
  for (let t = 0; t < geo.idx.length; t += 3) {
    deg[geo.idx[t]] += 2; deg[geo.idx[t + 1]] += 2; deg[geo.idx[t + 2]] += 2;
  }
  const off = new Uint32Array(n + 1);
  for (let i = 0; i < n; i++) off[i + 1] = off[i] + deg[i];
  const nbr = new Uint32Array(off[n]);
  const cur = off.slice(0, n);
  for (let t = 0; t < geo.idx.length; t += 3) {
    const a = geo.idx[t], b = geo.idx[t + 1], c = geo.idx[t + 2];
    nbr[cur[a]++] = b; nbr[cur[a]++] = c;
    nbr[cur[b]++] = a; nbr[cur[b]++] = c;
    nbr[cur[c]++] = a; nbr[cur[c]++] = b;
  }

  let next = new Float32Array(n * B);
  for (let it = 0; it < iterations; it++) {
    next.fill(0);
    for (let i = 0; i < n; i++) {
      const s = off[i], e = off[i + 1], cnt = e - s;
      const base = i * B;
      if (cnt === 0) { for (let b = 0; b < B; b++) next[base + b] = W[base + b]; continue; }
      const share = lambda / cnt, keep = 1 - lambda;
      for (let b = 0; b < B; b++) next[base + b] = W[base + b] * keep;
      for (let k = s; k < e; k++) {
        const nb = nbr[k] * B;
        for (let b = 0; b < B; b++) next[base + b] += W[nb + b] * share;
      }
    }
    const tmp = W; W = next; next = tmp;
  }

  // collapse back to the top influences and renormalise
  for (let i = 0; i < n; i++) {
    const base = i * B;
    const best = [];
    for (let b = 0; b < B; b++) {
      const w = W[base + b];
      if (w <= 1e-6) continue;
      best.push([b, w]);
    }
    best.sort((a, b) => b[1] - a[1]);
    const top = best.slice(0, maxInfluences);
    let sum = 0;
    for (const [, w] of top) sum += w;
    if (sum <= 0) { idx[i * 4] = 0; wgt[i * 4] = 1; for (let k = 1; k < 4; k++) wgt[i * 4 + k] = 0; continue; }
    for (let k = 0; k < maxInfluences; k++) {
      if (k < top.length) { idx[i * 4 + k] = top[k][0]; wgt[i * 4 + k] = top[k][1] / sum; }
      else { idx[i * 4 + k] = top[0][0]; wgt[i * 4 + k] = 0; }
    }
  }
  return { idx, wgt };
}
