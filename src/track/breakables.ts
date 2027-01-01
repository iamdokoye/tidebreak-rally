import type { Mover, Place } from './track';

/** Something a car can drive through: it gives way, and costs the car a share of its speed. */
export interface Breakable {
  kind: string;
  place: Place;
  radius: number;
  tall: number;
  /** Stops every car that is not in a Tide surge. */
  tough?: boolean;
  /** Set for something that walks about; `place` is then unused. */
  mover?: Mover;
}

/** `loss` is the share of speed an average car gives up, `back` how many seconds until it stands again. */
export const BREAKS: Record<string, { loss: number; back: number }> = {
  cone: { loss: 0.015, back: 16 },
  nets: { loss: 0.05, back: 18 },
  parasol: { loss: 0.05, back: 18 },
  pots: { loss: 0.06, back: 18 },
  barrel: { loss: 0.08, back: 18 },
  drum: { loss: 0.08, back: 18 },
  crate: { loss: 0.1, back: 18 },
  palm: { loss: 0.17, back: 22 },
  stall: { loss: 0.2, back: 22 },
  boat: { loss: 0.22, back: 22 },
  crab: { loss: 0.3, back: 8 },
  /** Swings out of the way, then comes back. */
  weight: { loss: 0.4, back: 3 },
  ingots: { loss: 0.09, back: 18 },
  coal: { loss: 0.14, back: 20 },
  snag: { loss: 0.12, back: 22 },
  // Solid to anyone not in a Tide surge. Once smashed they stay down for the race, so nothing grows back under a car.
  trunk: { loss: 0.2, back: Infinity },
  pine: { loss: 0.2, back: Infinity },
  lamp: { loss: 0.12, back: Infinity },
  crystal: { loss: 0.22, back: Infinity },
  rock: { loss: 0.28, back: Infinity },
  columns: { loss: 0.28, back: Infinity },
  hut: { loss: 0.3, back: Infinity },
  // People are never hit: they jump clear before a car gets there.
  fan0: { loss: 0, back: 5 },
  fan1: { loss: 0, back: 5 },
  fan2: { loss: 0, back: 5 },
};
/** The share of those losses that a car in a Tide surge still feels. */
export const SURGE_LOSS = 0.15;
/** People jump when a car will be this close to them within these many seconds. */
export const NERVES = { room: 1.9, ahead: [0, 0.13, 0.26, 0.39] };

/** Palms below this size snap; bigger ones are solid. */
export const SMALL_PALM = 0.85;
