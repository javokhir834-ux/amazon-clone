// Level assembly: a ruined Gothic passage of repeating bays.
// Returns draw items (merged statics + instanced repeats) and collision data.
import { Geo, block, rubbleChunk, catenary, chain } from './builder.js';
import {
  ARCH, compoundPier, pointedArch, ashlarWall, flagstoneFloor,
  ribVault, rubblePile, buildCapital, archPoint, pointedOpening, corbel,
} from './architecture.js';
import { buildStatue } from './statue.js';
import { Rng, fbm3 } from '../core/noise.js';
import { m4, q4, v3, clamp, lerp, TAU, DEG } from '../core/math.js';

// Statues and capitals are INSTANCED, so their triangle cost is multiplied by
// the number of placements. Two LODs are built per statue and instances are
// assigned by distance from the area the player actually occupies.
export const QUALITY = {
  low:    { capitalVoxel: 0.125, statueVoxel: 0.072, lodRatio: 1.7, floorSub: 1, wallSub: 1, rubble: 0.5, chains: 0.5, statueDetail: 0.6 },
  medium: { capitalVoxel: 0.105, statueVoxel: 0.058, lodRatio: 1.6, floorSub: 1, wallSub: 1, rubble: 0.8, chains: 0.8, statueDetail: 0.85 },
  high:   { capitalVoxel: 0.082, statueVoxel: 0.044, lodRatio: 1.6, floorSub: 2, wallSub: 1, rubble: 1.0, chains: 1.0, statueDetail: 1.0 },
  ultra:  { capitalVoxel: 0.062, statueVoxel: 0.034, lodRatio: 1.5, floorSub: 2, wallSub: 2, rubble: 1.3, chains: 1.2, statueDetail: 1.0 },
};

/** Instances further than this from the action get the coarse LOD. */
const LOD_FOCUS_Z = -3;
const LOD_NEAR_DIST = 13.5;

export const LAYOUT = {
  pierX: 3.5,
  wallX: 7.9,           // widened: piers occupy x 2.25–4.75, so the aisle needs room
  bayZ: [6, 0, -6, -12, -18, -24, -30],
  floorFrom: 13,
  floorTo: -35.5,
  endWallZ: -35.0,
  aisleStatueX: 6.35,   // outer aisle, clear of the pier footprint
  arcadeStatueX: 3.45,  // in the arcade openings between piers
  aisleSpringY: 5.4,
};

/**
 * @param quality one of 'low'|'medium'|'high'|'ultra'
 * @param onProgress (label, fraction) => void
 */
export function buildScene(quality = 'high', seed = 20240, onProgress = () => {}) {
  const Q = QUALITY[quality] || QUALITY.high;
  const rng = new Rng(seed);
  const stone = new Geo();       // merged unique static stone
  const darkStone = new Geo();   // deeper/secondary stone (walls, vault) — cooler tint
  const metal = new Geo();       // chains and brackets
  const instances = [];          // { mesh, material, transforms: mat4[] }
  const colliders = { circles: [], boxes: [] };

  const T = (x, y, z, ry = 0, s = 1) => m4.compose(m4.create(), [x, y, z],
    q4.fromEuler(q4.create(), 0, ry, 0), [s, s, s]);

  /* ---------------- floor ---------------- */
  onProgress('floor', 0.05);
  {
    const depth = LAYOUT.floorFrom - LAYOUT.floorTo;
    const f = flagstoneFloor(rng, {
      width: LAYOUT.wallX * 2 - 0.6, depth, slab: 1.18, thickness: 0.18,
      z0: (LAYOUT.floorFrom + LAYOUT.floorTo) / 2,
    });
    stone.merge(f);
  }

  /* ---------------- piers, capitals, arches, vaults ---------------- */
  onProgress('piers', 0.15);
  const capital = buildCapital({ r: ARCH.PIER_R * 1.16, h: 0.92, voxel: Q.capitalVoxel });
  const capTransforms = [];
  for (const z of LAYOUT.bayZ) {
    for (const sx of [-1, 1]) {
      const x = sx * LAYOUT.pierX;
      const pier = compoundPier(rng, { height: ARCH.SPRING_Y, r: ARCH.PIER_R, capital: false });
      stone.merge(pier, T(x, 0, z, rng.f(-0.02, 0.02)));
      capTransforms.push(T(x, ARCH.SPRING_Y - 1.10, z, rng.f(0, TAU)));
      colliders.circles.push({ x, z, r: ARCH.PIER_R * 1.45 });
    }
  }
  instances.push({ mesh: capital, material: 'stone', transforms: capTransforms });

  onProgress('arches', 0.30);
  LAYOUT.bayZ.forEach((z, i) => {
    // the two bays nearest the camera are partly fallen — the passage reads as ruined
    const missing = i === 0 ? [0, 1, 2, 24, 25] : i === 2 ? [12, 13] : [];
    const a = pointedArch(rng, { span: ARCH.SPAN, spring: ARCH.SPRING_Y, z, missing });
    stone.merge(a);
  });

  // transverse aisle arches spanning pier -> outer wall
  for (const z of LAYOUT.bayZ) {
    for (const sx of [-1, 1]) {
      const inner = LAYOUT.pierX, outer = LAYOUT.wallX - 0.4;
      const span = outer - inner, cx = sx * (inner + outer) / 2;
      const a = pointedArch(rng, {
        span, spring: LAYOUT.aisleSpringY, z, depth: 1.1, ring: 0.62,
        stones: 15, mouldings: false,
      });
      darkStone.merge(a, m4.fromTranslation(m4.create(), [cx, 0, 0]));
    }
  }

  onProgress('vaults', 0.40);
  for (let i = 0; i < LAYOUT.bayZ.length - 1; i++) {
    const zc = (LAYOUT.bayZ[i] + LAYOUT.bayZ[i + 1]) / 2;
    const web = i === 0 ? 0.12 : i === 1 ? 0.22 : lerp(0.28, 0.62, i / LAYOUT.bayZ.length);
    darkStone.merge(ribVault(rng, { z: zc, bay: ARCH.BAY, webbing: web }));
  }

  /* ---------------- aisle walls with arcade recesses ---------------- */
  onProgress('walls', 0.52);
  for (const sx of [-1, 1]) {
    for (let i = 0; i < LAYOUT.bayZ.length; i++) {
      const z = LAYOUT.bayZ[i];
      const damage = i === 0 ? 4.5 : i === 1 ? 2.2 : rng.f(0.4, 2.0);
      const w = ashlarWall(rng, {
        width: ARCH.BAY - 0.25, height: ARCH.WALL_Y, thickness: 0.72,
        course: 0.52, damageTop: damage, sub: Q.wallSub,
      });
      // Wall panels run along Z, so rotate 90 deg about Y — and the two sides
      // must rotate OPPOSITE ways, or one wall presents its back face to the aisle.
      const M = m4.compose(m4.create(), [sx * LAYOUT.wallX, 0, z],
        q4.fromEuler(q4.create(), 0, sx > 0 ? -Math.PI / 2 : Math.PI / 2, 0), [1, 1, 1]);
      darkStone.merge(w, M);
    }
    colliders.boxes.push({
      minX: sx > 0 ? LAYOUT.wallX - 0.5 : -100, maxX: sx > 0 ? 100 : -LAYOUT.wallX + 0.5,
      minZ: LAYOUT.floorTo - 4, maxZ: LAYOUT.floorFrom + 4,
    });
  }

  /* ---------------- terminating wall with broken tracery window ---------------- */
  {
    const winSpan = 5.6, sill = 3.1, spring = 6.4;
    const hole = pointedOpening(0, sill, winSpan, spring);
    const endW = ashlarWall(rng, {
      width: LAYOUT.wallX * 2, height: ARCH.WALL_Y, thickness: 0.9,
      course: 0.52, damageTop: 3.0, sub: Q.wallSub,
      opening: (x, y) => hole(x, y),
    });
    darkStone.merge(endW, m4.fromTranslation(m4.create(), [0, 0, LAYOUT.endWallZ]));
    // window arch ring
    darkStone.merge(pointedArch(rng, {
      span: winSpan, spring, z: LAYOUT.endWallZ, depth: 0.9, ring: 0.5,
      stones: 16, mouldings: false,
    }));
    // surviving tracery mullions, mostly snapped off
    for (const mx of [-1.55, 0, 1.55]) {
      const hgt = mx === 0 ? 3.6 : rng.f(1.4, 2.8);
      darkStone.merge(block(0.20, hgt, 0.34, { sub: 1, bevel: 0.03, ao: 0.7 }),
        m4.fromTranslation(m4.create(), [mx, sill + hgt / 2, LAYOUT.endWallZ]));
    }
    colliders.boxes.push({ minX: -100, maxX: 100, minZ: -200, maxZ: LAYOUT.endWallZ + 0.55 });
  }

  /* ---------------- statues ---------------- */
  onProgress('statues', 0.62);
  const grotesque = buildStatue('grotesque', { voxel: Q.statueVoxel, damageSeed: 11, damage: 1, detail: Q.statueDetail });
  const sentinel = buildStatue('sentinel', { voxel: Q.statueVoxel, damageSeed: 27, damage: 1, detail: Q.statueDetail });
  const grotesqueLod = buildStatue('grotesque', { voxel: Q.statueVoxel * Q.lodRatio, damageSeed: 11, damage: 1, detail: Q.statueDetail * 0.7 });
  const sentinelLod = buildStatue('sentinel', { voxel: Q.statueVoxel * Q.lodRatio, damageSeed: 27, damage: 1, detail: Q.statueDetail * 0.7 });
  const grotT = [], sentT = [], grotTFar = [], sentTFar = [];
  const isNear = (z) => Math.abs(z - LOD_FOCUS_Z) < LOD_NEAR_DIST;

  // Grotesques stand in the arcade openings BETWEEN piers (z midway between
  // bays), on the pier line — the one placement that stays inside a narrow
  // vertical frame while never blocking the walking line.
  const grotSpots = [[3, 1], [-3, -1], [-9, 1], [-15, -1], [-21, 1]];
  for (const [z, sx] of grotSpots) {
    const x = sx * LAYOUT.arcadeStatueX;
    const plinthH = 1.30;
    stone.merge(block(1.58, plinthH, 1.58, { sub: 2, bevel: 0.05, ao: 0.78 }), T(x, plinthH / 2, z));
    stone.merge(block(1.76, 0.16, 1.76, { sub: 1, bevel: 0.04, ao: 0.72 }), T(x, plinthH + 0.08, z));
    (isNear(z) ? grotT : grotTFar).push(T(x, plinthH + 0.16, z, sx > 0 ? -Math.PI / 2 : Math.PI / 2, 1.0));
    colliders.circles.push({ x, z, r: 1.10 });
  }
  // grotesques perched on corbels at springing height, hunched over the passage
  const perchSpots = [[-6, -1], [-12, 1], [-18, -1], [0, 1]];
  for (const [z, sx] of perchSpots) {
    const x = sx * (LAYOUT.pierX - 0.34);
    const y = ARCH.SPRING_Y - 0.55;
    const M = m4.compose(m4.create(), [x, y, z],
      q4.fromEuler(q4.create(), 0, sx > 0 ? -Math.PI / 2 : Math.PI / 2, 0), [1, 1, 1]);
    stone.merge(corbel(rng, {}), M);
    (isNear(z) ? grotT : grotTFar).push(m4.compose(m4.create(), [x, y, z],
      q4.fromEuler(q4.create(), 0, (sx > 0 ? -Math.PI / 2 : Math.PI / 2) + rng.f(-0.18, 0.18), 0), [0.76, 0.76, 0.76]));
  }
  // robed sentinels further out in the aisles, read as silhouettes through the arcade
  const sentSpots = [[-3, 1], [-9, -1], [-15, 1], [-21, -1], [-27, -1], [-27, 1], [3, -1]];
  for (const [z, sx] of sentSpots) {
    const x = sx * LAYOUT.aisleStatueX;
    (isNear(z) ? sentT : sentTFar).push(T(x, 0, z, sx > 0 ? -Math.PI / 2 + rng.f(-0.2, 0.2) : Math.PI / 2 + rng.f(-0.2, 0.2), rng.f(0.96, 1.05)));
    colliders.circles.push({ x, z, r: 0.85 });
  }
  if (grotT.length) instances.push({ mesh: grotesque, material: 'stone', transforms: grotT });
  if (sentT.length) instances.push({ mesh: sentinel, material: 'stone', transforms: sentT });
  if (grotTFar.length) instances.push({ mesh: grotesqueLod, material: 'stone', transforms: grotTFar });
  if (sentTFar.length) instances.push({ mesh: sentinelLod, material: 'stone', transforms: sentTFar });

  /* ---------------- rubble, fallen masonry ---------------- */
  onProgress('rubble', 0.76);
  const piles = [
    { c: [-2.3, 0, 4.2], r: 2.0, n: 26 }, { c: [2.9, 0, -1.4], r: 1.5, n: 18 },
    { c: [-3.1, 0, -9.5], r: 1.7, n: 20 }, { c: [3.4, 0, -16.0], r: 1.4, n: 15 },
    { c: [-1.2, 0, -22.5], r: 2.2, n: 24 }, { c: [0.8, 0, -29.0], r: 1.8, n: 18 },
  ];
  for (const p of piles) {
    const n = Math.round(p.n * Q.rubble);
    stone.merge(rubblePile(rng, { count: n, radius: p.r, maxSize: 0.50, center: p.c }));
    colliders.circles.push({ x: p.c[0], z: p.c[2], r: p.r * 0.72 });
  }
  // fallen voussoirs and broken column drums lying on the floor
  for (let i = 0; i < Math.round(14 * Q.rubble); i++) {
    const x = rng.f(-4.6, 4.6), z = rng.f(LAYOUT.floorTo + 2, LAYOUT.floorFrom - 2);
    if (Math.abs(x) < 1.1 && z > -8 && z < 6) continue;         // keep the walking line clear
    const b = block(rng.f(0.7, 1.4), rng.f(0.35, 0.55), rng.f(0.5, 0.9), { sub: 2, bevel: 0.05, ao: 0.84 });
    const qq = q4.fromEuler(q4.create(), rng.f(-0.5, 0.5), rng.f(0, TAU), rng.f(-0.5, 0.5));
    stone.merge(b, m4.compose(m4.create(), [x, rng.f(0.12, 0.26), z], qq, [1, 1, 1]));
  }

  /* ---------------- hanging chains ---------------- */
  onProgress('chains', 0.88);
  const chainSpots = [
    { a: [-1.6, ARCH.APEX_Y - 1.1, -2.8], b: [-2.4, 5.6, -3.6] },
    { a: [1.9, ARCH.APEX_Y - 1.6, -9.2], b: [2.8, 4.9, -8.4] },
    { a: [-0.6, ARCH.APEX_Y - 2.2, -15.4], b: [-1.5, 6.2, -16.1] },
    { a: [2.2, ARCH.SPRING_Y + 2.4, -21.0], b: [3.0, 5.2, -21.7] },
    { a: [-2.6, ARCH.SPRING_Y + 1.6, 3.4], b: [-3.2, 4.4, 2.6] },
  ];
  // Clamp to the number of spots: quality multipliers above 1 would otherwise
  // index past the end of the list and throw during scene build.
  const nChains = clamp(Math.round(chainSpots.length * Q.chains), 2, chainSpots.length);
  for (let i = 0; i < nChains; i++) {
    const s = chainSpots[i];
    const path = catenary(s.a, s.b, 1.30, 16);
    metal.merge(chain(path, 0.185, 0.062, 0.020, 7, 5));
    // iron ring bracket where the chain meets the stone
    const ring = new Geo();
    metal.merge(block(0.18, 0.10, 0.18, { sub: 1, bevel: 0.02, ao: 0.6 }),
      m4.fromTranslation(m4.create(), [s.a[0], s.a[1] + 0.05, s.a[2]]));
  }

  onProgress('finalising', 0.96);
  return {
    stone, darkStone, metal, instances, colliders,
    bounds: { minX: -LAYOUT.wallX + 0.5, maxX: LAYOUT.wallX - 0.5, minZ: LAYOUT.floorTo + 2, maxZ: LAYOUT.floorFrom - 2 },
    stats: {
      stoneTris: stone.triCount, darkTris: darkStone.triCount, metalTris: metal.triCount,
      instanceTris: instances.reduce((s, i) => s + i.mesh.triCount * i.transforms.length, 0),
      uniqueTris: stone.triCount + darkStone.triCount + metal.triCount
        + instances.reduce((s, i) => s + i.mesh.triCount, 0),
    },
  };
}
