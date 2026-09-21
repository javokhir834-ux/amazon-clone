// CPU particle systems: flame tongues, rising embers, drifting dust.
// All three share one additive billboard pass.
import { Rng } from '../core/noise.js';
import { v3, clamp, lerp, TAU } from '../core/math.js';

const FLOATS_PER_VERT = 9;     // pos3 + data4 + corner2
const VERTS_PER_QUAD = 6;

export class ParticleSystem {
  /**
   * @param kind 'flame' | 'ember' | 'dust'
   */
  constructor(kind, capacity, opts = {}) {
    this.kind = kind;
    this.capacity = capacity;
    this.rng = new Rng(opts.seed ?? 4242);
    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.size = new Float32Array(capacity);
    this.seed = new Float32Array(capacity);
    this.alive = new Uint8Array(capacity);
    this.count = 0;
    this.emitAccum = 0;
    Object.assign(this, {
      rate: opts.rate ?? 40,
      gravity: opts.gravity ?? 0,
      drag: opts.drag ?? 0.6,
      sizeRange: opts.sizeRange ?? [0.02, 0.05],
      lifeRange: opts.lifeRange ?? [0.4, 0.9],
      speedRange: opts.speedRange ?? [0.3, 0.9],
      spread: opts.spread ?? 0.25,
      bounds: opts.bounds ?? null,
      turbulence: opts.turbulence ?? 0.6,
    });
    this.vertexData = new Float32Array(capacity * VERTS_PER_QUAD * FLOATS_PER_VERT);
    this.drawCount = 0;
  }

  _spawn(i, origin) {
    const r = this.rng;
    const k = i * 3;
    if (this.kind === 'dust' && this.bounds) {
      const b = this.bounds;
      this.pos[k] = r.f(b.minX, b.maxX);
      this.pos[k + 1] = r.f(b.minY, b.maxY);
      this.pos[k + 2] = r.f(b.minZ, b.maxZ);
      this.vel[k] = r.f(-0.05, 0.05);
      this.vel[k + 1] = r.f(-0.012, 0.045);
      this.vel[k + 2] = r.f(-0.05, 0.05);
    } else {
      this.pos[k] = origin[0] + r.g(0, this.spread * 0.30);
      this.pos[k + 1] = origin[1] + r.g(0, this.spread * 0.22);
      this.pos[k + 2] = origin[2] + r.g(0, this.spread * 0.30);
      const sp = r.f(this.speedRange[0], this.speedRange[1]);
      this.vel[k] = r.g(0, this.spread) * sp;
      this.vel[k + 1] = sp;
      this.vel[k + 2] = r.g(0, this.spread) * sp;
    }
    this.maxLife[i] = r.f(this.lifeRange[0], this.lifeRange[1]);
    this.life[i] = this.maxLife[i];
    this.size[i] = r.f(this.sizeRange[0], this.sizeRange[1]);
    this.seed[i] = r.f(0, TAU);
    this.alive[i] = 1;
  }

  /** @param origin world emitter position (flame hand) */
  update(dt, origin, time, opts = {}) {
    const { emitScale = 1, windX = 0, windZ = 0 } = opts;
    dt = clamp(dt, 0, 0.1);

    // emit
    if (this.kind === 'dust') {
      // dust keeps the volume populated rather than streaming from a point
      for (let i = 0; i < this.capacity; i++) if (!this.alive[i]) this._spawn(i, origin);
    } else {
      this.emitAccum += this.rate * emitScale * dt;
      while (this.emitAccum >= 1) {
        this.emitAccum -= 1;
        let slot = -1;
        for (let s = 0; s < this.capacity; s++) {
          const j = (this._next = (this._next || 0) + 1) % this.capacity;
          if (!this.alive[j]) { slot = j; break; }
        }
        if (slot < 0) break;
        this._spawn(slot, origin);
      }
    }

    // integrate
    const drag = Math.exp(-this.drag * dt);
    for (let i = 0; i < this.capacity; i++) {
      if (!this.alive[i]) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.alive[i] = 0; continue; }
      const k = i * 3;
      const age = 1 - this.life[i] / this.maxLife[i];
      // curling turbulence — what makes flame and embers look alive
      const t = time * 1.9 + this.seed[i];
      const tu = this.turbulence * (this.kind === 'dust' ? 0.12 : 1.0);
      this.vel[k]     += (Math.sin(t * 1.7) * 0.55 + Math.sin(t * 0.7 + 1.3) * 0.35) * tu * dt;
      this.vel[k + 2] += (Math.cos(t * 1.4 + 2.1) * 0.55 + Math.cos(t * 0.9) * 0.35) * tu * dt;
      this.vel[k + 1] += this.gravity * dt;
      this.vel[k] *= drag; this.vel[k + 1] *= drag; this.vel[k + 2] *= drag;
      this.pos[k]     += (this.vel[k] + windX) * dt;
      this.pos[k + 1] += this.vel[k + 1] * dt;
      this.pos[k + 2] += (this.vel[k + 2] + windZ) * dt;
      // recycle dust that drifts out of the volume
      if (this.kind === 'dust' && this.bounds) {
        const b = this.bounds;
        if (this.pos[k + 1] > b.maxY || this.pos[k] < b.minX || this.pos[k] > b.maxX ||
            this.pos[k + 2] < b.minZ || this.pos[k + 2] > b.maxZ) this.alive[i] = 0;
      }
    }
    this._writeVertices();
  }

  _writeVertices() {
    const v = this.vertexData;
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
    let o = 0;
    for (let i = 0; i < this.capacity; i++) {
      if (!this.alive[i]) continue;
      const k = i * 3;
      const t = clamp(1 - this.life[i] / this.maxLife[i], 0, 1);
      let alpha, size, temp;
      if (this.kind === 'flame') {
        alpha = Math.sin(Math.PI * Math.pow(t, 0.55)) * 0.85;
        size = this.size[i] * lerp(1.0, 0.25, t * t);
        temp = 1 - t * 0.55;
      } else if (this.kind === 'ember') {
        alpha = Math.pow(1 - t, 1.5) * 0.95;
        size = this.size[i] * lerp(1.0, 0.45, t);
        temp = Math.pow(1 - t, 1.8);
      } else {
        // dust fades in and out so motes never pop
        alpha = Math.sin(Math.PI * t) * 0.16;
        size = this.size[i];
        temp = 0;
      }
      const rot = this.seed[i] + t * 1.6;
      for (let c = 0; c < 6; c++) {
        v[o++] = this.pos[k]; v[o++] = this.pos[k + 1]; v[o++] = this.pos[k + 2];
        v[o++] = size; v[o++] = alpha; v[o++] = temp; v[o++] = rot;
        v[o++] = corners[c][0]; v[o++] = corners[c][1];
      }
    }
    this.drawCount = o / FLOATS_PER_VERT;
  }

  prewarm(origin, seconds = 2, dt = 1 / 30) {
    for (let t = 0; t < seconds; t += dt) this.update(dt, origin, t);
  }
}

export const PARTICLE_FLOATS = FLOATS_PER_VERT;

/** Flame flicker: layered noise driving the light's intensity and position. */
export class FlameFlicker {
  constructor(seed = 11) { this.rng = new Rng(seed); this.t = 0; this.value = 1; this.offset = v3.create(); }
  update(dt) {
    this.t += dt;
    const t = this.t;
    // three incommensurate frequencies read as an organic flicker, not a sine
    const f = 0.62
      + 0.24 * Math.sin(t * 11.3)
      + 0.14 * Math.sin(t * 27.7 + 1.1)
      + 0.10 * Math.sin(t * 5.1 + 2.7)
      + 0.08 * Math.sin(t * 43.3 + 0.4);
    this.value = clamp(f, 0.28, 1.35);
    this.offset[0] = Math.sin(t * 7.3) * 0.012;
    this.offset[1] = Math.sin(t * 9.1 + 1.0) * 0.016;
    this.offset[2] = Math.cos(t * 6.7) * 0.012;
    return this.value;
  }
}
