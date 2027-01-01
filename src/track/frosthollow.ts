import { lerp, seeded } from '../core/math';
import type { Node, SectionStyle } from './ribbon';
import { gapAt, hopAt, node, SIZE, smooth, streets, type Layout, type Track } from './track';

const STYLES: Record<string, SectionStyle> = {
  village: { surface: 'packed', cobbled: true, edge: ['', 'stone'] },
  forest: { surface: 'packed' },
  piste: { surface: 'packed' },
  lake: { surface: 'ice' },
  glacier: { surface: 'ice', walls: true, roof: 'sealed' },
  shelf: { surface: 'packed', edge: ['cliff', ''] },
  hairpin: { surface: 'packed' },
  // The first hairpin of the climb, with a wall round the outside.
  switchback: { surface: 'packed', edge: ['stone', ''] },
  pass: { surface: 'packed', edge: ['', 'cliff'] },
  crack: { surface: 'packed' },
  timber: { surface: 'packed' },
};

/** Off the mountain top, down the tight bends of the forest, over the bumps of the ski run, one long slide round the frozen lake, through the glacier and up three hairpins. */
const MAIN: Node[] = streets([
  [-50, -238, 46, 6.2, 'village'], [30, -241, 46, 6.2, 'village'], [104, -238, 45.6, 6.2, 'village'],
  [176, -226, 44, 6, 'forest'], [234, -215, 42, 5.8, 'forest', 22], [186, -150, 38.8, 5.8, 'forest', 22], [243, -92, 35.6, 5.8, 'forest', 22],
  [128, -54, 30.4, 5.7, 'forest', 24], [134, 28, 25.4, 5.8, 'forest', 24], [240, 44, 20.6, 6, 'forest', 24], [262, 148, 15.4, 6.2, 'forest', 28],
  [214, 184, 12.6, 6.4, 'piste'], [146, 200, 9, 6.6, 'piste'], [78, 210, 5.4, 6.6, 'piste'], [10, 216, 2.8, 6.8, 'piste'],
  [-52, 222, 1.8, 7, 'lake'], [-122, 226, 1.6, 7.4, 'lake'], [-190, 216, 1.6, 7.6, 'lake'], [-250, 188, 1.6, 7.6, 'lake'], [-290, 140, 1.6, 7.4, 'lake'], [-306, 84, 2, 6.8, 'lake'],
  [-306, 28, 4, 5.8, 'glacier'], [-306, -20, 6.4, 5.6, 'glacier'], [-306, -44, 9, 5.8, 'switchback'],
  [-306, -80, 11.6, 6.4, 'switchback', 19], [-266, -80, 14, 6.4, 'switchback', 19], [-266, -36, 16.8, 5.8, 'switchback', 20],
  [-216, -39, 18.6, 5.6, 'shelf'], [-140, -44, 22, 5.6, 'shelf'], [-72, -58, 25.4, 5.8, 'shelf'],
  [-26, -82, 28.6, 6.2, 'hairpin'], [-34, -126, 32, 6.4, 'hairpin'],
  [-86, -146, 35.4, 5.8, 'pass'], [-148, -148, 39, 5.8, 'pass'], [-206, -154, 42, 6, 'pass'],
  [-236, -188, 44.2, 6.4, 'hairpin'], [-200, -222, 45.6, 6.2, 'hairpin'], [-130, -234, 46, 6.2, 'village'],
]);

/** The ridge of ice between the two ends of the slide, split by the crevasse. */
const RIDGE = { from: { x: -124, z: 203 }, to: { x: -280, z: 88 }, height: 17 };

const bounds = { minX: -620, maxX: 600, minZ: -520, maxZ: 540, cell: 5 };
const peaks = (x: number, z: number) =>
  Math.sin(x * 0.02 + Math.sin(z * 0.017) * 1.4) * 0.55 + Math.sin(z * 0.031 - x * 0.014 + 0.8) * 0.3 + Math.sin(x * 0.075 + z * 0.062) * 0.15;

function dress(track: Track) {
  const random = seeded(4117);
  const m = track.main;
  const beside = (i: number, side: number, beyond: number) => {
    const k = m.wrap(i);
    const v = side * (m.half[k] + beyond);
    return { x: m.x[k] - m.dz[k] * v, z: m.z[k] + m.dx[k] * v, turn: Math.atan2(-m.dx[k], -m.dz[k]) + (side > 0 ? -Math.PI / 2 : Math.PI / 2) };
  };
  const at = (x: number, z: number) => Math.round(track.find(x, z) / m.step);
  const risen = (i: number, side: number) => m.rise[side > 0 ? 1 : 0][m.wrap(i)] > 0;

  // ---- Ski village timber chalets beside the cobbled start street.
  const chalet = (i: number, side: number, beyond: number, lift: number, scale: number) => {
    const p = beside(i, side, beyond + 4 * scale);
    if (!track.clearOfThings(p.x, p.z, 4.8 * scale) || !track.clearOfRoads(p.x, p.z, beyond)) return false;
    const y = m.y[m.wrap(i)] + lift;
    (track.stands[`chalet${Math.floor(random() * 2)}`] ??= []).push({ x: p.x, y, z: p.z, scale, turn: p.turn + Math.PI });
    track.obstacles.push({ x: p.x, z: p.z, radius: 6 * scale, top: y + 8 * scale, box: { x: 4.5 * scale, z: 4 * scale, cos: Math.cos(p.turn), sin: Math.sin(p.turn) } });
    return true;
  };
  for (let i = 4; i < m.count; i++) {
    if (m.section[i] !== 'village') continue;
    if (chalet(i, 1, 2.8 + random() * 0.8, 2.2, 1 + random() * 0.14)) i += 5;
  }
  for (let i = 6; i < m.count; i++) {
    if (m.section[i] !== 'village') continue;
    if (random() < 0.55 && chalet(i, -1, 2.6 + random(), -0.1, 0.95 + random() * 0.15)) i += 5;
  }

  const small = (kind: string, i: number, side: number, beyond: number, solid: number, scale = 1, tall = 1.4) => {
    const p = beside(i, side, beyond);
    if (risen(i, side) || track.beyondRoads(p.x, p.z) < beyond * 0.6 || !track.clearOfThings(p.x, p.z, solid + 0.1)) return;
    const y = track.heightAt(p.x, p.z);
    if (y > 0.3) track.stand(kind, p.x, p.z, { y, scale, turn: p.turn + (random() - 0.5) * 0.7, solid, tall });
  };
  // Spectators cheering at the ski village start line.
  for (let i = -30; i < 20; i++) for (const row of [0, 1]) if (random() < 0.7) small(`fan${Math.floor(random() * 3)}`, i, 1, 3.4 + row * 1.3 + random() * 0.4, 0.3, 0.9 + random() * 0.2, 1.8);

  // Roadside barrels, crates, and icy crystal clusters.
  for (let i = 0; i < m.count; i += 4) {
    if (m.walls[i] || m.pier[i] || m.gap[i]) continue;
    for (const side of [-1, 1]) {
      if (m.section[i] === 'lake' && random() < 0.24) {
        const p = beside(i, side, 2.2 + random() * 3.5);
        const y = track.terrain(p.x, p.z);
        if (y > 0.4 && track.clearOfRoads(p.x, p.z, 2) && track.clearOfThings(p.x, p.z, 1.8)) {
          track.stand('crystal', p.x, p.z, { y: y - 0.2, scale: 0.9 + random() * 0.9, turn: random() * 6.28, solid: 1.1, tall: 3.5 });
        }
      } else if (m.section[i] !== 'lake' && random() < 0.11) {
        for (const k of [0, 1]) small('barrel', i + k, side, 1.6 + k * 1.1, 0.55, 0.9 + random() * 0.25);
      }
    }
  }

  // Snow-laden alpine pines and glacial crystal formations across the slopes.
  const pine = (x: number, z: number, room: number) => {
    const y = track.terrain(x, z);
    if (y < 0.7 || y > 62 || !track.clearOfRoads(x, z, room) || !track.clearOfThings(x, z, 2.2)) return false;
    const scale = 0.8 + random() * 0.85;
    track.stand('pine', x, z, { y: y - 0.2, scale, turn: random() * 6.28, solid: 0.55 * scale, tall: 7 * scale });
    return true;
  };
  const crystal = (x: number, z: number, scale: number, room: number) => {
    const y = track.terrain(x, z);
    if (y < 0.5 || !track.clearOfRoads(x, z, room + scale) || !track.clearOfThings(x, z, scale * 1.4)) return false;
    track.stand('crystal', x, z, { y: y - 0.3, scale, turn: random() * 6.28, solid: 1.2 * scale, tall: 3.8 * scale });
    return true;
  };
  // The crevasse: blades of ice standing along both sides of the crack.
  const { ribbon: crack } = track.shortcuts[1];
  for (let i = 12; i < crack.count - 10; i += 2) {
    for (const side of [-1, 1]) {
      const v = side * (crack.half[i] + 2.4 + random() * 1.8);
      const [x, z] = [crack.x[i] - crack.dz[i] * v, crack.z[i] + crack.dx[i] * v];
      const scale = 0.9 + random() * 0.8;
      if (track.locate(x, 1000, z).shortcut !== 1 || !track.clearOfThings(x, z, scale * 0.6)) continue;
      track.stand('crystal', x, z, { y: Math.min(track.terrain(x, z), crack.y[i] + 2) - 0.4, scale, turn: random() * 6.28, solid: 0.9 * scale, tall: 3.8 * scale });
    }
  }
  /** On the outside of a sharp bend, or just past it, where a car running wide ends up. */
  const wide = (i: number, side: number) => {
    for (let k = -12; k <= 4; k += 2) if (m.curvature[m.wrap(i + k)] * side < -1 / 45) return true;
    return false;
  };
  // Close-set trees either side all the way down through the forest, with room left to run wide.
  for (let i = 0; i < m.count; i++) {
    if (m.section[i] !== 'forest') continue;
    for (const side of [-1, 1]) {
      const p = beside(i, side, (wide(i, side) ? 9 : 3) + random() ** 1.5 * 18);
      if (random() < 0.7) pine(p.x, p.z, 2.4);
    }
  }
  for (let i = 0; i < m.count; i += 2) {
    if (m.walls[i] || m.pier[i] || m.cobbled[i] || m.section[i] === 'lake' || random() > 0.6) continue;
    const side = random() < 0.5 ? -1 : 1;
    const p = beside(i, side, (risen(i, side) ? 14 : wide(i, side) ? 9 : 3.2) + random() * 22);
    pine(p.x, p.z, 2.6);
  }
  const scatter = (count: number, add: (x: number, z: number) => boolean) => {
    for (let placed = 0, tries = 0; placed < count && tries < count * 40; tries++) {
      if (add(lerp(bounds.minX, bounds.maxX, random()), lerp(bounds.minZ, bounds.maxZ, random()))) placed++;
    }
  };
  const onLake = (x: number, z: number) => track.terrain(x, z) < 3 && m.section[track.nearestTo(x, z)] === 'lake';
  scatter(240, (x, z) => !onLake(x, z) && pine(x, z, 6));
  scatter(85, (x, z) => crystal(x, z, 1.1 + random() * 2.1, 4.5));
  scatter(110, (x, z) => {
    const y = track.terrain(x, z);
    const scale = 1 + random() ** 2 * 3.6;
    if (y < -1 || !track.clearOfRoads(x, z, 3 + scale) || !track.clearOfThings(x, z, scale + 1)) return false;
    if (Math.hypot(track.terrain(x + scale, z) - track.terrain(x - scale, z), track.terrain(x, z + scale) - track.terrain(x, z - scale)) > scale * 0.9) return false;
    const place = { x, y, z, scale, turn: random() * 6.28 };
    track.rocks.push(place);
    track.tough('rock', place, scale * 0.95, y + scale * 0.85);
    return true;
  });

  // Crates mark the way into every shortcut.
  for (const cut of track.shortcuts) {
    const i = m.wrap(Math.round(cut.fromS / m.step) - 9);
    for (const side of [-1, 1]) {
      const p = beside(i, side, 2.2);
      if (risen(i, side) || !track.clearOfThings(p.x, p.z, 1.4) || track.beyondRoads(p.x, p.z) < 1.5) continue;
      const place = { x: p.x, y: track.heightAt(p.x, p.z), z: p.z, scale: 1.3, turn: random() * 1.5 };
      track.crates.push(place);
      track.breakable('crate', place, 0.8, 1.4);
    }
  }
  // Swinging ski-lift gondolas/weights across key sections.
  for (const [x, z, period, phase] of [[215, -121, 5.2, 0], [156, 32, 4.8, 1.6], [-116, -147, 5, 3.1]]) {
    track.movers.push({ kind: 'weight', s: at(x, z) * m.step, reach: 6.2, period, phase, radius: 1.15, height: 2.4 });
  }
}

export const frosthollow: Layout = {
  id: 'frost',
  bounds,
  styles: STYLES,
  nodes: MAIN,
  // No hole to clear anywhere on the main road: a string of bumps down the ski run, and one on the way out of the village.
  gaps: [hopAt(70, -240, 1.3), hopAt(190, 190, 1.3), hopAt(158, 197.5, 1.4), hopAt(126, 203, 1.5), hopAt(94, 208, 1.6), hopAt(50, 212, 2.2, 18, 12)],
  shortcuts: [
    {
      // Straight down through the trees where the road swings away round the forest, off a ledge.
      name: 'Timber Drop',
      nodes: [node(217, -119, 0, 5, 'timber'), node(233, -103, 35.4, 5, 'timber'), node(249, -86, 33.4, 5.4, 'timber'), node(260, -67, 31.4, 5.8, 'timber'), node(265, -44, 29.2, 5.8, 'timber'), node(264, -18, 27, 5, 'timber'), node(259, 10, 24.4, 5, 'timber'), node(253, 36, 21.8, 5, 'timber'), node(249, 58, 19.6, 5, 'timber'), node(248, 82, 0, 5, 'timber')],
      gaps: [gapAt(264, -18, 12, 1.4, 14)],
    },
    {
      // Through a crack in the ice and over the hole in the middle. Snow has blown in, so it grips where the slide round does not.
      name: 'The Crevasse',
      nodes: [node(-80, 223.5, 0, 5.4, 'crack'), node(-112, 211, 1.8, 5.2, 'crack'), node(-152, 185, 1.8, 5, 'crack'), node(-200, 150, 2, 5, 'crack'), node(-250, 114, 2.2, 5, 'crack'), node(-288, 80, 2.4, 5.2, 'crack'), node(-305, 52, 0, 5, 'crack')],
      pads: [70, 250],
      gaps: [gapAt(-194, 154, 12, 1.4, 13)],
    },
  ],
  land: (x, z, natural, beyond, inside) => {
    const rough = peaks(x, z) * 4.5 * smooth(6, 42, beyond);
    // The bottom of the valley is as flat as the ice.
    const level = smooth(3, 12, natural);
    // How near the middle of the ridge, along it and across.
    const [ax, az, bx, bz] = [RIDGE.from.x, RIDGE.from.z, RIDGE.to.x, RIDGE.to.z].map((v) => v * SIZE);
    const long = Math.hypot(bx - ax, bz - az);
    const k = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / long;
    const off = Math.abs((x - ax) * (bz - az) - (z - az) * (bx - ax)) / long;
    const ridge = RIDGE.height * (1 + 0.25 * Math.sin(k * 0.12)) * smooth(-14, 24, k) * smooth(-14, 24, long - k) * (1 - smooth(14, 40, off)) * smooth(5, 16, beyond);
    // The peak stands between the way up and the way down.
    const spire = Math.hypot(x - 36 * SIZE, z - -146 * SIZE);
    const summit = 40 * (1 - smooth(16, 150, spire)) * smooth(12, 48, beyond);
    return inside ? natural + rough * lerp(0.12, 1, level) + summit + ridge : Math.max(natural + rough * lerp(0.4, 1, level) - Math.max(0, beyond - 22) * 0.14, -2);
  },
  // Out of the village, through the trees, two for the bumps, onto the ice, and out of the first hairpin.
  pads: (track) => [[60, 0], [track.find(196, 37), 0], [track.find(248, 162), -2.4], [track.find(248, 162), 2.4], [track.find(-20, 219), 0], [track.find(-224, -39), 0], [track.find(-176, -150), 0]],
  capsules: [[140, -232], [131, -12], [250, 92], [20, 215], [-272, 166], [-100, -52], [-222, -170]],
  dress,
};
