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
  /** 1 to 5, for the select screen. */
  bars: { speed: number; accel: number; grip: number; drift: number; weight: number; boost: number };
}

const five = (value: number, low: number, high: number) => Math.round(1 + 4 * Math.min(1, Math.max(0, (value - low) / (high - low))));
/** Worked out from the car's real numbers, so the bars can never promise something else. */
const bars = (s: Stats): BuggySpec['bars'] => ({
  speed: five(s.speed, 0.96, 1.05), accel: five(s.accel, 0.78, 1.35), grip: five(s.handling * s.grip ** 0.5, 0.65, 1.45), drift: five(s.slide * s.charge ** 0.3, 0.78, 1.28),
  weight: five(s.weight, 0.4, 1.7), boost: five(s.tank * s.thrust, 0.45, 1.9),
});

const car = (id: string, name: string, kind: CarClass, perk: string, cost: string, given: Partial<Stats>): BuggySpec => {
  const stats = { ...STANDARD, ...given };
  return { id, name, kind, perk, cost, stats, bars: bars(stats) };
};

/**
 * Balanced cars have no weak spot. Drift cars lose speed in a bend unless they slide round it, which they do best.
 * Heavy cars are slow but hold their speed in bends on any ground and shove hard. Boost cars are plain until the tank is lit.
 * Saved choices and rooms refer to cars by position, so add new ones at the end.
 */
export const BUGGIES: BuggySpec[] = [
  car('skipper', 'All-Rounder', 'balanced', 'Good at everything.', 'No weak spots. Start here.', {}),
  car('mantis', 'Sprinter', 'boost', 'Strongest boost, from a big tank.', 'Slow when the tank is empty.', { speed: 0.97, accel: 1.05, grip: 0.9, weight: 0.8, slide: 0.95, tank: 1.35, thrust: 1.5 }),
  car('boulder', 'Bruiser', 'heavy', 'Most grip of all, and very hard to move.', 'Low top speed. Drifts badly.', { speed: 0.965, accel: 0.84, handling: 1.22, grip: 1.6, weight: 1.9, slide: 0.78, rough: 0.7, wet: 0.8, ram: 1.2, ramCharge: 0.3, tank: 1.2, thrust: 1.25 }),
  car('skate', 'Drifter', 'drift', 'Highest top speed, and the best slides.', 'Slow to get going, with a weak boost.', { speed: 1.05, accel: 0.78, handling: 0.88, grip: 0.6, weight: 0.95, charge: 1.1, slide: 1.22, thrust: 0.7, tank: 0.75 }),
  car('hairpin', 'Hairpin', 'drift', 'Fastest start, and slides fill the tank quickest.', 'Least grip of all. Hard to hold straight.', { speed: 0.995, accel: 1.4, handling: 0.94, grip: 0.5, weight: 0.8, charge: 1.4, slide: 1.2 }),
  car('ram', 'Ram', 'heavy', 'Hits hardest, and hits fill its tank.', 'Slow to pick up speed. Drifts badly.', { speed: 0.98, accel: 0.84, handling: 1.1, grip: 1.3, weight: 1.55, slide: 0.86, rough: 0.6, wet: 0.5, ram: 1.4, ramCharge: 0.4 }),
  car('rally', 'Rally', 'balanced', 'Sure-footed on road, sand and water alike.', 'Lower top speed.', { speed: 0.99, accel: 1.18, handling: 1.1, grip: 1.15, rough: 0.5, wet: 0.6 }),
  car('hopper', 'Hopper', 'boost', 'Quick off the line. Jumps and landings fill its tank.', 'Lightest car, so it gets thrown about.', { speed: 0.975, accel: 1.25, handling: 1.05, grip: 0.8, weight: 0.65, tank: 1.25, thrust: 1.35, hop: 1.15, air: 1.6, land: 0.35 }),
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
