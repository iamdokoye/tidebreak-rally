import type { Stats } from '../physics/vehicle';
import { BUGGIES, measure, SCALE, type Stat } from './roster';

/** Steps moved per stat, in the order of `STATS`. All 0 is the car as it comes. */
export type Tune = readonly number[];

/** What a player tunes, and the stats behind each part. */
export const PARTS = [
  { name: 'Engine', stats: ['speed', 'accel'] },
  { name: 'Turbo', stats: ['boost'] },
  { name: 'Tyres', stats: ['grip', 'drift'] },
  { name: 'Chassis', stats: ['weight'] },
] as const satisfies readonly { name: string; stats: readonly Stat[] }[];
export const STATS: readonly Stat[] = PARTS.flatMap((p) => p.stats);
export const STOCK: Tune = STATS.map(() => 0);

/** How many steps a stat may move from where the car starts, so every car stays itself. */
export const REACH = 3;
/** Getting to this level or above costs double. */
export const STEEP = 9;
/** How far one step moves the bar, and what it costs. Top speed helps on every straight, so a step moves less and costs two points: about what the same points taken from another stat lose (see `weak` in `config.ts`). */
export const STEP: Record<Stat, { size: number; price: number }> = {
  speed: { size: 0.5, price: 2 }, accel: { size: 1, price: 1 }, boost: { size: 1, price: 1 },
  grip: { size: 1, price: 1 }, drift: { size: 1, price: 1 }, weight: { size: 1, price: 1 },
};

/** A car's own ceilings, where tuning would undo what it gives up. With good grip, Bruiser would win everywhere. */
const CEILING: Partial<Record<string, Partial<Record<Stat, number>>>> = { boulder: { grip: 3 } };
export const ceiling = (buggy: number, stat: Stat) => CEILING[BUGGIES[buggy].id]?.[stat] ?? 10;

/** Where a stat's bar stands, 1 to 10. */
export const level = (buggy: number, tune: Tune, stat: Stat) => BUGGIES[buggy].bars[stat] + tune[STATS.indexOf(stat)] * STEP[stat].size;

/** Points it takes to move a stat by `by` steps. Going down never pays the double price back, or lowering a 10 would be a bargain. */
const price = (buggy: number, stat: Stat, by: number) => {
  const { size, price: each } = STEP[stat];
  let sum = Math.min(by, 0) * each;
  for (let i = 1; i <= by; i++) sum += BUGGIES[buggy].bars[stat] + i * size >= STEEP ? 2 * each : each;
  return sum;
};
/** What the next step up of this stat costs, or 0 when it is as high as it goes. */
export const nextPrice = (buggy: number, tune: Tune, stat: Stat) => {
  const by = tune[STATS.indexOf(stat)];
  if (by >= REACH || level(buggy, tune, stat) + STEP[stat].size > ceiling(buggy, stat)) return 0;
  return price(buggy, stat, by + 1) - price(buggy, stat, by);
};

/** Points taken out and not yet spent. Below 0 is not allowed. */
export const spare = (buggy: number, tune: Tune) => 0 - STATS.reduce((sum, stat, i) => sum + price(buggy, stat, tune[i]), 0);

const fits = (buggy: number, tune: Tune) =>
  STATS.every((stat, i) => {
    const at = level(buggy, tune, stat);
    return Math.abs(tune[i]) <= REACH && at >= 1 && at <= ceiling(buggy, stat);
  }) && spare(buggy, tune) >= 0;

/** The tune with one stat a step up or down, or null when that is not allowed. */
export function moved(buggy: number, tune: Tune, stat: Stat, by: 1 | -1): Tune | null {
  const next = tune.map((n, i) => (STATS[i] === stat ? n + by : n));
  return fits(buggy, next) ? next : null;
}

/** Storage and other browsers can hold anything: whatever breaks the rules becomes the car as it comes. */
export function cleanTune(buggy: number, raw: unknown): Tune {
  return Array.isArray(raw) && raw.length === STATS.length && raw.every(Number.isInteger) && fits(buggy, raw) ? raw : STOCK;
}

/** The car's numbers after tuning. They come out exactly where the bars say. */
export function tuned(buggy: number, raw: unknown): Stats {
  const stats = { ...BUGGIES[buggy].stats };
  const tune = cleanTune(buggy, raw);
  const now = measure(stats);
  /** How many times its old self the number behind a bar becomes. */
  const by = (stat: Stat) => {
    const { low, high, ...more } = SCALE[stat];
    const steps = (tune[STATS.indexOf(stat)] * STEP[stat].size) / 9;
    if (steps === 0) return 1;
    // Some cars are off the end of their best bar. A step down starts from the end, or its points would come for nothing.
    const from = Math.min(now[stat], high);
    return ('times' in more ? from * (high / low) ** steps : from + steps * (high - low)) / now[stat];
  };
  stats.speed *= by('speed');
  stats.accel *= by('accel');
  stats.weight *= by('weight');
  // Shared so that the bar's own formula comes out one step on.
  stats.handling *= by('grip') ** 0.5;
  stats.grip *= by('grip');
  stats.slide *= by('drift') ** (1 / 1.3);
  stats.charge *= by('drift') ** (1 / 1.3);
  stats.tank *= by('boost') ** 0.5;
  stats.thrust *= by('boost') ** 0.5;
  return stats;
}
