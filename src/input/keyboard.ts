import { Presses, type DriveInput } from './types';

const KEYS: Record<string, 'up' | 'down' | 'left' | 'right' | 'drift' | 'boost' | 'item' | 'fireBack' | 'swap' | 'hop' | 'back'> = {
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  Space: 'drift',
  ShiftLeft: 'boost',
  ShiftRight: 'boost',
  KeyE: 'item',
  KeyX: 'fireBack',
  KeyZ: 'swap',
  KeyC: 'hop',
  KeyF: 'hop',
  KeyQ: 'back',
};

export class KeyboardInput {
  private held = new Set<string>();
  private presses = new Presses();

  /** `actions` are one-shot menu keys, by KeyboardEvent.code. `enabled` is false while a menu is open. */
  constructor(actions: Record<string, () => void>, enabled: () => boolean, onUse: () => void) {
    window.addEventListener('keydown', (e) => {
      const focused = e.target;
      if (focused instanceof HTMLInputElement && !['checkbox', 'range', 'button'].includes(focused.type)) return; // typing
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = KEYS[e.code];
      if (key && enabled()) {
        this.held.add(e.code);
        if (!e.repeat) {
          if (key === 'fireBack') this.presses.press('back');
          else if (key === 'item' || key === 'swap' || key === 'hop') this.presses.press(key);
        }
        e.preventDefault();
        onUse();
        // Otherwise Space would also press whichever panel button was clicked last.
        if (focused instanceof HTMLElement) focused.blur();
      } else if (actions[e.code] && !e.repeat && (enabled() || e.code === 'Escape' || e.code === 'KeyM')) {
        actions[e.code]();
        e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => this.held.delete(e.code));
    // Key-up events are lost when focus leaves the page, so let go of everything.
    window.addEventListener('blur', () => this.held.clear());
  }

  /** Q held: look behind, and fire behind. */
  get lookingBack() {
    return this.held.has('KeyQ');
  }

  read(): DriveInput {
    const on = { up: 0, down: 0, left: 0, right: 0, drift: 0, boost: 0, item: 0, swap: 0, hop: 0, back: 0, fireBack: 0 };
    for (const code of this.held) on[KEYS[code]] = 1;
    const presses = this.presses.take();
    return { throttle: on.up, brake: on.down, steer: on.right - on.left, drift: on.drift === 1, boost: on.boost === 1, ...presses, back: presses.back || on.back === 1 };
  }
}
