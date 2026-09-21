// CPU-synthesised material textures. Everything here is generated from noise
// at load time — no image files, nothing downloaded.
//
// Packing: albedo.rgb = base colour, albedo.a = roughness.
//          normal.rgb = tangent-space normal derived from the height field.
import { fbm3, ridged3, worley3, noise3, Rng } from '../core/noise.js';
import { clamp, lerp } from '../core/math.js';

/** Build a height field plus a colour field, then derive a normal map from it. */
function synth(size, heightFn, colorFn) {
  const h = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);
  const normal = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      h[y * size + x] = heightFn(x / size, y / size);
    }
  }
  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const { r, g, b, rough } = colorFn(x / size, y / size, h[i]);
      albedo[i * 4] = clamp(r * 255, 0, 255);
      albedo[i * 4 + 1] = clamp(g * 255, 0, 255);
      albedo[i * 4 + 2] = clamp(b * 255, 0, 255);
      albedo[i * 4 + 3] = clamp(rough * 255, 0, 255);
      // Sobel-ish central difference on the height field
      const dx = (at(x + 1, y) - at(x - 1, y)) * size * 0.012;
      const dy = (at(x, y + 1) - at(x, y - 1)) * size * 0.012;
      let nx = -dx, ny = -dy, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      normal[i * 4] = ((nx / l) * 0.5 + 0.5) * 255;
      normal[i * 4 + 1] = ((ny / l) * 0.5 + 0.5) * 255;
      normal[i * 4 + 2] = ((nz / l) * 0.5 + 0.5) * 255;
      normal[i * 4 + 3] = 255;
    }
  }
  return { albedo, normal, size };
}

/** Weathered limestone: mortar joints, worley grain, rain channels, lichen. */
export function stoneTexture(size = 512) {
  const S = 7.0;
  const height = (u, v) => {
    const x = u * S, y = v * S;
    let hgt = fbm3(x * 1.1, y * 1.1, 3.7, 5) * 0.5 + 0.5;
    hgt += (1 - worley3(x * 2.6, y * 2.6, 1.3)) * 0.22;           // grain pits
    hgt -= ridged3(x * 0.8, y * 3.4, 8.1, 3) * 0.16;              // vertical rain channels
    hgt += fbm3(x * 7.5, y * 7.5, 2.2, 3) * 0.07;                 // fine tooth
    return clamp(hgt, 0, 1);
  };
  const color = (u, v, h) => {
    const x = u * S, y = v * S;
    // cool grey limestone, slightly warm where sheltered
    const mottle = fbm3(x * 1.6, y * 1.6, 11.3, 4) * 0.5 + 0.5;
    const base = lerp(0.40, 0.60, h * 0.65 + mottle * 0.35);
    let r = base * 1.015, g = base * 1.000, b = base * 0.955;
    // lichen / damp staining in the recesses
    const lichen = clamp(fbm3(x * 2.3 + 40, y * 2.3, 5.5, 4) * 0.5 + 0.5, 0, 1);
    const damp = clamp((0.55 - h) * 2.2, 0, 1) * lichen;
    r = lerp(r, r * 0.68, damp * 0.75);
    g = lerp(g, g * 0.80, damp * 0.75);
    b = lerp(b, b * 0.74, damp * 0.75);
    // rougher where eroded, smoother on worn faces
    const rough = clamp(0.94 - h * 0.30 + (1 - mottle) * 0.06, 0.52, 0.99);
    return { r, g, b, rough };
  };
  return synth(size, height, color);
}

/** Heavy dirty wool: twill weave, nap, ingrained grime. */
export function fabricTexture(size = 512) {
  const S = 9.0;
  const height = (u, v) => {
    const x = u * S, y = v * S;
    // Twill, defined in UV space rather than texel space. Tying thread pitch to
    // the texture resolution made the weave alias into a visible net once the
    // material was projected at world scale.
    const THREADS = 34;
    const warp = Math.sin(u * Math.PI * 2 * THREADS) * 0.5 + 0.5;
    const weft = Math.sin(v * Math.PI * 2 * THREADS + 1.4) * 0.5 + 0.5;
    const twill = Math.sin((u + v) * Math.PI * 2 * THREADS * 0.5) * 0.5 + 0.5;
    // weave is a faint undertone; folds and nap carry the readable detail
    let hgt = 0.038 * warp + 0.033 * weft + 0.026 * twill;
    hgt += fbm3(x * 4.2, y * 4.2, 1.9, 5) * 0.52;                 // nap/pilling dominates
    hgt -= ridged3(x * 1.4, y * 1.4, 6.6, 3) * 0.16;              // worn creases
    return clamp(hgt, 0, 1);
  };
  const color = (u, v, h) => {
    const x = u * S, y = v * S;
    const mottle = fbm3(x * 1.9, y * 1.9, 7.7, 4) * 0.5 + 0.5;
    // dark cool-brown wool — but light enough to actually catch the flame
    const base = lerp(0.095, 0.215, h * 0.5 + mottle * 0.5);
    let r = base * 1.10, g = base * 1.00, b = base * 0.98;
    // dust and grime settling into the weave
    const grime = clamp(fbm3(x * 3.1 + 17, y * 3.1, 2.4, 4) * 0.5 + 0.5, 0, 1);
    r = lerp(r, r * 1.55, grime * 0.30);
    g = lerp(g, g * 1.42, grime * 0.30);
    b = lerp(b, b * 1.20, grime * 0.30);
    const rough = clamp(0.97 - h * 0.10, 0.80, 1.0);
    return { r, g, b, rough };
  };
  return synth(size, height, color);
}

/** Aged wrought iron: hammer facets, pitting, rust bloom. */
export function metalTexture(size = 256) {
  const S = 6.0;
  const height = (u, v) => {
    const x = u * S, y = v * S;
    let hgt = fbm3(x * 2.4, y * 2.4, 4.2, 4) * 0.5 + 0.5;
    hgt -= (1 - worley3(x * 5.5, y * 5.5, 2.9)) * 0.30;           // corrosion pits
    hgt += fbm3(x * 11, y * 11, 6.0, 2) * 0.08;
    return clamp(hgt, 0, 1);
  };
  const color = (u, v, h) => {
    const x = u * S, y = v * S;
    const rust = clamp(fbm3(x * 2.0 + 60, y * 2.0, 3.3, 4) * 0.5 + 0.5, 0, 1);
    const rustAmt = clamp((rust - 0.42) * 2.1, 0, 1) * clamp((0.62 - h) * 1.9, 0, 1);
    const base = lerp(0.085, 0.165, h);
    let r = base, g = base * 0.985, b = base * 0.975;
    // oxide is warm — the only warm note in the cold palette besides the flame
    r = lerp(r, 0.225, rustAmt * 0.80);
    g = lerp(g, 0.118, rustAmt * 0.80);
    b = lerp(b, 0.062, rustAmt * 0.80);
    const rough = clamp(lerp(0.42, 0.93, rustAmt) + (1 - h) * 0.12, 0.35, 0.99);
    return { r, g, b, rough };
  };
  return synth(size, height, color);
}

/** Small radial gradient used as the flame / ember / dust sprite. */
export function sparkTexture(size = 64) {
  const data = new Uint8Array(size * size * 4);
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const d = Math.hypot(x - c, y - c) / c;
    const a = Math.pow(clamp(1 - d, 0, 1), 2.1);
    data[i] = 255; data[i + 1] = 255; data[i + 2] = 255;
    data[i + 3] = clamp(a * 255, 0, 255);
  }
  return { data, size };
}

/** 4x4 ordered dither, used to break up banding in the fog and sky gradient. */
export function blueNoiseTexture(size = 64, seed = 5) {
  const rng = new Rng(seed);
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const v = rng.f(0, 255);
    data[i * 4] = v; data[i * 4 + 1] = rng.f(0, 255);
    data[i * 4 + 2] = rng.f(0, 255); data[i * 4 + 3] = 255;
  }
  return { data, size };
}
