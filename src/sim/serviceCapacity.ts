/**
 * Service capacity: police, fire, schools and hospitals serve a limited number of residents.
 *
 * Before this, a service building covered every tile in its radius equally (an on/off circle), so a police station
 * covering 400 towers did the same job as one covering 40 cottages. Now each station has a capacity in residents,
 * its load is the residents actually living inside its radius, and each covered tile gets a strength 0..100:
 *
 *   q(tile) = max over same-kind stations covering it of min(1, capacity / load) * 100
 *
 * A tile covered by k same-kind stations counts 1/k towards each one's load, so overlapping stations share the work.
 * At q = 100 every effect equals the old "covered" value, so a city whose services keep up plays exactly as before.
 *
 * Occupants, not housing: the sim tracks residents per civ, not per tile, so each evaluation spreads a civ's
 * residents over its housing, oldest buildings first (builtYear, then row-major). Vacancy therefore sits in the
 * newest buildings, and a new, still-empty block adds no load until people move in.
 *
 * Phase-in for saves made before this feature: strength starts at the old on/off value on load and blends to the
 * real one over SERVICE_PHASE_IN_PACE_YEARS gameplay years (see serviceRulesBlend). New worlds use the real rules.
 *
 * Far access: a resident outside every station's radius is not cut off. They can still travel to a station of that
 * kind further away (or a fire crew can drive out to them), it just takes longer, so they get a reduced "far" strength
 * instead of 0. It starts at SERVICE_FAR_EDGE x the station's ratio just past its radius and falls to SERVICE_FAR_FLOOR
 * over SERVICE_FAR_SPAN tiles (straight-line distance); beyond that, anywhere in the civ's territory, the floor of its
 * best-running station of that kind applies. Far users add no load: they visit now and then, they are not the
 * station's catchment. Only a civ with no station of a kind at all leaves its residents with nothing.
 *
 * The shortfall is a debt, not a wall: far strength holds crime down only partly (civAi), feeds the civ's health
 * coverage at its strength, gives a little education access (addFarEducation), and every occupied home pays a
 * land-value debt for each service it gets at under full strength (getServiceLandValueDebtGrid).
 *
 * Results live in per-world grids here (not on tiles): nothing to clear when a station goes away, no tile-shape or
 * save-format change. Readers use the getters below, which fall back to the on/off coverage before the first pass.
 */
import {
  STRUCTURE_DEFS,
  distSqToFootprint,
  eraWeight,
  getDepartmentBudgetMult,
  getFixedMultiTileDims,
  getMultiTileSize,
  getStructureServiceRadius,
  getStructureZoneCategory,
  isMegaWonder,
  isMultiTile,
  isMultiTile2x2,
  isMultiTilePrimary,
  lotAreaRatio,
  lotCapacityMult,
  withinFootprintRadius,
} from './constants.ts';
import { isVacant } from './vacancy.ts';
import { MAP_SIZE } from '../types.ts';
import type { Civilization, StructureType, Tile, UtilityShortage, WorldContext } from '../types.ts';

const TOTAL_TILES = MAP_SIZE * MAP_SIZE;

export type ServiceKind = 'police' | 'fire' | 'education' | 'health';

/**
 * Residents a level-1 building serves at 100% department budget. Levels 2 and 3 serve 2x and 3x, and reach 1.25x and
 * 1.5x as far (getStructureServiceRadius).
 */
export const SERVICE_BASE_CAPACITY: Partial<Record<StructureType, number>> = {
  police_station: 1200,
  police_hq: 3200,
  courthouse: 1200,
  citadel: 1200,
  fire_station: 1500,
  fire_aviation_base: 3800,
  school: 900,
  high_school: 1800,
  library: 1100,
  lecture_hall: 1250,
  science_hall: 1400,
  academy: 1800,
  university: 3500,
  hospital: 1000,
  neighborhood_clinic: 450,
  medical_research_center: 2600,
};

export const SERVICE_MAX_LEVEL = 4;

/** Transit terminals, depots & garages eligible for paid Lv 1->4 capacity/catchment upgrades. */
export const TRANSIT_UPGRADEABLE_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'train_station',
  'grand_central',
  'grand_central_hall',
  'transit_hub',
  'gondola_station',
  'funicular_station',
  'metro_station',
  'transit_depot',
  'ferry_terminal',
  'ferry_transit_hub',
  'parking_garage',
]);

/**
 * Waste facilities whose throughput scales with their level (waste.ts `disposalCapacityPerTick` multiplies by
 * `1 + 0.25 * (level - 1)`). They are not residents-capacity services, but share the paid Lv 1->4 upgrade path.
 */
export const WASTE_UPGRADEABLE_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'compost_yard',
  'recycling_center',
  'incinerator',
  'plasma_gasifier',
]);

export function isUpgradeableWasteFacility(st: StructureType): boolean {
  return WASTE_UPGRADEABLE_STRUCTURES.has(st);
}

/**
 * Campus buildings that are not education stations but still take the paid Lv 1->4 Upgrade: a Dormitory houses more
 * students (and earns more Lore), a Quad and an Athletic Field grow richer and lift Land Value further per level.
 */
export const CAMPUS_UPGRADEABLE_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'campus_dorm',
  'campus_quad',
  'campus_field',
  'student_union',
  'campus_chapel',
]);

export function isUpgradeableCampusBuilding(st: StructureType): boolean {
  return CAMPUS_UPGRADEABLE_STRUCTURES.has(st);
}

/**
 * Deathcare and shelter lots: not residents-capacity services, but what they hold or handle per level (burials in
 * deathcare.ts, beds in homelessness.ts) scales with their level, so they share the paid Lv 1->4 upgrade path.
 */
export const SOCIAL_UPGRADEABLE_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'cemetery',
  'crematorium',
  'homeless_shelter',
  'prison',
  'rehab_center',
  'emergency_shelter',
]);

export function isUpgradeableSocialFacility(st: StructureType): boolean {
  return SOCIAL_UPGRADEABLE_STRUCTURES.has(st);
}

/** Land Value / Lore scale for a Lv 1..4 campus building (x1.0 at Lv 1, +20% per level). */
export function campusLevelScale(level: number): number {
  return 1 + 0.2 * (Math.max(1, Math.min(SERVICE_MAX_LEVEL, Math.round(level || 1))) - 1);
}

export type TransitCorridorKind = 'rail_track' | 'el_rail' | 'subway';

export function isUpgradeableTransitBuilding(st: StructureType): boolean {
  return TRANSIT_UPGRADEABLE_STRUCTURES.has(st);
}

/** Gold cost to upgrade a transit terminal / depot / garage from `level` to `level + 1` (Lv 1..3 -> 2..4). */
export function transitBuildingUpgradeCost(
  st: StructureType,
  level: number,
  lotW = 1,
  lotH = 1
): number {
  const def = STRUCTURE_DEFS[st];
  const base = Math.max(12, def.goldCost + Math.round((def.woodCost + def.stoneCost) / 2));
  const areaRatio = lotAreaRatio(st, lotW, lotH);
  const lotScale = areaRatio <= 1 ? 1 : 1 + (areaRatio - 1) * 0.5;
  const lv = Math.max(1, Math.min(SERVICE_MAX_LEVEL, Math.round(level || 1)));
  return Math.round(base * 2.5 * lv * lotScale);
}

/** Per-tile Gold cost to upgrade a rail track, elevated rail viaduct, or subway tunnel from `currentLevel` to `currentLevel + 1`. */
export function corridorUpgradeCost(
  kind: TransitCorridorKind,
  currentLevel: number
): number {
  const lv = Math.max(1, Math.min(SERVICE_MAX_LEVEL, Math.round(currentLevel || 1)));
  const base = kind === 'el_rail' ? 6 : kind === 'subway' ? 5 : 4;
  return base * lv;
}

/** Gold + stone cost of upgrading one road / bridge tile from `currentLevel` to `currentLevel + 1`. */
export function roadUpgradeCost(currentLevel: number): { gold: number; stone: number } {
  const lv = Math.max(1, Math.min(SERVICE_MAX_LEVEL, Math.round(currentLevel || 1)));
  const next = lv + 1;
  return { stone: next === 2 ? 3 : next === 3 ? 5 : 8, gold: next === 2 ? 3 : next === 3 ? 6 : 10 };
}

/** Upper bound on tiles one segment-wide corridor upgrade touches. */
export const CORRIDOR_SEGMENT_MAX_TILES = 400;

/** Gameplay (pace) years an old save takes to move from the old on/off coverage to the capacity rules. */
export const SERVICE_PHASE_IN_PACE_YEARS = 4;

/** Far strength just past a station's radius, as a share of the station's own ratio. */
export const SERVICE_FAR_EDGE = 0.5;
/** Far strength at SERVICE_FAR_SPAN tiles past the radius and anywhere beyond it in the civ's territory. */
export const SERVICE_FAR_FLOOR = 0.1;
/** Tiles past a station's radius over which far strength falls from SERVICE_FAR_EDGE to SERVICE_FAR_FLOOR. */
export const SERVICE_FAR_SPAN = 24;
/** Land value an occupied home loses per service it gets at 0 strength (scaled by the shortfall; 4 kinds). */
export const SERVICE_LV_DEBT_PER_KIND = 2;
/** Education access a far school gives at 100 far strength (far strength tops out at SERVICE_FAR_EDGE x 100). */
export const SERVICE_FAR_EDU_PEAK = 40;

/** Far strength 0..100 at `past` tiles beyond a station's radius, for a station running at `ratio`. */
export function farStrengthAt(past: number, ratio: number): number {
  const p = past <= 0 ? 0 : past >= SERVICE_FAR_SPAN ? 1 : past / SERVICE_FAR_SPAN;
  const f = SERVICE_FAR_EDGE - (SERVICE_FAR_EDGE - SERVICE_FAR_FLOOR) * p;
  const v = Math.round(ratio * f * 100);
  return v < 1 ? 1 : v;
}

export function isCapacityService(st: StructureType): boolean {
  return SERVICE_BASE_CAPACITY[st] !== undefined;
}

/** A service building's level, 1..4 (tiles default to level 1; the paid Upgrade raises it). */
export function serviceLevel(t: Pick<Tile, 'level'>): number {
  const lv = Math.round(t.level || 1);
  return lv < 1 ? 1 : lv > SERVICE_MAX_LEVEL ? SERVICE_MAX_LEVEL : lv;
}

function resolveStationFootprintSize(
  t: Pick<Tile, 'structure'> & {
    multiTileOrigin?: Tile['multiTileOrigin'];
    multiTileSize?: Tile['multiTileSize'];
    buildingRot?: Tile['buildingRot'];
  }
): { w: number; h: number } {
  if (t.multiTileOrigin) return getMultiTileSize(t);
  if (
    t.multiTileOrigin === undefined &&
    t.multiTileSize &&
    Number.isFinite(t.multiTileSize.w) &&
    Number.isFinite(t.multiTileSize.h) &&
    t.multiTileSize.w >= 1 &&
    t.multiTileSize.h >= 1
  ) {
    return t.multiTileSize;
  }
  return { w: 1, h: 1 };
}

/** Residents this building can serve: base x level x multi-tile lot capacity multiplier x department budget multiplier. */
export function serviceCapacityOf(
  t: Pick<Tile, 'structure' | 'level'> & {
    multiTileOrigin?: Tile['multiTileOrigin'];
    multiTileSize?: Tile['multiTileSize'];
    buildingRot?: Tile['buildingRot'];
  },
  budgetMult: number
): number {
  const base = SERVICE_BASE_CAPACITY[t.structure] ?? 0;
  const sz = resolveStationFootprintSize(t);
  return base * serviceLevel(t) * lotCapacityMult(t.structure, sz.w, sz.h) * budgetMult;
}

/** Gold the paid Upgrade from `level` to `level + 1` costs (1x1 keeps exact `base * 3 * level`). */
export function serviceUpgradeCost(st: StructureType, level: number, lotW = 1, lotH = 1): number {
  const def = STRUCTURE_DEFS[st];
  const base = Math.max(10, def.goldCost + Math.round((def.woodCost + def.stoneCost) / 2));
  const areaRatio = lotAreaRatio(st, lotW, lotH);
  const lotScale = areaRatio <= 1 ? 1 : 1 + (areaRatio - 1) * 0.5;
  return Math.round(base * 3 * level * lotScale);
}

/**
 * Whether a tile is a residential target for school (`education`) and hospital (`health`) service rules:
 * true for residential structures (`house`, `townhouse`, `villa`, `apartment`) and empty residential zones;
 * false for all commercial, industrial, agricultural, utility, civic, road/rail, and unzoned tiles.
 */
export function isResidentialServiceTarget(tile: Pick<Tile, 'structure' | 'zone'>): boolean {
  const zCat = getStructureZoneCategory(tile.structure);
  if (
    zCat === 'residential' ||
    zCat === 'mixed' ||
    tile.structure === 'loft_apartments' ||
    tile.structure === 'eco_arcology'
  ) {
    return true;
  }
  return tile.structure === 'none' && (tile.zone === 'residential' || tile.zone === 'mixed');
}

/**
 * True when a tile is explicitly non-residential (a non-residential structure or commercial/industrial zone).
 * Distinct from `isResidentialServiceTarget` only on empty unzoned tiles (`structure === 'none' && zone === 'none'`),
 * which unit tests may pass directly via `housingRow` stubs.
 */
function isNonResidentialTile(tile: Pick<Tile, 'structure' | 'zone'>): boolean {
  const zCat = getStructureZoneCategory(tile.structure);
  if (
    zCat === 'residential' ||
    zCat === 'mixed' ||
    tile.structure === 'loft_apartments' ||
    tile.structure === 'eco_arcology'
  ) {
    return false;
  }
  return tile.structure !== 'none' || tile.zone === 'commercial' || tile.zone === 'industrial';
}

/**
 * Whether a tile's structure counts in the housing tally at all (owned, built, the primary cell of a multi-tile
 * building). Zoned (RCI) buildings count while still under construction, as before.
 */
export function countsTowardHousing(t: Tile): boolean {
  if (t.ownerCivId === null || t.structure === 'none') return false;
  const isRci = getStructureZoneCategory(t.structure) !== 'none';
  if (!isRci && t.buildProgress < 100) return false;
  return !(
    (t.structure === 'campus_dorm' ||
      isMultiTile2x2(t.structure) ||
      getFixedMultiTileDims(t.structure) !== null ||
      isMegaWonder(t.structure)) &&
    !isMultiTilePrimary(t)
  );
}

/**
 * Housing capacity of one tile, as recalculatePopAndCap counts it (0 when the tile adds no housing: unowned,
 * unfinished non-zoned building, secondary cell of a multi-tile building, ...). `missing` is the tile's utility
 * shortage (evaluateCitySystems passes the value from before it resets the field).
 */
export function tileHousingCapacity(t: Tile, missing: UtilityShortage | undefined = t.missingUtility): number {
  if (!countsTowardHousing(t)) return 0;
  // A closed (vacant) home houses nobody: the civ's cap drops and the existing rule sheds the residents.
  if (isVacant(t)) return 0;
  const def = STRUCTURE_DEFS[t.structure];
  let houseCap = def.housing;
  if (t.structure === 'house') {
    houseCap += (eraWeight(t.structureEra) - 1) * 2 + (t.level - 1) * 3;
  } else if (t.structure === 'townhouse') {
    houseCap += (eraWeight(t.structureEra) - 1) * 2 + (t.level - 1) * 5;
  } else if (t.structure === 'villa') {
    houseCap += (eraWeight(t.structureEra) - 1) * 2 + (t.level - 1) * 4;
  } else if (t.structure === 'apartment') {
    houseCap += (eraWeight(t.structureEra) - 1) * 4 + (t.level - 1) * 8;
  } else if (t.structure === 'shophouse') {
    houseCap += (eraWeight(t.structureEra) - 1) * 2 + (t.level - 1) * 3;
  } else if (t.structure === 'mixed_block') {
    houseCap += (eraWeight(t.structureEra) - 1) * 3 + (t.level - 1) * 6;
  } else if (t.structure === 'mixed_tower') {
    houseCap += (eraWeight(t.structureEra) - 1) * 4 + (t.level - 1) * 10;
  } else if (t.structure === 'campus_dorm') {
    houseCap += (serviceLevel(t) - 1) * 6;
  } else if (def.housing > 0 && t.level > 1) {
    houseCap += (t.level - 1) * 2;
  }
  if (houseCap <= 0) return houseCap;
  if (t.structure === 'campus_dorm' && isMultiTile(t)) {
    // A dormitory block is many halls: housing grows with its lot (2x2 x2.35, 3x3 x4.6, 4x4 x7.75)
    const { w: dw, h: dh } = getMultiTileSize(t);
    houseCap = Math.round(houseCap * (1 + (dw * dh - 1) * 0.45));
  } else if (isMultiTile(t) && !isMegaWonder(t.structure) && getFixedMultiTileDims(t.structure) === null) {
    const { w: mw, h: mh } = getMultiTileSize(t);
    const area = mw * mh;
    if (area >= 16) houseCap = Math.round(houseCap * 1.32);
    else if (area >= 9) houseCap = Math.round(houseCap * 1.22);
    else if (area >= 4) houseCap = Math.round(houseCap * 1.15);
  }
  if (missing === 'road') houseCap = Math.max(2, Math.round(houseCap * 0.55));
  else if (missing === 'water') houseCap = Math.max(3, Math.round(houseCap * 0.72));
  else if (missing === 'power') houseCap = Math.max(4, Math.round(houseCap * 0.78));
  return houseCap;
}

/**
 * How far the capacity rules apply, 0..1 (1 = fully). New worlds: 1. A save from before this feature records a
 * phase-in start on load (WorldState.serviceCapacityPhaseInStartTick) and moves 0 -> 1 over the phase-in span.
 */
export function serviceRulesBlend(ctx: WorldContext): number {
  const w = ctx as { serviceCapacityPhaseInStartTick?: number; paceYearTicks?: number };
  const start = w.serviceCapacityPhaseInStartTick;
  if (start === undefined) return 1;
  const span = Math.max(1, SERVICE_PHASE_IN_PACE_YEARS * Math.max(1, w.paceYearTicks ?? 96));
  const p = (ctx.totalTicks - start) / span;
  return p <= 0 ? 0 : p >= 1 ? 1 : p;
}

/** One station as evaluateCitySystems collects it. */
export interface ServiceStation {
  tile: Tile;
  civId: number;
  kind: ServiceKind;
  radius: number;
  capacity: number;
}

/** Load and capacity of one station after a pass (for the inspector, the advisor and the AI). */
export interface StationLoad {
  kind: ServiceKind;
  civId: number;
  /** Residents in range (shared tiles split between same-kind stations). */
  load: number;
  capacity: number;
  /** min(1, capacity / load), blended by the phase-in; 1 when nobody lives in range. */
  ratio: number;
}

interface ServiceState {
  tiles: Tile[][];
  /** In-radius strength (0 outside every same-kind station's radius). */
  strength: Record<ServiceKind, Uint8Array>;
  /** Far strength, only on the civ's own tiles where `strength` is 0 (0 elsewhere). */
  far: Record<ServiceKind, Uint8Array>;
  /** Land-value debt per occupied tile (SERVICE_LV_DEBT_PER_KIND x shortfall, summed over kinds, blended). */
  lvDebt: Uint8Array;
  stations: Map<number, StationLoad>;
  /** Per civ: residents-weighted health strength 0..1 over the civ's occupied residential housing. */
  healthCoverage: Map<number, number>;
  occupancy: Float32Array;
  /** Residents spread strictly over non-excluded (residential) housing entries for education/health. */
  resOccupancy: Float32Array;
  /** The stations of the last pass (for placement forecasts). */
  stationList: ServiceStation[];
  /** findServiceGap results for this pass, keyed `${civId}:${kind}` (cleared by every pass). */
  gaps: Map<string, ServiceGap | null>;
  /** getServiceCoverage results for this pass (cleared by every pass). */
  coverage: Map<string, number>;
  /** Scratch for computeServiceCapacity: every station's covered tile indices, one kind at a time (grows). */
  covered: Int32Array;
}

const STATE = new WeakMap<object, ServiceState>();

function stateFor(ctx: WorldContext): ServiceState {
  let s = STATE.get(ctx);
  if (!s || s.tiles !== ctx.tiles) {
    s = {
      tiles: ctx.tiles,
      strength: {
        police: s?.strength.police ?? new Uint8Array(TOTAL_TILES),
        fire: s?.strength.fire ?? new Uint8Array(TOTAL_TILES),
        education: s?.strength.education ?? new Uint8Array(TOTAL_TILES),
        health: s?.strength.health ?? new Uint8Array(TOTAL_TILES),
      },
      far: {
        police: s?.far.police ?? new Uint8Array(TOTAL_TILES),
        fire: s?.far.fire ?? new Uint8Array(TOTAL_TILES),
        education: s?.far.education ?? new Uint8Array(TOTAL_TILES),
        health: s?.far.health ?? new Uint8Array(TOTAL_TILES),
      },
      lvDebt: s?.lvDebt ?? new Uint8Array(TOTAL_TILES),
      stations: new Map(),
      healthCoverage: new Map(),
      occupancy: s?.occupancy ?? new Float32Array(TOTAL_TILES),
      resOccupancy: s?.resOccupancy ?? new Float32Array(TOTAL_TILES),
      stationList: [],
      gaps: new Map(),
      coverage: new Map(),
      covered: s?.covered ?? new Int32Array(1 << 16),
    };
    STATE.set(ctx, s);
  }
  return s;
}

/** Housing tiles of one civ, as collected by evaluateCitySystems' seed pass: tile index + capacity. */
export interface HousingEntry {
  idx: number;
  cap: number;
  /**
   * The tile's `builtYear` (0 when unset), recorded by the seed pass that already has the tile in hand, so the
   * oldest-first sort in `fillOccupancy` does not re-read a tile object on every comparison. Absent on hand-built
   * entries (tests): the sort then reads it from the tile, as it always did.
   */
  builtAt?: number;
}

/**
 * Spreads each civ's residents over its housing, oldest buildings first, into `occupancy` (residents per tile index;
 * the grid is zeroed first). Ties in builtYear keep row-major order, so the result is deterministic.
 */
export function fillOccupancy(
  ctx: WorldContext,
  housingByCiv: Map<number, HousingEntry[]>,
  occupancy: Float32Array
): void {
  occupancy.fill(0);
  for (const [civId, entries] of housingByCiv) {
    const civ = ctx.getCiv(civId);
    if (!civ) continue;
    let left = Number.isFinite(civ.residents) ? civ.residents : civ.population;
    if (!(left > 0)) continue;
    const tiles = ctx.tiles;
    const yearOf = (e: HousingEntry): number =>
      e.builtAt !== undefined ? e.builtAt : tiles[(e.idx / MAP_SIZE) | 0][e.idx % MAP_SIZE].builtYear ?? 0;
    const sorted = entries.slice().sort((a, b) => yearOf(a) - yearOf(b) || a.idx - b.idx);
    for (let i = 0; i < sorted.length && left > 0; i++) {
      const take = sorted[i].cap < left ? sorted[i].cap : left;
      occupancy[sorted[i].idx] = take;
      left -= take;
    }
  }
}

/**
 * Owner of every tile as an Int16Array: the civ id, -1 for unowned (null), -2 for a missing owner (undefined, in
 * hand-built test grids), which matches no station, as `ownerCivId === null || === civId` did.
 */
function buildOwnerGrid(tiles: Tile[][]): Int16Array {
  const out = new Int16Array(TOTAL_TILES);
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = 0; x < MAP_SIZE; x++) {
      const o = row[x]?.ownerCivId;
      out[y * MAP_SIZE + x] = o === null ? -1 : o === undefined ? -2 : o;
    }
  }
  return out;
}

/**
 * Computes every service kind's tile strengths and station loads for `ctx` from the collected stations and the
 * housing, and stores them for the getters. Coverage follows the on/off rule it replaces: a station covers tiles in
 * its radius that are unowned or its own civ's.
 */
export function computeServiceCapacity(
  ctx: WorldContext,
  stations: ServiceStation[],
  housingByCiv: Map<number, HousingEntry[]>,
  ownerGrid?: Int16Array
): void {
  const s = stateFor(ctx);
  const occ = s.occupancy;
  fillOccupancy(ctx, housingByCiv, occ);
  const tiles = ctx.tiles;
  const resHousingByCiv = new Map<number, HousingEntry[]>();
  for (const [civId, entries] of housingByCiv) {
    const filtered: HousingEntry[] = [];
    for (const e of entries) {
      const t = tiles[(e.idx / MAP_SIZE) | 0]?.[e.idx % MAP_SIZE];
      if (!t || !isNonResidentialTile(t)) filtered.push(e);
    }
    resHousingByCiv.set(civId, filtered);
  }
  const resOcc = s.resOccupancy;
  fillOccupancy(ctx, resHousingByCiv, resOcc);
  const blend = serviceRulesBlend(ctx);
  s.stationList = stations;
  s.stations.clear();
  s.healthCoverage.clear();
  s.gaps.clear();
  s.coverage.clear();
  // Owner of every tile (-1 = unowned). evaluateCitySystems passes the grid it already filled this call; reading
  // `tiles[y][x].ownerCivId` here instead cost about half of this function, because each read pulls a tile object
  // the CPU no longer has cached. Without a grid (direct callers, tests) one is built from the tiles.
  const owner = ownerGrid ?? buildOwnerGrid(ctx.tiles);
  const coverCount = new Uint16Array(TOTAL_TILES);
  const kinds: ServiceKind[] = ['police', 'fire', 'education', 'health'];
  for (const kind of kinds) {
    const isCivicResOnly = kind === 'education' || kind === 'health';
    const activeOcc = isCivicResOnly ? resOcc : occ;
    const grid = s.strength[kind];
    grid.fill(0);
    s.far[kind].fill(0);
    const list = stations.filter((st) => st.kind === kind);
    if (list.length === 0) continue;
    coverCount.fill(0);
    // 1. Each station's covered tiles, found once into one flat list (station i owns covered[starts[i]..starts[i+1]]),
    //    counting how many same-kind stations cover each tile (to split shared load). Steps 2 and 3 replay the list
    //    in the same dy/dx order the radius walk used, so the sums come out bit-for-bit the same.
    const starts = new Int32Array(list.length + 1);
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      const st = list[i];
      starts[i] = n;
      const rad = st.radius;
      const ox = st.tile.multiTileOrigin?.x ?? st.tile.x;
      const oy = st.tile.multiTileOrigin?.y ?? st.tile.y;
      const sz = getMultiTileSize(st.tile);
      const mw = sz.w;
      const mh = sz.h;
      const civId = st.civId;
      const spanW = mw + 2 * rad;
      const spanH = mh + 2 * rad;
      if (n + spanW * spanH > s.covered.length) {
        const grown = new Int32Array(Math.max(n + spanW * spanH, s.covered.length * 2));
        grown.set(s.covered.subarray(0, n));
        s.covered = grown;
      }
      const covered = s.covered;
      const y0 = oy - rad < 0 ? 0 : oy - rad;
      const y1 = oy + mh - 1 + rad >= MAP_SIZE ? MAP_SIZE - 1 : oy + mh - 1 + rad;
      const x0 = ox - rad < 0 ? 0 : ox - rad;
      const x1 = ox + mw - 1 + rad >= MAP_SIZE ? MAP_SIZE - 1 : ox + mw - 1 + rad;
      for (let ny = y0; ny <= y1; ny++) {
        for (let nx = x0; nx <= x1; nx++) {
          if (!withinFootprintRadius(nx, ny, ox, oy, mw, mh, rad)) continue;
          const nIdx = ny * MAP_SIZE + nx;
          const o = owner[nIdx];
          if (o === -1 || o === civId) {
            covered[n++] = nIdx;
            coverCount[nIdx]++;
          }
        }
      }
    }
    starts[list.length] = n;
    const covered = s.covered;
    // 2. Each station's share of the residents in range, its ratio, then 3. each tile's best strength.
    for (let i = 0; i < list.length; i++) {
      const st = list[i];
      const from = starts[i];
      const to = starts[i + 1];
      let load = 0;
      for (let j = from; j < to; j++) {
        const nIdx = covered[j];
        if (activeOcc[nIdx] > 0) load += activeOcc[nIdx] / coverCount[nIdx];
      }
      const raw = load <= 0 ? 1 : Math.min(1, st.capacity / load);
      const ratio = 1 - blend * (1 - raw);
      const q = Math.max(1, Math.round(ratio * 100));
      const ox = st.tile.multiTileOrigin?.x ?? st.tile.x;
      const oy = st.tile.multiTileOrigin?.y ?? st.tile.y;
      s.stations.set(oy * MAP_SIZE + ox, { kind, civId: st.civId, load, capacity: st.capacity, ratio });
      for (let j = from; j < to; j++) {
        const nIdx = covered[j];
        if (isCivicResOnly && isNonResidentialTile(tiles[(nIdx / MAP_SIZE) | 0][nIdx % MAP_SIZE])) continue;
        if (grid[nIdx] < q) grid[nIdx] = q;
      }
    }
    computeFarStrength(s, kind, list, owner);
  }
  // Land-value debt of every occupied home: the services it gets at under full strength (far or overloaded).
  // Non-residential buildings with housing only pay police/fire debt; education/health debt is residential-only.
  const debt = s.lvDebt;
  debt.fill(0);
  if (blend > 0) {
    const g = s.strength;
    const f = s.far;
    for (let i = 0; i < TOTAL_TILES; i++) {
      const hasOcc = occ[i] > 0;
      const hasResOcc = resOcc[i] > 0;
      if (!hasOcc && !hasResOcc) continue;
      let short = 0;
      if (hasOcc) {
        short += 200 - (g.police[i] || f.police[i]) - (g.fire[i] || f.fire[i]);
      }
      if (hasResOcc) {
        short += 200 - (g.education[i] || f.education[i]) - (g.health[i] || f.health[i]);
      }
      if (short > 0) debt[i] = Math.round(((short / 100) * SERVICE_LV_DEBT_PER_KIND) * blend);
    }
  }
  // Residents-weighted health strength per civ (hospitals' civ-wide health term scales by it), over residential housing.
  const health = s.strength.health;
  const healthFar = s.far.health;
  for (const [civId, entries] of resHousingByCiv) {
    let total = 0;
    let served = 0;
    for (const e of entries) {
      const o = resOcc[e.idx];
      if (o <= 0) continue;
      total += o;
      served += (o * (health[e.idx] || healthFar[e.idx])) / 100;
    }
    const raw = total > 0 ? served / total : 1;
    s.healthCoverage.set(civId, 1 - blend * (1 - raw));
  }
}

/**
 * Far strength of one kind (see the header): each station reaches SERVICE_FAR_SPAN tiles past its radius on its own
 * civ's tiles that no same-kind station covers, then every other tile of a civ with such a station gets the floor of
 * that civ's best-running one. Unowned land gets none (nobody lives there).
 */
function computeFarStrength(s: ServiceState, kind: ServiceKind, list: ServiceStation[], owner: Int16Array): void {
  const isCivicResOnly = kind === 'education' || kind === 'health';
  const tiles = s.tiles;
  const grid = s.strength[kind];
  const far = s.far[kind];
  const bestByCiv = new Map<number, number>();
  for (const st of list) {
    const civId = st.civId;
    if (civId < 0) continue;
    const ox = st.tile.multiTileOrigin?.x ?? st.tile.x;
    const oy = st.tile.multiTileOrigin?.y ?? st.tile.y;
    const sz = getMultiTileSize(st.tile);
    const mw = sz.w;
    const mh = sz.h;
    const ratio = s.stations.get(oy * MAP_SIZE + ox)?.ratio ?? 1;
    if (ratio > (bestByCiv.get(civId) ?? 0)) bestByCiv.set(civId, ratio);
    const rad = st.radius;
    const radSq = rad * rad;
    const outer = rad + SERVICE_FAR_SPAN;
    const outerSq = outer * outer;
    const y0 = oy - outer < 0 ? 0 : oy - outer;
    const y1 = oy + mh - 1 + outer >= MAP_SIZE ? MAP_SIZE - 1 : oy + mh - 1 + outer;
    const x0 = ox - outer < 0 ? 0 : ox - outer;
    const x1 = ox + mw - 1 + outer >= MAP_SIZE ? MAP_SIZE - 1 : ox + mw - 1 + outer;
    for (let ny = y0; ny <= y1; ny++) {
      for (let nx = x0; nx <= x1; nx++) {
        const dSq = distSqToFootprint(nx, ny, ox, oy, mw, mh);
        if (dSq <= radSq || dSq > outerSq) continue;
        const nIdx = ny * MAP_SIZE + nx;
        if (owner[nIdx] !== civId || grid[nIdx] > 0) continue;
        if (isCivicResOnly && isNonResidentialTile(tiles[ny][nx])) continue;
        const v = farStrengthAt(Math.sqrt(dSq) - rad, ratio);
        if (far[nIdx] < v) far[nIdx] = v;
      }
    }
  }
  if (bestByCiv.size === 0) return;
  let lastCiv = -3;
  let lastFloor = 0;
  for (let i = 0; i < TOTAL_TILES; i++) {
    const o = owner[i];
    if (o < 0 || grid[i] > 0) continue;
    if (isCivicResOnly && isNonResidentialTile(tiles[(i / MAP_SIZE) | 0][i % MAP_SIZE])) continue;
    if (o !== lastCiv) {
      lastCiv = o;
      const best = bestByCiv.get(o);
      lastFloor = best === undefined ? 0 : Math.max(1, Math.round(best * SERVICE_FAR_FLOOR * 100));
    }
    if (lastFloor > far[i]) far[i] = lastFloor;
  }
}

/** How a tile is reached by one service after the last pass. */
export type ServiceReach = 'near' | 'far' | 'none';

/**
 * Whether residents on (x, y) have a station of `kind` within its radius ('near'), only further away ('far', at
 * reduced strength), or none at all. 'near' before the first pass wherever the on/off coverage applies.
 */
export function getServiceReach(ctx: WorldContext, kind: ServiceKind, x: number, y: number): ServiceReach {
  if (kind === 'education' || kind === 'health') {
    const t = ctx.tiles[y]?.[x];
    if (!t || isNonResidentialTile(t)) return 'none';
  }
  const s = STATE.get(ctx);
  const i = y * MAP_SIZE + x;
  if (s && s.tiles === ctx.tiles) {
    if (s.strength[kind][i] > 0) return 'near';
    if (s.far[kind][i] > 0) {
      // A multi-tile cell carrying the on/off flag counts as near, like getServiceStrength.
      const t = kind === 'police' || kind === 'fire' ? ctx.tiles[y]?.[x] : undefined;
      if (t && (kind === 'police' ? t.safetyCoverage : t.fireCoverage)) return 'near';
      return 'far';
    }
  }
  return getServiceStrength(ctx, kind, x, y) > 0 ? 'near' : 'none';
}

/**
 * Land-value debt per tile index from the last pass (see SERVICE_LV_DEBT_PER_KIND), or null before the first pass.
 * The grid is reused by the next pass: read it, do not keep it.
 */
export function getServiceLandValueDebtGrid(ctx: WorldContext): Uint8Array | null {
  const s = STATE.get(ctx);
  return s && s.tiles === ctx.tiles ? s.lvDebt : null;
}

/**
 * Adds the education access far schools give (far strength x SERVICE_FAR_EDU_PEAK / 100) into `eduGrid`, a
 * per-tile-index field. No-op before the first pass.
 */
export function addFarEducation(ctx: WorldContext, eduGrid: Float32Array): void {
  const s = STATE.get(ctx);
  if (!s || s.tiles !== ctx.tiles) return;
  const far = s.far.education;
  const tiles = ctx.tiles;
  for (let i = 0; i < TOTAL_TILES; i++) {
    const v = far[i];
    if (v > 0 && !isNonResidentialTile(tiles[(i / MAP_SIZE) | 0][i % MAP_SIZE])) {
      eduGrid[i] += (v * SERVICE_FAR_EDU_PEAK) / 100;
    }
  }
}

/**
 * Strength 0..100 of a service on a tile: the in-radius strength, else the far strength (getServiceReach tells the
 * two apart). Before the first capacity pass on this world (e.g. right after a load) it falls back to the on/off
 * coverage: 100 where covered, else 0.
 */
export function getServiceStrength(ctx: WorldContext, kind: ServiceKind, x: number, y: number): number {
  if (kind === 'education' || kind === 'health') {
    const t = ctx.tiles[y]?.[x];
    if (!t || isNonResidentialTile(t)) return 0;
  }
  const s = STATE.get(ctx);
  if (!s || s.tiles !== ctx.tiles) {
    const t = ctx.tiles[y]?.[x];
    if (!t) return 0;
    if (kind === 'police') return t.safetyCoverage ? 100 : 0;
    if (kind === 'fire') return t.fireCoverage ? 100 : 0;
    return 100;
  }
  const q = s.strength[kind][y * MAP_SIZE + x];
  if (q === 0 && (kind === 'police' || kind === 'fire')) {
    // Covered by the on/off flag but by no station circle: a cell of a multi-tile building whose other cells are in
    // range (the multi-tile sync spreads coverage over the whole footprint), or a flag set by hand. Old value.
    const t = ctx.tiles[y]?.[x];
    if (t && (kind === 'police' ? t.safetyCoverage : t.fireCoverage)) return 100;
  }
  return q > 0 ? q : s.far[kind][y * MAP_SIZE + x];
}

/** Load and capacity of the service building at (x, y) (or any secondary cell of its multi-tile footprint), or undefined. */
export function getStationLoad(ctx: WorldContext, x: number, y: number): StationLoad | undefined {
  const s = STATE.get(ctx);
  if (!s || s.tiles !== ctx.tiles) return undefined;
  const cell = ctx.tiles[y]?.[x];
  const ox = cell?.multiTileOrigin?.x ?? x;
  const oy = cell?.multiTileOrigin?.y ?? y;
  return s.stations.get(oy * MAP_SIZE + ox);
}

/** Every station's load (for the advisor and the AI). Empty before the first pass. */
export function getAllStationLoads(ctx: WorldContext): ReadonlyMap<number, StationLoad> {
  const s = STATE.get(ctx);
  return s && s.tiles === ctx.tiles ? s.stations : new Map();
}

/** Share 0..1 of the civ's residents that hospitals serve at full strength (1 before the first pass). */
export function getHealthCoverage(ctx: WorldContext, civId: number): number {
  const s = STATE.get(ctx);
  if (!s || s.tiles !== ctx.tiles) return 1;
  return s.healthCoverage.get(civId) ?? 1;
}

/**
 * Residents-weighted strength 0..1 of one service over a civ's occupied housing (far homes count at their far
 * strength), for the HUD. 1 before the first pass or when nobody lives in the civ's housing. Cached per pass.
 */
export function getServiceCoverage(ctx: WorldContext, civId: number, kind: ServiceKind): number {
  const s = STATE.get(ctx);
  if (!s || s.tiles !== ctx.tiles) return 1;
  const key = `cov:${civId}:${kind}`;
  const cached = s.coverage.get(key);
  if (cached !== undefined) return cached;
  const occ = kind === 'education' || kind === 'health' ? s.resOccupancy : s.occupancy;
  const grid = s.strength[kind];
  const far = s.far[kind];
  const tiles = ctx.tiles;
  let people = 0;
  let served = 0;
  for (let i = 0; i < TOTAL_TILES; i++) {
    const p = occ[i];
    if (p <= 0 || tiles[(i / MAP_SIZE) | 0][i % MAP_SIZE].ownerCivId !== civId) continue;
    people += p;
    served += p * ((grid[i] || far[i]) / 100);
  }
  const cov = people > 0 ? served / people : 1;
  s.coverage.set(key, cov);
  return cov;
}

/** Residents the last pass placed on a tile (0 before the first pass). */
export function getTileOccupants(ctx: WorldContext, x: number, y: number): number {
  const s = STATE.get(ctx);
  if (!s || s.tiles !== ctx.tiles) return 0;
  return s.occupancy[y * MAP_SIZE + x];
}

/**
 * The station list for computeServiceCapacity, from the per-civ lists evaluateCitySystems collects. Radii are the
 * on/off radii they replace (fire and police 12, schools 10 / 13 / 18 at 100% budget); hospitals reach 10 (was 5).
 */
export function buildServiceStations(
  civById: ReadonlyMap<number, Civilization>,
  fireByCiv: ReadonlyMap<number, Tile[]>,
  policeByCiv: ReadonlyMap<number, Tile[]>,
  hospitalsByCiv: ReadonlyMap<number, Tile[]>,
  eduStations: ReadonlyArray<{ t: Tile; civId: number | null; radius: number; capacityMult?: number }>,
  getExtBonus?: (t: Tile) => { capacityMultAdd: number; radiusAdd: number } | null
): ServiceStation[] {
  const out: ServiceStation[] = [];
  // Radii come from getStructureServiceRadius, the same helper the placement ring draws, so the two always agree.
  const add = (byCiv: ReadonlyMap<number, Tile[]>, kind: ServiceKind, dept: 'firePolice' | 'educationHealth'): void => {
    for (const [civId, list] of byCiv) {
      const civ = civById.get(civId);
      const mult = getDepartmentBudgetMult(civ, dept, kind); // [review-fix] each slider drives only its own service
      for (const tile of list) {
        const sz = getMultiTileSize(tile);
        const ext = getExtBonus?.(tile);
        const radius =
          (getStructureServiceRadius(tile.structure, civ, tile.level, sz.w, sz.h) ?? 6) +
          (ext?.radiusAdd ?? 0);
        out.push({
          tile,
          civId,
          kind,
          radius,
          capacity: serviceCapacityOf(tile, mult) * (1 + (ext?.capacityMultAdd ?? 0)),
        });
      }
    }
  };
  add(fireByCiv, 'fire', 'firePolice');
  add(policeByCiv, 'police', 'firePolice');
  add(hospitalsByCiv, 'health', 'educationHealth');
  for (const e of eduStations) {
    const civId = e.civId ?? -1;
    const mult = getDepartmentBudgetMult(civById.get(civId), 'educationHealth', 'education'); // [review-fix]
    out.push({
      tile: e.t,
      civId,
      kind: 'education',
      radius: e.radius,
      capacity: serviceCapacityOf(e.t, mult) * (e.capacityMult ?? 1),
    });
  }
  return out;
}

/** The service a building provides under the capacity rules, or null. */
export function serviceKindOf(st: StructureType): ServiceKind | null {
  switch (st) {
    case 'police_station':
    case 'police_hq':
    case 'courthouse':
    case 'citadel':
      return 'police';
    case 'fire_station':
    case 'fire_aviation_base':
      return 'fire';
    case 'school':
    case 'high_school':
    case 'library':
    case 'lecture_hall':
    case 'science_hall':
    case 'academy':
    case 'university':
      return 'education';
    case 'hospital':
    case 'neighborhood_clinic':
    case 'medical_research_center':
      return 'health';
    default:
      return null;
  }
}

/** What a station would face if built at (x, y) today: the placement preview's numbers. */
export interface StationForecast {
  kind: ServiceKind;
  radius: number;
  /** Capacity of a new (level 1) building at the civ's current budget. */
  capacity: number;
  /** Residents living in its reach (on tiles it may serve: unowned or its own civ's). */
  residentsInRange: number;
  /** Its share of them, after splitting tiles that same-kind stations already reach. */
  load: number;
  /** Strength it would run at: min(1, capacity / load), blended by the phase-in; 1 with nobody in reach. */
  ratio: number;
  /** Residents in its reach who today get this service at under full strength: who it would help. */
  underservedInRange: number;
}

/**
 * Forecast for a new `structure` of `civ` centred on (x, y), from the last capacity pass. Null when the building is
 * not a capacity service, or no pass has run on this world yet. It splits shared tiles the way the next pass would
 * (each covered resident counted once across the stations reaching them), so it predicts that pass's load exactly
 * as long as nothing else changes. It leaves the existing stations alone: the relief it brings them shows up as
 * `underservedInRange`.
 */
export function forecastServiceStation(
  ctx: WorldContext,
  civ: Civilization,
  structure: StructureType,
  x: number,
  y: number,
  lotW?: number,
  lotH?: number,
  level?: number
): StationForecast | null;
export function forecastServiceStation(
  ctx: WorldContext,
  structure: StructureType,
  x: number,
  y: number,
  lotW?: number,
  lotH?: number,
  level?: number
): StationForecast | null;
export function forecastServiceStation(
  ctx: WorldContext,
  civOrStructure: Civilization | StructureType,
  structureOrX: StructureType | number,
  xOrY: number,
  yOrLotW = 1,
  lotWOrH = 1,
  lotHOrLevel = 1,
  levelOpt = 1
): StationForecast | null {
  let civ: Civilization | undefined;
  let structure: StructureType;
  let x: number;
  let y: number;
  let lotW: number;
  let lotH: number;
  let level: number;
  if (typeof civOrStructure === 'string') {
    civ = ctx.getCiv(ctx.chosenCivId) ?? ctx.civs[0];
    structure = civOrStructure;
    x = structureOrX as number;
    y = xOrY;
    lotW = yOrLotW;
    lotH = lotWOrH;
    level = lotHOrLevel;
  } else {
    civ = civOrStructure;
    structure = structureOrX as StructureType;
    x = xOrY;
    y = yOrLotW;
    lotW = lotWOrH;
    lotH = lotHOrLevel;
    level = levelOpt;
  }
  if (!civ) return null;
  const kind = serviceKindOf(structure);
  if (!kind) return null;
  const s = STATE.get(ctx);
  if (!s || s.tiles !== ctx.tiles) return null;
  const mw = Math.max(1, Math.round(lotW || 1));
  const mh = Math.max(1, Math.round(lotH || 1));
  const lv = Math.max(1, Math.min(SERVICE_MAX_LEVEL, Math.round(level || 1))) as Tile['level'];
  const radius = getStructureServiceRadius(structure, civ, lv, mw, mh);
  if (radius === null) return null;
  const dept = kind === 'police' || kind === 'fire' ? 'firePolice' : 'educationHealth';
  const cx = Math.round(x);
  const cy = Math.round(y);
  const capacity = serviceCapacityOf(
    {
      structure,
      level: lv,
      multiTileOrigin: mw * mh > 1 ? { x: cx, y: cy } : null,
      multiTileSize: mw * mh > 1 ? { w: mw, h: mh } : null,
    },
    getDepartmentBudgetMult(civ, dept, kind) // [review-fix]
  );
  const tiles = ctx.tiles;
  const occ = kind === 'education' || kind === 'health' ? s.resOccupancy : s.occupancy;
  const grid = s.strength[kind];
  const others = s.stationList.filter((st) => st.kind === kind);
  let residentsInRange = 0;
  let load = 0;
  let underservedInRange = 0;
  const y0 = Math.max(0, cy - radius);
  const y1 = Math.min(MAP_SIZE - 1, cy + mh - 1 + radius);
  const x0 = Math.max(0, cx - radius);
  const x1 = Math.min(MAP_SIZE - 1, cx + mw - 1 + radius);
  for (let ny = y0; ny <= y1; ny++) {
    for (let nx = x0; nx <= x1; nx++) {
      if (!withinFootprintRadius(nx, ny, cx, cy, mw, mh, radius)) continue;
      const idx = ny * MAP_SIZE + nx;
      const o = occ[idx];
      if (!(o > 0)) continue;
      const owner = tiles[ny][nx].ownerCivId;
      if (owner !== null && owner !== civ.id) continue;
      residentsInRange += o;
      if (grid[idx] < 100) underservedInRange += o;
      let sharers = 1;
      for (const st of others) {
        if (owner !== null && owner !== st.civId) continue;
        const sox = st.tile.multiTileOrigin?.x ?? st.tile.x;
        const soy = st.tile.multiTileOrigin?.y ?? st.tile.y;
        const ssz = getMultiTileSize(st.tile);
        if (withinFootprintRadius(nx, ny, sox, soy, ssz.w, ssz.h, st.radius)) sharers++;
      }
      load += o / sharers;
    }
  }
  const raw = load <= 0 ? 1 : Math.min(1, capacity / load);
  const ratio = 1 - serviceRulesBlend(ctx) * (1 - raw);
  return { kind, radius, capacity, residentsInRange, load, ratio, underservedInRange };
}

/** Where a civ's residents most lack one service, for the "What to Build Next" advisor. */
export interface ServiceGap {
  kind: ServiceKind;
  /** Residents who get this service at under full strength, weighted by how much they miss (0..residents). */
  underserved: number;
  /** Centre of the worst-served 8x8 block of the civ's housing (with its neighbours): where a new station helps most. */
  focus: { x: number; y: number };
  /** Underserved residents around `focus` (that block and its 8 neighbours). */
  blockUnderserved: number;
  /**
   * The civ's own station of this kind closest to `focus` that reaches it, is overloaded and can still be
   * Upgraded (level < SERVICE_MAX_LEVEL); upgrading it is usually cheaper than a new building. Null when none.
   */
  upgradable: { x: number; y: number; level: number; ratio: number; structure: StructureType } | null;
}

const GAP_BLOCK = 8;
const GAP_BLOCKS_PER_SIDE = Math.ceil(MAP_SIZE / GAP_BLOCK);

/**
 * The civ's biggest gap in one service after the last city-systems pass, or null before the first pass or when
 * every resident is fully served. One scan of the map per civ and kind, cached until the next city-systems pass.
 */
export function findServiceGap(ctx: WorldContext, civId: number, kind: ServiceKind): ServiceGap | null {
  const s = STATE.get(ctx);
  if (!s || s.tiles !== ctx.tiles) return null;
  const key = `${civId}:${kind}`;
  const cached = s.gaps.get(key);
  if (cached !== undefined) return cached;
  const gap = scanServiceGap(s, ctx, civId, kind);
  s.gaps.set(key, gap);
  return gap;
}

function scanServiceGap(s: ServiceState, ctx: WorldContext, civId: number, kind: ServiceKind): ServiceGap | null {
  const isCivicResOnly = kind === 'education' || kind === 'health';
  const occ = isCivicResOnly ? s.resOccupancy : s.occupancy;
  const grid = s.strength[kind];
  const far = s.far[kind];
  const tiles = ctx.tiles;
  const blockUnmet = new Float64Array(GAP_BLOCKS_PER_SIDE * GAP_BLOCKS_PER_SIDE);
  const blockSx = new Float64Array(blockUnmet.length);
  const blockSy = new Float64Array(blockUnmet.length);
  let total = 0;
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const i = y * MAP_SIZE + x;
      const people = occ[i];
      if (people <= 0 || row[x].ownerCivId !== civId) continue;
      if (isCivicResOnly && isNonResidentialTile(row[x])) continue;
      const unmet = people * (1 - (grid[i] || far[i]) / 100);
      if (unmet <= 0) continue;
      total += unmet;
      const b = Math.floor(y / GAP_BLOCK) * GAP_BLOCKS_PER_SIDE + Math.floor(x / GAP_BLOCK);
      blockUnmet[b] += unmet;
      blockSx[b] += unmet * x;
      blockSy[b] += unmet * y;
    }
  }
  if (total <= 0) return null;
  let best = 0;
  for (let b = 1; b < blockUnmet.length; b++) if (blockUnmet[b] > blockUnmet[best]) best = b;
  // Centre on the worst block and its 8 neighbours, so a district split by a block edge is not cut in half.
  const bx = best % GAP_BLOCKS_PER_SIDE;
  const by = Math.floor(best / GAP_BLOCKS_PER_SIDE);
  let near = 0;
  let sx = 0;
  let sy = 0;
  for (let ny = Math.max(0, by - 1); ny <= Math.min(GAP_BLOCKS_PER_SIDE - 1, by + 1); ny++) {
    for (let nx = Math.max(0, bx - 1); nx <= Math.min(GAP_BLOCKS_PER_SIDE - 1, bx + 1); nx++) {
      const b = ny * GAP_BLOCKS_PER_SIDE + nx;
      near += blockUnmet[b];
      sx += blockSx[b];
      sy += blockSy[b];
    }
  }
  const focus = { x: Math.round(sx / near), y: Math.round(sy / near) };
  let upgradable: ServiceGap['upgradable'] = null;
  let bestD = Infinity;
  for (const st of s.stationList) {
    if (st.kind !== kind || st.civId !== civId) continue;
    const t = st.tile;
    const lv = serviceLevel(t);
    if (lv >= SERVICE_MAX_LEVEL || t.buildProgress < 100) continue;
    const ox = t.multiTileOrigin?.x ?? t.x;
    const oy = t.multiTileOrigin?.y ?? t.y;
    const sz = getMultiTileSize(t);
    const load = s.stations.get(oy * MAP_SIZE + ox);
    if (!load || load.ratio >= 0.95) continue;
    const d = distSqToFootprint(focus.x, focus.y, ox, oy, sz.w, sz.h);
    if (d > st.radius * st.radius || d >= bestD) continue;
    bestD = d;
    upgradable = { x: ox, y: oy, level: lv, ratio: load.ratio, structure: t.structure };
  }
  return { kind, underserved: Math.round(total), focus, blockUnderserved: Math.round(near), upgradable };
}
