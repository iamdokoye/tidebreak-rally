import { coralRun } from './coralRun';
import { emberfall } from './emberfall';
import { frosthollow } from './frosthollow';
import { lanternBay } from './lanternBay';
import { Track } from './track';

/** Every map. A new one is a layout, a theme in `render/themes.ts`, and an entry here. */
export const MAPS = {
  coral: { name: 'Coral Run', blurb: 'A hairpin on the sea cliffs, a twisting jungle road and a flat-out dash through the surf. Mind the tide, and the crabs.', layout: coralRun },
  city: { name: 'Lantern Bay', blurb: 'Harbour city at dusk. Sharp street corners, jumps from roof to roof and a hairpin on the docks.', layout: lanternBay },
  ember: { name: 'Emberfall', blurb: 'Four hairpins up a volcano, one huge leap over the lava in its crater, and a zigzag back down. The lava channels open and close, so look before you turn in.', layout: emberfall },
  frost: { name: 'Frosthollow', blurb: 'Tight bends through the forest, the bumps of the ski run, one long slide round a frozen lake and three hairpins back up. There is a crack in the ice, if you dare.', layout: frosthollow },
} as const;
export type MapId = keyof typeof MAPS;

const built = new Map<MapId, Track>();

/** Working out the land takes a moment, so each map is built once and kept. */
export function trackFor(id: MapId): Track {
  let track = built.get(id);
  if (!track) built.set(id, (track = new Track(MAPS[id].layout)));
  return track;
}
