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

type PermissionEvent = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<'granted' | 'denied'> };

/** Optional motion steering. */
export class TiltInput {
  private roll = 0;
  private listening = false;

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
        return 'Motion access was declined. You can allow it in your browser settings.';
      }
    } catch {
      return 'Tap the tilt switch to allow motion access.';
    }
    window.addEventListener('deviceorientation', this.onTilt);
    this.listening = true;
    return null;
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
    const angle = screen.orientation?.angle ?? (window as { orientation?: number }).orientation ?? 0;
    this.roll = rollAngle(e.beta, e.gamma, angle);
  };
}
