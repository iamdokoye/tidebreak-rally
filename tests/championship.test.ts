import { afterEach, beforeAll, describe as group, expect, it, vi } from 'vitest';
import { chapterOpen, cleanProgress, mergeProgress, nextStage, openSave, packSave, SAVE_VERSION, stageOpen, wonDrivers } from '../src/championship/progress';
import { StageRun } from '../src/championship/run';
import { BOSS, CHAPTERS, describe, setup, starRules, type Stage } from '../src/championship/stages';
import { FIGHTS, TELL } from '../src/race/boss';
import { Race, stageGrid, type RaceEvent } from '../src/race/race';
import { BUGGIES, DRIVERS } from '../src/race/roster';
import type { Twist } from '../src/race/rules';
import { trackFor } from '../src/track/maps';
import { loadProgress, saveProgress } from '../src/ui/profile';
import { DT } from './driver';

// Working out the land takes a few seconds on a busy computer; no single test should pay for it.
beforeAll(() => CHAPTERS.forEach(({ map }) => trackFor(map)), 60000);

const me = { name: 'Me', buggy: 0, driver: 0, player: 'me' };
const raceWith = (twist: Twist) => {
  const rules = { mode: 'coop', level: 'easy', map: 'coral' } as const;
  return new Race(trackFor('coral'), stageGrid(me, 3, rules, twist), 3, rules, twist);
};
const attempt = (stage: Partial<Stage>, twist: Twist = {}) => {
  const race = raceWith(twist);
  const mine = race.racers[race.racers.length - 1];
  race.phase = 'racing';
  race.clock = 10;
  return { race, mine, run: new StageRun({ name: '', goal: { kind: 'place' }, laps: 2, level: 'easy', ...stage }, race, mine.id) };
};
const news = (type: RaceEvent['type'], more: Partial<RaceEvent>): RaceEvent => ({ type, racer: 0, x: 0, y: 0, z: 0, ...more });
const finish = (race: Race, id: number, place: number) => {
  race.racers.forEach((r) => (r.place = r.id === id ? place : r.place >= place && r.id < id ? r.place + 1 : r.place));
  Object.assign(race.racers[id], { finished: true, time: race.clock });
};

group('the championship', () => {
  it('has twelve stages and a boss for every track, each described', () => {
    for (const { stages, boss } of CHAPTERS) {
      expect(stages).toHaveLength(BOSS + 1);
      for (const s of stages) {
        expect(describe(s).length).toBeGreaterThan(8);
        expect(new Set(starRules(s)).size).toBe(3);
      }
      expect(new Set(stages.map((s) => s.goal.kind)).size).toBeGreaterThan(8);
      expect(BUGGIES[boss.buggy]).toBeDefined();
      expect(DRIVERS[boss.driver].boss).toBe(true);
      expect(setup(CHAPTERS[0], 0).twist.truce).toBe(true);
    }
  });

  it('opens stages one by one, and the next track after the boss', () => {
    const p = cleanProgress({ coral: [3, 1, 9, 'x'], city: null });
    expect(p.coral.slice(0, 5)).toEqual([3, 1, 3, 0, 0]);
    expect([stageOpen(p, 0, 3), stageOpen(p, 0, 4), chapterOpen(p, 1)]).toEqual([true, false, false]);
    expect(nextStage(p, 0)).toBe(3);
    p.coral.fill(1);
    expect([chapterOpen(p, 1), stageOpen(p, 1, 0), stageOpen(p, 1, 1), chapterOpen(p, 2)]).toEqual([true, true, false, false]);
    p.city.fill(1);
    expect(chapterOpen(p, 2)).toBe(true);
    p.city.fill(0);
    expect(wonDrivers(p)).toEqual([CHAPTERS[0].boss.driver]);
  });
});

group('stage goals', () => {
  it('counts hits on rivals, not hits taken, and still needs the finish', () => {
    const { race, mine, run } = attempt({ goal: { kind: 'knock', need: 2 } });
    run.step([news('hit', { racer: 1, by: mine.id }), news('hit', { racer: mine.id, by: 1 })], DT);
    expect([run.count, run.met, run.stars]).toEqual([1, false, 0]);
    run.step([news('hit', { racer: 2, by: mine.id })], DT);
    expect([run.met, run.stars]).toEqual([true, 0]);
    finish(race, mine.id, 5);
    expect(run.stars).toBe(1);
    mine.place = 3;
    expect(run.stars).toBe(2);
    mine.place = 1;
    expect(run.stars).toBe(3);

    const stomp = attempt({ goal: { kind: 'knock', need: 2 } });
    stomp.run.step([news('knock', { racer: 1, by: stomp.mine.id }), news('hit', { racer: 2, by: stomp.mine.id })], DT);
    expect([stomp.run.count, stomp.run.met]).toEqual([2, true]);
  });

  it('counts a boost once it has burned for half a second', () => {
    const { mine, run } = attempt({ goal: { kind: 'boost', need: 2 } });
    const burn = (seconds: number) => {
      mine.vehicle.boost.burning = true;
      for (let t = 0; t < seconds; t += DT) run.step([], DT);
      mine.vehicle.boost.burning = false;
      run.step([], DT);
    };
    burn(0.2);
    expect(run.count).toBe(0);
    burn(3);
    expect(run.count).toBe(1);
    burn(0.6);
    expect(run.met).toBe(true);
  });

  it('counts things smashed but not people jumping clear', () => {
    const { mine, run } = attempt({ goal: { kind: 'smash', need: 5 } });
    run.step([news('smash', { racer: mine.id, size: 0.1 }), news('smash', { racer: mine.id, size: 0 }), news('smash', { racer: 0, size: 0.1 })], DT);
    expect(run.count).toBe(1);
  });

  it('counts air from ramps but not hops', () => {
    const { mine, run } = attempt({ goal: { kind: 'air', need: 1 } });
    const fly = (hopped: boolean) => {
      Object.assign(mine.vehicle, { airTime: 1, hopped });
      for (let i = 0; i < 60; i++) run.step([], DT);
      mine.vehicle.airTime = 0;
      run.step([], DT);
    };
    fly(true);
    expect(run.count).toBe(0);
    fly(false);
    expect(run.count).toBeCloseTo(1, 1);
  });

  it('ends at once after one hit too many, or out of time', () => {
    const { race, mine, run } = attempt({ goal: { kind: 'clean', need: 1 }, place: 4 });
    run.step([news('hit', { racer: mine.id, by: 1 })], DT);
    expect([run.lost, mine.finished]).toEqual(['', false]);
    run.step([news('hit', { racer: mine.id, by: 1 })], DT);
    expect([run.lost, mine.finished, mine.place, run.stars]).toEqual(['Too many hits', true, race.racers.length, 0]);
    const late = attempt({ goal: { kind: 'time', need: 60 } }, { rivals: 0, bare: true });
    late.race.clock = 61;
    late.run.step([], DT);
    expect([late.run.lost, late.mine.finished]).toEqual(['Out of time', true]);
  });

  it('wants the marked car hit and beaten', () => {
    const { race, mine, run } = attempt({ goal: { kind: 'mark', need: 1 } });
    run.step([news('hit', { racer: 0, by: mine.id })], DT);
    expect(run.met).toBe(false);
    run.step([news('hit', { racer: run.mark, by: mine.id })], DT);
    finish(race, mine.id, 4);
    race.racers[run.mark].place = 2;
    expect(run.stars).toBe(0);
    race.racers[run.mark].place = 6;
    expect(run.stars).toBe(1);

    const flattened = attempt({ goal: { kind: 'mark', need: 2 } });
    flattened.run.step([news('knock', { racer: flattened.run.mark, by: flattened.mine.id })], DT);
    expect([flattened.run.lost, flattened.run.count, flattened.run.met]).toEqual(['', 1, false]);
    flattened.run.step([news('knock', { racer: flattened.run.mark, by: flattened.mine.id })], DT);
    expect([flattened.run.lost, flattened.run.count, flattened.run.met]).toEqual(['', 2, true]);
    finish(flattened.race, flattened.mine.id, 2);
    flattened.race.racers[flattened.run.mark].place = 6;
    expect(flattened.run.stars).toBe(2);
  });

  it('gives more stars for a bigger win where winning is the least', () => {
    for (const [gap, stars] of [[5, 1], [60, 2], [150, 3]]) {
      const { race, mine, run } = attempt({ place: 1 });
      race.racers.forEach((r) => (r.progress = 1000));
      mine.progress = 1000 + gap;
      finish(race, mine.id, 1);
      run.step([], DT);
      mine.progress += 5000; // the drive after the line changes nothing
      expect(run.stars).toBe(stars);
    }
  });
});

group('stage races', () => {
  const drive = (race: Race, seconds: number, each: (e: RaceEvent[]) => void = () => {}) => {
    for (let t = 0; t < seconds && race.phase !== 'done'; t += DT) {
      race.step(DT, new Map());
      each(race.events.splice(0));
    }
  };

  it('drops the last car on time, and leaves it out of everything after', () => {
    const race = raceWith({ laps: Infinity, dropEvery: 4 });
    const dropped: number[] = [];
    drive(race, 60, (events) => dropped.push(...events.filter((e) => e.type === 'drop').map((e) => e.racer)));
    expect(new Set(dropped).size).toBe(dropped.length);
    // It is over once the player is out, or the only one left.
    const mine = race.racers[7];
    expect(mine.finished).toBe(true);
    expect(mine.place).toBe(race.racers.length - (dropped.length - (mine.out ? 1 : 0)));
    expect(race.racers[dropped[0]].place).toBe(8);
    expect(race.results().every((r) => Number.isFinite(r.time) || r.out || r.estimated)).toBe(true);
  }, 30000);

  it('puts one kind of item in every capsule, or none at all', () => {
    const got = new Set<string>();
    const race = raceWith({ only: 'disc' });
    drive(race, 25, () => race.racers.forEach((r) => r.items.forEach((i) => got.add(i))));
    expect([...got]).toEqual(['disc']);
    const bare = raceWith({ rivals: 0, bare: true, laps: 1 });
    expect(bare.racers).toHaveLength(1);
    drive(bare, 25);
    expect(bare.racers[0].items).toHaveLength(0);
  }, 30000);

  it('gives each boss their trick, and only against one player', () => {
    for (const chapter of CHAPTERS) {
      const { rules, twist: usual } = setup(chapter, BOSS);
      const twist = { ...usual, pace: 1.15 }; // some tricks need the boss in front
      const race = new Race(trackFor(rules.map), stageGrid(me, 3, rules, twist), 3, rules, twist);
      expect(race.racers.map((r) => r.player)).toEqual([null, 'me']);
      let scrap = false;
      let fire = false;
      let dark = 0;
      let whiteout = 0;
      drive(race, 40, () => {
        scrap ||= race.items.things.some((t) => t.kind === 'scrap');
        fire ||= race.items.things.some((t) => t.kind === 'fire');
        dark = Math.max(dark, race.dark);
        whiteout = Math.max(whiteout, race.whiteout);
      });
      expect([scrap, dark > 0.9, fire, whiteout > 0.9]).toEqual(['scrap', 'dark', 'fire', 'snow'].map((trick) => trick === twist.trick || (twist.trick === 'snow' && trick === 'scrap' && scrap)));
    }
  }, 30000);

  it('warns before every trick, and moves on a phase with each lap, once', () => {
    for (const chapter of CHAPTERS) {
      const { rules, twist } = setup(chapter, BOSS);
      const race = new Race(trackFor(rules.map), stageGrid(me, 3, rules, twist), 3, rules, twist);
      race.phase = 'racing';
      race.clock = 1;
      const [boss, mine] = race.racers;
      const fight = race.boss!;
      const log: { type: string; at: number; n?: number }[] = [];
      let known = 0;
      // The fight on its own: the boss 40 m ahead with its wheels down, through three laps.
      for (let t = 0; t < 180; t += DT) {
        boss.progress = 40 + (t / 180) * race.length * race.laps * 0.98;
        // Falling back over a line must not bring the phase on twice.
        if (Math.floor(t) % 7 === 0) boss.progress -= 60;
        mine.progress = boss.progress - 40;
        boss.vehicle.groundedWheels = 4;
        fight.step(DT, true);
        for (const e of race.events.splice(0)) log.push({ type: e.type, at: t, n: e.n });
        if (race.items.things.length > known) log.push({ type: 'thing', at: t });
        known = race.items.things.length;
      }
      expect(log.filter((e) => e.type === 'phase').map((e) => e.n)).toEqual([1, 2]);
      const tells = log.filter((e) => e.type === 'tell').map((e) => e.at);
      expect(tells.length).toBeGreaterThan(8);
      for (const e of log.filter((e) => e.type === 'thing' || e.type === 'dark')) {
        const since = e.at - Math.max(...tells.filter((t) => t <= e.at));
        expect(since).toBeGreaterThan(TELL - 0.05);
        expect(since).toBeLessThan(TELL + 3);
      }
    }
  });

  it('leaves a way through everything a boss puts down at once', () => {
    for (const { acts } of Object.values(FIGHTS)) {
      for (const { beats } of acts) {
        for (const at of new Set(beats.map((b) => b.at))) {
          const sides = beats.filter((b) => b.at === at).map((b) => b.side).sort((a, b) => a - b);
          // Both kinds touch within 2 m of a car's middle, so this leaves over 2 m to aim for.
          sides.slice(1).forEach((s, i) => expect(s - sides[i]).toBeGreaterThan(6));
        }
      }
    }
  });

  it('respawns a flattened rival after 3 seconds instead of eliminating them, unless dropped by elimination', () => {
    const race = raceWith({});
    const track = race.track;
    race.phase = 'racing';
    race.clock = 20;
    const [under, top] = [race.racers[6], race.racers[7]];
    const idle = { throttle: 0, brake: 0, steer: 0, drift: false, boost: false, item: false, hop: false, back: false, swap: false };
    // Sat still, as the computer would drive off.
    (race as unknown as { ai: { read: () => unknown }[] }).ai[6].read = () => idle;
    under.vehicle.reset(track.poseAt(44.5, 0));
    top.vehicle.reset(track.poseAt(40, 0));
    under.vehicle.immuneLeft = top.vehicle.immuneLeft = 0;
    for (let i = 0; i < Math.round(0.5 / DT); i++) race.step(DT, new Map([['me', idle]]));
    const pose = track.poseAt(40, 0);
    top.vehicle.velocity.set(pose.dx * 6, 0, pose.dz * 6);
    const inputs = new Map([['me', { ...idle, hop: true }]]);
    for (let i = 0; i < Math.round(0.9 / DT); i++) {
      race.step(DT, inputs);
      inputs.set('me', idle);
    }
    expect(under.out).toBe(0);
    expect(under.finished).toBe(false);
    expect(under.knockLeft).toBeGreaterThan(2);
    expect(top.knocks).toBe(1);
    for (let i = 0; i < Math.round(3.1 / DT); i++) race.step(DT, inputs);
    expect(under.knockLeft).toBe(0);
    expect(under.vehicle.current.position.y).toBeGreaterThan(-10);

    // Retiring a flattened car (e.g. via dropEvery) clears knockLeft so it never respawns.
    under.knockLeft = 2;
    race.retire(under);
    expect(under.knockLeft).toBe(0);
    expect(under.out).toBeGreaterThan(0);
  });

  it('slows the computers, never the player', () => {
    const race = raceWith({ pace: 0.5 });
    drive(race, 1);
    expect(race.racers[7].vehicle.stats.speed).toBeGreaterThan(race.racers[0].vehicle.stats.speed * 1.4);
  });
});

group('saves', () => {
  const KEY = 'tidebreak.championship';
  const store = (start: Record<string, string> = {}, full = false) => {
    const kept = new Map(Object.entries(start));
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (full) throw new Error('QuotaExceededError');
        kept.set(k, v);
      },
    });
    return kept;
  };
  afterEach(() => void vi.unstubAllGlobals());
  const won = (...stars: number[]) => cleanProgress({ coral: stars });

  it('reads saves from before they had a version', () => {
    store({ [KEY]: JSON.stringify({ coral: [3, 2, 1], city: [], ember: [] }) });
    expect(loadProgress().coral.slice(0, 4)).toEqual([3, 2, 1, 0]);
  });

  it('comes back as it was saved, and falls back when the newest copy is damaged', () => {
    const kept = store();
    expect(loadProgress()).toEqual(won());
    expect(saveProgress(won(1))).toBe(true);
    expect(saveProgress(won(1, 2))).toBe(true);
    expect(loadProgress()).toEqual(won(1, 2));
    kept.set(KEY, kept.get(KEY)!.slice(0, 20));
    expect(loadProgress()).toEqual(won(1));
    // Winning again from there must not wipe the only good copy with nothing.
    expect(saveProgress(won(1, 3))).toBe(true);
    expect(loadProgress()).toEqual(won(1, 3));
  });

  it('keeps wins from another tab', () => {
    store();
    saveProgress(won(1, 3));
    const here = won(2);
    saveProgress(here);
    expect(here).toEqual(won(2, 3));
    expect(loadProgress()).toEqual(won(2, 3));
    expect(mergeProgress(won(1, 3), won(2, 1))).toEqual(won(2, 3));
  });

  it('never writes over a save from a newer version, and says when nothing was kept', () => {
    const newer = JSON.stringify({ ...won(3), version: SAVE_VERSION + 1 });
    const kept = store({ [KEY]: newer });
    expect(openSave([newer]).locked).toBe(true);
    expect(saveProgress(won(1, 1))).toBe(false);
    expect(kept.get(KEY)).toBe(newer);
    store({}, true);
    expect(saveProgress(won(1))).toBe(false);
    expect(openSave(['{"coral":[1', 'null', packSave(won(2))]).progress).toEqual(won(2));
  });
});
