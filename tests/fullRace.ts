import { expect } from 'vitest';
import { fillGrid, Race } from '../src/race/race';
import type { Level } from '../src/race/rules';
import { trackFor, type MapId } from '../src/track/maps';
import { DT } from './driver';

/** Eight computer drivers, three laps: laps of 60 to 90 seconds, few resets, a fair order. A lucky lap with full tanks and a shortcut can dip under 65. */
export function fullRace(map: MapId, level: Level = 'medium', quickest = 60) {
  const race = new Race(trackFor(map), fillGrid([{ name: 'Me', buggy: 0, driver: 0, player: 'me' }], 3, { mode: 'coop', level, map }), 3, { mode: 'coop', level, map });
  let resets = 0;
  const start = race.racers.map((r) => r.vehicle.resets);
  for (let i = 0; i < 60 * 330 && race.phase !== 'done'; i++) race.step(DT, new Map());
  race.racers.forEach((r, i) => (resets += r.vehicle.resets - start[i] - r.knocks)); // a knocked-out car is put back too
  expect(race.phase).toBe('done');
  const results = race.results();
  console.log(map, level, 'laps', results.map((r) => r.bestLap.toFixed(1)).join(' '), 'resets', resets);
  expect(results).toHaveLength(8);
  expect(resets).toBeLessThan(13); // in 24 laps driven; the same track gives 3 to 10 from one race to the next
  for (const r of results) {
    expect(r.bestLap).toBeGreaterThan(quickest);
    expect(r.bestLap).toBeLessThan(90);
  }
  const times = results.filter((r) => !r.estimated).map((r) => r.time);
  expect(times).toEqual([...times].sort((a, b) => a - b));
}
