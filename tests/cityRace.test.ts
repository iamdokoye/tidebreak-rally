import { expect, it } from 'vitest';
import { trackFor } from '../src/track/maps';
import { fullRace } from './fullRace';

it('Lantern Bay: finishes three laps of 60 to 90 seconds with six racers, few resets and a fair order', () => fullRace('city'), 60000);

it('Lantern Bay: has three rooftop jumps, and corners too tight to take without drifting', () => {
  const { main: m } = trackFor('city');
  expect(m.gaps).toHaveLength(3);
  const turns: number[] = [];
  for (let i = 0; i < m.count; i++) {
    let turned = 0;
    let tightest = 0;
    for (; i < m.count && Math.abs(m.curvature[i]) > 1 / 60; i++) {
      turned += Math.abs(m.curvature[i]) * m.step;
      tightest = Math.max(tightest, Math.abs(m.curvature[i]));
    }
    if (tightest > 1 / 32) turns.push(turned);
  }
  expect(turns.length).toBeGreaterThanOrEqual(6);
  expect(Math.max(...turns)).toBeGreaterThan(2.6); // the hairpin
});
