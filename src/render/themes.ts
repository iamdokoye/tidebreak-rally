import { Color, Vector3 } from 'three';
import type { CoverLook } from './cover';
import type { MapId } from '../track/maps';
import type { Surface } from '../track/ribbon';
import { color, palette } from './palette';

/** The light, air and ground of one map. */
/** The finished picture, after tone mapping. */
export interface Grade {
  /** Tint of dark and bright areas; mid grey and white leave them alone. */
  shadows: string;
  lights: string;
  contrast: number;
  saturation: number;
  vignette: number;
  /** How thick the air is for shafts of sunlight. It is added over the road, so driving into a strong sun needs little. */
  air: number;
}

export interface Theme {
  /** Direction towards the sun. */
  sun: Vector3;
  sunColor: string;
  sunPower: number;
  /** Light from the sky, from the ground, and how strong. */
  fill: [sky: string, ground: string, power: number];
  sky: { top: string; warm: string; haze: string; cloud: string; shade: string; clouds: number; stars: number };
  fog: { near: number; far: number };
  /** What shaded and shiny surfaces reflect: sky above, horizon, ground. */
  bounce: { top: string; haze: string; ground: string; power: number };
  /** `swell` is how high the open sea rolls: 0 a mill pond, 1 a fresh breeze, 1.5 rough. */
  water: { shallow: string; deep: string; swell: number };
  exposure: number;
  /** Colour of the open land. */
  land: (x: number, z: number, h: number, out: Color) => Color;
  paved: boolean;
  road: Record<Surface | 'cobble', string>;
  /** Built walls and their caps, then rock faces: usual, pale and deep. */
  stone: [wall: string, cap: string, face: string, pale: string, deep: string];
  /** Far-off land from the shore up. */
  hills: [shore: string, slope: string, peak: string];
  /** Grass and stones on open land. */
  cover?: CoverLook;
  grade: Grade;
  /** What tyres throw up. */
  dust: string;
  /** Behind the loading bar. */
  loading: string;
}

/** The same places at another hour, for some championship stages. Only light and air change, so switching is instant. */
export const altLight = (map: MapId): Theme => ({ ...themes[map], ...hours[map] });

const smooth = (a: number, b: number, v: number) => {
  const k = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
const SAND = color(palette.sand);
const WET = color(palette.wetSand);
const GRASS = color('#a9ab62');
const HILL = color('#dda06a');
const PAVING = color('#a89a8c');
const PARK = color('#6f8a4a');
const QUAY = color('#6d645f');
const ASH = color('#5b5455');
const BASALT = color('#2f2b31');
const RUST = color('#6e3a2c');
const GLASS = color('#1d1c24');
const MOSS = color('#4c5a34');
const SNOW = color('#dce8f4');
const DRIFT = color('#b5cde3');
const SLATE = color('#4a5c74');
const GLACIER = color('#6ec8dc');

export const themes: Record<MapId, Theme> = {
  coral: {
    grade: { shadows: '#6f7a96', lights: '#fff3df', contrast: 0.34, saturation: 1.06, vignette: 0.2, air: 0.6 },
    cover: { blades: ['#b9b365', '#8fa04e'], grass: [1.3, 40, 0.55], stone: '#d3a67c' },
    sun: new Vector3(-0.66, 0.27, 0.68).normalize(),
    sunColor: '#ffb070',
    sunPower: 4.6,
    fill: ['#c3b2ea', '#e09a7c', 0.8],
    sky: { top: '#4a4fa8', warm: '#ffb070', haze: '#e6a8b4', cloud: '#ffd3bd', shade: '#a081b4', clouds: 0.5, stars: 0 },
    fog: { near: 60, far: 1900 },
    bounce: { top: '#8a83cc', haze: '#f0b5a4', ground: '#b9805f', power: 0.68 },
    water: { shallow: '#4fd0cb', deep: '#2a6d9c', swell: 1.4 },
    exposure: 1,
    /** Sand by height and place: wet at the shore, grassy inland, terracotta on the high dunes. */
    land: (x, z, h, out) => {
      const patch = Math.sin(x * 0.045 + Math.sin(z * 0.05) * 1.8) * Math.sin(z * 0.052 + 1) + Math.sin(x * 0.013 - z * 0.017);
      out.copy(SAND).lerp(GRASS, 0.62 * smooth(0.25, 1.1, patch) * smooth(1.6, 3.4, h) * (1 - smooth(11, 17, h)));
      out.lerp(HILL, 0.5 * smooth(9, 22, h)).lerp(WET, 1 - smooth(0.1, 0.9, h));
      return out.multiplyScalar(1 + 0.05 * Math.sin(x * 0.05 + Math.sin(z * 0.04) * 2) * Math.sin(z * 0.06));
    },
    paved: false,
    road: { packed: palette.packedSand, wet: '#9a6a48', deep: '#eebf80', metal: '#eadfce', water: palette.wetSand, asphalt: '#6b6664', flood: palette.wetSand, lava: palette.wetSand, ice: '#9de0f0', cobble: '#d3a980' },
    stone: ['#d6b48c', '#efd9b4', palette.rock, '#e9b482', '#6d4334'],
    hills: [palette.sand, '#8b9c58', palette.rock],
    dust: '#e2b083',
    loading: 'Getting the beach ready',
  },
  city: {
    grade: { shadows: '#6c6f9c', lights: '#fff0e2', contrast: 0.4, saturation: 0.98, vignette: 0.26, air: 1 },
    sun: new Vector3(-0.78, 0.2, 0.6).normalize(),
    sunColor: '#ff8f62',
    sunPower: 3.4,
    fill: ['#8c8fdc', '#a8688c', 0.95],
    sky: { top: '#1d2466', warm: '#ff8a5e', haze: '#a9789f', cloud: '#f79a94', shade: '#54478a', clouds: 0.62, stars: 1 },
    fog: { near: 50, far: 1700 },
    bounce: { top: '#5a5fb4', haze: '#d98a94', ground: '#5f4a62', power: 0.75 },
    water: { shallow: '#46a9a8', deep: '#1f4f6b', swell: 0.45 },
    exposure: 1.08,
    land: (x, z, h, out) => {
      const patch = Math.sin(x * 0.031 + Math.sin(z * 0.027) * 2) + Math.sin(z * 0.036 - x * 0.011);
      out.copy(PAVING).lerp(PARK, 0.85 * smooth(0.7, 0.95, patch) * smooth(1.4, 1.9, h));
      return out.lerp(QUAY, 1 - smooth(0.4, 1.4, h)).multiplyScalar(1 + 0.05 * Math.sin(x * 0.11) * Math.sin(z * 0.13));
    },
    paved: true,
    road: { packed: '#8d7f74', wet: '#5a5450', deep: '#7f8f4e', metal: '#c9b9a4', water: '#6d645f', asphalt: '#7d746c', flood: '#6d645f', lava: '#6d645f', ice: '#9de0f0', cobble: '#d3a980' },
    stone: ['#d6b48c', '#efd9b4', palette.rock, '#e9b482', '#6d4334'],
    hills: [palette.sand, '#8b9c58', palette.rock],
    dust: '#a3949f',
    loading: 'Switching the street lights on',
  },
  // A smoky sunset over black rock, so the lava is the brightest thing there is.
  ember: {
    grade: { shadows: '#77706f', lights: '#ffe9cf', contrast: 0.4, saturation: 1.06, vignette: 0.28, air: 0.3 },
    cover: { blades: ['#8d8446', '#6b6236'], grass: [1.4, 12, 0.32], stone: '#5d5356' },
    sun: new Vector3(0.72, 0.3, -0.62).normalize(),
    sunColor: '#ffb478',
    sunPower: 4.8,
    fill: ['#a9adc8', '#b0644a', 1.1],
    sky: { top: '#2c3050', warm: '#ff8a40', haze: '#bd7a5e', cloud: '#d98a62', shade: '#443c4c', clouds: 0.66, stars: 0 },
    fog: { near: 50, far: 1500 },
    bounce: { top: '#747a9c', haze: '#d6966c', ground: '#6a4234', power: 0.85 },
    water: { shallow: '#4a8f96', deep: '#22485f', swell: 1.4 },
    exposure: 1.1,
    /** Black glass at the shore, ash and rust above, a little moss where nothing has burnt lately. */
    land: (x, z, h, out) => {
      const patch = Math.sin(x * 0.041 + Math.sin(z * 0.046) * 1.9) * Math.sin(z * 0.049 + 1) + Math.sin(x * 0.012 - z * 0.019);
      out.copy(BASALT).lerp(ASH, 0.75 * smooth(-0.5, 0.9, patch)).lerp(MOSS, 0.6 * smooth(0.5, 1.2, patch) * smooth(1.6, 3.4, h) * (1 - smooth(9, 14, h)));
      out.lerp(RUST, 0.55 * smooth(12, 26, h) * smooth(-0.9, 0.4, -patch)).lerp(GLASS, 1 - smooth(0.4, 2.2, h));
      return out.multiplyScalar(1 + 0.08 * Math.sin(x * 0.06 + Math.sin(z * 0.05) * 2) * Math.sin(z * 0.07));
    },
    paved: false,
    road: { packed: '#8a8078', wet: '#57504e', deep: '#5b5455', metal: '#8f8780', water: '#2c2933', asphalt: '#6b6664', flood: '#2c2933', lava: '#4a3a3c', ice: '#9de0f0', cobble: '#8f8680' },
    stone: ['#736b69', '#9a908a', '#514746', '#7a6258', '#241f24'],
    hills: ['#29262d', '#3d363a', '#4d3936'],
    dust: '#8c7c78',
    loading: 'Letting the lava cool',
  },
  // Crisp alpine twilight: blue-white snow, glowing turquoise ice, and warm alpenglow on the peaks.
  frost: {
    grade: { shadows: '#5c729c', lights: '#f6fbff', contrast: 0.34, saturation: 1.08, vignette: 0.22, air: 0.55 },
    cover: { blades: ['#b9d6ec', '#8fb6d8'], grass: [1.1, 24, 0.25], stone: '#8ea8c2' },
    sun: new Vector3(-0.62, 0.32, 0.72).normalize(),
    sunColor: '#ffd2b8',
    sunPower: 4.1,
    fill: ['#9ad8f4', '#6b84b0', 0.95],
    sky: { top: '#1c2b66', warm: '#f4a898', haze: '#9bc4e6', cloud: '#e6d8f2', shade: '#4c5f9c', clouds: 0.52, stars: 0.7 },
    fog: { near: 55, far: 1700 },
    bounce: { top: '#68a6d8', haze: '#c6dff2', ground: '#6f8aa8', power: 0.8 },
    water: { shallow: '#7ce2ec', deep: '#245d8c', swell: 0.4 },
    exposure: 1.02,
    land: (x, z, h, out) => {
      const patch = Math.sin(x * 0.038 + Math.sin(z * 0.044) * 1.7) * Math.sin(z * 0.041 + 0.8) + Math.sin(x * 0.015 - z * 0.018);
      out.copy(SNOW).lerp(DRIFT, 0.55 * smooth(-0.3, 0.9, patch)).lerp(SLATE, 0.65 * smooth(16, 30, h) * smooth(-0.6, 0.6, -patch));
      out.lerp(GLACIER, (1 - smooth(0.3, 1.8, h)) * 0.72);
      return out.multiplyScalar(1 + 0.04 * Math.sin(x * 0.06) * Math.sin(z * 0.06));
    },
    paved: false,
    road: { packed: '#c4d8ea', wet: '#84b8d8', deep: '#dce8f4', metal: '#9fb4c8', water: '#5fb6d4', asphalt: '#6b7788', flood: '#5fb6d4', lava: '#5fb6d4', ice: '#8ae0f2', cobble: '#8c9eb0' },
    stone: ['#92a6bc', '#d4e4f2', '#5b728e', '#a8d4ec', '#2e415e'],
    hills: ['#9cc6e2', '#6480a4', '#e4f0fa'],
    dust: '#d4eaf8',
    loading: 'Clearing the ice',
  },
};

const hours: Record<MapId, Partial<Theme>> = {
  // A clear morning, with the sun still low enough for long shadows.
  coral: {
    grade: { shadows: '#76808c', lights: '#fffdf4', contrast: 0.26, saturation: 1.1, vignette: 0.14, air: 0.7 },
    sun: new Vector3(0.62, 0.52, 0.42).normalize(),
    sunColor: '#fff0d2',
    sunPower: 4.3,
    fill: ['#a9d4f5', '#d9b48c', 0.95],
    sky: { top: '#2f7fd0', warm: '#cfe6ee', haze: '#b9d9e6', cloud: '#ffffff', shade: '#a9c3d8', clouds: 0.42, stars: 0 },
    bounce: { top: '#6fa9e0', haze: '#d3e6ea', ground: '#c9a071', power: 0.72 },
    exposure: 0.95,
  },
  // Late night: a cold moon, and the street lights doing the work.
  city: {
    grade: { shadows: '#666f9e', lights: '#fff6ea', contrast: 0.38, saturation: 1.12, vignette: 0.3, air: 0.8 },
    sun: new Vector3(0.5, 0.55, -0.5).normalize(),
    sunColor: '#9db8ff',
    sunPower: 1.9,
    fill: ['#5d6cc0', '#5a4a78', 1],
    sky: { top: '#080c2c', warm: '#4b4a92', haze: '#3d4078', cloud: '#5a5f9c', shade: '#1b1d48', clouds: 0.4, stars: 1 },
    bounce: { top: '#3a4390', haze: '#7470b0', ground: '#4a3f5c', power: 0.8 },
    exposure: 1.2,
  },
  // After dark, under its own smoke: the lava does the lighting.
  ember: {
    grade: { shadows: '#6a6a90', lights: '#ffe4cc', contrast: 0.4, saturation: 1.1, vignette: 0.32, air: 1.2 },
    sun: new Vector3(-0.45, 0.6, 0.5).normalize(),
    sunColor: '#a9b4f0',
    sunPower: 1.7,
    fill: ['#5f64a8', '#b0523c', 1.15],
    sky: { top: '#0c0a22', warm: '#8a3f3a', haze: '#5a3642', cloud: '#7a4448', shade: '#1c1626', clouds: 0.6, stars: 1 },
    bounce: { top: '#40406f', haze: '#94504a', ground: '#6b332c', power: 0.9 },
    exposure: 1.25,
  },
  // Bright glacial morning with sharp blue shadows and crisp alpine air.
  frost: {
    grade: { shadows: '#6082b4', lights: '#ffffff', contrast: 0.28, saturation: 1.12, vignette: 0.14, air: 0.65 },
    sun: new Vector3(0.58, 0.56, 0.44).normalize(),
    sunColor: '#fff6e8',
    sunPower: 4.5,
    fill: ['#b0e2ff', '#8eaed0', 1.05],
    sky: { top: '#1d68c4', warm: '#c4ecff', haze: '#d0ecfa', cloud: '#ffffff', shade: '#92b4d8', clouds: 0.36, stars: 0 },
    bounce: { top: '#6cb4ec', haze: '#d8f0fc', ground: '#9ab4cc', power: 0.85 },
    exposure: 0.96,
  },
};
