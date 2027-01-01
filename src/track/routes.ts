import type { MapId } from './maps';

/** Raise a map's number when its road moves: ghosts and best times from the old road are then left behind. */
const ROUTE: Partial<Record<MapId, number>> = { frost: 4, city: 2, ember: 3, coral: 3 };

/** What a map's ghost and times are saved under. */
export const routeKey = (map: MapId) => (ROUTE[map] ? `${map}${ROUTE[map]}` : map);
