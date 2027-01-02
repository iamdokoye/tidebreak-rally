import { cleanProgress, mergeProgress, type Progress } from '../championship/progress';
import { cleanTune, type Tune } from '../race/loadout';
import { BUGGIES } from '../race/roster';
import { cleanAllTimes, loadAllTimes, mergeTimes, replaceTimes, type AllTimes } from '../race/times';
import { loadTunedAt, replaceProgress, saveProgress, saveTunes } from './profile';

/**
 * Raise it when the shape of a save changes, or a track or car is added, so that an older copy of the game still
 * open somewhere cannot drop what it does not know. Every field is checked by `cleanSave`.
 */
export const SAVE_FORMAT = 1;

/** What follows a player from one device to another. */
export interface Save {
  stars: Progress;
  /** By the car's id. */
  tunes: Record<string, Tune>;
  /** When a car was last tuned, in ms. */
  tunedAt: number;
  times: AllTimes;
}

export function cleanSave(raw: unknown): Save {
  const { stars, tunes, tunedAt, times } = (raw ?? {}) as Record<string, unknown>;
  return {
    stars: cleanProgress(stars),
    tunes: Object.fromEntries(BUGGIES.map(({ id }, i) => [id, cleanTune(i, (tunes as Record<string, unknown> | undefined)?.[id])])),
    tunedAt: typeof tunedAt === 'number' && tunedAt > 0 ? tunedAt : 0,
    times: cleanAllTimes(times),
  };
}

/** Nothing won on either side is lost. The cars are as they were last tuned. */
export function joinSaves(mine: unknown, theirs: unknown): Save {
  const [a, b] = [cleanSave(mine), cleanSave(theirs)];
  const { tunes, tunedAt } = b.tunedAt > a.tunedAt ? b : a;
  return { stars: mergeProgress(a.stars, b.stars), tunes, tunedAt, times: mergeTimes(a.times, b.times) };
}

/** What this device has now. */
export const gather = (stars: Progress, tunes: Tune[]): Save =>
  cleanSave({ stars, tunes: Object.fromEntries(BUGGIES.map(({ id }, i) => [id, tunes[i]])), tunedAt: loadTunedAt(), times: loadAllTimes() });

/** Puts a save to use and keeps it here. `all` means it takes the place of everything, as it is somebody else's. */
export function putBack(save: Save, stars: Progress, tunes: Tune[], all: boolean) {
  Object.assign(stars, structuredClone(save.stars));
  BUGGIES.forEach(({ id }, i) => (tunes[i] = save.tunes[id]));
  if (all) replaceProgress(stars);
  else saveProgress(stars);
  saveTunes(tunes, save.tunedAt);
  replaceTimes(save.times);
}
