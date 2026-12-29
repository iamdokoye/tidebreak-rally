import { inputFeel } from '../config';
import type { SettingsStore } from '../ui/settings';
import { noInput, Presses, withDeadZone, type DriveInput } from './types';

/** Buttons of the browser's "standard" layout, named as on an Xbox pad. */
const BUTTON = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, back: 8, start: 9, dpadUp: 12, dpadDown: 13, dpadLeft: 14, dpadRight: 15 };

/**
 * RT accelerate, LT brake, A or RB drift, B or LB boost, Y hop, X item (stick back to fire it behind), d-pad up swap, Start menu, Back reset.
 * Pads have no events for their buttons, so `poll` runs every frame, even while paused.
 */
export class GamepadInput {
  private state = noInput();
  private presses = new Presses();
  private before: boolean[] = [];

  constructor(
    private settings: SettingsStore,
    private actions: { menu: () => void; reset: () => void },
    private onUse: () => void,
  ) {}

  poll() {
    const pad = [...(navigator.getGamepads?.() ?? [])].find((p) => p?.connected);
    if (!pad) {
      this.state = noInput();
      this.before = [];
      return;
    }
    const value = (i: number) => pad.buttons[i]?.value ?? 0;
    const down = pad.buttons.map((b) => b.pressed);
    const tapped = (...ids: number[]) => ids.some((i) => down[i] && !this.before[i]);

    const stick = withDeadZone(pad.axes[0] ?? 0, inputFeel.stickDeadZone);
    const dpad = Number(!!down[BUTTON.dpadRight]) - Number(!!down[BUTTON.dpadLeft]);
    const steer = dpad || Math.max(-1, Math.min(1, stick * this.settings.values.steerSensitivity));
    this.state = {
      ...noInput(),
      throttle: value(BUTTON.rt),
      brake: value(BUTTON.lt) > 0.05 ? value(BUTTON.lt) : 0,
      steer,
      drift: !!(down[BUTTON.a] || down[BUTTON.rb]),
      boost: !!(down[BUTTON.b] || down[BUTTON.lb]),
    };
    if (tapped(BUTTON.x)) this.presses.press((pad.axes[1] ?? 0) > 0.5 || down[BUTTON.dpadDown] ? 'back' : 'item');
    if (tapped(BUTTON.dpadUp)) this.presses.press('swap');
    if (tapped(BUTTON.y)) this.presses.press('hop');
    if (tapped(BUTTON.start)) this.actions.menu();
    if (tapped(BUTTON.back)) this.actions.reset();
    if (steer !== 0 || down.some(Boolean)) this.onUse();
    this.before = down;
  }

  read(): DriveInput {
    return { ...this.state, ...this.presses.take() };
  }
}
