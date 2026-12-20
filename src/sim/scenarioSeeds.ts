/**
 * Pre-built starter districts for the handcrafted scenarios that begin with a city already standing
 * (Historic Old-Town Preservation, Megacity Blackout Rescue, Zero-Car Transit Utopia, and the clean-tech challenges
 * Zero-Car Canal Venice and 100% Renewable Delta Megaport).
 *
 * Pure map writes on a `WorldContext`: a street grid with 1x1 lots between the streets. Deterministic (a tile hash,
 * never `ctx.rng`) so a scenario always starts the same. The caller (`initScenarioOnWorld`) runs on the fresh scenario
 * world; `WorldState.startScenario` then recalculates territories, city systems and population.
 */
import type { StructureType, Tile, WorldContext, ZoneCategory } from '../types.ts';
import { STRUCTURE_DEFS, getFixedMultiTileDims, getStructureDensityTier, getStructureZoneCategory } from './constants.ts';
import { isNavigableWater } from './maritime.ts';
import { countsTowardHousing, tileHousingCapacity } from './serviceCapacity.ts';

export interface SeedTownOptions {
  /** Centre of the district, in tiles. */
  cx: number;
  cy: number;
  /** Half-size of the square district: it spans `2 * half + 1` tiles each way. */
  half: number;
  /** Lot kinds, picked by tile hash. Every one must be a 1x1 structure. */
  kinds: readonly StructureType[];
  /** Streets run every `blockSize` tiles (default 4: three lots between streets). */
  blockSize?: number;
  /** Flag every seeded lot as Historic (the Old Town). */
  historic?: boolean;
  /** Level of the seeded lots (1..3). */
  level?: 1 | 2 | 3;
  /** Starts the lots unpowered: the city comes up dark until the player restores the grid. */
  unpowered?: boolean;
  /** Salt for the lot-kind hash, so two districts in one scenario differ. */
  salt?: number;
}

export interface SeedTownResult {
  lots: number;
  roads: number;
  historicLots: number;
  /** Housing capacity of the seeded lots: the scenario moves residents in up to a share of it. */
  housing: number;
}

function tileHash(x: number, y: number, salt: number): number {
  let h = (Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(salt, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Turns a free seeded tile into one finished 1x1 lot of `structure` (the same numbers for every seeded district). */
function setSeedLot(t: Tile, structure: StructureType, level: 1 | 2 | 3, powered: boolean): void {
  const def = STRUCTURE_DEFS[structure];
  const zone: ZoneCategory = getStructureZoneCategory(structure);
  t.structure = structure;
  t.structureEra = 3;
  t.level = level;
  t.zone = zone;
  t.zoneDensity = getStructureDensityTier(structure);
  t.maxHp = Math.round(def.maxHp * (1 + 3 * 0.35));
  t.hp = t.maxHp;
  t.powered = powered;
}

function isSeedable(t: Tile | undefined): t is Tile {
  if (!t) return false;
  if (t.structure !== 'none') return false;
  if (t.terrain === 'water' || t.terrain === 'deep_water' || t.terrain === 'lava' || t.terrain === 'mountain') return false;
  return t.elevation > 0;
}

/** Lays the district and returns how many lots / roads it placed. Tiles that are water, mountain or already built are skipped. */
export function seedTown(ctx: WorldContext, civId: number, opts: SeedTownOptions): SeedTownResult {
  const block = Math.max(3, opts.blockSize ?? 4);
  const level = opts.level ?? 2;
  const salt = opts.salt ?? 1;
  const res: SeedTownResult = { lots: 0, roads: 0, historicLots: 0, housing: 0 };
  for (let dy = -opts.half; dy <= opts.half; dy++) {
    for (let dx = -opts.half; dx <= opts.half; dx++) {
      const x = opts.cx + dx;
      const y = opts.cy + dy;
      const t = ctx.tiles[y]?.[x];
      if (!isSeedable(t)) continue;
      const onStreet = ((dx % block) + block) % block === 0 || ((dy % block) + block) % block === 0;
      if (t.terrain === 'forest' || t.terrain === 'sand') t.terrain = 'grass';
      t.ownerCivId = civId;
      t.buildProgress = 100;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.watered = true;
      t.waterPipe = true;
      t.missingUtility = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      if (onStreet) {
        t.structure = 'road';
        t.structureEra = 3;
        t.level = 2;
        t.zone = 'none';
        t.roadStyle = 'street';
        t.roadCondition = 100;
        t.powered = true;
        res.roads++;
      } else {
        const structure = opts.kinds[Math.floor(tileHash(x, y, salt) * opts.kinds.length)] ?? opts.kinds[0];
        setSeedLot(t, structure, level, !opts.unpowered);
        if (opts.historic) {
          t.historic = true;
          res.historicLots++;
        }
        res.lots++;
        if (countsTowardHousing(t)) res.housing += tileHousingCapacity(t);
      }
      ctx.markTileDirty?.(x, y);
    }
  }
  return res;
}

/** Owned tiles that carry the Historic flag (every tile of a multi-tile lot counts, as `toggleHistoric` flags them all). */
export function countHistoricTiles(ctx: Pick<WorldContext, 'tiles'>, civId: number): number {
  let n = 0;
  for (const row of ctx.tiles) for (const t of row) if (t.ownerCivId === civId && t.historic) n++;
  return n;
}

/* ------------------------------------------------------------------------------------------------------------- */
/* Clean-tech challenge seeds (docs/features/clean-tech-megaprojects.md)                                           */
/* ------------------------------------------------------------------------------------------------------------- */

/** Where a waterway lies along a row: the x of the nearest navigable water tile, and which way it is from `fromX`. */
export interface ShoreHit {
  x: number;
  /** +1 when the water is east of `fromX`, -1 when west. */
  dir: 1 | -1;
}

/**
 * Scans along row `y` from `fromX` (both ways, nearest first, up to `maxDist` tiles) for a navigable water tile that is
 * reached over free land. Used to put a seeded town beside a river or lagoon channel. Null when there is none.
 */
export function findShoreAlongRow(ctx: Pick<WorldContext, 'tiles'>, y: number, fromX: number, maxDist = 40): ShoreHit | null {
  const row = ctx.tiles[y];
  if (!row) return null;
  const reach = (dir: 1 | -1): number | null => {
    for (let d = 0; d <= maxDist; d++) {
      const t = row[fromX + dir * d];
      if (!t) return null;
      if (isNavigableWater(t)) return t.x;
      if (t.structure !== 'none' || t.terrain === 'mountain' || t.terrain === 'lava') return null;
    }
    return null;
  };
  const east = reach(1);
  const west = reach(-1);
  if (east === null && west === null) return null;
  if (west === null || (east !== null && east - fromX <= fromX - west)) return { x: east as number, dir: 1 };
  return { x: west, dir: -1 };
}

/**
 * Writes one finished, owned, powered structure with its whole footprint (no terrain test: the caller picks the site, so
 * an offshore turbine can stand on water). Returns false, touching nothing, when the footprint leaves the map or any
 * of its tiles already holds a structure. Footprints come from `getFixedMultiTileDims` (rotation 0), so a 4x4
 * heliostat tower or a 3x2 battery yard is written the way the engine writes them.
 */
export function placeSeedStructure(
  ctx: WorldContext,
  civId: number,
  x: number,
  y: number,
  structure: StructureType,
  opts: { powered?: boolean; level?: 1 | 2 | 3 } = {}
): boolean {
  const dims = getFixedMultiTileDims(structure, 0) ?? { w: 1, h: 1 };
  for (let dy = 0; dy < dims.h; dy++) {
    for (let dx = 0; dx < dims.w; dx++) {
      const t = ctx.tiles[y + dy]?.[x + dx];
      if (!t || t.structure !== 'none') return false;
    }
  }
  const def = STRUCTURE_DEFS[structure];
  const multi = dims.w * dims.h > 1;
  for (let dy = 0; dy < dims.h; dy++) {
    for (let dx = 0; dx < dims.w; dx++) {
      const t = ctx.tiles[y + dy][x + dx];
      t.ownerCivId = civId;
      t.structure = structure;
      t.structureEra = 3;
      t.level = opts.level ?? 1;
      t.zone = getStructureZoneCategory(structure);
      t.zoneDensity = getStructureDensityTier(structure);
      t.maxHp = Math.round(def.maxHp * (1 + 3 * 0.35));
      t.hp = t.maxHp;
      t.buildProgress = 100;
      t.builtYear = Number.isFinite(ctx.paceYear) ? ctx.paceYear : 1;
      t.blightLevel = 0;
      t.powered = opts.powered ?? true;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.buildingRot = multi ? 0 : undefined;
      t.multiTileOrigin = multi ? { x, y } : null;
      t.multiTileSize = multi ? { w: dims.w, h: dims.h } : null;
      ctx.markTileDirty?.(t.x, t.y);
    }
  }
  return true;
}

/** Lays one finished street tile on a free, dry tile. Returns false when the tile is taken or not land. */
function layStreet(ctx: WorldContext, civId: number, x: number, y: number): boolean {
  const t = ctx.tiles[y]?.[x];
  if (!isSeedable(t)) return false;
  if (t.terrain === 'forest' || t.terrain === 'sand') t.terrain = 'grass';
  t.ownerCivId = civId;
  t.structure = 'road';
  t.structureEra = 3;
  t.level = 2;
  t.zone = 'none';
  t.buildProgress = 100;
  t.roadStyle = 'street';
  t.roadCondition = 100;
  t.powered = true;
  t.resourceNode = 'none';
  t.resourceAmount = 0;
  ctx.markTileDirty?.(x, y);
  return true;
}

/**
 * Clears the world generator's unowned ruins inside a square, so a seeded street grid is not broken by an ancient
 * ruin standing on a crossing. Only unowned `ruins` go; anything built stays.
 */
export function clearWildRuins(ctx: WorldContext, cx: number, cy: number, half: number): number {
  let cleared = 0;
  for (let dy = -half; dy <= half; dy++) {
    for (let dx = -half; dx <= half; dx++) {
      const t = ctx.tiles[cy + dy]?.[cx + dx];
      if (!t || t.structure !== 'ruins' || t.ownerCivId !== null) continue;
      t.structure = 'none';
      t.hp = 0;
      t.maxHp = 0;
      t.ruinKind = undefined;
      t.ruinArtifactSeed = undefined;
      t.excavated = undefined;
      cleared++;
    }
  }
  return cleared;
}

export interface SeedCanalTownOptions {
  /** Centre and half-size of the old town (a square of `2 * half + 1` tiles), as for `seedTown`. */
  cx: number;
  cy: number;
  half: number;
  /** Ordinary lot kinds (homes, shops, taverns). Every one must be 1x1. */
  kinds: readonly StructureType[];
  /** Rows (offsets from `cy`, on a street line) that become canals. The cross streets stay roads, so each canal is bridged. */
  canalRows: readonly number[];
  /** Warehouse lots to leave standing on the canal banks. */
  warehouses: number;
  /** Lots flagged Historic in total (warehouses included). */
  historicLots: number;
  /** How many of the Historic lots are warehouses (old trading houses), so the reuse rules meet a Historic warehouse. */
  historicWarehouses: number;
  /** Which way the open water lies from the town (+1 east, -1 west): each canal is dug on to it when it is within 8 tiles. */
  outlet?: 1 | -1;
  level?: 1 | 2 | 3;
  salt?: number;
}

export interface SeedCanalTownResult extends SeedTownResult {
  canals: number;
  warehouses: number;
}

/**
 * An old canal town: a street grid with some street lines flooded as canals (crossings kept as road bridges),
 * `warehouses` industrial lots on the canal banks, and `historicLots` Historic buildings. Deterministic.
 */
export function seedCanalTown(ctx: WorldContext, civId: number, opts: SeedCanalTownOptions): SeedCanalTownResult {
  const salt = opts.salt ?? 1;
  const level = opts.level ?? 1;
  clearWildRuins(ctx, opts.cx, opts.cy, opts.half);
  const base = seedTown(ctx, civId, { cx: opts.cx, cy: opts.cy, half: opts.half, kinds: opts.kinds, level, salt });

  // Canals: flood the street tiles on each canal row, but keep the cross streets (every 4th column) as bridges.
  let canals = 0;
  const flood = (t: Tile): void => {
    const def = STRUCTURE_DEFS.canal;
    t.ownerCivId = civId;
    t.structure = 'canal';
    t.canalStyle = 'venetian';
    t.level = 1;
    t.zone = 'none';
    t.zoneDensity = 1;
    t.roadStyle = undefined;
    t.roadCondition = undefined;
    t.waterPipe = false;
    t.watered = true;
    t.maxHp = def.maxHp;
    t.hp = def.maxHp;
    t.buildProgress = 100;
    canals++;
    ctx.markTileDirty?.(t.x, t.y);
  };
  for (const rowOffset of opts.canalRows) {
    for (let dx = -opts.half; dx <= opts.half; dx++) {
      if (((dx % 4) + 4) % 4 === 0) continue;
      const t = ctx.tiles[opts.cy + rowOffset]?.[opts.cx + dx];
      if (!t || t.ownerCivId !== civId || t.structure !== 'road') continue;
      flood(t);
    }
    // Dig the canal on out to the open water so boats can reach the lagoon (only when the water is close and clear).
    if (opts.outlet) {
      const dug: Tile[] = [];
      let reached = false;
      for (let step = 1; step <= 8; step++) {
        const t = ctx.tiles[opts.cy + rowOffset]?.[opts.cx + opts.outlet * (opts.half + step)];
        if (!t) break;
        if (isNavigableWater(t)) {
          reached = true;
          break;
        }
        if (!isSeedable(t)) break;
        dug.push(t);
      }
      if (reached) {
        for (const t of dug) {
          if (t.terrain === 'forest' || t.terrain === 'sand') t.terrain = 'grass';
          flood(t);
        }
      }
    }
  }

  // Every seeded lot, with a stable score so the picks never depend on iteration order.
  const lots: Array<{ t: Tile; score: number; onCanal: boolean }> = [];
  for (let dy = -opts.half; dy <= opts.half; dy++) {
    for (let dx = -opts.half; dx <= opts.half; dx++) {
      const t = ctx.tiles[opts.cy + dy]?.[opts.cx + dx];
      if (!t || t.ownerCivId !== civId || t.zone === 'none' || t.structure === 'none' || t.structure === 'road') continue;
      const onCanal =
        ctx.tiles[t.y - 1]?.[t.x]?.structure === 'canal' || ctx.tiles[t.y + 1]?.[t.x]?.structure === 'canal';
      lots.push({ t, score: tileHash(t.x, t.y, salt + 7001), onCanal });
    }
  }
  const byScoreDesc = [...lots].sort((a, b) => b.score - a.score || a.t.y - b.t.y || a.t.x - b.t.x);
  // Warehouses stand on the canal banks first (a working waterfront), then anywhere if the banks run out.
  const warehouseLots = [
    ...byScoreDesc.filter((l) => l.onCanal),
    ...byScoreDesc.filter((l) => !l.onCanal),
  ].slice(0, opts.warehouses);
  for (const l of warehouseLots) setSeedLot(l.t, 'warehouse', level, true);
  const warehouseSet = new Set(warehouseLots.map((l) => l.t));

  // Historic: a few of the warehouses, then the rest from the other lots, lowest score first.
  const byScoreAsc = [...lots].sort((a, b) => a.score - b.score || a.t.y - b.t.y || a.t.x - b.t.x);
  let historicLots = 0;
  const flag = (t: Tile): void => {
    t.historic = true;
    historicLots++;
  };
  const hw = Math.min(opts.historicWarehouses, opts.historicLots);
  for (const l of byScoreAsc) {
    if (historicLots >= hw) break;
    if (warehouseSet.has(l.t)) flag(l.t);
  }
  for (const l of byScoreAsc) {
    if (historicLots >= opts.historicLots) break;
    if (!warehouseSet.has(l.t)) flag(l.t);
  }

  let housing = 0;
  for (const l of lots) if (countsTowardHousing(l.t)) housing += tileHousingCapacity(l.t);
  return { ...base, lots: lots.length, canals, warehouses: warehouseLots.length, historicLots, housing };
}

export interface SeedFossilPortResult {
  /** The coal plant the player has to replace. */
  plant: { x: number; y: number } | null;
  /** The starter cargo quay on the water's edge. */
  quay: { x: number; y: number } | null;
  /** Street tiles laid to join the quay to the town. */
  spurRoads: number;
}

/**
 * The power and port a fossil-fuelled river town starts with: a coal plant on the town's inland edge and a cargo quay
 * on the water, joined to the town's middle street. The player has to keep the quay working while swapping the
 * plant for clean power. `town` is the district laid by `seedTown`; `shore` says where the water is (see
 * `findShoreAlongRow`) and so which side the quay is on.
 */
export function seedFossilPortSite(
  ctx: WorldContext,
  civId: number,
  town: { cx: number; cy: number; half: number },
  shore: ShoreHit
): SeedFossilPortResult {
  const out: SeedFossilPortResult = { plant: null, quay: null, spurRoads: 0 };
  const dir = shore.dir;
  // The quay is 2 tiles wide along the row, its outer end touching the water.
  const quayX = dir === 1 ? shore.x - 2 : shore.x + 1;
  // Streets from the town's last street tile out to the quay.
  const first = town.cx + dir * (town.half + 1);
  const last = dir === 1 ? quayX - 1 : quayX + 2;
  for (let x = first; dir === 1 ? x <= last : x >= last; x += dir) {
    if (layStreet(ctx, civId, x, town.cy)) out.spurRoads++;
  }
  if (placeSeedStructure(ctx, civId, quayX, town.cy, 'cargo_quay')) out.quay = { x: quayX, y: town.cy };
  // Coal plant on the inland edge, touching the middle street's end.
  const plantX = town.cx - dir * (town.half + 1);
  if (layStreet(ctx, civId, plantX + dir, town.cy) || ctx.tiles[town.cy]?.[plantX + dir]?.structure === 'road') {
    if (placeSeedStructure(ctx, civId, plantX, town.cy, 'power_plant')) out.plant = { x: plantX, y: town.cy };
  }
  return out;
}
