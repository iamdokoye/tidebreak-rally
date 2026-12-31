import { lerp, seeded } from '../core/math';
import type { Node, SectionStyle } from './ribbon';
import { gapAt, node, SIZE, smooth, type Layout, type Track } from './track';

const STYLES: Record<string, SectionStyle> = {
  village: { surface: 'packed', cobbled: true, edge: ['', 'stone'] },
  snow: { surface: 'packed' },
  lake: { surface: 'ice' },
  glacier: { surface: 'ice', walls: true, roof: 'sealed' },
  pass: { surface: 'packed', edge: ['', 'cliff'] },
  hairpin: { surface: 'packed' },
  ridge: { surface: 'metal', walls: true, pier: true, floor: 16 },
  leap: { surface: 'metal', pier: true, floor: 16 },
  span: { surface: 'metal', walls: true, pier: true, floor: 4 },
  descent: { surface: 'packed', edge: ['cliff', ''] },
  cut: { surface: 'ice' },
  timber: { surface: 'packed' },
};

/** Through the alpine ski village, across the frozen lake, into a blue glacier cave, up the switchback pass, over a glacial chasm and down across its own road. */
const MAIN: Node[] = [
  node(110, 232, 2, 6.2, 'village'), node(30, 236, 2, 6.2, 'village'), node(-55, 234, 2.2, 6.2, 'village'), node(-138, 228, 2.4, 6, 'village'),
  node(-206, 214, 2.2, 6, 'snow'), node(-264, 182, 1.8, 6.4, 'lake'), node(-296, 128, 1.6, 6.8, 'lake'), node(-286, 68, 1.6, 7, 'lake'),
  node(-242, 24, 1.6, 7, 'lake'), node(-184, 34, 1.8, 6.6, 'lake'), node(-132, 76, 2.2, 6.2, 'lake'), node(-76, 102, 2.6, 6, 'snow'),
  node(-14, 96, 3.2, 5.8, 'snow'), node(50, 90, 4, 5.6, 'snow'), node(116, 94, 4.6, 5.6, 'snow'), node(184, 86, 4.8, 5.8, 'snow'),
  node(242, 54, 4.6, 6, 'snow'), node(274, 2, 4.8, 5.8, 'glacier'), node(264, -58, 6.2, 5.6, 'glacier'), node(228, -114, 8.2, 5.6, 'glacier'),
  node(176, -156, 10.6, 5.6, 'glacier'), node(116, -184, 13.4, 5.6, 'pass'), node(52, -204, 16.6, 5.6, 'pass'), node(-12, -212, 19.8, 5.6, 'pass'),
  node(-76, -204, 22.8, 5.8, 'pass'), node(-128, -176, 25.4, 6.2, 'hairpin'), node(-138, -132, 27.2, 6.4, 'hairpin'), node(-104, -104, 28, 6, 'hairpin'),
  node(-56, -78, 28.2, 5.4, 'ridge'), node(-30, -56, 28.2, 5.4, 'leap'), node(18, -16, 27.4, 5.8, 'ridge'), node(46, 8, 26.2, 5.8, 'ridge'),
  node(78, 38, 23.8, 5.6, 'descent'), node(108, 68, 20.6, 5.4, 'span'), node(134, 104, 17.4, 5.4, 'span'),
  node(158, 144, 13.6, 5.6, 'descent'), node(188, 178, 9.2, 5.8, 'descent'), node(196, 212, 5.2, 6, 'snow'), node(162, 228, 2.8, 6.2, 'village'),
];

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
      } else if (random() < 0.11) {
        for (const k of [0, 1]) small('barrel', i + k, side, 1.6 + k * 1.1, 0.55, 0.9 + random() * 0.25);
      }
    }
  }

  // Snow-laden alpine pines and glacial crystal formations across the slopes.
  const pine = (x: number, z: number, room: number) => {
    const y = track.terrain(x, z);
    if (y < 0.7 || y > 32 || !track.clearOfRoads(x, z, room) || !track.clearOfThings(x, z, 2.2)) return false;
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
  for (let i = 0; i < m.count; i += 2) {
    if (m.walls[i] || m.pier[i] || m.cobbled[i] || random() > 0.6) continue;
    const side = random() < 0.5 ? -1 : 1;
    const p = beside(i, side, (risen(i, side) ? 14 : 3.2) + random() * 22);
    pine(p.x, p.z, 2.6);
  }
  const scatter = (count: number, add: (x: number, z: number) => boolean) => {
    for (let placed = 0, tries = 0; placed < count && tries < count * 40; tries++) {
      if (add(lerp(bounds.minX, bounds.maxX, random()), lerp(bounds.minZ, bounds.maxZ, random()))) placed++;
    }
  };
  scatter(240, (x, z) => pine(x, z, 6));
  scatter(85, (x, z) => crystal(x, z, 1.1 + random() * 2.1, 4.5));
  scatter(110, (x, z) => {
    const y = track.terrain(x, z);
    const scale = 1 + random() ** 2 * 3.6;
    if (y < -1 || !track.clearOfRoads(x, z, 3 + scale) || !track.clearOfThings(x, z, scale + 1)) return false;
    if (Math.hypot(track.terrain(x + scale, z) - track.terrain(x - scale, z), track.terrain(x, z + scale) - track.terrain(x, z - scale)) > scale * 0.9) return false;
    track.rocks.push({ x, y, z, scale, turn: random() * 6.28 });
    track.obstacles.push({ x, z, radius: scale * 0.95, top: y + scale * 0.85 });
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
  for (const [x, z, period, phase] of [[-228, 206, 5.2, 0], [220, 68, 4.8, 1.6], [178, 166, 5, 3.1]]) {
    track.movers.push({ kind: 'weight', s: at(x, z) * m.step, reach: 6.2, period, phase, radius: 1.15, height: 2.4 });
  }
}

export const frosthollow: Layout = {
  id: 'frost',
  bounds,
  styles: STYLES,
  nodes: MAIN,
  gaps: [gapAt(-14, -44, 30, 3.8, 34)],
  shortcuts: [
    {
      // Straight across the frozen lake — pure ice, wide open, huge time gain if you hold the slide.
      name: 'Frozen Crossing',
      nodes: [node(-286, 114, 0, 5, 'cut'), node(-232, 92, 1.6, 5.2, 'cut'), node(-176, 86, 2, 5.2, 'cut'), node(-124, 82, 0, 5, 'cut')],
      gaps: [],
    },
    {
      // Steep timber cut inside the upper switchback hairpin.
      name: 'Glacier Cut',
      nodes: [node(-38, -210, 0, 4.4, 'timber'), node(-70, -182, 22, 4, 'timber'), node(-88, -148, 25, 3.8, 'timber'), node(-88, -118, 27.2, 4.2, 'timber'), node(-70, -88, 0, 4.6, 'timber')],
      gaps: [gapAt(-82, -160, 14, 1.8, 14)],
    },
  ],
  land: (x, z, natural, beyond, inside) => {
    const rough = peaks(x, z) * 4.5 * smooth(6, 42, beyond);
    // Keep the frozen lake basin flat near water level.
    const lake = Math.hypot(x - -230 * SIZE, z - 85 * SIZE);
    if (lake < 120) return lerp(Math.min(natural, 1.2), natural + rough, smooth(70, 120, lake));
    // Alpine spire mass rising in the centre-north away from the roads.
    const spire = Math.hypot(x - 10 * SIZE, z - -70 * SIZE);
    const summit = 38 * (1 - smooth(24, 180, spire)) * smooth(12, 48, beyond);
    return inside ? natural + rough + summit : Math.max(natural + rough + summit * 0.5 - Math.max(0, beyond - 22) * 0.14, -2);
  },
  pads: (track) => {
    const jump = track.main.gaps[0].from * track.main.step;
    return [[150, 0], [jump - 56, -2.6], [jump - 56, 2.6], [track.find(-276, 84), 0], [track.find(264, -30), 0], [track.find(48, -204), -1.5], [track.find(142, 118), 0]];
  },
  capsules: [[-80, 232], [-290, 134], [-152, 62], [68, 92], [254, -76], [-52, -208], [62, 22], [186, 174]],
  dress,
};
