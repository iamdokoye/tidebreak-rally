import { dimensions } from '../config';
import { seeded } from '../core/math';
import { noInput, type DriveInput } from '../input/types';
import { collideVehicles, Vehicle } from '../physics/vehicle';
import { SIZE, type Track } from '../track/track';
import { AiDriver } from './ai';
import { ItemWorld, type Item } from './items';
import { AI_NAMES, BUGGIES } from './roster';
import { defaultRules, MODES, type Rules } from './rules';

export interface Entrant {
  name: string;
  buggy: number;
  driver: number;
  /** Which player drives it, or null for the computer. */
  player: string | null;
}

export interface RaceEvent {
  type:
    | 'count' | 'go' | 'lap' | 'finish'
    | 'pickup' | 'use' | 'pulse' | 'bounce' | 'blast' | 'dive' | 'pop' | 'hit' | 'block' | 'clash' | 'bump';
  racer: number;
  x: number;
  y: number;
  z: number;
  by?: number;
  item?: Item;
  n?: number;
}

export interface Racer extends Entrant {
  id: number;
  vehicle: Vehicle;
  /** Metres driven past the start line, across all laps. */
  progress: number;
  place: number;
  finished: boolean;
  /** Finish time in seconds, or 0. */
  time: number;
  bestLap: number;
  lapStart: number;
  /** Carried items, at most three. The first is the one that fires. */
  items: Item[];
  /** Seconds until the next item can be used. */
  itemDelay: number;
  shield: number;
}

export type Phase = 'countdown' | 'racing' | 'done';

/** Computers take whatever places are left on the grid. */
export const computersFor = (humans: number, rules: Rules) => (MODES[rules.mode].computers ? Math.max(dimensions.racers - humans, 0) : 0);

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
  return [...grid, ...humans]; // humans start at the back, with everyone to pass
}

/** The whole race: rules, order, items and computer drivers. The host's copy is the one that counts. */
export class Race {
  readonly racers: Racer[];
  readonly items: ItemWorld;
  phase: Phase = 'countdown';
  /** Negative during the countdown. */
  clock = -dimensions.countdown;
  events: RaceEvent[] = [];
  readonly length: number;
  private ai: AiDriver[];
  private lastCount = 4;
  private firstHumanDone = 0;

  constructor(readonly track: Track, entrants: Entrant[], seed: number, readonly rules: Rules = defaultRules()) {
    const random = seeded(seed);
    this.length = track.length;
    this.racers = entrants.map((entrant, id) => {
      const vehicle = new Vehicle(track, { ...BUGGIES[entrant.buggy].stats });
      // With no computers to pass on the way, players start side by side in pairs.
      vehicle.reset(MODES[rules.mode].computers ? track.gridPose(id) : track.gridPose(id, id >> 1));
      return {
        ...entrant, id, vehicle, progress: vehicle.s - track.length, place: id + 1, finished: false, time: 0,
        bestLap: 0, lapStart: 0, items: [], itemDelay: 0, shield: 0,
      };
    });
    this.items = new ItemWorld(track, this.racers, (e) => this.events.push(e), random, (a, b) => this.friends(a, b));
    this.ai = this.racers.map((r) => new AiDriver(track, r, random, r.player ? 'medium' : rules.level, this.racers, (a, b) => this.friends(a, b)));
  }

  /** Players on the same side: their items leave each other alone. */
  friends(a: number, b: number) {
    return a !== b && MODES[this.rules.mode].friends && !!this.racers[a]?.player && !!this.racers[b]?.player;
  }

  lapOf(racer: Racer) {
    return Math.min(dimensions.laps, Math.max(1, Math.floor(racer.progress / this.length) + 1));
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
    const leader = Math.max(...this.racers.filter((r) => r.player).map((r) => r.progress), -Infinity);

    for (const racer of this.racers) {
      const { vehicle } = racer;
      racer.itemDelay = Math.max(0, racer.itemDelay - dt);
      racer.shield = Math.max(0, racer.shield - dt);
      const human = racer.player !== null && !racer.finished ? inputs.get(racer.player) : undefined;
      const spec = BUGGIES[racer.buggy].stats;
      vehicle.stats.speed = human ? spec.speed : spec.speed * this.ai[racer.id].pace(leader === -Infinity ? racer.progress : leader);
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
        const force = collideVehicles(this.racers[i].vehicle, this.racers[j].vehicle);
        const p = this.racers[i].vehicle.current.position;
        if (force > 3) this.events.push({ type: 'bump', racer: i, by: j, x: p.x, y: p.y, z: p.z, n: Math.round(force) });
      }
    }
    if (!held) this.items.step(dt);
    this.rank();
    this.checkOver();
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
    if (after >= dimensions.laps) {
      racer.finished = true;
      racer.time = this.clock;
      this.say('finish', this.racers.filter((r) => r.finished).length, racer);
    } else {
      this.say('lap', after + 1, racer);
    }
  }

  private rank() {
    const order = [...this.racers].sort((a, b) => (a.finished && b.finished ? a.time - b.time : a.finished ? -1 : b.finished ? 1 : b.progress - a.progress));
    order.forEach((r, i) => (r.place = i + 1));
  }

  private checkOver() {
    if (this.phase !== 'racing') return;
    const humans = this.racers.filter((r) => r.player);
    const done = humans.filter((r) => r.finished);
    if (done.length > 0 && this.firstHumanDone === 0) this.firstHumanDone = this.clock;
    const waitedEnough = this.firstHumanDone > 0 && this.clock > this.firstHumanDone + 45;
    if (humans.length > 0 && (done.length === humans.length || waitedEnough)) this.phase = 'done';
  }

  /** Final or, for those still driving, estimated times in finishing order. */
  results() {
    return [...this.racers]
      .sort((a, b) => a.place - b.place)
      .map((r) => ({
        id: r.id, name: r.name, player: r.player, buggy: r.buggy, driver: r.driver, bestLap: r.bestLap, estimated: !r.finished,
        time: r.finished ? r.time : (this.clock * this.length * dimensions.laps) / Math.max(r.progress, 1),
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
