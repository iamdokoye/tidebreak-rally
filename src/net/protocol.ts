import { clamp } from '../core/math';
import { noInput, type DriveInput } from '../input/types';
import { ITEMS, type Thing } from '../race/items';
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

export type Message =
  | { t: 'hello'; player: Player }
  | { t: 'lobby'; players: Player[]; rules: Rules; racing: boolean }
  | { t: 'full' }
  | { t: 'start'; seed: number; entrants: Entrant[]; rules: Rules; you: string; tuning: unknown }
  | { t: 'snap'; n: number; clock: number; phase: Phase; ack: number; cars: number[][]; meta: number[][]; things: number[][]; capsules: number[]; events: RaceEvent[] }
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
  Math.round(i.throttle * 100), Math.round(i.brake * 100), Math.round(i.steer * 200), (i.drift ? 1 : 0) | (i.boost ? 2 : 0) | (i.item ? 4 : 0) | (i.hop ? 8 : 0),
];

/** Also used locally, so both ends simulate exactly the same rounded values. */
export const unpackInput = (n: unknown): DriveInput => {
  if (!Array.isArray(n) || n.length !== 4 || !n.every(Number.isFinite)) return noInput();
  return { throttle: clamp(n[0] / 100, 0, 1), brake: clamp(n[1] / 100, 0, 1), steer: clamp(n[2] / 200, -1, 1), drift: !!(n[3] & 1), boost: !!(n[3] & 2), item: !!(n[3] & 4), hop: !!(n[3] & 8) };
};

const round = (v: number, places: number) => Math.round(v * places) / places;
export const packCar = (r: Racer, exact: boolean) => r.vehicle.save().map((v) => round(v, exact ? 1e6 : 1e3));
export const packMeta = (r: Racer) => [r.progress, r.place, +r.finished, r.time, r.bestLap, ITEMS.indexOf(r.item), r.itemDelay, r.shield].map((v) => round(v, 1e3));
export function applyMeta(r: Racer, m: number[]) {
  [r.progress, r.place, , r.time, r.bestLap, , r.itemDelay, r.shield] = m;
  r.finished = m[2] === 1;
  r.item = ITEMS[m[5]] ?? 'none';
}

const KINDS = ['emp', 'decoy', 'mine', 'drone'] as const;
export const packThing = (t: Thing) => [t.id, KINDS.indexOf(t.kind), t.owner, t.target, t.x, t.y, t.z, t.heading, t.age, t.state, t.clock, t.reach, t.vx, t.vy, t.vz].map((v) => round(v, 1e3));
export const unpackThing = (n: number[]): Thing => ({
  id: n[0], kind: KINDS[n[1]], owner: n[2], target: n[3], x: n[4], y: n[5], z: n[6], heading: n[7], age: n[8], state: n[9] as Thing['state'], clock: n[10], reach: n[11], vx: n[12], vy: n[13], vz: n[14],
});

/** Never trust what arrives from another browser. */
export function cleanPlayer(raw: unknown): Player {
  const p = (raw ?? {}) as Partial<Player>;
  const index = (v: unknown, count: number) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < count ? (v as number) : 0);
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, max) : '');
  return { id: text(p.id, 24) || 'guest', name: text(p.name, 12) || 'Racer', buggy: index(p.buggy, BUGGIES.length), driver: index(p.driver, DRIVERS.length) };
}
