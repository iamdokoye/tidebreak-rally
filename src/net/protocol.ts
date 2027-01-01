import { clamp } from '../core/math';
import { noInput, type DriveInput } from '../input/types';
import { ITEMS, type Item, type Thing } from '../race/items';
import type { Entrant, Phase, RaceEvent, Racer } from '../race/race';
import { BUGGIES, DRIVERS } from '../race/roster';
import type { Rules } from '../race/rules';

export interface Player {
  /** Random per browser tab, so a dropped player gets their seat back. */
  id: string;
  name: string;
  buggy: number;
  driver: number;
}

/** A player as the lobby shows them. */
export interface Seat extends Player {
  /** How much of the track has loaded, 0 to 1. Below 0: not connected. */
  load: number;
}

/** Most people in one room. */
export const SEATS = 8;

export type Message =
  /** `back` is a dropped player returning, not a second tab with the same id. */
  | { t: 'hello'; player: Player; back?: boolean }
  /** `connecting` counts people whose connection is still being made. */
  | { t: 'lobby'; players: Seat[]; rules: Rules; racing: boolean; connecting: number }
  | { t: 'load'; share: number }
  | { t: 'full' }
  | { t: 'start'; seed: number; entrants: Entrant[]; rules: Rules; you: string; tuning: unknown }
  | { t: 'snap'; n: number; clock: number; phase: Phase; ack: number; cars: number[][]; meta: number[][]; things: number[][]; capsules: number[] }
  /** Sent on the channel that never loses anything. */
  | { t: 'events'; list: RaceEvent[] }
  | { t: 'input'; first: number; list: number[][] }
  | { t: 'ready' }
  | { t: 'respawn' }
  | { t: 'again' }
  | { t: 'menu' }
  | { t: 'ping' }
  | { t: 'bye' };

/** One player-to-player connection. `live` messages may arrive out of order; the rest never do. */
export interface Link {
  send(message: Message, live?: boolean): void;
  onMessage: (message: Message) => void;
  onClose: () => void;
  close(): void;
}

export const packInput = (i: DriveInput): number[] => [
  Math.round(i.throttle * 100), Math.round(i.brake * 100), Math.round(i.steer * 200), (i.drift ? 1 : 0) | (i.boost ? 2 : 0) | (i.item ? 4 : 0) | (i.hop ? 8 : 0) | (i.back ? 16 : 0) | (i.swap ? 32 : 0),
];

/** Also used locally, so both ends simulate exactly the same rounded values. */
export const unpackInput = (n: unknown): DriveInput => {
  if (!Array.isArray(n) || n.length !== 4 || !n.every(Number.isFinite)) return noInput();
  return { throttle: clamp(n[0] / 100, 0, 1), brake: clamp(n[1] / 100, 0, 1), steer: clamp(n[2] / 200, -1, 1), drift: !!(n[3] & 1), boost: !!(n[3] & 2), item: !!(n[3] & 4), hop: !!(n[3] & 8), back: !!(n[3] & 16), swap: !!(n[3] & 32) };
};

const round = (v: number, places: number) => Math.round(v * places) / places;
/** Up to three items as one number, a base-16 digit each. */
const packItems = (items: Item[]) => items.reduce((n, item, i) => n + ITEMS.indexOf(item) * 16 ** i, 0);
const unpackItems = (n: number) => [n % 16, Math.floor(n / 16) % 16, Math.floor(n / 256) % 16].filter((i) => i > 0 && i < ITEMS.length).map((i) => ITEMS[i]);
export const packMeta = (r: Racer) => [r.progress, r.place, +r.finished, r.time, r.bestLap, packItems(r.items), r.itemDelay, r.shield, r.surge, r.out, r.by, r.knocks, r.knockLeft].map((v) => round(v, 1e3));
export function applyMeta(r: Racer, m: number[]) {
  [r.progress, r.place, , r.time, r.bestLap, , r.itemDelay, r.shield, r.surge, r.out, r.by, r.knocks, r.knockLeft] = m;
  r.finished = m[2] === 1;
  r.items = unpackItems(m[5]);
}

const KINDS = ['emp', 'decoy', 'mine', 'drone', 'disc', 'frost', 'scrap', 'fire'] as const;
export const packThing = (t: Thing) => [t.id, KINDS.indexOf(t.kind), t.owner, t.target, t.x, t.y, t.z, t.heading, t.age, t.state, t.clock, t.reach, t.vx, t.vy, t.vz, t.dir, t.lane].map((v) => round(v, 1e3));
export const unpackThing = (n: number[]): Thing => ({
  id: n[0], kind: KINDS[n[1]], owner: n[2], target: n[3], x: n[4], y: n[5], z: n[6], heading: n[7], age: n[8], state: n[9] as Thing['state'], clock: n[10], reach: n[11], vx: n[12], vy: n[13], vz: n[14], dir: n[15] as Thing['dir'], lane: n[16],
});

export const cleanSeat = (raw: unknown): Seat => {
  const load = Number((raw as Partial<Seat> | null)?.load);
  return { ...cleanPlayer(raw), load: Number.isFinite(load) ? clamp(load, -1, 1) : 0 };
};

/** Never trust what arrives from another browser. */
export function cleanPlayer(raw: unknown): Player {
  const p = (raw ?? {}) as Partial<Player>;
  const index = (v: unknown, count: number) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < count ? (v as number) : 0);
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, max) : '');
  return { id: text(p.id, 24) || 'guest', name: text(p.name, 12) || 'Racer', buggy: index(p.buggy, BUGGIES.length), driver: index(p.driver, DRIVERS.length) };
}

// ---- Fast messages as bytes ---------------------------------------------------
// A room of eight sends seven copies of every snapshot, so each value gets only the bytes it needs.

type Field = 'f' | 'b' | number; // a 32-bit float, a small whole number, or a 16-bit number at this many steps per unit
const REST = 500;
/** One per value of `Vehicle.save()`. */
const CAR: Field[] = [
  'f', 'f', 'f', 32000, 32000, 32000, 32000, 250, 250, 250, 1000, 1000, 1000, // position, rotation, velocity, turning
  10000, 'b', 10000, 250, 250, // steer, drift, speeds
  'b', REST, 'b', REST, REST, 'b', REST, REST, REST, 'f', 'f', // wheels down, air time, boost, stun, place on the track
  1, 1, 250, 1, 1, 1, 10000, 'b', 2000, // counters, throttle, brake, wheel angle
  5000, 5000, 5000, 5000, 'f', 'f', 'f', 'f', 'b', REST, 'b', 2000, // suspension, wheel spin, surface, boost, pull
];
/** Values only the owner needs, for replaying their own steps. */
const PRIVATE = new Set([22, 26, 28, 43, 44, 45]);
const META: Field[] = ['f', 'b', 'b', 'f', 'f', 1, REST, REST, REST, 'f', 'b', 'b', REST];
const THING: Field[] = [1, 'b', 'b', 'b', 'f', 'f', 'f', 2000, 100, 'b', 200, 100, 100, 100, 100, 'b', 100];
const PHASES: Phase[] = ['countdown', 'racing', 'done'];

class Bytes {
  at = 0;
  constructor(readonly view: DataView) {}
  put(field: Field, v: number) {
    if (field === 'f') this.view.setFloat32(this.at, v);
    else if (field === 'b') this.view.setInt8(this.at, v);
    else this.view.setInt16(this.at, clamp(Math.round(v * field), -32768, 32767));
    this.at += field === 'f' ? 4 : field === 'b' ? 1 : 2;
  }
  take(field: Field) {
    const at = this.at;
    this.at += field === 'f' ? 4 : field === 'b' ? 1 : 2;
    return field === 'f' ? this.view.getFloat32(at) : field === 'b' ? this.view.getInt8(at) : this.view.getInt16(at) / field;
  }
}
const scratch = new Bytes(new DataView(new ArrayBuffer(16384)));

type Snap = Extract<Message, { t: 'snap' }>;
type Inputs = Extract<Message, { t: 'input' }>;

/** `me` is the racer who gets their own state in full. */
export function encodeSnap(m: Snap, me: number): ArrayBuffer {
  const o = scratch;
  o.at = 0;
  o.put('b', 1);
  o.put('b', me);
  o.view.setUint32(o.at, m.n);
  o.view.setUint32(o.at + 4, m.ack);
  o.at += 8;
  o.put('f', m.clock);
  o.put('b', PHASES.indexOf(m.phase));
  o.put('b', m.cars.length);
  o.put('b', m.things.length);
  o.put(1, m.capsules.length);
  m.cars.forEach((car, i) => CAR.forEach((f, k) => (i === me ? o.put('f', car[k]) : PRIVATE.has(k) || o.put(f, car[k]))));
  for (const meta of m.meta) META.forEach((f, k) => o.put(f, meta[k]));
  for (const thing of m.things) THING.forEach((f, k) => o.put(f, f === 1 ? thing[k] % 32000 : thing[k]));
  for (const c of m.capsules) o.put(100, c);
  return o.view.buffer.slice(0, o.at) as ArrayBuffer;
}

export function encodeInputs(m: Inputs): ArrayBuffer {
  const o = scratch;
  o.at = 0;
  o.put('b', 2);
  o.view.setUint32(o.at, m.first);
  o.at += 4;
  o.put('b', m.list.length);
  for (const i of m.list) for (const v of i) o.put(1, v);
  return o.view.buffer.slice(0, o.at) as ArrayBuffer;
}

/** Null for anything that does not read as one of the two. */
export function decode(data: ArrayBuffer): Message | null {
  try {
    const i = new Bytes(new DataView(data));
    const list = (n: number, fields: Field[]) => Array.from({ length: n }, () => fields.map((f) => i.take(f)));
    const kind = i.take('b');
    if (kind === 2) {
      const first = i.view.getUint32(i.at);
      i.at += 4;
      return { t: 'input', first, list: list(i.take('b'), [1, 1, 1, 1]) };
    }
    if (kind !== 1) return null;
    const me = i.take('b');
    const n = i.view.getUint32(i.at);
    const ack = i.view.getUint32(i.at + 4);
    i.at += 8;
    const clock = i.take('f');
    const phase = PHASES[i.take('b')];
    const [cars, things, capsules] = [i.take('b'), i.take('b'), i.take(1)];
    return {
      t: 'snap', n, ack, clock, phase,
      cars: Array.from({ length: cars }, (_, c) => CAR.map((f, k) => (c === me ? i.take('f') : PRIVATE.has(k) ? 0 : i.take(f)))),
      meta: list(cars, META), things: list(things, THING), capsules: Array.from({ length: capsules }, () => i.take(100)),
    };
  } catch {
    return null;
  }
}
