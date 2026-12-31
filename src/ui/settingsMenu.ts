import type { Settings } from '../config';
import type { TiltInput } from '../input/tilt';
import type { SettingsStore } from './settings';

type KeysOf<T> = { [K in keyof Settings]: Settings[K] extends T ? K : never }[keyof Settings];
/** Which controls a setting does anything for. Left out: all of them. */
type For = 'touch' | 'tilt' | 'analog';

interface Slider { key: KeysOf<number>; label: string; min: number; max: number; step: number; show: (v: number) => string; for?: For }
interface Switch { key: KeysOf<boolean>; label: string; hint: string; for?: For }

const percent = (v: number) => `${Math.round(v * 100)}%`;
const SOUND: Slider[] = [
  { key: 'volumeMaster', label: 'Volume', min: 0, max: 1, step: 0.05, show: percent },
  { key: 'volumeMusic', label: 'Music', min: 0, max: 1, step: 0.05, show: percent },
  { key: 'volumeEffects', label: 'Sound effects', min: 0, max: 1, step: 0.05, show: percent },
];
const FEEL: Slider[] = [
  { key: 'steerSensitivity', label: 'Steering sensitivity', min: 0.5, max: 2, step: 0.05, show: percent, for: 'analog' },
  { key: 'tiltSensitivity', label: 'Tilt sensitivity', min: 0.5, max: 2, step: 0.05, show: percent, for: 'tilt' },
  { key: 'buttonSize', label: 'Control size', min: 0.75, max: 1.25, step: 0.05, show: percent, for: 'touch' },
  { key: 'raise', label: 'Raise controls', min: 0, max: 80, step: 5, show: (v) => `${v} px`, for: 'touch' },
];
const CALM: Switch = { key: 'reduceFlashes', label: 'Reduce shake and flashes', hint: 'Calmer camera, no flicker or streaks.' };
const TOUCH: Switch[] = [
  { key: 'autoAccelerate', label: 'Auto-accelerate', hint: 'Off adds a Go button.', for: 'touch' },
  { key: 'tilt', label: 'Tilt to steer', hint: 'Turn the phone like a wheel.', for: 'touch' },
  { key: 'floatingPad', label: 'Pad follows thumb', hint: 'Centres wherever you touch.', for: 'touch' },
  { key: 'swapSides', label: 'Swap sides', hint: 'Steer with the right thumb.', for: 'touch' },
];
const SLIDERS = [...SOUND, ...FEEL];
const SWITCHES = [CALM, ...TOUCH];

const QUALITIES = ['auto', 'low', 'medium', 'high', 'ultra'];

const only = (what?: For) => (what ? ` data-for="${what}"` : '');
const slider = (s: Slider) => `<label class="slider"${only(s.for)}><span>${s.label}</span><output></output>
  <input type="range" data-key="${s.key}" min="${s.min}" max="${s.max}" step="${s.step}"></label>`;
const toggle = (s: Switch) => `<label class="switch"${only(s.for)}><span>${s.label}<small>${s.hint}</small></span><input type="checkbox" role="switch" data-key="${s.key}"></label>`;

export interface MenuActions {
  reset: () => void;
  /** Null in the public game. */
  tuning: (() => void) | null;
  quit: () => void;
  /** Start this race again. */
  restart: () => void;
  onToggle: (open: boolean) => void;
}

/** The gear button and the settings sheet. A solo race pauses while it is open. */
export class SettingsMenu {
  isOpen = false;
  private sheet: HTMLElement;
  private gear: HTMLButtonElement;
  private note: HTMLElement;

  constructor(root: HTMLElement, private store: SettingsStore, private tilt: TiltInput, private actions: MenuActions) {
    root.innerHTML = `
      <button class="gear" type="button" aria-label="Settings">
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square">
          <path d="M4 7h8M18 7h2M4 17h2M12 17h8"/><circle cx="15" cy="7" r="2.6"/><circle cx="9" cy="17" r="2.6"/>
        </svg>
      </button>
      <div class="menu" hidden>
        <section class="menu-card" role="dialog" aria-modal="true" aria-label="Settings">
          <header><h2>Settings</h2><button type="button" class="primary" data-do="close">Resume</button></header>
          <div class="columns">
            <div><h3>Sound</h3>${SOUND.map(slider).join('')}</div>
            <div><h3>Display</h3>
              <label class="choice"><span>Graphics</span><select data-key="quality">${QUALITIES.map((q) => `<option value="${q}">${q[0].toUpperCase()}${q.slice(1)}</option>`).join('')}</select></label>${toggle(CALM)}</div>
            <div data-for="analog"><h3>Steering</h3>${FEEL.map(slider).join('')}</div>
            <div data-for="touch"><h3>Touch controls</h3>${TOUCH.map(toggle).join('')}</div>
          </div>
          <p class="note" role="status"></p>
          <footer>
            <button type="button" data-do="reset">Back to track</button>
            <button type="button" data-do="restart">Restart</button>
            <button type="button" data-do="quit">Leave race</button>
            ${actions.tuning ? '<button type="button" data-do="tuning">Tuning panel</button>' : ''}
          </footer>
        </section>
      </div>`;
    this.sheet = root.querySelector('.menu')!;
    this.gear = root.querySelector('.gear')!;
    this.note = root.querySelector('.note')!;
    this.gear.addEventListener('click', () => this.toggle(true));

    const on = (what: string, run: () => void) => root.querySelector(`[data-do="${what}"]`)?.addEventListener('click', run);
    on('close', () => this.toggle(false));
    on('reset', () => (this.actions.reset(), this.toggle(false)));
    on('restart', () => (this.toggle(false), this.actions.restart()));
    on('quit', () => (this.toggle(false), this.actions.quit()));
    on('tuning', () => (this.actions.tuning?.(), this.toggle(false)));

    for (const s of SLIDERS) {
      const input = this.field(s.key);
      input.addEventListener('input', () => this.store.set(s.key, Number(input.value)));
    }
    for (const s of SWITCHES) {
      const input = this.field(s.key);
      input.addEventListener('change', () => (s.key === 'tilt' ? this.setTilt(input.checked) : this.store.set(s.key, input.checked)));
    }
    const quality = this.sheet.querySelector<HTMLSelectElement>('select')!;
    quality.addEventListener('change', () => this.store.set('quality', quality.value));
    store.onChange(() => this.refresh());
    this.refresh();
  }

  toggle(open = !this.isOpen) {
    if (open === this.isOpen) return;
    this.isOpen = open;
    this.sheet.hidden = !open;
    this.gear.hidden = open;
    this.note.textContent = '';
    (open ? this.sheet.querySelector<HTMLElement>('.primary')! : this.gear).focus({ preventScroll: true });
    if (!open) this.gear.blur();
    this.actions.onToggle(open);
  }

  /** Call from a tap. Turns the setting back off, and says why, if the phone will not allow it. */
  async setTilt(on: boolean): Promise<string | null> {
    const problem = on ? await this.tilt.enable() : null;
    if (!on) this.tilt.disable();
    this.store.set('tilt', on && !problem);
    this.note.textContent = problem ?? '';
    return problem;
  }

  /** Race-only buttons are pointless in the menus. */
  setRacing(racing: boolean, alone = false) {
    this.sheet.querySelector<HTMLElement>('[data-do="restart"]')!.hidden = !(racing && alone);
    for (const what of ['reset', 'quit']) this.sheet.querySelector<HTMLElement>(`[data-do="${what}"]`)!.hidden = !racing;
    this.sheet.querySelector('.primary')!.textContent = racing ? 'Resume' : 'Done';
  }

  private field(key: string) {
    return this.sheet.querySelector<HTMLInputElement>(`[data-key="${key}"]`)!;
  }

  private refresh() {
    const v = this.store.values;
    for (const s of SLIDERS) {
      const input = this.field(s.key);
      input.value = String(v[s.key]);
      input.style.setProperty('--at', `${((v[s.key] - s.min) / (s.max - s.min)) * 100}%`);
      input.parentElement!.querySelector('output')!.textContent = s.show(v[s.key]);
    }
    for (const s of SWITCHES) this.field(s.key).checked = v[s.key];
    this.sheet.classList.toggle('tilting', v.tilt);
    this.sheet.querySelector<HTMLSelectElement>('select')!.value = v.quality;
  }
}
