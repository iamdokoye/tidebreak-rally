import { Quaternion, Vector3 } from 'three';
import { config, dimensions } from '../config';
import { approach, clamp, damp, lerp } from '../core/math';
import type { DriveInput } from '../input/types';
import type { CoralRun, GroundHit } from '../track/coralRun';
import type { Surface } from '../track/ribbon';
import { Boost } from './boost';

/** Everything the renderer interpolates between two physics steps. */
export interface Pose {
  position: Vector3;
  rotation: Quaternion;
  compression: number[];
  spin: number[];
  wheelAngle: number;
}

export interface Wheel {
  /** Suspension mount, in body space. */
  mount: Vector3;
  front: boolean;
  grounded: boolean;
  compression: number;
  contact: Vector3;
  normal: Vector3;
}

/** How one buggy differs from the standard tune: multipliers around 1. */
export interface Stats {
  speed: number;
  accel: number;
  handling: number;
  /** How hard it is to shove. */
  weight: number;
}

export const STANDARD: Stats = { speed: 1, accel: 1, handling: 1, weight: 1 };

/** What a hit is doing to the buggy. */
export const STUN = { none: 0, spin: 1, emp: 2 } as const;

const newPose = (): Pose => ({ position: new Vector3(), rotation: new Quaternion(), compression: [0, 0, 0, 0], spin: [0, 0, 0, 0], wheelAngle: 0 });

const copyPose = (to: Pose, from: Pose) => {
  to.position.copy(from.position);
  to.rotation.copy(from.rotation);
  for (let i = 0; i < 4; i++) {
    to.compression[i] = from.compression[i];
    to.spin[i] = from.spin[i];
  }
  to.wheelAngle = from.wheelAngle;
};

const UP = new Vector3(0, 1, 0);

const surfaceEffect = (surface: Surface): [speed: number, grip: number] => {
  const s = config.surfaces;
  switch (surface) {
    case 'deep': return [s.deepSpeed, s.deepGrip];
    case 'wet': return [s.wetSpeed, s.wetGrip];
    case 'water': return [s.waterSpeed, s.waterGrip];
    case 'metal': return [s.metalSpeed, s.metalGrip];
    default: return [1, 1];
  }
};

/**
 * Arcade buggy. The body is a real rigid body held up by four sprung wheel rays,
 * so it pitches, rolls and lands believably. Grip and steering are not simulated
 * tyres: sideways speed is bled off at a chosen rate and turn rate is steered
 * towards a chosen value, which keeps every handling change a single number.
 *
 * Body space: -Z forward, +X right, +Y up. Origin at the centre of mass.
 */
export class Vehicle {
  readonly previous = newPose();
  readonly current = newPose();
  readonly velocity = new Vector3();
  readonly angular = new Vector3();
  readonly wheels: Wheel[];
  readonly boost = new Boost();
  /** Where to draw it relative to where it is, while an online correction eases out. */
  readonly drawOffset = new Vector3();

  /** -1..1 after smoothing. */
  steer = 0;
  drifting = false;
  /** 0 full grip, 1 fully sliding. */
  driftAmount = 0;
  driftDirection = 0;
  /** The slide has built up, so straightening out now ends it. */
  private driftSet = false;
  forwardSpeed = 0;
  sideSpeed = 0;
  groundedWheels = 0;
  airTime = 0;
  lastAirTime = 0;
  /** Seconds left of an air trick. */
  trickLeft = 0;
  private trickDone = false;
  throttle = 0;
  braking = false;
  surface: Surface = 'packed';
  stun: number = STUN.none;
  stunLeft = 0;
  immuneLeft = 0;

  // Counters, so effects, sound and camera can react to one-off moments.
  resets = 0;
  landings = 0;
  landingSpeed = 0;
  hops = 0;
  tricks = 0;
  boosts = 0;
  bumps = 0;

  /** Seconds spent flipped or off the track; the buggy is put back at `config.reset.delay`. */
  lostTime = 0;
  /** Distance along the lap, and the last one driven on the road. */
  s = 0;
  safeS = 0;

  // Scratch vectors, so a step allocates nothing.
  private up = new Vector3();
  private forward = new Vector3();
  private right = new Vector3();
  private normal = new Vector3();
  private arm = new Vector3();
  private point = new Vector3();
  private pointVelocity = new Vector3();
  private a = new Vector3();
  private b = new Vector3();
  private inverse = new Quaternion();
  private spinQuat = new Quaternion();
  private hit: GroundHit = { height: 0, normal: new Vector3(), surface: 'packed' };
  private speedFactor = 1;
  private gripFactor = 1;

  constructor(private track: CoralRun, public stats: Stats = STANDARD) {
    const { wheelX, wheelZ } = dimensions;
    this.wheels = [[-wheelX, -wheelZ], [wheelX, -wheelZ], [-wheelX, wheelZ], [wheelX, wheelZ]].map(([x, z]) => ({
      mount: new Vector3(x, dimensions.mountY, z),
      front: z < 0,
      grounded: false,
      compression: 0,
      contact: new Vector3(),
      normal: new Vector3(0, 1, 0),
    }));
    this.reset(track.gridPose(0));
  }

  /** Angle between where the nose points and where the buggy travels. */
  get slipAngle() {
    return Math.hypot(this.forwardSpeed, this.sideSpeed) < 2 ? 0 : Math.atan2(this.sideSpeed, this.forwardSpeed);
  }

  get speed() {
    return Math.hypot(this.forwardSpeed, this.sideSpeed);
  }

  get rideHeight() {
    return dimensions.wheelRadius + config.suspension.restLength - dimensions.mountY;
  }

  reset(pose: { x: number; y?: number; z: number; heading: number }) {
    const sag = config.air.gravity / (4 * config.suspension.stiffness);
    const spot = this.track.locate(pose.x, pose.y ?? 1000, pose.z);
    this.track.ground(pose.x, (pose.y ?? 1000) + 0.5, pose.z, this.hit);
    this.current.position.set(pose.x, this.hit.height + this.rideHeight - sag, pose.z);
    this.current.rotation.setFromAxisAngle(UP, pose.heading);
    this.current.compression.fill(sag);
    this.current.wheelAngle = 0;
    this.velocity.set(0, 0, 0);
    this.angular.set(0, 0, 0);
    this.steer = this.driftAmount = this.driftDirection = 0;
    this.forwardSpeed = this.sideSpeed = this.airTime = this.lostTime = this.trickLeft = 0;
    this.drifting = this.driftSet = this.trickDone = false;
    this.stun = STUN.none;
    this.stunLeft = 0;
    this.boost.timeLeft = 0;
    this.drawOffset.set(0, 0, 0);
    this.s = this.safeS = spot.s;
    this.resets++;
    this.updateBasis();
    copyPose(this.previous, this.current); // no interpolated streak across the map
  }

  /** Back to the last place the buggy was on the road, so cutting across the sand gains nothing. */
  respawn() {
    this.reset(this.track.respawnPose(this.safeS));
    this.immuneLeft = config.race.immuneTime;
  }

  /** Returns whether it took effect. */
  takeHit(kind: number, seconds: number): boolean {
    if (this.immuneLeft > 0) return false;
    this.stun = kind;
    this.stunLeft = seconds;
    this.immuneLeft = seconds + config.race.immuneTime;
    this.boost.timeLeft = 0;
    this.endDrift();
    return true;
  }

  /** Stand still for a step, when an online player's controls have not arrived yet. */
  hold() {
    copyPose(this.previous, this.current);
  }

  step(raw: DriveInput, dt: number) {
    copyPose(this.previous, this.current);
    const stunned = this.stunLeft > 0;
    const input = stunned ? { ...raw, throttle: 0, steer: this.stun === STUN.spin ? 0 : raw.steer * 0.5, drift: false, boost: false, hop: false } : raw;
    this.stunLeft = Math.max(0, this.stunLeft - dt);
    if (this.stunLeft === 0) this.stun = STUN.none;
    this.immuneLeft = Math.max(0, this.immuneLeft - dt);

    this.throttle = input.throttle;
    const rate = input.steer === 0 ? config.steering.inputReturn : config.steering.inputRise;
    this.steer = approach(this.steer, input.steer, rate * dt);

    this.updateBasis();
    if (input.boost && this.boost.use()) this.boosts++;
    this.boost.step(dt);
    this.touchPads();
    this.updateDrift(input, dt);
    if (input.hop) this.hop();

    const wasFlying = this.airTime > 0.12;
    const falling = wasFlying ? -this.velocity.y : 0;
    this.suspend(dt);
    if (this.groundedWheels > 0 && wasFlying) this.land(falling);
    this.velocity.y -= config.air.gravity * dt;
    if (this.groundedWheels > 0) this.drive(input, dt);
    else this.fly(dt);
    if (stunned && this.stun === STUN.spin && this.groundedWheels > 0) this.velocity.multiplyScalar(Math.exp(-1.1 * dt));
    this.integrate(dt);
    this.collideBody();
    this.collideSolids();
    this.animateWheels(dt);
    this.recover(dt);
  }

  private updateBasis() {
    const q = this.current.rotation;
    this.up.set(0, 1, 0).applyQuaternion(q);
    this.forward.set(0, 0, -1).applyQuaternion(q);
    this.right.set(1, 0, 0).applyQuaternion(q);
  }

  /** World torque to change in angular velocity, using the body's box-like inertia. */
  private applyInverseInertia(v: Vector3): Vector3 {
    const { inertia } = dimensions;
    this.inverse.copy(this.current.rotation).invert();
    v.applyQuaternion(this.inverse);
    v.set(v.x / inertia.x, v.y / inertia.y, v.z / inertia.z);
    return v.applyQuaternion(this.current.rotation);
  }

  private velocityAt(arm: Vector3, out: Vector3) {
    return out.crossVectors(this.angular, arm).add(this.velocity);
  }

  private touchPads() {
    if (this.groundedWheels === 0 || this.stunLeft > 0) return;
    const p = this.current.position;
    for (const pad of this.track.pads) {
      if (Math.hypot(p.x - pad.x, p.z - pad.z) < 2.4 && Math.abs(p.y - pad.y) < 2) {
        if (!this.boost.active) this.boosts++;
        this.boost.pad();
      }
    }
  }

  private hop() {
    if (this.groundedWheels > 1) {
      this.velocity.y += config.hop.strength;
      this.hops++;
    } else if (this.airTime > 0.1 && this.trickLeft === 0 && !this.trickDone) {
      this.trickLeft = config.hop.trickTime;
    }
  }

  private land(falling: number) {
    this.landings++;
    this.landingSpeed = Math.max(0, falling);
    // Touching down mid-trick earns nothing.
    if (this.trickDone && this.up.y > 0.6) {
      this.boost.add(config.hop.trickReward);
      this.tricks++;
    }
    this.trickDone = false;
    this.trickLeft = 0;
  }

  private suspend(dt: number) {
    const { stiffness, damping, restLength, travel, bumpStop } = config.suspension;
    const { wheelRadius } = dimensions;
    const p = this.current.position;
    this.groundedWheels = 0;
    this.normal.set(0, 0, 0);
    this.speedFactor = this.gripFactor = 0;
    const push = this.b.set(0, 0, 0);
    const torque = this.a.set(0, 0, 0);

    for (const wheel of this.wheels) {
      const arm = this.arm.copy(wheel.mount).applyQuaternion(this.current.rotation);
      const mount = this.point.copy(p).add(arm);

      // Cast down the body's own axis. The ground is a height function, so walk
      // the ray to the surface with a few fixed-point steps.
      let distance = 0;
      let reachable = this.up.y > 0.25;
      for (let i = 0; i < 2 && reachable; i++) {
        this.track.ground(mount.x - this.up.x * distance, mount.y, mount.z - this.up.z * distance, this.hit);
        distance = clamp((mount.y - this.hit.height) / this.up.y, -0.5, 5);
        if (distance > restLength + wheelRadius + 0.6) break; // clearly in the air
      }
      const compression = restLength + wheelRadius - distance;
      reachable = reachable && compression > 0;
      wheel.grounded = reachable;
      wheel.compression = reachable ? Math.min(compression, restLength) : 0;
      if (!reachable) continue;

      this.groundedWheels++;
      const [speed, grip] = surfaceEffect(this.hit.surface);
      this.speedFactor += speed;
      this.gripFactor += grip;
      this.surface = this.hit.surface;
      wheel.normal.copy(this.hit.normal);
      wheel.contact.copy(mount).addScaledVector(this.up, -distance);
      this.normal.add(wheel.normal);

      const closing = -this.velocityAt(arm, this.pointVelocity).dot(wheel.normal);
      const overshoot = Math.max(0, compression - travel);
      const force = Math.max(0, stiffness * (compression + overshoot * bumpStop) + damping * closing);
      push.addScaledVector(wheel.normal, force);
      torque.add(arm.cross(this.pointVelocity.copy(wheel.normal).multiplyScalar(force)));
    }

    this.velocity.addScaledVector(push, dt);
    this.angular.addScaledVector(this.applyInverseInertia(torque), dt);
    if (this.groundedWheels > 0) {
      this.normal.normalize();
      this.speedFactor /= this.groundedWheels;
      this.gripFactor /= this.groundedWheels;
    }
  }

  private drive(input: DriveInput, dt: number) {
    const { engine, steering, grip, drift, suspension, boost } = config;
    const { stats } = this;
    const traction = Math.min(1, this.groundedWheels / 2);
    if (this.airTime > 0.15) this.lastAirTime = this.airTime;
    this.airTime = 0;

    // Forward and right, flattened onto the ground.
    const n = this.normal;
    const forward = this.a.copy(this.forward).addScaledVector(n, -this.forward.dot(n)).normalize();
    const right = this.b.crossVectors(forward, n);
    const startForward = this.velocity.dot(forward);
    const startSide = this.velocity.dot(right);
    let vf = startForward;
    let vs = startSide;

    // Engine, brake, reverse, coast. The brake wins, so it works with auto-accelerate.
    this.braking = false;
    const boosting = this.boost.active && input.brake === 0;
    const accel = engine.accel * stats.accel;
    // Boost pushes most of the way through soft ground.
    const ground = boosting ? lerp(this.speedFactor, 1, 0.6) : this.speedFactor;
    const topSpeed = engine.maxSpeed * stats.speed * ground * (boosting ? boost.speed : 1);
    if (input.brake > 0 && vf > 0.5) {
      this.braking = true;
      vf = Math.max(0, vf - engine.brake * input.brake * traction * dt);
    } else if (input.brake > 0) {
      vf = Math.max(Math.min(vf, -engine.reverseSpeed), vf - accel * input.brake * traction * dt);
    } else if (input.throttle > 0 || boosting) {
      const power = vf < 0 ? engine.brake : accel + (boosting ? boost.accel : 0);
      const headroom = vf < 0 ? 1 : Math.max(-1.2, 1 - (vf / topSpeed) ** 2);
      vf += power * headroom * (boosting ? 1 : input.throttle) * traction * dt;
    } else {
      vf = approach(vf, 0, engine.coastDrag * traction * dt);
    }

    // Grip: bleed off sideways speed, and hand some of it back as forward speed.
    const before = Math.hypot(vf, vs);
    vs *= Math.exp(-lerp(grip.lateral * this.gripFactor, drift.lateral, this.driftAmount) * traction * dt);
    const lost = before - Math.hypot(vf, vs);
    vf += Math.sign(vf) * lost * lerp(grip.speedKeep, drift.speedKeep, this.driftAmount);

    this.velocity.addScaledVector(forward, vf - startForward).addScaledVector(right, vs - startSide);
    this.forwardSpeed = vf;
    this.sideSpeed = vs;

    // Steering: positive steer is right, which is negative rotation about up.
    const speed01 = clamp(Math.abs(vf) / engine.maxSpeed, 0, 1);
    const normalYaw =
      this.steer * stats.handling * lerp(steering.yawLow, steering.yawHigh, speed01) * clamp(vf / steering.fullSteerSpeed, -1, 1);
    // In a drift the wheel sets the angle: steer in to swing wider, out to bring it back in line.
    const into = this.steer * this.driftDirection;
    let driftYaw = this.driftDirection * (drift.yawBase + into * (into > 0 ? drift.yawIn : drift.yawOut));
    const angle = Math.atan2(-vs * this.driftDirection, Math.max(vf, 0.1));
    if (driftYaw * this.driftDirection > 0) driftYaw *= clamp(1 - (angle - drift.maxAngle) / 0.25, 0, 1); // ease off before it spins
    const targetYaw = -lerp(normalYaw, driftYaw, this.driftAmount);
    const yaw = this.angular.dot(this.up);
    const sharpness = lerp(steering.sharpLow, steering.sharpHigh, speed01 * (1 - this.driftAmount)) * stats.handling;
    this.angular.addScaledVector(this.up, (targetYaw - yaw) * damp(sharpness * traction, dt));

    // Tyre forces act at ground level, below the centre of mass, so the body leans.
    const lean = suspension.bodyLean * dimensions.wheelRadius * 2;
    const tyreForce = this.point.set(0, 0, 0).addScaledVector(forward, vf - startForward).addScaledVector(right, vs - startSide);
    this.arm.copy(n).multiplyScalar(-lean).cross(tyreForce);
    this.angular.add(this.applyInverseInertia(this.arm));

    // Forgiveness: barely there at a normal lean, firm well before the buggy would tip over.
    const tilt = this.arm.crossVectors(this.up, n);
    const guard = Math.min(400, suspension.rollGuard * (tilt.length() / 0.15) ** 2);
    this.angular.addScaledVector(tilt, guard * dt);
  }

  /**
   * Hold drift and steer to slide. Steering sets the angle; steering back until
   * the buggy points where it is going ends the slide, and turning in again
   * starts another. Drifting fills the meter but never boosts by itself.
   */
  private updateDrift(input: DriveInput, dt: number) {
    const { drift } = config;
    const grounded = this.groundedWheels > 0;
    const angle = -this.slipAngle * this.driftDirection;
    if (!this.drifting) {
      if (input.drift && Math.abs(input.steer) > 0.2 && this.forwardSpeed > drift.minSpeed && grounded && this.driftAmount < 0.35) {
        this.drifting = true;
        this.driftSet = false;
        this.driftDirection = Math.sign(input.steer);
      }
    } else {
      if (angle > drift.cancelAngle * 1.8) this.driftSet = true;
      const straightened = this.driftSet && grounded && angle < drift.cancelAngle;
      if (!input.drift || straightened || this.forwardSpeed < drift.minSpeed * 0.7) this.endDrift();
    }
    if (this.drifting && grounded && this.driftSet) this.boost.fill(Math.abs(this.slipAngle) / drift.maxAngle, dt);
    this.driftAmount += ((this.drifting ? 1 : 0) - this.driftAmount) * damp(this.drifting ? drift.enterRate : drift.exitRate, dt);
    if (!this.drifting && this.driftAmount < 0.01) this.driftAmount = 0;
  }

  private endDrift() {
    this.drifting = this.driftSet = false;
  }

  private fly(dt: number) {
    const { air, boost } = config;
    this.airTime += dt;
    if (this.airTime > boost.airFree && this.lostTime === 0) this.boost.add(boost.airFill * dt);
    if (this.trickLeft > 0) {
      this.trickLeft = Math.max(0, this.trickLeft - dt);
      this.trickDone = this.trickLeft === 0;
    }
    this.forwardSpeed = this.velocity.dot(this.forward);
    this.sideSpeed = this.velocity.dot(this.right);
    this.braking = false;

    // Tip the nose along the flight path, then settle flat to the ground just before touching down.
    const speed = this.velocity.length();
    const targetUp = this.a.copy(UP);
    if (speed > 5) targetUp.addScaledVector(this.velocity, (-air.noseFollow * this.velocity.y) / (speed * speed)).normalize();
    const near = air.levelTime > 0 ? clamp(1 - this.timeToLanding() / air.levelTime, 0, 1) : 0;
    targetUp.lerp(this.hit.normal, near).normalize();

    const yaw = this.angular.dot(this.up);
    this.angular.addScaledVector(this.up, -yaw);
    this.angular.addScaledVector(this.b.crossVectors(this.up, targetUp), air.selfLevel * (1 + 3 * near) * dt);
    this.angular.multiplyScalar(Math.exp(-air.damping * (1 + 2 * near) * dt));
    this.angular.addScaledVector(this.up, yaw + (-this.steer * air.yawControl - yaw) * damp(3, dt));

    this.velocity.x += this.right.x * this.steer * air.push * dt;
    this.velocity.z += this.right.z * this.steer * air.push * dt;
  }

  /** Seconds until the wheels reach the ground below. Leaves that ground in `this.hit`. */
  private timeToLanding() {
    const { gravity } = config.air;
    const p = this.current.position;
    this.track.ground(p.x, p.y, p.z, this.hit);
    const drop = Math.max(0, p.y - this.hit.height - this.rideHeight);
    const vy = this.velocity.y;
    return (vy + Math.sqrt(vy * vy + 2 * gravity * drop)) / gravity;
  }

  private integrate(dt: number) {
    const { position, rotation } = this.current;
    position.addScaledVector(this.velocity, dt);
    const angle = this.angular.length() * dt;
    if (angle > 1e-7) {
      this.spinQuat.setFromAxisAngle(this.a.copy(this.angular).normalize(), angle);
      rotation.premultiply(this.spinQuat).normalize();
    }
    this.updateBasis();
  }

  /** Stop the shell itself sinking into the ground on hard or crooked landings. */
  private collideBody() {
    const { body } = dimensions;
    const p = this.current.position;
    if (this.airTime > 0 && p.y - this.hit.height > 3) return; // nowhere near the ground
    for (let i = 0; i < 8; i++) {
      if (i & 2 && this.up.y > 0.6) continue; // the roof only matters when tipped
      const arm = this.arm
        .set(i & 1 ? body.x : -body.x, i & 2 ? body.top : body.bottom, i & 4 ? body.z : -body.z)
        .applyQuaternion(this.current.rotation);
      const corner = this.point.copy(p).add(arm);
      this.track.ground(corner.x, corner.y, corner.z, this.hit);
      const depth = (this.hit.height - corner.y) * this.hit.normal.y;
      if (depth <= 0) continue;

      const n = this.hit.normal;
      p.addScaledVector(n, Math.min(depth * 0.6, 0.5));
      const closing = this.velocityAt(arm, this.pointVelocity).dot(n);
      if (closing >= 0) continue;
      const lever = this.a.crossVectors(arm, n);
      const turn = this.applyInverseInertia(this.b.copy(lever));
      const impulse = (-1.1 * closing) / (1 + lever.dot(turn));
      this.velocity.addScaledVector(n, impulse);
      this.angular.addScaledVector(turn, impulse);
    }
  }

  /** Bounce off palms, rocks and walls, treating the body as a circle at each end. */
  private collideSolids() {
    const p = this.current.position;
    for (const end of [-0.8, 0.8]) {
      this.track.collide(p.x + this.forward.x * end, p.z + this.forward.z * end, 0.95, p.y + dimensions.body.bottom, (nx, nz, depth) => {
        p.x += nx * depth;
        p.z += nz * depth;
        const into = this.velocity.x * nx + this.velocity.z * nz;
        if (into < 0) {
          if (into < -4) this.bumps++;
          this.velocity.x -= nx * into * 1.3;
          this.velocity.z -= nz * into * 1.3;
          // Hitting with the nose turns the nose away, so a wall never pins you.
          const twist = (this.forward.z * nx - this.forward.x * nz) * end;
          this.angular.y -= clamp(twist * into * 0.12, -2, 2);
        }
      });
    }
  }

  private animateWheels(dt: number) {
    const slide = clamp(this.slipAngle, -0.6, 0.6);
    this.current.wheelAngle = lerp(this.steer * 0.45, clamp(slide + this.steer * 0.25, -0.7, 0.7), this.driftAmount);
    this.wheels.forEach((wheel, i) => {
      this.current.compression[i] = lerp(this.current.compression[i], wheel.compression, damp(wheel.grounded ? 60 : 12, dt));
      const wheelspin = !wheel.front && this.throttle > 0 ? 6 * this.driftAmount : 0;
      this.current.spin[i] += ((this.forwardSpeed + wheelspin) / dimensions.wheelRadius) * dt;
    });
  }

  /** Put the buggy back if it is in deep water, or has been flipped or off the track for too long. */
  private recover(dt: number) {
    const p = this.current.position;
    const spot = this.track.locate(p.x, p.y - this.rideHeight + 0.4, p.z);
    this.s = spot.s;
    const flipped = this.up.y < 0.35;
    if (spot.onRoad && !flipped && this.groundedWheels > 1 && spot.shortcut < 0) this.safeS = spot.s;
    // Flying over a gap is fine; sitting at the bottom of one is not.
    const away = spot.beyond > config.reset.margin || (!spot.onRoad && spot.beyond < 0 && this.groundedWheels > 0);
    this.lostTime = flipped || away ? this.lostTime + dt : 0;

    const sunk = p.y < dimensions.waterLevel + 0.7 && this.track.terrain(p.x, p.z) < dimensions.waterLevel - config.reset.depth;
    if (sunk || this.lostTime >= config.reset.delay) this.respawn();
  }

  // ---- Network -----------------------------------------------------------

  /** The full state, so a predicted buggy can be rewound and replayed exactly. */
  save(): number[] {
    const { position: p, rotation: q, compression, spin, wheelAngle } = this.current;
    const v = this.velocity;
    const w = this.angular;
    return [
      p.x, p.y, p.z, q.x, q.y, q.z, q.w, v.x, v.y, v.z, w.x, w.y, w.z,
      this.steer, +this.drifting, this.driftAmount, this.driftDirection, +this.driftSet, this.forwardSpeed, this.sideSpeed,
      this.groundedWheels, this.airTime, this.trickLeft, +this.trickDone, this.boost.stored, this.boost.timeLeft,
      this.stun, this.stunLeft, this.immuneLeft, this.lostTime, this.s, this.safeS,
      this.resets, this.landings, this.landingSpeed, this.hops, this.tricks, this.boosts, this.bumps,
      this.throttle, +this.braking, wheelAngle, ...compression, ...spin, SURFACES.indexOf(this.surface),
    ];
  }

  load(n: number[]) {
    const c = this.current;
    c.position.fromArray(n, 0);
    c.rotation.fromArray(n, 3).normalize();
    this.velocity.fromArray(n, 7);
    this.angular.fromArray(n, 10);
    [
      this.steer, , this.driftAmount, this.driftDirection, , this.forwardSpeed, this.sideSpeed,
      this.groundedWheels, this.airTime, this.trickLeft, , this.boost.stored, this.boost.timeLeft,
      this.stun, this.stunLeft, this.immuneLeft, this.lostTime, this.s, this.safeS,
      this.resets, this.landings, this.landingSpeed, this.hops, this.tricks, this.boosts, this.bumps,
      this.throttle, , c.wheelAngle,
    ] = n.slice(13);
    this.drifting = n[14] === 1;
    this.driftSet = n[17] === 1;
    this.trickDone = n[23] === 1;
    this.braking = n[40] === 1;
    for (let i = 0; i < 4; i++) {
      c.compression[i] = n[42 + i];
      c.spin[i] = n[46 + i];
      this.wheels[i].grounded = this.groundedWheels > 0;
    }
    this.surface = SURFACES[n[50]] ?? 'packed';
    this.updateBasis();
  }

  /** For buggies driven by the network: wheel contacts follow the body so dust, tracks and shadows still work. */
  placeWheels() {
    this.updateBasis();
    this.wheels.forEach((wheel, i) => {
      wheel.contact.copy(wheel.mount);
      wheel.contact.y += this.current.compression[i] - config.suspension.restLength - dimensions.wheelRadius;
      wheel.contact.applyQuaternion(this.current.rotation).add(this.current.position);
      wheel.normal.copy(this.up);
      wheel.grounded = this.groundedWheels > 0;
    });
  }
}

const SURFACES: Surface[] = ['packed', 'deep', 'wet', 'metal', 'water'];

/** Push two buggies apart, the heavier one giving less. Returns how hard they met. */
export function collideVehicles(a: Vehicle, b: Vehicle): number {
  const pa = a.current.position;
  const pb = b.current.position;
  let dx = pa.x - pb.x;
  let dz = pa.z - pb.z;
  const dist = Math.hypot(dx, dz);
  const reach = 2.5;
  if (dist >= reach || dist < 1e-4 || Math.abs(pa.y - pb.y) > 1.6) return 0;
  dx /= dist;
  dz /= dist;
  const share = b.stats.weight / (a.stats.weight + b.stats.weight);
  const depth = (reach - dist) * 0.5;
  pa.x += dx * depth * share;
  pa.z += dz * depth * share;
  pb.x -= dx * depth * (1 - share);
  pb.z -= dz * depth * (1 - share);
  const closing = (a.velocity.x - b.velocity.x) * dx + (a.velocity.z - b.velocity.z) * dz;
  if (closing >= 0) return 0;
  const impulse = -closing * 1.35;
  a.velocity.x += dx * impulse * share;
  a.velocity.z += dz * impulse * share;
  b.velocity.x -= dx * impulse * (1 - share);
  b.velocity.z -= dz * impulse * (1 - share);
  return -closing;
}
