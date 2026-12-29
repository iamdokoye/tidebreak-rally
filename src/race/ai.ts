import { config } from '../config';
import { angleDelta, clamp, lerp } from '../core/math';
import { noInput, type DriveInput } from '../input/types';
import type { Track } from '../track/track';
import type { Item, Thing } from './items';
import { skill, type Level } from './rules';
import type { Racer } from './race';

/** A computer driver: follows the road, brakes for corners, dodges, and uses items. */
export class AiDriver {
  private lane = 0;
  private mood: number;
  private itemWait = 0;
  private stuck = 0;
  private lastDodge = -1;
  /** The last threat noticed, and whether to answer it. */
  private threat = { id: -1, answer: false };
  private time = 0;

  constructor(private track: Track, private racer: Racer, private random: () => number, private level: Level = 'medium',
    private rivals: Racer[] = [], private friends: (a: number, b: number) => boolean = () => false) {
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
    if (racer.items.length < 2) {
      const next = track.capsuleSpots.findIndex((c, i) => capsules[i] === 0 && c.s > s + 4 && c.s < s + 75 && i % 4 === Math.floor(this.mood) % 4);
      if (next >= 0) want = (((next % 4) - 1.5) / 1.5) * half * 0.66;
    }
    const gap = m.gaps[0].from * m.step;
    if (s > gap - 130 && s < gap) want = this.lane >= 0 ? 3 : -3; // line up with a boost pad
    const right = { x: Math.cos(this.heading()), z: -Math.sin(this.heading()) };
    // Heavy cars go looking for contact.
    if (vehicle.stats.ramCharge > 0) {
      for (const r of this.rivals) {
        if (r === racer || this.friends(r.id, racer.id)) continue;
        const to = r.vehicle.current.position;
        const [dx, dz] = [to.x - p.x, to.z - p.z];
        const ahead = dx * right.z - dz * right.x;
        if (ahead > -2 && Math.hypot(dx, dz) < 14) want = this.lane + (dx * right.x + dz * right.z);
      }
    }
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

    const { stats } = vehicle;
    const cornering = lerp(1, stats.handling * stats.grip, 0.35);
    // Slow for the tightest bend in view, allowing for the distance left to brake.
    let limit = 140;
    for (let ahead = 4; ahead < 88; ahead += 4) {
      const bend = Math.abs(m.curvature[m.wrap(Math.round((s + ahead) / m.step))]);
      const surface = m.surface[m.wrap(Math.round((s + ahead) / m.step))];
      const hold = surface === 'wet' ? lerp(1.05, 1.42, stats.wet) : surface === 'asphalt' ? 1.52 : 1.42;
      const corner = Math.min(140, (hold * ability.corners * cornering) / Math.max(bend, 0.001));
      limit = Math.min(limit, Math.sqrt(corner * corner + 2 * 20 * ahead));
    }
    if (speed > limit + 2.5) input.brake = 0.7;
    else input.throttle = speed > limit ? 0.2 : 1;

    // Corners charge the meter as a drift would; straights spend it.
    const bend = Math.abs(m.curvature[m.wrap(Math.round(s / m.step))]);
    if (bend > 0.018 && vehicle.groundedWheels > 0) vehicle.boost.add(ability.charge * stats.charge * dt);
    // It keeps burning until the tank is empty or a corner comes up.
    const { burning, stored } = vehicle.boost;
    input.boost = (burning || (stored >= 1 && Math.abs(error) < 0.12 && vehicle.groundedWheels > 2)) && limit > config.engine.maxSpeed * (burning ? 1.2 : 1.35);

    // Items: hold for a moment, then use. Better drivers dodge more often.
    if (racer.items.length > 0) this.useItems(input, things, ability, dt);
    for (const t of things) {
      const close = Math.hypot(t.x - p.x, t.z - p.z);
      const danger =
        (t.kind === 'drone' && t.target === racer.id && t.state === 1 && t.clock > 0.42) ||
        (t.kind === 'disc' && this.incoming(t, 0.3)) ||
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

  /** A disc that will be here within `seconds`. */
  private incoming(t: Thing, seconds: number) {
    const { racer } = this;
    if (t.owner === racer.id || this.friends(t.owner, racer.id)) return false;
    const { position: p } = racer.vehicle.current;
    const v = racer.vehicle.velocity;
    const x = p.x - t.x;
    const z = p.z - t.z;
    const d = Math.hypot(x, z) || 1;
    const closing = ((t.vx - v.x) * x + (t.vz - v.z) * z) / d;
    return closing > 0 && d / closing < seconds;
  }

  /** Shoot down what is coming if there is time, otherwise wait for a good shot. */
  private useItems(input: DriveInput, things: Thing[], ability: ReturnType<typeof skill>, dt: number) {
    const { racer } = this;
    const { items } = racer;
    this.itemWait -= dt;
    if (racer.itemDelay > 0) return;
    const p = racer.vehicle.current.position;
    const v = racer.vehicle.velocity;
    for (const t of things) {
      const coming = (t.kind === 'drone' && t.target === racer.id && t.state === 0 && Math.hypot(t.x - p.x, t.z - p.z) < 50) || (t.kind === 'disc' && this.incoming(t, 1));
      if (!coming) continue;
      if (this.threat.id !== t.id) this.threat = { id: t.id, answer: this.random() < ability.dodge };
      if (!this.threat.answer) continue;
      const answer = (['disc', 'shield', 'mine', 'decoy', 'emp'] as Item[]).find((i) => items.includes(i));
      if (!answer) continue;
      if (items[0] !== answer) input.swap = true;
      else {
        input.item = true;
        input.back = (t.x - p.x) * v.x + (t.z - p.z) * v.z < 0;
        this.threat.answer = false;
      }
      return;
    }
    if (this.itemWait > 0) return;

    let ahead = this.rivals.length ? Infinity : 20;
    let behind = Infinity;
    for (const r of this.rivals) {
      if (r === racer || r.finished || this.friends(r.id, racer.id)) continue;
      const gap = r.progress - racer.progress;
      if (gap > 0) ahead = Math.min(ahead, gap);
      else behind = Math.min(behind, -gap);
    }
    /** Which way to fire it now: 1, -1, or 0 for not yet. */
    const aim = (item: Item) => {
      if (item === 'disc') return ahead < 65 ? 1 : behind < 35 ? -1 : 0;
      if (item === 'mine') return behind < 60 ? -1 : ahead < 30 ? 1 : 0;
      if (item === 'drone') return ahead < Infinity ? 1 : behind < Infinity ? -1 : 0;
      if (item === 'emp') return Math.min(ahead, behind) < 32 ? 1 : 0;
      if (item === 'decoy') return behind < 50 ? -1 : 0;
      return items.length === 3 ? 1 : 0; // a shield is worth keeping
    };
    let way = aim(items[0]);
    if (way === 0 && items.some((i) => aim(i) !== 0)) {
      input.swap = true;
      return;
    }
    if (way === 0 && items.length === 3) way = -1; // make room
    if (way === 0) return;
    input.item = true;
    input.back = way < 0;
    this.itemWait = ability.itemWait * (0.25 + this.random() * 0.75);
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
