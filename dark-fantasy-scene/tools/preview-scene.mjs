import { saveMesh } from './mesh-preview.mjs';
import { buildScene } from '../src/geom/scene.js';
import { Geo } from '../src/geom/builder.js';
const out = process.argv[2] || '.';
const q = process.argv[3] || 'medium';
console.time('buildScene');
const S = buildScene(q, 20240, (l, f) => process.stdout.write(`\r  ${l} ${(f*100)|0}%   `));
console.log('');
console.timeEnd('buildScene');
console.log('stats', JSON.stringify(S.stats));
// flatten instances for the offline preview only
const inst = new Geo();
for (const i of S.instances) for (const t of i.transforms) inst.merge(i.mesh, t);
const items = [
  { geo: S.stone, tint: [186, 184, 172] },
  { geo: S.darkStone, tint: [150, 156, 152] },
  { geo: inst, tint: [178, 178, 170] },
  { geo: S.metal, tint: [96, 92, 86] },
];
console.time('raster-wide');
saveMesh(`${out}/scene-wide.png`, items, {
  width: 900, height: 520, eye: [0.0, 2.6, 12.5], target: [0, 5.2, -12], fov: 0.95,
  fog: 0.018, fogColor: [30, 48, 52], ambient: 0.16,
});
console.timeEnd('raster-wide');
console.time('raster-vert');
saveMesh(`${out}/scene-vertical.png`, items, {
  width: 420, height: 740, eye: [0.0, 2.2, 10.0], target: [0, 5.0, -14], fov: 0.85,
  fog: 0.020, fogColor: [30, 48, 52], ambient: 0.16,
});
console.timeEnd('raster-vert');
