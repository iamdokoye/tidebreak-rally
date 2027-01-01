import { afterEach, describe, expect, it } from 'vitest';
import { config } from '../src/config';
import type { AiDriver } from '../src/race/ai';
import { routesOf } from '../src/race/aiRoutes';
import { Race } from '../src/race/race';
import type { Level, Mode } from '../src/race/rules';
import { trackFor, type MapId } from '../src/track/maps';
import { DT } from './driver';

const usual = config.aiHard.cuts;
afterEach(() => void (config.aiHard.cuts = usual));

/** One computer's car on its own, from a little before a shortcut to a little after it. */
function pass(map: MapId, k: number, buggy: number, cuts: number, { level = 'hard' as Level, mode = 'coop' as Mode, tide = 0.6 } = {}) {
  config.aiHard.cuts = cuts;
  const track = trackFor(map);
  const { fromS } = track.shortcuts[k];
  const race = new Race(track, [{ name: 'A', buggy, driver: 0, player: null }], 5, { mode, level, map });
  race.phase = 'racing';
  race.items.step = () => {};
  const t = track.layout.tides?.find((x) => x.shortcut === k);
  race.clock = t ? t.first + t.period * tide : 10;
  const [racer] = race.racers;
  const { vehicle } = racer;
  const start = fromS - 180;
  const pose = track.poseAt(start);
  vehicle.reset(pose);
  racer.progress = start;
  vehicle.velocity.set(pose.dx * 25, 0, pose.dz * 25);
  const resets = vehicle.resets;
  const ai = (race as unknown as { ai: AiDriver[] }).ai[0];
  let [time, took] = [0, false];
  for (; time < 40 && racer.progress < track.shortcuts[k].toS + 90; time += DT) {
    race.step(DT, new Map());
    took ||= ai.cut === k;
  }
  return { time, took, resets: vehicle.resets - resets };
}

const cuts = (['city', 'ember', 'coral', 'frost'] as MapId[]).flatMap((map) =>
  trackFor(map).shortcuts.map(({ name }, k) => ({ map, name, k })).filter(({ k }) => routesOf(trackFor(map))[k]));

describe('hard computer drivers and shortcuts', () => {
  it.each(cuts)('$name: every car that takes it gets through, and gains by it', ({ map, k }) => {
    let [gain, tried] = [0, 0];
    for (let buggy = 0; buggy < 8; buggy++) {
      const short = pass(map, k, buggy, 1);
      expect(short.resets, `car ${buggy}`).toBe(0);
      expect(short.time).toBeLessThan(40);
      if (!short.took) continue;
      tried++;
      gain += pass(map, k, buggy, 0).time - short.time;
    }
    expect(tried).toBe(8);
    // Worth the risk, and no more than a few seconds.
    expect(gain / tried).toBeGreaterThan(1);
    expect(gain / tried).toBeLessThan(6);
  });

  it('leave the longer way round alone', () => {
    const track = trackFor('ember');
    track.layout.shortcuts.forEach((c, k) => expect(!routesOf(track)[k]).toBe(!!c.detour));
  });

  it('stay out of a shortcut that is flooded, or about to be', () => {
    for (const { map, k } of cuts) {
      if (!trackFor(map).layout.tides?.some((t) => t.shortcut === k)) continue;
      // High tide, and the last dry moments before it.
      for (const tide of [0.15, 0.96]) expect(pass(map, k, 0, 1, { tide }).took, `${map} ${k}`).toBe(false);
    }
  });

  it('are the only ones to take them', () => {
    for (const level of ['easy', 'medium'] as const) expect(pass('city', 0, 0, 1, { level }).took).toBe(false);
    expect(pass('city', 0, 0, 1).took).toBe(true);
  });
});
