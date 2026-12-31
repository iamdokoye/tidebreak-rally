import { describe, expect, it } from 'vitest';
import { cleanTimes, place, PLACES, type Time } from '../src/race/times';
import { seaAt } from '../src/render/waves';

const t = (time: number, name = ''): Time => ({ time, bestLap: time / 3, buggy: 0, driver: 0, name, at: 1 });

describe('leaderboard', () => {
  it('keeps the fastest first and drops the slowest', () => {
    let times: Time[] = [];
    for (const time of [90, 80, 100, 85]) ({ times } = place(times, t(time)));
    expect(times.map((x) => x.time)).toEqual([80, 85, 90, 100]);
    for (let i = 0; i < 12; i++) ({ times } = place(times, t(70 + i)));
    expect(times).toHaveLength(PLACES);
    expect(place(times, t(500)).rank).toBe(-1);
  });

  it('leaves whoever was first ahead of an equal time', () => {
    const { times, rank } = place([t(80, 'first')], t(80, 'second'));
    expect(rank).toBe(1);
    expect(times[0].name).toBe('first');
  });

  it('survives broken storage', () => {
    expect(cleanTimes('x')).toEqual([]);
    expect(cleanTimes([null, { time: 'fast' }, { time: -3 }, { time: NaN }, { time: 90, buggy: 99, driver: 'x', name: 7 }, { time: 60, name: 'A very long name indeed' }])).toEqual([
      { time: 60, bestLap: 0, buggy: 0, driver: 0, name: 'A very long ', at: 0 },
      { time: 90, bestLap: 0, buggy: 0, driver: 0, name: '', at: 0 },
    ]);
  });
});

describe('waves', () => {
  it('leave shallow water still, so cars and the drawn sea agree', () => {
    const out = { height: 0, pinch: 0 };
    let highest = 0;
    for (let i = 0; i < 500; i++) {
      expect(seaAt(i * 3.1, i * 1.7, i * 0.3, 0.7, 1.4, out).height).toBeCloseTo(0);
      highest = Math.max(highest, Math.abs(seaAt(i * 3.1, i * 1.7, i * 0.3, 8, 1.4, out).height));
    }
    expect(highest).toBeGreaterThan(0.6);
    expect(highest).toBeLessThan(1.5);
  });
});
