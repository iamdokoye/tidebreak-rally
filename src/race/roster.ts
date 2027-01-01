import { clamp } from '../core/math';
import { STANDARD, type Stats } from '../physics/vehicle';

/** What a car is for. The picker groups them by this, starter first. */
export const CLASSES = { balanced: 'Balanced', drift: 'Drift', heavy: 'Heavy', boost: 'Boost' } as const;
export type CarClass = keyof typeof CLASSES;

export interface BuggySpec {
  /** Also picks the model. */
  id: string;
  name: string;
  kind: CarClass;
  /** What it does best, and what it gives up. */
  perk: string;
  cost: string;
  stats: Stats;
  /** 1 to 10, for the select screen. Every car's add up to about the same, so none is simply better. */
  bars: Record<Stat, number>;
}

/** What 1 and 10 stand for on each bar. With `times`, every step is so many times more, not so much more. */
export const SCALE = {
  speed: { low: 0.895, high: 1.11 }, accel: { low: 0.5, high: 1.4 }, grip: { low: 0.5, high: 1.4 }, drift: { low: 0.72, high: 1.224 },
  weight: { low: 0.6, high: 1.9, times: true }, boost: { low: 0.55, high: 2.1, times: true },
} as const;
export type Stat = keyof typeof SCALE;
const ten = (stat: Stat, value: number) => {
  const { low, high, ...more } = SCALE[stat];
  const share = 'times' in more ? Math.log(value / low) / Math.log(high / low) : (value - low) / (high - low);
  return Math.round(1 + 9 * clamp(share, 0, 1));
};
/** The one number behind each bar. */
export const measure = (s: Stats): Record<Stat, number> => ({
  speed: s.speed, accel: s.accel, grip: s.handling * s.grip ** 0.5, drift: s.slide * s.charge ** 0.3, weight: s.weight, boost: s.tank * s.thrust,
});
/** Worked out from the car's real numbers, so the bars can never promise something else. */
export const barsOf = (s: Stats): Record<Stat, number> => {
  const all = measure(s);
  return Object.fromEntries((Object.keys(all) as Stat[]).map((k) => [k, ten(k, all[k])])) as Record<Stat, number>;
};

const car = (id: string, name: string, kind: CarClass, perk: string, cost: string, given: Partial<Stats>): BuggySpec => {
  const stats = { ...STANDARD, ...given };
  return { id, name, kind, perk, cost, stats, bars: barsOf(stats) };
};

/**
 * Balanced cars have no weak spot. Drift cars slip and lose speed in a bend unless they slide round it, which fills their tank fast.
 * Heavy cars are the fastest on a straight and shove hard, but take long to get there and turn wide. Boost cars are slow until the
 * tank is lit. Saved choices and rooms refer to cars by position, so add new ones at the end.
 */
export const BUGGIES: BuggySpec[] = [
  car('skipper', 'All-Rounder', 'balanced', 'Good at everything.', 'No weak spots. Start here.', {}),
  car('mantis', 'Sprinter', 'boost', 'Strongest boost by far.', 'Slowest of all when the tank is empty.', { speed: 0.94, handling: 0.97, grip: 0.9, weight: 0.76, tank: 1.25, thrust: 2 }),
  car('boulder', 'Bruiser', 'heavy', 'Highest top speed, and almost impossible to move.', 'Very slow to get going. Turns wide and drifts badly.', { speed: 1.11, accel: 0.64, handling: 0.72, grip: 0.8, weight: 1.9, slide: 0.91, rough: 0.4, wet: 0.4, ram: 1.2, ramCharge: 0.3, tank: 2.3, thrust: 0.45 }),
  car('skate', 'Drifter', 'drift', 'Fast, with the widest slides, and they fill the tank.', 'Slips wide in bends unless it drifts.', { speed: 1.015, accel: 0.9, handling: 0.83, grip: 0.6, weight: 0.88, charge: 1.3, slide: 1.2, tank: 1.15 }),
  car('hairpin', 'Hairpin', 'drift', 'Fastest start, and slides fill the tank quickest.', 'Little grip, and easily shoved.', { speed: 0.985, accel: 1.3, handling: 0.95, grip: 0.55, weight: 0.68, charge: 1.7, slide: 1.16, tank: 0.78, thrust: 1.15 }),
  car('ram', 'Ram', 'heavy', 'Hits hardest, and hits fill its tank.', 'Slow to pick up speed. Turns wide.', { speed: 1.04, accel: 0.65, handling: 0.84, grip: 1.1, weight: 1.6, slide: 0.89, rough: 0.4, wet: 0.4, ram: 1.4, ramCharge: 0.4, tank: 1.5, thrust: 0.65 }),
  car('rally', 'Rally', 'balanced', 'Sure-footed on road, sand and water alike.', 'Weak boost.', { speed: 0.99, accel: 1.1, handling: 1.08, grip: 1.05, slide: 0.95, rough: 0.5, wet: 0.6, tank: 0.92, thrust: 0.95 }),
  car('hopper', 'Hopper', 'boost', 'Quick off the line. Jumps and landings fill its tank.', 'Low top speed. Lightest car, so it gets thrown about.', { speed: 0.955, accel: 1.2, handling: 1.15, grip: 0.92, weight: 0.6, slide: 0.945, tank: 1.05, thrust: 1.55, hop: 1.15, air: 1.6, land: 0.35 }),
];

/** Drivers are looks only; the car sets how it drives. */
export interface DriverSpec {
  id: string;
  /** What they are, not who. */
  name: string;
  /** Has to be won in the championship first. */
  boss?: true;
}

export const DRIVERS: DriverSpec[] = [
  { id: 'brindle', name: 'Diver' },
  { id: 'sol', name: 'Sun hat' },
  { id: 'pocket', name: 'Robot' },
  { id: 'nerry', name: 'Reef creature' },
  { id: 'barnacle', name: 'Old Barnacle', boss: true },
  { id: 'volt', name: 'Madame Volt', boss: true },
  { id: 'cinder', name: 'Cinder', boss: true },
  { id: 'plough', name: 'The Plough', boss: true },
];

/** Paint per grid slot, so two of the same buggy stay easy to tell apart. */
export const PAINT = ['#ff5f47', '#16b8b0', '#ffc23d', '#f58ab0', '#8ccf4d', '#f08a2c', '#4a86ff', '#a266f2', '#e4e0f2', '#c9a27a', '#5a3230', '#7ae0f5'];

/** The paint of anyone in a race. */
export const paintOf = (r: { id: number; paint?: number }) => PAINT[r.paint ?? r.id];

export const AI_NAMES = ['Dune', 'Kelpo', 'Marnie', 'Tiko', 'Wex', 'Opal', 'Brack'];
