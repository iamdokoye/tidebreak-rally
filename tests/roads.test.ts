import { expect, it } from 'vitest';
import { MAPS, trackFor, type MapId } from '../src/track/maps';
import { streets } from '../src/track/track';

it.each(Object.keys(MAPS) as MapId[])('%s: no road doubles back on itself', (id) => {
  for (const r of trackFor(id).ribbons) {
    let sharpest = 1;
    for (let i = r.closed ? 0 : 1; i < r.count; i++) {
      const j = r.wrap(i - 1);
      sharpest = Math.min(sharpest, r.dx[i] * r.dx[j] + r.dz[i] * r.dz[j]);
    }
    expect(sharpest).toBeGreaterThan(0.95);
  }
});

it.each(['city', 'ember', 'coral', 'frost'] as const)('%s: no shortcut has to cross a rail', (id) => {
  const { main: m, shortcuts } = trackFor(id);
  for (const { name, ribbon: r } of shortcuts) {
    for (let i = 0; i < r.count; i++) {
      for (const v of [-r.half[i], 0, r.half[i]]) {
        const at = m.project(r.x[i] - r.dz[i] * v, r.z[i] + r.dx[i] * v, m.nearest(r.x[i], r.z[i]), { f: 0, v: 0, half: 0 });
        if (Math.abs(at.v) < at.half + 0.8 && Math.abs(at.v) > at.half - 0.8) expect(m.walls[m.wrap(Math.round(at.f))], name).toBe(0);
      }
    }
  }
});

it('Emberfall: climbs four hairpins, leaps the crater, and has a longer way round it', () => {
  const { main: m, shortcuts, layout } = trackFor('ember');
  expect(m.gaps).toHaveLength(1);
  expect((m.gaps[0].to - m.gaps[0].from) * m.step).toBeGreaterThan(50);
  let hairpins = 0;
  for (let i = 0; i < m.count; i++) {
    let turned = 0;
    for (; i < m.count && Math.abs(m.curvature[i]) > 1 / 60; i++) turned += Math.abs(m.curvature[i]) * m.step;
    if (turned > 2.6) hairpins++;
  }
  expect(hairpins).toBe(4);
  const round = shortcuts[layout.shortcuts.findIndex((c) => c.detour)];
  const lip = m.gaps[0].from * m.step;
  expect(round.fromS).toBeLessThan(lip);
  expect(round.toS).toBeGreaterThan(m.gaps[0].to * m.step);
  expect(round.ribbon.length).toBeGreaterThan(round.toS - round.fromS);
});

it('Coral Run: a cliff hairpin, a jungle of sharp bends both ways, and a long flat dash through the surf', () => {
  const { main: m } = trackFor('coral');
  /** The sharp bends of a section: how far each turns, and which way. */
  const bends = (section: string) => {
    const found: number[] = [];
    for (let i = m.section.indexOf(section); m.section[i] === section; i++) {
      let turned = 0;
      for (; m.section[i] === section && Math.abs(m.curvature[i]) > 1 / 45; i++) turned += m.curvature[i] * m.step;
      if (Math.abs(turned) > 0.6) found.push(turned);
    }
    return found;
  };
  // Both halves of the hairpin turn the same way, with hardly any road between them.
  expect(Math.abs(bends('point').reduce((a, b) => a + b, 0))).toBeGreaterThan(2.6);
  const jungle = bends('grove');
  expect(jungle.length).toBeGreaterThanOrEqual(3);
  for (let k = 1; k < 3; k++) expect(Math.sign(jungle[k])).toBe(-Math.sign(jungle[k - 1]));
  const surf = Array.from({ length: m.count }, (_, i) => i).filter((i) => m.section[i] === 'surf');
  expect(surf.length * m.step).toBeGreaterThan(180);
  for (const i of surf) {
    expect(m.surface[i]).toBe('wet');
    expect(m.y[i]).toBeLessThan(2.2);
  }
});

it('refuses street corners with no room between them', () => {
  const square = (turn: number) => streets([[0, 0, 0, 5, 'a', turn], [50, 0, 0, 5, 'a', turn], [50, 50, 0, 5, 'a', turn], [0, 50, 0, 5, 'a', turn]]);
  expect(() => square(24)).not.toThrow();
  expect(() => square(30)).toThrow('No room');
});
