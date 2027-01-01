import { Quaternion, Vector3 } from 'three';
import { config, dimensions } from '../config';
import { approach, clamp, damp, lerp } from '../core/math';
import type { DriveInput } from '../input/types';
import type { Track, GroundHit } from '../track/track';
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
  /** Side grip when not drifting: how soon the tyres stop a slip, how hard they corner before they give, and the speed kept in a bend. */
  grip: number;
  /** How fast drifting fills the tank. */
  charge: number;
  /** How good it is in a drift: a wider angle, a tighter line, and more speed kept on the way out. */
  slide: number;
  /** How long a full tank lasts. */
  tank: number;
  /** Extra top speed while boosting. */
  thrust: number;
  /** Tank gained in the air, and on landing a real jump, 0 for none. */
  air: number;
  land: number;
  hop: number;
  /** Shove given to others, and tank gained from it, 0 for none. */
  ram: number;
  ramCharge: number;
  /** Share of the speed lost on sand and water that it keeps, 0 to 1. */
  rough: number;
  /** The same for grip lost on wet and soft ground. */
  wet: number;
}

export const STANDARD: Stats = {
  speed: 1, accel: 1, handling: 1, weight: 1, grip: 1, charge: 1, slide: 1, tank: 1, thrust: 1,
  air: 1, land: 0, hop: 1, ram: 1, ramCharge: 0, rough: 0, wet: 0,
};

/** How far below the All-Rounder a car is: 0 level with it or better, 1 at the bottom of the bar (see `SCALE` in `race/roster.ts`). */
const lack = (value: number, low: number) => clamp((1 - value) / (1 - low), 0, 1);

/** What a hit is doing to the buggy. */
export const STUN = { none: 0, spin: 1, emp: 2, launch: 3, shove: 4 } as const;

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
    case 'flood': return [s.floodSpeed, s.waterGrip];
    case 'lava': return [s.lavaSpeed, s.waterGrip];
    case 'asphalt': return [s.asphaltSpeed, s.asphaltGrip];
    case 'metal': return [s.metalSpeed, s.metalGrip];
    case 'ice': return [s.iceSpeed, s.iceGrip];
    default: return [1, 1];
  }
};

/**
 * Arcade buggy. The body is a real rigid body held up by four sprung wheel rays,
 * so it pitches, rolls and lands believably. Grip and steering are not simulated
 * tyres while they roll: turn rate is steered towards a chosen value. In a slide
 * the tyres push with a limited force and the body swings with its own inertia,
 * so speed, weight and braking all change the line.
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
  /** Which way the slide is turning: 1 right, -1 left. */
  private side = 1;
  /** 0 full grip, 1 fully sliding. */
  driftAmount = 0;
  forwardSpeed = 0;
  sideSpeed = 0;
  /** What engine, boost and brakes are doing to the speed now (m/s2). It builds up and dies away, never jumps. */
  pull = 0;
  groundedWheels = 0;
  airTime = 0;
  lastAirTime = 0;
  /** In the air because of the hop button. */
  hopped = false;
  throttle = 0;
  braking = false;
  surface: Surface = 'packed';
  stun: number = STUN.none;
  stunLeft = 0;
  immuneLeft = 0;

  // Counters, so effects, sound and camera can react to one-off moments.
  resets = 0;
  landings = 0;
  /** Seconds until a hit earns boost again. Only whoever runs the race settles hits, so it is never sent. */
  private hitRest = 0;
  landingSpeed = 0;
  hops = 0;
  boosts = 0;
  bumps = 0;
  /** Knocks over whatever it is touching. Set by the race. */
  smash: ((vehicle: Vehicle) => void) | null = null;

  /** Seconds spent flipped or off the track; the buggy is put back at `config.reset.delay`. */
  lostTime = 0;
  /** Distance along the lap, and the last one driven on the road. */
  s = 0;
  safeS = 0;

  // Scratch vectors, so a step allocates nothing.
  private up = new Vector3();
  readonly forward = new Vector3();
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

  constructor(readonly track: Track, public stats: Stats = STANDARD) {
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

  /** How hard the tyres are working to turn it, 0 to 1. */
  get cornering() {
    return this.groundedWheels > 1 ? clamp(Math.abs(this.angular.y * this.forwardSpeed) / 52, 0, 1) : 0;
  }

  get speed() {
    return Math.hypot(this.forwardSpeed, this.sideSpeed);
  }

  /** Hops float a little. */
  private get gravity() {
    return config.air.gravity * (this.hopped ? config.hop.gravity : 1);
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
    this.steer = this.driftAmount = 0;
    this.forwardSpeed = this.sideSpeed = this.airTime = this.lostTime = 0;
    this.drifting = this.hopped = false;
    this.stun = STUN.none;
    this.stunLeft = this.pull = 0;
    this.boost.cut();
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

  /** `push` is the change in speed; heavier buggies move less. Returns whether it took effect. */
  takeHit(kind: number, seconds: number, push?: { x: number; y: number; z: number }): boolean {
    if (this.immuneLeft > 0) return false;
    if (push) this.velocity.addScaledVector(this.a.set(push.x, push.y, push.z), 1 / this.stats.weight);
    this.stun = kind;
    // Heavy cars shake a hit off sooner.
    seconds *= this.stats.weight ** -0.4;
    this.stunLeft = seconds;
    this.immuneLeft = seconds + config.race.immuneTime;
    this.boost.cut();
    this.drifting = false;
    return true;
  }

  /** Stand still for a step, when an online player's controls have not arrived yet. */
  hold() {
    copyPose(this.previous, this.current);
  }

  step(raw: DriveInput, dt: number) {
    copyPose(this.previous, this.current);
    const stunned = this.stunLeft > 0;
    const input = stunned ? { ...raw, throttle: 0, steer: this.stun === STUN.emp ? raw.steer * 0.5 : 0, drift: false, boost: false, hop: false } : raw;
    this.stunLeft = Math.max(0, this.stunLeft - dt);
    if (this.stunLeft === 0) this.stun = STUN.none;
    this.immuneLeft = Math.max(0, this.immuneLeft - dt);
    this.hitRest = Math.max(0, this.hitRest - dt);

    this.throttle = input.throttle;
    // In a slide the wheel moves more smoothly, so a tap only trims it.
    const easing = input.steer * this.steer >= 0 && Math.abs(input.steer) < Math.abs(this.steer);
    const rate = lerp(input.steer === 0 ? config.steering.inputReturn : config.steering.inputRise, easing ? config.drift.wheelReturn : config.drift.wheelRate, this.driftAmount);
    this.steer = approach(this.steer, input.steer, rate * dt);

    this.updateBasis();
    if (this.boost.step(input.boost, dt, this.stats.tank)) this.boosts++;
    this.touchPads();
    this.updateDrift(input, dt);
    if (input.hop) this.hop();

    const wasFlying = this.airTime > 0.12;
    const falling = wasFlying ? -this.velocity.y : 0;
    this.suspend(dt);
    if (this.groundedWheels > 0 && wasFlying) this.land(falling);
    this.velocity.y -= this.gravity * dt;
    if (this.groundedWheels > 0) this.drive(input, dt);
    else this.fly(dt);
    if (this.tumbling && this.stun !== STUN.shove && this.groundedWheels > 0) this.velocity.multiplyScalar(Math.exp(-1.1 * dt));
    this.integrate(dt);
    this.collideBody();
    // First, so that what gives way never stops the car.
    this.smash?.(this);
    this.collideSolids();
    this.animateWheels(dt);
    this.recover(dt);
  }

  /** Knocked about, so the tyres have little hold. */
  private get tumbling() {
    return this.stunLeft > 0 && this.stun !== STUN.emp;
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

  /** Thrown back up off another car's roof. It locks on to nobody: the next one takes another hop. */
  bounce(up: number) {
    this.velocity.y = up;
    this.hopped = false;
    this.hops++;
  }

  private hop() {
    if (this.groundedWheels > 1) {
      this.velocity.y += config.hop.strength * this.stats.hop;
      this.hopped = true;
      this.hops++;
    }
  }

  /** Rests between hits, so grinding along someone is no way to fill up. */
  earnFromHit() {
    if (this.hitRest > 0) return;
    this.hitRest = 1.5;
    this.boost.add(this.stats.ramCharge);
  }

  private land(falling: number) {
    this.landings++;
    this.landingSpeed = Math.max(0, falling);
    this.hopped = false;
    // Only a drop bigger than its own hop counts, so hopping on the spot earns nothing extra.
    if (falling > config.hop.strength * this.stats.hop * 1.1) this.boost.add(this.stats.land);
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
      this.speedFactor += lerp(speed, Math.max(speed, 1), this.stats.rough);
      this.gripFactor += lerp(grip, Math.max(grip, 1), this.stats.wet);
      this.surface = this.hit.surface;
      if (this.surface === 'lava') this.boost.add((-config.boost.lavaDrain * dt) / 4);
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

  private get slow() {
    return lack(this.stats.accel, 0.5);
  }
  /** Short of grip: 0 not at all, 1 as much as any car. */
  get loose() {
    return lack(this.stats.handling * this.stats.grip ** 0.5, 0.5);
  }
  private get clumsy() {
    return lack(this.stats.slide * this.stats.charge ** 0.3, 0.72);
  }

  /** The widest angle this car slides at, wheel hard over. */
  get slideAngle() {
    return config.drift.angle * Math.sqrt(this.stats.slide);
  }

  /** The most this car's tyres push sideways in a drift with the wheel centred; turning it adds `drift.line`. */
  get slideHold() {
    return config.drift.hold * Math.sqrt(this.stats.slide) * (1 - config.weak.slide * this.clumsy);
  }

  private drive(input: DriveInput, dt: number) {
    const { engine, steering, grip, drift, suspension, boost, weak } = config;
    const { stats, slow, loose, clumsy } = this;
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
    const thrust = input.brake > 0 ? 0 : this.boost.power;
    const accel = engine.accel * stats.accel;
    // Boost pushes most of the way through soft ground.
    const ground = lerp(this.speedFactor, 1, 0.6 * thrust);
    const topSpeed = engine.maxSpeed * stats.speed * ground * lerp(1, 1 + (boost.speed - 1) * stats.thrust, thrust);
    const gas = Math.max(input.throttle, thrust);
    this.braking = input.brake > 0 && vf > 0.5;
    // How much push is left this close to top speed. A weak engine runs out of it long before.
    const share = vf / topSpeed;
    const room = share < 0 || share > 1 ? 1 - share ** 2 : (1 - share) * (1 + share * (1 - weak.pull * slow * (1 - thrust)));
    let want = -Math.sign(vf) * engine.coastDrag;
    if (this.braking) want = -engine.brake * input.brake;
    else if (input.brake > 0) want = -accel * input.brake * clamp((vf + engine.reverseSpeed) / 4, 0, 1);
    else if (gas > 0) want = vf < 0 ? engine.brake * gas : (accel + boost.accel * thrust) * gas * Math.max(-1.2, room);
    this.pull = approach(this.pull, want, engine.response * dt);
    const rolled = vf + this.pull * traction * dt;
    // Slowing down ends at a standstill, not in the other direction.
    const stops = vf * rolled < 0 && (this.braking || (gas === 0 && input.brake === 0));
    vf = stops ? 0 : rolled;
    if (stops) this.pull = 0;

    // Tyres. Rolling, they stop sideways speed at once, up to a limit. Sliding, their push levels off, so a
    // faster or longer slide needs more road: that is the weight of the car.
    const before = Math.hypot(vf, vs);
    const hold = this.tumbling ? config.hits.slide : 1;
    const bite = lerp(1, this.gripFactor, 0.6);
    const most = grip.limit * stats.grip ** 0.7 * bite * (1 - weak.hold * loose);
    const rolling = Math.min(grip.lateral * stats.grip * this.gripFactor * Math.abs(vs), most);
    const sliding = this.slideHold * (1 - drift.line * this.steer * Math.sign(vs)) * bite * Math.tanh(Math.atan2(Math.abs(vs), Math.abs(vf)) / drift.peak);
    vs -= Math.sign(vs) * Math.min(Math.abs(vs), lerp(rolling, sliding, this.driftAmount) * hold * traction * dt);
    const lost = before - Math.hypot(vf, vs);
    vf += Math.sign(vf) * Math.max(0, lost) * lerp(Math.max(0, 1 - (1 - grip.speedKeep) / stats.grip ** 0.7), Math.max(-0.2, 1 - (1 - drift.speedKeep) / stats.slide ** 2 - weak.scrub * clumsy), this.driftAmount);

    this.velocity.addScaledVector(forward, vf - startForward).addScaledVector(right, vs - startSide);
    this.forwardSpeed = vf;
    this.sideSpeed = vs;

    // Steering: positive steer is right, which is negative rotation about up.
    const speed01 = clamp(Math.abs(vf) / engine.maxSpeed, 0, 1);
    const yaw = this.angular.dot(this.up);
    // The nose turns no faster than the tyres can bend the path, so too much speed runs wide instead of spinning the car on the spot.
    const canTurn = (most * hold * steering.pastLimit) / Math.max(Math.abs(vf), 1);
    const targetYaw = clamp(-this.steer * stats.handling * lerp(steering.yawLow, steering.yawHigh, speed01) * clamp(vf / steering.fullSteerSpeed, -1, 1), -canTurn, canTurn);
    // Slippery ground makes every car loose already.
    const late = loose * Math.min(1, this.gripFactor);
    const sharpness = lerp(steering.sharpLow, steering.sharpHigh, speed01) * Math.sqrt(stats.handling) / stats.weight ** 0.15 * (1 - weak.turnIn * late) * (Math.abs(targetYaw) < Math.abs(yaw) ? 1 - weak.swingOn * late : 1);
    const rollingTurn = (targetYaw - yaw) * damp(sharpness * traction, dt);
    const slidingTurn = this.driftAmount > 0 ? this.swing(vf, vs, (vf * (vs - startSide) - vs * (vf - startForward)) / dt, yaw, traction) * dt : 0;
    this.angular.addScaledVector(this.up, lerp(rollingTurn, slidingTurn, this.driftAmount));
    // Turn about the front axle: the nose holds the line and the tail steps out.
    this.velocity.addScaledVector(right, slidingTurn * this.driftAmount * dimensions.wheelZ * drift.pivot);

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
   * The angle the wheel asks for, to the right of travel. Centred, the slide holds a steady angle and line. Steering into
   * it makes it wider and tightens the line; steering out of it straightens the car, and hard over carries it to the other side.
   */
  private slideWanted() {
    const { rest, out } = config.drift;
    const into = this.steer * this.side;
    const share = into >= 0 ? lerp(rest, 1, into) : into > -out ? rest * (1 + into / out) : (into + out) / (1 - out);
    return share * this.side * this.slideAngle;
  }

  /**
   * How hard the body is turned in a slide (rad/s2). `slideWanted` asks for an angle to the direction of
   * travel; the body has to be swung there, so it lags a little, and passes through straight on its way
   * from one side to the other without the slide ending.
   * `across` is the sideways push, times speed, that is bending the path. Angles are positive to the right.
   */
  private swing(vf: number, vs: number, across: number, yaw: number, traction: number) {
    const { drift, weak } = config;
    const { stats, clumsy } = this;
    const speed2 = Math.max(vf * vf + vs * vs, 9);
    const angle = Math.atan2(-vs, Math.max(vf, 0.1));
    const swinging = -yaw - across / speed2; // how fast that angle is growing
    let want: number;
    if (this.drifting) {
      want = this.slideWanted();
      // Braking or lifting off puts weight on the nose and the tail steps out; power plants it.
      const [a, b, c, e] = this.wheels.map((w) => w.compression);
      const nose = (a + b - c - e) / Math.max(a + b + c + e, 0.2);
      want += drift.transfer * (nose > 0 ? nose : nose * 0.3) * clamp(angle / 0.2, -1, 1);
      // Uneven, but the same every time at the same place, so an online guest and host agree on it.
      want += weak.wander * clumsy * (Math.sin(this.s * 0.13) + Math.sin(this.s * 0.31)) * 0.5;
      want = clamp(want, -1.05, 1.05);
    } else want = angle * (1 - drift.straighten);
    // A heavy car is slower to swing and harder to stop; one made for sliding swings readily.
    const nimble = (Math.sqrt(stats.handling) * stats.slide) / stats.weight ** 0.35;
    const eager = drift.swing * nimble * (this.drifting ? 1 : drift.catch);
    const most = drift.swingForce * nimble * (this.drifting ? 1 : drift.catch ** 2);
    return -clamp(eager * eager * (want - angle) - 2 * drift.settle * (1 - weak.settle * clumsy) * eager * swinging, -most, most) * traction;
  }

  /**
   * Hold drift and steer to slide. The slide lasts for as long as drift is held, wheel centred or not: steering
   * tightens it, widens it or carries it over to the other side, so it can flow from one bend into the next. It
   * ends when drift is let go, or when the car has been steered straight and the wheel is centred. Drifting fills the meter but never boosts by itself.
   */
  private updateDrift(input: DriveInput, dt: number) {
    const { drift } = config;
    const grounded = this.groundedWheels > 0;
    const angle = Math.abs(this.slipAngle);
    if (!this.drifting) {
      this.drifting = input.drift && Math.abs(input.steer) > 0.2 && this.forwardSpeed > drift.minSpeed && grounded;
      if (this.drifting) this.side = Math.sign(input.steer);
    } else {
      // Past straight and still steering that way: the slide now belongs to the other side.
      if (-this.slipAngle * this.side < -0.03 && this.steer * this.side < 0) this.side = -this.side;
      const straight = grounded && Math.abs(input.steer) < 0.1 && angle < drift.cancelAngle;
      if (!input.drift || straight || this.forwardSpeed < drift.minSpeed * 0.7) this.drifting = false;
    }
    if (this.drifting && grounded) this.boost.fill(angle / this.slideAngle, dt * this.stats.charge * (1 - config.weak.fill * this.clumsy) * this.driftAmount);
    this.driftAmount += ((this.drifting ? 1 : 0) - this.driftAmount) * damp(this.drifting ? drift.enterRate : drift.exitRate, dt);
    if (!this.drifting && this.driftAmount < 0.01) this.driftAmount = 0;
  }

  private fly(dt: number) {
    const { air, boost } = config;
    this.airTime += dt;
    this.pull = 0;
    // Hopping on the flat must not be a way to fill the tank.
    const free = boost.airFree + (this.hopped ? config.hop.airFree * this.stats.hop ** 2 : 0);
    if (this.airTime > free && this.lostTime === 0 && this.stunLeft === 0) this.boost.add(boost.airFill * this.stats.air * dt);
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
    this.angular.addScaledVector(this.up, yaw + (-this.steer * (this.hopped ? config.hop.turn : air.yawControl) - yaw) * damp(this.hopped ? 8 : 3, dt));

    // A hop keeps following the corner, so dodging does not throw the buggy off the road.
    if (this.hopped) this.velocity.applyAxisAngle(UP, -this.steer * config.hop.turn * dt);
    this.velocity.x += this.right.x * this.steer * air.push * dt;
    this.velocity.z += this.right.z * this.steer * air.push * dt;
  }

  /** Seconds until the wheels reach the ground below. Leaves that ground in `this.hit`. */
  private timeToLanding() {
    const { gravity } = this;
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
          this.velocity.x -= nx * into * 1.12;
          this.velocity.z -= nz * into * 1.12;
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
    // Wedged between things beside the road: pushing, and going nowhere.
    const wedged = spot.beyond > 0 && Math.abs(this.pull) > 7 && this.airTime < 0.5 && this.velocity.length() < 1.5;
    this.lostTime = flipped || away || wedged ? this.lostTime + dt : 0;

    const sunk = p.y < dimensions.waterLevel + 0.7 && this.track.terrain(p.x, p.z) < dimensions.waterLevel - config.reset.depth;
    const molten = p.y - this.rideHeight < this.track.lakeAt(p.x, p.z) + 0.1;
    if (sunk || molten || this.lostTime >= config.reset.delay) this.respawn();
  }

  // ---- Network -----------------------------------------------------------

  /** The full state, so a predicted buggy can be rewound and replayed exactly. */
  save(): number[] {
    const { position: p, rotation: q, compression, spin, wheelAngle } = this.current;
    const v = this.velocity;
    const w = this.angular;
    return [
      p.x, p.y, p.z, q.x, q.y, q.z, q.w, v.x, v.y, v.z, w.x, w.y, w.z,
      this.steer, this.drifting ? this.side : 0, this.driftAmount, this.forwardSpeed, this.sideSpeed,
      this.groundedWheels, this.airTime, +this.hopped, this.boost.stored, this.boost.padLeft,
      this.stun, this.stunLeft, this.immuneLeft, this.lostTime, this.s, this.safeS,
      this.resets, this.landings, this.landingSpeed, this.hops, this.boosts, this.bumps,
      this.throttle, +this.braking, wheelAngle, ...compression, ...spin, SURFACES.indexOf(this.surface),
      this.boost.ramp, +this.boost.burning, this.pull,
    ];
  }

  load(n: number[]) {
    const c = this.current;
    c.position.fromArray(n, 0);
    c.rotation.fromArray(n, 3).normalize();
    this.velocity.fromArray(n, 7);
    this.angular.fromArray(n, 10);
    [
      this.steer, , this.driftAmount, this.forwardSpeed, this.sideSpeed,
      this.groundedWheels, this.airTime, , this.boost.stored, this.boost.padLeft,
      this.stun, this.stunLeft, this.immuneLeft, this.lostTime, this.s, this.safeS,
      this.resets, this.landings, this.landingSpeed, this.hops, this.boosts, this.bumps,
      this.throttle, , c.wheelAngle,
    ] = n.slice(13);
    this.drifting = n[14] !== 0;
    this.side = n[14] || 1;
    this.hopped = n[20] === 1;
    this.braking = n[36] === 1;
    for (let i = 0; i < 4; i++) {
      c.compression[i] = n[38 + i];
      c.spin[i] = n[42 + i];
      this.wheels[i].grounded = this.groundedWheels > 0;
    }
    this.surface = SURFACES[n[46]] ?? 'packed';
    this.boost.ramp = n[47];
    this.boost.burning = n[48] === 1;
    this.pull = n[49];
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

const SURFACES: Surface[] = ['packed', 'deep', 'wet', 'metal', 'water', 'asphalt', 'flood', 'lava', 'ice'];

/** Push two buggies apart. The lighter one is thrown further and loses speed. Returns how hard they met. */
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
  // More than their real share, so weight tells.
  const [ma, mb] = [a.stats.weight ** 1.6, b.stats.weight ** 1.6];
  const share = mb / (ma + mb);
  const depth = (reach - dist) * 0.5;
  pa.x += dx * depth * share;
  pa.z += dz * depth * share;
  pb.x -= dx * depth * (1 - share);
  pb.z -= dz * depth * (1 - share);
  const closing = (a.velocity.x - b.velocity.x) * dx + (a.velocity.z - b.velocity.z) * dz;
  if (closing >= 0) return 0;
  const impulse = -closing * 1.15;
  // Boosting into someone sends them flying and barely slows you.
  const { ram } = config.hits;
  const aRams = a.boost.active && !b.boost.active;
  const bRams = b.boost.active && !a.boost.active;
  const forA = share * (bRams ? ram : aRams ? 1 / ram : 1) * b.stats.ram;
  const forB = (1 - share) * (aRams ? ram : bRams ? 1 / ram : 1) * a.stats.ram;
  if (-closing > 3) for (const v of [a, b]) v.earnFromHit();
  // The lighter car is knocked out of its stride: the bigger the difference and the harder the hit, the more so.
  const slowed = config.weak.crash * Math.min(1, -closing / 8);
  for (const [v, other] of [[a, b], [b, a]]) {
    const outweighed = clamp(other.stats.weight / v.stats.weight - 1, 0, 1);
    const keep = 1 - slowed * outweighed * (v.boost.active ? 0.5 : 1);
    v.velocity.x *= keep;
    v.velocity.z *= keep;
  }
  a.velocity.x += dx * impulse * forA;
  a.velocity.z += dz * impulse * forA;
  b.velocity.x -= dx * impulse * forB;
  b.velocity.z -= dz * impulse * forB;
  return -closing;
}
