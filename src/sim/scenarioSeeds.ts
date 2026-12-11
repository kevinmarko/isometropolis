/**
 * Pre-built starter districts for the handcrafted scenarios that begin with a city already standing
 * (Historic Old-Town Preservation, Megacity Blackout Rescue, Zero-Car Transit Utopia).
 *
 * Pure map writes on a `WorldContext`: a street grid with 1x1 lots between the streets. Deterministic (a tile hash,
 * never `ctx.rng`) so a scenario always starts the same. The caller (`initScenarioOnWorld`) runs on the fresh scenario
 * world; `WorldState.startScenario` then recalculates territories, city systems and population.
 */
import type { StructureType, Tile, WorldContext, ZoneCategory } from '../types.ts';
import { STRUCTURE_DEFS, getStructureDensityTier, getStructureZoneCategory } from './constants.ts';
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
        const def = STRUCTURE_DEFS[structure];
        const zone: ZoneCategory = getStructureZoneCategory(structure);
        t.structure = structure;
        t.structureEra = 3;
        t.level = level;
        t.zone = zone;
        t.zoneDensity = getStructureDensityTier(structure);
        t.maxHp = Math.round(def.maxHp * (1 + 3 * 0.35));
        t.hp = t.maxHp;
        t.powered = !opts.unpowered;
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
