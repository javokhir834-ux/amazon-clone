// Entry point: builds the level and the figure, wires input and the two
// playback modes, and drives the frame loop.
import { Renderer, LOOK } from './render/renderer.js';
import { buildScene, QUALITY } from './geom/scene.js';
import { buildFigure, interleaveSkinned, SKIN_VERT_FLOATS } from './char/mesh.js';
import { CharacterAnimator } from './char/anim.js';
import { ClothSkirt } from './char/cloth.js';
import { Camera, ThirdPersonRig, FreeCam } from './game/camera.js';
import { Collider } from './game/collision.js';
import { CinematicPlayer, CINEMATIC } from './game/cinematic.js';
import { ParticleSystem, FlameFlicker } from './fx/particles.js';
import { Geo, VERT_FLOATS } from './geom/builder.js';
import { m4, v3, q4, clamp, lerp, damp, DEG } from './core/math.js';

const canvas = document.getElementById('gl');
const loader = document.getElementById('loader');
const bar = document.querySelector('#bar i');
const stat = document.getElementById('stat');
const errBox = document.getElementById('err');
const hud = document.getElementById('hud');
const perf = document.getElementById('perf');

const params = new URLSearchParams(location.search);
const startQuality = params.get('quality') || 'high';
const startMode = params.get('mode') || 'play';
const startFraming = params.get('framing') || 'wide';

const State = {
  quality: startQuality,
  mode: startMode,              // 'play' | 'cinematic'
  framing: startFraming,        // 'wide' | 'vertical'
  hudVisible: params.get('hud') !== '0',
  showPerf: false,
  freeCam: false,
  clothIterations: { low: 4, medium: 5, high: 7, ultra: 9 }[startQuality] || 7,
  ready: false,
};

const progress = (label, f) => {
  stat.textContent = label;
  bar.style.width = Math.round(f * 100) + '%';
};
const yieldFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

let renderer, scene, figure, anim, cloth, collider, camera, rig, freeCam, cine;
let flameFx, emberFx, dustFx, flicker;
let sleeveMeshes = {}, clothMesh = null, attachMeshes = {};

async function boot() {
  try {
    progress('compiling shaders', 0.02);
    renderer = new Renderer(canvas, State.quality);
    await yieldFrame();

    progress('sculpting the figure', 0.08);
    const figVoxel = { low: 0.024, medium: 0.019, high: 0.0155, ultra: 0.013 }[State.quality] || 0.0155;
    figure = buildFigure({ voxel: figVoxel, flameSide: 'L' });
    await yieldFrame();

    // ---- level ----
    scene = await buildSceneAsync(State.quality);

    progress('uploading geometry', 0.90);
    await yieldFrame();

    renderer.addStatic(renderer.makeMesh(scene.stone), 'stone');
    renderer.addStatic(renderer.makeMesh(scene.darkStone), 'darkStone');
    if (scene.metal.triCount) renderer.addStatic(renderer.makeMesh(scene.metal), 'metal');
    for (const inst of scene.instances) {
      renderer.addInstanced(renderer.makeMesh(inst.mesh), inst.material, inst.transforms);
    }

    // ---- character ----
    anim = new CharacterAnimator({ flameSide: 'L', skel: figure.skel });
    anim.teleport(0, 6.0, Math.PI);
    cloth = new ClothSkirt({ iterations: State.clothIterations });
    cloth.warmup(anim.model, anim.legColliders, 70);

    const skinData = interleaveSkinned(figure.geo, figure.idx, figure.wgt);
    const torsoMesh = renderer.makeSkinnedMesh(skinData, figure.geo.indices());
    renderer.setSkinned(torsoMesh, 'fabric', () => anim.model, () => anim.skel.skin);

    clothMesh = renderer.makeDynamicMesh(cloth.vertexData, cloth.geo.indices());
    renderer.addDynamic(clothMesh, 'fabric', () => m4.create());

    for (const S of ['L', 'R']) {
      figure.sleeves[S].update(anim.skel);
      sleeveMeshes[S] = renderer.makeDynamicMesh(
        figure.sleeves[S].vertexData, figure.sleeves[S].geo.indices());
      renderer.addDynamic(sleeveMeshes[S], 'fabric', () => anim.model);
      attachMeshes['hand' + S] = renderer.makeMesh(figure.hands[S]);
      attachMeshes['boot' + S] = renderer.makeMesh(figure.boots[S]);
      renderer.addStatic(attachMeshes['hand' + S], 'skin', m4.create());
      renderer.addStatic(attachMeshes['boot' + S], 'fabric', m4.create());
    }
    // remember which draw entries are bone-attached so we can refresh them
    const dl = renderer.drawList;
    attachMeshes.refs = {};
    for (const S of ['L', 'R']) {
      attachMeshes.refs['hand' + S] = dl.find(d => d.mesh === attachMeshes['hand' + S]);
      attachMeshes.refs['boot' + S] = dl.find(d => d.mesh === attachMeshes['boot' + S]);
    }

    // ---- fx ----
    const pScale = { low: 0.45, medium: 0.7, high: 1.0, ultra: 1.35 }[State.quality] || 1;
    flameFx = new ParticleSystem('flame', Math.round(150 * pScale), {
      // tight spread + overlapping billboards read as one flame tongue;
      // a wide spread just looks like scattered sparks
      rate: 165 * pScale, gravity: 1.05, drag: 1.9, sizeRange: [0.052, 0.098],
      lifeRange: [0.30, 0.62], speedRange: [0.34, 0.80], spread: 0.085, turbulence: 0.62, seed: 7,
    });
    emberFx = new ParticleSystem('ember', Math.round(170 * pScale), {
      rate: 14 * pScale, gravity: 0.42, drag: 0.55, sizeRange: [0.008, 0.022],
      lifeRange: [1.8, 4.0], speedRange: [0.22, 0.62], spread: 0.40, turbulence: 0.75, seed: 19,
    });
    dustFx = new ParticleSystem('dust', Math.round(360 * pScale), {
      sizeRange: [0.010, 0.030], lifeRange: [7, 17], turbulence: 0.10, drag: 0.12, seed: 31,
      bounds: { minX: -7.2, maxX: 7.2, minY: 0.25, maxY: 11.5, minZ: -33, maxZ: 12 },
    });
    flicker = new FlameFlicker(5);
    flameFx.prewarm(anim.flameWorld, 1.5);
    emberFx.prewarm(anim.flameWorld, 3);
    dustFx.prewarm([0, 0, 0], 8);

    collider = new Collider(scene.colliders);
    camera = new Camera();
    rig = new ThirdPersonRig({ distance: 4.4, height: 1.32, shoulder: 0.40, yaw: 0 });
    freeCam = new FreeCam();
    cine = new CinematicPlayer(CINEMATIC);
    if (State.mode === 'cinematic') cine.start();

    applyFraming();
    State.ready = true;
    loader.classList.add('hidden');
    if (!State.hudVisible) hud.classList.add('hidden');
    exposeCaptureAPI();
    requestAnimationFrame(frame);
  } catch (e) {
    stat.textContent = 'failed to start';
    errBox.textContent = (e && e.stack) ? e.stack : String(e);
    console.error(e);
  }
}

async function buildSceneAsync(quality) {
  // buildScene is synchronous and heavy; yield around its progress callbacks
  // so the loading bar actually paints.
  let result = null;
  const steps = [];
  result = buildScene(quality, 20240, (label, f) => {
    steps.push([label, f]);
  });
  for (const [label, f] of steps) progress(label, 0.15 + f * 0.7);
  await yieldFrame();
  return result;
}

/* ---------------- framing ---------------- */
let captureSize = null;      // when set, the canvas is sized exactly for capture

function applyFraming() {
  const vert = State.framing === 'vertical';
  const aspect = vert ? 9 / 16 : 16 / 9;
  let w, h;
  if (captureSize) {
    w = captureSize[0]; h = captureSize[1];
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    renderer.resize(w, h);
    camera.setPerspective(w / h, vert ? 58 : 52);
    return;
  }
  const maxW = window.innerWidth, maxH = window.innerHeight;
  w = maxW; h = Math.round(w / aspect);
  if (h > maxH) { h = maxH; w = Math.round(h * aspect); }
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  renderer.resize(Math.round(w * dpr), Math.round(h * dpr));
  camera.setPerspective(aspect, vert ? 58 : 52);
}
window.addEventListener('resize', () => { if (State.ready) applyFraming(); });

/* ---------------- input ---------------- */
const keys = new Set();
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  keys.add(k);
  if (k === 'c') { State.mode = State.mode === 'cinematic' ? 'play' : 'cinematic'; if (State.mode === 'cinematic') cine.start(); }
  if (k === 'v') { State.framing = State.framing === 'vertical' ? 'wide' : 'vertical'; applyFraming(); }
  if (k === 'h') { State.hudVisible = !State.hudVisible; hud.classList.toggle('hidden', !State.hudVisible); }
  if (k === 'f3') { State.showPerf = !State.showPerf; perf.classList.toggle('on', State.showPerf); }
  if (k === 'f') State.freeCam = !State.freeCam;
  if (k === 'r') { anim.teleport(0, 6.0, Math.PI); cloth.warmup(anim.model, anim.legColliders, 50); }
  if (['1', '2', '3', '4'].includes(k)) {
    const q = { '1': 'low', '2': 'medium', '3': 'high', '4': 'ultra' }[k];
    State.quality = q;
    State.clothIterations = { low: 4, medium: 5, high: 7, ultra: 9 }[q];
    cloth.iterations = State.clothIterations;
    renderer.setQuality(q);
    applyFraming();
  }
  if (['w', 'a', 's', 'd', ' '].includes(k)) e.preventDefault();
}, { passive: false });
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

canvas.addEventListener('click', () => { if (!document.pointerLockElement) canvas.requestPointerLock(); });
document.addEventListener('pointerlockchange', () => {
  canvas.classList.toggle('locked', !!document.pointerLockElement);
});
window.addEventListener('mousemove', (e) => {
  if (!document.pointerLockElement) return;
  if (State.freeCam) freeCam.rotate(e.movementX, e.movementY);
  else rig.rotate(e.movementX, e.movementY);
});
window.addEventListener('wheel', (e) => { if (!State.freeCam) rig.zoom(e.deltaY); }, { passive: true });

/* ---------------- frame ---------------- */
let last = performance.now();
let fpsAcc = 0, fpsCount = 0, fpsShown = 0, frameMsShown = 0;

function stepSimulation(dt, forcedCine = null) {
  const cineActive = State.mode === 'cinematic' || forcedCine !== null;
  let cmd;
  if (cineActive) {
    const s = forcedCine !== null ? cine.sample(forcedCine) : cine.update(dt);
    // drive the figure along the scripted path
    const targetZ = s.charZ;
    const dz = targetZ - anim.pos[2];
    anim.pos[0] = damp(anim.pos[0], s.charX, 4, dt);
    cmd = { moveX: 0, moveZ: Math.sign(dz) || 0, speed: s.speed, raise: s.raise, faceYaw: Math.PI };
    // keep the scripted Z authoritative so the cinematic is repeatable
    anim.update(dt, cmd);
    anim.pos[2] = targetZ;
    anim._updateModel();
    camera.setPerspective(camera.aspect, s.fov);
    camera.lookAt(s.eye, s.target);
  } else {
    const camYaw = rig.yaw;
    let mx = 0, mz = 0;
    if (keys.has('w')) { mx += Math.sin(camYaw); mz += Math.cos(camYaw); }
    if (keys.has('s')) { mx -= Math.sin(camYaw); mz -= Math.cos(camYaw); }
    if (keys.has('a')) { mx += Math.cos(camYaw); mz -= Math.sin(camYaw); }
    if (keys.has('d')) { mx -= Math.cos(camYaw); mz += Math.sin(camYaw); }
    const slow = keys.has('shift');
    const speed = slow ? 0.62 : 1.18;
    cmd = { moveX: mx, moveZ: mz, speed, raise: 1 };
    const beforeX = anim.pos[0], beforeZ = anim.pos[2];
    anim.update(dt, cmd);
    const [cx, cz] = collider.resolve(anim.pos[0], anim.pos[2], 0.34);
    if (cx !== anim.pos[0] || cz !== anim.pos[2]) {
      anim.pos[0] = cx; anim.pos[2] = cz;
      anim._updateModel();
    }
  }

  // cloth follows the (possibly corrected) transform
  cloth.step(anim.model, anim.legColliders, dt, { wind: 0.22, windDir: [0.3, 0, 1] });
  clothMesh.update(cloth.vertexData);
  for (const S of ['L', 'R']) {
    figure.sleeves[S].update(anim.skel);
    sleeveMeshes[S].update(figure.sleeves[S].vertexData);
    const hb = boneMatrix('hand' + S), bb = boneMatrix('ankle' + S);
    m4.copy(attachMeshes.refs['hand' + S].model, hb);
    m4.copy(attachMeshes.refs['boot' + S].model, bb);
  }

  const fl = flicker.update(dt);
  const fp = v3.add(v3.create(), anim.flameWorld, flicker.offset);
  flameFx.update(dt, fp, flicker.t, { emitScale: anim.raise });
  emberFx.update(dt, fp, flicker.t, { emitScale: anim.raise });
  dustFx.update(dt, [0, 0, 0], flicker.t);
  return { flamePos: fp, flicker: fl };
}

const _bm = m4.create();
function boneMatrix(name) {
  const i = anim.skel.id(name);
  _bm.set(anim.skel.skin.subarray(i * 16, i * 16 + 16));
  return m4.multiply(m4.create(), anim.model, _bm);
}

function renderOnce(fx, time) {
  const particles = [
    { system: dustFx, cold: [0.45, 0.62, 0.66], hot: [0.55, 0.72, 0.75], emissive: 0.85 },
    { system: emberFx, cold: [0.82, 0.20, 0.04], hot: [1.0, 0.60, 0.24], emissive: 2.0 },
    { system: flameFx, cold: [1.0, 0.26, 0.05], hot: [1.0, 0.68, 0.28], emissive: 2.3 },
  ];
  renderer.render(camera, {
    time, particles,
    flamePos: fx.flamePos, flicker: fx.flicker,
    shadowFocus: [anim.pos[0], 2.2, anim.pos[2] - 3],
  });
}

let simTime = 0;
function frame(now) {
  const rawDt = (now - last) / 1000;
  last = now;
  const dt = clamp(rawDt, 1 / 240, 1 / 20);
  simTime += dt;

  if (State.freeCam && State.mode !== 'cinematic') {
    freeCam.update(dt, {
      forward: keys.has('w'), back: keys.has('s'), left: keys.has('a'), right: keys.has('d'),
      up: keys.has(' '), down: keys.has('control'), sprint: keys.has('shift'),
    }, camera);
  }

  const t0 = performance.now();
  const fx = stepSimulation(dt);

  if (!State.freeCam && State.mode !== 'cinematic') {
    const focus = v3.create(anim.pos[0], anim.pos[1], anim.pos[2]);
    rig.update(dt, focus, collider, camera);
  }
  renderOnce(fx, simTime);
  const frameMs = performance.now() - t0;

  fpsAcc += rawDt; fpsCount++;
  if (fpsAcc >= 0.4) {
    fpsShown = fpsCount / fpsAcc; frameMsShown = frameMs;
    fpsAcc = 0; fpsCount = 0;
    if (State.showPerf) {
      const s = renderer.stats;
      perf.innerHTML =
        `<div>${fpsShown.toFixed(1)} fps &nbsp; ${(1000 / Math.max(fpsShown, 0.001)).toFixed(1)} ms</div>` +
        `<div>cpu frame ${frameMsShown.toFixed(2)} ms</div>` +
        `<div>draws ${s.drawCalls} &nbsp; tris ${(s.triangles / 1000).toFixed(0)}k</div>` +
        `<div>quality ${State.quality} &nbsp; ${renderer.rw}x${renderer.rh}</div>` +
        `<div>shadow ${renderer.Q.shadow} &nbsp; cloth it ${cloth.iterations}</div>` +
        `<div>particles ${(flameFx.drawCount + emberFx.drawCount + dustFx.drawCount) / 6 | 0}</div>` +
        `<div>mode ${State.mode} &nbsp; ${State.framing}</div>`;
    }
  }
  requestAnimationFrame(frame);
}

/* ---------------- headless capture hooks ---------------- */
function exposeCaptureAPI() {
  window.__scene = {
    ready: true,
    state: State,
    /** Render one deterministic frame of the cinematic at absolute time t. */
    renderCinematicFrame(t, dt = 1 / 30) {
      State.mode = 'cinematic';
      const fx = stepSimulation(dt, t);
      renderOnce(fx, t);
    },
    /** Advance the simulation without a wall clock (warm-up before capture). */
    step(dt = 1 / 30, cineTime = null) {
      const fx = stepSimulation(dt, cineTime);
      renderOnce(fx, cineTime ?? simTime);
    },
    setFraming(f) { State.framing = f; applyFraming(); },
    /** Drive the figure along an explicit WORLD direction (test harness). */
    walk(dx, dz, steps = 60, speed = 1.18, dt = 1 / 30) {
      for (let i = 0; i < steps; i++) {
        anim.update(dt, { moveX: dx, moveZ: dz, speed, raise: 1 });
        const [cx, cz] = collider.resolve(anim.pos[0], anim.pos[2], 0.34);
        if (cx !== anim.pos[0] || cz !== anim.pos[2]) { anim.pos[0] = cx; anim.pos[2] = cz; anim._updateModel(); }
        cloth.step(anim.model, anim.legColliders, dt, { wind: 0.22, windDir: [0.3, 0, 1] });
      }
      return Array.from(anim.pos);
    },
    /** Pin the backbuffer to an exact pixel size for reproducible capture. */
    setCaptureSize(w, h) { captureSize = (w && h) ? [w, h] : null; applyFraming(); },
    setQuality(q) {
      State.quality = q; cloth.iterations = { low: 4, medium: 5, high: 7, ultra: 9 }[q];
      renderer.setQuality(q); applyFraming();
    },
    setHud(v) { State.hudVisible = v; hud.classList.toggle('hidden', !v); },
    placeCharacter(x, z, yaw) { anim.teleport(x, z, yaw); cloth.warmup(anim.model, anim.legColliders, 60); },
    lookAt(eye, target, fovDeg) {
      if (fovDeg) camera.setPerspective(camera.aspect, fovDeg);
      camera.lookAt(eye, target);
    },
    renderFree(eye, target, fovDeg, dt = 1 / 30) {
      const fx = stepSimulation(dt);
      if (fovDeg) camera.setPerspective(camera.aspect, fovDeg);
      camera.lookAt(eye, target);
      renderOnce(fx, simTime);
    },
    /** Block until the GPU has actually finished — readPixels forces a flush,
     *  without which any timing measured here is meaningless. */
    forceFinish() {
      const gl = renderer.gl;
      const px = new Uint8Array(4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return px[0];
    },
    /** Timed run: returns per-stage milliseconds averaged over `frames`. */
    benchmark(frames = 20, dt = 1 / 30) {
      const sim = [], draw = [];
      for (let i = 0; i < frames; i++) {
        const a = performance.now();
        const fx = stepSimulation(dt);
        const b = performance.now();
        renderOnce(fx, simTime + i * dt);
        this.forceFinish();
        const c = performance.now();
        sim.push(b - a); draw.push(c - b);
      }
      const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
      const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
      return {
        frames,
        simMs: +avg(sim).toFixed(2), simMedian: +med(sim).toFixed(2),
        drawMs: +avg(draw).toFixed(2), drawMedian: +med(draw).toFixed(2),
        totalMs: +(avg(sim) + avg(draw)).toFixed(2),
        fps: +(1000 / (avg(sim) + avg(draw))).toFixed(2),
        triangles: renderer.stats.triangles, drawCalls: renderer.stats.drawCalls,
        renderTarget: `${renderer.rw}x${renderer.rh}`, quality: State.quality,
      };
    },
    /** Positions of the character's parts, for diagnosing misalignment. */
    debugCharacter() {
      const S = anim.skel;
      const w = (n) => { const p = S.worldPos(n); const q = v3.transformMat4(v3.create(), p, anim.model); return Array.from(q).map(x => +x.toFixed(3)); };
      let hemY = 9, topY = -9;
      for (let i = 0; i < cloth.count; i++) { hemY = Math.min(hemY, cloth.pos[i * 3 + 1]); topY = Math.max(topY, cloth.pos[i * 3 + 1]); }
      return {
        root: Array.from(anim.pos).map(x => +x.toFixed(3)), yaw: +anim.yaw.toFixed(3),
        handL: w('handL'), handR: w('handR'), ankleL: w('ankleL'), ankleR: w('ankleR'),
        headTop: w('headTop'), pelvis: w('pelvis'),
        flame: Array.from(anim.flameWorld).map(x => +x.toFixed(3)),
        skirtHemY: +hemY.toFixed(3), skirtTopY: +topY.toFixed(3),
        raise: +anim.raise.toFixed(3), speed: +anim.speed.toFixed(3),
      };
    },
    stats() {
      return {
        ...renderer.stats, fps: fpsShown, quality: State.quality,
        width: renderer.rw, height: renderer.rh,
        sceneStats: scene.stats, figureTris: figure.stats.tris,
      };
    },
    look: renderer.look,
    cinematicDuration: CINEMATIC.duration,
  };
}

boot();
