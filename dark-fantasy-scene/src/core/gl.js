// Thin WebGL2 wrapper: shaders, programs, meshes (VAO), textures, framebuffers.
export function createContext(canvas) {
  const gl = canvas.getContext('webgl2', {
    antialias: false,            // we resolve via our own post chain / SSAA
    alpha: false,
    depth: true,
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true, // required so headless screenshots capture the frame
  });
  if (!gl) throw new Error('WebGL2 unavailable. This scene requires a WebGL2-capable browser.');
  gl.getExtension('EXT_color_buffer_float');
  gl.getExtension('OES_texture_float_linear');
  gl.getExtension('EXT_float_blend');
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  gl.__aniso = aniso;
  gl.__maxAniso = aniso ? gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) : 1;
  return gl;
}

function compile(gl, type, src, label) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    const numbered = src.split('\n').map((l, i) => `${String(i + 1).padStart(4)}| ${l}`).join('\n');
    throw new Error(`[${label}] shader compile failed:\n${log}\n${numbered}`);
  }
  return s;
}

export class Program {
  constructor(gl, vsSrc, fsSrc, label = 'program') {
    this.gl = gl; this.label = label;
    const vs = compile(gl, gl.VERTEX_SHADER, vsSrc, label + ':vs');
    const fs = compile(gl, gl.FRAGMENT_SHADER, fsSrc, label + ':fs');
    const p = gl.createProgram();
    gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(`[${label}] link failed: ${gl.getProgramInfoLog(p)}`);
    }
    gl.deleteShader(vs); gl.deleteShader(fs);
    this.handle = p;
    this.uniforms = new Map();
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i);
      const name = info.name.replace(/\[0\]$/, '');
      this.uniforms.set(name, gl.getUniformLocation(p, name));
    }
  }
  use() { this.gl.useProgram(this.handle); return this; }
  loc(name) { return this.uniforms.get(name); }
  has(name) { return this.uniforms.has(name) && this.uniforms.get(name) !== null; }
  m4(n, v) { const l = this.loc(n); if (l) this.gl.uniformMatrix4fv(l, false, v); return this; }
  m3(n, v) { const l = this.loc(n); if (l) this.gl.uniformMatrix3fv(l, false, v); return this; }
  f(n, v)  { const l = this.loc(n); if (l) this.gl.uniform1f(l, v); return this; }
  i(n, v)  { const l = this.loc(n); if (l) this.gl.uniform1i(l, v); return this; }
  v2(n, x, y) { const l = this.loc(n); if (l) this.gl.uniform2f(l, x, y); return this; }
  v3(n, v) { const l = this.loc(n); if (l) this.gl.uniform3f(l, v[0], v[1], v[2]); return this; }
  v4(n, x, y, z, w) { const l = this.loc(n); if (l) this.gl.uniform4f(l, x, y, z, w); return this; }
  fv(n, v) { const l = this.loc(n); if (l) this.gl.uniform1fv(l, v); return this; }
  v3v(n, v) { const l = this.loc(n); if (l) this.gl.uniform3fv(l, v); return this; }
  m4v(n, v) { const l = this.loc(n); if (l) this.gl.uniformMatrix4fv(l, false, v); return this; }
  tex(n, unit, texture, target) {
    const gl = this.gl, l = this.loc(n);
    if (!l) return this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(target || gl.TEXTURE_2D, texture);
    gl.uniform1i(l, unit);
    return this;
  }
}

/** Interleaved-attribute mesh with its own VAO. */
export class Mesh {
  /**
   * @param layout array of {name, size, loc} in buffer order; stride inferred.
   */
  constructor(gl, data, indices, layout) {
    this.gl = gl;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    this.vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const stride = layout.reduce((s, a) => s + a.size, 0) * 4;
    let off = 0;
    for (const a of layout) {
      gl.enableVertexAttribArray(a.loc);
      gl.vertexAttribPointer(a.loc, a.size, gl.FLOAT, false, stride, off);
      off += a.size * 4;
    }
    this.indexed = !!indices;
    if (indices) {
      this.ibo = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
      const buf = (indices instanceof Uint32Array) ? indices : new Uint16Array(indices);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, buf, gl.STATIC_DRAW);
      this.count = buf.length;
      this.indexType = (buf instanceof Uint32Array) ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    } else {
      this.count = data.length / (stride / 4);
    }
    gl.bindVertexArray(null);
    this.data = data; this.stride = stride / 4;
  }
  /** Re-upload vertex data (for CPU-simulated cloth). */
  update(data) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
  }
  draw(mode) {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    if (this.indexed) gl.drawElements(mode ?? gl.TRIANGLES, this.count, this.indexType, 0);
    else gl.drawArrays(mode ?? gl.TRIANGLES, 0, this.count);
  }
  dispose() {
    const gl = this.gl;
    gl.deleteVertexArray(this.vao); gl.deleteBuffer(this.vbo);
    if (this.ibo) gl.deleteBuffer(this.ibo);
  }
}

export function createTexture2D(gl, opts) {
  const {
    width, height, data = null, internalFormat = gl.RGBA8, format = gl.RGBA,
    type = gl.UNSIGNED_BYTE, wrap = gl.REPEAT, min = gl.LINEAR_MIPMAP_LINEAR,
    mag = gl.LINEAR, mipmap = true, aniso = 0,
  } = opts;
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, format, type, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mag);
  if (mipmap) gl.generateMipmap(gl.TEXTURE_2D);
  if (aniso > 0 && gl.__aniso) {
    gl.texParameterf(gl.TEXTURE_2D, gl.__aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(aniso, gl.__maxAniso));
  }
  gl.bindTexture(gl.TEXTURE_2D, null);
  return t;
}

/** Colour+depth render target. depthTexture:true exposes depth for SSAO/fog. */
export class Framebuffer {
  constructor(gl, width, height, opts = {}) {
    this.gl = gl; this.width = width; this.height = height;
    const { float = false, depth = true, depthTexture = false, filter = gl.LINEAR } = opts;
    this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    this.color = createTexture2D(gl, {
      width, height,
      internalFormat: float ? gl.RGBA16F : gl.RGBA8,
      format: gl.RGBA, type: float ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE,
      wrap: gl.CLAMP_TO_EDGE, min: filter, mag: filter, mipmap: false,
    });
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.color, 0);
    if (depth) {
      if (depthTexture) {
        this.depth = createTexture2D(gl, {
          width, height, internalFormat: gl.DEPTH_COMPONENT24,
          format: gl.DEPTH_COMPONENT, type: gl.UNSIGNED_INT,
          wrap: gl.CLAMP_TO_EDGE, min: gl.NEAREST, mag: gl.NEAREST, mipmap: false,
        });
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.depth, 0);
      } else {
        this.rbo = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, this.rbo);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.rbo);
      }
    }
    const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Framebuffer incomplete: 0x' + st.toString(16));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  bind() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, this.width, this.height);
  }
  dispose() {
    const gl = this.gl;
    gl.deleteFramebuffer(this.fbo); gl.deleteTexture(this.color);
    if (this.depth) gl.deleteTexture(this.depth);
    if (this.rbo) gl.deleteRenderbuffer(this.rbo);
  }
}

/** Depth-only target for shadow maps. */
export class ShadowMap {
  constructor(gl, size) {
    this.gl = gl; this.size = size;
    this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    this.depth = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.depth);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, size, size, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // hardware PCF via comparison sampler
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.depth, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('ShadowMap incomplete: 0x' + st.toString(16));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  bind() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, this.size, this.size);
    gl.clear(gl.DEPTH_BUFFER_BIT);
  }
}

/** Fullscreen triangle, used by every post pass. */
export function fullscreenTriangle(gl, loc = 0) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  return { vao, draw() { gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLES, 0, 3); } };
}
