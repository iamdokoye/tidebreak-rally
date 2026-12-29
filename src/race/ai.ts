import { config } from '../config';
import { angleDelta, clamp, lerp } from '../core/math';
import { noInput, type DriveInput } from '../input/types';
import type { CoralRun } from '../track/coralRun';
import type { Thing } from './items';
import { skill, type Level } from './rules';
import type { Racer } from './race';

/** A computer driver: follows the road, brakes for corners, dodges, and uses items. */
export class AiDriver {
  private lane = 0;
  private mood: number;
  private itemWait = 0;
  private stuck = 0;
  private lastDodge = -1;
  private time = 0;

  constructor(private track: CoralRun, private racer: Racer, private random: () => number, private level: Level = 'medium') {
    this.mood = random() * 100;
  }

  read(things: Thing[], capsules: number[], dt: number, held = false): DriveInput {
    const { track, racer } = this;
    const { vehicle } = racer;
    const ability = skill(this.level);
    const m = track.main;
    const p = vehicle.current.position;
    const speed = Math.max(vehicle.speed, 1);
    const s = vehicle.s;
    this.time += dt;
    const input = noInput();

    // Lane: wander a little, go for a capsule when empty-handed, keep clear of trouble.
    const half = m.sample(m.half, s / m.step);
    let want = Math.sin(this.time * 0.23 + this.mood) * half * ability.wander;
    if (racer.item === 'none') {
      const next = track.capsuleSpots.findIndex((c, i) => capsules[i] === 0 && c.s > s + 4 && c.s < s + 75 && i % 4 === Math.floor(this.mood) % 4);
      if (next >= 0) want = (((next % 4) - 1.5) / 1.5) * half * 0.66;
    }
    const gap = m.gaps[0].from * m.step;
    if (s > gap - 130 && s < gap) want = this.lane >= 0 ? 3 : -3; // line up with a boost pad
    const right = { x: Math.cos(this.heading()), z: -Math.sin(this.heading()) };
    for (const t of things) {
      if ((t.kind !== 'mine' && t.kind !== 'decoy') || t.owner === racer.id) continue;
      const dx = t.x - p.x;
      const dz = t.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > 48 || dx * vehicle.velocity.x + dz * vehicle.velocity.z < 0) continue;
      const side = dx * right.x + dz * right.z;
      if (Math.abs(side) < 3.5) want = this.lane + (side > 0 ? -4.5 : 4.5);
    }
    want = clamp(want, -half + 2, half - 2);
    this.lane += clamp(want - this.lane, -6.5 * dt, 6.5 * dt);

    const target = track.poseAt(s + 6 + speed * 0.5, this.lane);
    const travel = speed > 3 && vehicle.forwardSpeed > 0 ? Math.atan2(-vehicle.velocity.x, -vehicle.velocity.z) : this.heading();
    const error = angleDelta(travel, Math.atan2(-(target.x - p.x), -(target.z - p.z)));
    input.steer = clamp(-error * 3.2, -1, 1);

    // Slow for the tightest bend in view, allowing for the distance left to brake.
    let limit = 140;
    for (let ahead = 4; ahead < 88; ahead += 4) {
      const bend = Math.abs(m.curvature[m.wrap(Math.round((s + ahead) / m.step))]);
      const surface = m.surface[m.wrap(Math.round((s + ahead) / m.step))];
      const corner = Math.min(140, ((surface === 'wet' ? 1.05 : 1.42) * ability.corners) / Math.max(bend, 0.001));
      limit = Math.min(limit, Math.sqrt(corner * corner + 2 * 20 * ahead));
    }
    if (speed > limit + 2.5) input.brake = 0.7;
    else input.throttle = speed > limit ? 0.2 : 1;

    // Corners charge the meter as a drift would; straights spend it.
    const bend = Math.abs(m.curvature[m.wrap(Math.round(s / m.step))]);
    if (bend > 0.018 && vehicle.groundedWheels > 0) vehicle.boost.add(ability.charge * dt);
    if (vehicle.boost.stored >= 1 && limit > config.engine.maxSpeed * 1.35 && Math.abs(error) < 0.12 && vehicle.groundedWheels > 2) input.boost = true;

    // Items: hold for a moment, then use. Better drivers dodge more often.
    if (racer.item !== 'none' && racer.itemDelay === 0) {
      this.itemWait -= dt;
      if (this.itemWait < 0) {
        input.item = true;
        this.itemWait = ability.itemWait * (0.25 + this.random() * 0.75);
      }
    }
    for (const t of things) {
      const close = Math.hypot(t.x - p.x, t.z - p.z);
      const danger =
        (t.kind === 'drone' && t.target === racer.id && t.state === 1 && t.clock > 0.42) ||
        (t.kind === 'emp' && t.owner !== racer.id && t.state === 1 && close - t.reach < 11 && close - t.reach > 3);
      if (danger && this.lastDodge !== t.id) {
        this.lastDodge = t.id;
        input.hop = this.random() < ability.dodge;
      }
    }

    this.stuck = speed < 2.5 && !held ? this.stuck + dt : 0;
    if (this.stuck > 2.5) {
      this.stuck = 0;
      vehicle.respawn();
    }
    return input;
  }

  /** Gentle help for whoever is far from the leading human, in either direction. */
  pace(leaderProgress: number) {
    const behind = clamp((leaderProgress - this.racer.progress) / 160, -1, 1);
    const { pace, catchUp } = skill(this.level);
    return pace * (1 + behind * catchUp) * lerp(0.975, 1.02, (this.mood % 10) / 10);
  }

  private heading() {
    const q = this.racer.vehicle.current.rotation;
    return Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.x * q.x + q.y * q.y));
  }
}
