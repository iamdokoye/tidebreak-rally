import { expect, it } from 'vitest';
import { fillGrid, Race } from '../src/race/race';
import { trackFor } from '../src/track/maps';
import { DT } from './driver';

const track = trackFor('coral');

it('gets quicker from easy to medium to hard', () => {
  const pace = (['easy', 'medium', 'hard'] as const).map((level) => {
    const rules = { mode: 'coop', level, map: 'coral' } as const;
    // Everyone is a computer driver here, so nobody is being waited for.
    const race = new Race(track, fillGrid([{ name: 'Me', buggy: 0, driver: 0, player: null }], 3, rules), 3, rules);
    for (let i = 0; i < 60 * 80; i++) race.step(DT, new Map());
    return race.racers.reduce((sum, r) => sum + r.progress, 0) / race.racers.length;
  });
  console.log('metres in 76 s, easy / medium / hard:', pace.map((p) => p.toFixed(0)).join(' '));
  expect(pace[1]).toBeGreaterThan(pace[0] * 1.06);
  expect(pace[2]).toBeGreaterThan(pace[1] * 1.03);
}, 60000);
