// Forward renderer: shadow pass -> HDR scene pass -> additive particles ->
// bright-pass/blur bloom -> ACES tonemap composite.
import {
  createContext, Program, Mesh, createTexture2D, Framebuffer, ShadowMap, fullscreenTriangle,
} from '../core/gl.js';
import * as S from './shaders.js';
import {
  stoneTexture, fabricTexture, metalTexture, sparkTexture, blueNoiseTexture,
} from '../assets/textures.js';
import { PARTICLE_FLOATS } from '../fx/particles.js';
import { m4, v3, clamp, lerp } from '../core/math.js';
import { VERT_FLOATS } from '../geom/builder.js';
import { SKIN_VERT_FLOATS } from '../char/mesh.js';

export const RENDER_QUALITY = {
  low:    { shadow: 1024, renderScale: 0.62, bloom: true,  bloomIterations: 1, shadowBias: 0.0022, pcf: 1 },
  medium: { shadow: 1536, renderScale: 0.80, bloom: true,  bloomIterations: 2, shadowBias: 0.0018, pcf: 1 },
  high:   { shadow: 2048, renderScale: 1.00, bloom: true,  bloomIterations: 2, shadowBias: 0.0014, pcf: 1 },
  ultra:  { shadow: 3072, renderScale: 1.00, bloom: true,  bloomIterations: 3, shadowBias: 0.0010, pcf: 1 },
};

/** The scene's colour script, tuned to the cold/warm split in the brief. */
export const LOOK = {
  sunDir: v3.normalize(v3.create(), [0.22, 0.52, -0.82]),   // down the passage, from the window
  sunColor: [0.46, 0.79, 0.83],        // cold blue-green key, held back from cyan
  fillDir: v3.normalize(v3.create(), [-0.55, 0.25, 0.60]),
  fillColor: [0.115, 0.235, 0.275],
  skyColor: [0.155, 0.295, 0.335],
  groundColor: [0.030, 0.045, 0.050],
  ambientScale: 0.70,
  flameColor: [1.0, 0.50, 0.17],       // warm orange
  flameIntensity: 13.5,
  flameRange: 12.0,
  fogColor: [0.145, 0.275, 0.295],
  fogColorLow: [0.095, 0.185, 0.205],
  fogDensity: 0.029,
  fogHeightFalloff: 0.112,
  fogLayerAmp: 0.42,
  exposure: 1.36,
  bloomStrength: 0.50,
  bloomThreshold: 1.05,
  vignette: 0.62,
  grain: 0.030,
  saturation: 0.90,
  skyTop: [0.10, 0.24, 0.29],
  skyBottom: [0.03, 0.07, 0.09],
};

const MATERIALS = {
  stone:     { tex: 'stone',  tint: [1.00, 1.00, 1.00], scale: 0.42, metal: 0.0, rough: 1.00, normal: 1.10, triplanar: 1, wet: 0.85 },
  darkStone: { tex: 'stone',  tint: [0.74, 0.80, 0.82], scale: 0.36, metal: 0.0, rough: 1.04, normal: 1.15, triplanar: 1, wet: 1.00 },
  metal:     { tex: 'metal',  tint: [0.90, 0.90, 0.92], scale: 1.70, metal: 0.85, rough: 0.92, normal: 1.25, triplanar: 1, wet: 0.35 },
  fabric:    { tex: 'fabric', tint: [1.78, 1.68, 1.58], scale: 1.45, metal: 0.0, rough: 1.00, normal: 0.34, triplanar: 1, wet: 0.10 },
  // Weathered, grimed hands. A bright skin tone pops out of the silhouette
  // under the flame and breaks the figure's dark read.
  skin:      { tex: 'fabric', tint: [0.92, 0.78, 0.68], scale: 3.20, metal: 0.0, rough: 0.90, normal: 0.35, triplanar: 1, wet: 0.0 },
};

const STATIC_LAYOUT = [
  { name: 'aPos', size: 3, loc: 0 }, { name: 'aNrm', size: 3, loc: 1 },
  { name: 'aUV', size: 2, loc: 2 }, { name: 'aAO', size: 1, loc: 3 },
];
const SKIN_LAYOUT = [
  ...STATIC_LAYOUT,
  { name: 'aBone', size: 4, loc: 4 }, { name: 'aWeight', size: 4, loc: 5 },
];

export class Renderer {
  constructor(canvas, quality = 'high') {
    this.canvas = canvas;
    this.gl = createContext(canvas);
    this.quality = quality;
    this.Q = RENDER_QUALITY[quality] || RENDER_QUALITY.high;
    this.look = { ...LOOK };
    const gl = this.gl;

    this.progs = {
      surface: new Program(gl, S.STATIC_VS, S.SURFACE_FS, 'surface'),
      surfaceSkinned: new Program(gl, S.SKINNED_VS, S.SURFACE_FS, 'surfaceSkinned'),
      shadow: new Program(gl, S.SHADOW_VS, S.SHADOW_FS, 'shadow'),
      shadowSkinned: new Program(gl, S.SHADOW_SKINNED_VS, S.SHADOW_FS, 'shadowSkinned'),
      particle: new Program(gl, S.PARTICLE_VS, S.PARTICLE_FS, 'particle'),
      bright: new Program(gl, S.POST_VS, S.BRIGHT_FS, 'bright'),
      blur: new Program(gl, S.POST_VS, S.BLUR_FS, 'blur'),
      composite: new Program(gl, S.POST_VS, S.COMPOSITE_FS, 'composite'),
      sky: new Program(gl, S.POST_VS, S.SKY_FS, 'sky'),
    };

    this.tex = {};
    this._buildTextures();

    this.shadowMap = new ShadowMap(gl, this.Q.shadow);
    this.quad = fullscreenTriangle(gl, 0);

    // particle dynamic buffer
    this.particleVAO = gl.createVertexArray();
    this.particleVBO = gl.createBuffer();
    gl.bindVertexArray(this.particleVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.particleVBO);
    gl.bufferData(gl.ARRAY_BUFFER, 4 * PARTICLE_FLOATS * 6 * 2048, gl.DYNAMIC_DRAW);
    const stride = PARTICLE_FLOATS * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 28);
    gl.bindVertexArray(null);

    this.drawList = [];
    this.instanceList = [];
    this.dynamicList = [];
    this.skinned = null;
    this.stats = { drawCalls: 0, triangles: 0 };
    this._viewProj = m4.create();
    this._lightVP = m4.create();
    this._normalMat = new Float32Array(9);
    this.resize(canvas.width, canvas.height);
  }

  _buildTextures() {
    const gl = this.gl;
    const mk = (t) => ({
      albedo: createTexture2D(gl, {
        width: t.size, height: t.size, data: t.albedo,
        internalFormat: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, aniso: 8,
      }),
      normal: createTexture2D(gl, {
        width: t.size, height: t.size, data: t.normal,
        internalFormat: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, aniso: 8,
      }),
    });
    this.tex.stone = mk(stoneTexture(512));
    this.tex.fabric = mk(fabricTexture(512));
    this.tex.metal = mk(metalTexture(256));
    const sp = sparkTexture(64);
    this.tex.spark = createTexture2D(gl, {
      width: sp.size, height: sp.size, data: sp.data,
      internalFormat: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE,
      wrap: gl.CLAMP_TO_EDGE, mipmap: true,
    });
    const bn = blueNoiseTexture(64);
    this.tex.noise = createTexture2D(gl, {
      width: bn.size, height: bn.size, data: bn.data,
      internalFormat: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE,
      min: gl.NEAREST, mag: gl.NEAREST, mipmap: false,
    });
  }

  resize(width, height) {
    const gl = this.gl;
    this.canvas.width = width; this.canvas.height = height;
    const rw = Math.max(64, Math.round(width * this.Q.renderScale));
    const rh = Math.max(64, Math.round(height * this.Q.renderScale));
    if (this.scene) { this.scene.dispose(); this.bloomA.dispose(); this.bloomB.dispose(); }
    this.scene = new Framebuffer(gl, rw, rh, { float: true, depth: true, depthTexture: true });
    const bw = Math.max(32, rw >> 1), bh = Math.max(32, rh >> 1);
    this.bloomA = new Framebuffer(gl, bw, bh, { float: true, depth: false });
    this.bloomB = new Framebuffer(gl, bw, bh, { float: true, depth: false });
    this.rw = rw; this.rh = rh;
  }

  setQuality(q) {
    this.quality = q;
    this.Q = RENDER_QUALITY[q] || RENDER_QUALITY.high;
    this.shadowMap = new ShadowMap(this.gl, this.Q.shadow);
    this.resize(this.canvas.width, this.canvas.height);
  }

  /* ---------------- mesh registration ---------------- */

  makeMesh(geo) {
    return new Mesh(this.gl, geo.data(), geo.indices(), STATIC_LAYOUT);
  }
  makeSkinnedMesh(interleaved, indices) {
    return new Mesh(this.gl, interleaved, indices, SKIN_LAYOUT);
  }
  /** Dynamic mesh whose vertex buffer is re-uploaded each frame (cloth, sleeves). */
  makeDynamicMesh(vertexData, indices) {
    const gl = this.gl;
    const m = new Mesh(gl, vertexData, indices, STATIC_LAYOUT);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, vertexData, gl.DYNAMIC_DRAW);
    return m;
  }

  addStatic(mesh, material, model = m4.create()) {
    this.drawList.push({ mesh, material, model });
  }
  addInstanced(mesh, material, transforms) {
    this.instanceList.push({ mesh, material, transforms });
  }
  addDynamic(mesh, material, getModel) {
    this.dynamicList.push({ mesh, material, getModel });
  }
  setSkinned(mesh, material, getModel, getBones) {
    this.skinned = { mesh, material, getModel, getBones };
  }
  clearScene() { this.drawList = []; this.instanceList = []; this.dynamicList = []; this.skinned = null; }

  /* ---------------- passes ---------------- */

  _bindMaterial(prog, name) {
    const m = MATERIALS[name] || MATERIALS.stone;
    const t = this.tex[m.tex];
    prog.tex('uAlbedo', 0, t.albedo);
    prog.tex('uNormalTex', 1, t.normal);
    prog.f('uTexScale', m.scale);
    prog.v3('uTint', m.tint);
    prog.f('uMetal', m.metal);
    prog.f('uRoughMul', m.rough);
    prog.f('uNormalStrength', m.normal);
    prog.f('uUseTriplanar', m.triplanar);
    prog.f('uWetness', m.wet);
  }

  /** Orthographic light frustum fitted to the region the player can reach. */
  _computeLightMatrix(focus) {
    const look = this.look;
    const dist = 42;
    const eye = v3.addScaled(v3.create(), focus, look.sunDir, dist);
    const view = m4.lookAt(m4.create(), eye, focus, [0, 1, 0]);
    const half = 22, depth = 90;
    const proj = m4.ortho(m4.create(), -half, half, -half, half, 0.5, depth);
    return m4.multiply(this._lightVP, proj, view);
  }

  _shadowPass(focus) {
    const gl = this.gl;
    this._computeLightMatrix(focus);
    this.shadowMap.bind();
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.FRONT);            // front-face culling reduces peter-panning
    const p = this.progs.shadow.use();
    p.m4('uLightVP', this._lightVP);
    for (const d of this.drawList) { p.m4('uModel', d.model); d.mesh.draw(); }
    for (const inst of this.instanceList) {
      for (const t of inst.transforms) { p.m4('uModel', t); inst.mesh.draw(); }
    }
    for (const d of this.dynamicList) { p.m4('uModel', d.getModel()); d.mesh.draw(); }
    if (this.skinned) {
      const sp = this.progs.shadowSkinned.use();
      sp.m4('uLightVP', this._lightVP);
      sp.m4('uModel', this.skinned.getModel());
      sp.m4v('uBones', this.skinned.getBones());
      this.skinned.mesh.draw();
    }
    gl.cullFace(gl.BACK);
  }

  _setSurfaceUniforms(p, camPos, time) {
    const L = this.look;
    p.m4('uViewProj', this._viewProj);
    p.v3('uCamPos', camPos);
    p.v3('uSunDir', L.sunDir);
    p.v3('uSunColor', L.sunColor);
    p.v3('uFillDir', L.fillDir);
    p.v3('uFillColor', L.fillColor);
    p.v3('uSkyColor', L.skyColor);
    p.v3('uGroundColor', L.groundColor);
    p.f('uAmbientScale', L.ambientScale);
    p.v3('uFlamePos', this.flamePos || [0, 1.4, 0]);
    p.v3('uFlameColor', L.flameColor);
    p.f('uFlameIntensity', L.flameIntensity * (this.flameFlicker ?? 1));
    p.f('uFlameRange', L.flameRange);
    p.v3('uFogColor', L.fogColor);
    p.v3('uFogColorLow', L.fogColorLow);
    p.f('uFogDensity', L.fogDensity);
    p.f('uFogHeightFalloff', L.fogHeightFalloff);
    p.f('uFogLayerAmp', L.fogLayerAmp);
    p.f('uTime', time);
    p.m4('uLightVP', this._lightVP);
    p.f('uShadowTexel', 1 / this.Q.shadow);
    p.f('uShadowBias', this.Q.shadowBias);
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowMap.depth);
    const loc = p.loc('uShadowMap');
    if (loc) gl.uniform1i(loc, 4);
  }

  _scenePass(camera, time) {
    const gl = this.gl;
    this.scene.bind();
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // sky gradient behind everything
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    const sky = this.progs.sky.use();
    sky.v3('uTop', this.look.skyTop);
    sky.v3('uBottom', this.look.skyBottom);
    sky.f('uTime', time);
    this.quad.draw();
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    this.stats.drawCalls = 0; this.stats.triangles = 0;

    const p = this.progs.surface.use();
    this._setSurfaceUniforms(p, camera.position, time);
    let lastMat = null;
    const drawOne = (mesh, material, model) => {
      if (material !== lastMat) { this._bindMaterial(p, material); lastMat = material; }
      p.m4('uModel', model);
      m4.normalMat3(this._normalMat, model);
      p.m3('uNormalMat', this._normalMat);
      mesh.draw();
      this.stats.drawCalls++; this.stats.triangles += mesh.count / 3;
    };
    for (const d of this.drawList) drawOne(d.mesh, d.material, d.model);
    for (const inst of this.instanceList) {
      for (const t of inst.transforms) drawOne(inst.mesh, inst.material, t);
    }
    for (const d of this.dynamicList) drawOne(d.mesh, d.material, d.getModel());

    if (this.skinned) {
      const sp = this.progs.surfaceSkinned.use();
      this._setSurfaceUniforms(sp, camera.position, time);
      this._bindMaterial(sp, this.skinned.material);
      sp.m4('uModel', this.skinned.getModel());
      sp.m4v('uBones', this.skinned.getBones());
      m4.normalMat3(this._normalMat, this.skinned.getModel());
      sp.m3('uNormalMat', this._normalMat);
      this.skinned.mesh.draw();
      this.stats.drawCalls++; this.stats.triangles += this.skinned.mesh.count / 3;
    }
  }

  _particlePass(camera, systems) {
    const gl = this.gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);      // additive
    gl.depthMask(false);
    const p = this.progs.particle.use();
    p.m4('uViewProj', this._viewProj);
    p.v3('uCamRight', camera.right);
    p.v3('uCamUp', camera.up);
    p.tex('uSprite', 0, this.tex.spark);
    gl.bindVertexArray(this.particleVAO);
    for (const s of systems) {
      if (!s.system.drawCount) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.particleVBO);
      const used = s.system.drawCount * PARTICLE_FLOATS;
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, s.system.vertexData.subarray(0, used));
      p.v3('uColdColor', s.cold);
      p.v3('uHotColor', s.hot);
      p.f('uEmissive', s.emissive);
      gl.drawArrays(gl.TRIANGLES, 0, s.system.drawCount);
      this.stats.drawCalls++;
    }
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  _postPass(time) {
    const gl = this.gl;
    const L = this.look;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);

    if (this.Q.bloom) {
      this.bloomA.bind();
      const b = this.progs.bright.use();
      b.tex('uTex', 0, this.scene.color);
      b.f('uThreshold', L.bloomThreshold);
      b.f('uSoftKnee', 0.6);
      this.quad.draw();

      const blur = this.progs.blur.use();
      for (let i = 0; i < this.Q.bloomIterations; i++) {
        this.bloomB.bind();
        blur.tex('uTex', 0, this.bloomA.color);
        blur.v2('uDir', (1.6 + i) / this.bloomA.width, 0);
        this.quad.draw();
        this.bloomA.bind();
        blur.tex('uTex', 0, this.bloomB.color);
        blur.v2('uDir', 0, (1.6 + i) / this.bloomA.height);
        this.quad.draw();
      }
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const c = this.progs.composite.use();
    c.tex('uScene', 0, this.scene.color);
    c.tex('uBloom', 1, this.Q.bloom ? this.bloomA.color : this.scene.color);
    c.tex('uNoise', 2, this.tex.noise);
    c.f('uBloomStrength', this.Q.bloom ? L.bloomStrength : 0);
    c.f('uExposure', L.exposure);
    c.f('uVignette', L.vignette);
    c.f('uGrain', L.grain);
    c.f('uSaturation', L.saturation);
    c.f('uTime', time);
    c.v2('uResolution', this.canvas.width, this.canvas.height);
    this.quad.draw();
  }

  render(camera, opts = {}) {
    const { time = 0, particles = [], flamePos = [0, 1.4, 0], flicker = 1, shadowFocus = null } = opts;
    this.flamePos = flamePos;
    this.flameFlicker = flicker;
    m4.multiply(this._viewProj, camera.proj, camera.view);
    this._shadowPass(shadowFocus || [flamePos[0], 2.0, flamePos[2]]);
    this._scenePass(camera, time);
    if (particles.length) this._particlePass(camera, particles);
    this._postPass(time);
  }
}
