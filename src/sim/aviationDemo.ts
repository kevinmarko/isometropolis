/**
 * Stamps a finished, powered modular airport of a given tier (tests and the `__isoDebug.aviationDemo` capture hook).
 * Layout (origin = airfield top-left, airfield horizontal, apron facing +y):
 *
 *   x-1      x .. x+3
 *   road     airfield (4×2)                         rows y, y+1
 *   road     terminal(2×1) bridge hangar            row y+2   (tier 2: terminal; tier 3 adds the bridge and the hangar)
 *   road     tower  terminal(2×1)                   row y+3   (tier 2: tower; tier 3: second terminal)
 *
 * [review-fix] The jet bridge stands on the row touching the airfield (column x+2), so its aircraft end points at the
 * apron stand at local u = +0.5 (AIRFIELD_LAYOUT.standU[2]) and its gate pod touches the second terminal; it used to
 * sit behind the tower and point at nothing. The tower moved to (x, y+3) so every piece still chains to the first
 * terminal (power spreads through touching pieces; the tier tests rely on it).
 * A road column at x-1 (rows y-1..y+4) touches the airfield, so every tier is road-connected.
 */
import type { StructureType, Tile } from '../types.ts';
import { STRUCTURE_DEFS } from './constants.ts';
import type { AirportTier } from './aviation.ts';

export interface AirportDemoWorld {
  tiles: Tile[][];
  chosenCivId: number;
}

function stamp(tiles: Tile[][], civId: number, ox: number, oy: number, st: StructureType, w: number, h: number): void {
  const multi = w * h > 1;
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const t = tiles[oy + dy]?.[ox + dx];
      if (!t) continue;
      t.ownerCivId = civId;
      t.structure = st;
      t.zone = 'none';
      t.buildProgress = 100;
      t.powered = true;
      t.watered = true;
      t.missingUtility = 'none';
      t.maxHp = STRUCTURE_DEFS[st].maxHp;
      t.hp = t.maxHp;
      t.onFire = 0;
      t.multiTileOrigin = multi ? { x: ox, y: oy } : null;
      t.multiTileSize = multi ? { w, h } : null;
      t.buildingRot = 0;
    }
  }
}

/** Returns the airfield anchor. `tier` 1..3 decides which pieces are placed. */
export function stampAirportDemo(world: AirportDemoWorld, x: number, y: number, tier: AirportTier = 3, civId = world.chosenCivId): { x: number; y: number } {
  const tiles = world.tiles;
  for (let ry = y - 1; ry <= y + 4; ry++) {
    const t = tiles[ry]?.[x - 1];
    if (!t) continue;
    t.ownerCivId = civId;
    t.structure = 'road';
    t.roadStyle = 'street';
    t.zone = 'none';
    t.buildProgress = 100;
    t.multiTileOrigin = null;
    t.multiTileSize = null;
  }
  stamp(tiles, civId, x, y, 'airfield', 4, 2);
  if (tier >= 2) {
    stamp(tiles, civId, x, y + 2, 'air_terminal', 2, 1);
    stamp(tiles, civId, x, y + 3, 'control_tower', 1, 1); // [review-fix] was (x+2, y+2)
  }
  if (tier >= 3) {
    stamp(tiles, civId, x + 3, y + 2, 'hangar', 1, 1);
    stamp(tiles, civId, x + 1, y + 3, 'air_terminal', 2, 1); // [review-fix] was (x, y+3)
    stamp(tiles, civId, x + 2, y + 2, 'jet_bridge', 1, 1); // [review-fix] was (x+2, y+3): now beside the apron stand
  }
  return { x, y };
}
