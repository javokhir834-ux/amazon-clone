// Procedural locomotion for the hooded figure.
//
// Foot sliding is eliminated structurally rather than cosmetically:
//  * the gait phase advances with DISTANCE TRAVELLED, not with time, so stride
//    length always matches speed;
//  * each foot is IK'd to a world-space plant position that is frozen for the
//    whole stance phase, so a planted foot cannot move relative to the ground.
import { Skeleton } from './skeleton.js';
import { m4, q4, v3, clamp, lerp, smoothstep, damp, shortestAngle, TAU } from '../core/math.js';

/** Rotate v about a unit axis by `ang` (Rodrigues). */
function rotateAxis(out, v, axis, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const d = v3.dot(axis, v);
  const cr = v3.cross(v3.create(), axis, v);
  out[0] = v[0] * c + cr[0] * s + axis[0] * d * (1 - c);
  out[1] = v[1] * c + cr[1] * s + axis[1] * d * (1 - c);
  out[2] = v[2] * c + cr[2] * s + axis[2] * d * (1 - c);
  return out;
}

/**
 * Set `bone`'s local rotation so the direction to `child` points along
 * `desiredWorldDir`. Rest locals are pure translations, so the bone's world
 * rotation is simply parentWorldRot * localRot.
 */
function aimAt(skel, bone, child, desiredWorldDir) {
  const bi = skel.id(bone), ci = skel.id(child);
  const rl = skel.restLocal[ci];
  const restDir = v3.normalize(v3.create(), [rl[12], rl[13], rl[14]]);
  const pi = skel.parent[bi];
  const local = v3.create();
  if (pi === -1) {
    v3.copy(local, desiredWorldDir);
  } else {
    // inverse of a pure rotation is its transpose
    const M = skel.world[pi];
    local[0] = M[0] * desiredWorldDir[0] + M[1] * desiredWorldDir[1] + M[2] * desiredWorldDir[2];
    local[1] = M[4] * desiredWorldDir[0] + M[5] * desiredWorldDir[1] + M[6] * desiredWorldDir[2];
    local[2] = M[8] * desiredWorldDir[0] + M[9] * desiredWorldDir[1] + M[10] * desiredWorldDir[2];
    v3.normalize(local, local);
  }
  q4.rotationTo(skel.localRot[bi], restDir, local);
}

/**
 * Two-bone IK. `pole` steers which way the joint bends (knee forward, elbow out).
 * Operates in the skeleton's own space; caller converts targets first.
 */
export function twoBoneIK(skel, rootB, midB, endB, target, pole) {
  const ri = skel.id(rootB), mi = skel.id(midB), ei = skel.id(endB);
  const l1 = v3.len([skel.restLocal[mi][12], skel.restLocal[mi][13], skel.restLocal[mi][14]]);
  const l2 = v3.len([skel.restLocal[ei][12], skel.restLocal[ei][13], skel.restLocal[ei][14]]);
  const A = skel.worldPos(rootB);
  const toT = v3.sub(v3.create(), target, A);
  let d = v3.len(toT);
  const dMin = Math.abs(l1 - l2) + 1e-3, dMax = l1 + l2 - 1e-3;
  d = clamp(d, dMin, dMax);
  const dir = v3.normalize(v3.create(), toT);
  if (v3.sqrLen(toT) < 1e-9) return;

  // interior angle at the root joint
  const cosA = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const angA = Math.acos(cosA);

  // bend plane: rotate `dir` toward the pole
  let poleDir = v3.sub(v3.create(), pole, A);
  v3.addScaled(poleDir, poleDir, dir, -v3.dot(poleDir, dir));   // orthogonalise
  if (v3.sqrLen(poleDir) < 1e-8) {
    poleDir = v3.cross(v3.create(), dir, [0, 0, 1]);
    if (v3.sqrLen(poleDir) < 1e-8) poleDir = v3.cross(v3.create(), dir, [1, 0, 0]);
  }
  v3.normalize(poleDir, poleDir);
  const axis = v3.normalize(v3.create(), v3.cross(v3.create(), dir, poleDir));
  // rotating `dir` by -angA about `axis` swings it toward the pole
  const upperDir = rotateAxis(v3.create(), dir, axis, -angA);

  aimAt(skel, rootB, midB, upperDir);
  skel.updateWorld();
  const K = skel.worldPos(midB);
  const lowerDir = v3.normalize(v3.create(), v3.sub(v3.create(), target, K));
  aimAt(skel, midB, endB, lowerDir);
  skel.updateWorld();
}

/** Rotation about Z that swings a bound A-pose arm (32 deg) down to ~8 deg. */
export const ARM_DOWN = -0.419;

export const GAIT = {
  stride: 0.52,          // metres per step — a slow, deliberate pace
  duty: 0.62,            // fraction of the cycle a foot is planted
  lift: 0.085,
  lateral: 0.098,
  bob: 0.028,
  // Hip rest height is 0.940 and hip->ankle reach is 0.840, so a foot planted
  // half a stride away (0.26 m) would need 0.885 m of leg. Settling the pelvis
  // keeps the knee flexed through the whole cycle: the leg never locks straight,
  // which is what makes the IK reach its plant target instead of floating short.
  crouch: 0.076,
};

export class CharacterAnimator {
  constructor(opts = {}) {
    this.skel = opts.skel || new Skeleton();
    this.flameSide = opts.flameSide || 'L';
    this.pos = v3.create(0, 0, 0);
    this.yaw = 0;
    this.speed = 0;
    this.phase = 0;              // gait phase, advanced by distance
    this.distance = 0;
    this.raise = 0;              // 0..1 flame-arm raise
    this.model = m4.create();
    this.invModel = m4.create();
    this.time = 0;
    this.breath = 0;

    // world-space foot plant state
    this.feet = [
      { name: 'L', plant: v3.create(), next: v3.create(), planted: true, init: false },
      { name: 'R', plant: v3.create(), next: v3.create(), planted: true, init: false },
    ];
    this.flameWorld = v3.create();
    this.legColliders = [];
    this._updateModel();
  }

  _updateModel() {
    m4.compose(this.model, this.pos, q4.fromEuler(q4.create(), 0, this.yaw, 0), [1, 1, 1]);
    m4.invert(this.invModel, this.model);
  }

  forward(out = v3.create()) { return v3.set(out, Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
  right(out = v3.create()) { return v3.set(out, Math.cos(this.yaw), 0, -Math.sin(this.yaw)); }

  /** Place the figure and settle the feet (used on spawn / cinematic reset). */
  teleport(x, z, yaw) {
    v3.set(this.pos, x, 0, z);
    this.yaw = yaw;
    this._updateModel();
    const f = this.forward(), r = this.right();
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 1 : -1;
      const p = v3.create(
        this.pos[0] + r[0] * side * GAIT.lateral, 0, this.pos[2] + r[2] * side * GAIT.lateral);
      v3.copy(this.feet[i].plant, p);
      v3.copy(this.feet[i].next, p);
      this.feet[i].init = true;
    }
    this.phase = 0; this.distance = 0;
  }

  /**
   * @param cmd { moveX, moveZ }  desired world-space move direction (unit or zero)
   *            { speed }         metres/second
   *            { raise }         0..1 target flame-arm raise
   *            { faceYaw }       optional explicit facing override
   */
  update(dt, cmd = {}) {
    dt = clamp(dt, 1 / 240, 1 / 20);
    this.time += dt;
    const { moveX = 0, moveZ = 0, speed = 0, raise = 0, faceYaw = null, turnRate = 3.2 } = cmd;

    const moveLen = Math.hypot(moveX, moveZ);
    const moving = moveLen > 1e-4 && speed > 1e-4;

    // --- turn toward travel direction (or an explicit facing) ---
    const desiredYaw = faceYaw !== null ? faceYaw : (moving ? Math.atan2(moveX, moveZ) : this.yaw);
    const dYaw = shortestAngle(this.yaw, desiredYaw);
    const maxTurn = turnRate * dt;
    this.yaw += clamp(dYaw, -maxTurn, maxTurn);
    this.turning = Math.abs(dYaw) > 0.03 ? clamp(dYaw * 2.2, -1, 1) : damp(this.turning || 0, 0, 6, dt);

    // --- advance ---
    const step = moving ? speed * dt : 0;
    if (moving) {
      this.pos[0] += (moveX / moveLen) * step;
      this.pos[2] += (moveZ / moveLen) * step;
    }
    this.speed = damp(this.speed, moving ? speed : 0, 8, dt);
    this.distance += step;
    // gait phase is locked to distance => stride always matches speed
    const cycleDist = GAIT.stride * 2;
    if (step > 1e-6) this.phase = (this.phase + step / cycleDist) % 1;
    this.raise = damp(this.raise, raise, 3.0, dt);
    this.breath = this.time * 0.62;

    this._updateModel();
    this._poseBody(dt);
    this._poseLegs(dt);
    this._poseArms(dt);
    this.skel.updateWorld();
    this._collectOutputs();
    return this;
  }

  /* --------------- upper body: breathing, sway, head --------------- */
  _poseBody(dt) {
    const s = this.skel;
    s.resetPose();
    const gaitW = smoothstep(0.05, 0.6, this.speed);
    const ph = this.phase * TAU;

    // vertical bob: two dips per cycle, one per footfall
    const bob = -GAIT.bob * gaitW * (0.5 - 0.5 * Math.cos(ph * 2));
    // weight shifts laterally onto the supporting leg
    const sway = 0.026 * gaitW * Math.sin(ph);
    s.setPos('pelvis', [sway, bob - GAIT.crouch, 0]);

    // pelvis counter-rotation and roll
    q4.fromEuler(s.localRot[s.id('pelvis')],
      0.02 * gaitW * Math.sin(ph * 2),
      -0.10 * gaitW * Math.sin(ph),
      -0.055 * gaitW * Math.sin(ph));

    // breathing, plus a forward lean that grows with speed
    const breathe = Math.sin(this.breath * TAU * 0.28) * 0.012;
    q4.fromEuler(s.localRot[s.id('spine1')], 0.030 * gaitW + breathe, 0.03 * gaitW * Math.sin(ph), 0);
    q4.fromEuler(s.localRot[s.id('spine2')], 0.022 * gaitW + breathe * 0.7, 0, 0.018 * gaitW * Math.sin(ph));
    // chest counter-rotates against the pelvis — the core of a believable walk
    q4.fromEuler(s.localRot[s.id('chest')],
      0.012 + breathe * 0.5, 0.115 * gaitW * Math.sin(ph), 0.030 * gaitW * Math.sin(ph));
    // lean into turns
    q4.fromEuler(s.localRot[s.id('spine2')],
      0.022 * gaitW + breathe * 0.7, 0, 0.018 * gaitW * Math.sin(ph) - (this.turning || 0) * 0.055);

    // head: stays level, drifts slightly, dips with the bob
    const headNod = 0.030 + 0.016 * gaitW * Math.sin(ph * 2 + 0.7)
      + Math.sin(this.time * 0.47) * 0.020;
    q4.fromEuler(s.localRot[s.id('neck')], headNod * 0.45, -0.06 * gaitW * Math.sin(ph), 0);
    q4.fromEuler(s.localRot[s.id('head')],
      headNod * 0.55, Math.sin(this.time * 0.31) * 0.055 - (this.turning || 0) * 0.20, 0);
    s.updateWorld();
  }

  /* --------------- legs: plant targets + IK --------------- */
  _poseLegs(dt) {
    const s = this.skel;
    const gaitW = smoothstep(0.03, 0.45, this.speed);
    const fwd = this.forward(), rgt = this.right();
    const cycleDist = GAIT.stride * 2;
    // Plant half the STANCE distance ahead, not half a stride: that is what
    // makes the foot sweep symmetrically from in-front to behind, and keeps the
    // worst-case reach inside the leg's length.
    const plantAhead = GAIT.duty * cycleDist * 0.5;

    for (let i = 0; i < 2; i++) {
      const foot = this.feet[i];
      const side = i === 0 ? 1 : -1;
      const fp = (this.phase + (i === 0 ? 0 : 0.5)) % 1;
      const stance = fp < GAIT.duty || gaitW < 0.02;
      if (!foot.lastLift) foot.lastLift = v3.create();

      if (!foot.init) {
        v3.set(foot.plant,
          this.pos[0] + rgt[0] * side * GAIT.lateral, 0, this.pos[2] + rgt[2] * side * GAIT.lateral);
        v3.copy(foot.next, foot.plant);
        v3.copy(foot.lastLift, foot.plant);
        foot.init = true;
      }

      let target;
      if (stance) {
        // Commit the landing on the swing->stance edge. Waiting for the swing
        // parameter to reach 1.0 never fires, because frame stepping jumps past it.
        if (!foot.planted) {
          foot.planted = true;
          v3.copy(foot.plant, foot.next);
          foot.plant[1] = 0;
        }
        target = foot.plant;          // frozen in world space => zero sliding
      } else {
        if (foot.planted) {
          foot.planted = false;
          v3.copy(foot.lastLift, foot.plant);
        }
        const t = clamp((fp - GAIT.duty) / (1 - GAIT.duty), 0, 1);
        // where the body will have reached by the time this foot lands
        const swingLeft = (1 - t) * (1 - GAIT.duty) * cycleDist;
        v3.set(foot.next,
          this.pos[0] + fwd[0] * (swingLeft + plantAhead) + rgt[0] * side * GAIT.lateral,
          0,
          this.pos[2] + fwd[2] * (swingLeft + plantAhead) + rgt[2] * side * GAIT.lateral);
        const e = t * t * (3 - 2 * t);
        target = v3.lerp(v3.create(), foot.lastLift, foot.next, e);
        target[1] = GAIT.lift * Math.sin(Math.PI * t) * gaitW;
      }

      // world -> skeleton space
      const local = v3.transformMat4(v3.create(), target, this.invModel);
      local[1] += 0.098;                                     // ankle sits above the sole
      const hipName = i === 0 ? 'hipL' : 'hipR';
      const hip = s.worldPos(hipName);
      const pole = v3.create(hip[0] + side * 0.16, hip[1] - 0.10, hip[2] + 0.85);
      twoBoneIK(s, hipName, i === 0 ? 'kneeL' : 'kneeR', i === 0 ? 'ankleL' : 'ankleR', local, pole);

      // roll the sole through heel-strike -> toe-off
      const ankleName = i === 0 ? 'ankleL' : 'ankleR';
      const roll = (fp < GAIT.duty)
        ? lerp(-0.16, 0.24, clamp(fp / GAIT.duty, 0, 1)) * gaitW
        : lerp(0.24, -0.16, clamp((fp - GAIT.duty) / (1 - GAIT.duty), 0, 1)) * gaitW;
      q4.fromEuler(s.localRot[s.id(ankleName)], roll, 0, 0);
    }
    s.updateWorld();
  }

  /* --------------- arms: flame arm by IK, free arm swings --------------- */
  _poseArms(dt) {
    const s = this.skel;
    const gaitW = smoothstep(0.05, 0.6, this.speed);
    const ph = this.phase * TAU;
    const L = this.flameSide === 'L';
    const flameSign = L ? 1 : -1;
    const fA = L ? ['clavL', 'shoulderL', 'elbowL', 'wristL'] : ['clavR', 'shoulderR', 'elbowR', 'wristR'];
    const oA = L ? ['clavR', 'shoulderR', 'elbowR', 'wristR'] : ['clavL', 'shoulderL', 'elbowL', 'wristL'];

    // The mesh binds in a 32 deg A-pose, so every arm pose starts by bringing
    // the limb down to roughly 8 deg — that is ARM_DOWN.
    const otherSign = L ? -1 : 1;          // +1 = the +x arm, -1 = the -x arm
    const swingPh = L ? ph : ph + Math.PI;
    q4.fromEuler(s.localRot[s.id(oA[1])],
      -0.30 * gaitW * Math.sin(swingPh) - 0.06,
      0, otherSign * (ARM_DOWN + 0.05 + 0.04 * gaitW));
    q4.fromEuler(s.localRot[s.id(oA[2])],
      -0.20 - 0.16 * gaitW * (0.5 + 0.5 * Math.sin(swingPh + 0.9)), 0, 0);
    s.updateWorld();

    // --- flame arm: IK the hand to where the flame should sit ---
    if (this.raise > 0.002) {
      // rest-ish target (arm down) blended toward the raised hold
      const down = v3.create(flameSign * 0.215, 0.905, 0.035);
      const up = v3.create(
        flameSign * 0.375,          // held out to the side so the flame reads from behind
        1.428 + 0.018 * Math.sin(this.time * 1.25),          // slow living drift
        0.330 + 0.014 * Math.sin(this.time * 0.93 + 1.1));
      const tgt = v3.lerp(v3.create(), down, up, smoothstep(0, 1, this.raise));
      // a little sympathetic motion from the walk
      tgt[1] += 0.012 * gaitW * Math.sin(ph * 2);
      const shoulder = s.worldPos(fA[1]);
      const pole = v3.create(shoulder[0] + flameSign * 0.75, shoulder[1] - 0.55, shoulder[2] + 0.18);
      twoBoneIK(s, fA[1], fA[2], fA[3], tgt, pole);
      // wrist cocks back so the palm cups the flame
      q4.fromEuler(s.localRot[s.id(fA[3])], -0.35 * this.raise, 0, flameSign * 0.22 * this.raise);
    } else {
      q4.fromEuler(s.localRot[s.id(fA[1])], -0.30 * gaitW * Math.sin(ph + Math.PI) - 0.06, 0,
        flameSign * (ARM_DOWN + 0.05 + 0.04 * gaitW));
      q4.fromEuler(s.localRot[s.id(fA[2])], -0.22, 0, 0);
    }
    s.updateWorld();
  }

  _collectOutputs() {
    const s = this.skel;
    const L = this.flameSide === 'L';
    const handName = L ? 'handL' : 'handR';
    // flame sits just beyond the cupped hand
    const hand = s.worldPos(handName);
    const wrist = s.worldPos(L ? 'wristL' : 'wristR');
    const dir = v3.normalize(v3.create(), v3.sub(v3.create(), hand, wrist));
    const localFlame = v3.addScaled(v3.create(), hand, dir, 0.075);
    localFlame[1] += 0.035;
    v3.transformMat4(this.flameWorld, localFlame, this.model);

    // leg capsules in WORLD space for the cloth to collide against
    const segs = [
      ['hipL', 'kneeL', 0.105], ['kneeL', 'ankleL', 0.088],
      ['hipR', 'kneeR', 0.105], ['kneeR', 'ankleR', 0.088],
      ['pelvis', 'spine1', 0.155],
    ];
    this.legColliders.length = 0;
    for (const [a, b, r] of segs) {
      this.legColliders.push({
        a: v3.transformMat4(v3.create(), s.worldPos(a), this.model),
        b: v3.transformMat4(v3.create(), s.worldPos(b), this.model),
        r,
      });
    }
  }
}
