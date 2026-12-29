import { describe, expect, it } from 'vitest';
import { QualityControl } from '../src/render/quality';

const make = () => {
  const log: string[] = [];
  const q = new QualityControl((l) => log.push(l.name), (s) => log.push(`x${s}`));
  return { q, log };
};
/** Run frames of whatever length the device would manage at the current settings. */
const race = (q: QualityControl, seconds: number, frame: () => number) => {
  for (let t = 0; t < seconds; ) {
    const f = frame();
    q.update(f);
    t += f;
  }
};

describe('quality', () => {
  it('picks the best level that fits the budget', async () => {
    const cost: Record<string, number> = { High: 30, Medium: 9, Low: 4 };
    for (const [budget, want] of [[40, 'High'], [11, 'Medium'], [5, 'Low'], [1, 'Low']] as const) {
      const { q } = make();
      await q.pick(budget, async () => cost[q.level.name]);
      expect(q.level.name).toBe(want);
    }
  });

  it('lowers only the resolution during a race, and only as far as needed', () => {
    const { q, log } = make();
    q.choose('auto');
    log.length = 0;
    race(q, 30, () => (q.scale > 0.75 ? 0.024 * q.scale : 1 / 60));
    expect(q.scale).toBe(0.72);
    expect(log.every((l) => l.startsWith('x'))).toBe(true);
    race(q, 60, () => (q.scale > 0.75 ? 0.024 * q.scale : 1 / 60));
    expect(q.scale).toBe(0.72); // no bouncing back up to what was too slow
  });

  it('keeps the picture sharp when the device caps frames at 30, since blurring would not help', () => {
    const { q } = make();
    q.choose('auto');
    race(q, 18, () => 1 / 30);
    expect(q.scale).toBe(1);
  });

  it('ignores single hiccups and leaves a chosen level alone', () => {
    const { q } = make();
    q.choose('auto');
    let n = 0;
    race(q, 60, () => (++n % 240 === 0 ? 0.12 : 1 / 60));
    expect(q.scale).toBe(1);
    q.choose('ultra');
    race(q, 20, () => 0.05);
    expect([q.level.name, q.scale]).toEqual(['Ultra', 1]);
  });
});
