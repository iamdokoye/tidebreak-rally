import { expect, it } from 'vitest';
import { trackFor } from '../src/track/maps';
import { fullRace } from './fullRace';

it('Frosthollow: finishes three laps of 60 to 90 seconds with eight racers, few resets and a fair order', () => fullRace('frost'), 60000);

it('Frosthollow: three hairpins on the climb, and a forest that bends sharply both ways', () => {
  const { main: m } = trackFor('frost');
  const turned = (sections: string[]) => {
    const found: number[] = [];
    for (let i = 0; i < m.count; i++) {
      let sum = 0;
      for (; i < m.count && sections.includes(m.section[i]) && Math.abs(m.curvature[i]) > 1 / 60; i++) sum += m.curvature[i] * m.step;
      if (Math.abs(sum) > 0.7) found.push(sum);
    }
    return found;
  };
  // The one out of the glacier is a full half-circle.
  expect(Math.max(...turned(['switchback']))).toBeGreaterThan(2.6);
  // The other two are where the road goes back the way it came.
  for (const [from, to] of [['shelf', 'pass'], ['pass', 'village']]) {
    // A little before the one stretch ends, and a little after the next begins.
    const a = m.section.lastIndexOf(from) - 20;
    const b = m.section.indexOf(to, a + 20) + 20;
    expect(m.dx[a] * m.dx[m.wrap(b)] + m.dz[a] * m.dz[m.wrap(b)]).toBeLessThan(-0.7);
  }
  const forest = turned(['forest']);
  expect(forest.length).toBeGreaterThanOrEqual(5);
  expect(forest.slice(0, 3).map(Math.sign)).toEqual([1, -1, 1]);
});

it('Frosthollow: has bumps to jump but no hole in the main road', () => {
  const { main } = trackFor('frost');
  expect(main.hops).toHaveLength(6);
  expect(main.gaps).toHaveLength(0);
  expect(Math.max(...main.gap)).toBe(0);
});
