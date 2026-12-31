import { config, dimensions } from '../config';
import { seeded } from '../core/math';
import { noInput, type DriveInput } from '../input/types';
import { collideVehicles, STUN, Vehicle } from '../physics/vehicle';
import { SIZE, type Track } from '../track/track';
import { BREAKS } from '../track/breakables';
import { AiDriver } from './ai';
import { BossFight } from './boss';
import { Breakage } from './breakage';
import { ItemWorld, type Item } from './items';
import { landedOn } from './knockout';
import { tuned, type Tune } from './loadout';
import { AI_NAMES, BUGGIES } from './roster';
import { defaultRules, MODES, type Rules, type Twist } from './rules';

export interface Entrant {
  name: string;
  buggy: number;
  driver: number;
  /** Which player drives it, or null for the computer. */
  player: string | null;
  /** Points moved between the car's stats, if any. See `loadout.ts`. */
  tune?: Tune;
  /** Which paint, when it is not simply the one for their place on the grid. */
  paint?: number;
}

export interface RaceEvent {
  type:
    | 'count' | 'go' | 'lap' | 'finish'
    | 'pickup' | 'use' | 'pulse' | 'bounce' | 'blast' | 'dive' | 'pop' | 'hit' | 'block' | 'clash' | 'bump' | 'smash' | 'drop' | 'dark' | 'snow'
    /** Flattened by a car landing on top. */
    | 'knock'
    /** A hop cleared an attack. A boss is about to use their trick, or has a new one. */
    | 'dodge' | 'tell' | 'phase';
  racer: number;
  x: number;
  y: number;
  z: number;
  by?: number;
  item?: Item;
  n?: number;
  /** For a flattened car: how fast it was going. For something knocked over: how fast it was hit, how much that slowed the car, and when. */
  v?: [number, number];
  size?: number;
  at?: number;
}

export interface Racer extends Entrant {
  id: number;
  vehicle: Vehicle;
  /** Their car's own `stats.speed`, before anything the race adds to it. */
  topSpeed: number;
  /** Metres driven past the start line, across all laps. */
  progress: number;
  place: number;
  finished: boolean;
  /** When they dropped out of the race, or 0. They also count as finished. */
  out: number;
  /** Seconds left flattened before respawning (championship), or 0. */
  knockLeft: number;
  /** Who landed on them, or -1. */
  by: number;
  /** Cars they have knocked out. */
  knocks: number;
  /** Finish time in seconds, or 0. */
  time: number;
  bestLap: number;
  lapStart: number;
  /** Carried items, at most three. The first is the one that fires. */
  items: Item[];
  /** Seconds until the next item can be used. */
  itemDelay: number;
  shield: number;
  /** Seconds left of Tide surge (turbo speed + invincibility), or 0. */
  surge: number;
}

export type Phase = 'countdown' | 'racing' | 'done';

/** Computers take whatever places are left on the grid. */
export const computersFor = (humans: number, rules: Rules) => (MODES[rules.mode].computers ? Math.max(dimensions.racers - humans, 0) : 0);

/** A player's place on the grid by when they joined. The host is always last, so someone new only ever takes a computer's place. */
export const seatOf = (joined: number, humans: number, rules: Rules) => (MODES[rules.mode].computers ? Math.max(dimensions.racers, humans) - 1 - joined : joined);

/** Fill the grid up with computer drivers if the mode has them, avoiding repeats where possible. */
export function fillGrid(humans: Entrant[], seed: number, rules: Rules = defaultRules()): Entrant[] {
  if (!MODES[rules.mode].computers) return humans;
  const random = seeded(seed);
  const names = [...AI_NAMES].sort(() => random() - 0.5);
  const taken = new Set(humans.map((h) => h.buggy));
  const cars = BUGGIES.map((_, i) => i).filter((i) => !taken.has(i)).sort(() => random() - 0.5);
  const grid: Entrant[] = [];
  for (let i = 0; i < computersFor(humans.length, rules); i++) {
    grid.push({ name: names[i], buggy: cars[i % cars.length], driver: (i + humans[0].driver + 1) % 4, player: null });
  }
  return [...grid, ...[...humans].reverse()]; // humans start at the back, with everyone to pass
}

/** The grid for a championship stage. The player keeps the paint they always have on their own. */
export function stageGrid(player: Entrant, seed: number, rules: Rules, { boss, rivals }: Twist): Entrant[] {
  const grid = boss ? [{ paint: 8, ...boss }, player] : fillGrid([player], seed, rules).slice(-1 - (rivals ?? dimensions.racers));
  return grid.map((e) => (e.player ? { ...e, paint: dimensions.racers - 1 } : e));
}

/** A new grid that leaves the computers in the cars they already had, unless a player has just picked the same one. */
export function keepCars(before: Entrant[], next: Entrant[]): Entrant[] {
  const mine = new Set(next.filter((e) => e.player).map((e) => e.buggy));
  const kept = next.map((e, i) => (!e.player && before[i] && !before[i].player && !mine.has(before[i].buggy) ? { ...before[i] } : e));
  const used = new Set([...mine, ...kept.filter((e, i) => e !== next[i]).map((e) => e.buggy)]);
  return kept.map((e, i) => {
    if (e.player || e !== next[i]) return e;
    const free = BUGGIES.findIndex((_, k) => !used.has(k));
    const buggy = free < 0 ? e.buggy : free;
    used.add(buggy);
    return { ...e, buggy, driver: before[i]?.driver ?? e.driver };
  });
}

/** The whole race: rules, order, items and computer drivers. The host's copy is the one that counts. */
export class Race {
  readonly racers: Racer[];
  readonly items: ItemWorld;
  readonly breakage: Breakage;
  phase: Phase = 'countdown';
  /** Negative during the countdown. */
  get clock() {
    return this.now;
  }
  set clock(value: number) {
    // The track's tide and moving things follow the race everyone shares.
    this.now = this.track.clock = value;
  }
  private now = -dimensions.countdown;
  events: RaceEvent[] = [];
  readonly length: number;
  private ai: AiDriver[];
  private lastCount = 4;
  private firstHumanDone = 0;
  readonly laps: number;
  /** When the next car in last place drops out. */
  nextDrop: number;
  /** The boss's tricks, in a race against one. */
  readonly boss: BossFight | null = null;
  /** Landing on a car knocks it out, and the last one left wins. */
  readonly knockout: boolean;
  /** Landing on a car flattens and knocks it out (knockout mode and championship). */
  readonly stomps: boolean;

  constructor(readonly track: Track, entrants: Entrant[], seed: number, readonly rules: Rules = defaultRules(), readonly twist: Twist = {}) {
    this.knockout = rules.mode === 'knockout';
    this.stomps = this.knockout || !!twist.knockout;
    this.laps = twist.laps ?? (this.knockout ? Infinity : dimensions.laps);
    this.nextDrop = twist.dropEvery ? twist.dropEvery + 20 : Infinity;
    const random = seeded(seed);
    this.clock = this.now;
    this.length = track.length;
    this.racers = entrants.map((entrant, id) => {
      const vehicle = new Vehicle(track, tuned(entrant.buggy, entrant.tune));
      // With no computers to pass on the way, players start side by side in pairs.
      vehicle.reset(MODES[rules.mode].computers ? track.gridPose(id) : track.gridPose(id, id >> 1));
      return {
        ...entrant, id, vehicle, topSpeed: vehicle.stats.speed, progress: vehicle.s - track.length, place: id + 1, finished: false, out: 0, knockLeft: 0, by: -1, knocks: 0, time: 0,
        bestLap: 0, lapStart: 0, items: [], itemDelay: 0, shield: 0, surge: 0,
      };
    });
    this.breakage = new Breakage(track, (k, by, vehicle) => this.events.push(this.smashed(k, by, track.clock, vehicle)));
    for (const { id, vehicle } of this.racers) vehicle.smash = () => this.breakage.touch(vehicle, id);
    if (this.stomps) {
      for (const racer of this.racers) racer.vehicle.stats.hop *= config.knockout.leap;
    }
    this.items = new ItemWorld(track, this.racers, (e) => this.events.push(e), random, (a, b) => this.friends(a, b), rules.mode === 'trial' ? { ...twist, bare: true } : twist);
    if (twist.trick) this.boss = new BossFight(twist.trick, this.racers[0], this.racers[1], this.items, this.length * this.laps, (type, n, racer) => this.say(type, n, racer));
    this.ai = this.racers.map((r) => new AiDriver(track, r, random, r.player ? 'medium' : rules.level, this.racers, (a, b) => this.friends(a, b), this.knockout));
  }

  /** A boss has cut the lights: 0 to 1. */
  get dark() {
    return this.boss?.dark ?? 0;
  }

  /** A boss has thrown up a blizzard whiteout: 0 to 1. */
  get whiteout() {
    return this.boss?.whiteout ?? 0;
  }

  /** When whoever is last drops out, unless someone is knocked out first. Worked out from what online players know too. */
  get nextOut() {
    if (!this.knockout) return this.nextDrop;
    if (this.racers.filter((r) => !r.finished).length < 2) return Infinity;
    return Math.max(config.knockout.grace, ...this.racers.map((r) => r.out)) + config.knockout.quiet;
  }

  /** Players on the same side: their items leave each other alone. */
  friends(a: number, b: number) {
    return a !== b && MODES[this.rules.mode].friends && !!this.racers[a]?.player && !!this.racers[b]?.player;
  }

  lapOf(racer: Racer) {
    return Math.min(this.laps, Math.max(1, Math.floor(racer.progress / this.length) + 1));
  }

  /** `inputs` holds what each connected player is asking for, as a list of steps for one who is online; anyone missing is driven by the computer. */
  step(dt: number, inputs: Map<string, DriveInput | DriveInput[]>) {
    this.clock += dt;
    if (this.phase === 'countdown') {
      const count = Math.ceil(-this.clock);
      if (count < this.lastCount && count > 0) this.say('count', count);
      this.lastCount = count;
      if (this.clock >= 0) {
        this.phase = 'racing';
        this.say('go');
      }
    }
    const held = this.phase === 'countdown';
    const humans = this.racers.filter((r) => r.player && !r.out).map((r) => r.progress);
    const leader = Math.max(...humans, -Infinity);
    const nearest = (at: number) => humans.reduce((best, p) => (Math.abs(p - at) < Math.abs(best - at) ? p : best), leader);

    for (const racer of this.racers) {
      if (racer.knockLeft > 0) {
        racer.knockLeft = Math.max(0, racer.knockLeft - dt);
        if (racer.knockLeft === 0) {
          racer.by = -1;
          racer.vehicle.respawn();
        } else continue;
      }
      if (racer.out && (!racer.player || this.knockout)) continue;
      const { vehicle } = racer;
      racer.itemDelay = Math.max(0, racer.itemDelay - dt);
      racer.shield = Math.max(0, racer.shield - dt);
      racer.surge = Math.max(0, racer.surge - dt);
      const human = racer.player !== null && !racer.finished ? inputs.get(racer.player) : undefined;
      const surging = racer.surge > 0 ? 1.24 : 1;
      if (racer.surge > 0) vehicle.boost.pad();
      vehicle.stats.speed = racer.topSpeed * (human ? 1 : this.ai[racer.id].pace(leader === -Infinity ? racer.progress : this.knockout ? nearest(racer.progress) : leader) * (racer.player ? 1 : (this.twist.pace ?? 1))) * surging;
      const given = human ?? this.ai[racer.id].read(this.items.things, this.items.capsules, dt, held);
      const list = Array.isArray(given) ? given : [given];
      // Online, each of the player's own steps is played exactly once: none while they are late, two to catch up.
      if (list.length !== 1) {
        vehicle.hold();
        vehicle.drawOffset.addScaledVector(vehicle.velocity, dt * (1 - list.length));
      }
      for (let input of list) {
        if (racer.finished) input = { ...input, item: false, boost: false, throttle: input.throttle * 0.7 };
        if (held) input = { ...noInput(), steer: input.steer };
        if (input.swap && racer.items.length > 1) racer.items.push(racer.items.shift()!);
        if (input.item) this.items.use(racer, input.back ? -1 : 1);
        vehicle.step(input, dt);
        this.advance(racer);
      }
    }
    for (let i = 0; i < this.racers.length; i++) {
      for (let j = i + 1; j < this.racers.length; j++) {
        if (this.racers[i].knockLeft > 0 || this.racers[j].knockLeft > 0) continue;
        if (this.stomps && (this.racers[i].out || this.racers[j].out || this.stomp(this.racers[i], this.racers[j]) || this.stomp(this.racers[j], this.racers[i]))) continue;
        // Someone hopping goes over the others instead of shoving them out from under the landing.
        if (this.stomps && this.clock > config.knockout.grace && [this.racers[i], this.racers[j]].some(({ vehicle: v }) => v.hopped && v.groundedWheels === 0)) continue;
        const force = collideVehicles(this.racers[i].vehicle, this.racers[j].vehicle);
        const p = this.racers[i].vehicle.current.position;
        if (force > 0) {
          const [a, b] = [this.racers[i], this.racers[j]];
          if (a.surge > 0 && b.surge <= 0 && !this.friends(i, j) && b.vehicle.takeHit(STUN.spin, 0.9, { x: 0, y: 4.5, z: 0 })) {
            const q = b.vehicle.current.position;
            this.events.push({ type: 'hit', racer: j, by: i, x: q.x, y: q.y, z: q.z, item: 'surge' });
          } else if (b.surge > 0 && a.surge <= 0 && !this.friends(i, j) && a.vehicle.takeHit(STUN.spin, 0.9, { x: 0, y: 4.5, z: 0 })) {
            this.events.push({ type: 'hit', racer: i, by: j, x: p.x, y: p.y, z: p.z, item: 'surge' });
          }
        }
        if (force > 3) this.events.push({ type: 'bump', racer: i, by: j, x: p.x, y: p.y, z: p.z, n: Math.round(force) });
      }
    }
    if (!held) this.items.step(dt);
    this.rank();
    this.boss?.step(dt, this.phase === 'racing');
    // The rest of a knockout is fought out even when every player is out of it.
    if ((this.phase === 'racing' || this.knockout) && this.clock >= this.nextOut) this.dropLast();
    this.checkOver();
  }

  /** One car coming down on another. The one on top bounces off; a shield takes the blow for the one underneath. */
  private stomp(top: Racer, under: Racer) {
    if (this.clock < config.knockout.grace || under.knockLeft > 0 || !landedOn(top, under)) return false;
    top.vehicle.bounce(config.knockout.bounce);
    if (under.surge > 0) {
      this.say('block', undefined, under);
      return true;
    }
    if (under.shield > 0) {
      under.shield = 0;
      under.vehicle.immuneLeft = Math.max(under.vehicle.immuneLeft, 1);
      this.say('block', undefined, under);
      return true;
    }
    top.knocks++;
    top.vehicle.boost.add(config.knockout.reward);
    if (this.knockout) {
      this.retire(under, top);
      this.crown();
    } else {
      this.knockDown(under, top);
    }
    return true;
  }

  /** Flattened in championship mode: off the road for a few seconds, then respawned. */
  private knockDown(racer: Racer, by: Racer) {
    racer.knockLeft = config.knockout.respawn;
    racer.by = by.id;
    const { current, previous, velocity } = racer.vehicle;
    const { x, y, z } = current.position;
    this.events.push({ type: 'knock', racer: racer.id, by: by.id, x, y, z, v: [Math.round(velocity.x), Math.round(velocity.z)] });
    velocity.setScalar(0);
    racer.vehicle.boost.cut();
    racer.vehicle.hopped = racer.vehicle.drifting = false;
    racer.vehicle.throttle = racer.vehicle.forwardSpeed = racer.vehicle.sideSpeed = 0;
    current.position.y = previous.position.y = -400;
    for (const thing of this.items.things) if (thing.target === racer.id) thing.target = -1;
  }

  /** Out of the race. A computer's car leaves the track; a player's is driven on by the computer, or leaves too in a knockout. */
  retire(racer: Racer, by?: Racer) {
    if (racer.finished) return;
    racer.finished = true;
    racer.knockLeft = 0;
    racer.out = Math.max(this.clock, 0.01);
    racer.items.length = 0;
    if (by) {
      racer.by = by.id;
      const { current, velocity } = racer.vehicle;
      const { x, y, z } = current.position;
      this.events.push({ type: 'knock', racer: racer.id, by: by.id, x, y, z, v: [Math.round(velocity.x), Math.round(velocity.z)] });
    } else this.say('drop', racer.place, racer);
    if (!racer.player || this.knockout) {
      const { current, previous, velocity } = racer.vehicle;
      velocity.setScalar(0);
      racer.vehicle.boost.cut();
      racer.vehicle.hopped = racer.vehicle.drifting = false;
      racer.vehicle.throttle = racer.vehicle.forwardSpeed = racer.vehicle.sideSpeed = 0;
      current.position.y = previous.position.y = -400;
    }
    for (const thing of this.items.things) if (thing.target === racer.id) thing.target = -1;
    this.rank();
  }

  private dropLast() {
    this.nextDrop += this.twist.dropEvery ?? 0;
    const left = this.racers.filter((r) => !r.finished).sort((a, b) => a.place - b.place);
    if (!left.length) return;
    if (left.length > 1) this.retire(left.pop()!);
    this.crown();
  }

  /** The last one left has won. */
  private crown() {
    const left = this.racers.filter((r) => !r.finished);
    if (left.length !== 1 || this.racers.some((r) => r.finished && !r.out)) return;
    left[0].finished = true;
    left[0].time = this.clock;
    this.nextDrop = Infinity;
    this.say('finish', 1, left[0]);
  }

  /** The news that a racer knocked something over. */
  smashed(k: number, racer: number, at: number, vehicle = this.racers[racer].vehicle): RaceEvent {
    const { current, velocity } = vehicle;
    const { x, y, z } = current.position;
    return { type: 'smash', racer, n: k, x, y, z, v: [Math.round(velocity.x), Math.round(velocity.z)], size: BREAKS[this.track.breakables[k].kind].loss, at };
  }

  private advance(racer: Racer) {
    const { vehicle } = racer;
    const lap = Math.round((racer.progress - vehicle.s) / this.length);
    const now = lap * this.length + vehicle.s;
    if (now - racer.progress > 260 * SIZE) {
      // Jumped further than either shortcut allows: back to where the lap was left.
      vehicle.safeS = ((racer.progress % this.length) + this.length) % this.length;
      vehicle.respawn();
      return;
    }
    const before = Math.floor(racer.progress / this.length);
    racer.progress = now;
    const after = Math.floor(now / this.length);
    if (after <= before || after < 1 || racer.finished) return;
    const lapTime = this.clock - racer.lapStart;
    if (lapTime < 15) return; // rolled back and forth over the line
    racer.bestLap = racer.bestLap ? Math.min(racer.bestLap, lapTime) : lapTime;
    racer.lapStart = this.clock;
    if (after >= this.laps) {
      racer.finished = true;
      racer.time = this.clock;
      this.say('finish', this.racers.filter((r) => r.finished).length, racer);
    } else {
      this.say('lap', after + 1, racer);
    }
  }

  private rank() {
    const order = [...this.racers].sort((a, b) => (a.out || b.out ? (a.out && b.out ? b.out - a.out : a.out ? 1 : -1) : a.finished && b.finished ? a.time - b.time : a.finished ? -1 : b.finished ? 1 : b.progress - a.progress));
    order.forEach((r, i) => (r.place = i + 1));
  }

  private checkOver() {
    if (this.phase !== 'racing') return;
    const humans = this.racers.filter((r) => r.player);
    const done = humans.filter((r) => r.finished);
    if (done.length > 0 && this.firstHumanDone === 0) this.firstHumanDone = this.clock;
    // A knockout always ends by itself, so nobody is cut short.
    const waitedEnough = !this.knockout && this.firstHumanDone > 0 && this.clock > this.firstHumanDone + 45;
    if (humans.length > 0 && (done.length === humans.length || waitedEnough)) this.phase = 'done';
  }

  /** Final or, for those still driving, estimated times in finishing order. */
  results() {
    return [...this.racers]
      .sort((a, b) => a.place - b.place)
      .map((r) => ({
        id: r.id, paint: r.paint, name: r.name, player: r.player, buggy: r.buggy, driver: r.driver, bestLap: r.bestLap, out: r.out, knocks: r.knocks, estimated: !r.finished,
        time: r.finished ? r.time : (this.clock * this.length * this.laps) / Math.max(r.progress, 1),
      }));
  }

  private say(type: RaceEvent['type'], n?: number, racer?: Racer) {
    const p = racer?.vehicle.current.position;
    this.events.push({ type, n, racer: racer?.id ?? -1, x: p?.x ?? 0, y: p?.y ?? 0, z: p?.z ?? 0 });
  }
}

export const formatTime = (seconds: number) => {
  const m = Math.floor(seconds / 60);
  return `${m}:${(seconds - m * 60).toFixed(2).padStart(5, '0')}`;
};
