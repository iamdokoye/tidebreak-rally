import GUI from 'lil-gui';
import { config, spec, type Group } from '../config';
import type { Vehicle } from '../physics/vehicle';

const STORAGE_KEY = 'tidebreak.tuning.6';
const TITLES: Record<Group, string> = {
  engine: 'Engine',
  steering: 'Steering',
  grip: 'Grip',
  drift: 'Drift',
  weak: 'Weak stats',
  hop: 'Hop',
  boost: 'Boost',
  surfaces: 'Surfaces',
  suspension: 'Suspension',
  air: 'Air',
  reset: 'Auto reset',
  race: 'Race and items',
  knockout: 'Knockouts',
  hits: 'Hits and shoves',
  aiEasy: 'Computer drivers: easy',
  aiMedium: 'Computer drivers: medium',
  aiHard: 'Computer drivers: hard',
  camera: 'Camera',
  effects: 'Effects',
};
const OPEN: Group[] = ['engine', 'steering', 'grip', 'drift'];

type Table = Record<string, Record<string, number>>;
const live = config as unknown as Table;

/** Only values that differ from config.ts, so later edits to the defaults still come through. */
export function changes(): Table {
  const out: Table = {};
  for (const [group, entries] of Object.entries(spec)) {
    for (const [key, entry] of Object.entries(entries)) {
      if (live[group][key] !== entry.value) (out[group] ??= {})[key] = live[group][key];
    }
  }
  return out;
}

const save = () => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(changes()));
  } catch {
    // Private browsing can refuse storage; tuning still works for this visit.
  }
};

/** Use these changed values and defaults for the rest. Guests drive with the host's tuning, or the two would disagree. */
export function applyTuning(raw: unknown) {
  const table = raw as Table | null;
  for (const [group, entries] of Object.entries(spec)) {
    for (const [key, entry] of Object.entries(entries)) {
      const value = table?.[group]?.[key];
      live[group][key] = typeof value === 'number' && value >= entry.min && value <= entry.max ? value : entry.value;
    }
  }
}

/** Only while developing: in the public game everyone drives the same buggies. */
export const tunable = import.meta.env.DEV;

/** Bring back values from the last visit. Run before anything reads the config. */
export function restoreTuning() {
  if (!tunable) return;
  try {
    applyTuning(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}'));
  } catch {
    // Unreadable save: keep the defaults.
  }
}

export interface PanelHooks {
  setRays: (visible: boolean) => void;
  setSlowMotion: (scale: number) => void;
}

export class DebugPanel {
  private gui = new GUI({ title: 'Tuning (T to hide)' });
  private readout = { speed: '', slip: '', grip: '', wheels: '', air: '', fps: '' };
  private fps = 60;
  private sinceRefresh = 0;

  constructor(private vehicle: () => Vehicle | null, hooks: PanelHooks) {
    const telemetry = this.gui.addFolder('Live readout');
    const labels = { speed: 'Speed', slip: 'Slide angle', grip: 'Grip state', wheels: 'Wheels down', air: 'Last jump', fps: 'Frame rate' };
    for (const [key, label] of Object.entries(labels)) {
      telemetry.add(this.readout, key as keyof typeof labels).name(label).disable().listen();
    }
    const view = { rays: false, time: 1 };
    telemetry.add(view, 'rays').name('Show wheel rays').onChange(hooks.setRays);
    telemetry.add(view, 'time', 0.1, 1, 0.1).name('Game speed').onChange(hooks.setSlowMotion);

    for (const group of Object.keys(spec) as Group[]) {
      const folder = this.gui.addFolder(TITLES[group]);
      for (const [key, entry] of Object.entries(spec[group])) {
        const step = entry.max - entry.min > 20 ? 0.5 : 0.01;
        folder.add(live[group], key, entry.min, entry.max, step).name(entry.label).onChange(() => {
          save();
        });
      }
      if (!OPEN.includes(group)) folder.close();
    }

    const actions = {
      copy: async () => {
        const text = JSON.stringify(changes(), null, 2);
        try {
          await navigator.clipboard.writeText(text);
          this.flash(copy, 'Copied');
        } catch {
          window.prompt('Copy your changed values:', text);
        }
      },
      reset: () => {
        for (const [group, entries] of Object.entries(spec)) {
          for (const [key, entry] of Object.entries(entries)) live[group][key] = entry.value;
        }
        for (const c of this.gui.controllersRecursive()) c.updateDisplay();
        save();
      },
    };
    const copy = this.gui.add(actions, 'copy').name('Copy changed values');
    this.gui.add(actions, 'reset').name('Reset all to defaults');
    this.gui.hide();
  }

  get visible() {
    return !this.gui._hidden;
  }

  toggle() {
    this.gui.show(this.gui._hidden);
  }

  update(dt: number) {
    if (dt > 0) this.fps += (1 / dt - this.fps) * 0.05;
    this.sinceRefresh += dt;
    if (this.sinceRefresh < 0.1) return;
    this.sinceRefresh = 0;
    const v = this.vehicle();
    this.readout.fps = `${this.fps.toFixed(0)} fps`;
    if (!v) return;
    this.readout.speed = `${Math.hypot(v.forwardSpeed, v.sideSpeed).toFixed(1)} m/s`;
    this.readout.slip = `${Math.abs((v.slipAngle * 180) / Math.PI).toFixed(0)}°`;
    this.readout.grip = v.groundedWheels === 0 ? 'Airborne' : v.drifting ? `Drifting, sparks at level ${v.boost.level}` : v.driftAmount > 0.05 ? 'Recovering' : 'Full grip';
    this.readout.wheels = `${v.groundedWheels} of 4`;
    this.readout.air = `${v.lastAirTime.toFixed(2)} s`;
  }

  private flash(controller: { name(text: string): unknown }, text: string) {
    controller.name(text);
    setTimeout(() => controller.name('Copy changed values'), 1200);
  }
}
