import type { Race, RaceEvent } from '../race/race';
import { describe, LEAD, trial, type Stage } from './stages';

/** A boost shorter than this is a tap, not a use. */
const BURN = 0.5;
/** Air time below this is a bump in the road. */
const AIR = 0.2;

/** Counts one attempt at a stage: fed every step of its race. */
export class StageRun {
  /** How much of the goal is done: times, seconds, or hits taken. */
  count = 0;
  /** Why it cannot be cleared any more. */
  lost = '';
  /** The marked car, or -1. */
  readonly mark: number;
  private spell = 0;

  constructor(readonly stage: Stage, private race: Race, private me: number) {
    // The car right in front on the grid, so the two start close.
    this.mark = stage.goal.kind === 'mark' ? me - 1 : -1;
  }

  /** `events` are the news from this step alone. */
  step(events: RaceEvent[], dt: number) {
    const { race, me, stage: { goal, place } } = this;
    const mine = race.racers[me];
    if (race.phase === 'countdown' || this.lost) return;
    if (mine.finished && place === 1 && !this.won) this.takeLead();
    if (goal.kind === 'place' || goal.kind === 'time') {
      if (goal.kind === 'time') this.count = mine.finished ? mine.time : race.clock;
      if (goal.kind === 'time' && this.count > goal.need) this.lose('Out of time');
      return;
    }
    // The last hit or crate can land on the very step that crosses the line.
    for (const e of events) {
      // People jumping clear make the same news, without a size: they do not count.
      if (goal.kind === 'smash' && e.type === 'smash' && e.racer === me && e.size) this.count++;
      if (e.type !== 'hit' && e.type !== 'knock') continue;
      if (goal.kind === 'clean' && e.racer === me) this.count++;
      if (goal.kind === 'knock' && e.by === me && e.racer !== me) this.count++;
      if (goal.kind === 'mark' && e.by === me && e.racer === this.mark) this.count++;
    }
    if (goal.kind === 'clean' && this.count > goal.need) return this.lose('Too many hits');
    if (goal.kind === 'mark' && !this.met && race.racers[this.mark].finished) return this.lose('The marked car got away');
    if (mine.finished) {
      if (place && mine.place > place) this.lost = 'Too far back';
      return;
    }
    const v = mine.vehicle;
    const before = this.spell;
    if (goal.kind === 'boost') {
      this.spell = v.boost.burning ? this.spell + dt : 0;
      if (before < BURN && this.spell >= BURN) this.count++;
    }
    const sliding = v.drifting && v.groundedWheels > 0 && v.speed > 8;
    if (goal.kind === 'drift' && sliding) this.count += dt;
    if (goal.kind === 'slide') {
      // A small jump mid-slide does not end it.
      this.spell = v.drifting && v.speed > 8 ? this.spell + (sliding ? dt : 0) : 0;
      this.count = Math.max(this.count, this.spell);
    }
    if (goal.kind === 'air') {
      this.spell = v.airTime > 0 && !v.hopped && v.lostTime === 0 && v.stunLeft === 0 ? this.spell + dt : 0;
      if (this.spell > AIR) this.count += before > AIR ? dt : this.spell;
    }
  }

  /** The requirement, with the marked car's driver by name. */
  get text() {
    return describe(this.stage).replace('the marked car', this.race.racers[this.mark]?.name ?? '');
  }

  private lose(why: string) {
    this.lost = why;
    this.race.retire(this.race.racers[this.me]);
  }

  /** The counted part is done. It still takes finishing, and any place asked for. */
  get met() {
    const { goal } = this.stage;
    if (goal.kind === 'place') return true;
    return goal.kind === 'clean' || goal.kind === 'time' ? this.count <= goal.need : this.count >= goal.need - 1e-6;
  }

  /** Stars earned, 0 to 3, once the race is over. */
  get stars(): number {
    const { race, me, stage: { goal, place } } = this;
    const mine = race.racers[me];
    if (this.lost || !this.met || !mine.finished || (mine.out && !race.twist.dropEvery) || mine.place > (place ?? race.racers.length)) return 0;
    if (goal.kind === 'time') return this.count <= trial(goal.need, 3) ? 3 : this.count <= trial(goal.need, 2) ? 2 : 1;
    if (goal.kind === 'mark' && race.racers[this.mark].place < mine.place) return 0;
    if (place === 1) {
      if (!this.won) this.takeLead();
      return this.won;
    }
    return mine.place === 1 ? 3 : mine.place <= 3 ? 2 : 1;
  }

  private won = 0;
  /** The lead is taken as the line is crossed; both cars drive on after it. */
  private takeLead() {
    const { racers } = this.race;
    const gap = racers[this.me].progress - Math.max(...racers.filter((r) => r.id !== this.me).map((r) => r.progress));
    this.won = gap >= LEAD[1] ? 3 : gap >= LEAD[0] ? 2 : 1;
  }

  /** Why there are no stars, in a few words. */
  get trouble(): string {
    if (this.lost) return this.lost;
    if (!this.met) return `Got ${this.reading}`;
    return this.stage.goal.kind === 'mark' ? 'The marked car beat you' : 'Too far back';
  }

  /** How far ahead of the next car, or behind the first one. */
  private gap() {
    const mine = this.race.racers[this.me];
    const metres = Math.round(mine.progress - Math.max(...this.race.racers.filter((r) => r !== mine).map((r) => r.progress)));
    return `${Math.abs(metres)} m ${metres >= 0 ? 'ahead' : 'behind'}`;
  }

  /** The count as the race shows it. */
  get reading(): string {
    const { goal, place } = this.stage;
    const { race } = this;
    if (race.nextDrop < Infinity) return `Next out in ${Math.max(0, Math.ceil(race.nextDrop - Math.max(0, race.clock)))} s`;
    if (goal.kind === 'place') return place === 1 && race.racers.length > 1 && race.phase !== 'countdown' ? this.gap() : '';
    const { need } = goal;
    if (goal.kind === 'time') return `${Math.max(0, need - this.count).toFixed(1)} s`;
    if (goal.kind === 'drift' || goal.kind === 'slide' || goal.kind === 'air') return `${Math.min(this.count, need).toFixed(1)} / ${need} s`;
    return `${goal.kind === 'clean' ? this.count : Math.min(this.count, need)} / ${need}`;
  }
}
