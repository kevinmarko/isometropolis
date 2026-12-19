/**
 * Debug / capture helper: stamps one finished, powered structure (its whole fixed footprint) for the chosen civ.
 * Backs `window.__isoDebug.setStructure(type, x, y)`; it skips cost, era and placement rules on purpose, so render
 * work can be looked at before the sim side of a new building exists. Not a gameplay path.
 */
import type { StructureType, Tile } from '../types.ts';
import { STRUCTURE_DEFS, getFixedMultiTileDims } from './constants.ts';

export interface StampWorld {
  tiles: Tile[][];
  chosenCivId: number;
}

/** Returns the footprint that was stamped (origin tile and size), or null when the origin is off the map. */
export function stampStructure(
  world: StampWorld,
  st: StructureType,
  x: number,
  y: number,
  rot: 0 | 1 | 2 | 3 = 0
): { x: number; y: number; w: number; h: number } | null {
  if (!world.tiles[y]?.[x] || !STRUCTURE_DEFS[st]) return null;
  const dims = getFixedMultiTileDims(st, rot) ?? { w: 1, h: 1 };
  const multi = dims.w * dims.h > 1;
  for (let dy = 0; dy < dims.h; dy++) {
    for (let dx = 0; dx < dims.w; dx++) {
      const t = world.tiles[y + dy]?.[x + dx];
      if (!t) continue;
      t.ownerCivId = world.chosenCivId;
      t.structure = st;
      t.zone = 'none';
      t.buildProgress = 100;
      t.powered = true;
      t.watered = true;
      t.missingUtility = 'none';
      t.maxHp = STRUCTURE_DEFS[st].maxHp;
      t.hp = t.maxHp;
      t.onFire = 0;
      t.multiTileOrigin = multi ? { x, y } : null;
      t.multiTileSize = multi ? { w: dims.w, h: dims.h } : null;
      t.buildingRot = rot;
    }
  }
  return { x, y, w: dims.w, h: dims.h };
}
