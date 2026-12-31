import { expect } from 'vitest';
import { fillGrid, Race } from '../src/race/race';
import { trackFor, type MapId } from '../src/track/maps';
import { DT } from './driver';

/** Eight computer drivers, three laps: laps of 60 to 90 seconds, few resets, a fair order. A lucky lap with full tanks and a shortcut can dip under 65. */
export function fullRace(map: MapId) {
  const race = new Race(trackFor(map), fillGrid([{ name: 'Me', buggy: 0, driver: 0, player: 'me' }], 3), 3);
  let resets = 0;
  const start = race.racers.map((r) => r.vehicle.resets);
  for (let i = 0; i < 60 * 330 && race.phase !== 'done'; i++) race.step(DT, new Map());
  race.racers.forEach((r, i) => (resets += r.vehicle.resets - start[i]));
  expect(race.phase).toBe('done');
  const results = race.results();
  console.log(map, 'laps', results.map((r) => r.bestLap.toFixed(1)).join(' '), 'resets', resets);
  expect(results).toHaveLength(8);
  expect(resets).toBeLessThan(10);
  for (const r of results) {
    expect(r.bestLap).toBeGreaterThan(60);
    expect(r.bestLap).toBeLessThan(90);
  }
  const times = results.filter((r) => !r.estimated).map((r) => r.time);
  expect(times).toEqual([...times].sort((a, b) => a - b));
}
