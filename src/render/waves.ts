import { clamp } from '../core/math';

interface Wave {
  /** Way it travels, as a unit vector. */
  x: number;
  z: number;
  height: number;
  /** Radians per metre and per second. */
  k: number;
  speed: number;
  /** How far the water is pushed together at the crest, as a share of a full curl. */
  sharp: number;
}

const wave = (angle: number, length: number, height: number, sharp: number): Wave => {
  const k = (Math.PI * 2) / length;
  // Long waves outrun short ones, as they do on real deep water.
  return { x: Math.cos(angle), z: Math.sin(angle), height, k, speed: Math.sqrt(9.8 * k), sharp };
};
/** Rolling swell, from the longest down. Lengths share no common multiple, so it never visibly repeats. */
const WAVES = [wave(0.7, 47, 0.4, 0.75), wave(1.25, 29, 0.27, 0.8), wave(0.15, 17.3, 0.17, 0.85), wave(1.9, 9.1, 0.085, 0.8)];

/** Depth (m) over which a swell dies: gone in the shallows cars can drive through, whole out at sea. */
const SHOAL = [0.7, 5.5] as const;
const calmed = (depth: number) => {
  const k = clamp((depth - SHOAL[0]) / (SHOAL[1] - SHOAL[0]), 0, 1);
  return k * k * (3 - 2 * k);
};

/** The sea above its resting level at a point, as drawn there. `pinch` near 1 is a crest about to break. */
export function seaAt(x: number, z: number, time: number, depth: number, swell: number, out: { height: number; pinch: number }) {
  const deep = calmed(depth) * swell;
  out.height = out.pinch = 0;
  for (const w of WAVES) {
    const s = Math.sin((x * w.x + z * w.z) * w.k - time * w.speed);
    out.height += w.height * deep * s;
    out.pinch += w.sharp * w.height * w.k * deep * s;
  }
  out.pinch *= PINCH;
  return out;
}
/** Brings the sum of all crests meeting to 1. */
const PINCH = 1 / WAVES.reduce((sum, w) => sum + w.sharp * w.height * w.k, 0);

const f = (n: number) => n.toFixed(5);
/**
 * `rolling(at, deep, far)`: how a point of the resting sea is moved.
 * `rolled(at, deep, far, slope, pinch)`: the same waves as a slope and crest, worked out per pixel.
 * Waves too short for the mesh, or for a pixel, at that distance are left out.
 */
export const WAVES_GLSL = /* glsl */ `
  uniform float time, swell;
  float calmed(float depth) { return smoothstep(${f(SHOAL[0])}, ${f(SHOAL[1])}, depth) * swell; }
  vec3 rolling(vec2 at, float deep, float far) {
    vec3 move = vec3(0.0);
    float p, keep;
    ${WAVES.map((w) => `
    p = dot(at, vec2(${f(w.x)}, ${f(w.z)})) * ${f(w.k)} - time * ${f(w.speed)};
    keep = deep * (1.0 - smoothstep(${f((Math.PI * 14) / w.k)}, ${f((Math.PI * 40) / w.k)}, far));
    move += vec3(${f(w.x * w.sharp * w.height)} * cos(p), ${f(w.height)} * sin(p), ${f(w.z * w.sharp * w.height)} * cos(p)) * keep;`).join('')}
    return move;
  }
  void rolled(vec2 at, float deep, float far, out vec2 slope, out float pinch) {
    slope = vec2(0.0);
    pinch = 0.0;
    float p, keep;
    ${WAVES.map((w) => `
    p = dot(at, vec2(${f(w.x)}, ${f(w.z)})) * ${f(w.k)} - time * ${f(w.speed)};
    keep = deep * (1.0 - 0.7 * smoothstep(${f((Math.PI * 40) / w.k)}, ${f((Math.PI * 160) / w.k)}, far));
    slope += vec2(${f(w.x)}, ${f(w.z)}) * ${f(w.height * w.k)} * cos(p) * keep;
    pinch += ${f(w.sharp * w.height * w.k * PINCH)} * sin(p) * keep;`).join('')}
  }`;
