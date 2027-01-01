import { inputFeel } from '../config';

const RAD = Math.PI / 180;

/**
 * How far the screen is rolled like a steering wheel, in degrees; positive is
 * right side down. `beta`/`gamma` come from the deviceorientation event and
 * `screenAngle` is how far the page is rotated from the phone's upright pose.
 * Works from the direction of gravity, so level stays level however far back
 * the phone is leaned.
 */
export function rollAngle(beta: number, gamma: number, screenAngle: number): number {
  const b = beta * RAD;
  const g = gamma * RAD;
  const a = screenAngle * RAD;
  const down = { x: Math.cos(b) * Math.sin(g), y: -Math.sin(b), z: -Math.cos(b) * Math.cos(g) };
  const right = down.x * Math.cos(a) - down.y * Math.sin(a);
  return Math.asin(Math.max(-1, Math.min(1, right))) / RAD;
}

/** Shown on another site's page, which has to pass the motion sensor on to the game. OpenGame does not. */
const NOT_HERE = 'The motion sensor is not available on this page. Steer with your thumb instead.';
/** How long a working sensor may take to say something, in ms. */
const PATIENCE = 1500;

type PermissionEvent = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<'granted' | 'denied'> };

/** Optional motion steering. */
export class TiltInput {
  private roll = 0;
  private listening = false;
  /** Whether the sensor has given a reading. */
  private heard = false;

  /**
   * Must run inside a tap: iOS only shows its permission question then.
   * Resolves to a message for the player if tilt cannot be used.
   */
  async enable(): Promise<string | null> {
    if (this.listening) return null;
    if (!window.isSecureContext) return 'Tilt steering needs a secure (https) address.';
    if (typeof DeviceOrientationEvent === 'undefined') return 'This device has no motion sensor.';
    try {
      const ask = (DeviceOrientationEvent as PermissionEvent).requestPermission;
      if (ask && (await ask.call(DeviceOrientationEvent)) !== 'granted') {
        return window.self !== window.top ? NOT_HERE : 'Motion access was declined. You can allow it in your browser settings.';
      }
    } catch {
      return 'Tap the tilt switch to allow motion access.';
    }
    window.addEventListener('deviceorientation', this.onTilt);
    this.listening = true;
    this.heard = false;
    // Some browsers refuse without a word. Left on, the car would only ever drive straight.
    for (let waited = 0; waited < PATIENCE && !this.heard && this.listening; waited += 50) await new Promise((r) => setTimeout(r, 50));
    if (this.heard || !this.listening) return null;
    this.disable();
    return window.self !== window.top ? NOT_HERE : 'This device has no motion sensor.';
  }

  disable() {
    window.removeEventListener('deviceorientation', this.onTilt);
    this.listening = false;
    this.roll = 0;
  }

  steer(sensitivity: number): number {
    const beyond = Math.max(0, Math.abs(this.roll) - inputFeel.tiltDeadZone);
    return Math.max(-1, Math.min(1, (Math.sign(this.roll) * beyond * sensitivity) / inputFeel.tiltFullLock));
  }

  private onTilt = (e: DeviceOrientationEvent) => {
    if (e.beta === null || e.gamma === null) return;
    this.heard = true;
    const angle = screen.orientation?.angle ?? (window as { orientation?: number }).orientation ?? 0;
    this.roll = rollAngle(e.beta, e.gamma, angle);
  };
}
