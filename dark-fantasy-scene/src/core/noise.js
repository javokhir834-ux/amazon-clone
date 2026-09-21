// Seeded deterministic noise: PRNG, value/gradient noise, FBM, ridged, worley.
// Used for both CPU geometry displacement and CPU texture synthesis.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Rng {
  constructor(seed = 1337) { this.next = mulberry32(seed); }
  f(a = 0, b = 1) { return a + this.next() * (b - a); }
  i(a, b) { return Math.floor(this.f(a, b + 1)); }
  sign() { return this.next() < 0.5 ? -1 : 1; }
  pick(arr) { return arr[Math.floor(this.next() * arr.length) % arr.length]; }
  // gaussian via Box-Muller
  g(mean = 0, sd = 1) {
    const u = Math.max(1e-9, this.next()), v = this.next();
    return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  unitVec3() {
    const z = this.f(-1, 1), t = this.f(0, Math.PI * 2), r = Math.sqrt(1 - z * z);
    return [r * Math.cos(t), r * Math.sin(t), z];
  }
}

/* --- permutation-table gradient noise (Perlin-style, 3D) --- */
const P = new Uint8Array(512);
(function initPerm() {
  const rnd = mulberry32(90210);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = p[i]; p[i] = p[j]; p[j] = t;
  }
  for (let i = 0; i < 512; i++) P[i] = p[i & 255];
})();

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
function grad3(h, x, y, z) {
  switch (h & 15) {
    case 0: return x + y;  case 1: return -x + y; case 2: return x - y;  case 3: return -x - y;
    case 4: return x + z;  case 5: return -x + z; case 6: return x - z;  case 7: return -x - z;
    case 8: return y + z;  case 9: return -y + z; case 10: return y - z; case 11: return -y - z;
    case 12: return x + y; case 13: return -y + z; case 14: return -x + y; default: return -y - z;
  }
}

/** Perlin noise in [-1,1]. */
export function noise3(x, y, z) {
  const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255;
  x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
  const u = fade(x), v = fade(y), w = fade(z);
  const A = P[X] + Y, AA = P[A] + Z, AB = P[A + 1] + Z;
  const B = P[X + 1] + Y, BA = P[B] + Z, BB = P[B + 1] + Z;
  const l = (a, b, t) => a + t * (b - a);
  return l(
    l(l(grad3(P[AA], x, y, z),        grad3(P[BA], x - 1, y, z), u),
      l(grad3(P[AB], x, y - 1, z),    grad3(P[BB], x - 1, y - 1, z), u), v),
    l(l(grad3(P[AA + 1], x, y, z - 1),     grad3(P[BA + 1], x - 1, y, z - 1), u),
      l(grad3(P[AB + 1], x, y - 1, z - 1), grad3(P[BB + 1], x - 1, y - 1, z - 1), u), v),
    w);
}

export function fbm3(x, y, z, octaves = 5, lac = 2.0, gain = 0.5) {
  let sum = 0, amp = 0.5, norm = 0, f = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise3(x * f, y * f, z * f);
    norm += amp; amp *= gain; f *= lac;
  }
  return sum / norm;                       // ~[-1,1]
}

/** Ridged multifractal — good for cracks, erosion channels, rock strata. */
export function ridged3(x, y, z, octaves = 5, lac = 2.0, gain = 0.5) {
  let sum = 0, amp = 0.5, norm = 0, f = 1;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(noise3(x * f, y * f, z * f));
    sum += amp * n * n; norm += amp; amp *= gain; f *= lac;
  }
  return sum / norm;                       // ~[0,1]
}

export function turbulence3(x, y, z, octaves = 5) {
  let sum = 0, amp = 0.5, norm = 0, f = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * Math.abs(noise3(x * f, y * f, z * f));
    norm += amp; amp *= 0.5; f *= 2;
  }
  return sum / norm;
}

/** Worley/cellular F1 distance — used for stone grain and mortar joints. */
const hash3 = (i, j, k) => {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export function worley3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let best = 1e9;
  for (let dz = -1; dz <= 1; dz++)
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const cx = xi + dx, cy = yi + dy, cz = zi + dz;
        const px = cx + hash3(cx, cy, cz);
        const py = cy + hash3(cy, cz, cx);
        const pz = cz + hash3(cz, cx, cy);
        const d = (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2;
        if (d < best) best = d;
      }
  return Math.sqrt(best);                  // ~[0,1.2]
}
