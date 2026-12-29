export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Frame-rate independent blend factor for exponential smoothing. */
export const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** Move towards a target by at most maxDelta. */
export const approach = (v: number, target: number, maxDelta: number) =>
  v + clamp(target - v, -maxDelta, maxDelta);

/** Shortest signed difference between two angles. */
export const angleDelta = (from: number, to: number) => {
  const d = (to - from) % (Math.PI * 2);
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d;
};

/** Small seeded random generator, so scenery is the same on every load. */
export const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
};

/**
 * A critically damped spring: follows its target with weight, never overshoots,
 * and gives the same motion at any frame rate.
 */
export class Spring {
  velocity = 0;
  constructor(public value = 0) {}

  update(target: number, speed: number, dt: number): number {
    const offset = this.value - target;
    const k = this.velocity + speed * offset;
    const fade = Math.exp(-speed * dt);
    this.value = target + (offset + k * dt) * fade;
    this.velocity = (this.velocity - speed * k * dt) * fade;
    return this.value;
  }

  snap(value: number) {
    this.value = value;
    this.velocity = 0;
  }
}
