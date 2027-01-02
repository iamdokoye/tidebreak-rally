import { cleanProgress, mergeProgress, openSave, packSave, type Progress } from '../championship/progress';
import { cleanPlayer, type Player } from '../net/protocol';
import { cleanTune, type Tune } from '../race/loadout';
import { BUGGIES } from '../race/roster';
import { cleanRules, type Rules } from '../race/rules';

const KEY = 'tidebreak.player';
const read = (store: Storage | undefined, key: string) => {
  try {
    return JSON.parse(store?.getItem(key) ?? 'null');
  } catch {
    return null;
  }
};

/** Name, buggy and driver are remembered. The id lasts as long as the tab, so a reload can rejoin its race. */
export function loadPlayer(): Player {
  let id = '';
  try {
    id = sessionStorage.getItem(KEY) ?? '';
    if (!id) sessionStorage.setItem(KEY, (id = newId()));
  } catch {
    id ||= newId();
  }
  return { ...cleanPlayer({ name: '', ...read(localStorage, KEY) }), id };
}

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => n.toString(16).padStart(2, '0')).join('');

export function savePlayer({ name, buggy, driver }: Player) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ name, buggy, driver }));
  } catch {
    // Still applies for this visit.
  }
}

const TUNES = 'tidebreak.tunes';
/** How each car was tuned here, in the order of `BUGGIES`. Saved by the car's id. */
export const loadTunes = (): Tune[] => {
  let saved: Record<string, unknown> | null = null;
  try {
    saved = read(localStorage, TUNES);
  } catch {
    // Cars as they come.
  }
  return BUGGIES.map(({ id }, i) => cleanTune(i, saved?.[id]));
};
const TUNED = `${TUNES}.at`;
/** When a car was last tuned, in ms, or 0 when that is not known. */
export const loadTunedAt = (): number => {
  try {
    return Number(localStorage.getItem(TUNED)) || 0;
  } catch {
    return 0;
  }
};
export function saveTunes(tunes: Tune[], at = Date.now()) {
  try {
    localStorage.setItem(TUNED, String(at));
    localStorage.setItem(TUNES, JSON.stringify(Object.fromEntries(BUGGIES.map(({ id }, i) => [id, tunes[i]]))));
  } catch {
    // Still applies for this visit.
  }
}

const RULES = 'tidebreak.rules';
/** The last mode and difficulty chosen here. */
export const loadRules = (): Rules => {
  try {
    return cleanRules(read(localStorage, RULES));
  } catch {
    return cleanRules(null);
  }
};
export function saveRules(rules: Rules) {
  try {
    localStorage.setItem(RULES, JSON.stringify(rules));
  } catch {
    // Still applies for this visit.
  }
}

const CHAMPIONSHIP = 'tidebreak.championship';
const BACKUP = `${CHAMPIONSHIP}.backup`;
const stored = () => openSave([CHAMPIONSHIP, BACKUP].map((key) => localStorage.getItem(key)));

/** Stars won so far, kept on this device. */
export const loadProgress = (): Progress => {
  try {
    return stored().progress;
  } catch {
    return cleanProgress(null);
  }
};
/** Takes in anything won in another tab first. Returns whether it was really kept. */
export function saveProgress(progress: Progress): boolean {
  try {
    const { progress: before, locked } = stored();
    if (locked) return false;
    Object.assign(progress, mergeProgress(before, progress));
    const text = packSave(progress);
    // The last good save stays whole while the new one is written.
    if (Object.values(before).some((list) => list.some((n) => n > 0))) localStorage.setItem(BACKUP, packSave(before));
    localStorage.setItem(CHAMPIONSHIP, text);
    return localStorage.getItem(CHAMPIONSHIP) === text;
  } catch {
    return false; // still counts for this visit
  }
}
/** Puts another player's stars in place of the ones here. */
export function replaceProgress(progress: Progress) {
  try {
    if (stored().locked) return;
    localStorage.removeItem(BACKUP);
    localStorage.setItem(CHAMPIONSHIP, packSave(progress));
  } catch {
    // Still counts for this visit.
  }
}

const OWNER = 'tidebreak.owner';
/** The OpenGame account whose progress is on this device, or '' while it is nobody's in particular. */
export const loadOwner = () => {
  try {
    return localStorage.getItem(OWNER) ?? '';
  } catch {
    return '';
  }
};
export function saveOwner(id: string) {
  try {
    localStorage.setItem(OWNER, id);
  } catch {
    // Asked again next time.
  }
}
