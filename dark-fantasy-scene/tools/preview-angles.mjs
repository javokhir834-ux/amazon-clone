import { saveMesh } from './mesh-preview.mjs';
import { buildScene } from '../src/geom/scene.js';
import { Geo } from '../src/geom/builder.js';
const out = process.argv[2] || '.';
const S = buildScene(process.argv[3] || 'medium', 20240, () => {});
console.log('stats', JSON.stringify(S.stats));
const inst = new Geo();
for (const i of S.instances) for (const t of i.transforms) inst.merge(i.mesh, t);
const items = [
  { geo: S.stone, tint: [186, 184, 172] },
  { geo: S.darkStone, tint: [150, 156, 152] },
  { geo: inst, tint: [182, 180, 172] },
  { geo: S.metal, tint: [96, 92, 86] },
];
const shots = {
  'a-vertical':  { width: 420, height: 740, eye: [0.0, 2.2, 10.0], target: [0, 5.2, -16], fov: 0.95 },
  'b-wide':      { width: 900, height: 506, eye: [0.9, 2.4, 11.0], target: [-0.4, 5.0, -14], fov: 0.95 },
  'c-statue':    { width: 620, height: 620, eye: [-0.2, 2.0, 1.2], target: [3.45, 2.3, -3], fov: 0.85 },
  'd-perch':     { width: 620, height: 620, eye: [0.4, 3.0, 2.0], target: [-3.15, 6.6, -6], fov: 0.9 },
  'e-aisle':     { width: 700, height: 500, eye: [5.6, 2.2, 8.0], target: [6.0, 2.4, -14], fov: 0.95 },
};
for (const [k, o] of Object.entries(shots)) {
  saveMesh(`${out}/ang-${k}.png`, items, { ...o, fog: 0.017, fogColor: [30, 48, 52], ambient: 0.17 });
}
console.log('rendered', Object.keys(shots).join(', '));
