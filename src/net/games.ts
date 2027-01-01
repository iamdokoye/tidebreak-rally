import { Quaternion, Vector3 } from 'three';
import { dimensions } from '../config';
import { angleDelta, lerp } from '../core/math';
import { noInput, type DriveInput } from '../input/types';
import type { Thing } from '../race/items';
import { fillGrid, Race, stageGrid, type Entrant, type RaceEvent } from '../race/race';
import type { Tune } from '../race/loadout';
import { cleanRules, defaultRules, type Rules, type Twist } from '../race/rules';
import type { Vehicle } from '../physics/vehicle';
import type { Track } from '../track/track';
import { applyMeta, packInput, packMeta, packThing, unpackInput, unpackThing, type Link, type Message, type Player } from './protocol';

/** A race as this browser runs it: on its own, as host, or as guest. */
export interface Game {
  readonly race: Race;
  readonly me: number;
  step(dt: number, input: DriveInput | null): void;
  /** One-off moments since the last call. */
  takeEvents(): RaceEvent[];
  respawn(): void;
}

/** Tunes are for races on your own so far: nothing sent between players carries one, so rooms run cars as they come. */
export const entrant = (p: Player & { tune?: Tune }): Entrant => ({ name: p.name, buggy: p.buggy, driver: p.driver, player: p.id, ...(p.tune && { tune: p.tune }) });

/** Inputs the host likes to have waiting, to ride out uneven delivery. */
const CUSHION = 3;
/** Steps without a word before the computer drives for them. */
const AWAY = 30;

interface Guest {
  id: string;
  racer: number;
  link: Link;
  queue: Map<number, DriveInput>;
  ack: number;
  flowing: boolean;
  loaded: boolean;
  late: number;
  credit: number;
}

/** Runs the real race, alone or with guests. A guest's buggy goes to the computer whenever they are away. */
export class HostGame implements Game {
  readonly race: Race;
  readonly me: number;
  readonly seed = Math.floor(Math.random() * 1e9);
  readonly entrants: Entrant[];
  private guests = new Map<string, Guest>();
  private outbox: RaceEvent[] = [];
  private steps = 0;

  constructor(track: Track, private players: (Player & { tune?: Tune })[], private tuning: unknown = {}, readonly rules: Rules = defaultRules(), twist?: Twist) {
    this.entrants = twist ? stageGrid(entrant(players[0]), this.seed, rules, twist) : fillGrid(players.map(entrant), this.seed, rules);
    this.race = new Race(track, this.entrants, this.seed, rules, twist);
    this.me = this.race.racers.findIndex((r) => r.player === players[0].id);
  }

  /** Whether this player has a buggy in this race. */
  has(id: string) {
    return this.players.some((p) => p.id === id);
  }

  /** Seat a guest, at the start or on their way back in. */
  connect(id: string, link: Link) {
    if (!this.has(id)) return;
    const racer = this.race.racers.findIndex((r) => r.player === id);
    this.guests.set(id, { id, racer, link, queue: new Map(), ack: 0, flowing: false, loaded: false, late: 0, credit: 20 });
    link.send({ t: 'start', seed: this.seed, entrants: this.entrants, rules: this.rules, you: id, tuning: this.tuning });
    const down = this.race.breakage.down();
    if (down.length) link.send({ t: 'events', list: down.map(({ k, by, at }) => this.race.smashed(k, by, at)) });
  }

  disconnect(id: string) {
    this.guests.delete(id);
  }

  receive(id: string, m: Message) {
    const guest = this.guests.get(id);
    if (!guest) return;
    if (m.t === 'input' && Array.isArray(m.list) && Number.isInteger(m.first)) {
      m.list.slice(0, 60).forEach((packed, i) => {
        if (m.first + i > guest.ack && guest.queue.size < 120) guest.queue.set(m.first + i, unpackInput(packed));
      });
    }
    if (m.t === 'ready') guest.loaded = true;
    if (m.t === 'respawn') this.putBack(guest.racer);
  }

  /** `input` is null while this player is away, and the computer drives. */
  step(dt: number, input: DriveInput | null) {
    const inputs = new Map<string, DriveInput | DriveInput[]>();
    if (input) inputs.set(this.players[0].id, input);
    for (const guest of this.guests.values()) {
      const theirs = this.nextInputs(guest);
      if (theirs) inputs.set(guest.id, theirs);
      this.race.racers[guest.racer].vehicle.drawOffset.multiplyScalar(Math.exp(-7 * dt));
    }
    const from = this.race.events.length;
    this.race.step(dt, inputs);
    if (!this.guests.size) return;
    this.outbox.push(...this.race.events.slice(from));
    if (this.outbox.length) {
      for (const { link } of this.guests.values()) link.send({ t: 'events', list: this.outbox });
      this.outbox = [];
    }
    // 30 a second, or 20 in a full room to spare the host's upload.
    if (++this.steps % (this.guests.size > 4 ? 3 : 2)) return;
    const { race } = this;
    const cars = race.racers.map((r) => r.vehicle.save());
    const meta = race.racers.map(packMeta);
    const things = race.items.things.map(packThing);
    for (const { link, ack } of this.guests.values()) {
      link.send({ t: 'snap', n: this.steps, clock: race.clock, phase: race.phase, ack, cars, meta, things, capsules: race.items.capsules }, true);
    }
  }

  /**
   * A guest's next steps, or null when they have been silent long enough for the computer to take over.
   * Every input is played once and in order, however unevenly they arrive, so the guest's own prediction stays exact.
   */
  private nextInputs(g: Guest): DriveInput[] | null {
    // They cannot play more steps than time has passed.
    g.credit = Math.min(g.credit + 1, 40);
    if (g.queue.size === 0) g.flowing = false;
    else if (g.queue.size >= CUSHION) g.flowing = true;
    if (!g.flowing) return ++g.late > AWAY ? null : [];
    g.late = 0;
    const count = Math.min(g.queue.size > 20 ? 4 : g.queue.size > CUSHION + 3 ? 2 : 1, g.credit);
    g.credit -= count;
    const order = [...g.queue.keys()].sort((x, y) => x - y).slice(0, count);
    return order.map((seq) => {
      const input = g.queue.get(seq)!;
      g.queue.delete(seq);
      g.ack = seq;
      return input;
    });
  }

  /** Hold the start for guests who are still loading. */
  get waitingFor(): string | null {
    const slow = [...this.guests.values()].filter((g) => !g.loaded);
    if (slow.length > 1) return `${slow.length} players`;
    return slow.length ? (this.players.find((p) => p.id === slow[0].id)?.name ?? null) : null;
  }

  takeEvents() {
    return this.race.events.splice(0);
  }

  respawn() {
    this.putBack(this.me);
  }

  /** Someone flattened has to wait it out. */
  private putBack(n: number) {
    const racer = this.race.racers[n];
    if (racer.knockLeft <= 0) racer.vehicle.respawn();
  }
}

interface Snapshot {
  clock: number;
  things: Thing[];
}

/** Another racer as last reported, to carry forward from. */
interface Report {
  clock: number;
  position: Vector3;
  rotation: Quaternion;
  velocity: Vector3;
  gain: Vector3;
  turning: Vector3;
  /** Height of the body over the ground. */
  ride: number;
  resets: number;
}

/** Longest any other racer is carried forward on their last known motion, in seconds. */
const AHEAD = 0.3;

/**
 * The guest's side. Its own buggy answers the controls at once and is corrected when the host disagrees.
 * Everyone else is carried forward from the last report to this same moment, so nobody is seen where they
 * used to be; whatever that guess got wrong melts away over a few frames.
 */
export class GuestGame implements Game {
  readonly race: Race;
  readonly me: number;
  /** Seconds since the host was last heard. */
  silence = 0;
  corrections = 0;
  private seq = 0;
  private pending: { seq: number; input: DriveInput; sent: number; clock: number; x: number; y: number; z: number; stored: number }[] = [];
  private unsent: number[][] = [];
  private recent: number[][] = [];
  private snapshots: Snapshot[] = [];
  private newest = -1;
  private reports: (Report | null)[];
  private time = 0;
  private lead = 0;
  private lastCount = 9;
  private qa = new Quaternion();
  private axis = new Vector3();

  constructor(track: Track, start: Extract<Message, { t: 'start' }>, private link: Link) {
    this.race = new Race(track, start.entrants, start.seed, cleanRules(start.rules));
    this.reports = this.race.racers.map(() => null);
    this.me = Math.max(0, this.race.racers.findIndex((r) => r.player === start.you));
  }

  private get mine() {
    return this.race.racers[this.me];
  }

  /** While the player drives. After the finish the host's computer takes over, and nobody drives while flattened. */
  private get predicting() {
    return !this.mine.finished && this.mine.knockLeft <= 0 && this.race.phase !== 'done';
  }

  receive(m: Message) {
    if (m.t === 'events' && Array.isArray(m.list)) this.race.events.push(...m.list.filter((e) => e.type !== 'count' && e.type !== 'go' && (e.type !== 'smash' || this.race.breakage.learn(e.n!, e.racer, e.at!))));
    if (m.t !== 'snap' || m.cars.length !== this.race.racers.length) return;
    this.silence = 0;
    if (m.n <= this.newest) return;
    this.newest = m.n;
    const { race } = this;
    this.snapshots.push({ clock: m.clock, things: m.things.map(unpackThing) });
    if (this.snapshots.length > 3) this.snapshots.shift();
    race.racers.forEach((r, i) => applyMeta(r, m.meta[i]));
    race.items.capsules = m.capsules;

    // Run the local clock ahead by the round trip, so inputs made now land on the matching host step.
    const sample = this.pending.find((p) => p.seq === m.ack);
    if (sample) this.lead += (this.time - sample.sent - this.lead) * (this.lead === 0 ? 1 : 0.1);
    const want = m.clock + this.lead;
    race.clock = Math.abs(want - race.clock) > 0.25 ? want : race.clock + (want - race.clock) * 0.1;
    race.phase = m.phase === 'done' ? 'done' : race.clock < 0 ? 'countdown' : 'racing';
    m.cars.forEach((car, i) => {
      if (i === this.me && this.predicting) this.reconcile(car, m.ack);
      else this.report(i, car, m.clock);
    });
  }

  /** Compare what the host says happened with what was predicted; if they differ, rewind and replay. */
  private reconcile(state: number[], ack: number) {
    const { vehicle } = this.mine;
    const guess = this.pending.find((p) => p.seq === ack);
    this.pending = this.pending.filter((p) => p.seq > ack);
    const same = guess && Math.hypot(guess.x - state[0], guess.y - state[1], guess.z - state[2]) < 0.03;
    if (same && vehicle.stun === state[25] && Math.abs(guess.stored - state[23]) < 0.03) return;
    const before = vehicle.current.position.clone();
    vehicle.load(state);
    const { track, breakage, clock } = this.race;
    if (guess) breakage.rewind(this.me, guess.clock);
    for (const p of this.pending) {
      track.clock = p.clock;
      vehicle.step(p.input, dimensions.timestep);
      ({ x: p.x, y: p.y, z: p.z } = vehicle.current.position);
      p.stored = vehicle.boost.stored;
    }
    track.clock = clock;
    // Keep drawing it where it was and let the difference melt away.
    vehicle.drawOffset.add(before.sub(vehicle.current.position));
    if (vehicle.drawOffset.length() > 7) vehicle.drawOffset.set(0, 0, 0);
    this.corrections++;
  }

  step(dt: number, asked: DriveInput | null) {
    if (this.newest < 0) return; // nothing heard from the host yet
    const input = asked ?? noInput();
    const { race } = this;
    this.time += dt;
    this.silence += dt;
    race.clock += dt;
    if (race.phase === 'countdown') {
      const count = Math.ceil(-race.clock);
      if (count < this.lastCount && count > 0 && count <= 3) race.events.push({ type: 'count', n: count, racer: -1, x: 0, y: 0, z: 0 });
      this.lastCount = count;
      if (race.clock >= 0 && this.newest >= 0) {
        race.phase = 'racing';
        race.events.push({ type: 'go', racer: -1, x: 0, y: 0, z: 0 });
      }
    }

    const packed = packInput(input);
    this.seq++;
    this.unsent.push(packed);
    if (this.unsent.length >= 2) {
      // Each one goes out several times over, so a lost packet costs nothing.
      this.recent.push(...this.unsent);
      this.unsent = [];
      if (this.recent.length > 10) this.recent.splice(0, this.recent.length - 10);
      this.link.send({ t: 'input', first: this.seq - this.recent.length + 1, list: this.recent }, true);
    }
    if (this.predicting && this.newest >= 0) {
      const { vehicle } = this.mine;
      let used = unpackInput(packed);
      if (race.phase === 'countdown') used = { ...noInput(), steer: used.steer };
      vehicle.step(used, dt);
      vehicle.drawOffset.multiplyScalar(Math.exp(-9 * dt));
      const { x, y, z } = vehicle.current.position;
      this.pending.push({ seq: this.seq, input: used, sent: this.time, clock: race.clock, x, y, z, stored: vehicle.boost.stored });
    } else if (this.mine.knockLeft > 0) {
      // Kept for when they are back: the host plays these from the moment it lets them go.
      const { x, y, z } = this.mine.vehicle.current.position;
      this.pending.push({ seq: this.seq, input: unpackInput(packed), sent: this.time, clock: race.clock, x, y, z, stored: -1 });
    }
    if (this.pending.length > 90) this.pending.shift();
    this.carryOn(dt);
  }

  /** News of another racer: start again from there, and keep drawing them where they were. */
  private report(n: number, car: number[], clock: number) {
    const { vehicle } = this.race.racers[n];
    const { current, previous } = vehicle;
    const last = this.reports[n];
    const before = this.axis.copy(current.position).clone();
    const facing = current.rotation.clone();
    const spin = [...current.spin];
    vehicle.load(car);
    if (last) current.spin = spin; // turned here, by speed
    const position = current.position.clone();
    const velocity = vehicle.velocity.clone();
    const gain = new Vector3();
    const steady = last && last.resets === vehicle.resets;
    if (steady && clock > last.clock) gain.copy(velocity).sub(last.velocity).divideScalar(clock - last.clock).clampLength(0, 25).lerp(last.gain, 0.4);
    const ride = vehicle.groundedWheels > 0 || !last ? position.y - this.race.track.surfaceHeight(position.x, position.y + 1, position.z) : last.ride;
    const now: Report = { clock, position, rotation: current.rotation.clone(), velocity, gain, turning: vehicle.angular.clone(), ride, resets: vehicle.resets };
    this.reports[n] = now;
    this.place(vehicle, now);
    if (!steady) {
      previous.position.copy(current.position);
      previous.rotation.copy(current.rotation);
      vehicle.drawOffset.set(0, 0, 0);
      return;
    }
    current.rotation.copy(facing);
    const off = before.sub(current.position);
    previous.position.sub(off);
    vehicle.drawOffset.add(off);
    if (vehicle.drawOffset.length() > 7) vehicle.drawOffset.set(0, 0, 0);
  }

  /** Where they should be at this moment, going by how they were moving. */
  private place(vehicle: Vehicle, r: Report) {
    const t = Math.min(AHEAD, Math.max(0, this.race.clock - r.clock));
    const p = vehicle.current.position.copy(r.position).addScaledVector(r.velocity, t).addScaledVector(r.gain, (t * t) / 2);
    p.y = Math.max(p.y, this.race.track.surfaceHeight(p.x, Math.max(p.y, r.position.y) + 1, p.z) + Math.min(r.ride, 1));
    const speed = r.turning.length();
    this.qa.identity();
    if (speed > 1e-3) this.qa.setFromAxisAngle(this.axis.copy(r.turning).divideScalar(speed), speed * t);
    this.qa.multiply(r.rotation);
  }

  private carryOn(dt: number) {
    this.race.racers.forEach((racer, n) => {
      const report = this.reports[n];
      if (!report || (n === this.me && this.predicting)) return;
      const { vehicle } = racer;
      const { current, previous } = vehicle;
      previous.position.copy(current.position);
      previous.rotation.copy(current.rotation);
      previous.wheelAngle = current.wheelAngle;
      previous.compression = [...current.compression];
      previous.spin = [...current.spin];
      this.place(vehicle, report);
      current.rotation.slerp(this.qa, 0.4);
      for (let w = 0; w < 4; w++) current.spin[w] += (vehicle.forwardSpeed / dimensions.wheelRadius) * dt;
      vehicle.drawOffset.multiplyScalar(Math.exp(-10 * dt));
      vehicle.placeWheels();
    });

    const [a, b] = this.snapshots.slice(-2);
    if (!b) return;
    const k = Math.min(AHEAD, Math.max(0, this.race.clock - a.clock)) / (b.clock - a.clock || 1);
    this.race.items.things = b.things.map((t) => {
      const was = a.things.find((o) => o.id === t.id);
      if (!was) return t;
      const same = was.state === t.state;
      return {
        ...t, x: lerp(was.x, t.x, k), y: lerp(was.y, t.y, same ? k : 1), z: lerp(was.z, t.z, k), heading: was.heading + angleDelta(was.heading, t.heading) * k,
        age: lerp(was.age, t.age, k), clock: same ? Math.max(0, lerp(was.clock, t.clock, k)) : t.clock, reach: same ? lerp(was.reach, t.reach, k) : t.reach,
      };
    });
  }

  /** Everything is built: the host may start. */
  loaded() {
    this.race.events = [];
    this.link.send({ t: 'ready' });
  }

  get started() {
    return this.newest >= 0;
  }

  takeEvents() {
    return this.race.events.splice(0);
  }

  respawn() {
    this.link.send({ t: 'respawn' });
  }
}
