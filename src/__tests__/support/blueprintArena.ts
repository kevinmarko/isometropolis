/** A flat, empty, player-owned patch for blueprint and Master Plan tests, and ways to compare what was built on it. */
import { WorldState } from '../../sim/engine.ts';
import type { Coord } from '../../types.ts';

const AX0 = 30;
const AX1 = 100;

/** The same world every time it is built, so two of them can be compared tile by tile. */
export function arena(): WorldState {
  const w = new WorldState('living_pantheon', 2026);
  w.infiniteMana = false;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.gold = 100000;
  civ.wood = 100000;
  civ.stone = 100000;
  w.faith = 1000;
  for (let y = AX0; y < AX1; y++) {
    for (let x = AX0; x < AX1; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.moisture = 20;
      t.structure = 'none';
      t.zone = 'none';
      t.zoneDensity = 1;
      t.resourceNode = 'none';
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
      t.roadDir = undefined;
      t.bridgeKind = undefined;
      t.bridgeGroupId = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = undefined;
      t.hasOverpass = undefined;
      t.hasRailCrossing = undefined;
      t.historic = undefined;
    }
  }
  return w;
}

export const row = (x0: number, x1: number, y: number): Coord[] => {
  const out: Coord[] = [];
  for (let x = x0; x <= x1; x++) out.push({ x, y });
  return out;
};

/**
 * What stands in a `size` square around `from` (one tile of margin), as comparable text. With `oneWayDirsOnly`,
 * which way a road runs counts only where the game draws it or drives by it (one-way streets and bridges).
 */
export function region(w: WorldState, from: Coord, size = 20, oneWayDirsOnly = false): string {
  const out: unknown[] = [];
  for (let y = from.y - 1; y < from.y + size; y++) {
    for (let x = from.x - 1; x < from.x + size; x++) {
      const t = w.tiles[y][x];
      out.push([
        x,
        y,
        t.structure,
        t.roadStyle ?? null,
        t.level,
        oneWayDirsOnly && t.roadStyle !== 'one_way' && t.structure !== 'bridge' ? null : (t.roadDir ?? null),
        t.buildingRot ?? null,
        t.zone,
        t.zoneDensity,
        t.multiTileOrigin ?? null,
        t.multiTileSize ?? null,
        Boolean(t.waterPipe),
      ]);
    }
  }
  return JSON.stringify(out);
}

export const stocks = (w: WorldState): { wood: number; stone: number; gold: number } => {
  const c = w.getChosenCiv();
  return { wood: c.wood, stone: c.stone, gold: c.gold };
};
