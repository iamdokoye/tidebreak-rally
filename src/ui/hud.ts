import type { StageRun } from '../championship/run';
import { config } from '../config';
import { ghostDelta, type GhostRun } from '../race/ghost';
import type { Item, Warning } from '../race/items';
import { ITEM_NAMES, targetOf } from '../race/items';
import { formatTime, type Race } from '../race/race';
import { paintOf } from '../race/roster';
import { chargeColors } from '../render/palette';
import type { Track } from '../track/track';
import { ITEM_ICONS } from './icons';
import { Minimap } from './minimap';

export const ordinal = (n: number) => `${n}${['', 'st', 'nd', 'rd'][n] ?? 'th'}`;

/** The boost ring: three quarters of a circle, open at the bottom. */
const ARC = 'M 23.2 96.8 A 52 52 0 1 1 96.8 96.8';
const RIM = 'M 16.9 103.1 A 61 61 0 1 1 103.1 103.1';

/** Everything shown over a race. */
export class Hud {
  private part: Record<string, HTMLElement> = {};
  private fuel: SVGPathElement;
  private slots: HTMLElement[];
  private carried = '';
  private orderShown = '';
  private map!: Minimap;
  private shown = new Map<HTMLElement, string>();
  private messageLeft = 0;
  private prompting = false;
  private bigLeft = 0;
  private keysLeft = 0;
  private sinceMap = 0;
  private wrongWay = 0;
  private run: StageRun | null = null;
  private ghost: GhostRun | null = null;

  constructor(private root: HTMLElement) {
    root.innerHTML = `
      <div class="flash" data-part="flash"></div>
      <div class="standing">
        <div class="place"><b data-part="place"></b><sup data-part="suffix"></sup></div>
        <div class="clock"><span data-part="lap"></span><span data-part="time"></span></div>
      </div>
      <div class="goal" data-part="goal" hidden><span data-part="goalText"></span><b data-part="goalCount"></b></div>
      <ol class="order" data-part="order" aria-label="Race order"></ol>
      <canvas class="map" data-part="map" aria-label="Track map"></canvas>
      <div class="warning" data-part="warning" role="status"></div>
      <div class="message" data-part="message" role="status"></div>
      <div class="big" data-part="big" role="status"></div>
      <div class="dash">
        <div class="slots">
          <div class="slot" data-item="none"><i></i><kbd>E</kbd><kbd class="rear">X</kbd><em data-part="aim"></em></div>
          <div class="slot" data-item="none"><i></i><kbd>Z</kbd></div>
          <div class="slot" data-item="none"><i></i></div>
        </div>
        <div class="dial" data-part="dial">
          <svg viewBox="0 0 120 120" role="img" aria-label="Boost left"><path class="rim" d="${RIM}"/><path class="tank" d="${ARC}" pathLength="100"/><path class="fuel" d="${ARC}" pathLength="100"/><path class="cuts" d="${ARC}" pathLength="100"/></svg>
          <b data-part="speed">0</b><span>km/h</span><em data-part="drift">Drift</em>
        </div>
      </div>
      <dl class="keys" data-part="keys">
        <dt>W A S D / arrows</dt><dd>Drive</dd>
        <dt>Space, held</dt><dd>Drift. Steer to swing it side to side</dd>
        <dt>Shift, held</dt><dd>Boost</dd>
        <dt>C</dt><dd>Hop</dd>
        <dt>E</dt><dd>Fire item ahead</dd>
        <dt>X</dt><dd>Fire item behind</dd>
        <dt>Z</dt><dd>Swap item</dd>
        <dt>Q / R</dt><dd>Look back / back to track</dd>
        <dt>Esc / M / H</dt><dd>Settings / mute / this list</dd>
      </dl>`;
    root.querySelectorAll<HTMLElement>('[data-part]').forEach((el) => (this.part[el.dataset.part!] = el));
    this.fuel = root.querySelector<SVGPathElement>('.fuel')!;
    this.slots = [...root.querySelectorAll<HTMLElement>('.slot')];
    this.show(false);
  }

  show(on: boolean) {
    this.root.hidden = !on;
    if (!on) return;
    this.messageLeft = this.bigLeft = this.wrongWay = 0;
    this.keysLeft = 14;
    this.part.big.classList.remove('on');
  }

  setTrack(track: Track) {
    this.map = new Minimap(this.part.map as HTMLCanvasElement, track);
  }

  /** What a championship stage asks for, or nothing. */
  setGoal(run: StageRun | null, ghost: GhostRun | null = null) {
    this.run = run;
    this.ghost = ghost;
    this.part.goal.hidden = !run && !ghost;
    this.part.goal.classList.remove('met', 'lost', 'urgent');
    if (run) this.text(this.part.goalText, run.text);
    else if (ghost) {
      this.text(this.part.goalText, `Ghost ${formatTime(ghost.time)}`);
      this.text(this.part.goalCount, '');
    }
  }

  toggleKeys() {
    this.keysLeft = this.keysLeft > 0 ? 0 : Infinity;
  }

  say(text: string, seconds = 1.6) {
    this.text(this.part.message, text);
    this.messageLeft = seconds;
    this.prompting = false;
  }

  /** Something to do right now, for as long as this is called. Never pushes aside news. */
  prompt(text: string) {
    if (this.messageLeft <= 0 || this.prompting) this.say(text, 0.2);
    this.prompting = true;
  }

  /** Huge and brief: the countdown, laps and finishing. */
  shout(text: string, seconds = 0.9) {
    const { big } = this.part;
    this.text(big, text);
    this.bigLeft = seconds;
    big.classList.remove('on');
    void big.offsetWidth; // restart the pop
    big.classList.add('on');
  }

  /** Tint the edges of the screen after a hit. */
  hit(color: string) {
    const { flash } = this.part;
    flash.style.setProperty('--tint', color);
    flash.classList.remove('on');
    void flash.offsetWidth;
    flash.classList.add('on');
  }

  update(race: Race, me: number, warning: Warning | null, dt: number) {
    const racer = race.racers[me];
    const { vehicle } = racer;
    const { boost } = vehicle;
    const p = this.part;
    this.text(p.place, String(racer.place));
    this.text(p.suffix, ordinal(racer.place).replace(/\d+/, ''));
    this.showOrder(race, me);
    this.root.classList.toggle('alone', race.racers.length === 1);
    this.text(p.lap, race.laps === Infinity ? `${race.racers.filter((r) => !r.out).length} left` : `Lap ${race.lapOf(racer)}/${race.laps}`);
    if (this.run) {
      this.text(p.goalCount, this.run.reading);
      p.goal.classList.toggle('met', this.run.met && this.run.stage.goal.kind !== 'place' && this.run.stage.goal.kind !== 'clean' && this.run.stage.goal.kind !== 'time');
      p.goal.classList.toggle('lost', !!this.run.lost);
    } else if (this.ghost && race.rules.mode === 'trial') {
      const d = ghostDelta(this.ghost, race.clock, racer.progress);
      this.text(p.goalCount, d === null ? '' : `${d <= 0 ? '' : '+'}${d.toFixed(2)} s`);
      p.goal.classList.toggle('met', d !== null && d <= 0);
      p.goal.classList.toggle('lost', d !== null && d > 0);
    }
    if (race.knockout) {
      // Last place only matters once nobody has been knocked out for a while.
      const left = Math.ceil(race.nextOut - Math.max(0, race.clock));
      const soon = left <= 12 && !racer.finished;
      p.goal.hidden = false;
      p.goal.classList.toggle('urgent', soon);
      this.text(p.goalText, soon ? `${racer.place === race.racers.filter((r) => !r.out).length ? 'You are last. Out' : 'Last car out'} in` : 'Knockouts');
      this.text(p.goalCount, soon ? `${Math.max(0, left)} s` : String(racer.knocks));
    }
    this.text(p.time, formatTime(racer.finished ? racer.time || racer.out : Math.max(0, race.clock)));
    this.text(p.speed, String(Math.round(Math.hypot(vehicle.forwardSpeed, vehicle.sideSpeed) * 3.6)));
    this.fuel.style.strokeDasharray = `${((boost.stored / 3) * 100).toFixed(1)} 200`;
    this.fuel.style.opacity = boost.stored > 0.02 ? '1' : '0'; // a round cap would still show a dot
    p.dial.classList.toggle('burning', boost.burning);
    p.drift.classList.toggle('on', vehicle.drifting || boost.active);
    this.text(p.drift, vehicle.drifting ? 'Drift' : 'Boost');
    p.drift.style.background = chargeColors[vehicle.drifting ? boost.level : 1];

    const carried = racer.items.join(' ');
    if (carried !== this.carried) this.showItems(racer.items, carried);

    const prey = racer.finished ? null : targetOf(racer, racer.items[0], 1, race.racers, (a, b) => race.friends(a, b));
    this.text(p.aim, prey?.name ?? '');

    p.warning.classList.toggle('on', !!warning);
    if (warning) {
      this.text(p.warning, warning.text);
      p.warning.classList.toggle('urgent', warning.urgency > 0.8);
    }
    const pose = race.track.poseAt(vehicle.s);
    const backwards = race.phase === 'racing' && !racer.finished && vehicle.velocity.x * pose.dx + vehicle.velocity.z * pose.dz < -5 && vehicle.stunLeft === 0;
    this.wrongWay = backwards ? this.wrongWay + dt : 0;
    if (this.wrongWay > 1.2) this.say('Wrong way', 0.3);
    if (vehicle.lostTime > config.reset.delay * 0.35) this.say('Returning to track', 0.3);

    this.messageLeft -= dt;
    this.bigLeft -= dt;
    this.keysLeft -= dt;
    p.message.classList.toggle('on', this.messageLeft > 0);
    if (this.bigLeft <= 0) p.big.classList.remove('on');
    p.keys.classList.toggle('on', this.keysLeft > 0);
    this.sinceMap += dt;
    if (this.sinceMap > 0.066) {
      this.sinceMap = 0;
      this.map.draw(race, me);
    }
  }

  /** Everyone's place down the side. Rebuilt only when it changes. */
  private showOrder(race: Race, me: number) {
    const racers = [...race.racers].sort((a, b) => a.place - b.place);
    const key = racers.map((r) => `${r.id}${r.name}${r.out ? '-' : r.knockLeft > 0 ? 'k' : ''}`).join();
    if (key === this.orderShown) return;
    this.orderShown = key;
    this.part.order.replaceChildren(
      ...racers.map((r) => {
        const li = document.createElement('li');
        li.textContent = r.name;
        li.style.setProperty('--paint', paintOf(r));
        li.classList.toggle('me', r.id === me);
        li.classList.toggle('out', !!r.out || r.knockLeft > 0);
        li.classList.toggle('mark', r.id === this.run?.mark);
        return li;
      }),
    );
  }

  /** The front item is the big slot; on phones, the item and swap buttons show the first two. */
  private showItems(items: Item[], carried: string) {
    const before = this.carried ? this.carried.split(' ').length : 0;
    this.carried = carried;
    this.slots.forEach((slot, i) => {
      const item = items[i] ?? 'none';
      slot.dataset.item = item;
      slot.title = ITEM_NAMES[item];
      slot.querySelector('i')!.innerHTML = ITEM_ICONS[item];
    });
    const button = (name: string) => document.querySelector<HTMLElement>(`.btn.${name}`)!;
    button('item').innerHTML = items[0] ? ITEM_ICONS[items[0]] : 'Item';
    button('item').classList.toggle('empty', items.length === 0);
    button('back').classList.toggle('empty', items.length === 0);
    button('swap').innerHTML = items[1] ? ITEM_ICONS[items[1]] : '';
    button('swap').classList.toggle('empty', items.length < 2);
    if (items.length > before) this.say(ITEM_NAMES[items[items.length - 1]]);
  }

  /** Only touch the page when something changed. */
  private text(el: HTMLElement, value: string) {
    if (this.shown.get(el) === value) return;
    this.shown.set(el, value);
    el.textContent = value;
  }
}
