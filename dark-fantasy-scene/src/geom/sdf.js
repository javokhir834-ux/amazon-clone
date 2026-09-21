// Signed-distance modelling kit. Used to sculpt the guardian statues and
// the carved capitals, which are then polygonised into real triangle meshes.
import { clamp, lerp } from '../core/math.js';
import { fbm3, ridged3, noise3 } from '../core/noise.js';

/* ---- primitives (p is [x,y,z]) ---- */
export const sdSphere = (p, r) => Math.hypot(p[0], p[1], p[2]) - r;

export function sdEllipsoid(p, r) {
  const k0 = Math.hypot(p[0] / r[0], p[1] / r[1], p[2] / r[2]);
  const k1 = Math.hypot(p[0] / (r[0] * r[0]), p[1] / (r[1] * r[1]), p[2] / (r[2] * r[2]));
  return k1 === 0 ? -Math.min(r[0], r[1], r[2]) : k0 * (k0 - 1) / k1;
}

export function sdBox(p, b, r = 0) {
  const qx = Math.abs(p[0]) - b[0] + r, qy = Math.abs(p[1]) - b[1] + r, qz = Math.abs(p[2]) - b[2] + r;
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
  return Math.hypot(ox, oy, oz) + Math.min(Math.max(qx, qy, qz), 0) - r;
}

/** capsule between a and b */
export function sdCapsule(p, a, b, r) {
  const pax = p[0] - a[0], pay = p[1] - a[1], paz = p[2] - a[2];
  const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2];
  const dd = bax * bax + bay * bay + baz * baz;
  const h = dd < 1e-9 ? 0 : clamp((pax * bax + pay * bay + paz * baz) / dd, 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h, paz - baz * h) - r;
}

/** cone-capsule: radius lerps a->b (limbs, horns, claws) */
export function sdRoundCone(p, a, b, r1, r2) {
  const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2];
  const l2 = bax * bax + bay * bay + baz * baz;
  if (l2 < 1e-9) return Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]) - r1;
  const rr = r1 - r2;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  const pax = p[0] - a[0], pay = p[1] - a[1], paz = p[2] - a[2];
  const y = pax * bax + pay * bay + paz * baz;
  const z = y - l2;
  const xp = pax * l2 - bax * y, yp = pay * l2 - bay * y, zp = paz * l2 - baz * y;
  const x2 = xp * xp + yp * yp + zp * zp;
  const y2 = y * y * l2, z2 = z * z * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(Math.max(x2 + z2, 0)) * il2 - r2;
  if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(Math.max(x2 + y2, 0)) * il2 - r1;
  return (Math.sqrt(Math.max(x2 * a2 * il2, 0)) + y * rr) * il2 - r1;
}

export function sdTorus(p, R, r) { return Math.hypot(Math.hypot(p[0], p[2]) - R, p[1]) - r; }
export const sdPlaneY = (p, y) => p[1] - y;

/* ---- operators ---- */
export const opUnion = (a, b) => Math.min(a, b);
export const opSub = (a, b) => Math.max(a, -b);
export const opInter = (a, b) => Math.max(a, b);

/** polynomial smooth min — the organic blend that makes carved forms read as one stone */
export function smin(a, b, k) {
  if (k <= 0) return Math.min(a, b);
  const h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1);
  return lerp(b, a, h) - k * h * (1 - h);
}
export function smax(a, b, k) {
  if (k <= 0) return Math.max(a, b);
  const h = clamp(0.5 - 0.5 * (b - a) / k, 0, 1);
  return lerp(b, a, h) + k * h * (1 - h);
}
export const ssub = (a, b, k) => smax(a, -b, k);

/* ---- domain helpers ---- */
export const tr = (p, t) => [p[0] - t[0], p[1] - t[1], p[2] - t[2]];
export const mirrorX = (p) => [Math.abs(p[0]), p[1], p[2]];
export function rotY(p, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [c * p[0] - s * p[2], p[1], s * p[0] + c * p[2]];
}
export function rotX(p, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [p[0], c * p[1] - s * p[2], s * p[1] + c * p[2]];
}
export function rotZ(p, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [c * p[0] - s * p[1], s * p[0] + c * p[1], p[2]];
}
/** bend/taper along Y — gives statues their hunched, weight-bearing posture */
export function twistY(p, k) { return rotY(p, k * p[1]); }

/** chisel/erosion detail added to any SDF field */
export function surfaceDetail(p, scale = 3.0, amp = 0.012) {
  return fbm3(p[0] * scale, p[1] * scale, p[2] * scale, 3) * amp
       + (ridged3(p[0] * scale * 3.1, p[1] * scale * 3.1, p[2] * scale * 3.1, 2) - 0.5) * amp * 0.55;
}

/** Polar repetition about +Y — carves N identical elements round a capital. */
export function repeatPolarY(p, count) {
  const step = (Math.PI * 2) / count;
  let a = Math.atan2(p[2], p[0]);
  const r = Math.hypot(p[0], p[2]);
  a = a - step * Math.round(a / step);
  return [Math.cos(a) * r, p[1], Math.sin(a) * r];
}
