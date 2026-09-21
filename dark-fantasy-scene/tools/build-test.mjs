// Builds every quality preset in Node (no browser, no GPU) and reports
// triangle budgets. This catches preset-only failures that a single-quality
// smoke test never reaches — e.g. a density multiplier above 1.0 indexing past
// the end of a placement list during scene build.
import { buildScene, QUALITY } from '../src/geom/scene.js';
import { buildFigure } from '../src/char/mesh.js';

const FIGURE_VOXEL = { low: 0.024, medium: 0.019, high: 0.0155, ultra: 0.013 };
const CLOTH_TRIS = 1444;
let failures = 0;

console.log('preset  |    scene |  figure |    total');
console.log('--------+----------+---------+---------');
for (const q of Object.keys(QUALITY)) {
  try {
    const S = buildScene(q, 20240, () => {});
    const F = buildFigure({ voxel: FIGURE_VOXEL[q] });
    const scene = S.stats.stoneTris + S.stats.darkTris + S.stats.metalTris + S.stats.instanceTris;
    const total = scene + F.stats.tris + F.stats.sleeveTris + F.stats.handTris
                + F.stats.bootTris + CLOTH_TRIS;
    if (!(scene > 10000) || !isFinite(total)) throw new Error('implausible triangle count');
    console.log(`${q.padEnd(7)} | ${String(scene).padStart(8)} | ${String(F.stats.tris).padStart(7)} | ${(total / 1e6).toFixed(2)}M`);
  } catch (e) {
    failures++;
    console.log(`${q.padEnd(7)} | FAILED: ${e.message}`);
  }
}
console.log(failures ? `\n${failures} preset(s) failed` : '\nall presets build');
process.exit(failures ? 1 : 0);
