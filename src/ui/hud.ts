import { config, dimensions } from '../config';
import type { Warning } from '../race/items';
import { ITEM_NAMES } from '../race/items';
import { formatTime, type Race } from '../race/race';
import { chargeColors } from '../render/palette';
import type { CoralRun } from '../track/coralRun';
import { ITEM_ICONS } from './icons';
import { Minimap } from './minimap';

export const ordinal = (n: number) => `${n}${['', 'st', 'nd', 'rd'][n] ?? 'th'}`;

/** Everything shown over a race. */
export class Hud {
  private part: Record<string, HTMLElement> = {};
  private segments: HTMLElement[];
  private map: Minimap;
  private shown = new Map<HTMLElement, string>();
  private messageLeft = 0;
  private bigLeft = 0;
  private keysLeft = 0;
  private sinceMap = 0;
  private wrongWay = 0;

  constructor(private root: HTMLElement, track: CoralRun) {
    root.innerHTML = `
      <div class="flash" data-part="flash"></div>
      <div class="standing"><b data-part="place"></b><div><span data-part="lap"></span><span data-part="time"></span></div></div>
      <canvas class="map" data-part="map" aria-label="Track map"></canvas>
      <div class="warning" data-part="warning" role="status"></div>
      <div class="message" data-part="message" role="status"></div>
      <div class="big" data-part="big" role="status"></div>
      <div class="dash">
        <div class="slot" data-part="slot"><i data-part="icon"></i><kbd>E</kbd></div>
        <div class="gauges">
          <div class="speed"><b data-part="speed">0</b><span>km/h</span><em data-part="drift">Drift</em></div>
          <div class="meter" data-part="meter" aria-label="Boost meter"><i><u></u></i><i><u></u></i><i><u></u></i></div>
        </div>
      </div>
      <dl class="keys" data-part="keys">
        <dt>W A S D / arrows</dt><dd>Drive</dd>
        <dt>Space, held</dt><dd>Drift. Steer to shape it</dd>
        <dt>Shift</dt><dd>Boost</dd>
        <dt>C</dt><dd>Hop, twice for a trick</dd>
        <dt>E</dt><dd>Use item</dd>
        <dt>Q / R</dt><dd>Look back / back to track</dd>
        <dt>Esc / M / H</dt><dd>Settings / mute / this list</dd>
      </dl>`;
    root.querySelectorAll<HTMLElement>('[data-part]').forEach((el) => (this.part[el.dataset.part!] = el));
    this.segments = [...root.querySelectorAll<HTMLElement>('.meter u')];
    this.map = new Minimap(this.part.map as HTMLCanvasElement, track);
    this.show(false);
  }

  show(on: boolean) {
    this.root.hidden = !on;
    if (!on) return;
    this.messageLeft = this.bigLeft = this.wrongWay = 0;
    this.keysLeft = 14;
    this.part.big.classList.remove('on');
  }

  toggleKeys() {
    this.keysLeft = this.keysLeft > 0 ? 0 : Infinity;
  }

  say(text: string, seconds = 1.6) {
    this.text(this.part.message, text);
    this.messageLeft = seconds;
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
    this.text(p.place, ordinal(racer.place));
    this.text(p.lap, `Lap ${race.lapOf(racer)}/${dimensions.laps}`);
    this.text(p.time, formatTime(racer.finished ? racer.time : Math.max(0, race.clock)));
    this.text(p.speed, String(Math.round(Math.hypot(vehicle.forwardSpeed, vehicle.sideSpeed) * 3.6)));
    this.segments.forEach((el, i) => {
      const fill = Math.min(1, Math.max(0, boost.stored - i));
      el.style.transform = `scaleX(${fill.toFixed(3)})`;
      el.classList.toggle('full', fill === 1);
    });
    p.meter.classList.toggle('ready', boost.stored >= 1);
    p.drift.classList.toggle('on', vehicle.drifting || boost.active);
    this.text(p.drift, vehicle.drifting ? 'Drift' : 'Boost');
    p.drift.style.background = chargeColors[vehicle.drifting ? boost.level : 1];

    if (p.slot.dataset.item !== racer.item) {
      p.slot.dataset.item = racer.item;
      p.icon.innerHTML = ITEM_ICONS[racer.item];
      p.slot.title = ITEM_NAMES[racer.item];
      const button = document.querySelector<HTMLElement>('.btn.item')!;
      button.innerHTML = ITEM_ICONS[racer.item] || 'Item';
      button.classList.toggle('empty', racer.item === 'none');
      if (racer.item !== 'none') this.say(ITEM_NAMES[racer.item]);
    }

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

  /** Only touch the page when something changed. */
  private text(el: HTMLElement, value: string) {
    if (this.shown.get(el) === value) return;
    this.shown.set(el, value);
    el.textContent = value;
  }
}
