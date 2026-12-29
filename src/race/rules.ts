import { config } from '../config';

/** How good the computer drivers are. */
export const LEVELS = {
  easy: { name: 'Easy', blurb: 'Relaxed. They brake early and forgive mistakes.' },
  medium: { name: 'Medium', blurb: 'A fair fight if you drift and boost.' },
  hard: { name: 'Hard', blurb: 'Fast lines, quick dodges, no mercy.' },
} as const;
export type Level = keyof typeof LEVELS;

/** Ways to race with a friend. A new mode is one more entry here. */
export const MODES = {
  coop: { name: 'Co-op', blurb: 'Both of you against the computer. Your items never hurt each other.', computers: true, friends: true, players: 1 },
  duel: { name: 'Duel', blurb: 'Just the two of you, side by side. First home wins.', computers: false, friends: false, players: 2 },
} as const;
export type Mode = keyof typeof MODES;

export interface Rules {
  mode: Mode;
  level: Level;
}

export const defaultRules = (): Rules => ({ mode: 'coop', level: 'medium' });

/** Tuning for one level. */
export const skill = (level: Level) => config[({ easy: 'aiEasy', medium: 'aiMedium', hard: 'aiHard' } as const)[level]];

/** Rules may come from storage or another browser, so check them. */
export function cleanRules(raw: unknown): Rules {
  const r = (raw ?? {}) as Partial<Rules>;
  const base = defaultRules();
  return {
    mode: typeof r.mode === 'string' && Object.hasOwn(MODES, r.mode) ? r.mode : base.mode,
    level: typeof r.level === 'string' && Object.hasOwn(LEVELS, r.level) ? r.level : base.level,
  };
}
