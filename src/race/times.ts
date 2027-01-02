import type { MapId } from '../track/maps';
import { routeKey } from '../track/routes';
import { BUGGIES, DRIVERS } from './roster';

/** Alone against the clock, or with seven others in the way: the two are not comparable. */
export type Board = 'trial' | 'race';
export interface Time {
  time: number;
  bestLap: number;
  buggy: number;
  driver: number;
  name: string;
  /** When it was set, in ms. */
  at: number;
}

export const PLACES = 10;
const PREFIX = 'tidebreak.times.';
const KEY = (map: MapId, board: Board) => `${PREFIX}${board}.${routeKey(map)}`;

const seconds = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
const pick = (n: unknown, list: readonly unknown[]) => (Number.isInteger(n) && (n as number) >= 0 && (n as number) < list.length ? (n as number) : 0);

/** Storage can hold anything, so every line is checked. */
export function cleanTimes(raw: unknown): Time[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((t) => t && seconds(t.time))
    .map((t) => ({
      time: t.time, bestLap: seconds(t.bestLap) ? t.bestLap : 0, buggy: pick(t.buggy, BUGGIES), driver: pick(t.driver, DRIVERS),
      name: typeof t.name === 'string' ? t.name.slice(0, 12) : '', at: seconds(t.at) ? t.at : 0,
    }))
    .sort((a, b) => a.time - b.time)
    .slice(0, PLACES);
}

/** Where a new time goes, counted from 0, or -1 when it is not among the best. Whoever set a time first stays ahead of an equal one. */
export function place(times: Time[], fresh: Time): { times: Time[]; rank: number } {
  const ahead = times.filter((t) => t.time <= fresh.time).length;
  if (ahead >= PLACES) return { times, rank: -1 };
  return { times: [...times.slice(0, ahead), fresh, ...times.slice(ahead)].slice(0, PLACES), rank: ahead };
}

export function loadTimes(map: MapId, board: Board): Time[] {
  try {
    return cleanTimes(JSON.parse(localStorage.getItem(KEY(map, board)) ?? 'null'));
  } catch {
    return [];
  }
}

export function addTime(map: MapId, board: Board, fresh: Time) {
  const result = place(loadTimes(map, board), fresh);
  try {
    if (result.rank >= 0) localStorage.setItem(KEY(map, board), JSON.stringify(result.times));
  } catch {
    // Still shown on this results screen.
  }
  return result;
}

/** Every list kept here, by board and road, whether or not this version of the game still has that road. */
export type AllTimes = Record<string, Time[]>;

export function cleanAllTimes(raw: unknown): AllTimes {
  const lists = Object.entries((raw ?? {}) as Record<string, unknown>).filter(([key]) => /^(trial|race)\.[a-z0-9]{1,20}$/.test(key));
  return Object.fromEntries(lists.map(([key, list]) => [key, cleanTimes(list)] as const).filter(([, list]) => list.length));
}

/** The best of both, with a time that is in both counted once. */
export function mergeTimes(a: AllTimes, b: AllTimes): AllTimes {
  const both = (key: string) => {
    const lines = [...(a[key] ?? []), ...(b[key] ?? [])].map((t) => [JSON.stringify(t), t] as const);
    return cleanTimes([...new Map(lines).values()].sort((x, y) => x.at - y.at));
  };
  return Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].sort().map((key) => [key, both(key)]));
}

const storedKeys = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '').filter((key) => key.startsWith(PREFIX));

export function loadAllTimes(): AllTimes {
  try {
    return cleanAllTimes(Object.fromEntries(storedKeys().map((key) => [key.slice(PREFIX.length), parse(localStorage.getItem(key))])));
  } catch {
    return {};
  }
}
const parse = (text: string | null): unknown => {
  try {
    return JSON.parse(text ?? 'null');
  } catch {
    return null;
  }
};

/** Puts these lists in place of all that are here. */
export function replaceTimes(all: AllTimes) {
  try {
    for (const key of storedKeys()) if (!all[key.slice(PREFIX.length)]) localStorage.removeItem(key);
    for (const [key, list] of Object.entries(all)) localStorage.setItem(PREFIX + key, JSON.stringify(list));
  } catch {
    // The lists that were here stay.
  }
}
