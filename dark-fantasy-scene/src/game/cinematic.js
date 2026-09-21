// The cinematic: a 13-second slow dolly down the passage behind the figure,
// matching the reference's composition — monumental arches, the character
// small in frame, the flame the only warm note.
import { v3, clamp, lerp, smoothstep } from '../core/math.js';

/** Catmull-Rom through a keyframe list of vec3. */
function spline(keys, t) {
  const n = keys.length;
  const u = clamp(t, 0, 1) * (n - 1);
  const i = Math.min(Math.floor(u), n - 2);
  const f = u - i;
  const p = (k) => keys[clamp(k, 0, n - 1)];
  const p0 = p(i - 1), p1 = p(i), p2 = p(i + 1), p3 = p(i + 2);
  const out = v3.create();
  for (let c = 0; c < 3; c++) {
    out[c] = 0.5 * ((2 * p1[c]) + (-p0[c] + p2[c]) * f +
      (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * f * f +
      (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * f * f * f);
  }
  return out;
}

export const CINEMATIC = {
  duration: 13.0,
  // Slow dolly down the central axis. The camera holds a roughly constant
  // 5.5-6.5 m behind the figure rather than closing in, so the figure stays
  // small against the architecture for the whole shot.
  cameraKeys: [
    [0.72, 1.92, 11.5],
    [0.56, 2.00, 9.4],
    [0.40, 2.10, 7.2],
    [0.24, 2.20, 4.8],
    [0.10, 2.30, 2.4],
    [0.00, 2.38, 0.0],
  ],
  targetKeys: [
    [0.14, 2.05, 4.6],
    [0.04, 2.10, 1.8],
    [-0.06, 2.16, -1.4],
    [-0.14, 2.24, -5.0],
    [-0.20, 2.32, -8.8],
    [-0.26, 2.40, -12.6],
  ],
  // the figure walks slowly away from camera through the sequence
  charStartZ: 6.0,
  charEndZ: -6.5,
  charX: -0.16,
  fovStart: 46,
  fovEnd: 40,
};

export class CinematicPlayer {
  constructor(cfg = CINEMATIC) {
    this.cfg = cfg;
    this.time = 0;
    this.playing = false;
    this.loop = true;
  }
  start() { this.time = 0; this.playing = true; return this; }
  stop() { this.playing = false; }

  /** @returns {{eye, target, fov, charZ, charYaw, speed, raise, t}} */
  sample(time) {
    const c = this.cfg;
    const t = clamp(time / c.duration, 0, 1);
    // ease the whole move so it starts and ends without a visible jerk
    const e = smoothstep(0, 1, t);
    const eye = spline(c.cameraKeys, e);
    const target = spline(c.targetKeys, e);
    const fov = lerp(c.fovStart, c.fovEnd, e);

    // character walks with an ease-in, holds pace, then slows to a stop
    const walk = smoothstep(0.04, 0.30, t) * (1 - smoothstep(0.80, 0.97, t));
    const travel = smoothstep(0.04, 0.97, t);
    const charZ = lerp(c.charStartZ, c.charEndZ, travel);
    const speed = walk * 1.02;
    // the flame comes up early and stays raised
    const raise = smoothstep(0.05, 0.32, t);
    return { eye, target, fov, charZ, charX: c.charX, charYaw: Math.PI, speed, raise, t };
  }

  update(dt) {
    if (!this.playing) return this.sample(this.time);
    this.time += dt;
    if (this.time > this.cfg.duration) {
      if (this.loop) this.time -= this.cfg.duration;
      else { this.time = this.cfg.duration; this.playing = false; }
    }
    return this.sample(this.time);
  }
}
