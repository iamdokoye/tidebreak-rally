import { expect, it } from 'vitest';
import { fillGrid, Race } from '../src/race/race';
import { CoralRun } from '../src/track/coralRun';
import { DT } from './driver';

const track = new CoralRun();

it('finishes three laps of 65 to 90 seconds with six racers, few resets and a fair order', () => {
  const race = new Race(track, fillGrid([{ name: 'Me', buggy: 0, driver: 0, player: 'me' }], 3), 3);
  let resets = 0;
  const start = race.racers.map((r) => r.vehicle.resets);
  for (let i = 0; i < 60 * 330 && race.phase !== 'done'; i++) race.step(DT, new Map());
  race.racers.forEach((r, i) => (resets += r.vehicle.resets - start[i]));
  expect(race.phase).toBe('done');
  const results = race.results();
  console.log('laps', results.map((r) => r.bestLap.toFixed(1)).join(' '), 'resets', resets);
  expect(results).toHaveLength(6);
  expect(resets).toBeLessThan(10);
  for (const r of results) {
    expect(r.bestLap).toBeGreaterThan(65);
    expect(r.bestLap).toBeLessThan(90);
  }
  const times = results.filter((r) => !r.estimated).map((r) => r.time);
  expect(times).toEqual([...times].sort((a, b) => a - b));
}, 60000);
