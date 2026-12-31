import { clamp, lerp } from '../core/math';
import { EMP, targetOf, type Item } from './items';
import type { Racer } from './race';

/** What a computer driver could do with one of its items right now. */
export interface Shot {
  index: number;
  way: 1 | -1;
  /** 0 not worth it, 1 as good as it gets. */
  score: number;
}

/** A shot below this is not worth taking while there is room to carry more. */
export const WORTH = 0.3;
/** The front item is favoured a little, so two equal ones are not swapped back and forth. */
const SETTLED = 0.05;

/** 1 at `full` metres or closer, down to 0 at `none`. */
const near = (d: number, full: number, none: number) => clamp((none - d) / (none - full), 0, 1);
/** Hitting them now would be wasted. Both can be seen on the car. */
const guarded = (r: Racer) => r.shield > 0 || r.vehicle.immuneLeft > 0;

/**
 * The best use of what is carried. `aim`, 0 to 1, is how well this driver checks a shot first:
 * at 0 they fire at anyone in range, at 1 never at a shield or round a corner.
 */
export function bestShot(racer: Racer, racers: Racer[], friends: (a: number, b: number) => boolean, aim: number): Shot | null {
  let ahead: Racer | null = null;
  let behind: Racer | null = null;
  let close = 0;
  let open = 0;
  const p = racer.vehicle.current.position;
  for (const r of racers) {
    if (r === racer || r.finished || friends(r.id, racer.id)) continue;
    const gap = r.progress - racer.progress;
    if (gap > 0 && (!ahead || r.progress < ahead.progress)) ahead = r;
    if (gap <= 0 && (!behind || r.progress > behind.progress)) behind = r;
    const at = r.vehicle.current.position;
    if (Math.hypot(at.x - p.x, at.z - p.z) > EMP.radius * 0.67) continue;
    close++;
    if (!guarded(r)) open++;
  }
  const front = ahead ? ahead.progress - racer.progress : Infinity;
  const back = behind ? racer.progress - behind.progress : Infinity;
  /** What is left of a score once a careful driver has seen the shot is a poor one. */
  const check = (good: boolean) => (good ? 1 : 1 - aim);
  const hits = (item: 'disc' | 'drone', way: 1 | -1) => {
    const prey = targetOf(racer, item, way, racers, friends);
    return !!prey && !guarded(prey);
  };

  const score = (item: Item, way: 1 | -1): number => {
    if (item === 'surge') return way > 0 ? 0.95 : 0;
    if (item === 'frost') {
      if (way > 0) return front < 42 ? lerp(0.5, 0.85, near(front, 12, 42)) * check(!guarded(ahead!)) : 0;
      return back < 35 ? lerp(0.45, 0.8, near(back, 6, 35)) : 0;
    }
    if (item === 'disc') {
      if (way > 0) return front < 65 ? lerp(0.5, 1, near(front, 12, 65)) * check(hits('disc', 1)) : 0;
      return back < 35 ? lerp(0.4, 0.7, near(back, 8, 35)) * check(hits('disc', -1)) : 0;
    }
    if (item === 'mine') {
      if (way < 0) return back < 60 ? lerp(0.45, 0.9, near(back, 8, 60)) : 0;
      return front < 30 ? lerp(0.35, 0.6, near(front, 8, 30)) * check(!guarded(ahead!)) : 0;
    }
    if (item === 'drone') return (way > 0 ? ahead : behind) ? (way > 0 ? 0.65 : 0.35) * check(hits('drone', way)) : 0;
    if (item === 'emp') return way > 0 && close > 0 ? Math.min(1, 0.4 + 0.2 * close) * lerp(1, open / close, aim) : 0;
    if (item === 'decoy') return way < 0 && back < 50 ? 0.5 : 0;
    return 0; // a shield is kept for what is coming
  };

  let best: Shot | null = null;
  racer.items.forEach((item, index) => {
    for (const way of [1, -1] as const) {
      const raw = score(item, way);
      const s = raw > 0 && index === 0 ? raw + SETTLED : raw;
      if (s > (best?.score ?? 0)) best = { index, way, score: s };
    }
  });
  return best;
}
