import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyMeta, decode, encodeSnap, packMeta } from '../src/net/protocol';
import { ghostDelta, GhostRecorder, loadGhost, sampleGhost, saveGhost } from '../src/race/ghost';
import { fillGrid, Race } from '../src/race/race';
import { trackFor } from '../src/track/maps';
import { DT, input } from './driver';

describe('Frosthollow track and ice physics', () => {
  const track = trackFor('frost');

  it('has ice sections, valid length, and no land poking through the main road', () => {
    expect(track.length).toBeGreaterThan(2400);
    expect(track.length).toBeLessThan(3600);
    expect(track.main.surface.filter((s) => s === 'ice').length).toBeGreaterThan(80);
    for (let i = 0; i < track.main.count; i++) {
      if (track.main.gap[i] || track.main.pier[i]) continue;
      const x = track.main.x[i];
      const z = track.main.z[i];
      const h = track.terrain(x, z);
      expect(h - track.main.y[i]).toBeLessThan(1.2);
    }
  });

  it('completes a full 3-lap AI race cleanly on Frosthollow', () => {
    const race = new Race(track, fillGrid([{ name: 'Me', buggy: 0, driver: 0, player: 'me' }], 5), 5, { mode: 'coop', level: 'medium', map: 'frost' });
    for (let i = 0; i < 60 * 320 && !race.racers.every((r) => r.finished); i++) race.step(DT, new Map());
    expect(race.racers.every((r) => r.finished)).toBe(true);
    const resets = race.racers.reduce((n, r) => n + r.vehicle.resets - 1, 0);
    expect(resets).toBeLessThan(24);
  }, 45000);
});

describe('Tide surge and Frost bomb items', () => {
  const track = trackFor('coral');

  it('Tide surge grants turbo invincibility and spins out rivals on contact', () => {
    const grid = [{ name: 'A', buggy: 0, driver: 0, player: 'a' }, { name: 'B', buggy: 1, driver: 1, player: 'b' }];
    const race = new Race(track, grid, 3, { mode: 'duel', level: 'medium', map: 'coral' });
    race.phase = 'racing';
    race.clock = 10;
    const [a, b] = race.racers;
    a.vehicle.reset(track.poseAt(50, 0));
    b.vehicle.reset(track.poseAt(58, 0));
    a.vehicle.immuneLeft = b.vehicle.immuneLeft = 0;
    a.items = ['surge'];
    const pose = track.poseAt(50, 0);
    a.vehicle.velocity.set(pose.dx * 25, 0, pose.dz * 25);
    const events = [];
    for (let i = 0; i < Math.round(1.5 / DT); i++) {
      race.step(DT, new Map([['a', input({ throttle: 1, item: i === 0 })], ['b', input()]]));
      events.push(...race.events.splice(0));
    }
    expect(a.surge).toBeGreaterThan(2);
    expect(events.some((e) => e.type === 'hit' && e.racer === b.id && e.by === a.id && e.item === 'surge')).toBe(true);
  });

  it('Frost bomb blasts nearby rivals and can be hopped cleanly', () => {
    const grid = [{ name: 'A', buggy: 0, driver: 0, player: 'a' }, { name: 'B', buggy: 1, driver: 1, player: 'b' }];
    const race = new Race(track, grid, 3, { mode: 'duel', level: 'medium', map: 'coral' });
    race.phase = 'racing';
    race.clock = 10;
    const [a, b] = race.racers;
    a.vehicle.reset(track.poseAt(50, 0));
    b.vehicle.reset(track.poseAt(70, 0));
    a.vehicle.immuneLeft = b.vehicle.immuneLeft = 0;
    a.items = ['frost'];
    const events = [];
    for (let i = 0; i < Math.round(1.2 / DT); i++) {
      race.step(DT, new Map([['a', input({ item: i === 0 })], ['b', input()]]));
      events.push(...race.events.splice(0));
    }
    expect(events.some((e) => e.type === 'blast' && e.item === 'frost')).toBe(true);
    expect(events.some((e) => e.type === 'hit' && e.racer === b.id && e.item === 'frost')).toBe(true);
  });

  it('packs and decodes surge and frost items cleanly over the network protocol', () => {
    const race = new Race(track, [{ name: 'A', buggy: 0, driver: 0, player: 'a' }], 3);
    const [r] = race.racers;
    r.items = ['surge', 'frost', 'disc'];
    r.surge = 4.25;
    const buf = encodeSnap({ t: 'snap', n: 1, clock: 5, phase: 'racing', ack: 1, cars: [r.vehicle.save()], meta: [packMeta(r)], things: [], capsules: [] }, 0);
    const decoded = decode(buf);
    expect(decoded?.t).toBe('snap');
    if (decoded?.t === 'snap') {
      const target = { ...r, items: [], surge: 0 };
      applyMeta(target, decoded.meta[0]);
      expect(target.items).toEqual(['surge', 'frost', 'disc']);
      expect(target.surge).toBeCloseTo(4.25, 2);
    }
  });
});

describe('Time trial and ghost recording', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it('runs solo without capsules, records a ghost, computes split delta, and persists it', () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
    });

    const track = trackFor('coral');
    const race = new Race(track, fillGrid([{ name: 'Me', buggy: 0, driver: 0, player: 'me' }], 3, { mode: 'trial', level: 'medium', map: 'coral' }), 3, { mode: 'trial', level: 'medium', map: 'coral' });
    expect(race.racers).toHaveLength(1);
    expect(race.items.capsules.every((c) => c === Infinity)).toBe(true);

    race.phase = 'racing';
    race.clock = 0;
    const recorder = new GhostRecorder();
    const mine = race.racers[0];
    for (let i = 0; i < Math.round(4 / DT); i++) {
      race.step(DT, new Map([['me', input({ throttle: 1 })]]));
      recorder.step(race.clock, mine);
    }
    mine.time = 72.4;
    mine.bestLap = 23.8;
    const run = recorder.finish(mine);
    expect(saveGhost('coral', run)).toBe(true);

    const loaded = loadGhost('coral')!;
    expect(loaded.time).toBeCloseTo(72.4, 2);
    const pose = sampleGhost(loaded, 2.05)!;
    expect(pose).not.toBeNull();
    expect(pose.progress).toBeGreaterThan(0);

    // Reaching the same progress earlier gives a negative (ahead) split delta.
    const deltaAhead = ghostDelta(loaded, 1.5, pose.progress)!;
    expect(deltaAhead).toBeLessThan(-0.4);
    const deltaBehind = ghostDelta(loaded, 2.8, pose.progress)!;
    expect(deltaBehind).toBeGreaterThan(0.6);
  });
});
