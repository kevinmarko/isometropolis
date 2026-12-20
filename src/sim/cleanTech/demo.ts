/**
 * A finished clean-tech showcase stamped onto a patch of the map, for captures and playtests
 * (`window.__isoDebug.cleanTechDemo(x, y)`; see the `playtest` and `art-review` skills). Not used by the game itself.
 *
 * The arcology, the skybridge and the reuse lots are written straight onto the map (no placement rules, no cost).
 *
 * Layout, local to (x, y), 46 x 24 tiles, every tile owned by the chosen civ and powered:
 *   water bay (cols 0..13, rows 0..5) with three offshore wind farms and a substation on the shore,
 *   a heliostat tower, two battery parks and an eco-arcology along row 1..4 to the east,
 *   two office towers either side of an avenue joined by a skybridge, and
 *   three old warehouses turned into a loft, a gallery and a craft market.
 */
import type { StructureType, Tile } from '../../types.ts';
import type { WorldState } from '../engine.ts';

export interface CleanTechDemoResult {
  /** Plain-language problems (a tool refused a placement); empty when everything stood. */
  problems: string[];
  /** Where each piece ended up, for flying the camera to it. */
  spots: Record<string, { x: number; y: number }>;
}

const PATCH_W = 46;
const PATCH_H = 24;

function resetTile(t: Tile, civId: number): void {
  t.terrain = 'grass';
  t.elevation = 1;
  t.structure = 'none';
  t.structureEra = 3;
  t.level = 1;
  t.variant = 0;
  t.zone = 'none';
  t.zoneDensity = 1;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
  t.ownerCivId = civId;
  t.buildProgress = 100;
  t.hp = 100;
  t.maxHp = 100;
  t.powered = true;
  t.missingUtility = 'none';
  t.onFire = 0;
  t.vacantSince = undefined;
  t.skybridgeTo = undefined;
  t.adaptedFrom = undefined;
  t.roadStyle = undefined;
  t.hasOverpass = undefined;
  t.elevatedDeck = undefined;
  t.historic = undefined;
  t.resourceNode = 'none';
  t.districtId = null;
  t.landValue = 60;
}

/**
 * Lays a road from the patch's own streets to the nearest street of the city, so the patch is road-connected (a lot with
 * no road to the city is drawn dark). Breadth-first over open land; returns false when the city is out of reach.
 */
function connectToCity(world: WorldState, civId: number, inPatch: (x: number, y: number) => boolean, from: Array<{ x: number; y: number }>): boolean {
  const size = world.tiles.length;
  const prev = new Map<number, number>();
  const key = (x: number, y: number): number => y * size + x;
  const queue: Array<{ x: number; y: number }> = [];
  for (const p of from) {
    prev.set(key(p.x, p.y), -1);
    queue.push(p);
  }
  const open = (t: Tile): boolean =>
    t.terrain !== 'water' && t.terrain !== 'deep_water' && t.terrain !== 'mountain' && (t.structure === 'none' || t.structure === 'road');
  for (let head = 0; head < queue.length && head < 40000; head++) {
    const { x, y } = queue[head];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 1 || ny < 1 || nx >= size - 1 || ny >= size - 1 || prev.has(key(nx, ny))) continue;
      const t = world.tiles[ny][nx];
      if (!inPatch(nx, ny) && t.structure === 'road' && t.ownerCivId === civId) {
        // Found a city street: walk back to the patch, turning open tiles into road.
        let k = key(x, y);
        while (k !== -1) {
          const px = k % size;
          const py = Math.floor(k / size);
          const pt = world.tiles[py][px];
          if (pt.structure !== 'road') {
            pt.structure = 'road';
            pt.roadStyle = 'avenue_4lane';
            pt.resourceNode = 'none';
            pt.ownerCivId = civId;
            if (pt.elevation < 1) pt.elevation = 1;
          }
          k = prev.get(k) ?? -1;
        }
        return true;
      }
      if (!open(t)) continue;
      prev.set(key(nx, ny), key(x, y));
      queue.push({ x: nx, y: ny });
    }
  }
  return false;
}

export function stampCleanTechDemo(world: WorldState, x0: number, y0: number): CleanTechDemoResult {
  const problems: string[] = [];
  const spots: Record<string, { x: number; y: number }> = {};
  const civ = world.getChosenCiv();
  civ.era = 3;
  civ.gold = Math.max(civ.gold, 100000);
  const ox = Math.max(2, Math.min(x0, world.tiles[0].length - PATCH_W - 2));
  const oy = Math.max(2, Math.min(y0, world.tiles.length - PATCH_H - 2));
  const at = (lx: number, ly: number): Tile => world.tiles[oy + ly][ox + lx];

  for (let ly = 0; ly < PATCH_H; ly++) for (let lx = 0; lx < PATCH_W; lx++) resetTile(at(lx, ly), civ.id);
  // Water bay for the offshore farms.
  for (let ly = 0; ly < 6; ly++) {
    for (let lx = 0; lx < 14; lx++) {
      const t = at(lx, ly);
      t.terrain = 'water';
      t.elevation = 0;
    }
  }

  const place = (tool: string, lx: number, ly: number, label: string): void => {
    const res = world.applyToolToTiles(tool as never, [{ x: ox + lx, y: oy + ly }]);
    if (!res.appliedCount) problems.push(`${label}: ${res.reason ?? 'refused'}`);
    else spots[label] = { x: ox + lx, y: oy + ly };
    for (let dy = 0; dy < 5; dy++) {
      for (let dx = 0; dx < 5; dx++) {
        const t = world.tiles[oy + ly + dy]?.[ox + lx + dx];
        if (t && t.structure !== 'none' && t.structure !== 'road') {
          t.buildProgress = 100;
          t.powered = true;
        }
      }
    }
  };
  /** A finished w x h building written onto the map; returns its tiles. */
  const block = (st: StructureType, lx: number, ly: number, w: number, h: number): Tile[] => {
    const tiles: Tile[] = [];
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const t = at(lx + dx, ly + dy);
        t.structure = st;
        t.structureEra = 3;
        t.level = 3;
        t.buildProgress = 100;
        t.powered = true;
        t.multiTileOrigin = { x: ox + lx, y: oy + ly };
        t.multiTileSize = { w, h };
        tiles.push(t);
      }
    }
    return tiles;
  };
  const stamp = (st: StructureType, lx: number, ly: number): Tile => {
    const t = at(lx, ly);
    t.structure = st;
    t.structureEra = 3;
    t.buildProgress = 100;
    t.powered = true;
    return t;
  };

  // A street along the south edge of the northern row (every plant fronts it) and a substation on the shore.
  for (let lx = 0; lx < PATCH_W; lx++) {
    const t = at(lx, 7);
    t.structure = 'road';
    t.roadStyle = 'avenue_4lane';
  }
  stamp('substation', 9, 6);

  place('civ_offshore_wind', 4, 1, 'offshore_a');
  place('civ_offshore_wind', 8, 1, 'offshore_b');
  place('civ_offshore_wind', 11, 3, 'offshore_c');
  place('civ_heliostat_tower', 18, 2, 'heliostat');
  place('civ_battery_park', 24, 5, 'battery_a');
  place('civ_battery_park', 28, 5, 'battery_b');
  // The arcology and the reuse lots are written straight onto the map: the placement rules (a 2,500 population,
  // building age) are about the game, and a capture only needs the finished building.
  block('eco_arcology', 31, 2, 4, 4);
  spots.arcology = { x: ox + 31, y: oy + 2 };

  // Skybridge: two office towers either side of a 5-tile avenue on row 13 (street on cols 5..9).
  for (let lx = 5; lx <= 9; lx++) {
    const t = at(lx, 13);
    t.structure = 'road';
    t.roadStyle = 'avenue_4lane';
  }
  for (const [name, lx] of [['tower_a', 4], ['tower_b', 10]] as const) {
    const t = stamp('office_tower', lx, 13);
    t.level = 3;
    t.zoneDensity = 3;
    spots[name] = { x: ox + lx, y: oy + 13 };
  }
  at(4, 13).skybridgeTo = { x: ox + 10, y: oy + 13 };

  // A street under the reuse lots.
  for (let lx = 22; lx < PATCH_W; lx++) {
    const t = at(lx, 16);
    t.structure = 'road';
    t.roadStyle = 'avenue_4lane';
  }

  // Three old warehouses (2x2) turned into the three reuse looks.
  const targets = ['loft_apartments', 'gallery_loft', 'craft_market'] as const;
  targets.forEach((target, i) => {
    const lx = 24 + i * 6;
    const ly = 14;
    block(target, lx, ly, 2, 2).forEach((t) => {
      t.adaptedFrom = 'warehouse';
    });
    spots[target] = { x: ox + lx, y: oy + ly };
  });

  // Power for the two southern groups (the offshore substation only reaches the plants along the north edge).
  stamp('substation', 5, 10);
  stamp('substation', 21, 12);
  stamp('substation', 30, 9);

  // Join the patch's streets to the city's so every lot is road-connected.
  const streets: Array<{ x: number; y: number }> = [];
  for (let lx = 0; lx < PATCH_W; lx++) streets.push({ x: ox + lx, y: oy + 7 });
  const inPatch = (x: number, y: number): boolean => x >= ox && x < ox + PATCH_W && y >= oy && y < oy + PATCH_H;
  if (!connectToCity(world, civ.id, inPatch, streets)) problems.push('the patch could not be joined to a city street');
  // The patch's southern streets hang off the northern one.
  for (let ly = 8; ly <= 16; ly++) {
    for (const lx of [22, 7]) {
      const t = at(lx, ly);
      if (t.structure === 'none') {
        t.structure = 'road';
        t.roadStyle = 'avenue_4lane';
      }
    }
  }

  // Placing a building re-draws the civ's borders, which drops the claim on land it does not reach: take it back so
  // every lot reads as owned, powered and road-connected (a lot cut off from the city is drawn dark). The patch is not
  // wired into the city, so pause the simulation after stamping or the next city pass marks it cut off again.
  for (let ly = 0; ly < PATCH_H; ly++) {
    for (let lx = 0; lx < PATCH_W; lx++) {
      const t = at(lx, ly);
      if (t.terrain !== 'water') t.ownerCivId = civ.id;
      if (t.structure !== 'none') {
        t.powered = true;
        t.missingUtility = 'none';
      }
    }
  }
  world.markAllRenderDirty();
  return { problems, spots };
}
