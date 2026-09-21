// Offline z-buffer rasteriser for Geo meshes. Lets architecture and character
// meshes be inspected as images without touching the GPU path.
import { writeFileSync } from 'fs';
import { encodePNG } from './png.js';
import { m4, v3 } from '../src/core/math.js';
import { VERT_FLOATS } from '../src/geom/builder.js';

export function renderMesh(geos, opts = {}) {
  const {
    width = 640, height = 400, eye = [6, 4, 10], target = [0, 3, 0],
    fov = 0.7, near = 0.1, far = 400, bg = [9, 13, 16],
    light = [0.40, 0.78, 0.48], fillLight = [-0.5, 0.25, -0.6],
    ambient = 0.14, fog = 0.0, fogColor = [26, 42, 46],
  } = opts;
  const list = Array.isArray(geos) ? geos : [geos];
  const px = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i++) { px[i*3]=bg[0]; px[i*3+1]=bg[1]; px[i*3+2]=bg[2]; }
  const zbuf = new Float32Array(width * height).fill(Infinity);

  const view = m4.lookAt(m4.create(), eye, target, [0, 1, 0]);
  const proj = m4.perspective(m4.create(), fov, width / height, near, far);
  const vp = m4.multiply(m4.create(), proj, view);
  const L = v3.normalize(v3.create(), light);
  const L2 = v3.normalize(v3.create(), fillLight);

  const p = [0,0,0,0];
  for (const item of list) {
    const geo = item.geo || item;
    const tint = item.tint || [200, 200, 195];
    const V = geo.v, IDX = geo.idx;
    const n = geo.vertexCount;
    // project all vertices once
    const sx = new Float32Array(n), sy = new Float32Array(n), sz = new Float32Array(n), sw = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const o = i * VERT_FLOATS;
      const x = V[o], y = V[o+1], z = V[o+2];
      const cx = vp[0]*x + vp[4]*y + vp[8]*z + vp[12];
      const cy = vp[1]*x + vp[5]*y + vp[9]*z + vp[13];
      const cz = vp[2]*x + vp[6]*y + vp[10]*z + vp[14];
      const cw = vp[3]*x + vp[7]*y + vp[11]*z + vp[15];
      sw[i] = cw;
      if (cw <= 1e-6) { sx[i] = NaN; continue; }
      sx[i] = (cx / cw * 0.5 + 0.5) * width;
      sy[i] = (1 - (cy / cw * 0.5 + 0.5)) * height;
      sz[i] = cz / cw;
    }
    for (let t = 0; t < IDX.length; t += 3) {
      const i0 = IDX[t], i1 = IDX[t+1], i2 = IDX[t+2];
      if (sw[i0] <= 1e-6 || sw[i1] <= 1e-6 || sw[i2] <= 1e-6) continue;
      const x0=sx[i0],y0=sy[i0], x1=sx[i1],y1=sy[i1], x2=sx[i2],y2=sy[i2];
      if (isNaN(x0)||isNaN(x1)||isNaN(x2)) continue;
      const area = (x1-x0)*(y2-y0) - (x2-x0)*(y1-y0);
      if (area >= -1e-9) continue;                     // backface (CCW front)
      const minX = Math.max(0, Math.floor(Math.min(x0,x1,x2)));
      const maxX = Math.min(width-1, Math.ceil(Math.max(x0,x1,x2)));
      const minY = Math.max(0, Math.floor(Math.min(y0,y1,y2)));
      const maxY = Math.min(height-1, Math.ceil(Math.max(y0,y1,y2)));
      if (minX > maxX || minY > maxY) continue;
      const inv = 1 / area;
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const pxc = x + 0.5, pyc = y + 0.5;
          const w0 = ((x1-pxc)*(y2-pyc) - (x2-pxc)*(y1-pyc)) * inv;
          const w1 = ((x2-pxc)*(y0-pyc) - (x0-pxc)*(y2-pyc)) * inv;
          const w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          const z = w0*sz[i0] + w1*sz[i1] + w2*sz[i2];
          const di = y*width + x;
          if (z >= zbuf[di]) continue;
          zbuf[di] = z;
          const o0=i0*VERT_FLOATS, o1=i1*VERT_FLOATS, o2=i2*VERT_FLOATS;
          let nx = w0*V[o0+3] + w1*V[o1+3] + w2*V[o2+3];
          let ny = w0*V[o0+4] + w1*V[o1+4] + w2*V[o2+4];
          let nz = w0*V[o0+5] + w1*V[o1+5] + w2*V[o2+5];
          const nl = Math.hypot(nx,ny,nz) || 1; nx/=nl; ny/=nl; nz/=nl;
          const ao = w0*V[o0+8] + w1*V[o1+8] + w2*V[o2+8];
          const diff = Math.max(0, nx*L[0]+ny*L[1]+nz*L[2]);
          const fill = Math.max(0, nx*L2[0]+ny*L2[1]+nz*L2[2]) * 0.30;
          const sh = (ambient + diff*0.82 + fill) * ao;
          let r = tint[0]*sh, g = tint[1]*sh, b = tint[2]*sh;
          if (fog > 0) {
            const wz = w0*sw[i0] + w1*sw[i1] + w2*sw[i2];
            const f = 1 - Math.exp(-wz * fog);
            r = r*(1-f) + fogColor[0]*f; g = g*(1-f) + fogColor[1]*f; b = b*(1-f) + fogColor[2]*f;
          }
          px[di*3]   = Math.min(255, Math.max(0, r));
          px[di*3+1] = Math.min(255, Math.max(0, g));
          px[di*3+2] = Math.min(255, Math.max(0, b));
        }
      }
    }
  }
  return { px, width, height };
}

export function saveMesh(path, geos, opts) {
  const { px, width, height } = renderMesh(geos, opts);
  writeFileSync(path, encodePNG(px, width, height, 3));
  return path;
}
