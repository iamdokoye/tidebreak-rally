import { SMALL_PALM } from './breakables';
import { lerp, seeded } from '../core/math';
import type { Gap, Node, SectionStyle } from './ribbon';
import { gapAt, node, SIZE, smooth, type Layout, type Track } from './track';

const STYLES: Record<string, SectionStyle> = {
  beach: { surface: 'packed' },
  village: { surface: 'packed', cobbled: true, edge: ['stone', ''] },
  grove: { surface: 'packed' },
  tunnel: { surface: 'packed', walls: true, roof: 'arches' },
  boardwalk: { surface: 'metal', walls: true, pier: true },
  jump: { surface: 'metal', pier: true },
  landing: { surface: 'packed' },
  cave: { surface: 'wet', walls: true, roof: 'sealed' },
  gorge: { surface: 'packed', edge: ['cliff', 'cliff'] },
  climb: { surface: 'packed', edge: ['', 'cliff'] },
  summit: { surface: 'packed', edge: ['cliff', ''] },
  bridge: { surface: 'metal', walls: true, pier: true, floor: 3 },
  descent: { surface: 'packed', edge: ['cliff', ''] },
  planks: { surface: 'metal', pier: true },
  ridge: { surface: 'packed' },
  creek: { surface: 'wet' },
};

/** Out of the village, through the jungle and the arches, over the wreck, under the hill, then up around it and back across the gorge. */
const MAIN: Node[] = [
  node(-110, 236, 1.4, 6.2, 'beach'), node(-20, 238, 1.3, 6.2, 'beach'), node(24, 238, 1.4, 6, 'village'), node(80, 236, 1.7, 5.8, 'village'), node(168, 228, 2.4, 5.8, 'village'),
  node(222, 218, 3, 5.8, 'grove'), node(266, 197, 3.8, 5.6, 'grove'), node(290, 163, 4.2, 5.4, 'grove'), node(253, 121, 5.5, 5.4, 'grove'), node(216, 78, 6, 5.4, 'grove'), node(253, 34, 5, 5.4, 'grove'), node(290, -8, 5.5, 5.6, 'grove'),
  node(306, -52, 7, 5.6, 'tunnel'), node(308, -100, 8, 5.4, 'tunnel'), node(286, -150, 8, 5.4, 'tunnel'), node(240, -186, 6.5, 5.2, 'tunnel'),
  node(176, -205, 4.2, 4.8, 'boardwalk'), node(90, -209, 3.6, 4.8, 'boardwalk'), node(14, -199, 4, 5.2, 'boardwalk'),
  node(-44, -186, 4.6, 6.6, 'jump'), node(-128, -164, 3.4, 7.4, 'landing'),
  node(-184, -148, 2, 6, 'cave'), node(-240, -120, 0.4, 5.4, 'cave'), node(-278, -72, -0.2, 5.4, 'cave'), node(-288, -20, 0.3, 5.6, 'cave'),
  node(-284, 26, 2, 5.4, 'gorge'), node(-272, 74, 5, 5.4, 'gorge'), node(-246, 116, 9, 5.6, 'climb'), node(-198, 142, 14, 5.6, 'climb'), node(-140, 144, 19, 5.6, 'climb'),
  node(-96, 128, 23, 6, 'summit'), node(-78, 96, 25.5, 6.4, 'summit'), node(-88, 60, 25, 6, 'summit'), node(-122, 40, 23, 5.4, 'summit'), node(-172, 32, 20.5, 5, 'summit'),
  node(-226, 30, 18, 4.8, 'bridge'), node(-284, 34, 16.6, 4.8, 'bridge'), node(-330, 50, 15.2, 5, 'descent'),
  node(-358, 88, 12, 5.4, 'descent'), node(-366, 134, 7.5, 5.4, 'descent'), node(-364, 180, 3.6, 5.8, 'descent'),
  node(-344, 220, 1.9, 6.4, 'beach'), node(-304, 242, 1.4, 6.4, 'beach'), node(-240, 243, 1.4, 6.2, 'beach'), node(-180, 237, 1.4, 6.2, 'beach'),
];

const MAIN_GAPS: Gap[] = [gapAt(-72, -179, 32, 4, 32)];

const SHORTCUTS: Layout['shortcuts'] = [
  {
    // Straight along the creek bed instead of round the jungle's first bend, while the tide is out.
    name: 'Low Tide Creek',
    nodes: [node(204, 222, 0, 4.2, 'creek'), node(220, 197, 1.7, 4.8, 'creek'), node(214, 160, 1.1, 4.8, 'creek'), node(210, 122, 1.9, 4.8, 'creek'), node(217, 76, 0, 5, 'creek')],
    gaps: [],
  },
  {
    // Bare planks over the inlet, skipping a whole S-bend. No rails, and a missing section.
    name: 'Broken Pier',
    nodes: [node(287, 176, 0, 3.6, 'planks'), node(299, 140, 4.6, 3.4, 'planks'), node(304, 105, 4.8, 3.2, 'planks'), node(304, 62, 4.8, 4.4, 'planks'), node(301, 24, 5, 4.2, 'planks'), node(292, -10, 0, 3.6, 'planks')],
    gaps: [gapAt(304, 92, 13, 1.6, 15)],
  },
  {
    // Straight up the hill inside the big climb, narrow, and across the blowhole.
    name: 'Blowhole Leap',
    nodes: [node(-268, 82, 0, 4.4, 'ridge'), node(-228, 95, 11, 4, 'ridge'), node(-184, 102, 17, 3.8, 'ridge'), node(-140, 104, 21.5, 3.8, 'ridge'), node(-108, 101, 24.5, 4.2, 'ridge'), node(-79, 87, 0, 4.6, 'ridge')],
    gaps: [gapAt(-172, 103, 14, 1.9, 15)],
  },
];

const bounds = { minX: -670, maxX: 640, minZ: -500, maxZ: 530, cell: 5 };

/** Gentle repeatable hills from a few rotated waves. */
const hills = (x: number, z: number) =>
  Math.sin(x * 0.021 + Math.sin(z * 0.017) * 1.7) * 0.5 + Math.sin(z * 0.034 - x * 0.012 + 1.3) * 0.32 + Math.sin(x * 0.071 + z * 0.058) * 0.18;

/** The jungle, the village, and everything lying about beside the road. */
function dress(track: Track) {
  const random = seeded(2106);
  const m = track.main;
  /** A point `beyond` metres past the edge of the road, and the way something there faces to look at it. */
  const beside = (i: number, side: number, beyond: number) => {
    const v = side * (m.half[i] + beyond);
    return { x: m.x[i] - m.dz[i] * v, z: m.z[i] + m.dx[i] * v, turn: Math.atan2(-m.dx[i], -m.dz[i]) + (side > 0 ? -Math.PI / 2 : Math.PI / 2) };
  };
  const at = (x: number, z: number) => Math.round(track.find(x, z) / m.step);
  const risen = (i: number, side: number) => m.rise[side > 0 ? 1 : 0][i] > 0;

  // ---- Village: a terrace of houses above a stone wall on one side, houses and sea views on the other.
  const house = (i: number, side: number, beyond: number, lift: number, scale: number) => {
    const p = beside(i, side, beyond + 4 * scale);
    if (!track.clearOfThings(p.x, p.z, 4.4 * scale) || !track.clearOfRoads(p.x, p.z, beyond)) return false;
    const y = m.y[i] + lift;
    (track.stands[`house${Math.floor(random() * 3)}`] ??= []).push({ x: p.x, y, z: p.z, scale, turn: p.turn });
    track.obstacles.push({ x: p.x, z: p.z, radius: 6 * scale, top: y + 9 * scale, box: { x: 4.4 * scale, z: 4 * scale, cos: Math.cos(p.turn), sin: Math.sin(p.turn) } });
    return true;
  };
  const from = m.section.indexOf('village');
  const to = m.section.lastIndexOf('village');
  for (let i = from + 3; i < to - 4; i++) if (house(i, -1, 2.6 + random() * 0.8, 2.3, 1 + random() * 0.2)) i += 3;
  for (let i = from + 5; i < to - 8; i++) if (random() < 0.45 && house(i, 1, 2.2 + random(), -0.1, 0.95 + random() * 0.15)) i += 3;
  for (let i = from; i < to; i += 13) for (const side of [-1, 1]) house(i, side, 15 + random() * 5, side < 0 ? 2.4 : 0, 1.1 + random() * 0.3);
  /** Small things standing at the roadside. */
  const small = (kind: string, i: number, side: number, beyond: number, solid: number, scale = 1, tall = 1.3) => {
    const p = beside(m.wrap(i), side, beyond);
    if (track.beyondRoads(p.x, p.z) < beyond * 0.6 || !track.clearOfThings(p.x, p.z, solid + 0.1)) return;
    const y = track.heightAt(p.x, p.z);
    if (y > 0.25) track.stand(kind, p.x, p.z, { y, scale, turn: p.turn + (random() - 0.5) * 0.8, solid, tall });
  };
  for (let i = from + 2; i < to; i += 5) {
    const kind = ['barrel', 'pots', 'barrel', 'nets'][Math.floor(random() * 4)];
    small(kind, i, 1, 1.3 + random() * 0.8, 0.55, 0.9 + random() * 0.3);
    if (random() < 0.6) small('barrel', i + 1, 1, 1.4 + random(), 0.55, 0.9 + random() * 0.3);
  }
  // Barrels stacked where the road changes, parasols and boats on the beaches, and people at the start.
  for (let i = 0; i < m.count; i += 3) {
    if (m.walls[i] || m.pier[i] || m.gap[i]) continue;
    for (const side of [-1, 1]) {
      if (risen(i, side)) continue;
      const beach = m.section[i] === 'beach';
      if (beach && random() < 0.12) small('parasol', i, side, 5 + random() * 8, 0.25, 0.95 + random() * 0.25, 2.4);
      if (beach && random() < 0.05) small('boat', i, side, 6 + random() * 9, 1.3, 1, 1);
      if (m.section[i] !== 'village' && random() < 0.07) for (const k of [0, 1, 2]) small('barrel', i + (k >> 1), side, 1.6 + (k % 2) * 1.2, 0.55, 0.9 + random() * 0.25);
    }
  }
  for (let i = -34; i < 20; i++) {
    for (const row of [0, 1]) if (random() < 0.7) small(`fan${Math.floor(random() * 3)}`, i, -1, 3.4 + row * 1.3 + random() * 0.4, 0.3, 0.9 + random() * 0.2, 1.8);
  }

  // ---- Jungle: broad leaves right up to the road, palms leaning over them.
  const palm = (x: number, z: number, room: number) => {
    const y = track.terrain(x, z);
    if (y < 0.6 || !track.clearOfRoads(x, z, room) || !track.clearOfThings(x, z, 2.6)) return;
    // About half are young ones that snap; the rest are plainly bigger, and solid.
    const age = random();
    const place = { x, y, z, scale: age < 0.5 ? 0.5 + age * 0.5 : 1.05 + (age - 0.5) * 0.9, turn: random() * 6.28 };
    track.palms.push(place);
    if (place.scale < SMALL_PALM) track.breakable('palm', place, 0.4, 5 * place.scale);
    else track.obstacles.push({ x, z, radius: 0.5, top: y + 8 });
  };
  const jungle = (i: number) => m.section[i] === 'grove' || m.section[i] === 'summit' || m.section[i] === 'climb';
  for (let i = 0; i < m.count; i++) {
    if (m.walls[i] || m.pier[i] || m.section[i] === 'village') continue;
    const thick = m.section[i] === 'grove';
    for (let k = 0; k < (thick ? 4 : random() < 0.3 ? 1 : 0); k++) {
      const side = random() < 0.5 ? -1 : 1;
      const p = beside(i, side, (risen(i, side) ? 14 : thick ? 2.6 : 4) + random() * (thick ? 18 : 26));
      palm(p.x, p.z, 2.4);
    }
    for (let k = 0; k < (thick ? 5 : jungle(i) ? 2 : random() < 0.25 ? 1 : 0); k++) {
      const side = random() < 0.5 ? -1 : 1;
      const p = beside(i, side, (risen(i, side) ? 9 : 1.5) + random() ** 1.5 * (thick ? 15 : 11));
      const y = track.terrain(p.x, p.z);
      if (y > 0.9 && track.beyondRoads(p.x, p.z) > 1.3) track.stand(random() < 0.6 ? 'bush' : 'fern', p.x, p.z, { y: track.heightAt(p.x, p.z) - 0.1, scale: 0.8 + random() * 0.9, turn: random() * 6.28 });
    }
  }
  const scatter = (count: number, add: (x: number, z: number) => boolean) => {
    for (let placed = 0, tries = 0; placed < count && tries < count * 40; tries++) {
      if (add(lerp(bounds.minX, bounds.maxX, random()), lerp(bounds.minZ, bounds.maxZ, random()))) placed++;
    }
  };
  scatter(140, (x, z) => (palm(x, z, 8), track.terrain(x, z) > 0.6));
  scatter(170, (x, z) => {
    const y = track.terrain(x, z);
    const scale = 1.2 + random() ** 2 * 5;
    if (y < -1.5 || !track.clearOfRoads(x, z, 3 + scale) || !track.clearOfThings(x, z, scale + 1)) return false;
    track.rocks.push({ x, y, z, scale, turn: random() * 6.28 });
    track.obstacles.push({ x, z, radius: scale * 0.95, top: y + scale * 0.85 });
    return true;
  });
  for (const [x, z, side] of [[-300, 243, 1], [-240, 243, -1], [-200, 239, 1], [-80, 237, 1], [-128, -164, 1], [278, 185, 1]]) {
    const i = at(x, z);
    const p = beside(i, side, 9);
    const y = track.terrain(p.x, p.z);
    if (y < -1 || !track.clearOfThings(p.x, p.z, 5)) continue;
    track.huts.push({ x: p.x, y, z: p.z, scale: 1, turn: p.turn });
    track.obstacles.push({ x: p.x, z: p.z, radius: 3.4, top: y + 6 });
  }
  // Reeds, boats and boulders along the creek, and scrub up the hill.
  for (const { ribbon } of track.shortcuts) {
    for (let i = 5; i < ribbon.count - 5; i++) {
      if (ribbon.pier[i]) continue;
      const creek = ribbon.section[i] === 'creek';
      for (const side of [-1, 1]) {
        const spot = (beyond: number) => {
          const v = side * (ribbon.half[i] + beyond);
          return { x: ribbon.x[i] - ribbon.dz[i] * v, z: ribbon.z[i] + ribbon.dx[i] * v };
        };
        for (let k = 0; k < (creek ? 3 : 1); k++) {
          const p = spot(1.2 + random() ** 1.4 * 9);
          if (track.beyondRoads(p.x, p.z) > 0.9) track.stand(random() < (creek ? 0.65 : 0.3) ? 'fern' : 'bush', p.x, p.z, { y: track.heightAt(p.x, p.z) - 0.1, scale: 0.8 + random() * 0.8, turn: random() * 6.28 });
        }
        const p = spot(4 + random() * 3);
        if (random() < 0.12 && track.beyondRoads(p.x, p.z) > 3.6 && track.clearOfThings(p.x, p.z, 1.6)) {
          if (creek && random() < 0.4) track.stand('boat', p.x, p.z, { turn: random() * 6.28, solid: 1.3, tall: 1 });
          else {
            const scale = 1 + random() * 1.3;
            const y = track.heightAt(p.x, p.z);
            track.rocks.push({ x: p.x, y, z: p.z, scale, turn: random() * 6.28 });
            track.obstacles.push({ x: p.x, z: p.z, radius: scale * 0.95, top: y + scale * 0.85 });
          }
        }
        const q = spot(4 + random() * 10);
        if (creek && random() < 0.3) palm(q.x, q.z, 2.4);
      }
    }
  }
  // Loose crates mark the risky lines' entrances.
  for (const cut of track.shortcuts) {
    const i = Math.round(cut.fromS / m.step);
    for (const side of [-1, 1]) {
      const p = beside(m.wrap(i - 9), side, 2.2);
      if (risen(m.wrap(i - 9), side) || !track.clearOfThings(p.x, p.z, 1.4) || track.beyondRoads(p.x, p.z) < 1.5) continue;
      const y = track.heightAt(p.x, p.z);
      const place = { x: p.x, y, z: p.z, scale: 1.3, turn: random() * 1.5 };
      track.crates.push(place);
      track.breakable('crate', place, 0.8, 1.4);
    }
  }

  // Giant crabs go back and forth between the dunes and the sea.
  for (const [x, z, period, phase] of [[-316, 238, 9, 0], [-262, 244, 7.5, 2], [-150, -157, 8, 1]]) {
    track.movers.push({ kind: 'crab', s: track.find(x, z), reach: 10, period, phase, radius: 1.35, height: 1.5 });
  }
}

export const coralRun: Layout = {
  id: 'coral',
  bounds,
  styles: STYLES,
  nodes: MAIN,
  gaps: MAIN_GAPS,
  shortcuts: SHORTCUTS,
  tides: [{ shortcut: 0, period: 64, first: 22 }],
  land: (x, z, natural, beyond, inside) =>
    inside
      ? natural + hills(x, z) * 3 * smooth(4, 40, beyond) + smooth(10, 70, beyond) * 2
      : natural + hills(x, z) * smooth(8, 30, beyond) - Math.max(0, beyond - 13) * 0.21,
  // Where speed matters: off the line, into the jump, out of the cave, off the bridge and on the sprint.
  pads: (track) => {
    const jump = track.main.gaps[0].from * track.main.step;
    return [[150 * SIZE, 0], [jump - 56, -2.6], [jump - 56, 2.6], [track.find(-285, 10), 0], [track.find(-344, 66), -1.5], [track.find(-215, 241), 2]];
  },
  capsules: [[60, 237], [236, 56], [310, -116], [100, -209], [-205, -139], [-172, 145], [-180, 32], [-285, 243]],
  dress,
};
