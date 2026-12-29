import { STANDARD, type Stats } from '../physics/vehicle';

/** What a car is for. The picker groups them by this, starter first. */
export const CLASSES = { speed: 'Speed', drift: 'Drift', heavy: 'Heavy', wild: 'Off-road' } as const;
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
  bars: { speed: number; accel: number; handling: number; weight: number; boost: number };
}

const car = (id: string, name: string, kind: CarClass, perk: string, cost: string, [speed, accel, handling, weight, boost]: number[], stats: Partial<Stats>): BuggySpec => ({
  id, name, kind, perk, cost, stats: { ...STANDARD, ...stats }, bars: { speed, accel, handling, weight, boost },
});

/** Saved choices and rooms refer to cars by position, so add new ones at the end. */
export const BUGGIES: BuggySpec[] = [
  car('skipper', 'All-Rounder', 'speed', 'Good at everything, with a bigger tank.', 'No weak spots. Start here.', [3, 3, 3, 3, 4], { tank: 1.12 }),
  car('mantis', 'Sprinter', 'speed', 'Fastest start and strongest boost.', 'Easily shoved.', [2, 5, 4, 1, 5], { speed: 0.985, accel: 1.22, handling: 1.08, weight: 0.72, tank: 1.1, thrust: 1.15 }),
  car('boulder', 'Bruiser', 'heavy', 'Heaviest car, and hits fill its tank.', 'Slow to get going.', [5, 2, 2, 5, 3], { speed: 1.03, accel: 0.9, handling: 0.98, weight: 1.8, rough: 0.2, ram: 1.15, ramCharge: 0.25 }),
  car('skate', 'Drifter', 'drift', 'Easy, wide slides that fill the tank faster.', 'Lower top speed.', [2, 3, 4, 2, 4], { speed: 0.992, handling: 1.1, weight: 0.92, charge: 1.22, slide: 1.15 }),
  car('hairpin', 'Hairpin', 'drift', 'Tightest turns and the quickest tank fill.', 'Slowest to pick up speed.', [3, 1, 5, 2, 4], { speed: 0.99, accel: 0.82, handling: 1.2, weight: 0.85, grip: 1.08, charge: 1.35 }),
  car('ram', 'Ram', 'heavy', 'Hits hardest and gets the most boost from it.', 'Wide, slow turns.', [4, 3, 1, 4, 3], { speed: 1.028, accel: 0.98, handling: 0.97, weight: 1.4, rough: 0.2, ram: 1.3, ramCharge: 0.4 }),
  car('rally', 'Rally', 'wild', 'Loses half as much speed on sand and water.', 'A little slower on hard ground.', [2, 4, 4, 3, 3], { speed: 0.985, accel: 1.04, handling: 1.06, rough: 0.5, wet: 0.6 }),
  car('hopper', 'Hopper', 'wild', 'Jumps and landings fill its tank.', 'Lightest car, so it gets thrown about.', [2, 4, 3, 1, 4], { speed: 0.985, accel: 1.06, handling: 0.98, weight: 0.68, hop: 1.12, air: 1.5, land: 0.3, rough: 0.5, wet: 0.3 }),
];

/** Drivers are looks only; the car sets how it drives. */
export interface DriverSpec {
  id: string;
  /** What they are, not who. */
  name: string;
}

export const DRIVERS: DriverSpec[] = [
  { id: 'brindle', name: 'Diver' },
  { id: 'sol', name: 'Sun hat' },
  { id: 'pocket', name: 'Robot' },
  { id: 'nerry', name: 'Reef creature' },
];

/** Paint per grid slot, so two of the same buggy stay easy to tell apart. */
export const PAINT = ['#ff5f47', '#16b8b0', '#ffc23d', '#f58ab0', '#8ccf4d', '#f08a2c', '#4a86ff', '#a266f2', '#e4e0f2', '#c9a27a'];

export const AI_NAMES = ['Dune', 'Kelpo', 'Marnie', 'Tiko', 'Wex', 'Opal', 'Brack'];
