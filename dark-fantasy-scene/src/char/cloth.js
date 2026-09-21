// Verlet cloth for the robe skirt.
//
// APPROACH (stated explicitly, as the brief asks): the skirt below the waist is
// a REAL position-based cloth simulation — a ring x rows particle grid, pinned
// to a waist ring that is driven by the pelvis bone, relaxed against structural,
// shear and bend constraints, and collided against the leg bones (as capsules)
// and the ground. The garment ABOVE the waist is rigid skinned geometry.
// The two overlap by a few centimetres so no seam is ever visible.
import { Geo, VERT_FLOATS } from '../geom/builder.js';
import { v3, m4, clamp, lerp, TAU } from '../core/math.js';
import { fbm3 } from '../core/noise.js';

export class ClothSkirt {
  /**
   * @param opts.ring   particles around the circumference
   * @param opts.rows   particles down the skirt
   */
  constructor(opts = {}) {
    const {
      ring = 38, rows = 20, topY = 0.945, botY = 0.015,
      topR = 0.182, botR = 0.315, iterations = 7,
      gravity = -9.0, damping = 0.985, stiffness = 0.92,
    } = opts;
    Object.assign(this, { ring, rows, topY, botY, topR, botR, iterations, gravity, damping, stiffness });

    this.count = ring * rows;
    this.pos = new Float32Array(this.count * 3);
    this.prev = new Float32Array(this.count * 3);
    this.rest = new Float32Array(this.count * 3);     // local-space rest shape
    this.pinned = new Uint8Array(this.count);
    this.nrm = new Float32Array(this.count * 3);

    for (let r = 0; r < rows; r++) {
      const t = r / (rows - 1);
      const y = lerp(topY, botY, t);
      // flare the hem, with a little irregularity so it never reads as a cone
      const rad = lerp(topR, botR, Math.pow(t, 0.82));
      for (let i = 0; i < ring; i++) {
        const a = (i / ring) * TAU;
        const wob = 1 + 0.045 * Math.sin(a * 5 + 1.1) * t + 0.025 * Math.sin(a * 9 - 0.4) * t;
        const k = (r * ring + i) * 3;
        this.rest[k]     = Math.cos(a) * rad * wob;
        this.rest[k + 1] = y;
        this.rest[k + 2] = Math.sin(a) * rad * wob * 0.92;
        if (r === 0) this.pinned[r * ring + i] = 1;
      }
    }
    this.pos.set(this.rest);
    this.prev.set(this.rest);

    // --- constraints ---
    this.constraints = [];
    const add = (a, b, k) => {
      const d = Math.hypot(
        this.rest[a * 3] - this.rest[b * 3],
        this.rest[a * 3 + 1] - this.rest[b * 3 + 1],
        this.rest[a * 3 + 2] - this.rest[b * 3 + 2]);
      this.constraints.push({ a, b, d, k });
    };
    for (let r = 0; r < rows; r++) for (let i = 0; i < ring; i++) {
      const id = r * ring + i, right = r * ring + ((i + 1) % ring);
      add(id, right, 1.0);                                   // hoop
      if (r < rows - 1) add(id, (r + 1) * ring + i, 1.0);     // vertical
      if (r < rows - 1) {                                     // shear
        add(id, (r + 1) * ring + ((i + 1) % ring), 0.62);
        add(right, (r + 1) * ring + i, 0.62);
      }
      if (r < rows - 2) add(id, (r + 2) * ring + i, 0.34);    // bend
      add(id, r * ring + ((i + 2) % ring), 0.34);
    }

    this.geo = this._buildGeo();
    this.vertexData = new Float32Array(this.geo.v);
    this.colliders = [];
    this.windPhase = 0;
  }

  _buildGeo() {
    const g = new Geo();
    const { ring, rows } = this;
    for (let r = 0; r < rows; r++) for (let i = 0; i < ring; i++) {
      const k = (r * ring + i) * 3;
      // AO darkens down into the folds and toward the hem interior
      const ao = clamp(0.52 + 0.48 * (1 - r / (rows - 1)) * 0.6 + 0.30, 0.35, 1);
      g.vert(this.rest[k], this.rest[k + 1], this.rest[k + 2], 0, 0, 1,
        (i / ring) * 2.2, (r / (rows - 1)) * 1.7, ao);
    }
    for (let r = 0; r < rows - 1; r++) for (let i = 0; i < ring; i++) {
      const i1 = (i + 1) % ring;
      const a = r * ring + i, b = r * ring + i1, c = (r + 1) * ring + i1, d = (r + 1) * ring + i;
      // CCW seen from OUTSIDE the skirt. The reverse order winds the tube
      // inside-out: the outer surface is then back-facing and gets culled,
      // and every vertex normal points into the body.
      g.quad(a, b, c, d);
    }
    return g;
  }

  /** Reset to the rest shape, transformed into world space by `mat`. */
  reset(mat) {
    const p = [0, 0, 0], o = [0, 0, 0];
    for (let i = 0; i < this.count; i++) {
      p[0] = this.rest[i * 3]; p[1] = this.rest[i * 3 + 1]; p[2] = this.rest[i * 3 + 2];
      v3.transformMat4(o, p, mat);
      this.pos[i * 3] = o[0]; this.pos[i * 3 + 1] = o[1]; this.pos[i * 3 + 2] = o[2];
      this.prev[i * 3] = o[0]; this.prev[i * 3 + 1] = o[1]; this.prev[i * 3 + 2] = o[2];
    }
  }

  /**
   * @param mat        world transform of the figure (pins follow this)
   * @param colliders  [{a,b,r}] world-space capsules (legs)
   * @param dt         seconds
   */
  step(mat, colliders, dt, opts = {}) {
    const { wind = 0.0, windDir = [0, 0, 1] } = opts;
    dt = clamp(dt, 0.0005, 1 / 30);
    const { count, pos, prev, rest, pinned } = this;
    this.windPhase += dt;

    // 1. pin the top ring to the (animated) waist
    const p = [0, 0, 0], o = [0, 0, 0];
    for (let i = 0; i < this.ring; i++) {
      p[0] = rest[i * 3]; p[1] = rest[i * 3 + 1]; p[2] = rest[i * 3 + 2];
      v3.transformMat4(o, p, mat);
      pos[i * 3] = o[0]; pos[i * 3 + 1] = o[1]; pos[i * 3 + 2] = o[2];
    }

    // 2. verlet integrate
    const g = this.gravity * dt * dt;
    const damp = this.damping;
    for (let i = this.ring; i < count; i++) {
      const k = i * 3;
      const vx = (pos[k] - prev[k]) * damp;
      const vy = (pos[k + 1] - prev[k + 1]) * damp;
      const vz = (pos[k + 2] - prev[k + 2]) * damp;
      prev[k] = pos[k]; prev[k + 1] = pos[k + 1]; prev[k + 2] = pos[k + 2];
      let ax = 0, az = 0;
      if (wind > 0) {
        const t = this.windPhase * 1.7 + pos[k] * 0.9 + pos[k + 2] * 0.7;
        const gust = wind * (0.55 + 0.45 * Math.sin(t));
        ax += windDir[0] * gust * dt * dt;
        az += windDir[2] * gust * dt * dt;
      }
      pos[k] += vx + ax;
      pos[k + 1] += vy + g;
      pos[k + 2] += vz + az;
    }

    // 3. relax constraints
    const stiff = this.stiffness;
    for (let it = 0; it < this.iterations; it++) {
      for (let c = 0; c < this.constraints.length; c++) {
        const { a, b, d, k } = this.constraints[c];
        const ka = a * 3, kb = b * 3;
        let dx = pos[kb] - pos[ka], dy = pos[kb + 1] - pos[ka + 1], dz = pos[kb + 2] - pos[ka + 2];
        const len = Math.hypot(dx, dy, dz);
        if (len < 1e-7) continue;
        // Inverse-mass weighting. Splitting the correction 50/50 when one end is
        // PINNED throws away half of it every iteration, so the skirt can never
        // keep up with a walking figure and gets dragged out behind it.
        const wa = pinned[a] ? 0 : 1, wb = pinned[b] ? 0 : 1;
        const wsum = wa + wb;
        if (wsum === 0) continue;
        const diff = ((len - d) / len) * stiff * k;
        dx *= diff; dy *= diff; dz *= diff;
        if (wa) { const f = wa / wsum; pos[ka] += dx * f; pos[ka + 1] += dy * f; pos[ka + 2] += dz * f; }
        if (wb) { const f = wb / wsum; pos[kb] -= dx * f; pos[kb + 1] -= dy * f; pos[kb + 2] -= dz * f; }
      }
      // 4. collide against legs + ground each iteration so nothing tunnels
      this._collide(colliders);
    }
    this._computeNormals();
    this._writeVertices();
  }

  _collide(colliders) {
    const { pos, count, pinned } = this;
    for (let i = 0; i < count; i++) {
      if (pinned[i]) continue;
      const k = i * 3;
      // ground
      if (pos[k + 1] < 0.006) pos[k + 1] = 0.006;
      // capsules
      for (let c = 0; c < colliders.length; c++) {
        const { a, b, r } = colliders[c];
        const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
        const apx = pos[k] - a[0], apy = pos[k + 1] - a[1], apz = pos[k + 2] - a[2];
        const dd = abx * abx + aby * aby + abz * abz;
        const t = dd < 1e-9 ? 0 : clamp((apx * abx + apy * aby + apz * abz) / dd, 0, 1);
        const cx = a[0] + abx * t, cy = a[1] + aby * t, cz = a[2] + abz * t;
        let dx = pos[k] - cx, dy = pos[k + 1] - cy, dz = pos[k + 2] - cz;
        const len = Math.hypot(dx, dy, dz);
        if (len < r && len > 1e-7) {
          const push = (r - len) / len;
          pos[k] += dx * push; pos[k + 1] += dy * push; pos[k + 2] += dz * push;
        } else if (len <= 1e-7) {
          pos[k] += r;
        }
      }
    }
  }

  _computeNormals() {
    const { pos, nrm } = this;
    nrm.fill(0);
    // Accumulate over the ACTUAL index buffer. Using one triangle per quad
    // leaves half the surface unaccounted for and the skirt shades as a
    // visible lattice of facets.
    const idx = this.geo.idx;
    const ax = [0, 0, 0], bx = [0, 0, 0], cx = [0, 0, 0], e1 = [0, 0, 0], e2 = [0, 0, 0], cr = [0, 0, 0];
    for (let t = 0; t < idx.length; t += 3) {
      const A = idx[t] * 3, B = idx[t + 1] * 3, C = idx[t + 2] * 3;
      e1[0] = pos[B] - pos[A]; e1[1] = pos[B + 1] - pos[A + 1]; e1[2] = pos[B + 2] - pos[A + 2];
      e2[0] = pos[C] - pos[A]; e2[1] = pos[C + 1] - pos[A + 1]; e2[2] = pos[C + 2] - pos[A + 2];
      cr[0] = e1[1] * e2[2] - e1[2] * e2[1];
      cr[1] = e1[2] * e2[0] - e1[0] * e2[2];
      cr[2] = e1[0] * e2[1] - e1[1] * e2[0];
      for (const k of [A, B, C]) { nrm[k] += cr[0]; nrm[k + 1] += cr[1]; nrm[k + 2] += cr[2]; }
    }
    // The skirt is a closed tube, so seam vertices already share indices and
    // need no extra welding.
    for (let i = 0; i < this.count; i++) {
      const k = i * 3;
      const l = Math.hypot(nrm[k], nrm[k + 1], nrm[k + 2]) || 1;
      nrm[k] /= l; nrm[k + 1] /= l; nrm[k + 2] /= l;
    }
  }

  _writeVertices() {
    const v = this.vertexData;
    for (let i = 0; i < this.count; i++) {
      const s = i * VERT_FLOATS, k = i * 3;
      v[s] = this.pos[k]; v[s + 1] = this.pos[k + 1]; v[s + 2] = this.pos[k + 2];
      v[s + 3] = this.nrm[k]; v[s + 4] = this.nrm[k + 1]; v[s + 5] = this.nrm[k + 2];
    }
  }

  /** Settle the sim so the first rendered frame is not a rest-pose cone. */
  warmup(mat, colliders, frames = 90) {
    this.reset(mat);
    for (let i = 0; i < frames; i++) this.step(mat, colliders, 1 / 60);
  }
}
