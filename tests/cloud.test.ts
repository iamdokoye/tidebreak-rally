import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanProgress } from '../src/championship/progress';
import { CloudSync } from '../src/net/cloud';
import { STOCK, type Tune } from '../src/race/loadout';
import { BUGGIES } from '../src/race/roster';
import { addTime, loadTimes, mergeTimes, PLACES, type Time } from '../src/race/times';
import { loadProgress, loadTunes, saveProgress, saveTunes } from '../src/ui/profile';
import { cleanSave, gather, joinSaves, putBack, type Save } from '../src/ui/save';

const time = (seconds: number, at = seconds): Time => ({ time: seconds, bestLap: seconds / 3, buggy: 0, driver: 0, name: 'Ana', at });
const won = (...coral: number[]) => cleanProgress({ coral });

/** One browser. */
function browser() {
  const kept = new Map<string, string>();
  return {
    get length() { return kept.size; },
    key: (i: number) => [...kept.keys()][i] ?? null,
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, String(v)),
    removeItem: (k: string) => void kept.delete(k),
  };
}
const use = (storage: ReturnType<typeof browser>) => vi.stubGlobal('localStorage', storage);
beforeEach(() => use(browser()));
afterEach(() => void vi.unstubAllGlobals());

/** What OpenGame holds for each player, and a page that plays as one of them. */
function page(cloud: Map<string, string>, who = 'ana') {
  const at = { who, down: false };
  let replace: (save: { data: Save } | null) => void = () => {};
  const stars = loadProgress();
  const tunes = loadTunes();
  const held = () => (cloud.has(at.who) ? { data: JSON.parse(cloud.get(at.who)!) } : null);
  const slot = {
    load: async () => (at.down ? { ok: false, error: 'network' } : { ok: true, value: held() }),
    save: vi.fn((data: unknown) => (cloud.set(at.who, JSON.stringify(data)), { ok: true, value: undefined })),
    onReplace: (listener: typeof replace) => ((replace = listener), () => {}),
  };
  const sync = new CloudSync(slot as never, () => (at.who === 'guest' ? '' : at.who), {
    read: () => gather(stars, tunes),
    write: (save, all) => putBack(save, stars, tunes, all),
  });
  const win = (...coral: number[]) => {
    Object.assign(stars, won(...coral));
    saveProgress(stars);
    sync.keep();
  };
  const become = (name: string) => ((at.who = name), replace(held()));
  return { at, slot, stars, tunes, sync, win, become, arrive: () => replace(held()) };
}
const later = () => new Promise((done) => setTimeout(done));

describe('a save in the cloud', () => {
  it('takes what was won here before there were cloud saves', async () => {
    saveProgress(won(3, 2));
    addTime('coral', 'race', time(90));
    const cloud = new Map<string, string>();
    await page(cloud).sync.load();
    await later();
    const save = cleanSave(JSON.parse(cloud.get('ana')!));
    expect(save.stars).toEqual(won(3, 2));
    expect(Object.values(save.times)).toEqual([[time(90)]]);
  });

  it('follows the player to another device, and joins what both won', async () => {
    const cloud = new Map<string, string>();
    const laptop = browser();
    use(laptop);
    const first = page(cloud);
    await first.sync.load();
    first.win(3, 1);
    addTime('coral', 'trial', time(80));
    const tune = [...STOCK] as Tune;
    first.tunes[0] = tune;
    saveTunes(first.tunes, 500);
    first.sync.keep();

    use(browser());
    saveProgress(won(1, 2));
    addTime('coral', 'trial', time(70));
    const phone = page(cloud);
    await phone.sync.load();
    await later();
    expect(phone.stars).toEqual(won(3, 2));
    expect(loadProgress()).toEqual(won(3, 2));
    expect(loadTimes('coral', 'trial').map((t) => t.time)).toEqual([70, 80]);

    use(laptop);
    first.arrive();
    expect(first.stars).toEqual(won(3, 2));
    expect(loadTimes('coral', 'trial').map((t) => t.time)).toEqual([70, 80]);
  });

  it('never replaces a save it could not read, and catches up once it can', async () => {
    const cloud = new Map([['ana', JSON.stringify({ stars: won(3, 3, 3) })]]);
    const here = page(cloud);
    here.at.down = true;
    await here.sync.load();
    here.win(1);
    await later();
    expect(here.slot.save).not.toHaveBeenCalled();
    expect(loadProgress()).toEqual(won(1));
    here.at.down = false;
    here.win(1, 1, 1, 1);
    await later();
    expect(here.stars).toEqual(won(3, 3, 3, 1));
    expect(cleanSave(JSON.parse(cloud.get('ana')!)).stars).toEqual(won(3, 3, 3, 1));
  });

  it('gives a guest\'s wins to the account they sign in to, and never one account\'s to the next', async () => {
    const cloud = new Map<string, string>();
    const here = page(cloud, 'guest');
    await here.sync.load();
    here.win(2, 2);
    addTime('coral', 'race', time(99));
    here.become('ana');
    await later();
    expect(here.stars).toEqual(won(2, 2));
    expect(cleanSave(JSON.parse(cloud.get('ana')!)).stars).toEqual(won(2, 2));

    here.become('ben');
    await later();
    expect(here.stars).toEqual(won());
    expect(loadProgress()).toEqual(won());
    expect(loadTimes('coral', 'race')).toEqual([]);
    expect(cloud.has('ben')).toBe(false);

    here.become('ana');
    await later();
    expect(loadProgress()).toEqual(won(2, 2));
    expect(loadTimes('coral', 'race')).toEqual([time(99)]);
  });

  it('sends nothing when both sides already agree', async () => {
    const cloud = new Map<string, string>();
    const first = page(cloud);
    await first.sync.load();
    await later();
    expect(first.slot.save).not.toHaveBeenCalled();
    first.win(2);
    addTime('coral', 'race', time(60));
    addTime('ember', 'race', time(61));
    first.sync.keep();
    const again = page(cloud);
    await again.sync.load();
    await later();
    expect(again.slot.save).not.toHaveBeenCalled();
  });

  it('survives a damaged save and keeps the latest tuning', () => {
    for (const bad of [null, 4, 'x', [], { stars: 1, tunes: 'no', times: { 'race.coral': 3, '../x': [time(1)] }, tunedAt: 'soon' }]) {
      expect(joinSaves(bad, { stars: won(1) })).toEqual(cleanSave({ stars: won(1) }));
    }
    const [old, fresh] = [{ tunedAt: 1 }, { tunedAt: 2 }];
    expect(joinSaves(old, fresh).tunedAt).toBe(2);
    expect(joinSaves(fresh, old).tunedAt).toBe(2);
    expect(Object.keys(cleanSave(null).tunes)).toHaveLength(BUGGIES.length);
  });

  it('counts a time in both lists once, and keeps only the best', () => {
    const many = Array.from({ length: PLACES }, (_, i) => time(50 + i));
    const both = mergeTimes({ 'race.coral3': many }, { 'race.coral3': [many[0], time(40)], 'trial.city2': [time(5)] });
    expect(both['race.coral3'].map((t) => t.time)).toEqual([40, ...many.slice(0, PLACES - 1).map((t) => t.time)]);
    expect(both['trial.city2']).toEqual([time(5)]);
  });
});
