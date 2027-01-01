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
const KEY = (map: MapId, board: Board) => `tidebreak.times.${board}.${routeKey(map)}`;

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
