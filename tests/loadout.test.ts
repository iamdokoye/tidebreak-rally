import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { seeded } from '../src/core/math';
import { entrant, HostGame } from '../src/net/games';
import { cleanPlayer } from '../src/net/protocol';
import { Vehicle } from '../src/physics/vehicle';
import { ceiling, cleanTune, level, moved, nextPrice, REACH, spare, STATS, STOCK, tuned, type Tune } from '../src/race/loadout';
import { Race } from '../src/race/race';
import { barsOf, BUGGIES } from '../src/race/roster';
import { alone, defaultRules } from '../src/race/rules';
import { trackFor } from '../src/track/maps';
import { DT, flat, input, run } from './driver';

const cars = BUGGIES.map((_, i) => i);
const at = (id: string) => BUGGIES.findIndex((b) => b.id === id);
/** speed, accel, boost, grip, drift, weight */
const legal = (buggy: number, tune: Tune) => cleanTune(buggy, tune) === tune;

/** Builds a player could click their way to: thousands of clicks at random, the same ones every time. */
function builds(buggy: number) {
  const random = seeded(buggy + 1);
  const all: Tune[] = [STOCK];
  for (let i = 0; i < 4000; i++) {
    const next = moved(buggy, all[all.length - 1], STATS[Math.floor(random() * STATS.length)], random() < 0.5 ? 1 : -1);
    if (next) all.push(next);
  }
  return all;
}

describe('tuning', () => {
  it('leaves an untouched car exactly as it comes', () => {
    for (const i of cars) {
      expect(tuned(i, STOCK)).toEqual(BUGGIES[i].stats);
      expect(tuned(i, undefined)).toEqual(BUGGIES[i].stats);
      expect(spare(i, STOCK)).toBe(0);
    }
  });

  it('never overspends, strays too far or breaks a ceiling, whatever is clicked', () => {
    for (const i of cars) {
      const all = builds(i);
      expect(all.length).toBeGreaterThan(100);
      const wrong = all.filter((tune) => spare(i, tune) < 0 || !legal(i, tune) || STATS.some((stat, k) => Math.abs(tune[k]) > REACH || level(i, tune, stat) < 1 || level(i, tune, stat) > ceiling(i, stat)));
      expect(wrong).toEqual([]);
    }
  });

  it('changes the car by just what the bars say', () => {
    for (const i of cars) {
      for (const [k, stat] of STATS.entries()) {
        for (const by of [-2, 2]) {
          // Paid for by nothing, so built by hand from a legal pair.
          const tune = STATS.map((_, n) => (n === k ? by : 0));
          if (!legal(i, tune)) continue;
          expect(barsOf(tuned(i, tune))[stat]).toBe(level(i, tune, stat));
          for (const other of STATS) if (other !== stat) expect(barsOf(tuned(i, tune))[other]).toBe(BUGGIES[i].bars[other]);
        }
      }
    }
  });

  it('charges more for speed and for the last two levels, and gives no profit back', () => {
    const plain = at('skipper');
    expect(nextPrice(plain, STOCK, 'speed')).toBe(2);
    expect(nextPrice(plain, STOCK, 'boost')).toBe(1);
    expect(nextPrice(at('hopper'), STOCK, 'boost')).toBe(2);
    expect(nextPrice(at('mantis'), STOCK, 'boost')).toBe(0);
    expect(spare(at('mantis'), [0, 0, -1, 0, 0, 0])).toBe(1);
    expect(moved(plain, STOCK, 'grip', 1)).toBeNull();
    // Down and up again is where it began.
    const down = moved(plain, STOCK, 'grip', -1)!;
    expect(moved(plain, down, 'grip', 1)).toEqual(STOCK);
  });

  it('keeps Bruiser from learning to corner', () => {
    expect(legal(at('boulder'), [0, 0, 0, 1, 0, -1])).toBe(true);
    expect(legal(at('boulder'), [0, 0, 0, 2, 0, -2])).toBe(false);
  });

  it('turns anything that breaks the rules back into the stock car', () => {
    for (const raw of [null, 'x', {}, [1], [0, 1, 0, 0, 0, 0], [0, 4, 0, 0, 0, -3], [0, 0.5, 0, 0, 0, -1], [0, NaN, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0]]) expect(cleanTune(0, raw)).toBe(STOCK);
  });

  it('is felt on the road', () => {
    const car = (tune: Tune) => new Vehicle(flat, tuned(at('skipper'), tune));
    const pace = (tune: Tune, seconds: number) => {
      const c = car(tune);
      run(c, seconds, input({ throttle: 1 }));
      return c.speed;
    };
    expect(pace([0, 2, 0, 0, 0, -2], 1)).toBeGreaterThan(pace(STOCK, 1) * 1.08);
    // Speed bought with acceleration: quicker in the end, but a long time coming.
    expect(pace([2, -3, 0, 0, -3, 0], 40)).toBeGreaterThan(pace(STOCK, 40) * 1.015);
    expect(pace([2, -3, 0, 0, -3, 0], 5)).toBeLessThan(pace(STOCK, 5) * 0.95);
    const stunned = (id: string) => {
      const c = new Vehicle(flat, { ...BUGGIES[at(id)].stats });
      c.takeHit(1, 1);
      return c.stunLeft;
    };
    expect(stunned('boulder')).toBeLessThan(stunned('skipper'));
    expect(stunned('hopper')).toBeGreaterThan(stunned('skipper'));
  });

  it('counts in a race of your own, all race long, and never for players in a room', () => {
    const tune = [2, -3, 0, 0, -3, 0];
    const me = { ...cleanPlayer({ id: 'me', name: 'Me', buggy: 0 }), tune };
    const game = new HostGame(trackFor('coral'), [me], {}, alone(defaultRules()));
    const mine = game.race.racers[game.me];
    const top = tuned(0, tune).speed;
    expect(top).toBeGreaterThan(1);
    for (let i = 0; i < 60; i++) game.race.step(DT, new Map([['me', input({ throttle: 1 })]]));
    expect(mine.vehicle.stats.speed).toBeCloseTo(top);
    // The computers drive what they always did.
    for (const r of game.race.racers) if (!r.player) expect(r.vehicle.stats.accel).toBe(BUGGIES[r.buggy].stats.accel);
    // A tune sent by another browser does not get through.
    expect(entrant(cleanPlayer(me))).not.toHaveProperty('tune');
    const cheat = new Race(trackFor('coral'), [{ name: 'X', buggy: 0, driver: 0, player: 'x', tune: [3, 3, 3, 3, 3, 3] }], 1);
    expect(cheat.racers[0].vehicle.stats).toEqual({ ...BUGGIES[0].stats, hop: BUGGIES[0].stats.hop * config.knockout.leap });
  });
});
