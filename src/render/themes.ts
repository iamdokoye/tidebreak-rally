import { Color, Vector3 } from 'three';
import type { MapId } from '../track/maps';
import { color, palette } from './palette';

/** The light, air and ground of one map. */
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
  water: { shallow: string; deep: string };
  exposure: number;
  /** Colour of the open land. */
  land: (x: number, z: number, h: number, out: Color) => Color;
  paved: boolean;
  road: Record<'packed' | 'wet' | 'deep' | 'metal' | 'water' | 'asphalt', string>;
  /** Behind the loading bar. */
  loading: string;
}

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

export const themes: Record<MapId, Theme> = {
  coral: {
    sun: new Vector3(-0.66, 0.27, 0.68).normalize(),
    sunColor: '#ffb070',
    sunPower: 4.6,
    fill: ['#c3b2ea', '#e09a7c', 0.8],
    sky: { top: '#4a4fa8', warm: '#ffb070', haze: '#e6a8b4', cloud: '#ffd3bd', shade: '#a081b4', clouds: 0.5, stars: 0 },
    fog: { near: 60, far: 1900 },
    bounce: { top: '#8a83cc', haze: '#f0b5a4', ground: '#b9805f', power: 0.68 },
    water: { shallow: '#4fd0cb', deep: '#2a6d9c' },
    exposure: 1,
    /** Sand by height and place: wet at the shore, grassy inland, terracotta on the high dunes. */
    land: (x, z, h, out) => {
      const patch = Math.sin(x * 0.045 + Math.sin(z * 0.05) * 1.8) * Math.sin(z * 0.052 + 1) + Math.sin(x * 0.013 - z * 0.017);
      out.copy(SAND).lerp(GRASS, 0.62 * smooth(0.25, 1.1, patch) * smooth(1.6, 3.4, h) * (1 - smooth(11, 17, h)));
      out.lerp(HILL, 0.5 * smooth(9, 22, h)).lerp(WET, 1 - smooth(0.1, 0.9, h));
      return out.multiplyScalar(1 + 0.05 * Math.sin(x * 0.05 + Math.sin(z * 0.04) * 2) * Math.sin(z * 0.06));
    },
    paved: false,
    road: { packed: palette.packedSand, wet: '#9a6a48', deep: '#eebf80', metal: '#eadfce', water: palette.wetSand, asphalt: '#6b6664' },
    loading: 'Getting the beach ready',
  },
  city: {
    sun: new Vector3(-0.78, 0.2, 0.6).normalize(),
    sunColor: '#ff8f62',
    sunPower: 3.4,
    fill: ['#8c8fdc', '#a8688c', 0.95],
    sky: { top: '#1d2466', warm: '#ff8a5e', haze: '#a9789f', cloud: '#f79a94', shade: '#54478a', clouds: 0.62, stars: 1 },
    fog: { near: 50, far: 1700 },
    bounce: { top: '#5a5fb4', haze: '#d98a94', ground: '#5f4a62', power: 0.75 },
    water: { shallow: '#46a9a8', deep: '#1f4f6b' },
    exposure: 1.08,
    land: (x, z, h, out) => {
      const patch = Math.sin(x * 0.031 + Math.sin(z * 0.027) * 2) + Math.sin(z * 0.036 - x * 0.011);
      out.copy(PAVING).lerp(PARK, 0.85 * smooth(0.7, 0.95, patch) * smooth(1.4, 1.9, h));
      return out.lerp(QUAY, 1 - smooth(0.4, 1.4, h)).multiplyScalar(1 + 0.05 * Math.sin(x * 0.11) * Math.sin(z * 0.13));
    },
    paved: true,
    road: { packed: '#8d7f74', wet: '#5a5450', deep: '#7f8f4e', metal: '#c9b9a4', water: '#6d645f', asphalt: '#7d746c' },
    loading: 'Switching the street lights on',
  },
};
