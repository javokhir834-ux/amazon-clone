// Offline CPU raymarch preview of an SDF — lets us inspect sculpted forms
// (statues, capitals) as real images before they ever reach the GPU path.
import { writeFileSync } from 'fs';
import { encodePNG } from './png.js';

export function renderSDF(field, opts = {}) {
  const {
    width = 300, height = 420, eye = [0, 1.5, 4.2], target = [0, 1.35, 0],
    fov = 0.55, maxDist = 14, steps = 150, eps = 0.0025, bg = [10, 14, 18],
    light = [0.45, 0.8, 0.55], light2 = [-0.5, 0.15, -0.4],
  } = opts;
  const px = new Uint8Array(width * height * 3);
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  const fwd = norm(sub(target, eye));
  const right = norm(cross(fwd, [0, 1, 0]));
  const up = cross(right, fwd);
  const L = norm(light), L2 = norm(light2);
  const aspect = width / height;

  const gradient = (p) => {
    const h = 0.0015;
    return norm([
      field(p[0] + h, p[1], p[2]) - field(p[0] - h, p[1], p[2]),
      field(p[0], p[1] + h, p[2]) - field(p[0], p[1] - h, p[2]),
      field(p[0], p[1], p[2] + h) - field(p[0], p[1], p[2] - h),
    ]);
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = ((x + 0.5) / width * 2 - 1) * aspect * fov;
      const v = (1 - (y + 0.5) / height * 2) * fov;
      const rd = norm([
        fwd[0] + right[0] * u + up[0] * v,
        fwd[1] + right[1] * u + up[1] * v,
        fwd[2] + right[2] * u + up[2] * v,
      ]);
      let t = 0.05, hit = false;
      for (let s = 0; s < steps; s++) {
        const p = [eye[0] + rd[0] * t, eye[1] + rd[1] * t, eye[2] + rd[2] * t];
        const d = field(p[0], p[1], p[2]);
        if (d < eps) { hit = true; break; }
        t += Math.max(d * 0.85, eps * 0.6);
        if (t > maxDist) break;
      }
      const o = (y * width + x) * 3;
      if (!hit) { px[o] = bg[0]; px[o + 1] = bg[1]; px[o + 2] = bg[2]; continue; }
      const p = [eye[0] + rd[0] * t, eye[1] + rd[1] * t, eye[2] + rd[2] * t];
      const n = gradient(p);
      // cheap AO by marching the field outward along the normal
      let ao = 0, sc = 1;
      for (let i = 1; i <= 5; i++) {
        const hh = 0.02 * i * i;
        const dd = field(p[0] + n[0] * hh, p[1] + n[1] * hh, p[2] + n[2] * hh);
        ao += (hh - dd) * sc; sc *= 0.72;
      }
      ao = Math.max(0, 1 - 2.4 * ao);
      const diff = Math.max(0, dot(n, L));
      const diff2 = Math.max(0, dot(n, L2)) * 0.35;
      const rim = Math.pow(1 - Math.max(0, dot(n, [-rd[0], -rd[1], -rd[2]])), 2.5) * 0.4;
      const shade = (0.12 + diff * 0.78 + diff2) * ao + rim;
      const col = [shade * 205, shade * 208, shade * 200];
      px[o] = Math.min(255, col[0]); px[o + 1] = Math.min(255, col[1]); px[o + 2] = Math.min(255, col[2]);
    }
  }
  return { px, width, height };
}

export function savePreview(path, field, opts) {
  const { px, width, height } = renderSDF(field, opts);
  writeFileSync(path, encodePNG(px, width, height, 3));
  return path;
}
