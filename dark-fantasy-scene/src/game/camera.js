// Third-person orbit camera with collision pull-in, plus a free-fly debug cam.
import { m4, v3, clamp, lerp, damp, TAU, DEG } from '../core/math.js';

export class Camera {
  constructor() {
    this.position = v3.create(0, 2, 8);
    this.target = v3.create(0, 1.4, 0);
    this.up = v3.create(0, 1, 0);
    this.right = v3.create(1, 0, 0);
    this.view = m4.create();
    this.proj = m4.create();
    this.fov = 52 * DEG;
    this.near = 0.06;
    this.far = 320;
    this.aspect = 16 / 9;
  }
  setPerspective(aspect, fovDeg = null) {
    this.aspect = aspect;
    if (fovDeg !== null) this.fov = fovDeg * DEG;
    m4.perspective(this.proj, this.fov, aspect, this.near, this.far);
  }
  lookAt(eye, target) {
    v3.copy(this.position, eye);
    v3.copy(this.target, target);
    m4.lookAt(this.view, eye, target, [0, 1, 0]);
    // extract basis for billboarding
    this.right[0] = this.view[0]; this.right[1] = this.view[4]; this.right[2] = this.view[8];
    this.up[0] = this.view[1]; this.up[1] = this.view[5]; this.up[2] = this.view[9];
    return this;
  }
}

export class ThirdPersonRig {
  constructor(opts = {}) {
    this.yaw = opts.yaw ?? 0;
    this.pitch = opts.pitch ?? 0.10;
    this.distance = opts.distance ?? 4.2;
    this.desiredDistance = this.distance;
    this.height = opts.height ?? 1.35;
    this.shoulder = opts.shoulder ?? 0.42;
    this.minPitch = -0.55;
    this.maxPitch = 0.85;
    this.smooth = v3.create();
    this._init = false;
  }
  rotate(dx, dy, sensitivity = 0.0026) {
    this.yaw -= dx * sensitivity;
    this.pitch = clamp(this.pitch + dy * sensitivity, this.minPitch, this.maxPitch);
  }
  zoom(delta) {
    this.desiredDistance = clamp(this.desiredDistance + delta * 0.0022, 1.6, 9.0);
  }
  /**
   * @param focus world point to orbit (character chest)
   * @param collider used to pull the camera in when geometry intrudes
   */
  update(dt, focus, collider, camera) {
    const desired = v3.create(
      focus[0], focus[1] + this.height, focus[2]);
    if (!this._init) { v3.copy(this.smooth, desired); this._init = true; }
    // smooth the pivot, not the camera, so rotation stays crisp
    this.smooth[0] = damp(this.smooth[0], desired[0], 11, dt);
    this.smooth[1] = damp(this.smooth[1], desired[1], 9, dt);
    this.smooth[2] = damp(this.smooth[2], desired[2], 11, dt);

    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const dir = v3.create(Math.sin(this.yaw) * cp, sp, Math.cos(this.yaw) * cp);
    // shoulder offset keeps the character off-centre, as in the reference framing
    const rightV = v3.normalize(v3.create(), v3.cross(v3.create(), [0, 1, 0], dir));
    const pivot = v3.addScaled(v3.create(), this.smooth, rightV, this.shoulder);

    let dist = this.desiredDistance;
    if (collider) {
      const hit = collider.rayMarch(pivot, dir, dist + 0.35, 0.26);
      dist = Math.min(dist, Math.max(0.9, hit - 0.25));
    }
    // ease out to the desired distance, snap in fast when something intrudes
    this.distance = dist < this.distance ? dist : damp(this.distance, dist, 6, dt);
    const eye = v3.addScaled(v3.create(), pivot, dir, this.distance);
    eye[1] = Math.max(eye[1], 0.32);
    camera.lookAt(eye, v3.addScaled(v3.create(), pivot, dir, -0.6));
    return camera;
  }
}

/** Free-fly camera for inspecting the level (debug only). */
export class FreeCam {
  constructor() {
    this.pos = v3.create(0, 2.2, 10);
    this.yaw = 0; this.pitch = 0;
    this.speed = 6;
  }
  rotate(dx, dy, s = 0.0026) {
    this.yaw -= dx * s;
    this.pitch = clamp(this.pitch + dy * s, -1.5, 1.5);
  }
  update(dt, input, camera) {
    const cp = Math.cos(this.pitch);
    const fwd = v3.create(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp);
    const right = v3.normalize(v3.create(), v3.cross(v3.create(), [0, 1, 0], fwd));
    const sp = this.speed * (input.sprint ? 3 : 1) * dt;
    if (input.forward) v3.addScaled(this.pos, this.pos, fwd, sp);
    if (input.back) v3.addScaled(this.pos, this.pos, fwd, -sp);
    if (input.left) v3.addScaled(this.pos, this.pos, right, sp);
    if (input.right) v3.addScaled(this.pos, this.pos, right, -sp);
    if (input.up) this.pos[1] += sp;
    if (input.down) this.pos[1] -= sp;
    camera.lookAt(this.pos, v3.add(v3.create(), this.pos, fwd));
    return camera;
  }
}
