/**
 * Sounds with too much grit for plain oscillators, made by ZzFX. In order: volume, randomness, frequency, attack, sustain,
 * release, shape (4 is noise), curve, slide, delta slide, pitch jump, jump time, repeat, noise, modulation, crush, delay,
 * sustain volume, decay, tremolo, filter (negative cuts highs, positive cuts lows). https://killedbyapixel.github.io/ZzFX
 */
const RECIPES = {
  blast: [1, 0, 72, 0.004, 0.1, 0.85, 4, 2.4, 0, 0, 0, 0, 0, 0.7, 0, 0.35, 0, 0.6, 0.14, 0, -2600],
  crunch: [1, 0, 210, 0, 0.03, 0.2, 4, 1.5, -3, 0, 0, 0, 0.035, 1.1, 0, 0.12, 0, 0.45, 0.05, 0, 260],
  splash: [1, 0, 1400, 0.02, 0.05, 0.42, 4, 0.7, -6, 0, 0, 0, 0, 1.6, 0, 0, 0.03, 0.5, 0.1, 0, 700],
  nitro: [1, 0, 58, 0.03, 0.16, 0.5, 3, 1.4, 5, 0, 0, 0, 0, 0.5, 0, 0.04, 0, 0.65, 0.1, 0, -3200],
  pickup: [1, 0, 660, 0.004, 0.05, 0.2, 1, 1.5, 0, 0, 330, 0.055, 0, 0, 0, 0, 0.05, 0.7, 0.03],
  zap: [1, 0, 320, 0, 0.12, 0.28, 3, 2, -1.5, 0, 0, 0, 0.028, 0.35, 18, 0.08, 0.02, 0.6, 0.05, 0, 300],
} as const;
export type SampleName = keyof typeof RECIPES;

type Build = (...recipe: number[]) => ArrayLike<number>;

/** One recipe as samples, as loud at its loudest as every other. */
export function bake(build: Build, name: SampleName): Float32Array<ArrayBuffer> {
  const data = Float32Array.from(build(...RECIPES[name]), (n) => (Number.isFinite(n) ? n : 0));
  const peak = data.reduce((top, n) => Math.max(top, Math.abs(n)), 1e-4);
  return data.map((n) => (n / peak) * 0.9);
}

/** Only after the first tap: ZzFX opens its own audio output as it loads, which browsers refuse before then. */
export async function loadSamples(ctx: AudioContext): Promise<Map<SampleName, AudioBuffer>> {
  const { ZZFX } = await import('zzfx');
  // Everything here goes through the game's own mixer, so that spare output is not wanted.
  void ZZFX.audioContext.close();
  const out = new Map<SampleName, AudioBuffer>();
  for (const name of Object.keys(RECIPES) as SampleName[]) {
    const data = bake((...recipe) => ZZFX.buildSamples(...recipe), name);
    const buffer = ctx.createBuffer(1, data.length, ZZFX.sampleRate);
    buffer.copyToChannel(data, 0);
    out.set(name, buffer);
  }
  return out;
}
