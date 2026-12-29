import { settingDefaults, type Settings } from '../config';

const KEY = 'tidebreak.settings';

/** Player settings, remembered between visits. */
export class SettingsStore {
  readonly values: Settings = { ...settingDefaults };
  private listeners: (() => void)[] = [];

  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
      for (const key of Object.keys(settingDefaults) as (keyof Settings)[]) {
        if (typeof saved?.[key] === typeof settingDefaults[key]) Object.assign(this.values, { [key]: saved[key] });
      }
    } catch {
      // No storage, or an unreadable save: use the defaults.
    }
  }

  set<K extends keyof Settings>(key: K, value: Settings[K]) {
    this.values[key] = value;
    try {
      localStorage.setItem(KEY, JSON.stringify(this.values));
    } catch {
      // Still applies for this visit.
    }
    for (const listener of this.listeners) listener();
  }

  onChange(listener: () => void) {
    this.listeners.push(listener);
  }
}
