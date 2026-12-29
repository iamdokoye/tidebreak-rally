import { inputFeel } from '../config';
import type { SettingsStore } from '../ui/settings';
import type { TiltInput } from './tilt';
import { noInput, Presses, withDeadZone, type DriveInput } from './types';

type ButtonName = 'gas' | 'drift' | 'boost' | 'item' | 'back' | 'swap' | 'hop' | 'brake';
const TAPS = ['item', 'back', 'swap', 'hop'] as const;

/**
 * On-screen controls. The steering thumb and the button thumb are tracked by
 * pointer id, so any number of fingers work at once. A finger may slide between
 * buttons, or rest across two neighbours to hold both.
 */
export class TouchInput {
  private presses = new Presses();
  private steer = 0;
  private padPointer: number | null = null;
  private padOrigin = { x: 0, y: 0 };
  private fingers = new Map<number, { x: number; y: number }>();
  private held = new Set<ButtonName>();
  private pad: HTMLElement;
  private knob: HTMLElement;
  private buttons = new Map<ButtonName, HTMLElement>();

  constructor(private root: HTMLElement, private settings: SettingsStore, private tilt: TiltInput) {
    root.innerHTML = `
      <div class="steer-zone"><div class="pad"><i></i><div class="knob"></div></div></div>
      <div class="button-zone">
        <div class="btn gas" data-name="gas">Go</div>
        <div class="btn drift" data-name="drift">Drift</div>
        <div class="btn boost" data-name="boost">Boost</div>
        <div class="btn item" data-name="item">Item</div>
        <div class="btn back empty" data-name="back">Back</div>
        <div class="btn swap" data-name="swap"></div>
        <div class="btn hop" data-name="hop">Hop</div>
        <div class="btn brake" data-name="brake">Brake</div>
      </div>`;
    this.pad = root.querySelector('.pad')!;
    this.knob = root.querySelector('.knob')!;
    root.querySelectorAll<HTMLElement>('.btn').forEach((el) => this.buttons.set(el.dataset.name as ButtonName, el));
    this.listenToPad(root.querySelector('.steer-zone')!);
    this.listenToButtons(root.querySelector('.button-zone')!);
    settings.onChange(() => this.applyLayout());
    this.applyLayout();
  }

  /** Let go of everything, for when a menu opens over a held thumb. */
  release() {
    this.padPointer = null;
    this.steer = 0;
    this.fingers.clear();
    this.drawPad(0);
    this.updateButtons();
  }

  read(): DriveInput {
    const { tilt, tiltSensitivity, autoAccelerate } = this.settings.values;
    const brake = this.held.has('brake') ? 1 : 0;
    return {
      ...noInput(),
      brake,
      throttle: (autoAccelerate && !brake) || this.held.has('gas') ? 1 : 0,
      steer: tilt ? this.tilt.steer(tiltSensitivity) : this.steer,
      drift: this.held.has('drift'),
      boost: this.held.has('boost'),
      ...this.presses.take(),
    };
  }

  private applyLayout() {
    const s = this.settings.values;
    this.root.style.setProperty('--size', String(s.buttonSize));
    this.root.style.setProperty('--raise', `${s.raise}px`);
    this.root.dir = s.swapSides ? 'rtl' : 'ltr'; // the layout uses start/end, so this mirrors it
    this.root.classList.toggle('manual', !s.autoAccelerate);
    this.root.classList.toggle('tilt', s.tilt);
    this.release();
  }

  private listenToPad(zone: HTMLElement) {
    zone.addEventListener('pointerdown', (e) => {
      if (this.padPointer !== null) return;
      this.padPointer = e.pointerId;
      zone.setPointerCapture(e.pointerId);
      this.pad.style.transform = '';
      const box = this.pad.getBoundingClientRect();
      const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      if (this.settings.values.floatingPad) {
        this.padOrigin = { x: e.clientX, y: e.clientY };
        this.pad.style.transform = `translate(${e.clientX - centre.x}px, ${e.clientY - centre.y}px)`;
      } else {
        this.padOrigin = centre;
      }
      this.movePad(e);
    });
    zone.addEventListener('pointermove', (e) => e.pointerId === this.padPointer && this.movePad(e));
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.padPointer) return;
      this.padPointer = null;
      this.steer = 0;
      this.drawPad(0);
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) zone.addEventListener(type, end);
  }

  private movePad(e: PointerEvent) {
    const raw = ((e.clientX - this.padOrigin.x) / inputFeel.padRange) * this.settings.values.steerSensitivity;
    const v = withDeadZone(raw, inputFeel.padDeadZone);
    this.steer = Math.sign(v) * Math.abs(v) ** 1.25; // finer near the centre
    this.drawPad(Math.max(-1, Math.min(1, raw)));
  }

  private drawPad(x: number) {
    this.knob.style.transform = `translateX(${x * 52}px)`;
    if (this.padPointer === null) this.pad.style.transform = '';
    this.pad.classList.toggle('on', this.padPointer !== null);
  }

  private listenToButtons(zone: HTMLElement) {
    zone.addEventListener('pointerdown', (e) => {
      zone.setPointerCapture(e.pointerId);
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.updateButtons();
    });
    zone.addEventListener('pointermove', (e) => {
      if (!this.fingers.has(e.pointerId)) return;
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.updateButtons();
    });
    const end = (e: PointerEvent) => {
      if (this.fingers.delete(e.pointerId)) this.updateButtons();
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) zone.addEventListener(type, end);
  }

  private updateButtons() {
    const now = new Set<ButtonName>();
    for (const [name, el] of this.buttons) {
      const box = el.getBoundingClientRect();
      if (box.width === 0) continue; // hidden in this layout
      // The item buttons sit close together and do different things, so they take no near misses.
      const reach = box.width / 2 + (name === 'item' || name === 'back' || name === 'swap' ? 3 : inputFeel.buttonSlop);
      for (const f of this.fingers.values()) {
        if (Math.hypot(f.x - box.x - box.width / 2, f.y - box.y - box.height / 2) < reach) now.add(name);
      }
      const tap = TAPS.find((t) => t === name);
      if (tap && now.has(name) && !this.held.has(name)) this.presses.press(tap);
      el.classList.toggle('on', now.has(name));
    }
    this.held = now;
  }
}

/** Stop the browser scrolling, zooming or selecting while thumbs are on the game. */
export function blockBrowserGestures() {
  const inMenu = (e: Event) => e.target instanceof Element && !!e.target.closest('.menu-card, .screen, .lil-gui');
  document.addEventListener('touchmove', (e) => !inMenu(e) && e.preventDefault(), { passive: false });
  document.addEventListener('contextmenu', (e) => !inMenu(e) && e.preventDefault());
  for (const type of ['gesturestart', 'gesturechange', 'dblclick']) {
    document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
  }
}
