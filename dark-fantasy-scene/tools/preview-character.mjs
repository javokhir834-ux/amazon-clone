import { saveMesh } from './mesh-preview.mjs';
import { buildFigure } from '../src/char/mesh.js';
import { skinVertex } from '../src/char/skeleton.js';
import { CharacterAnimator } from '../src/char/anim.js';
import { ClothSkirt } from '../src/char/cloth.js';
import { Geo, VERT_FLOATS } from '../src/geom/builder.js';
import { m4, v3 } from '../src/core/math.js';

const out = process.argv[2] || '.';
const F = buildFigure({ voxel: 0.0155, flameSide: 'L' });
console.log('stats', JSON.stringify(F.stats));

const anim = new CharacterAnimator({ flameSide: 'L', skel: F.skel });
anim.teleport(0, 0, 0);
const cloth = new ClothSkirt({});
anim.update(1 / 60, { moveX: 0, moveZ: 1, speed: 1.05, raise: 1 });
cloth.reset(anim.model);
for (let i = 0; i < 300; i++) {
  anim.update(1 / 60, { moveX: 0, moveZ: 1, speed: 1.05, raise: 1 });
  cloth.step(anim.model, anim.legColliders, 1 / 60);
}

/** transform a Geo by a matrix into a fresh world-space Geo */
function xf(src, mat) {
  const g = new Geo();
  g.v = Array.from(src.v); g.idx = Array.from(src.idx);
  return g.transform(mat);
}
/** CPU linear-blend skin */
function skinGeo(src, idx, wgt, skin, model) {
  const g = new Geo();
  const n = src.vertexCount;
  const p = [0, 0, 0], np = [0, 0, 0], o = [0, 0, 0], no = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const s = i * VERT_FLOATS;
    p[0] = src.v[s]; p[1] = src.v[s + 1]; p[2] = src.v[s + 2];
    skinVertex(o, p, idx, wgt, skin, i * 4);
    v3.transformMat4(o, o, model);
    np[0] = src.v[s + 3]; np[1] = src.v[s + 4]; np[2] = src.v[s + 5];
    no[0] = no[1] = no[2] = 0;
    for (let k = 0; k < 4; k++) {
      const w = wgt[i * 4 + k]; if (!w) continue;
      const b = idx[i * 4 + k] * 16;
      no[0] += w * (skin[b] * np[0] + skin[b + 4] * np[1] + skin[b + 8] * np[2]);
      no[1] += w * (skin[b + 1] * np[0] + skin[b + 5] * np[1] + skin[b + 9] * np[2]);
      no[2] += w * (skin[b + 2] * np[0] + skin[b + 6] * np[1] + skin[b + 10] * np[2]);
    }
    v3.transformDir(no, no, model); v3.normalize(no, no);
    g.vert(o[0], o[1], o[2], no[0], no[1], no[2], src.v[s + 6], src.v[s + 7], src.v[s + 8]);
  }
  g.idx = Array.from(src.idx);
  return g;
}

const skel = anim.skel;
const boneMat = (name) => {
  const m = m4.create();
  m.set(skel.skin.subarray(skel.id(name) * 16, skel.id(name) * 16 + 16));
  return m4.multiply(m4.create(), anim.model, m);
};

const torso = skinGeo(F.geo, F.idx, F.wgt, skel.skin, anim.model);
const parts = [{ geo: torso, tint: [126, 124, 128] }];
for (const S of ['L', 'R']) {
  F.sleeves[S].update(skel);
  const sg = new Geo();
  sg.v = Array.from(F.sleeves[S].vertexData);
  sg.idx = Array.from(F.sleeves[S].geo.idx);
  parts.push({ geo: sg.transform(anim.model), tint: [122, 120, 124] });
  parts.push({ geo: xf(F.hands[S], boneMat('hand' + S)), tint: [150, 138, 128] });
  parts.push({ geo: xf(F.boots[S], boneMat('ankle' + S)), tint: [84, 80, 78] });
}
const skirt = new Geo();
skirt.v = Array.from(cloth.vertexData); skirt.idx = Array.from(cloth.geo.idx);
parts.push({ geo: skirt, tint: [116, 114, 119] });

const cz = anim.pos[2];
for (const [name, eye] of [
  ['front', [0.10, 1.05, cz + 2.9]], ['3q', [1.75, 1.20, cz + 2.2]], ['side', [2.8, 1.05, cz + 0.25]],
]) {
  saveMesh(`${out}/char-${name}.png`, parts,
    { width: 380, height: 660, eye, target: [0, 0.94, cz], fov: 0.70, ambient: 0.19 });
}
console.log('flame at', Array.from(anim.flameWorld).map(x => x.toFixed(3)).join(','));
