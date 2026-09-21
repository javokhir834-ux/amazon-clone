import { savePreview } from './sdf-preview.mjs';
import { grotesqueField, sentinelField } from '../src/geom/statue.js';
const out = process.argv[2] || '.';
console.time('grotesque');
savePreview(`${out}/statue-grotesque.png`, grotesqueField({ detail: 1, damageSeed: 11 }),
  { width: 340, height: 460, eye: [1.9, 1.85, 3.3], target: [0, 1.25, 0], fov: 0.42 });
console.timeEnd('grotesque');
console.time('grotesque-front');
savePreview(`${out}/statue-grotesque-front.png`, grotesqueField({ detail: 1, damageSeed: 11 }),
  { width: 340, height: 460, eye: [0.05, 1.5, 4.0], target: [0, 1.2, 0], fov: 0.40 });
console.timeEnd('grotesque-front');
console.time('sentinel');
savePreview(`${out}/statue-sentinel.png`, sentinelField({ detail: 1, damageSeed: 27 }),
  { width: 320, height: 520, eye: [1.5, 1.9, 3.6], target: [0, 1.5, 0], fov: 0.46 });
console.timeEnd('sentinel');
