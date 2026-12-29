import { cleanPlayer, type Player } from '../net/protocol';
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
