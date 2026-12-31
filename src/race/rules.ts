import { config } from '../config';
import type { Item } from './items';
import type { Entrant } from './race';
import { MAPS, type MapId } from '../track/maps';

/** How good the computer drivers are. */
export const LEVELS = {
  easy: { name: 'Easy', blurb: 'Relaxed. They brake early and forgive mistakes.' },
  medium: { name: 'Medium', blurb: 'A fair fight if you drift and boost.' },
  hard: { name: 'Hard', blurb: 'Fast lines, quick dodges, no mercy.' },
} as const;
export type Level = keyof typeof LEVELS;

/** Ways to race. A new mode is one more entry here. */
export const MODES = {
  coop: { name: 'Co-op', blurb: 'All of you against the computer. Your items never hurt each other.', computers: true, friends: true, players: 1 },
  duel: { name: 'Versus', blurb: 'Players only, everyone for themselves. First home wins.', computers: false, friends: false, players: 2 },
  knockout: { name: 'Knockout', blurb: 'Hop onto a car to knock it out. Everyone for themselves, last one left wins.', computers: true, friends: false, players: 1 },
  trial: { name: 'Time trial', blurb: 'Three laps alone against your best ghost. No items, pure lines.', computers: false, friends: false, players: 1 },
} as const;
export type Mode = keyof typeof MODES;

/** Modes offered in a multiplayer room. */
export const ROOM_MODES = { coop: MODES.coop, duel: MODES.duel, knockout: MODES.knockout } as const;

/** What there is to pick from on your own. */
export const SOLO = {
  coop: { name: 'Race', blurb: 'Three laps against seven drivers. First home wins.' },
  knockout: { name: 'Knockout', blurb: 'Hop onto a car to knock it out. Last one left wins.' },
  trial: { name: 'Time trial', blurb: 'Three laps alone against your saved best ghost. No items.' },
} as const;
/** The rules for racing on your own: nobody there to play Versus with. */
export const alone = (rules: Rules): Rules => (rules.mode === 'duel' ? { ...rules, mode: 'coop' } : rules);
/** The next mode along, for a room that wants a change. */
export const modeAfter = (mode: Mode): Mode => {
  const all = Object.keys(ROOM_MODES) as Mode[];
  return all[(all.indexOf(mode) + 1) % all.length];
};

export interface Rules {
  mode: Mode;
  level: Level;
  map: MapId;
}

/** What a boss does that nobody else can. */
export type Trick = 'scrap' | 'dark' | 'fire' | 'snow';

/** How a championship stage differs from an ordinary race. Only ever used alone, so it is never sent anywhere. */
export interface Twist {
  laps?: number;
  /** Computers on the grid. Left out: as many as the mode has. */
  rivals?: number;
  /** The one rival, in place of the usual ones. */
  boss?: Entrant;
  trick?: Trick;
  /** Multiplies the computers' top speed. */
  pace?: number;
  /** Capsules hold nothing else. */
  only?: Item;
  /** No capsules at all. */
  bare?: boolean;
  /** Seconds between drop-outs of whoever is last. */
  dropEvery?: number;
  /** Hopping onto a car flattens and knocks it out, outside knockout mode. */
  knockout?: boolean;
}

export const defaultRules = (): Rules => ({ mode: 'coop', level: 'medium', map: 'coral' });

/** Tuning for one level. */
export const skill = (level: Level) => config[({ easy: 'aiEasy', medium: 'aiMedium', hard: 'aiHard' } as const)[level]];

/** Rules may come from storage or another browser, so check them. */
export function cleanRules(raw: unknown): Rules {
  const r = (raw ?? {}) as Partial<Rules>;
  const base = defaultRules();
  return {
    mode: typeof r.mode === 'string' && Object.hasOwn(MODES, r.mode) ? r.mode : base.mode,
    level: typeof r.level === 'string' && Object.hasOwn(LEVELS, r.level) ? r.level : base.level,
    map: typeof r.map === 'string' && Object.hasOwn(MAPS, r.map) ? r.map : base.map,
  };
}
