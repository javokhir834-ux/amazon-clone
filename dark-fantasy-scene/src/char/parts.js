// Character parts that are NOT linear-blend skinned.
//
// Why: LBS of a single sculpted blob melts at the shoulders and cowl. Instead
//  * the torso/hood uses weights that vary ONLY with height, which cannot tear;
//  * the sleeves are swept along the live bone chain every frame, so they
//    deform exactly and never collapse at the elbow;
//  * hands and boots ride a single bone as rigid attachments.
import { Geo, sweep, circleSection, VERT_FLOATS } from '../geom/builder.js';
import { polygonize } from '../geom/polygonize.js';
import { sdEllipsoid, sdRoundCone, smin, tr } from '../geom/sdf.js';
import { fbm3 } from '../core/noise.js';
import { m4, v3, clamp, lerp, smoothstep } from '../core/math.js';

/* ================= torso: height-graded skin weights ================= */

/** Bone authority as a function of height — smooth by construction. */
const SPINE_MAP = [
  [0.700, 'pelvis'], [1.040, 'spine1'], [1.240, 'spine2'],
  [1.400, 'chest'],  [1.530, 'neck'],   [1.680, 'head'], [2.000, 'head'],
];

/**
 * Weights that depend only on Y. Neighbouring vertices therefore always get
 * near-identical weights, which is what makes tearing impossible.
 */
export function verticalWeights(geo, skel) {
  const n = geo.vertexCount;
  const idx = new Uint16Array(n * 4);
  const wgt = new Float32Array(n * 4);
  const ids = SPINE_MAP.map(([, name]) => skel.id(name));
  const p = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    geo.getPos(i, p);
    const y = p[1];
    let lo = 0;
    while (lo < SPINE_MAP.length - 2 && y > SPINE_MAP[lo + 1][0]) lo++;
    const y0 = SPINE_MAP[lo][0], y1 = SPINE_MAP[lo + 1][0];
    const t = smoothstep(y0, y1, y);
    idx[i * 4] = ids[lo];       wgt[i * 4] = 1 - t;
    idx[i * 4 + 1] = ids[lo + 1]; wgt[i * 4 + 1] = t;
    idx[i * 4 + 2] = ids[lo];   wgt[i * 4 + 2] = 0;
    idx[i * 4 + 3] = ids[lo];   wgt[i * 4 + 3] = 0;
  }
  return { idx, wgt };
}

/* ================= sleeves: swept along the live bone chain ================= */

// Flares at the cuff then closes down onto the wrist, so the sweep's end cap is
// small and the hand emerges from it instead of a flat disc facing the camera.
const SLEEVE_RADIUS = [
  [0.00, 0.096], [0.22, 0.086], [0.52, 0.080], [0.76, 0.094],
  [0.90, 0.108], [1.00, 0.072],
];
function sleeveRadius(t) {
  for (let i = 0; i < SLEEVE_RADIUS.length - 1; i++) {
    const [t0, r0] = SLEEVE_RADIUS[i], [t1, r1] = SLEEVE_RADIUS[i + 1];
    if (t >= t0 && t <= t1) {
      const u = (t - t0) / (t1 - t0);
      return lerp(r0, r1, u * u * (3 - 2 * u));
    }
  }
  return SLEEVE_RADIUS[SLEEVE_RADIUS.length - 1][1];
}

/**
 * Rebuilt every frame from the current pose — 132 triangles, negligible cost,
 * and perfect deformation with no skinning artefacts.
 */
export class Sleeve {
  constructor(side = 'L', segments = 11, radial = 10) {
    this.side = side;
    this.segments = segments;
    this.radial = radial;
    this.section = circleSection(1, radial);
    this.geo = this._build(this._defaultPath());
    this.vertexData = new Float32Array(this.geo.v);
  }
  _defaultPath() {
    const s = this.side === 'L' ? 1 : -1;
    return [
      [s * 0.170, 1.452, 0.000], [s * 0.3078, 1.2345, 0.012],
      [s * 0.4377, 1.0267, 0.024], [s * 0.4759, 0.9656, 0.028],
    ];
  }
  _build(ctrl) {
    const path = this._resample(ctrl);
    return sweep(path, this.section, {
      up: [0, 0, 1],
      scaleFn: (t) => sleeveRadius(t),
      uScale: 1.6, vScale: 2.4, capEnds: true,
      aoFn: (pos, t) => clamp(0.58 + 0.34 * (1 - t), 0.4, 1),
    });
  }
  /** Catmull-Rom through shoulder/elbow/wrist/cuff so the elbow reads as a curve. */
  _resample(ctrl) {
    const out = [];
    const n = this.segments;
    const pt = (i) => ctrl[clamp(i, 0, ctrl.length - 1)];
    for (let i = 0; i < n; i++) {
      const u = (i / (n - 1)) * (ctrl.length - 1);
      const k = Math.min(Math.floor(u), ctrl.length - 2);
      const f = u - k;
      const p0 = pt(k - 1), p1 = pt(k), p2 = pt(k + 1), p3 = pt(k + 2);
      const q = [0, 0, 0];
      for (let c = 0; c < 3; c++) {
        q[c] = 0.5 * ((2 * p1[c]) + (-p0[c] + p2[c]) * f +
          (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * f * f +
          (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * f * f * f);
      }
      out.push(q);
    }
    return out;
  }
  /** Re-sweep from the skeleton's current pose (character-local space). */
  update(skel) {
    const S = this.side;
    const w = skel.worldPos('wrist' + S), h = skel.worldPos('hand' + S);
    // End the cuff just past the wrist. Running the sweep all the way to the
    // hand bone buries the hand inside the sleeve.
    const cuff = [w[0] + (h[0] - w[0]) * 0.30, w[1] + (h[1] - w[1]) * 0.30, w[2] + (h[2] - w[2]) * 0.30];
    const ctrl = [
      skel.worldPos('shoulder' + S), skel.worldPos('elbow' + S),
      [w[0], w[1], w[2]], cuff,
    ];
    const g = this._build(ctrl);
    // topology is fixed, so only positions and normals need re-uploading
    const src = g.v, dst = this.vertexData;
    for (let i = 0; i < dst.length / VERT_FLOATS; i++) {
      const o = i * VERT_FLOATS;
      dst[o] = src[o]; dst[o + 1] = src[o + 1]; dst[o + 2] = src[o + 2];
      dst[o + 3] = src[o + 3]; dst[o + 4] = src[o + 4]; dst[o + 5] = src[o + 5];
    }
    return this.vertexData;
  }
}

/* ================= rigid attachments ================= */

/**
 * Cupped hand, built in REST-WORLD space. Skinning matrices are
 * world * inverseRestWorld, so they must be applied to rest-world coordinates;
 * a mesh built around a local origin would be flung away from the body.
 */
export function buildHand(skel, side = 'L') {
  const s = side === 'L' ? 1 : -1;
  const rest = skel.restWorld[skel.id('hand' + side)];
  const ox = rest[12], oy = rest[13], oz = rest[14];
  const f = (x, y, z) => {
    const p = [x, y, z];
    let d = sdEllipsoid(tr(p, [ox, oy, oz + 0.012]), [0.046, 0.054, 0.052]);
    d = smin(d, sdRoundCone(p, [ox, oy + 0.008, oz + 0.040], [ox - s * 0.020, oy + 0.036, oz + 0.066], 0.019, 0.012), 0.022);
    d = smin(d, sdRoundCone(p, [ox + s * 0.022, oy - 0.004, oz + 0.032], [ox + s * 0.032, oy + 0.028, oz + 0.060], 0.017, 0.011), 0.022);
    d = smin(d, sdRoundCone(p, [ox - s * 0.014, oy - 0.010, oz + 0.030], [ox - s * 0.022, oy + 0.018, oz + 0.056], 0.016, 0.010), 0.022);
    // wrist stub that plugs the sleeve cuff
    d = smin(d, sdRoundCone(p, [ox, oy, oz - 0.010], [ox, oy + 0.004, oz - 0.062], 0.040, 0.048), 0.03);
    d += fbm3(x * 30, y * 30, z * 30, 2) * 0.0018;
    return d;
  };
  const g = polygonize(f,
    { min: [ox - 0.095, oy - 0.085, oz - 0.100], max: [ox + 0.095, oy + 0.085, oz + 0.110] },
    [17, 16, 19], { weldEps: 0.006 });
  g.bakeCavity(0.5);
  return g;
}

/** Boot, built in REST-WORLD space for the same reason as the hand. */
export function buildBoot(skel, side = 'L') {
  const rest = skel.restWorld[skel.id('ankle' + side)];
  const ox = rest[12], oy = rest[13], oz = rest[14];
  const f = (x, y, z) => {
    const p = [x, y, z];
    let d = sdRoundCone(p, [ox, oy + 0.035, oz - 0.020], [ox, oy - 0.048, oz + 0.080], 0.072, 0.058);
    d = smin(d, sdEllipsoid(tr(p, [ox, oy - 0.052, oz + 0.058]), [0.062, 0.042, 0.110]), 0.04);
    d = smin(d, sdRoundCone(p, [ox, oy + 0.030, oz - 0.015], [ox, oy + 0.155, oz - 0.012], 0.070, 0.082), 0.04);
    d += fbm3(x * 24, y * 24, z * 24, 2) * 0.0026;
    return d;
  };
  const g = polygonize(f,
    { min: [ox - 0.105, oy - 0.115, oz - 0.115], max: [ox + 0.105, oy + 0.185, oz + 0.200] },
    [15, 21, 22], { weldEps: 0.008 });
  g.bakeCavity(0.55);
  g.shadeAO((pos, n) => clamp(0.55 + 0.45 * (n[1] * 0.5 + 0.5), 0.35, 1));
  return g;
}
