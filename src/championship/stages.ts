import type { Item } from '../race/items';
import type { Entrant } from '../race/race';
import type { Level, Rules, Trick, Twist } from '../race/rules';
import type { MapId } from '../track/maps';

/** What has to be done to clear a stage. `need` is how many, how many seconds, or for `clean` the most allowed. */
export type Goal =
  | { kind: 'place' }
  | { kind: 'boost' | 'drift' | 'slide' | 'air' | 'knock' | 'smash' | 'clean' | 'time' | 'mark'; need: number };

export interface Stage {
  name: string;
  goal: Goal;
  /** Finishing here or better is also needed. Left out: any place will do. */
  place?: number;
  laps: number;
  level: Level;
  /** Fine tuning of the computers' top speed, 1 for as they are. */
  pace?: number;
  only?: Item;
  /** Seconds between drop-outs. The race then has no laps to count. */
  dropEvery?: number;
  /** Raced in the map's other light. */
  alt?: true;
}

export interface Boss {
  name: string;
  title: string;
  /** What to expect, in one line. */
  threat: string;
  trick: Trick;
  buggy: number;
  driver: number;
  /** Which paint, if not the usual pale one. */
  paint?: number;
  /** What beating them opens. */
  prize: string;
}

export interface Chapter {
  map: MapId;
  boss: Boss;
  /** Twelve stages, then the boss. Progress is saved by position, so do not reorder them. */
  stages: Stage[];
}

/** Stages before the boss. */
export const BOSS = 12;

export const CHAPTERS: Chapter[] = [
  {
    map: 'coral',
    boss: { name: 'Barnacle', title: 'Old Barnacle', threat: 'Drops wreckage in your path, and more of it every lap.', trick: 'scrap', buggy: 2, driver: 4, prize: 'Old Barnacle joins as a driver' },
    stages: [
      { name: 'First wave', goal: { kind: 'place' }, place: 5, laps: 2, level: 'easy' },
      { name: 'Light the tank', goal: { kind: 'boost', need: 3 }, laps: 2, level: 'easy' },
      { name: 'Loose sand', goal: { kind: 'drift', need: 8 }, laps: 2, level: 'easy', alt: true },
      { name: 'Troublemaker', goal: { kind: 'knock', need: 2 }, laps: 2, level: 'easy' },
      { name: 'Against the tide', goal: { kind: 'time', need: 90 }, laps: 1, level: 'easy', alt: true },
      { name: 'Clean paint', goal: { kind: 'clean', need: 4 }, place: 4, laps: 2, level: 'easy', pace: 1.03 },
      { name: 'Big air', goal: { kind: 'air', need: 2.5 }, laps: 3, level: 'easy', pace: 1.03, alt: true },
      { name: 'Last one out', goal: { kind: 'place' }, place: 4, laps: Infinity, dropEvery: 25, level: 'easy', pace: 1.05 },
      { name: 'Beach clearance', goal: { kind: 'smash', need: 10 }, laps: 2, level: 'easy', pace: 1.05, alt: true },
      { name: 'Marked car', goal: { kind: 'mark', need: 1 }, laps: 2, level: 'easy', pace: 1.06 },
      { name: 'Skimmers', goal: { kind: 'place' }, place: 3, laps: 2, level: 'easy', pace: 1.07, only: 'disc', alt: true },
      { name: 'King of the beach', goal: { kind: 'place' }, place: 1, laps: 3, level: 'easy', pace: 1.09 },
      { name: 'Old Barnacle', goal: { kind: 'place' }, place: 1, laps: 3, level: 'medium', pace: 0.985 },
    ],
  },
  {
    map: 'city',
    boss: { name: 'Volt', title: 'Madame Volt', threat: 'Cuts the street lights and boosts away. Later, not every car in the dark is real.', trick: 'dark', buggy: 3, driver: 5, prize: 'Madame Volt joins as a driver' },
    stages: [
      { name: 'Rush hour', goal: { kind: 'place' }, place: 4, laps: 2, level: 'easy', pace: 1.05 },
      { name: 'One long slide', goal: { kind: 'slide', need: 2.5 }, laps: 2, level: 'easy', pace: 1.05, alt: true },
      { name: 'Road rage', goal: { kind: 'knock', need: 4 }, laps: 2, level: 'easy', pace: 1.06 },
      { name: 'Night shift', goal: { kind: 'boost', need: 5 }, laps: 2, level: 'easy', pace: 1.06, alt: true },
      { name: 'Market day', goal: { kind: 'smash', need: 8 }, laps: 2, level: 'easy', pace: 1.07 },
      { name: 'Last tram', goal: { kind: 'time', need: 80 }, laps: 1, level: 'easy', alt: true },
      { name: 'Wanted', goal: { kind: 'mark', need: 2 }, laps: 3, level: 'easy', pace: 1.07 },
      { name: 'Lights out', goal: { kind: 'place' }, place: 3, laps: Infinity, dropEvery: 25, level: 'easy', pace: 1.05, alt: true },
      { name: 'Drone delivery', goal: { kind: 'place' }, place: 3, laps: 2, level: 'easy', pace: 1.09, only: 'drone' },
      { name: 'Rooftop run', goal: { kind: 'air', need: 2.5 }, laps: 3, level: 'medium', pace: 0.95, alt: true },
      { name: 'No scratches', goal: { kind: 'clean', need: 4 }, place: 3, laps: 2, level: 'easy', pace: 1.1 },
      { name: 'King of the bay', goal: { kind: 'place' }, place: 1, laps: 3, level: 'medium', pace: 0.94 },
      { name: 'Madame Volt', goal: { kind: 'place' }, place: 1, laps: 3, level: 'medium', pace: 0.942 },
    ],
  },
  {
    map: 'ember',
    boss: { name: 'Cinder', title: 'Cinder', threat: 'Sets the road alight behind them, in a new pattern every lap.', trick: 'fire', buggy: 5, driver: 6, paint: 10, prize: 'Cinder joins as a driver' },
    stages: [
      { name: 'Hot start', goal: { kind: 'place' }, place: 4, laps: 2, level: 'medium', pace: 0.92 },
      { name: 'Bellows', goal: { kind: 'boost', need: 6 }, laps: 2, level: 'medium', pace: 0.92, alt: true },
      { name: 'Over the crater', goal: { kind: 'air', need: 4 }, laps: 3, level: 'medium', pace: 0.93 },
      { name: 'Hammer and tongs', goal: { kind: 'knock', need: 5 }, laps: 3, level: 'medium', pace: 0.93, alt: true },
      { name: 'Before it cools', goal: { kind: 'time', need: 82 }, laps: 1, level: 'medium' },
      { name: 'Scrap run', goal: { kind: 'smash', need: 12 }, place: 5, laps: 2, level: 'medium', pace: 0.94 },
      { name: 'Slow pour', goal: { kind: 'drift', need: 16 }, laps: 2, level: 'medium', pace: 0.94, alt: true },
      { name: 'Marked by fire', goal: { kind: 'mark', need: 2 }, laps: 3, level: 'medium', pace: 0.94 },
      { name: 'Dying embers', goal: { kind: 'place' }, place: 2, laps: Infinity, dropEvery: 25, level: 'medium', pace: 0.94, alt: true },
      { name: 'Minefield', goal: { kind: 'place' }, place: 3, laps: 2, level: 'medium', pace: 0.95, only: 'mine' },
      { name: 'Not a scorch', goal: { kind: 'clean', need: 3 }, place: 3, laps: 2, level: 'medium', pace: 0.95, alt: true },
      { name: 'King of the mountain', goal: { kind: 'place' }, place: 1, laps: 3, level: 'medium', pace: 0.97 },
      { name: 'Cinder', goal: { kind: 'place' }, place: 1, laps: 3, level: 'medium', pace: 1.01 },
    ],
  },
  {
    map: 'frost',
    boss: { name: 'Plough', title: 'The Plough', threat: 'Throws up blinding whiteouts and leaves snowdrifts in your path.', trick: 'snow', buggy: 2, driver: 7, paint: 11, prize: 'The Plough joins as a driver' },
    stages: [
      { name: 'First freeze', goal: { kind: 'place' }, place: 4, laps: 2, level: 'medium', pace: 0.94 },
      { name: 'Thin ice', goal: { kind: 'drift', need: 18 }, laps: 2, level: 'medium', pace: 0.94, alt: true },
      { name: 'Cold burn', goal: { kind: 'boost', need: 6 }, laps: 2, level: 'medium', pace: 0.95 },
      { name: 'Snowball fight', goal: { kind: 'knock', need: 5 }, laps: 3, level: 'medium', pace: 0.95, alt: true },
      { name: 'Alpine sprint', goal: { kind: 'time', need: 84 }, laps: 1, level: 'medium' },
      { name: 'Glacier leap', goal: { kind: 'air', need: 3.5 }, laps: 3, level: 'medium', pace: 0.96, alt: true },
      { name: 'Long skate', goal: { kind: 'slide', need: 3 }, laps: 2, level: 'medium', pace: 0.96 },
      { name: 'Frostbite', goal: { kind: 'place' }, place: 3, laps: 2, level: 'medium', pace: 0.97, only: 'frost', alt: true },
      { name: 'Lodge clearing', goal: { kind: 'smash', need: 10 }, place: 4, laps: 2, level: 'medium', pace: 0.97 },
      { name: 'Cold trail', goal: { kind: 'mark', need: 2 }, laps: 3, level: 'medium', pace: 0.98, alt: true },
      { name: 'Last thaw', goal: { kind: 'place' }, place: 2, laps: Infinity, dropEvery: 25, level: 'hard', pace: 0.94 },
      { name: 'King of the peak', goal: { kind: 'place' }, place: 1, laps: 3, level: 'hard', pace: 0.95, alt: true },
      { name: 'The Plough', goal: { kind: 'place' }, place: 1, laps: 3, level: 'hard', pace: 0.97 },
    ],
  },
];

/** Chapters still to be built: their tracks do not exist yet. */
export const COMING = ['Mosswater', 'Redrock Mine', 'Skyhook'];

export const ordinalPlace = (place: number) => (place === 1 ? 'Finish first' : `Finish in the top ${place}`);

/** The whole requirement in one sentence. */
export function describe({ goal, place, dropEvery }: Stage): string {
  if (dropEvery) return place === 1 ? 'Be the last one left' : `Be one of the last ${place} left`;
  const n = goal.kind === 'place' ? 0 : goal.need;
  const times = n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`;
  const task = {
    place: '',
    boost: `Use boost ${times}`,
    drift: `Drift for ${n} seconds in total`,
    slide: `Hold one drift for ${n} seconds`,
    air: `Spend ${n} seconds in the air`,
    knock: `Hit or flatten rivals ${times}`,
    smash: `Smash ${n} things`,
    clean: `Take ${n} hits at most`,
    time: `Finish within ${n} seconds`,
    mark: `Hit the marked car ${times} and finish ahead of it`,
  }[goal.kind];
  if (!task) return ordinalPlace(place ?? 8);
  return place ? `${task} and ${ordinalPlace(place).toLowerCase()}` : task;
}

/** The one thing worth knowing about how it is counted. */
export function tip({ goal, only, dropEvery }: Stage): string {
  if (dropEvery) return `The car in last place drops out every ${dropEvery} seconds.`;
  if (only) return `Every capsule holds a ${{ disc: 'skim disc', drone: 'homing drone', mine: 'tide mine', frost: 'frost bomb', surge: 'tide surge' }[only as string]}.`;
  return {
    place: 'Drift and jump to fill the tank, then burn it on the straights.',
    boost: 'Each one has to burn for half a second.',
    drift: 'Any drift counts, long or short.',
    slide: 'Letting go of drift, or a hit, starts it again.',
    air: 'Ramps and crests count. Hops do not.',
    knock: 'Mines, drones, discs, ripples, holograms and flattening rivals all count.',
    smash: 'Crates, barrels, small palms, crabs and the like.',
    clean: 'Hop over ripples and discs, or carry a shield.',
    time: 'You are alone on the track.',
    mark: 'It has an arrow over it.',
  }[goal.kind];
}

/** What each star takes, for the stage screen. */
export function starRules({ goal, place }: Stage): [string, string, string] {
  if (goal.kind === 'time') return ['Clear it', `Under ${trial(goal.need, 2)} s`, `Under ${trial(goal.need, 3)} s`];
  if (place === 1) return ['Win', `Win by ${LEAD[0]} m`, `Win by ${LEAD[1]} m`];
  return ['Clear it', 'Also finish top 3', 'Also finish first'];
}
/** Metres in front at the line for the second and third star, where winning is the least you can do. */
export const LEAD = [40, 100];
export const trial = (need: number, stars: 2 | 3) => Math.round(need * (stars === 2 ? 0.94 : 0.88));

/** The race a stage asks for. */
export function setup(chapter: Chapter, index: number): { rules: Rules; twist: Twist } {
  const { laps, level, pace, only, dropEvery, goal } = chapter.stages[index];
  const { boss } = chapter;
  const twist: Twist = { laps, pace, only, dropEvery, knockout: true };
  if (goal.kind === 'time') Object.assign(twist, { rivals: 0, bare: true });
  if (index === BOSS) {
    const entrant: Entrant = { name: boss.name, buggy: boss.buggy, driver: boss.driver, player: null, ...(boss.paint !== undefined && { paint: boss.paint }) };
    Object.assign(twist, { boss: entrant, trick: boss.trick });
  }
  return { rules: { mode: 'coop', level, map: chapter.map }, twist };
}
