import { Quaternion } from 'three';
import { dimensions } from '../config';
import { angleDelta, lerp } from '../core/math';
import { noInput, type DriveInput } from '../input/types';
import type { Thing } from '../race/items';
import { fillGrid, Race, type Entrant, type RaceEvent } from '../race/race';
import { cleanRules, defaultRules, type Rules } from '../race/rules';
import type { CoralRun } from '../track/coralRun';
import { applyMeta, packCar, packInput, packMeta, packThing, unpackInput, unpackThing, type Link, type Message, type Player } from './protocol';

/** A race as this browser runs it: on its own, as host, or as guest. */
export interface Game {
  readonly race: Race;
  readonly me: number;
  step(dt: number, input: DriveInput | null): void;
  /** One-off moments since the last call. */
  takeEvents(): RaceEvent[];
  respawn(): void;
}

export const entrant = (p: Player): Entrant => ({ name: p.name, buggy: p.buggy, driver: p.driver, player: p.id });

const SEND_EVERY = 3; // steps, so 20 snapshots a second
/** Inputs the host likes to have waiting, to ride out uneven delivery. */
const CUSHION = 3;
/** Steps without a word before the computer drives for them. */
const AWAY = 30;

/** Runs the real race, alone or with a guest. The guest's buggy goes to the computer whenever they are away. */
export class HostGame implements Game {
  readonly race: Race;
  readonly me: number;
  readonly seed = Math.floor(Math.random() * 1e9);
  readonly entrants: Entrant[];
  private guest: { id: string; link: Link; queue: Map<number, DriveInput>; ack: number; flowing: boolean; loaded: boolean; late: number; credit: number } | null = null;
  private outbox: RaceEvent[] = [];
  private steps = 0;

  constructor(track: CoralRun, private players: Player[], private tuning: unknown = {}, readonly rules: Rules = defaultRules()) {
    this.entrants = fillGrid(players.map(entrant), this.seed, rules);
    this.race = new Race(track, this.entrants, this.seed, rules);
    this.me = this.race.racers.findIndex((r) => r.player === players[0].id);
  }

  /** Seat a guest, at the start or on their way back in. */
  connect(id: string, link: Link) {
    if (!this.players.some((p) => p.id === id)) return;
    this.guest = { id, link, queue: new Map(), ack: 0, flowing: false, loaded: false, late: 0, credit: 20 };
    this.outbox = [];
    link.send({ t: 'start', seed: this.seed, entrants: this.entrants, rules: this.rules, you: id, tuning: this.tuning });
  }

  disconnect() {
    this.guest = null;
  }

  receive(m: Message) {
    const { guest } = this;
    if (!guest) return;
    if (m.t === 'input' && Array.isArray(m.list) && Number.isInteger(m.first)) {
      m.list.slice(0, 60).forEach((packed, i) => {
        if (m.first + i > guest.ack && guest.queue.size < 120) guest.queue.set(m.first + i, unpackInput(packed));
      });
    }
    if (m.t === 'ready') guest.loaded = true;
    if (m.t === 'respawn') this.race.racers.find((r) => r.player === guest.id)?.vehicle.respawn();
  }

  /** `input` is null while this player is away, and the computer drives. */
  step(dt: number, input: DriveInput | null) {
    const inputs = new Map<string, DriveInput | DriveInput[]>();
    if (input) inputs.set(this.players[0].id, input);
    if (this.guest) {
      const theirs = this.nextInputs();
      if (theirs) inputs.set(this.guest.id, theirs);
      this.race.racers.find((r) => r.player === this.guest!.id)?.vehicle.drawOffset.multiplyScalar(Math.exp(-7 * dt));
    }
    const from = this.race.events.length;
    this.race.step(dt, inputs);
    if (!this.guest) return;
    this.outbox.push(...this.race.events.slice(from));
    if (++this.steps % SEND_EVERY) return;
    const { race, guest } = this;
    guest.link.send(
      {
        t: 'snap', n: this.steps, clock: race.clock, phase: race.phase, ack: guest.ack,
        cars: race.racers.map((r) => packCar(r, r.player === guest.id)), meta: race.racers.map(packMeta),
        things: race.items.things.map(packThing), capsules: race.items.capsules.map((c) => Math.round(c * 100) / 100), events: this.outbox,
      },
      true,
    );
    this.outbox = [];
  }

  /**
   * The guest's next steps, or null when they have been silent long enough for the computer to take over.
   * Every input is played once and in order, however unevenly they arrive, so the guest's own prediction stays exact.
   */
  private nextInputs(): DriveInput[] | null {
    const g = this.guest!;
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

  /** Hold the start for a guest who is still loading. */
  get waitingFor(): string | null {
    const { guest } = this;
    return guest && !guest.loaded ? (this.players.find((p) => p.id === guest.id)?.name ?? null) : null;
  }

  takeEvents() {
    return this.race.events.splice(0);
  }

  respawn() {
    this.race.racers[this.me].vehicle.respawn();
  }
}

interface Snapshot {
  clock: number;
  cars: number[][];
  things: Thing[];
}

/** How far in the past the other racers are drawn, so there is always a next position to move towards. */
const DELAY = 0.12;

/**
 * The guest's side. Its own buggy answers the controls at once and is corrected
 * when the host disagrees; everyone else is played back smoothly from snapshots.
 */
export class GuestGame implements Game {
  readonly race: Race;
  readonly me: number;
  /** Seconds since the host was last heard. */
  silence = 0;
  corrections = 0;
  private seq = 0;
  private pending: { seq: number; input: DriveInput; sent: number; x: number; y: number; z: number }[] = [];
  private unsent: number[][] = [];
  private recent: number[][] = [];
  private snapshots: Snapshot[] = [];
  private newest = -1;
  private viewClock = -Infinity;
  private time = 0;
  private lead = 0;
  private lastCount = 9;
  private qa = new Quaternion();
  private qb = new Quaternion();

  constructor(track: CoralRun, start: Extract<Message, { t: 'start' }>, private link: Link) {
    this.race = new Race(track, start.entrants, start.seed, cleanRules(start.rules));
    this.me = Math.max(0, this.race.racers.findIndex((r) => r.player === start.you));
  }

  private get mine() {
    return this.race.racers[this.me];
  }

  /** While the player drives. After the finish the host's computer takes over. */
  private get predicting() {
    return !this.mine.finished && this.race.phase !== 'done';
  }

  receive(m: Message) {
    if (m.t !== 'snap') return;
    this.silence = 0;
    // Late arrivals are only good for their events.
    this.race.events.push(...m.events.filter((e) => e.type !== 'count' && e.type !== 'go'));
    if (m.n <= this.newest) return;
    this.newest = m.n;
    const { race } = this;
    this.snapshots.push({ clock: m.clock, cars: m.cars, things: m.things.map(unpackThing) });
    if (this.snapshots.length > 24) this.snapshots.shift();
    race.racers.forEach((r, i) => applyMeta(r, m.meta[i]));
    race.items.capsules = m.capsules;

    // Run the local clock ahead by the round trip, so inputs made now land on the matching host step.
    const sample = this.pending.find((p) => p.seq === m.ack);
    if (sample) this.lead += (this.time - sample.sent - this.lead) * (this.lead === 0 ? 1 : 0.1);
    const want = m.clock + this.lead;
    race.clock = Math.abs(want - race.clock) > 0.25 ? want : race.clock + (want - race.clock) * 0.1;
    race.phase = m.phase === 'done' ? 'done' : race.clock < 0 ? 'countdown' : 'racing';
    if (this.predicting) this.reconcile(m.cars[this.me], m.ack);
  }

  /** Compare what the host says happened with what was predicted; if they differ, rewind and replay. */
  private reconcile(state: number[], ack: number) {
    const { vehicle } = this.mine;
    const guess = this.pending.find((p) => p.seq === ack);
    this.pending = this.pending.filter((p) => p.seq > ack);
    const same = guess && Math.hypot(guess.x - state[0], guess.y - state[1], guess.z - state[2]) < 0.03;
    if (same && vehicle.stun === state[26] && Math.abs(vehicle.boost.stored - state[24]) < 0.6) return;
    const before = vehicle.current.position.clone();
    vehicle.load(state);
    for (const p of this.pending) {
      vehicle.step(p.input, dimensions.timestep);
      ({ x: p.x, y: p.y, z: p.z } = vehicle.current.position);
    }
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
      this.pending.push({ seq: this.seq, input: used, sent: this.time, x, y, z });
      if (this.pending.length > 90) this.pending.shift();
    }
    this.playBack(dt);
  }

  private playBack(dt: number) {
    const list = this.snapshots;
    if (list.length < 2) return;
    const goal = list[list.length - 1].clock - DELAY;
    this.viewClock += dt;
    if (Math.abs(goal - this.viewClock) > 0.5) this.viewClock = goal;
    else this.viewClock += (goal - this.viewClock) * 0.05;
    let i = list.length - 2;
    while (i > 0 && list[i].clock > this.viewClock) i--;
    const a = list[i];
    const b = list[i + 1];
    const k = Math.min(1.5, Math.max(0, (this.viewClock - a.clock) / (b.clock - a.clock || 1)));

    this.race.racers.forEach((r, n) => {
      if (n === this.me && this.predicting) return;
      const { vehicle } = r;
      const from = a.cars[n];
      const to = b.cars[n];
      vehicle.previous.position.copy(vehicle.current.position);
      vehicle.previous.rotation.copy(vehicle.current.rotation);
      vehicle.previous.wheelAngle = vehicle.current.wheelAngle;
      vehicle.previous.compression = [...vehicle.current.compression];
      vehicle.previous.spin = [...vehicle.current.spin];
      vehicle.load(to);
      const jumped = to[32] !== from[32]; // put back on the track: do not slide across the map
      if (!jumped) {
        const p = vehicle.current.position;
        p.set(lerp(from[0], to[0], k), lerp(from[1], to[1], k), lerp(from[2], to[2], k));
        vehicle.current.rotation.slerpQuaternions(this.qa.fromArray(from, 3).normalize(), this.qb.fromArray(to, 3).normalize(), Math.min(k, 1));
        for (let w = 0; w < 4; w++) {
          vehicle.current.compression[w] = lerp(from[42 + w], to[42 + w], k);
          vehicle.current.spin[w] = lerp(from[46 + w], to[46 + w], k);
        }
      }
      if (jumped || vehicle.previous.position.distanceTo(vehicle.current.position) > 8) vehicle.previous.position.copy(vehicle.current.position);
      vehicle.drawOffset.multiplyScalar(Math.exp(-6 * dt));
      vehicle.placeWheels();
    });
    this.race.items.things = b.things.map((t) => {
      const was = a.things.find((o) => o.id === t.id);
      if (!was) return t;
      const same = was.state === t.state;
      return {
        ...t, x: lerp(was.x, t.x, k), y: lerp(was.y, t.y, k), z: lerp(was.z, t.z, k), heading: was.heading + angleDelta(was.heading, t.heading) * k,
        age: lerp(was.age, t.age, k), clock: same ? lerp(was.clock, t.clock, k) : t.clock, reach: same ? lerp(was.reach, t.reach, k) : t.reach,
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
