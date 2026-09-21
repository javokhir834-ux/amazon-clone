// The hooded figure. The rigid upper garment (torso, shoulder mantle, cowl,
// sleeves) is sculpted as one SDF so the fabric reads as continuous cloth,
// then polygonised and auto-skinned. The skirt below the waist is NOT part of
// this mesh — it is simulated (see cloth.js).
import {
  sdSphere, sdEllipsoid, sdBox, sdCapsule, sdRoundCone, sdTorus,
  smin, smax, tr, rotX, rotY, rotZ,
} from '../geom/sdf.js';
import { polygonize } from '../geom/polygonize.js';
import { Geo } from '../geom/builder.js';
import { Skeleton, autoWeights, smoothWeights } from './skeleton.js';
import { verticalWeights, Sleeve, buildHand, buildBoot } from './parts.js';
import { fbm3, ridged3, Rng } from '../core/noise.js';
import { clamp, lerp, v3, m4, TAU } from '../core/math.js';

export const WAIST_Y = 0.93;          // where the simulated skirt is pinned
export const FIGURE_HEIGHT = 1.80;

/** Elliptical column whose radii vary with height — the robe body. */
function ellipticalColumn(x, y, z, rxFn, rzFn) {
  const rx = rxFn(y), rz = rzFn(y);
  const q = Math.hypot(x / rx, z / rz);
  return (q - 1) * Math.min(rx, rz);
}

/** Piecewise-smooth radius profile. */
function prof(y, pts) {
  if (y <= pts[0][0]) return pts[0][1];
  if (y >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
  for (let i = 0; i < pts.length - 1; i++) {
    const [y0, r0] = pts[i], [y1, r1] = pts[i + 1];
    if (y >= y0 && y <= y1) {
      const t = (y - y0) / (y1 - y0);
      return r0 + (r1 - r0) * (t * t * (3 - 2 * t));
    }
  }
  return pts[pts.length - 1][1];
}

// Shoulder width ~0.42 m overall. Keeping the torso this narrow is what lets
// the sleeves read as separate limbs instead of fusing into the mantle.
const TORSO_RX = [[0.78, 0.168], [0.95, 0.170], [1.12, 0.176], [1.26, 0.186],
                  [1.38, 0.200], [1.45, 0.208], [1.51, 0.186], [1.56, 0.128]];
const TORSO_RZ = [[0.78, 0.128], [0.95, 0.130], [1.12, 0.134], [1.26, 0.140],
                  [1.38, 0.150], [1.45, 0.156], [1.51, 0.140], [1.56, 0.112]];

/**
 * Upper-garment field, rest pose (arms hanging).
 * `flameSide` gets a visible hand; the other stays buried in its cuff.
 */
export function robeField(opts = {}) {
  const { flameSide = 'L', folds = 1 } = opts;
  const sgn = flameSide === 'L' ? 1 : -1;

  return function field(x, y, z) {
    const p = [x, y, z];
    const m = [Math.abs(x), y, z];

    /* --- torso --- */
    let d = ellipticalColumn(x, y, z, (yy) => prof(yy, TORSO_RX), (yy) => prof(yy, TORSO_RZ));
    d = smax(d, y - 1.560, 0.045);
    d = smax(d, 0.795 - y, 0.05);

    /* --- shoulder mantle: a short cape, kept narrower than the sleeves --- */
    const mantleTop = 1.490, mantleBot = 1.215;
    if (y > mantleBot - 0.14 && y < mantleTop + 0.10) {
      const ty = clamp((mantleTop - y) / (mantleTop - mantleBot), 0, 1);
      const mr = 0.176 + 0.052 * Math.pow(ty, 0.70);
      const ang = Math.atan2(z, x);
      const hemWobble = 0.038 * Math.sin(ang * 5 + 0.8) + 0.019 * Math.sin(ang * 11 - 2.1);
      const mz = 0.82 + 0.16 * Math.abs(Math.cos(ang));
      const minr = Math.min(mr, mr * mz);
      let mant = Math.hypot(x / mr, z / (mr * mz)) * minr - minr;
      mant = smax(mant, y - mantleTop, 0.05);
      mant = smax(mant, (mantleBot + hemWobble) - y, 0.04);
      d = smin(d, mant, 0.038);
    }

    /* --- cowl --- */
    let hood = sdEllipsoid(tr(p, [0, 1.705, -0.012]), [0.156, 0.191, 0.172]);
    hood = smin(hood, sdRoundCone(p, [0, 1.782, -0.030], [0, 1.900, -0.158], 0.086, 0.022), 0.065);
    hood = smin(hood, sdEllipsoid(tr(p, [0, 1.552, -0.018]), [0.186, 0.086, 0.174]), 0.06);
    // hollow shell
    hood = smax(hood, -sdEllipsoid(tr(p, [0, 1.700, 0.018]), [0.124, 0.156, 0.142]), 0.02);
    // face opening: a cone flaring forward cuts a true hood mouth
    hood = smax(hood, -sdRoundCone(p, [0, 1.692, 0.010], [0, 1.670, 0.400], 0.081, 0.128), 0.020);
    d = smin(d, hood, 0.040);

    /* --- head set deep inside the cowl: never lit except by the flame --- */
    d = smin(d, sdEllipsoid(tr(p, [0, 1.686, -0.052]), [0.070, 0.090, 0.072]), 0.035);

    /* --- shoulder caps: the sleeves are swept procedurally and socket here --- */
    d = smin(d, sdEllipsoid(tr(m, [0.163, 1.448, 0.000]), [0.098, 0.092, 0.092]), 0.05);

    /* --- fabric folds --- */
    if (folds > 0) {
      const ang = Math.atan2(z, x);
      const vertFold = Math.cos(ang * 5 + Math.sin(y * 1.7) * 1.4) * 0.0085
                     + Math.cos(ang * 9 - Math.sin(y * 1.1 + 2.2) * 1.0) * 0.0040;
      const fade = clamp(1.25 - y * 0.42, 0.30, 1.1);
      d += vertFold * fade * folds;
      d += fbm3(x * 16, y * 16, z * 16, 3) * 0.0034 * folds;
      d += (ridged3(x * 7.5, y * 5.2, z * 7.5, 3) - 0.5) * 0.0048 * folds;
    }
    return d;
  };
}

/** Simple boots so the hem never reveals empty space underneath. */
function bootsGeo(skel) {
  const g = new Geo();
  const f = (x, y, z) => {
    const p = [x, y, z], m = [Math.abs(x), y, z];
    let d = sdRoundCone(m, [0.100, 0.135, -0.020], [0.100, 0.052, 0.080], 0.072, 0.060);
    d = smin(d, sdEllipsoid(tr(m, [0.100, 0.046, 0.058]), [0.064, 0.044, 0.112]), 0.04);
    d = smin(d, sdRoundCone(m, [0.100, 0.130, -0.015], [0.100, 0.255, -0.012], 0.070, 0.082), 0.04);
    d += fbm3(x * 22, y * 22, z * 22, 2) * 0.0025;
    return d;
  };
  return polygonize(f, { min: [-0.20, 0.0, -0.13], max: [0.20, 0.29, 0.20] },
    [30, 22, 25], { weldEps: 0.005 });
}

/**
 * Build the figure.
 * @returns { geo, idx, wgt, skirtAnchor, stats }
 */
export function buildFigure(opts = {}) {
  const { voxel = 0.0155, flameSide = 'L', folds = 1, skel = new Skeleton() } = opts;
  const field = robeField({ flameSide, folds });
  const bounds = { min: [-0.30, 0.76, -0.33], max: [0.30, 1.96, 0.33] };
  const res = [
    Math.ceil((bounds.max[0] - bounds.min[0]) / voxel),
    Math.ceil((bounds.max[1] - bounds.min[1]) / voxel),
    Math.ceil((bounds.max[2] - bounds.min[2]) / voxel),
  ];
  const geo = polygonize(field, bounds, res, { weldEps: voxel * 0.24 });

  geo.bakeCavity(0.55, 1.0);
  // heavy dark fabric: crevices and undersides hold grime
  geo.shadeAO((p, n) => clamp(0.62 + 0.38 * (n[1] * 0.5 + 0.5), 0.35, 1));

  // Height-graded weights: the torso and cowl bend with the spine chain and
  // cannot tear, because the weight field varies only with Y.
  const { idx, wgt } = verticalWeights(geo, skel);

  const sleeves = { L: new Sleeve('L'), R: new Sleeve('R') };
  const hands = { L: buildHand(skel, 'L'), R: buildHand(skel, 'R') };
  const boots = { L: buildBoot(skel, 'L'), R: buildBoot(skel, 'R') };

  return {
    geo, idx, wgt, sleeves, hands, boots, skel,
    skirtAnchor: WAIST_Y,
    stats: {
      verts: geo.vertexCount, tris: geo.triCount,
      sleeveTris: sleeves.L.geo.triCount * 2,
      handTris: hands.L.triCount * 2, bootTris: boots.L.triCount * 2,
    },
  };
}

/** Interleave into the skinned vertex layout: pos3 nrm3 uv2 ao1 bone4 weight4 = 17. */
export const SKIN_VERT_FLOATS = 17;
export function interleaveSkinned(geo, idx, wgt) {
  const n = geo.vertexCount;
  const out = new Float32Array(n * SKIN_VERT_FLOATS);
  for (let i = 0; i < n; i++) {
    const s = i * 9, d = i * SKIN_VERT_FLOATS;
    for (let k = 0; k < 9; k++) out[d + k] = geo.v[s + k];
    for (let k = 0; k < 4; k++) out[d + 9 + k] = idx[i * 4 + k];
    for (let k = 0; k < 4; k++) out[d + 13 + k] = wgt[i * 4 + k];
  }
  return out;
}
