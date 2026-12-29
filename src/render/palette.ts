import { Color } from 'three';

/** 70% warm naturals, 20% white and brushed metal, 10% glowing accents. */
export const palette = {
  sand: '#fbd596',
  packedSand: '#e2a45c',
  wetSand: '#c8935c',
  rock: '#d2905f',
  rockDark: '#9c6144',
  trunk: '#a9774c',
  tyreMark: '#7d4f2c',
  leaf: '#6f9a3f',
  leafLight: '#a3b84c',
  white: '#fbf4e8',
  metal: '#cfd2d2',
  rubber: '#24212a',
  /** Cages and trim, and bare machined parts. */
  carbon: '#23222c',
  steel: '#747889',
  thrust: '#ff4fc3',
  dark: '#4a403b',
  cyan: '#4ff0ea',
  coral: '#ff6f59',
  gold: '#ffb400',
  grass: '#8fae4a',
  waterShallow: '#4fdccb',
  waterDeep: '#0f86a8',
} as const;

/** Drift sparks by the meter segment being filled: cyan, coral, gold. Index 0 is unused heat. */
export const chargeColors = ['#ffe9c4', '#19d8ff', '#ff4a35', '#ffb300'] as const;

export const color = (hex: string) => new Color(hex);
