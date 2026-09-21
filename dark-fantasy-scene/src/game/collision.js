// XZ collision against the level's cylinders (piers, statues, rubble) and
// axis-aligned wall slabs. The floor is flat, so gravity is not needed.
import { clamp, v3 } from '../core/math.js';

export class Collider {
  constructor(data) {
    this.circles = data.circles || [];
    this.boxes = data.boxes || [];
  }

  /** Push a point of radius r out of every overlapping volume. */
  resolve(x, z, r) {
    let px = x, pz = z;
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      for (const c of this.circles) {
        const dx = px - c.x, dz = pz - c.z;
        const d = Math.hypot(dx, dz);
        const minD = c.r + r;
        if (d < minD) {
          if (d < 1e-5) { px += minD; moved = true; continue; }
          const push = (minD - d) / d;
          px += dx * push; pz += dz * push;
          moved = true;
        }
      }
      for (const b of this.boxes) {
        // treat as a solid half-space slab: push out along the shallowest axis
        if (px > b.minX - r && px < b.maxX + r && pz > b.minZ - r && pz < b.maxZ + r) {
          const dl = Math.abs(px - (b.minX - r)), dr = Math.abs((b.maxX + r) - px);
          const db = Math.abs(pz - (b.minZ - r)), df = Math.abs((b.maxZ + r) - pz);
          const m = Math.min(dl, dr, db, df);
          if (m === dl) px = b.minX - r;
          else if (m === dr) px = b.maxX + r;
          else if (m === db) pz = b.minZ - r;
          else pz = b.maxZ + r;
          moved = true;
        }
      }
      if (!moved) break;
    }
    return [px, pz];
  }

  /** Distance along a ray before it first hits something — used by camera pull-in. */
  rayMarch(from, dir, maxDist, radius = 0.22) {
    const steps = 24;
    for (let i = 1; i <= steps; i++) {
      const t = (i / steps) * maxDist;
      const px = from[0] + dir[0] * t;
      const pz = from[2] + dir[2] * t;
      const py = from[1] + dir[1] * t;
      if (py < 0.25) return Math.max(0, t - maxDist / steps);
      for (const c of this.circles) {
        if (Math.hypot(px - c.x, pz - c.z) < c.r + radius) return Math.max(0, t - maxDist / steps);
      }
      for (const b of this.boxes) {
        if (px > b.minX - radius && px < b.maxX + radius &&
            pz > b.minZ - radius && pz < b.maxZ + radius) return Math.max(0, t - maxDist / steps);
      }
    }
    return maxDist;
  }
}
