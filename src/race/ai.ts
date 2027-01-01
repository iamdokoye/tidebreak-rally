import { config } from '../config';
import { angleDelta, clamp, lerp } from '../core/math';
import { noInput, type DriveInput } from '../input/types';
import { STEP } from '../track/ribbon';
import type { Track } from '../track/track';
import { bestShot, WORTH } from './aiItems';
import { routesOf } from './aiRoutes';
import { overhead, preyOf } from './knockout';
import type { Item, Thing } from './items';
import { skill, type Level } from './rules';
import type { Racer } from './race';

/** Sideways pull a car can hold on dry ground without sliding, in m/s². */
const GRIP = 38;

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
  /** The bend being taken: which way, and whether to slide through it. */
  private corner = { way: 0, slide: false };
  /** Seconds before the next jump at someone, and how long to swerve from under one, which way. */
  private pounceWait = 0;
  private escape = { left: 0, way: 0, seen: false };

  /** The shortcut being driven, or -1, and how far along its line the car is. */
  cut = -1;
  private along = 0;
  /** The last shortcut thought about, so that it is decided once on the way up to it. */
  private considered = -1;
  private resets = 0;

  constructor(private track: Track, private racer: Racer, private random: () => number, private level: Level = 'medium',
    private rivals: Racer[] = [], private friends: (a: number, b: number) => boolean = () => false, private jumps = false) {
    this.mood = random() * 100;
    // Not all at once the moment it is allowed.
    this.pounceWait = config.knockout.grace + 2 + (this.mood % 1) * config.knockout.settle;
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
    this.chooseLine(s, speed, ability.cuts, held);
    const route = this.cut < 0 ? null : routesOf(track)[this.cut]!;
    const onCut = !!route && this.along > route.enter - 6;
    const half = route ? route.half[Math.round(this.along)] : m.sample(m.half, s / m.step);
    let want = Math.sin(this.time * 0.23 + this.mood) * half * ability.wander;
    if (racer.items.length < 2) {
      const next = track.capsuleSpots.findIndex((c, i) => capsules[i] === 0 && c.s > s + 4 && c.s < s + 75 && i % 4 === Math.floor(this.mood) % 4);
      if (next >= 0) want = (((next % 4) - 1.5) / 1.5) * half * 0.66;
    }
    const gap = m.gaps.length ? m.gaps[0].from * m.step : -1;
    if (s > gap - 130 && s < gap) want = this.lane >= 0 ? 3 : -3; // line up with a boost pad
    if (route) want = 0;
    const right = { x: Math.cos(this.heading()), z: -Math.sin(this.heading()) };
    // Heavy cars go looking for contact.
    if (vehicle.stats.ramCharge > 0 && !route) {
      for (const r of this.rivals) {
        if (r === racer || this.friends(r.id, racer.id)) continue;
        const to = r.vehicle.current.position;
        const [dx, dz] = [to.x - p.x, to.z - p.z];
        const ahead = dx * right.z - dz * right.x;
        if (ahead > -2 && Math.hypot(dx, dz) < 14) want = this.lane + (dx * right.x + dz * right.z);
      }
    }
    for (const t of things) {
      if ((t.kind !== 'mine' && t.kind !== 'decoy' && t.kind !== 'scrap' && t.kind !== 'fire') || t.owner === racer.id) continue;
      const dx = t.x - p.x;
      const dz = t.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > 48 || dx * vehicle.velocity.x + dz * vehicle.velocity.z < 0) continue;
      const side = dx * right.x + dz * right.z;
      if (Math.abs(side) < 3.5) want = this.lane + (side > 0 ? -4.5 : 4.5);
    }
    // Go round whatever is walking across, aiming for where it will not be.
    for (const mover of track.movers) {
      if (onCut) break;
      const away = (mover.s - s + track.length) % track.length;
      if (away < 3 || away > 75) continue;
      const there = track.moverAt(mover, track.clock + away / Math.max(speed, 8));
      if (Math.abs(there - want) > 3.6) continue;
      const side = there > 0.8 ? -1 : there < -0.8 ? 1 : want > there ? 1 : -1;
      want = there + side * 4.2;
    }
    const room = Math.max(half - 2, 0.5);
    want = clamp(want, -room, room);
    this.lane += clamp(want - this.lane, -6.5 * dt, 6.5 * dt);

    const target = this.aimAt(s, 6 + speed * 0.5);
    const travel = speed > 3 && vehicle.forwardSpeed > 0 ? Math.atan2(-vehicle.velocity.x, -vehicle.velocity.z) : this.heading();
    const error = angleDelta(travel, Math.atan2(-(target.x - p.x), -(target.z - p.z)));
    // Unwind the wheel before the car is quite there: it goes on turning for a moment.
    // A car short of grip goes on turning longer.
    input.steer = clamp(-(error - vehicle.angular.y * (0.08 + 0.1 * vehicle.loose)) * 3.2, -1, 1);
    if (!route || this.along < route.enter - 12 || this.along > route.leave) this.drift(input, error, speed, s, ability.drifts);

    const { stats } = vehicle;
    const cornering = lerp(1, stats.handling * Math.sqrt(stats.grip), 0.5) * (1 - 0.12 * vehicle.loose);
    // Slow for the tightest bend in view, allowing for the distance left to brake.
    let limit = 140;
    for (let ahead = 4; ahead < 88; ahead += 4) {
      const bend = Math.abs(this.bendAt(s, ahead));
      const i = this.along + ahead / STEP;
      const surface = route && i < route.x.length ? route.surface[Math.round(i)] : m.surface[m.wrap(Math.round((s + ahead) / m.step))];
      const hold = surface === 'ice' ? lerp(0.84, 1.24, stats.wet) : surface === 'wet' ? lerp(1.05, 1.42, stats.wet) : surface === 'asphalt' ? 1.52 : 1.42;
      const corner = Math.min(140, (hold * ability.corners * cornering) / Math.max(bend, 0.001));
      if (route && i > route.enter - 8 && i <= route.leave) {
        // No room to slide here, so only as fast as the tyres hold.
        const held = (surface === 'ice' ? lerp(24, 30, stats.wet) : surface === 'wet' ? lerp(20, 28, stats.wet) : GRIP) * cornering;
        const clear = route.braking[Math.round(i)] - route.braking[Math.round(this.along)];
        limit = Math.min(limit, Math.sqrt(Math.min(corner * corner, held / Math.max(bend, 0.001)) + 2 * 16 * clear));
      } else limit = Math.min(limit, Math.sqrt(corner * corner + 2 * 20 * ahead));
    }
    if (speed > limit + 2.5) input.brake = 0.7;
    else input.throttle = speed > limit ? 0.2 : 1;

    // Corners charge the meter a little even without a drift; straights spend it.
    const bend = Math.abs(this.bendAt(s, 0));
    if (bend > 0.018 && !vehicle.drifting && vehicle.groundedWheels > 0) vehicle.boost.add(ability.charge * stats.charge * dt);
    // It keeps burning until the tank is empty or a corner comes up.
    const { burning, stored } = vehicle.boost;
    input.boost = (burning || (stored >= 1 && Math.abs(error) < 0.12 && vehicle.groundedWheels > 2)) && limit > config.engine.maxSpeed * (burning ? 1.2 : 1.35);

    // Whatever is in the tank goes into a long leap: better that than the lava.
    const leap = m.gaps.find((g) => (g.to - g.from) * m.step > 40);
    if (leap && !route && vehicle.groundedWheels > 2 && Math.abs(error) < 0.2) {
      const away = leap.from * m.step - s;
      if (away > 0 && away < 110) input.boost = true;
    }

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

    if (this.jumps && !held && !route) this.brawl(input, ability, dt);

    this.stuck = speed < 2.5 && !held ? this.stuck + dt : 0;
    if (this.stuck > 2.5) {
      this.stuck = 0;
      vehicle.respawn();
    }
    return input;
  }

  /** Decide on a shortcut on the way up to it, and keep track of the way through. */
  private chooseLine(s: number, speed: number, chance: number, held: boolean) {
    const { track, racer } = this;
    const { vehicle } = racer;
    const routes = routesOf(track);
    const p = vehicle.current.position;
    // Put back on the road: go the long way this time.
    if (vehicle.resets !== this.resets) this.cut = -1;
    this.resets = vehicle.resets;
    if (this.cut >= 0) {
      const { x, z, half, leave } = routes[this.cut]!;
      const apart = (i: number) => (i < x.length ? Math.hypot(x[i] - p.x, z[i] - p.z) : Infinity);
      let i = Math.round(this.along);
      while (apart(i + 1) < apart(i)) i++;
      this.along = i;
      // Safely back on the main road, or knocked right off the line.
      if (i > leave + 6 || apart(i) > half[i] + 7) this.cut = -1;
      return;
    }
    const k = routes.findIndex((r) => r && s >= r.fromS && s < r.fromS + 36);
    if (k === this.considered) return;
    this.considered = k;
    if (k < 0 || held || this.random() >= chance) return;
    const { x, z, enter, leave } = routes[k]!;
    // Nobody drives into a flooded one, or one about to flood.
    const pace = Math.max(speed, 15);
    const tides = [enter, (enter + leave) / 2, leave].map((i) => track.tideOver(k, track.clock + (i * STEP) / pace + 0.5));
    if (Math.max(...tides, track.tideOver(k)) > 0) return;
    this.cut = k;
    this.along = 0;
    for (let i = 1; i < enter; i++) if (Math.hypot(x[i] - p.x, z[i] - p.z) < Math.hypot(x[this.along] - p.x, z[this.along] - p.z)) this.along = i;
  }

  /** A point `ahead` metres further on, in this driver's lane. */
  private aimAt(s: number, ahead: number) {
    const route = this.cut < 0 ? null : routesOf(this.track)[this.cut]!;
    if (!route) return this.track.poseAt(s + ahead, this.lane);
    const i = Math.min(route.x.length - 1, Math.round(this.along + ahead / STEP));
    return { x: route.x[i] - route.dz[i] * this.lane, z: route.z[i] + route.dx[i] * this.lane };
  }

  /** How sharply the way ahead bends; positive to the right. */
  private bendAt(s: number, ahead: number) {
    const route = this.cut < 0 ? null : routesOf(this.track)[this.cut]!;
    const i = Math.round(this.along + ahead / STEP);
    if (route && i < route.x.length) return route.curvature[i];
    const m = this.track.main;
    return m.curvature[m.wrap(Math.round((s + ahead) / m.step))];
  }

  /** Jump on whoever is in reach, and get out from under anyone coming down. Better drivers do both more often. */
  private brawl(input: DriveInput, ability: ReturnType<typeof skill>, dt: number) {
    const { racer, rivals, escape } = this;
    this.pounceWait -= dt;
    escape.left -= dt;
    const danger = overhead(racer, rivals, this.friends);
    if (danger > 0 && !escape.seen && this.random() < ability.dodge * config.knockout.dodge) [escape.left, escape.way] = [0.5, this.lane > 0 ? 1 : -1];
    escape.seen = danger > 0;
    if (escape.left > 0) {
      input.steer = escape.way;
      input.throttle = 0;
      input.brake = 1;
      input.boost = input.drift = false;
      return;
    }
    if (this.pounceWait > 0 || racer.vehicle.groundedWheels < 3 || this.track.clock < config.knockout.grace) return;
    // Only on a straight, with road to land on.
    const { s, speed } = racer.vehicle;
    const m = this.track.main;
    if ([0.3, 0.8, 1.3].some((t) => Math.abs(this.bendAt(s, speed * t)) > 1 / 90)) return;
    if (m.gaps.some((g) => g.to * m.step > s && g.from * m.step < s + speed * 2)) return;
    const prey = preyOf(racer, rivals, this.friends);
    if (!prey || prey.racer.shield > 0) return;
    input.hop = this.random() < ability.pounce;
    this.pounceWait = input.hop ? config.knockout.rest : 1.2;
  }

  /** Slide through bends that need it, and from one straight into the next. The wheel sets the angle, and the angle sets how hard the slide turns. */
  private drift(input: DriveInput, error: number, speed: number, s: number, chance: number) {
    const { corner } = this;
    const { vehicle } = this.racer;
    const at = (seconds: number) => this.bendAt(s, speed * seconds);
    // Sideways push the road asks for, just ahead: the body needs a moment to swing round.
    const need = ((at(0.4) + at(0.6) + at(0.8)) / 3) * speed * speed;
    const way = Math.sign(need);
    if (Math.abs(need) < 20 || way !== corner.way) corner.way = 0;
    if (corner.way === 0 && Math.abs(need) > 36 && speed > 17) {
      corner.way = way;
      corner.slide = vehicle.drifting || this.random() < chance;
    }
    if (corner.way === 0 || !corner.slide || vehicle.stunLeft > 0) return;
    // The angle at which the tyres push that hard, plus whatever brings the car back to its line, less the swing it already has.
    // The wheel itself tightens the line too, so close in on the answer.
    const { line, peak, rest, out } = config.drift;
    let wheel = 0;
    for (let i = 0; i < 6; i++) {
      const share = (Math.atanh(Math.min(0.95, Math.abs(need) / (vehicle.slideHold * (1 + line * wheel)))) * peak) / vehicle.slideAngle;
      wheel = lerp(wheel, share > rest ? Math.min(1, (share - rest) / (1 - rest)) : (share / rest - 1) * out, 0.6);
    }
    const into = wheel - (error - vehicle.angular.y * 0.08) * 2.6 * way;
    if (!vehicle.drifting && into < -0.1) return; // already turning enough
    input.drift = true;
    // Steering out of the slide may straighten the car, but not throw it over to the wrong side.
    input.steer = way * clamp(into, vehicle.drifting ? -out : 0.4, 1);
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

    const full = items.length === 3;
    const shot = bestShot(racer, this.rivals, this.friends, ability.aim);
    if (shot && (full || shot.score > WORTH)) {
      if (shot.index > 0) {
        input.swap = true;
        return;
      }
      input.back = shot.way < 0;
    } else if (full) input.back = items[0] !== 'shield'; // make room
    else return;
    input.item = true;
    this.itemWait = ability.itemWait * (0.25 + this.random() * 0.75);
  }

  /** Gentle help for whoever is far from the leading human, in either direction. */
  pace(humanProgress: number) {
    const gap = humanProgress - this.racer.progress;
    const { pace, catchUp } = skill(this.level);
    const help = clamp(gap / 160, -1, 1) * catchUp;
    return pace * (1 + help) * lerp(0.975, 1.02, (this.mood % 10) / 10);
  }

  private heading() {
    const q = this.racer.vehicle.current.rotation;
    return Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.x * q.x + q.y * q.y));
  }
}
