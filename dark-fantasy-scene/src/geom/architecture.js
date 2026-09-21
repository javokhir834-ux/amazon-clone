// Modular ruined-Gothic architecture. Every piece is generated procedurally
// and assembled into repeatable bays, so the passage can be any length
// without visible tiling.
import {
  Geo, lathe, sweep, block, roundRectSection, circleSection,
  rubbleChunk, catenary, chain, icosphere,
} from './builder.js';
import { polygonize } from './polygonize.js';
import {
  sdSphere, sdEllipsoid, sdBox, sdCapsule, sdRoundCone, sdTorus,
  smin, smax, tr, rotX, rotY, rotZ, repeatPolarY, surfaceDetail,
} from './sdf.js';
import { Rng, fbm3, ridged3, noise3 } from '../core/noise.js';
import { m4, q4, v3, clamp, lerp, TAU, DEG } from '../core/math.js';

/* ---- scale: the passage is sized so a 1.8 m figure is dwarfed ---- */
export const ARCH = {
  SPAN: 7.0,            // pier centre to pier centre across the passage
  PIER_R: 0.82,
  SPRING_Y: 7.2,        // height the arches spring from
  BAY: 6.0,             // spacing along the passage axis (Z)
  DEPTH: 1.7,           // arch ring depth along Z
  RING: 0.95,           // arch ring radial thickness
  WALL_Y: 14.4,
};
ARCH.APEX_Y = ARCH.SPRING_Y + ARCH.SPAN * Math.sqrt(3) / 2;   // ≈ 13.26 m

/** Two-centred (equilateral) arch curve. t: 0 = left springing → 1 = right. */
export function archPoint(span, t) {
  const R = span, half = span / 2;
  if (t <= 0.5) {
    const th = Math.PI - (t / 0.5) * (Math.PI / 3);
    return [half + R * Math.cos(th), R * Math.sin(th)];
  }
  const th = Math.PI - ((1 - t) / 0.5) * (Math.PI / 3);
  return [-(half + R * Math.cos(th)), R * Math.sin(th)];
}
/** Outward radial direction of the arch at t (points away from the ring centre). */
function archRadial(span, t) {
  const half = span / 2;
  const c = t <= 0.5 ? half : -half;
  const p = archPoint(span, t);
  const dx = p[0] - c, dy = p[1];
  const l = Math.hypot(dx, dy) || 1;
  return [dx / l, dy / l];
}

/* ===================== voussoir arch ===================== */
/** A single wedge-shaped arch stone. */
function voussoir(span, t0, t1, ri, ro, z0, z1, jitter, rng) {
  const g = new Geo();
  const corners = [];
  for (const t of [t0, t1]) {
    const c = t <= 0.5 ? span / 2 : -span / 2;
    const p = archPoint(span, t);
    const rd = archRadial(span, t);
    for (const r of [ri, ro]) {
      corners.push([c + rd[0] * r, rd[1] * r]);
    }
  }
  // corners: [t0ri, t0ro, t1ri, t1ro]
  const j = () => rng.f(-jitter, jitter);
  const A = corners[0], B = corners[1], C = corners[2], D = corners[3];
  const zz0 = z0 + j() * 0.5, zz1 = z1 + j() * 0.5;
  const pts = [
    [A[0] + j(), A[1] + j(), zz0], [B[0] + j(), B[1] + j(), zz0],
    [D[0] + j(), D[1] + j(), zz0], [C[0] + j(), C[1] + j(), zz0],
    [A[0] + j(), A[1] + j(), zz1], [B[0] + j(), B[1] + j(), zz1],
    [D[0] + j(), D[1] + j(), zz1], [C[0] + j(), C[1] + j(), zz1],
  ];
  // faces wound CCW outward
  const F = [
    [0, 3, 2, 1],  // -Z  (front face, normal -Z)
    [4, 5, 6, 7],  // +Z
    [0, 1, 5, 4],  // inner (ri side)
    [3, 7, 6, 2],  // outer
    [1, 2, 6, 5],  // t1 bed joint
    [0, 4, 7, 3],  // t0 bed joint
  ];
  const base = [];
  for (const f of F) {
    const p0 = pts[f[0]], p1 = pts[f[1]], p2 = pts[f[2]], p3 = pts[f[3]];
    const e1 = v3.sub(v3.create(), p1, p0), e2 = v3.sub(v3.create(), p3, p0);
    const n = v3.normalize(v3.create(), v3.cross(v3.create(), e1, e2));
    const i0 = g.vert(p0[0], p0[1], p0[2], n[0], n[1], n[2], 0, 0, 0.94);
    const i1 = g.vert(p1[0], p1[1], p1[2], n[0], n[1], n[2], 1, 0, 0.94);
    const i2 = g.vert(p2[0], p2[1], p2[2], n[0], n[1], n[2], 1, 1, 0.88);
    const i3 = g.vert(p3[0], p3[1], p3[2], n[0], n[1], n[2], 0, 1, 0.88);
    g.quad(i0, i1, i2, i3);
  }
  return g;
}

/**
 * Pointed arch: voussoir ring + layered archivolt mouldings + hood mould.
 * `missing` drops stones to read as partial collapse.
 */
export function pointedArch(rng, opts = {}) {
  const {
    span = ARCH.SPAN, spring = ARCH.SPRING_Y, z = 0, depth = ARCH.DEPTH,
    ring = ARCH.RING, stones = 26, missing = [], mouldings = true,
  } = opts;
  const g = new Geo();
  const R = span;
  const ri = R - ring * 0.5, ro = R + ring * 0.5;
  const z0 = z - depth / 2, z1 = z + depth / 2;
  for (let i = 0; i < stones; i++) {
    if (missing.includes(i)) continue;
    const t0 = i / stones, t1 = (i + 1) / stones;
    const gap = 0.0016;                          // mortar joint
    g.merge(voussoir(span, t0 + gap, t1 - gap, ri, ro, z0, z1, 0.012, rng));
  }
  g.transform(m4.fromTranslation(m4.create(), [0, spring, 0]));

  if (mouldings) {
    // three recessed orders + an outer hood mould
    const orders = [
      { off: -ring * 0.50, w: 0.085, h: depth * 0.30, zo: 0 },
      { off: -ring * 0.52, w: 0.075, h: depth * 0.16, zo: depth * 0.34 },
      { off: -ring * 0.52, w: 0.075, h: depth * 0.16, zo: -depth * 0.34 },
      { off: ring * 0.52, w: 0.105, h: depth * 0.26, zo: 0 },
    ];
    const steps = 54;
    for (const o of orders) {
      const path = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const p = archPoint(span, t);
        const rd = archRadial(span, t);
        path.push([p[0] + rd[0] * (o.off > 0 ? ring * 0.5 + o.w : -ring * 0.5 - o.w),
                   p[1] + rd[1] * (o.off > 0 ? ring * 0.5 + o.w : -ring * 0.5 - o.w) + spring,
                   z + o.zo]);
      }
      const sec = roundRectSection(o.w, o.h / 2, Math.min(o.w, o.h / 2) * 0.55, 3);
      const m = sweep(path, sec, { up: [0, 0, 1], uScale: 1, vScale: 18, aoFn: () => 0.86 });
      g.merge(m);
    }
  }
  return g;
}

/* ===================== compound pier ===================== */

/** Foliate capital, sculpted as an SDF and polygonised once, then instanced. */
export function capitalField(o = {}) {
  const { r = 0.95, h = 0.92, leaves = 8 } = o;
  return function field(x, y, z) {
    const p = [x, y, z];
    // bell: a flaring inverted cone with an ogee curve
    const ty = clamp(y / h, 0, 1);
    const bellR = r * (0.52 + 0.46 * Math.pow(ty, 1.55));
    let d = Math.hypot(x, z) - bellR;
    d = smax(d, y - h, 0.045);
    d = smax(d, -y, 0.03);

    // astragal ring at the foot
    d = smin(d, sdTorus(tr(p, [0, 0.045, 0]), r * 0.52, 0.055), 0.035);

    // abacus: square slab crowning the capital
    d = smin(d, sdBox(tr(p, [0, h + 0.075, 0]), [r * 1.06, 0.075, r * 1.06], 0.028), 0.05);
    d = smin(d, sdBox(tr(p, [0, h - 0.015, 0]), [r * 0.99, 0.048, r * 0.99], 0.022), 0.04);

    // foliage: repeated curled leaves springing from the bell
    const q = repeatPolarY(p, leaves);
    const lr = r * 0.50;
    let leaf = sdRoundCone(q, [lr * 0.80, 0.10, 0], [lr * 1.30, h * 0.60, 0], 0.085, 0.115);
    leaf = smin(leaf, sdRoundCone(q, [lr * 1.30, h * 0.60, 0], [lr * 1.58, h * 0.90, 0], 0.115, 0.075), 0.06);
    // the tip rolls over outward — the detail that makes it read as carved
    leaf = smin(leaf, sdTorus(rotX(tr(q, [lr * 1.62, h * 0.86, 0]), Math.PI / 2), 0.085, 0.052), 0.045);
    // flatten each leaf tangentially so it is a blade, not a tube
    const flat = Math.abs(q[2]) - 0.055 - 0.05 * clamp(y / h, 0, 1);
    leaf = smax(leaf, flat, 0.05);
    d = smin(d, leaf, 0.055);

    // a second, smaller row of leaves behind
    const q2 = repeatPolarY(rotY(p, Math.PI / leaves), leaves);
    let leaf2 = sdRoundCone(q2, [lr * 0.72, 0.06, 0], [lr * 1.02, h * 0.42, 0], 0.070, 0.082);
    leaf2 = smax(leaf2, Math.abs(q2[2]) - 0.048, 0.04);
    d = smin(d, leaf2, 0.05);

    d += surfaceDetail(p, 5.5, 0.008);
    return d;
  };
}

const _capitalCache = new Map();
/** Capitals are built once and INSTANCED — never merged per pier, or the
 *  scene's triangle count multiplies by the number of piers. */
export function buildCapital(opts = {}) {
  const r = opts.r ?? 0.95, h = opts.h ?? 0.92, voxel = opts.voxel ?? 0.044;
  const key = `${r}|${h}|${voxel}`;
  if (_capitalCache.has(key)) return _capitalCache.get(key);
  const f = capitalField({ r, h });
  const g = polygonize(f, { min: [-r * 1.28, -0.06, -r * 1.28], max: [r * 1.28, h + 0.24, r * 1.28] },
    [Math.ceil(r * 2.56 / voxel), Math.ceil((h + 0.30) / voxel), Math.ceil(r * 2.56 / voxel)],
    { weldEps: voxel * 0.26 });
  g.bakeCavity(0.70, 1.2);
  _capitalCache.set(key, g);
  return g;
}

/** Moulded base profile for a pier (lathe). */
function pierBase(r) {
  return lathe([
    [r * 1.42, 0.00], [r * 1.42, 0.16], [r * 1.30, 0.20],
    [r * 1.30, 0.30], [r * 1.16, 0.40], [r * 1.22, 0.50],
    [r * 1.08, 0.62], [r * 1.02, 0.78], [r * 1.00, 0.92],
  ], 26, { capBottom: true, vScale: 2, aoFn: (p) => clamp(0.60 + p[1] * 0.42, 0.55, 1) });
}

/**
 * Compound pier: moulded plinth, clustered engaged shafts with entasis,
 * foliate capital. `height` is the springing height.
 */
export function compoundPier(rng, opts = {}) {
  const { height = ARCH.SPRING_Y, r = ARCH.PIER_R, shafts = 8, capital = false } = opts;
  const g = new Geo();
  // square plinth
  g.merge(block(r * 3.05, 0.34, r * 3.05, { sub: 1, bevel: 0.035, ao: 0.72 }),
    m4.fromTranslation(m4.create(), [0, 0.17, 0]));
  g.merge(block(r * 2.72, 0.22, r * 2.72, { sub: 1, bevel: 0.03, ao: 0.76 }),
    m4.fromTranslation(m4.create(), [0, 0.45, 0]));
  g.merge(pierBase(r), m4.fromTranslation(m4.create(), [0, 0.56, 0]));

  const shaftTop = height - 1.10;               // leave room for the capital
  // core drum with slight entasis (swells at mid height, as real shafts do)
  const prof = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const ent = 1 + 0.022 * Math.sin(t * Math.PI);
    prof.push([r * 0.96 * ent, 1.48 + t * (shaftTop - 1.48)]);
  }
  g.merge(lathe(prof, 26, { vScale: 10, aoFn: () => 0.9 }));

  // engaged shafts round the core
  const sr = r * 0.255;
  for (let i = 0; i < shafts; i++) {
    const a = (i / shafts) * TAU + rng.f(-0.01, 0.01);
    const sp = [];
    for (let k = 0; k <= 12; k++) {
      const t = k / 12;
      const ent = 1 + 0.030 * Math.sin(t * Math.PI);
      sp.push([sr * ent, 1.40 + t * (shaftTop + 0.06 - 1.40)]);
    }
    const s = lathe(sp, 12, { vScale: 12, aoFn: () => 0.84 });
    // shaft ring (annulet) at mid height
    const ring = lathe([[sr * 1.22, -0.05], [sr * 1.34, 0.0], [sr * 1.22, 0.05]], 12, { aoFn: () => 0.7 });
    const midY = lerp(1.40, shaftTop, 0.52);
    s.merge(ring, m4.fromTranslation(m4.create(), [0, midY, 0]));
    // small moulded shaft base
    s.merge(lathe([[sr * 1.40, 0], [sr * 1.40, 0.07], [sr * 1.16, 0.15], [sr * 1.02, 0.24]], 12,
      { capBottom: true, aoFn: () => 0.68 }), m4.fromTranslation(m4.create(), [0, 1.24, 0]));
    const M = m4.multiply(m4.create(),
      m4.fromTranslation(m4.create(), [Math.cos(a) * r * 1.02, 0, Math.sin(a) * r * 1.02]),
      m4.create());
    g.merge(s, M);
  }

  if (capital) {
    const cap = buildCapital({ r: r * 1.16, h: 0.92 });
    g.merge(cap, m4.fromTranslation(m4.create(), [0, shaftTop, 0]));
  }
  return g;
}

/* ===================== walls, floor, vault ===================== */

/** Coursed ashlar masonry with per-block variation and weathering. */
export function ashlarWall(rng, opts = {}) {
  const {
    width = 6.0, height = 12.0, thickness = 0.65, course = 0.52,
    minLen = 0.75, maxLen = 1.45, damageTop = 0.0, sub = 1,
    opening = null,          // (x, y) => true to omit the block (window/door voids)
  } = opts;
  const g = new Geo();
  const rows = Math.ceil(height / course);
  for (let rIdx = 0; rIdx < rows; rIdx++) {
    const y = rIdx * course;
    let x = -width / 2 + (rIdx % 2 ? rng.f(0.1, 0.45) : 0);   // stagger the joints
    while (x < width / 2 - 0.12) {
      const len = Math.min(rng.f(minLen, maxLen), width / 2 - x);
      if (len < 0.18) break;
      const h = course - rng.f(0.006, 0.014);   // tight bed joint
      // Vary the depth INWARD only. Varying it about a fixed centre moves the
      // visible face by +/-4.5 cm, and under grazing light every block then
      // throws a hard shadow and the wall reads as loose rubble.
      const d = thickness - rng.f(0, 0.09);
      const proud = rng.f(0, 1) < 0.16 ? rng.f(0.006, 0.020) : 0;   // a few stones sit slightly proud
      const faceZ = thickness / 2 + proud;
      const bx = x + len / 2;
      // Ragged collapsing crest. The profile is a height FIELD over x, so the
      // wall always thins from the top down and never strands a block in mid-air.
      if (damageTop > 0) {
        const crest = height - damageTop * (0.35 + 0.65 *
          (0.5 + 0.5 * fbm3(bx * 0.42 + 11.3, 2.7, 5.1, 3)));
        if (y + course * 0.5 > crest) { x += len + rng.f(0.003, 0.010); continue; }
      }
      if (opening && opening(bx, y + course / 2)) { x += len + rng.f(0.003, 0.010); continue; }
      const b = block(len - rng.f(0.008, 0.018), h, d, {
        sub, bevel: rng.f(0.012, 0.030),
        ao: clamp(0.94 - rng.f(0, 0.16) - (1 - y / height) * 0.10, 0.5, 1),
      });
      // tiny random tilt so courses never read as a perfect grid
      const qq = q4.fromEuler(q4.create(), rng.f(-0.004, 0.004), rng.f(-0.010, 0.010), rng.f(-0.004, 0.004));
      const M = m4.compose(m4.create(),
        [bx, y + course / 2, faceZ - d / 2], qq, [1, 1, 1]);
      g.merge(b, M);
      x += len + rng.f(0.003, 0.010);
    }
  }

  // Solid backing behind the coursed stones. Without it every joint is a hole
  // straight through the wall, and the courses read as loose floating blocks.
  {
    const step = 0.55;
    for (let bx = -width / 2; bx < width / 2; bx += step) {
      const w = Math.min(step, width / 2 - bx);
      if (w < 0.05) break;
      let top = height;
      if (damageTop > 0) {
        const cx = bx + w / 2;
        top = height - damageTop * (0.35 + 0.65 *
          (0.5 + 0.5 * fbm3(cx * 0.42 + 11.3, 2.7, 5.1, 3))) - course * 0.55;
      }
      if (top <= 0.05) continue;
      let lo = 0;
      if (opening) {
        // skip backing that would block a window void
        const cx = bx + w / 2;
        let covered = true;
        for (let yy = 0.1; yy < top; yy += 0.25) { if (!opening(cx, yy)) { covered = false; break; } }
        if (covered) continue;
      }
      const back = block(w + 0.02, top, thickness * 0.62, { sub: 1, bevel: 0.006, ao: 0.46 });
      g.merge(back, m4.fromTranslation(m4.create(),
        [bx + w / 2, top / 2, thickness / 2 - thickness * 0.62 / 2 - 0.055]));
    }
  }
  return g;
}

/** Worn flagstone floor: irregular slabs with settled gaps. */
export function flagstoneFloor(rng, opts = {}) {
  const { width = 12, depth = 12, slab = 1.15, thickness = 0.16, z0 = 0 } = opts;
  const g = new Geo();
  const nx = Math.ceil(width / slab), nz = Math.ceil(depth / slab);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const cx = -width / 2 + (i + 0.5) * slab;
      const cz = z0 - depth / 2 + (j + 0.5) * slab;
      const w = slab - rng.f(0.05, 0.13), d = slab - rng.f(0.05, 0.13);
      // slabs settle and tilt over centuries
      // slabs settle only slightly; a deep sink leaves a visible gap under the figure
      const sink = -rng.f(0, 0.022) - Math.abs(fbm3(cx * 0.18, 0.5, cz * 0.18, 3)) * 0.022;
      const b = block(w, thickness, d, {
        sub: 2, bevel: rng.f(0.02, 0.045),
        ao: clamp(0.90 - rng.f(0, 0.14), 0.6, 1),
      });
      const qq = q4.fromEuler(q4.create(), rng.f(-0.020, 0.020), rng.f(-0.05, 0.05), rng.f(-0.020, 0.020));
      const M = m4.compose(m4.create(), [cx + rng.f(-0.02, 0.02), sink - thickness / 2, cz + rng.f(-0.02, 0.02)], qq, [1, 1, 1]);
      g.merge(b, M);
    }
  }
  return g;
}

/** Diagonal and transverse vault ribs; webbing is mostly gone. */
export function ribVault(rng, opts = {}) {
  const {
    span = ARCH.SPAN, spring = ARCH.SPRING_Y, apex = ARCH.APEX_Y,
    z = 0, bay = ARCH.BAY, webbing = 0.35,
  } = opts;
  const g = new Geo();
  const half = span / 2, hz = bay / 2;
  const ribSec = roundRectSection(0.16, 0.20, 0.07, 3);

  const ribPath = (from, to, steps = 22) => {
    const path = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = lerp(from[0], to[0], t), zz = lerp(from[2], to[2], t);
      // circular-ish rise so the rib reads as a true Gothic curve
      const y = spring + (apex - spring) * Math.sqrt(Math.max(0, 1 - (1 - t) * (1 - t)));
      path.push([x, y, zz]);
    }
    return path;
  };

  const crown = [0, apex, z];
  const springs = [
    [-half, spring, z - hz], [half, spring, z - hz],
    [-half, spring, z + hz], [half, spring, z + hz],
  ];
  for (const s of springs) {
    g.merge(sweep(ribPath(s, crown), ribSec, { up: [0, 1, 0], vScale: 14, aoFn: () => 0.80 }));
  }
  // transverse ribs across the passage at each bay boundary
  for (const zz of [z - hz, z + hz]) {
    const path = [];
    for (let i = 0; i <= 30; i++) {
      const t = i / 30;
      const p = archPoint(span, t);
      path.push([p[0], p[1] + spring, zz]);
    }
    g.merge(sweep(path, roundRectSection(0.19, 0.24, 0.08, 3), { up: [0, 0, 1], vScale: 16, aoFn: () => 0.78 }));
  }

  // surviving fragments of webbing near the springing
  if (webbing > 0) {
    for (const sgnX of [-1, 1]) for (const sgnZ of [-1, 1]) {
      const patch = new Geo();
      const N = 8;
      const idx = [];
      for (let a = 0; a <= N; a++) {
        idx.push([]);
        for (let b = 0; b <= N; b++) {
          const u = a / N, vv = b / N;
          // bilinear sweep between the diagonal rib and the transverse rib
          const x = sgnX * lerp(half, 0, u);
          const zz = z + sgnZ * lerp(hz, 0, vv);
          const rise = Math.sqrt(Math.max(0, 1 - (1 - Math.max(u, vv)) ** 2));
          const y = spring + (apex - spring) * rise - 0.10;
          idx[a].push(patch.vert(x, y, zz, 0, -1, 0, u * 3, vv * 3, 0.55));
        }
      }
      for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) {
        const u = a / N, vv = b / N;
        // ragged break-line: keep only webbing close to the springing
        const keepR = webbing * (1.25 + 0.75 * fbm3(a * 0.55 + sgnX * 3, b * 0.55 + sgnZ * 5, 2.2, 3));
        if (Math.hypot(u, vv) > keepR) continue;
        const A = idx[a][b], B = idx[a + 1][b], C = idx[a + 1][b + 1], D = idx[a][b + 1];
        if (sgnX * sgnZ > 0) patch.quad(A, B, C, D); else patch.quad(A, D, C, B);
      }
      patch.computeNormals();
      g.merge(patch);
    }
  }
  return g;
}

/** Rubble heap built from unique broken chunks. */
export function rubblePile(rng, opts = {}) {
  const { count = 22, radius = 1.6, maxSize = 0.46, center = [0, 0, 0], flatten = 0.55 } = opts;
  const g = new Geo();
  for (let i = 0; i < count; i++) {
    const a = rng.f(0, TAU);
    const rr = Math.pow(rng.f(0, 1), 0.65) * radius;
    const size = maxSize * lerp(1.0, 0.32, rr / radius) * rng.f(0.55, 1.15);
    const chunk = rubbleChunk(rng, size, size > 0.3 ? 2 : 1);
    const y = center[1] + Math.max(0, (radius - rr) * flatten * rng.f(0.25, 0.75)) + size * 0.35;
    const qq = q4.fromEuler(q4.create(), rng.f(0, TAU), rng.f(0, TAU), rng.f(0, TAU));
    const M = m4.compose(m4.create(),
      [center[0] + Math.cos(a) * rr, y, center[2] + Math.sin(a) * rr], qq, [1, 1, 1]);
    g.merge(chunk, M);
  }
  return g;
}

/** Wall bracket + hanging chain, returned as a separate metal group. */
export function hangingChain(rng, opts = {}) {
  const { from = [0, 10, 0], to = [1.2, 6.5, 0.4], slack = 1.22, linkR = 0.058 } = opts;
  const path = catenary(from, to, slack, 18);
  return chain(path, linkR * 3.0, linkR, linkR * 0.33, 7, 5);
}


/** Predicate describing a pointed-arch void — pass as ashlarWall's `opening`. */
export function pointedOpening(cx, sill, span, spring) {
  return (x, y) => {
    const dx = x - cx;
    if (y < sill || Math.abs(dx) > span / 2) return false;
    if (y <= spring) return true;
    // above the springing, follow the two-centred arch curve
    const R = span, c = dx <= 0 ? span / 2 : -span / 2;
    const r = Math.hypot(dx - c, y - spring);
    return r <= R;
  };
}

/** Corbel bracket — the projecting support a perched grotesque sits on. */
export function corbel(rng, opts = {}) {
  const { w = 0.92, h = 0.78, d = 1.05 } = opts;
  const g = new Geo();
  // stepped, undercut bracket
  g.merge(block(w, h * 0.22, d * 0.42, { sub: 1, bevel: 0.03, ao: 0.62 }),
    m4.fromTranslation(m4.create(), [0, -h * 0.89, d * 0.20]));
  g.merge(block(w * 1.03, h * 0.20, d * 0.62, { sub: 1, bevel: 0.03, ao: 0.68 }),
    m4.fromTranslation(m4.create(), [0, -h * 0.67, d * 0.11]));
  g.merge(block(w * 1.07, h * 0.20, d * 0.82, { sub: 1, bevel: 0.035, ao: 0.74 }),
    m4.fromTranslation(m4.create(), [0, -h * 0.45, d * 0.02]));
  g.merge(block(w * 1.12, h * 0.24, d * 1.0, { sub: 1, bevel: 0.04, ao: 0.82 }),
    m4.fromTranslation(m4.create(), [0, -h * 0.18, -d * 0.06]));
  g.merge(block(w * 1.22, 0.10, d * 1.08, { sub: 1, bevel: 0.03, ao: 0.9 }),
    m4.fromTranslation(m4.create(), [0, 0.0, -d * 0.08]));
  return g;
}
