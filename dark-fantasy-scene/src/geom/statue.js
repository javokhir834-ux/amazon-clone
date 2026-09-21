// Monstrous guardian statues, sculpted as SDF fields and polygonised into
// real meshes. Two distinct sculpts; each instance gets its own erosion and
// battle damage so repeats never read as copies.
import {
  sdSphere, sdEllipsoid, sdBox, sdCapsule, sdRoundCone, smin, smax, ssub,
  tr, rotX, rotY, rotZ, surfaceDetail,
} from './sdf.js';
import { polygonize } from './polygonize.js';
import { Rng, fbm3, ridged3 } from '../core/noise.js';
import { m4, v3, clamp } from '../core/math.js';

/* =======================================================================
   SCULPT A — crouching winged grotesque. Hunched, weight forward, wings
   folded tight to the back, head lowered to watch the passage below.
   Faces +Z. Origin at the underside of the base rock.
   ======================================================================= */
export function grotesqueField(o = {}) {
  const { detail = 1, damageSeed = 11, damage = 1 } = o;
  const dr = new Rng(damageSeed);
  // asymmetric damage volumes, chosen once per instance
  const chips = [];
  for (let i = 0; i < 3 + Math.round(damage * 3); i++) {
    chips.push({
      c: [dr.f(-0.62, 0.62), dr.f(0.35, 2.15), dr.f(-0.70, 0.62)],
      r: dr.f(0.07, 0.20) * damage,
    });
  }
  const bigBreak = { c: [dr.sign() * dr.f(0.28, 0.50), dr.f(1.85, 2.15), dr.f(-0.35, 0.10)], r: dr.f(0.16, 0.30) * damage };

  return function field(x, y, z) {
    const p = [x, y, z];
    const m = [Math.abs(x), y, z];              // mirrored domain for paired limbs

    /* --- base rock the figure is carved out of --- */
    let d = sdEllipsoid(tr(p, [0, 0.10, -0.02]), [0.66, 0.13, 0.62]);

    /* --- core masses --- */
    const pelvis = sdEllipsoid(tr(p, [0, 0.92, -0.14]), [0.40, 0.33, 0.38]);
    const chest  = sdEllipsoid(rotX(tr(p, [0, 1.32, 0.04]), -0.22), [0.43, 0.37, 0.33]);
    let body = smin(pelvis, chest, 0.20);
    // hunched upper back hump
    body = smin(body, sdEllipsoid(tr(p, [0, 1.52, -0.16]), [0.34, 0.20, 0.26]), 0.16);
    d = smin(d, body, 0.14);

    /* --- shoulders --- */
    d = smin(d, sdSphere(tr(m, [0.37, 1.44, 0.02]), 0.175), 0.13);

    /* --- neck + skull --- */
    d = smin(d, sdCapsule(p, [0, 1.50, 0.02], [0, 1.68, 0.24], 0.135), 0.11);
    let head = sdEllipsoid(tr(p, [0, 1.76, 0.36]), [0.195, 0.185, 0.235]);
    // heavy brow ridge
    head = smin(head, sdBox(rotX(tr(p, [0, 1.845, 0.45]), 0.22), [0.20, 0.045, 0.085], 0.03), 0.055);
    // muzzle + lower jaw
    head = smin(head, sdRoundCone(p, [0, 1.735, 0.40], [0, 1.675, 0.635], 0.135, 0.075), 0.075);
    head = smin(head, sdRoundCone(p, [0, 1.660, 0.38], [0, 1.632, 0.575], 0.105, 0.058), 0.055);
    // cheekbones
    head = smin(head, sdSphere(tr(m, [0.145, 1.755, 0.44]), 0.075), 0.06);
    d = smin(d, head, 0.07);

    // eye sockets carved back in — reads as deep shadow under the brow
    d = smax(d, -sdSphere(tr(m, [0.105, 1.792, 0.495]), 0.062), 0.028);

    /* --- horns: three tapering segments sweeping back --- */
    let horn = sdRoundCone(m, [0.115, 1.895, 0.30], [0.205, 2.040, 0.14], 0.058, 0.044);
    horn = Math.min(horn, sdRoundCone(m, [0.205, 2.040, 0.14], [0.265, 2.065, -0.105], 0.044, 0.029));
    horn = Math.min(horn, sdRoundCone(m, [0.265, 2.065, -0.105], [0.285, 1.965, -0.285], 0.029, 0.010));
    d = smin(d, horn, 0.035);
    // swept-back ears
    d = smin(d, sdRoundCone(m, [0.175, 1.845, 0.235], [0.295, 1.945, 0.10], 0.052, 0.014), 0.035);

    /* --- folded wings: leading bone, finger struts, thin membrane --- */
    let wing = sdRoundCone(m, [0.335, 1.500, -0.06], [0.520, 2.300, -0.255], 0.092, 0.055);
    wing = Math.min(wing, sdRoundCone(m, [0.520, 2.300, -0.255], [0.405, 0.950, -0.520], 0.055, 0.022));
    // finger struts fanning down the trailing edge
    wing = Math.min(wing, sdRoundCone(m, [0.505, 2.255, -0.250], [0.455, 1.700, -0.600], 0.040, 0.014));
    wing = Math.min(wing, sdRoundCone(m, [0.500, 2.235, -0.255], [0.435, 1.330, -0.620], 0.036, 0.013));
    // membrane — deliberately thin so it catches rim light like carved slate
    const memb = sdEllipsoid(rotY(rotZ(tr(m, [0.462, 1.560, -0.360]), -0.10), 0.16), [0.034, 0.640, 0.300]);
    wing = smin(wing, memb, 0.055);
    d = smin(d, wing, 0.055);

    /* --- forelimbs gripping the ledge --- */
    let arm = sdRoundCone(m, [0.355, 1.420, 0.10], [0.500, 1.020, 0.300], 0.118, 0.086);
    arm = Math.min(arm, sdRoundCone(m, [0.500, 1.020, 0.300], [0.445, 0.665, 0.455], 0.086, 0.066));
    arm = smin(arm, sdEllipsoid(tr(m, [0.425, 0.600, 0.520]), [0.095, 0.062, 0.125]), 0.05);
    d = smin(d, arm, 0.07);
    // claws — three per hand, splayed over the ledge edge
    for (let i = 0; i < 3; i++) {
      const sx = 0.345 + i * 0.075, sz = 0.615 - Math.abs(i - 1) * 0.02;
      d = smin(d, sdRoundCone(m, [sx, 0.580, sz], [sx + 0.012, 0.505, sz + 0.115], 0.030, 0.007), 0.022);
    }

    /* --- crouched hind legs --- */
    let leg = sdRoundCone(m, [0.225, 0.930, -0.06], [0.385, 0.660, 0.300], 0.180, 0.120);
    leg = Math.min(leg, sdRoundCone(m, [0.385, 0.660, 0.300], [0.300, 0.230, 0.060], 0.120, 0.078));
    leg = smin(leg, sdRoundCone(m, [0.300, 0.230, 0.060], [0.300, 0.088, 0.320], 0.082, 0.070), 0.05);
    d = smin(d, leg, 0.08);
    for (let i = 0; i < 3; i++) {
      const sx = 0.225 + i * 0.075;
      d = smin(d, sdRoundCone(m, [sx, 0.082, 0.300], [sx, 0.058, 0.415], 0.030, 0.008), 0.022);
    }

    /* --- tail curling round the base --- */
    let tail = sdRoundCone(p, [0, 0.880, -0.360], [0.070, 0.700, -0.630], 0.115, 0.082);
    tail = Math.min(tail, sdRoundCone(p, [0.070, 0.700, -0.630], [0.020, 0.430, -0.800], 0.082, 0.050));
    tail = Math.min(tail, sdRoundCone(p, [0.020, 0.430, -0.800], [-0.120, 0.235, -0.720], 0.050, 0.018));
    d = smin(d, tail, 0.06);

    /* --- dorsal spines --- */
    for (let i = 0; i < 5; i++) {
      const t = i / 4;
      const by = 1.560 - t * 0.560, bz = -0.150 - t * 0.170;
      const h = 0.085 - t * 0.035;
      d = smin(d, sdRoundCone(p, [0, by, bz], [0, by + h * 0.55, bz - h], h * 0.42, 0.006), 0.028);
    }

    /* --- carved stone surface: tool facets + weathering --- */
    if (detail > 0) {
      d += surfaceDetail(p, 2.6, 0.016 * detail);
      d += fbm3(x * 11.0, y * 11.0, z * 11.0, 2) * 0.0045 * detail;
      // vertical rain-erosion channels
      d += (ridged3(x * 7.0, y * 1.4, z * 7.0, 2) - 0.5) * 0.010 * detail;
    }

    /* --- battle damage / age --- */
    for (const c of chips) d = smax(d, -sdSphere(tr(p, c.c), c.r), 0.02);
    d = smax(d, -sdSphere(tr(p, bigBreak.c), bigBreak.r), 0.035);
    return d;
  };
}

/* =======================================================================
   SCULPT B — tall robed/columnar sentinel: a hooded mourner figure, arms
   crossed, face lost to erosion. Reads as a pillar statue flanking the aisle.
   ======================================================================= */
/** Smooth piecewise radius profile — gives the robe a real silhouette. */
function profileRadius(y, pts) {
  if (y <= pts[0][0]) return pts[0][1];
  if (y >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
  for (let i = 0; i < pts.length - 1; i++) {
    const [y0, r0] = pts[i], [y1, r1] = pts[i + 1];
    if (y >= y0 && y <= y1) {
      const t = (y - y0) / (y1 - y0);
      const s = t * t * (3 - 2 * t);
      return r0 + (r1 - r0) * s;
    }
  }
  return pts[pts.length - 1][1];
}

const ROBE_PROFILE = [
  [0.00, 0.575], [0.16, 0.505], [0.42, 0.455], [0.80, 0.420],
  [1.25, 0.388], [1.70, 0.362], [2.05, 0.346], [2.30, 0.312],
];

/* =======================================================================
   SCULPT B — hooded mourner sentinel. A standing robed figure with a deep
   cowl, crossed forearms and a pooled hem, flanking the aisle.
   ======================================================================= */
export function sentinelField(o = {}) {
  const { detail = 1, damageSeed = 27, damage = 1 } = o;
  const dr = new Rng(damageSeed);
  // damage is seeded ON the surface so chips never punch through the figure
  const chips = [];
  for (let i = 0; i < 3 + Math.round(damage * 2); i++) {
    const cy = dr.f(0.25, 2.45);
    const ca = dr.f(0, Math.PI * 2);
    const cr = profileRadius(cy, ROBE_PROFILE);
    chips.push({
      c: [Math.cos(ca) * (cr + 0.030), cy, Math.sin(ca) * (cr + 0.030)],
      r: dr.f(0.035, 0.078) * damage,
    });
  }
  const headBreak = dr.f(0, 1) < 0.40;
  const lean = dr.f(-0.035, 0.035);

  return function field(x, y, z) {
    const p0 = [x, y, z];
    // slight forward lean so the figure never reads as a plumb obelisk
    const p = [x, y, z - lean * y];
    const m = [Math.abs(p[0]), p[1], p[2]];

    /* plinth */
    let d = sdBox(tr(p0, [0, 0.085, 0]), [0.60, 0.085, 0.60], 0.035);
    d = smin(d, sdBox(tr(p0, [0, 0.175, 0]), [0.535, 0.055, 0.535], 0.03), 0.03);

    /* robe column from the radius profile */
    const rad = Math.hypot(p[0], p[2]);
    const ang = Math.atan2(p[2], p[0]);
    let robeR = profileRadius(p[1], ROBE_PROFILE);
    // drapery: two interfering fold frequencies, deepest at the hem
    const foldFade = clamp(1.25 - p[1] * 0.34, 0.35, 1.25);
    const folds =
      Math.cos(ang * 7 + Math.sin(p[1] * 1.15) * 1.25) * 0.0245 +
      Math.cos(ang * 13 - Math.sin(p[1] * 0.8 + 1.7) * 0.9) * 0.0115 +
      fbm3(Math.cos(ang) * 1.6, p[1] * 0.75, Math.sin(ang) * 1.6, 3) * 0.020;
    robeR += folds * foldFade;
    let robe = rad - robeR;
    robe = smax(robe, p[1] - 2.33, 0.09);
    robe = smax(robe, 0.20 - p[1], 0.055);
    d = smin(d, robe, 0.075);

    /* pooled hem spilling onto the plinth */
    d = smin(d, sdEllipsoid(tr(p, [0, 0.235, 0]), [0.575, 0.105, 0.575]), 0.07);

    /* shoulders, neck, cowl */
    d = smin(d, sdEllipsoid(tr(p, [0, 2.345, -0.01]), [0.355, 0.165, 0.315]), 0.10);
    d = smin(d, sdCapsule(p, [0, 2.40, 0.01], [0, 2.50, 0.01], 0.125), 0.07);
    let hood = sdEllipsoid(tr(p, [0, 2.605, -0.035]), [0.255, 0.272, 0.285]);
    // hollow the cowl out toward +Z so the face sits in deep shadow
    hood = smax(hood, -sdEllipsoid(tr(p, [0, 2.575, 0.135]), [0.180, 0.195, 0.245]), 0.035);
    // peaked front edge of the hood
    hood = smin(hood, sdRoundCone(p, [0, 2.80, -0.10], [0, 2.62, 0.16], 0.075, 0.045), 0.06);
    d = smin(d, hood, 0.045);

    /* face receding inside the cowl, or sheared away entirely */
    if (!headBreak) {
      d = smin(d, sdEllipsoid(tr(p, [0, 2.545, 0.045]), [0.118, 0.145, 0.120]), 0.045);
      d = smax(d, -sdSphere(tr(m, [0.055, 2.585, 0.145]), 0.048), 0.025);   // eye hollows
    } else {
      d = smax(d, -sdSphere(tr(p, [0.13, 2.74, 0.10]), 0.30), 0.035);
    }

    /* crossed forearms, held proud of the chest so they read in silhouette */
    let arms = sdRoundCone(p, [-0.285, 1.815, 0.275], [0.255, 1.985, 0.315], 0.092, 0.076);
    arms = smin(arms, sdRoundCone(p, [0.285, 1.855, 0.315], [-0.245, 2.010, 0.270], 0.086, 0.072), 0.05);
    // hands tucked into opposite sleeves
    arms = smin(arms, sdEllipsoid(tr(m, [0.270, 1.925, 0.300]), [0.105, 0.088, 0.105]), 0.05);
    d = smin(d, arms, 0.055);
    /* hanging sleeve masses */
    d = smin(d, sdEllipsoid(tr(m, [0.335, 2.055, 0.055]), [0.125, 0.315, 0.160]), 0.085);

    if (detail > 0) {
      d += surfaceDetail(p, 2.9, 0.013 * detail);
      d += (ridged3(p[0] * 6.2, p[1] * 1.15, p[2] * 6.2, 3) - 0.5) * 0.011 * detail;
      d += fbm3(p[0] * 13, p[1] * 13, p[2] * 13, 2) * 0.0038 * detail;
    }
    for (const c of chips) d = smax(d, -sdSphere(tr(p, c.c), c.r), 0.02);
    return d;
  };
}

/** Polygonise a statue field into a renderable Geo. */
export function buildStatue(kind, opts = {}) {
  const { voxel = 0.028, damageSeed = 11, damage = 1, detail = 1 } = opts;
  const field = kind === 'sentinel'
    ? sentinelField({ detail, damageSeed, damage })
    : grotesqueField({ detail, damageSeed, damage });
  const bounds = kind === 'sentinel'
    ? { min: [-0.72, -0.05, -0.72], max: [0.72, 2.80, 0.72] }
    : { min: [-0.85, -0.05, -0.95], max: [0.85, 2.30, 0.85] };
  const res = [
    Math.ceil((bounds.max[0] - bounds.min[0]) / voxel),
    Math.ceil((bounds.max[1] - bounds.min[1]) / voxel),
    Math.ceil((bounds.max[2] - bounds.min[2]) / voxel),
  ];
  const g = polygonize(field, bounds, res, { weldEps: voxel * 0.22 });
  g.bakeCavity(0.62, 1.15);
  // upward faces collect more grime/lighter dust; undersides stay dark
  g.shadeAO((pos, nrm) => clamp(0.66 + 0.34 * (nrm[1] * 0.5 + 0.5) + 0.10 * (pos[1] / 2.4), 0.3, 1));
  return g;
}
