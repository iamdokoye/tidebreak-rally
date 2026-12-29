import type { Settings } from '../config';
import type { TiltInput } from '../input/tilt';
import type { SettingsStore } from './settings';

type KeysOf<T> = { [K in keyof Settings]: Settings[K] extends T ? K : never }[keyof Settings];

const percent = (v: number) => `${Math.round(v * 100)}%`;
const SLIDERS: { key: KeysOf<number>; label: string; min: number; max: number; step: number; show: (v: number) => string }[] = [
  { key: 'volumeMaster', label: 'Volume', min: 0, max: 1, step: 0.05, show: percent },
  { key: 'volumeMusic', label: 'Music', min: 0, max: 1, step: 0.05, show: percent },
  { key: 'volumeEffects', label: 'Sound effects', min: 0, max: 1, step: 0.05, show: percent },
  { key: 'steerSensitivity', label: 'Steering sensitivity', min: 0.5, max: 2, step: 0.05, show: (v) => `${Math.round(v * 100)}%` },
  { key: 'tiltSensitivity', label: 'Tilt sensitivity', min: 0.5, max: 2, step: 0.05, show: (v) => `${Math.round(v * 100)}%` },
  { key: 'buttonSize', label: 'Control size', min: 0.75, max: 1.25, step: 0.05, show: (v) => `${Math.round(v * 100)}%` },
  { key: 'raise', label: 'Raise controls', min: 0, max: 80, step: 5, show: (v) => `${v} px` },
];
const SWITCHES: { key: KeysOf<boolean>; label: string; hint: string }[] = [
  { key: 'reduceFlashes', label: 'Reduce shake and flashes', hint: 'Calmer camera, no flicker or streaks.' },
  { key: 'autoAccelerate', label: 'Auto-accelerate', hint: 'Touch only. Off adds a Go button.' },
  { key: 'tilt', label: 'Tilt to steer', hint: 'Turn the phone like a wheel.' },
  { key: 'floatingPad', label: 'Pad follows thumb', hint: 'Centres wherever you touch.' },
  { key: 'swapSides', label: 'Swap sides', hint: 'Steer with the right thumb.' },
];

const QUALITIES = ['auto', 'low', 'medium', 'high', 'ultra'];

export interface MenuActions {
  reset: () => void;
  tuning: () => void;
  quit: () => void;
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
        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
          <path d="M4 7h8M18 7h2M4 17h2M12 17h8"/><circle cx="15" cy="7" r="2.6"/><circle cx="9" cy="17" r="2.6"/>
        </svg>
      </button>
      <div class="menu" hidden>
        <section class="menu-card" role="dialog" aria-modal="true" aria-label="Settings">
          <header><h2>Settings</h2><button type="button" class="primary" data-do="close">Resume</button></header>
          <div class="columns">
            <div>${SLIDERS.map(
              (s) => `<label class="slider"><span>${s.label}</span><output></output>
                <input type="range" data-key="${s.key}" min="${s.min}" max="${s.max}" step="${s.step}"></label>`,
            ).join('')}</div>
            <div><label class="choice"><span>Graphics</span><select data-key="quality">${QUALITIES.map((q) => `<option value="${q}">${q[0].toUpperCase()}${q.slice(1)}</option>`).join('')}</select></label>${SWITCHES.map(
              (s) => `<label class="switch"><span>${s.label}<small>${s.hint}</small></span><input type="checkbox" role="switch" data-key="${s.key}"></label>`,
            ).join('')}</div>
          </div>
          <p class="note" role="status"></p>
          <footer>
            <button type="button" data-do="reset">Back to track</button>
            <button type="button" data-do="tuning">Tuning panel</button>
            <button type="button" data-do="quit">Leave race</button>
          </footer>
        </section>
      </div>`;
    this.sheet = root.querySelector('.menu')!;
    this.gear = root.querySelector('.gear')!;
    this.note = root.querySelector('.note')!;
    this.gear.addEventListener('click', () => this.toggle(true));

    const on = (what: string, run: () => void) => root.querySelector(`[data-do="${what}"]`)!.addEventListener('click', run);
    on('close', () => this.toggle(false));
    on('reset', () => (this.actions.reset(), this.toggle(false)));
    on('quit', () => (this.toggle(false), this.actions.quit()));
    on('tuning', () => (this.actions.tuning(), this.toggle(false)));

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
  setRacing(racing: boolean) {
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
      input.parentElement!.querySelector('output')!.textContent = s.show(v[s.key]);
    }
    for (const s of SWITCHES) this.field(s.key).checked = v[s.key];
    this.sheet.querySelector<HTMLSelectElement>('select')!.value = v.quality;
  }
}
