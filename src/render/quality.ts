export interface Quality {
  name: string;
  /** Most device pixels per CSS pixel. */
  pixelRatio: number;
  /** Shadow map size, 0 for none. */
  shadows: number;
  bloom: boolean;
  samples: number;
  /** How far props are drawn, and how near they get full detail (m). */
  far: number;
  near: number;
  particles: number;
  /** Normal, roughness and occlusion maps on ground, roads and walls. */
  detail: boolean;
  /** Resolution of reflections as a share of the screen's, 0 for none. */
  mirror: number;
  /** Steps through the air when looking for shafts of light, 0 for none. Needs shadows and bloom. */
  shafts: number;
  /** Tufts of grass around the camera; there are about a third as many stones. */
  cover: number;
}

export const LEVELS: Record<string, Quality> = {
  low: { name: 'Low', pixelRatio: 1, shadows: 0, bloom: false, samples: 0, far: 170, near: 18, particles: 0.35, detail: false, mirror: 0, shafts: 0, cover: 0 },
  medium: { name: 'Medium', pixelRatio: 1.25, shadows: 1024, bloom: false, samples: 0, far: 260, near: 32, particles: 0.6, detail: true, mirror: 0, shafts: 0, cover: 1800 },
  high: { name: 'High', pixelRatio: 1.5, shadows: 2048, bloom: true, samples: 0, far: 420, near: 60, particles: 1, detail: true, mirror: 0.4, shafts: 10, cover: 5000 },
  ultra: { name: 'Ultra', pixelRatio: 2, shadows: 2048, bloom: true, samples: 4, far: 600, near: 90, particles: 1, detail: true, mirror: 0.5, shafts: 14, cover: 9000 },
};
const ORDER = ['low', 'medium', 'high'];
/** Resolution steps, as a share of the level's own. */
const SCALES = [1, 0.85, 0.72, 0.6, 0.5];
const SLOW = 1 / 53;

/**
 * Two controls, so nothing expensive ever happens mid-race.
 * The level is picked by timing this device behind the loading screen, because changing it rebuilds shaders.
 * While racing only the resolution moves, which is cheap.
 */
export class QualityControl {
  private index = 1;
  private choice = 'auto';
  private step = 0;
  /** Sharpest step not yet proved too slow. */
  private best = 0;
  private slow = 0;
  private smooth = 0;
  private settle = 2;
  /** A step down on trial: undone if it does not help, as when the device itself limits the frame rate. */
  private trial: { before: number; sum: number; frames: number } | null = null;
  private average = 1 / 60;
  private helpless = 0;
  private wantsLower = false;

  constructor(private apply: (q: Quality) => void, private applyScale: (scale: number) => void) {}

  get level(): Quality {
    return LEVELS[this.choice === 'auto' ? ORDER[this.index] : this.choice];
  }

  get scale() {
    return SCALES[this.step];
  }

  get automatic() {
    return this.choice === 'auto';
  }

  choose(choice: string) {
    this.choice = choice in LEVELS ? choice : 'auto';
    this.restart();
    this.apply(this.level);
  }

  /** Behind the loading screen: the best level this device draws within `budget` ms. `time` returns ms per frame. */
  async pick(budget: number, time: () => Promise<number>) {
    for (this.index = ORDER.length - 1; ; this.index--) {
      this.apply(this.level);
      const ms = await time();
      if (ms <= budget || this.index === 0) break;
      // Far over: skip a level instead of timing one that cannot pass either.
      if (ms > budget * 4) this.index = Math.max(1, this.index - 1);
    }
    this.restart();
  }

  /** Between races, where a pause cannot be felt. */
  beforeRace() {
    if (this.wantsLower && this.automatic && this.index > 0) {
      this.index--;
      this.restart();
      this.apply(this.level);
    }
    this.wantsLower = false;
    this.settle = 2;
  }

  /** Once per frame while racing. `frame` is the unclamped time since the last one, in seconds. */
  update(frame: number) {
    if (!this.automatic || frame > 0.25) return; // a hidden tab says nothing about speed
    if (this.settle > 0) {
      this.settle -= frame;
      return;
    }
    this.average += (frame - this.average) * 0.03;
    if (this.trial) {
      this.trial.sum += frame;
      if (++this.trial.frames < 50) return;
      const helped = this.trial.sum / this.trial.frames < this.trial.before * 0.94;
      this.trial = null;
      if (!helped) {
        this.helpless = 20;
        this.move(-1);
      }
      return;
    }
    this.helpless -= frame;
    // Leaky counters: a few bad frames are forgiven, a steady run of them is not.
    this.slow = Math.max(0, this.slow + (frame > SLOW ? frame : -frame * 1.5));
    this.smooth = frame < SLOW ? this.smooth + frame : Math.max(0, this.smooth - frame * 6);
    if (this.slow > 0.9 && this.helpless <= 0) {
      if (this.step === SCALES.length - 1) {
        this.wantsLower = true;
        this.helpless = 20;
      } else {
        this.trial = { before: this.average, sum: 0, frames: 0 };
        this.best = this.step + 1;
        this.move(1);
      }
    } else if (this.smooth > 15 && this.step > this.best) this.move(-1);
  }

  private move(by: number) {
    this.step += by;
    this.slow = this.smooth = 0;
    this.settle = 0.4;
    this.applyScale(this.scale);
  }

  private restart() {
    this.step = this.best = this.slow = this.smooth = this.helpless = 0;
    this.trial = null;
    this.settle = 2;
    this.applyScale(1);
  }
}
