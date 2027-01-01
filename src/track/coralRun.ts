import { SMALL_PALM } from './breakables';
import { lerp, seeded } from '../core/math';
import type { Gap, Node, SectionStyle } from './ribbon';
import { gapAt, hopAt, node, SIZE, smooth, streets, type Layout, type Track } from './track';

const STYLES: Record<string, SectionStyle> = {
  beach: { surface: 'packed' },
  village: { surface: 'packed', cobbled: true, edge: ['', 'stone'] },
  climb: { surface: 'packed', edge: ['', 'cliff'] },
  tunnel: { surface: 'packed', walls: true, roof: 'arches' },
  // The hairpin at the top of the sea cliffs, with a wall round the outside.
  point: { surface: 'packed', edge: ['stone', ''] },
  summit: { surface: 'packed' },
  // Walled on both sides, as the gorge road runs right below.
  crest: { surface: 'packed', edge: ['stone', 'stone'] },
  bridge: { surface: 'metal', walls: true, pier: true, floor: 3 },
  grove: { surface: 'packed' },
  surf: { surface: 'wet' },
  jump: { surface: 'metal', pier: true },
  landing: { surface: 'packed' },
  boardwalk: { surface: 'metal', walls: true, pier: true },
  cave: { surface: 'wet', walls: true, roof: 'sealed' },
  gorge: { surface: 'packed', edge: ['cliff', 'cliff'] },
  planks: { surface: 'metal', pier: true, floor: 12 },
  ridge: { surface: 'packed' },
  creek: { surface: 'wet' },
};

/**
 * Through the village, up the sea cliffs and round the hairpin at the top. Over the hill and the high bridge, down through the jungle, flat
 * out along the surf and over the wreck. Back across the lagoon, through the cave, and out of the gorge under its own bridge.
 */
const MAIN: Node[] = streets([
  [40, 212, 1.4, 6.4, 'beach'], [-36, 212, 1.4, 6, 'village'],
  [-196, 212, 2.6, 6, 'village', 32], [-216, 190, 3.4, 5.8, 'climb'], [-262, 148, 7, 5.6, 'climb', 34], [-265, 126, 9, 5.6, 'tunnel'],
  [-270, 78, 13, 5.8, 'point'], [-272, 42, 15, 6.4, 'point', 19], [-232, 42, 16.6, 6.4, 'point', 19], [-232, 76, 18.4, 5.8, 'summit'],
  [-232, 114, 21, 6, 'summit', 20], [-150, 112, 24.4, 6, 'summit', 26], [-96, 40, 26, 6, 'summit', 24], [-36, 100, 25.2, 5.8, 'summit', 25], [3.6, 76, 24.4, 5.6, 'crest'], [30, 60, 24, 5.6, 'crest', 34],
  [66, 60, 22.6, 4.9, 'bridge'], [184, 60, 21, 4.9, 'bridge'], [204, 60, 20.4, 5.6, 'grove'],
  [222, 60, 19.6, 5.8, 'grove', 26], [288, 8, 15.6, 5.8, 'grove', 23], [220, -50, 10.4, 5.8, 'grove', 23], [284, -108, 5.4, 5.8, 'grove', 23], [208, -212, 2, 6, 'grove', 30],
  [176, -212, 0.7, 6.6, 'surf'], [20, -212, 0.6, 6.6, 'surf'], [-6, -212, 1.6, 6.4, 'jump'], [-64, -212, 2.6, 7.6, 'landing'],
  [-154, -212, 2.2, 6.8, 'landing', 27], [-154, -112, 3, 6, 'landing', 24], [-104, -112, 3.6, 5.2, 'boardwalk'], [34, -112, 3.2, 5.2, 'boardwalk'],
  [52, -112, 2.4, 5.6, 'cave'], [124, -112, 0.4, 5.6, 'cave', 34], [124, -24, 0.4, 5.6, 'cave'], [124, -10, 1.2, 5.6, 'gorge'], [124, 60, 3.2, 5.6, 'gorge'],
  [124, 146, 2.4, 6, 'beach'], [124, 212, 1.4, 6.4, 'beach', 40],
]);

const MAIN_GAPS: Gap[] = [gapAt(-38, -212, 28, 3.6, 30), hopAt(-190, 113.2, 1.6)];

const SHORTCUTS: Layout['shortcuts'] = [
  {
    // Straight on down the creek bed to the sea instead of round the jungle's last bends, while the tide is out.
    name: 'Low Tide Creek',
    nodes: [node(234, -38, 0, 5, 'creek'), node(216, -66, 8, 5.4, 'creek'), node(203, -95, 4, 5.6, 'creek'), node(192, -125, 1.4, 5.6, 'creek'), node(181, -155, 1.1, 5.6, 'creek'), node(166, -185, 1, 5.4, 'creek'), node(142, -210, 0, 5, 'creek')],
    pads: [60, 130, 200],
    gaps: [],
  },
  {
    // Bare planks through the treetops, past the jungle's first bend. No rails, and a missing section.
    name: 'Treetop Planks',
    nodes: [node(210, 60, 0, 5, 'planks'), node(227, 54.5, 19, 5, 'planks'), node(237, 42, 17.9, 5, 'planks'), node(240.5, 24, 16.8, 5, 'planks'), node(239, 3, 15, 5.2, 'planks'), node(236, -18, 12.8, 5.4, 'planks'), node(233, -34, 11.6, 5.4, 'planks'), node(229, -50, 0, 5.4, 'planks')],
    pads: [34, 110],
    gaps: [gapAt(240, 13, 12, 1.3, 14)],
  },
  {
    // Straight on along the ridge where the road dips away at the summit, and across the blowhole.
    name: 'Blowhole Leap',
    nodes: [node(-166, 112, 0, 5, 'ridge'), node(-140, 110, 24.8, 5, 'ridge'), node(-112, 105, 25.8, 5, 'ridge'), node(-82, 100, 25.9, 5, 'ridge'), node(-56, 97, 25.6, 5, 'ridge'), node(-34, 93, 0, 5, 'ridge')],
    pads: [30, 145],
    gaps: [gapAt(-102, 103, 12, 1.5, 13)],
  },
];

/** Salt water behind the beach, under the boardwalk. */
const LAGOON = { x: -40, z: -160, long: 82, wide: 36 };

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
  for (let i = from + 3; i < to - 4; i++) if (house(i, 1, 2.6 + random() * 0.8, 2.3, 1 + random() * 0.2)) i += 3;
  for (let i = from + 5; i < to - 8; i++) if (random() < 0.45 && house(i, -1, 2.2 + random(), -0.1, 0.95 + random() * 0.15)) i += 3;
  for (let i = from; i < to; i += 13) for (const side of [-1, 1]) house(i, side, 15 + random() * 5, side > 0 ? 2.4 : 0, 1.1 + random() * 0.3);
  /** Small things standing at the roadside. */
  const small = (kind: string, i: number, side: number, beyond: number, solid: number, scale = 1, tall = 1.3) => {
    const p = beside(m.wrap(i), side, beyond);
    if (track.beyondRoads(p.x, p.z) < beyond * 0.6 || !track.clearOfThings(p.x, p.z, solid + 0.1)) return;
    const y = track.heightAt(p.x, p.z);
    if (y > 0.25) track.stand(kind, p.x, p.z, { y, scale, turn: p.turn + (random() - 0.5) * 0.8, solid, tall });
  };
  for (let i = from + 2; i < to; i += 5) {
    const kind = ['barrel', 'pots', 'barrel', 'nets'][Math.floor(random() * 4)];
    small(kind, i, -1, 1.3 + random() * 0.8, 0.55, 0.9 + random() * 0.3);
    if (random() < 0.6) small('barrel', i + 1, -1, 1.4 + random(), 0.55, 0.9 + random() * 0.3);
  }
  // Barrels stacked where the road changes, parasols and boats on the beaches, and people at the start.
  for (let i = 0; i < m.count; i += 3) {
    if (m.walls[i] || m.pier[i] || m.gap[i]) continue;
    for (const side of [-1, 1]) {
      if (risen(i, side)) continue;
      const beach = m.section[i] === 'beach' || m.section[i] === 'surf' || m.section[i] === 'landing';
      if (beach && random() < 0.12) small('parasol', i, side, 5 + random() * 8, 0.25, 0.95 + random() * 0.25, 2.4);
      if (beach && random() < 0.05) small('boat', i, side, 6 + random() * 9, 1.3, 1, 1);
      if (m.section[i] !== 'village' && random() < 0.07) for (const k of [0, 1, 2]) small('barrel', i + (k >> 1), side, 1.6 + (k % 2) * 1.2, 0.55, 0.9 + random() * 0.25);
    }
  }
  for (let i = -34; i < 20; i++) {
    for (const row of [0, 1]) if (random() < 0.7) small(`fan${Math.floor(random() * 3)}`, i, 1, 3.4 + row * 1.3 + random() * 0.4, 0.3, 0.9 + random() * 0.2, 1.8);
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
    else track.tough('trunk', place, 0.5, y + 8);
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
    const place = { x, y, z, scale, turn: random() * 6.28 };
    track.rocks.push(place);
    track.tough('rock', place, scale * 0.95, y + scale * 0.85);
    return true;
  });
  for (const [x, z, side] of [[124, 160, -1], [70, 212, -1], [0, 212, -1], [180, -212, -1], [-100, -212, 1], [-154, -160, 1]]) {
    const i = at(x, z);
    const p = beside(i, side, 9);
    const y = track.terrain(p.x, p.z);
    if (y < -1 || !track.clearOfThings(p.x, p.z, 5)) continue;
    const place = { x: p.x, y, z: p.z, scale: 1, turn: p.turn };
    track.huts.push(place);
    track.tough('hut', place, 3.4, y + 6);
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
            const place = { x: p.x, y, z: p.z, scale, turn: random() * 6.28 };
            track.rocks.push(place);
            track.tough('rock', place, scale * 0.95, y + scale * 0.85);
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
  for (const [x, z, period, phase] of [[124, 164, 9, 0], [82, -212, 7.5, 2], [-154, -162, 8, 1]]) {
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
  land: (x, z, natural, beyond, inside) => {
    // The sea comes right up to the road along the surf.
    const shore = z < -205 * SIZE && x > -20 * SIZE ? 3 : 13;
    const h = inside
      ? natural + hills(x, z) * 3 * smooth(4, 40, beyond) + smooth(10, 70, beyond) * 2
      : natural + hills(x, z) * smooth(8, 30, beyond) - Math.max(0, beyond - shore) * 0.21;
    return lerp(-3.2, h, smooth(0.72, 1.12, Math.hypot((x / SIZE - LAGOON.x) / LAGOON.long, (z / SIZE - LAGOON.z) / LAGOON.wide)));
  },
  // Where speed matters: off the line, out of the hairpin, onto the bridge, between the jungle's bends, into the surf, up to the wreck and out of the gorge.
  pads: (track) => [[150, 0], [track.find(-232, 68), 0], [track.find(70, 60), 0], [track.find(252, -23), 0], [track.find(168, -212), -2.4], [track.find(60, -212), 2.6], [track.find(-94, -112), 0], [track.find(124, 120), 0]],
  capsules: [[-90, 212], [-232, 90], [-66, 70], [150, 60], [256, -24], [100, -212], [-30, -112], [124, 30]],
  dress,
};
