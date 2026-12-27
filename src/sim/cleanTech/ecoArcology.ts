/**
 * Eco-arcology: the late-game 4x4 terraced tower (docs/plans/2026-12-19-clean-tech-megaprojects.md). Owned by agent A4.
 *
 * What a finished, powered arcology gives its city:
 *  - 1,200 homes. The number lives in `STRUCTURE_DEFS.eco_arcology.housing`, so the housing pass already counts it once;
 *    `ecoArcologyYield().housing` only reports it (an inspector reads it) and nothing adds it a second time.
 *  - 300 jobs and 40 food units for the food export chain (and one hydroponic source for the spatial supply chain).
 *  - 40 MW of solar-glass power (`powerSourceCapacityMw` reads `powerMw`).
 *  - Clean air and a transit stop in a 6-tile radius. Both are *stamps* in `citySystems.emitStructureStamps`, because
 *    pollution and transit coverage are rebuilt from scratch on every city evaluation: anything written into a tile
 *    from the macro tick would be wiped by the next pass. `isEcoArcologyOnline` is the one rule they share.
 *
 * `tickEcoArcologies` is the macro-tick upkeep: it keeps a small list of the arcologies (so it never walks all 65k
 * tiles) and announces an opening once. `canPlaceEcoArcology` holds the placement rules; the clean-tech placement
 * switch in `rules.ts` calls it.
 */
import { MAP_SIZE } from '../../types.ts';
import type { Tile, WorldContext } from '../../types.ts';
import { isMultiTilePrimary } from '../constants.ts';
import { isRoadPassable } from '../maritime.ts';

export interface EcoArcologyYield {
  housing: number;
  jobs: number;
  foodUnits: number;
  powerMw: number;
}

/** Homes a finished arcology holds. Mirrors `STRUCTURE_DEFS.eco_arcology.housing` (a test keeps the two equal). */
export const ECO_ARCOLOGY_HOUSING = 1200;
/** Jobs in the farms, shops and offices of the tower. */
export const ECO_ARCOLOGY_JOBS = 300;
/** Hydroponic food units per tick for the food export chain. */
export const ECO_ARCOLOGY_FOOD = 40;
/** Solar-glass power, MW. */
export const ECO_ARCOLOGY_POWER_MW = 40;

/** The city must have this many people before an arcology can be founded. */
export const ECO_ARCOLOGY_MIN_POPULATION = 2500;
/** Another arcology must be at least this many tiles away. */
export const ECO_ARCOLOGY_SPACING = 24;

/** Clean air: pollution stamp radius (tiles) and strength at the centre (negative = cleaner). */
export const ECO_ARCOLOGY_AIR_RADIUS = 6;
export const ECO_ARCOLOGY_AIR_PEAK = -34;
/** Transit podium: behaves like a bus stop covering this radius, at a bus-stop-strength peak. */
export const ECO_ARCOLOGY_TRANSIT_RADIUS = 6;
export const ECO_ARCOLOGY_TRANSIT_PEAK = 58;

/** From this build progress the arcology works (same cut-off as every other finished structure). */
const ONLINE_PROGRESS = 80;
/** From this build progress the tower is complete and its opening is announced. */
const OPEN_PROGRESS = 100;
/** Map rows the discovery sweep reads per macro tick: a full sweep of the 256-row map takes 8 ticks. */
const SWEEP_ROWS = 32;

const ZERO_YIELD: EcoArcologyYield = Object.freeze({ housing: 0, jobs: 0, foodUnits: 0, powerMw: 0 });

/**
 * The shared "is it working" rule: an arcology's primary tile that is at least 80% built and on the grid. A finished
 * arcology owned by a city powers itself, so in play this is false only while it is under construction, ownerless or
 * ruined.
 */
export function isEcoArcologyOnline(t: Pick<Tile, 'x' | 'y' | 'structure' | 'buildProgress' | 'powered' | 'multiTileOrigin'>): boolean {
  return t.structure === 'eco_arcology' && t.buildProgress >= ONLINE_PROGRESS && t.powered === true && isMultiTilePrimary(t);
}

/**
 * What this tile's arcology provides right now. All zeros for any tile that is not the primary tile of a finished,
 * powered arcology, so a caller can ask any tile and a 4x4 lot is never counted sixteen times.
 */
export function ecoArcologyYield(_ctx: WorldContext, t: Tile): EcoArcologyYield {
  if (!isEcoArcologyOnline(t)) return { ...ZERO_YIELD };
  return {
    housing: ECO_ARCOLOGY_HOUSING,
    jobs: ECO_ARCOLOGY_JOBS,
    foodUnits: ECO_ARCOLOGY_FOOD,
    powerMw: ECO_ARCOLOGY_POWER_MW,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Placement

export type EcoArcologyPlaceCheck = { ok: true } | { ok: false; reason: string };

const FOOTPRINT = 4;

/**
 * Can an arcology with its north corner at (x, y) be founded? Checks the rules the plain footprint check does not:
 * city size, spacing from another arcology, a road beside the lot and a power connection.
 */
export function canPlaceEcoArcology(ctx: WorldContext, x: number, y: number): EcoArcologyPlaceCheck {
  const tiles = ctx.tiles;
  const originTile = tiles[y]?.[x];
  if (originTile && originTile.ownerCivId !== null && originTile.ownerCivId !== ctx.chosenCivId) {
    return { ok: false, reason: 'Eco-Arcology must be built inside your own city territory.' };
  }
  const civ = ctx.civs.find((c) => c.id === ctx.chosenCivId);
  if ((civ?.population ?? 0) < ECO_ARCOLOGY_MIN_POPULATION) {
    return { ok: false, reason: 'Eco-Arcologies need a city of 2,500 or more people.' };
  }

  // Spacing: look at the tiles themselves (not the upkeep list), so a lot placed this very tick still counts.
  const y0 = Math.max(0, y - ECO_ARCOLOGY_SPACING + 1);
  const y1 = Math.min(MAP_SIZE - 1, y + ECO_ARCOLOGY_SPACING - 1);
  const x0 = Math.max(0, x - ECO_ARCOLOGY_SPACING + 1);
  const x1 = Math.min(MAP_SIZE - 1, x + ECO_ARCOLOGY_SPACING - 1);
  for (let ty = y0; ty <= y1; ty++) {
    const row = tiles[ty];
    if (!row) continue;
    for (let tx = x0; tx <= x1; tx++) {
      const t = row[tx];
      if (t.structure !== 'eco_arcology' || !isMultiTilePrimary(t)) continue;
      if (t.x === x && t.y === y) continue;
      if (Math.hypot(t.x - x, t.y - y) < ECO_ARCOLOGY_SPACING) {
        return { ok: false, reason: 'Too close to another Eco-Arcology: leave 24 tiles between them.' };
      }
    }
  }

  // A road along any side of the lot, and power on the lot or the ring around it.
  let hasRoad = false;
  let hasPower = false;
  for (let ty = y - 1; ty <= y + FOOTPRINT; ty++) {
    const row = tiles[ty];
    if (!row) continue;
    for (let tx = x - 1; tx <= x + FOOTPRINT; tx++) {
      const t = row[tx];
      if (!t) continue;
      const onRing = ty < y || ty >= y + FOOTPRINT || tx < x || tx >= x + FOOTPRINT;
      if (onRing && isRoadPassable(t)) hasRoad = true;
      if (t.powered === true) hasPower = true;
    }
  }
  if (!hasRoad) return { ok: false, reason: 'Eco-Arcologies need a road next to the lot: lay a street beside it first.' };
  if (!hasPower) {
    return { ok: false, reason: 'Eco-Arcologies need power nearby: build next to a street the power grid reaches.' };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------------------------------------------
// Macro-tick upkeep

interface ArcologyRecord {
  x: number;
  y: number;
  /** Seen under construction, so its opening is news (a loaded save finds it already built and stays quiet). */
  seenBuilding: boolean;
  announced: boolean;
}

interface ArcologyRegistry {
  byKey: Map<number, ArcologyRecord>;
  /** Next map row the discovery sweep reads. */
  cursor: number;
}

/** One registry per tile grid: a new world (new game, load) starts with an empty one. Never saved. */
const REGISTRIES = new WeakMap<Tile[][], ArcologyRegistry>();

function registryFor(tiles: Tile[][]): ArcologyRegistry {
  let reg = REGISTRIES.get(tiles);
  if (!reg) {
    reg = { byKey: new Map(), cursor: 0 };
    REGISTRIES.set(tiles, reg);
  }
  return reg;
}

function noteProgress(ctx: WorldContext, rec: ArcologyRecord, t: Tile): void {
  if (t.buildProgress < OPEN_PROGRESS) {
    rec.seenBuilding = true;
    return;
  }
  if (!rec.seenBuilding || rec.announced) return;
  rec.announced = true;
  if (t.ownerCivId === ctx.chosenCivId) {
    ctx.addChronicle(
      'The Eco-Arcology has opened: 1,200 homes, hydroponic farms and a transit stop in one tower.',
      'good',
      { x: t.x, y: t.y }
    );
  }
}

/** Where the arcologies the upkeep knows about stand (north corners). */
export function listEcoArcologies(ctx: WorldContext): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  for (const rec of registryFor(ctx.tiles).byKey.values()) out.push({ x: rec.x, y: rec.y });
  return out;
}

/**
 * Macro-tick upkeep. Reads only the arcologies it already knows plus a slice of `SWEEP_ROWS` map rows that moves
 * round the map, never all 65k tiles. Clean air and the transit stop are not applied here: they are stamps in the
 * city evaluation (see the file header).
 */
export function tickEcoArcologies(ctx: WorldContext): void {
  const tiles = ctx.tiles;
  const reg = registryFor(tiles);

  for (const [key, rec] of reg.byKey) {
    const t = tiles[rec.y]?.[rec.x];
    if (!t || t.structure !== 'eco_arcology' || !isMultiTilePrimary(t)) {
      reg.byKey.delete(key);
      continue;
    }
    noteProgress(ctx, rec, t);
  }

  for (let i = 0; i < SWEEP_ROWS; i++) {
    const y = (reg.cursor + i) % MAP_SIZE;
    const row = tiles[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      if (t.structure !== 'eco_arcology' || !isMultiTilePrimary(t)) continue;
      const key = t.y * MAP_SIZE + t.x;
      if (reg.byKey.has(key)) continue;
      const rec: ArcologyRecord = { x: t.x, y: t.y, seenBuilding: false, announced: false };
      reg.byKey.set(key, rec);
      noteProgress(ctx, rec, t);
    }
  }
  reg.cursor = (reg.cursor + SWEEP_ROWS) % MAP_SIZE;
}
