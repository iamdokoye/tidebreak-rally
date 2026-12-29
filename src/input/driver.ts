import type { SettingsStore } from '../ui/settings';
import { GamepadInput } from './gamepad';
import { KeyboardInput } from './keyboard';
import { TiltInput } from './tilt';
import { TouchInput } from './touch';
import type { Device, DriveInput } from './types';

interface Actions {
  menu: () => void;
  reset: () => void;
  tuning: () => void;
  help: () => void;
  mute: () => void;
}

/** The local player: reads whichever device was used last and follows them if they switch. */
export class LocalDriver {
  device: Device = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keyboard';
  readonly tilt = new TiltInput();
  readonly touch: TouchInput;
  private keyboard: KeyboardInput;
  private gamepad: GamepadInput;

  constructor(touchRoot: HTMLElement, settings: SettingsStore, actions: Actions, enabled: () => boolean, private onDevice: () => void) {
    this.touch = new TouchInput(touchRoot, settings, this.tilt);
    this.keyboard = new KeyboardInput(
      { KeyR: actions.reset, KeyT: actions.tuning, KeyH: actions.help, KeyM: actions.mute, Escape: actions.menu },
      enabled,
      () => this.use('keyboard'),
    );
    this.gamepad = new GamepadInput(settings, actions, () => this.use('gamepad'));
    window.addEventListener('pointerdown', (e) => e.pointerType === 'touch' && this.use('touch'), { capture: true });
  }

  get lookingBack() {
    return this.keyboard.lookingBack;
  }

  /** Once per frame, even while paused. */
  poll() {
    this.gamepad.poll();
  }

  /** Once per physics step. */
  read(): DriveInput {
    // Read them all, so a press on an idle device cannot linger and fire later.
    const all = { keyboard: this.keyboard.read(), touch: this.touch.read(), gamepad: this.gamepad.read() };
    return all[this.device];
  }

  private use(device: Device) {
    if (device === this.device) return;
    this.device = device;
    this.touch.release();
    this.onDevice();
  }
}
