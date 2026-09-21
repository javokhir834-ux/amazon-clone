// Marching tetrahedra. Table-free: crossings are ordered geometrically and
// oriented from the field gradient, so winding is always correct.
import { Geo } from './builder.js';
import { v3, clamp } from '../core/math.js';

const CUBE = [
  [0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0],
  [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1],
];
const TETS = [
  [0, 5, 1, 6], [0, 1, 2, 6], [0, 2, 3, 6],
  [0, 3, 7, 6], [0, 7, 4, 6], [0, 4, 5, 6],
];
const TET_EDGES = [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]];

/**
 * @param field (x,y,z)->signed distance (negative inside)
 * @param bounds {min:[x,y,z], max:[x,y,z]}
 * @param res    [nx,ny,nz] cell counts
 */
export function polygonize(field, bounds, res, opts = {}) {
  const { weldEps = null, gradEps = null } = opts;
  const [nx, ny, nz] = res;
  const mn = bounds.min, mx = bounds.max;
  const dx = (mx[0] - mn[0]) / nx, dy = (mx[1] - mn[1]) / ny, dz = (mx[2] - mn[2]) / nz;
  const gEps = gradEps ?? Math.min(dx, dy, dz) * 0.35;

  // sample the field once per grid corner
  const sx = nx + 1, sy = ny + 1, sz = nz + 1;
  const vals = new Float32Array(sx * sy * sz);
  const at = (i, j, k) => i + j * sx + k * sx * sy;
  for (let k = 0; k < sz; k++) {
    const z = mn[2] + k * dz;
    for (let j = 0; j < sy; j++) {
      const y = mn[1] + j * dy;
      for (let i = 0; i < sx; i++) {
        vals[at(i, j, k)] = field(mn[0] + i * dx, y, z);
      }
    }
  }

  const g = new Geo();
  const cp = new Array(8), cv = new Float32Array(8);
  const pts = [], centroid = [0, 0, 0];

  const gradient = (x, y, z, out) => {
    out[0] = field(x + gEps, y, z) - field(x - gEps, y, z);
    out[1] = field(x, y + gEps, z) - field(x, y - gEps, z);
    out[2] = field(x, y, z + gEps) - field(x, y, z - gEps);
    return v3.normalize(out, out);
  };

  const nrm = [0, 0, 0], e1 = [0, 0, 0], e2 = [0, 0, 0], fn = [0, 0, 0];

  const emitTri = (A, B, C) => {
    v3.sub(e1, B, A); v3.sub(e2, C, A); v3.cross(fn, e1, e2);
    if (v3.sqrLen(fn) < 1e-16) return;
    const cx = (A[0] + B[0] + C[0]) / 3, cy = (A[1] + B[1] + C[1]) / 3, cz = (A[2] + B[2] + C[2]) / 3;
    gradient(cx, cy, cz, nrm);
    // outward normal = +gradient; flip winding so face normal agrees
    const flip = v3.dot(fn, nrm) < 0;
    const P = flip ? [A, C, B] : [A, B, C];
    const base = g.vertexCount;
    for (const p of P) {
      gradient(p[0], p[1], p[2], nrm);
      g.vert(p[0], p[1], p[2], nrm[0], nrm[1], nrm[2],
        p[0] * 0.5 + p[2] * 0.5, p[1] * 0.5, 1);
    }
    g.tri(base, base + 1, base + 2);
  };

  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    // gather cube corners
    let allPos = true, allNeg = true;
    for (let c = 0; c < 8; c++) {
      const o = CUBE[c];
      const val = vals[at(i + o[0], j + o[1], k + o[2])];
      cv[c] = val;
      cp[c] = [mn[0] + (i + o[0]) * dx, mn[1] + (j + o[1]) * dy, mn[2] + (k + o[2]) * dz];
      if (val < 0) allPos = false; else allNeg = false;
    }
    if (allPos || allNeg) continue;               // cell entirely outside or inside

    for (const tet of TETS) {
      pts.length = 0;
      for (const [ea, eb] of TET_EDGES) {
        const a = tet[ea], b = tet[eb];
        const va = cv[a], vb = cv[b];
        if ((va < 0) === (vb < 0)) continue;
        const t = clamp(va / (va - vb), 0, 1);
        pts.push([
          cp[a][0] + (cp[b][0] - cp[a][0]) * t,
          cp[a][1] + (cp[b][1] - cp[a][1]) * t,
          cp[a][2] + (cp[b][2] - cp[a][2]) * t,
        ]);
      }
      if (pts.length === 3) {
        emitTri(pts[0], pts[1], pts[2]);
      } else if (pts.length === 4) {
        // order the quad: sort around centroid in the plane of the patch
        centroid[0] = centroid[1] = centroid[2] = 0;
        for (const p of pts) { centroid[0] += p[0] / 4; centroid[1] += p[1] / 4; centroid[2] += p[2] / 4; }
        gradient(centroid[0], centroid[1], centroid[2], nrm);
        // build a basis in the patch plane
        let ax = [1, 0, 0];
        if (Math.abs(nrm[0]) > 0.8) ax = [0, 1, 0];
        const U = v3.normalize(v3.create(), v3.cross(v3.create(), nrm, ax));
        const V = v3.cross(v3.create(), nrm, U);
        const withAng = pts.map(p => {
          const d = [p[0] - centroid[0], p[1] - centroid[1], p[2] - centroid[2]];
          return { p, a: Math.atan2(v3.dot(d, V), v3.dot(d, U)) };
        }).sort((m, n2) => m.a - n2.a).map(o => o.p);
        emitTri(withAng[0], withAng[1], withAng[2]);
        emitTri(withAng[0], withAng[2], withAng[3]);
      }
    }
  }
  return weldEps ? g.weld(weldEps) : g;
}
