import type { Stats } from '../physics/vehicle';

export interface BuggySpec {
  id: string;
  name: string;
  blurb: string;
  stats: Stats;
  /** 1 to 5, for the select screen. */
  bars: { speed: number; accel: number; handling: number; weight: number };
}

export const BUGGIES: BuggySpec[] = [
  { id: 'skipper', name: 'Skipper', blurb: 'Does everything well.', stats: { speed: 1, accel: 1, handling: 1, weight: 1 }, bars: { speed: 3, accel: 3, handling: 3, weight: 3 } },
  { id: 'mantis', name: 'Mantis', blurb: 'Light and quick off the line.', stats: { speed: 0.975, accel: 1.22, handling: 1.1, weight: 0.72 }, bars: { speed: 2, accel: 5, handling: 4, weight: 1 } },
  { id: 'boulder', name: 'Boulder', blurb: 'Fast, heavy, hard to shove.', stats: { speed: 1.035, accel: 0.84, handling: 0.92, weight: 1.6 }, bars: { speed: 5, accel: 2, handling: 2, weight: 5 } },
  { id: 'skate', name: 'Skate', blurb: 'Low, wide and loves a corner.', stats: { speed: 0.99, accel: 0.98, handling: 1.18, weight: 0.95 }, bars: { speed: 3, accel: 3, handling: 5, weight: 2 } },
];

export interface DriverSpec {
  id: string;
  name: string;
  blurb: string;
}

export const DRIVERS: DriverSpec[] = [
  { id: 'brindle', name: 'Brindle', blurb: 'Retired pearl diver. Never takes the helmet off.' },
  { id: 'sol', name: 'Sol', blurb: 'Runs the solar huts. Best hat on the beach.' },
  { id: 'pocket', name: 'Pocket', blurb: 'A vending robot on its first holiday.' },
  { id: 'nerry', name: 'Nerry', blurb: 'Half reef, half racer. Frills up when excited.' },
];

/** Paint per grid slot, so two of the same buggy stay easy to tell apart. */
export const PAINT = ['#ff5f47', '#16b8b0', '#ffc23d', '#f58ab0', '#8ccf4d', '#f08a2c'];

export const AI_NAMES = ['Dune', 'Kelpo', 'Marnie', 'Tiko', 'Wex', 'Opal', 'Brack'];
