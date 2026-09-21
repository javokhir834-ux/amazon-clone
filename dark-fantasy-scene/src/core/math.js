// Minimal column-major linear algebra for WebGL. No dependencies.
export const EPS = 1e-6;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export function shortestAngle(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

/* ---------------- vec3 ---------------- */
export const v3 = {
  create: (x = 0, y = 0, z = 0) => new Float32Array([x, y, z]),
  set: (o, x, y, z) => { o[0] = x; o[1] = y; o[2] = z; return o; },
  copy: (o, a) => { o[0] = a[0]; o[1] = a[1]; o[2] = a[2]; return o; },
  add: (o, a, b) => { o[0] = a[0] + b[0]; o[1] = a[1] + b[1]; o[2] = a[2] + b[2]; return o; },
  sub: (o, a, b) => { o[0] = a[0] - b[0]; o[1] = a[1] - b[1]; o[2] = a[2] - b[2]; return o; },
  mul: (o, a, b) => { o[0] = a[0] * b[0]; o[1] = a[1] * b[1]; o[2] = a[2] * b[2]; return o; },
  scale: (o, a, s) => { o[0] = a[0] * s; o[1] = a[1] * s; o[2] = a[2] * s; return o; },
  addScaled: (o, a, b, s) => { o[0] = a[0] + b[0] * s; o[1] = a[1] + b[1] * s; o[2] = a[2] + b[2] * s; return o; },
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  sqrLen: (a) => a[0] * a[0] + a[1] * a[1] + a[2] * a[2],
  dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
  cross: (o, a, b) => {
    const ax = a[0], ay = a[1], az = a[2], bx = b[0], by = b[1], bz = b[2];
    o[0] = ay * bz - az * by; o[1] = az * bx - ax * bz; o[2] = ax * by - ay * bx; return o;
  },
  normalize: (o, a) => {
    const l = Math.hypot(a[0], a[1], a[2]);
    if (l < EPS) { o[0] = 0; o[1] = 0; o[2] = 0; return o; }
    o[0] = a[0] / l; o[1] = a[1] / l; o[2] = a[2] / l; return o;
  },
  lerp: (o, a, b, t) => { o[0] = a[0] + (b[0] - a[0]) * t; o[1] = a[1] + (b[1] - a[1]) * t; o[2] = a[2] + (b[2] - a[2]) * t; return o; },
  transformMat4: (o, a, m) => {
    const x = a[0], y = a[1], z = a[2];
    let w = m[3] * x + m[7] * y + m[11] * z + m[15];
    w = w || 1;
    o[0] = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
    o[1] = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
    o[2] = (m[2] * x + m[6] * y + m[10] * z + m[14]) / w;
    return o;
  },
  // direction transform (ignores translation)
  transformDir: (o, a, m) => {
    const x = a[0], y = a[1], z = a[2];
    o[0] = m[0] * x + m[4] * y + m[8] * z;
    o[1] = m[1] * x + m[5] * y + m[9] * z;
    o[2] = m[2] * x + m[6] * y + m[10] * z;
    return o;
  },
  transformQuat: (o, a, q) => {
    const x = a[0], y = a[1], z = a[2];
    const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
    // t = 2 * cross(q.xyz, v)
    const tx = 2 * (qy * z - qz * y);
    const ty = 2 * (qz * x - qx * z);
    const tz = 2 * (qx * y - qy * x);
    o[0] = x + qw * tx + (qy * tz - qz * ty);
    o[1] = y + qw * ty + (qz * tx - qx * tz);
    o[2] = z + qw * tz + (qx * ty - qy * tx);
    return o;
  },
};

/* ---------------- mat4 (column-major) ---------------- */
export const m4 = {
  create: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  identity: (o) => { o.fill(0); o[0] = o[5] = o[10] = o[15] = 1; return o; },
  copy: (o, a) => { o.set(a); return o; },
  multiply: (o, a, b) => {
    const a00=a[0],a01=a[1],a02=a[2],a03=a[3], a10=a[4],a11=a[5],a12=a[6],a13=a[7],
          a20=a[8],a21=a[9],a22=a[10],a23=a[11], a30=a[12],a31=a[13],a32=a[14],a33=a[15];
    for (let i = 0; i < 4; i++) {
      const b0 = b[i*4], b1 = b[i*4+1], b2 = b[i*4+2], b3 = b[i*4+3];
      o[i*4]   = b0*a00 + b1*a10 + b2*a20 + b3*a30;
      o[i*4+1] = b0*a01 + b1*a11 + b2*a21 + b3*a31;
      o[i*4+2] = b0*a02 + b1*a12 + b2*a22 + b3*a32;
      o[i*4+3] = b0*a03 + b1*a13 + b2*a23 + b3*a33;
    }
    return o;
  },
  perspective: (o, fovy, aspect, near, far) => {
    const f = 1 / Math.tan(fovy / 2);
    o.fill(0);
    o[0] = f / aspect; o[5] = f; o[11] = -1;
    o[10] = (far + near) / (near - far);
    o[14] = (2 * far * near) / (near - far);
    return o;
  },
  ortho: (o, l, r, b, t, n, f) => {
    o.fill(0);
    o[0] = 2 / (r - l); o[5] = 2 / (t - b); o[10] = -2 / (f - n); o[15] = 1;
    o[12] = -(r + l) / (r - l); o[13] = -(t + b) / (t - b); o[14] = -(f + n) / (f - n);
    return o;
  },
  lookAt: (o, eye, center, up) => {
    const z = v3.create(), x = v3.create(), y = v3.create();
    v3.sub(z, eye, center);
    if (v3.sqrLen(z) < EPS) { return m4.identity(o); }
    v3.normalize(z, z);
    v3.cross(x, up, z);
    if (v3.sqrLen(x) < EPS) { // up parallel to z — nudge
      v3.cross(x, v3.create(0, 0, 1), z);
      if (v3.sqrLen(x) < EPS) v3.cross(x, v3.create(1, 0, 0), z);
    }
    v3.normalize(x, x);
    v3.cross(y, z, x);
    o[0]=x[0]; o[1]=y[0]; o[2]=z[0];  o[3]=0;
    o[4]=x[1]; o[5]=y[1]; o[6]=z[1];  o[7]=0;
    o[8]=x[2]; o[9]=y[2]; o[10]=z[2]; o[11]=0;
    o[12]=-v3.dot(x, eye); o[13]=-v3.dot(y, eye); o[14]=-v3.dot(z, eye); o[15]=1;
    return o;
  },
  fromTranslation: (o, t) => { m4.identity(o); o[12]=t[0]; o[13]=t[1]; o[14]=t[2]; return o; },
  fromScale: (o, s) => { m4.identity(o); o[0]=s[0]; o[5]=s[1]; o[10]=s[2]; return o; },
  fromQuat: (o, q) => {
    const x=q[0],y=q[1],z=q[2],w=q[3];
    const x2=x+x, y2=y+y, z2=z+z;
    const xx=x*x2, xy=x*y2, xz=x*z2, yy=y*y2, yz=y*z2, zz=z*z2;
    const wx=w*x2, wy=w*y2, wz=w*z2;
    o[0]=1-(yy+zz); o[1]=xy+wz;     o[2]=xz-wy;     o[3]=0;
    o[4]=xy-wz;     o[5]=1-(xx+zz); o[6]=yz+wx;     o[7]=0;
    o[8]=xz+wy;     o[9]=yz-wx;     o[10]=1-(xx+yy);o[11]=0;
    o[12]=0;o[13]=0;o[14]=0;o[15]=1;
    return o;
  },
  // Compose TRS. Scale may be scalar-per-axis.
  compose: (o, pos, quat, scl) => {
    m4.fromQuat(o, quat);
    o[0]*=scl[0]; o[1]*=scl[0]; o[2]*=scl[0];
    o[4]*=scl[1]; o[5]*=scl[1]; o[6]*=scl[1];
    o[8]*=scl[2]; o[9]*=scl[2]; o[10]*=scl[2];
    o[12]=pos[0]; o[13]=pos[1]; o[14]=pos[2];
    return o;
  },
  invert: (o, m) => {
    const a00=m[0],a01=m[1],a02=m[2],a03=m[3], a10=m[4],a11=m[5],a12=m[6],a13=m[7],
          a20=m[8],a21=m[9],a22=m[10],a23=m[11], a30=m[12],a31=m[13],a32=m[14],a33=m[15];
    const b00=a00*a11-a01*a10, b01=a00*a12-a02*a10, b02=a00*a13-a03*a10,
          b03=a01*a12-a02*a11, b04=a01*a13-a03*a11, b05=a02*a13-a03*a12,
          b06=a20*a31-a21*a30, b07=a20*a32-a22*a30, b08=a20*a33-a23*a30,
          b09=a21*a32-a22*a31, b10=a21*a33-a23*a31, b11=a22*a33-a23*a32;
    let det = b00*b11 - b01*b10 + b02*b09 + b03*b08 - b04*b07 + b05*b06;
    if (Math.abs(det) < 1e-12) return m4.identity(o);
    det = 1 / det;
    o[0]=(a11*b11-a12*b10+a13*b09)*det;  o[1]=(a02*b10-a01*b11-a03*b09)*det;
    o[2]=(a31*b05-a32*b04+a33*b03)*det;  o[3]=(a22*b04-a21*b05-a23*b03)*det;
    o[4]=(a12*b08-a10*b11-a13*b07)*det;  o[5]=(a00*b11-a02*b08+a03*b07)*det;
    o[6]=(a32*b02-a30*b05-a33*b01)*det;  o[7]=(a20*b05-a22*b02+a23*b01)*det;
    o[8]=(a10*b10-a11*b08+a13*b06)*det;  o[9]=(a01*b08-a00*b10-a03*b06)*det;
    o[10]=(a30*b04-a31*b02+a33*b00)*det; o[11]=(a21*b02-a20*b04-a23*b00)*det;
    o[12]=(a11*b07-a10*b09-a12*b06)*det; o[13]=(a00*b09-a01*b07+a02*b06)*det;
    o[14]=(a31*b01-a30*b03-a32*b00)*det; o[15]=(a20*b03-a21*b01+a22*b00)*det;
    return o;
  },
  transpose: (o, a) => {
    if (o === a) {
      let t;
      t=a[1];o[1]=a[4];o[4]=t; t=a[2];o[2]=a[8];o[8]=t; t=a[3];o[3]=a[12];o[12]=t;
      t=a[6];o[6]=a[9];o[9]=t; t=a[7];o[7]=a[13];o[13]=t; t=a[11];o[11]=a[14];o[14]=t;
      return o;
    }
    for (let i=0;i<4;i++) for (let j=0;j<4;j++) o[i*4+j] = a[j*4+i];
    return o;
  },
  // upper-left 3x3 inverse-transpose, written into a mat3 (9 floats)
  normalMat3: (o, m) => {
    const inv = m4.invert(m4.create(), m);
    o[0]=inv[0]; o[1]=inv[4]; o[2]=inv[8];
    o[3]=inv[1]; o[4]=inv[5]; o[5]=inv[9];
    o[6]=inv[2]; o[7]=inv[6]; o[8]=inv[10];
    return o;
  },
  getTranslation: (o, m) => { o[0]=m[12]; o[1]=m[13]; o[2]=m[14]; return o; },
};

/* ---------------- quat ---------------- */
export const q4 = {
  create: () => new Float32Array([0, 0, 0, 1]),
  identity: (o) => { o[0]=0;o[1]=0;o[2]=0;o[3]=1; return o; },
  copy: (o, a) => { o.set(a); return o; },
  fromAxisAngle: (o, axis, rad) => {
    const h = rad * 0.5, s = Math.sin(h);
    o[0]=axis[0]*s; o[1]=axis[1]*s; o[2]=axis[2]*s; o[3]=Math.cos(h); return o;
  },
  // intrinsic XYZ
  fromEuler: (o, x, y, z) => {
    const cx=Math.cos(x*0.5), sx=Math.sin(x*0.5);
    const cy=Math.cos(y*0.5), sy=Math.sin(y*0.5);
    const cz=Math.cos(z*0.5), sz=Math.sin(z*0.5);
    o[0]=sx*cy*cz + cx*sy*sz;
    o[1]=cx*sy*cz - sx*cy*sz;
    o[2]=cx*cy*sz + sx*sy*cz;
    o[3]=cx*cy*cz - sx*sy*sz;
    return o;
  },
  multiply: (o, a, b) => {
    const ax=a[0],ay=a[1],az=a[2],aw=a[3], bx=b[0],by=b[1],bz=b[2],bw=b[3];
    o[0]=ax*bw+aw*bx+ay*bz-az*by;
    o[1]=ay*bw+aw*by+az*bx-ax*bz;
    o[2]=az*bw+aw*bz+ax*by-ay*bx;
    o[3]=aw*bw-ax*bx-ay*by-az*bz;
    return o;
  },
  normalize: (o, a) => {
    let l = Math.hypot(a[0],a[1],a[2],a[3]);
    if (l < EPS) return q4.identity(o);
    l = 1/l; o[0]=a[0]*l; o[1]=a[1]*l; o[2]=a[2]*l; o[3]=a[3]*l; return o;
  },
  /** Shortest-arc rotation taking unit vector a onto unit vector b. */
  rotationTo: (o, a, b) => {
    const d = a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
    if (d > 0.999999) return q4.identity(o);
    if (d < -0.999999) {
      // opposite: any perpendicular axis works
      let ax = [1, 0, 0];
      if (Math.abs(a[0]) > 0.9) ax = [0, 1, 0];
      const c = [a[1]*ax[2]-a[2]*ax[1], a[2]*ax[0]-a[0]*ax[2], a[0]*ax[1]-a[1]*ax[0]];
      const l = Math.hypot(c[0],c[1],c[2]) || 1;
      o[0]=c[0]/l; o[1]=c[1]/l; o[2]=c[2]/l; o[3]=0;
      return o;
    }
    const cx = a[1]*b[2]-a[2]*b[1], cy = a[2]*b[0]-a[0]*b[2], cz = a[0]*b[1]-a[1]*b[0];
    o[0]=cx; o[1]=cy; o[2]=cz; o[3]=1+d;
    return q4.normalize(o, o);
  },
  slerp: (o, a, b, t) => {
    let ax=a[0],ay=a[1],az=a[2],aw=a[3];
    let bx=b[0],by=b[1],bz=b[2],bw=b[3];
    let cos = ax*bx+ay*by+az*bz+aw*bw;
    if (cos < 0) { cos=-cos; bx=-bx; by=-by; bz=-bz; bw=-bw; }
    let s0, s1;
    if (1 - cos > 1e-5) {
      const omega = Math.acos(cos), sin = Math.sin(omega);
      s0 = Math.sin((1-t)*omega)/sin; s1 = Math.sin(t*omega)/sin;
    } else { s0 = 1-t; s1 = t; }
    o[0]=s0*ax+s1*bx; o[1]=s0*ay+s1*by; o[2]=s0*az+s1*bz; o[3]=s0*aw+s1*bw;
    return o;
  },
};
