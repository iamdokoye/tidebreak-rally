import type { ItemWorld } from './items';
import type { RaceEvent, Racer } from './race';
import type { Trick } from './rules';

/** One thing done during an act: how long after its start, and how far right of the boss's own line. */
interface Beat {
  at: number;
  side: number;
}
interface Act {
  beats: Beat[];
  /** Seconds from the end of this act to the next warning. */
  rest: number;
  /** dark: seconds without lights. */
  dark?: number;
  /** snow: seconds of blizzard whiteout. */
  snow?: number;
}
interface Fight {
  /** What the player is told before each act. */
  tell: string;
  /** How far ahead of the player the boss must be for it to matter, in metres. */
  range: [number, number];
  /** One per third of the race. Each keeps what the last one taught and asks a little more. */
  acts: [Act, Act, Act];
  /** Said as the second and third begin. */
  news: [string, string];
}

/** Seconds of warning before every trick. */
export const TELL = 0.8;
/** Between the start and the first warning. */
const OPENING = 8;

const beats = (...list: [at: number, side: number][]): Beat[] => list.map(([at, side]) => ({ at, side }));

/** Every pattern leaves a way through that is wider than a car. */
export const FIGHTS: Record<Trick, Fight> = {
  scrap: {
    tell: 'Wreckage coming!',
    range: [6, 90],
    news: ['Two at a time now. Go between them', 'Three in a row now. Weave through'],
    acts: [
      { beats: beats([0, 0]), rest: 4.7 },
      { beats: beats([0, -3.4], [0, 3.4]), rest: 5.2 },
      { beats: beats([0, -3.4], [0.35, 0], [0.7, 3.4]), rest: 5.2 },
    ],
  },
  dark: {
    tell: 'The lights are flickering!',
    range: [-Infinity, Infinity],
    news: ['Now with a hologram in the dark', 'Longer in the dark, with two holograms'],
    acts: [
      { beats: [], rest: 13.2, dark: 5 },
      { beats: beats([1, 0]), rest: 13.2, dark: 5 },
      { beats: beats([1, 0], [2.6, 0]), rest: 12.2, dark: 6 },
    ],
  },
  fire: {
    tell: 'Fire coming!',
    range: [6, 110],
    news: ['The fire weaves now', 'Two walls of fire now. Stay in the middle'],
    acts: [
      { beats: beats([0, 0], [0.35, 0], [0.7, 0], [1.05, 0], [1.4, 0]), rest: 8.2 },
      { beats: beats([0, -2.6], [0.35, -1.3], [0.7, 0], [1.05, 1.3], [1.4, 2.6]), rest: 8.2 },
      { beats: beats([0, -3.2], [0, 3.2], [0.45, -3.2], [0.45, 3.2], [0.9, -3.2], [0.9, 3.2]), rest: 8.2 },
    ],
  },
  snow: {
    tell: 'Whiteout coming!',
    range: [-Infinity, Infinity],
    news: ['Blizzard with snowbanks in the road', 'Heavy whiteout and double drifts. Stay sharp'],
    acts: [
      { beats: [], rest: 12.2, snow: 5 },
      { beats: beats([0.8, 0]), rest: 12.2, snow: 5.5 },
      { beats: beats([0.8, -3.4], [0.8, 3.4]), rest: 11.5, snow: 6 },
    ],
  },
};

/** One boss against one player: rest, warn, act, and again. The boss is first on the grid. */
export class BossFight {
  /** 0 to 2. Only ever goes up. */
  phase = 0;
  state: 'rest' | 'tell' | 'act' = 'rest';
  /** How far the lights are down, 0 to 1. */
  dark = 0;
  /** How thick the blizzard whiteout is, 0 to 1. */
  whiteout = 0;
  private left = OPENING;
  private clock = 0;
  private darkLeft = 0;
  private snowLeft = 0;
  /** The act under way. A new phase never changes one halfway. */
  private act: Act;
  private done = 0;
  /** Lopsided patterns come from either side in turn. */
  private flip = 1;
  private readonly fight: Fight;

  constructor(readonly trick: Trick, private boss: Racer, private rival: Racer, private items: ItemWorld, private distance: number, private say: (type: RaceEvent['type'], n: number, racer: Racer) => void) {
    this.fight = FIGHTS[trick];
    this.act = this.fight.acts[0];
  }

  get tell() {
    return this.fight.tell;
  }
  news(phase: number) {
    return this.fight.news[phase - 1] ?? '';
  }

  step(dt: number, racing: boolean) {
    const { boss, rival, fight } = this;
    const fair = racing && !boss.finished && !rival.finished && boss.knockLeft <= 0 && rival.knockLeft <= 0;
    this.darkLeft = Math.max(0, fair ? this.darkLeft - dt : 0);
    this.dark += Math.max(-dt / 0.7, Math.min(dt / 0.5, (this.darkLeft > 0 ? 1 : 0) - this.dark));
    this.snowLeft = Math.max(0, fair ? this.snowLeft - dt : 0);
    this.whiteout += Math.max(-dt / 0.8, Math.min(dt / 0.6, (this.snowLeft > 0 ? 1 : 0) - this.whiteout));
    if (!fair) return;

    // Whoever leads brings the next phase on. Falling back never undoes it.
    const phase = Math.min(2, Math.max(0, Math.floor((Math.max(boss.progress, rival.progress) / this.distance) * 3)));
    if (phase > this.phase) {
      this.phase = phase;
      this.say('phase', phase, boss);
    }

    const ahead = boss.progress - rival.progress;
    const [near, far] = fight.range;
    const ready = ahead > near && ahead < far && (this.trick === 'dark' || this.trick === 'snow' || boss.vehicle.groundedWheels > 2);
    if (this.state === 'rest') {
      this.left -= dt;
      if (this.left > 0 || !ready) return;
      this.state = 'tell';
      this.left = TELL;
      this.say('tell', this.phase, boss);
    } else if (this.state === 'tell') {
      this.left -= dt;
      if (this.left > 0) return;
      this.state = 'act';
      this.act = fight.acts[this.phase];
      this.clock = this.done = 0;
      this.flip = -this.flip;
      if (this.act.dark) {
        this.darkLeft = this.act.dark;
        boss.vehicle.boost.add(3);
        this.say('dark', 1, boss);
      }
      if (this.act.snow) {
        this.snowLeft = this.act.snow;
        boss.vehicle.boost.add(2);
        this.say('snow', 1, boss);
      }
    } else {
      this.clock += dt;
      const { beats, rest, dark = 0, snow = 0 } = this.act;
      while (this.done < beats.length && beats[this.done].at <= this.clock) this.play(beats[this.done++], ahead);
      if (this.done < beats.length || this.clock < Math.max(dark, snow)) return;
      this.state = 'rest';
      this.left = rest;
    }
  }

  private play({ side }: Beat, ahead: number) {
    const { boss, items } = this;
    // Passed, or in the air: that one is skipped, never dropped on top of the player.
    if (ahead < 4 || boss.vehicle.groundedWheels < 3) return;
    if (this.trick === 'scrap' || this.trick === 'snow') items.dump(boss, side * this.flip);
    if (this.trick === 'fire') items.burn(boss, side * this.flip);
    if (this.trick === 'dark') items.haunt(boss);
  }
}
