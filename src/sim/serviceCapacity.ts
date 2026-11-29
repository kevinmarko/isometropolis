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
 * Results live in per-world grids here (not on tiles): nothing to clear when a station goes away, no tile-shape or
 * save-format change. Readers use the getters below, which fall back to the on/off coverage before the first pass.
 */
import {
  STRUCTURE_DEFS,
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
} from './constants.ts';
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
  courthouse: 1200,
  citadel: 1200,
  fire_station: 1500,
  school: 900,
  academy: 1800,
  university: 3500,
  hospital: 1000,
};

export const SERVICE_MAX_LEVEL = 3;

/** Gameplay (pace) years an old save takes to move from the old on/off coverage to the capacity rules. */
export const SERVICE_PHASE_IN_PACE_YEARS = 4;

export function isCapacityService(st: StructureType): boolean {
  return SERVICE_BASE_CAPACITY[st] !== undefined;
}

/** A service building's level, 1..3 (tiles default to level 1; the paid Upgrade raises it). */
export function serviceLevel(t: Pick<Tile, 'level'>): number {
  const lv = Math.round(t.level || 1);
  return lv < 1 ? 1 : lv > SERVICE_MAX_LEVEL ? SERVICE_MAX_LEVEL : lv;
}

/** Residents this building can serve: base x level x department budget multiplier. */
export function serviceCapacityOf(t: Pick<Tile, 'structure' | 'level'>, budgetMult: number): number {
  const base = SERVICE_BASE_CAPACITY[t.structure] ?? 0;
  return base * serviceLevel(t) * budgetMult;
}

/** Gold the paid Upgrade from `level` to `level + 1` costs. */
export function serviceUpgradeCost(st: StructureType, level: number): number {
  const def = STRUCTURE_DEFS[st];
  const base = Math.max(10, def.goldCost + Math.round((def.woodCost + def.stoneCost) / 2));
  return base * 3 * level;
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
    (isMultiTile2x2(t.structure) || getFixedMultiTileDims(t.structure) !== null || isMegaWonder(t.structure)) &&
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
  } else if (def.housing > 0 && t.level > 1) {
    houseCap += (t.level - 1) * 2;
  }
  if (houseCap <= 0) return houseCap;
  if (isMultiTile(t) && !isMegaWonder(t.structure) && getFixedMultiTileDims(t.structure) === null) {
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
  strength: Record<ServiceKind, Uint8Array>;
  stations: Map<number, StationLoad>;
  /** Per civ: residents-weighted health strength 0..1 over the civ's occupied housing. */
  healthCoverage: Map<number, number>;
  occupancy: Float32Array;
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
      stations: new Map(),
      healthCoverage: new Map(),
      occupancy: s?.occupancy ?? new Float32Array(TOTAL_TILES),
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
    const yearOf = (e: HousingEntry): number => tiles[(e.idx / MAP_SIZE) | 0][e.idx % MAP_SIZE].builtYear ?? 0;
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
    const grid = s.strength[kind];
    grid.fill(0);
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
      const radSq = rad * rad;
      const cx = st.tile.x;
      const cy = st.tile.y;
      const civId = st.civId;
      const side = 2 * rad + 1;
      if (n + side * side > s.covered.length) {
        const grown = new Int32Array(Math.max(n + side * side, s.covered.length * 2));
        grown.set(s.covered.subarray(0, n));
        s.covered = grown;
      }
      const covered = s.covered;
      for (let dy = -rad; dy <= rad; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= MAP_SIZE) continue;
        for (let dx = -rad; dx <= rad; dx++) {
          const nx = cx + dx;
          if (nx < 0 || nx >= MAP_SIZE || dx * dx + dy * dy > radSq) continue;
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
        if (occ[nIdx] > 0) load += occ[nIdx] / coverCount[nIdx];
      }
      const raw = load <= 0 ? 1 : Math.min(1, st.capacity / load);
      const ratio = 1 - blend * (1 - raw);
      const q = Math.max(1, Math.round(ratio * 100));
      s.stations.set(st.tile.y * MAP_SIZE + st.tile.x, { kind, civId: st.civId, load, capacity: st.capacity, ratio });
      for (let j = from; j < to; j++) {
        const nIdx = covered[j];
        if (grid[nIdx] < q) grid[nIdx] = q;
      }
    }
  }
  // Residents-weighted health strength per civ (hospitals' civ-wide health term scales by it).
  const health = s.strength.health;
  for (const [civId, entries] of housingByCiv) {
    let total = 0;
    let served = 0;
    for (const e of entries) {
      const o = occ[e.idx];
      if (o <= 0) continue;
      total += o;
      served += (o * health[e.idx]) / 100;
    }
    const raw = total > 0 ? served / total : 1;
    s.healthCoverage.set(civId, 1 - blend * (1 - raw));
  }
}

/**
 * Strength 0..100 of a service on a tile. Before the first capacity pass on this world (e.g. right after a load)
 * it falls back to the on/off coverage: 100 where covered, else 0.
 */
export function getServiceStrength(ctx: WorldContext, kind: ServiceKind, x: number, y: number): number {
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
  return q;
}

/** Load and capacity of the service building at (x, y), or undefined if it is not one (or no pass ran yet). */
export function getStationLoad(ctx: WorldContext, x: number, y: number): StationLoad | undefined {
  const s = STATE.get(ctx);
  if (!s || s.tiles !== ctx.tiles) return undefined;
  return s.stations.get(y * MAP_SIZE + x);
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
 * Share 0..1 of a civ's residents served at full strength by one service (residents-weighted strength over its
 * occupied housing), for the HUD. 1 before the first pass or when nobody lives in the civ's housing. Cached per pass.
 */
export function getServiceCoverage(ctx: WorldContext, civId: number, kind: ServiceKind): number {
  const s = STATE.get(ctx);
  if (!s || s.tiles !== ctx.tiles) return 1;
  const key = `cov:${civId}:${kind}`;
  const cached = s.coverage.get(key);
  if (cached !== undefined) return cached;
  const occ = s.occupancy;
  const grid = s.strength[kind];
  const tiles = ctx.tiles;
  let people = 0;
  let served = 0;
  for (let i = 0; i < TOTAL_TILES; i++) {
    const p = occ[i];
    if (p <= 0 || tiles[(i / MAP_SIZE) | 0][i % MAP_SIZE].ownerCivId !== civId) continue;
    people += p;
    served += p * (grid[i] / 100);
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
  eduStations: ReadonlyArray<{ t: Tile; civId: number | null; radius: number }>
): ServiceStation[] {
  const out: ServiceStation[] = [];
  // Radii come from getStructureServiceRadius, the same helper the placement ring draws, so the two always agree.
  const add = (byCiv: ReadonlyMap<number, Tile[]>, kind: ServiceKind, dept: 'firePolice' | 'educationHealth'): void => {
    for (const [civId, list] of byCiv) {
      const civ = civById.get(civId);
      const mult = getDepartmentBudgetMult(civ, dept);
      for (const tile of list) {
        const radius = getStructureServiceRadius(tile.structure, civ, tile.level) ?? 6;
        out.push({ tile, civId, kind, radius, capacity: serviceCapacityOf(tile, mult) });
      }
    }
  };
  add(fireByCiv, 'fire', 'firePolice');
  add(policeByCiv, 'police', 'firePolice');
  add(hospitalsByCiv, 'health', 'educationHealth');
  for (const e of eduStations) {
    const civId = e.civId ?? -1;
    const mult = getDepartmentBudgetMult(civById.get(civId), 'educationHealth');
    out.push({ tile: e.t, civId, kind: 'education', radius: e.radius, capacity: serviceCapacityOf(e.t, mult) });
  }
  return out;
}

/** The service a building provides under the capacity rules, or null. */
export function serviceKindOf(st: StructureType): ServiceKind | null {
  switch (st) {
    case 'police_station':
    case 'courthouse':
    case 'citadel':
      return 'police';
    case 'fire_station':
      return 'fire';
    case 'school':
    case 'academy':
    case 'university':
      return 'education';
    case 'hospital':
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
  y: number
): StationForecast | null {
  const kind = serviceKindOf(structure);
  if (!kind) return null;
  const s = STATE.get(ctx);
  if (!s || s.tiles !== ctx.tiles) return null;
  const radius = getStructureServiceRadius(structure, civ);
  if (radius === null) return null;
  const dept = kind === 'police' || kind === 'fire' ? 'firePolice' : 'educationHealth';
  const capacity = serviceCapacityOf({ structure, level: 1 }, getDepartmentBudgetMult(civ, dept));
  const tiles = ctx.tiles;
  const occ = s.occupancy;
  const grid = s.strength[kind];
  const others = s.stationList.filter((st) => st.kind === kind);
  const cx = Math.round(x);
  const cy = Math.round(y);
  const radSq = radius * radius;
  let residentsInRange = 0;
  let load = 0;
  let underservedInRange = 0;
  for (let dy = -radius; dy <= radius; dy++) {
    const ny = cy + dy;
    if (ny < 0 || ny >= MAP_SIZE) continue;
    for (let dx = -radius; dx <= radius; dx++) {
      const nx = cx + dx;
      if (nx < 0 || nx >= MAP_SIZE || dx * dx + dy * dy > radSq) continue;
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
        const ex = nx - st.tile.x;
        const ey = ny - st.tile.y;
        if (ex * ex + ey * ey <= st.radius * st.radius) sharers++;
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
  const occ = s.occupancy;
  const grid = s.strength[kind];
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
      const unmet = people * (1 - grid[i] / 100);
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
    const load = s.stations.get(t.y * MAP_SIZE + t.x);
    if (!load || load.ratio >= 0.95) continue;
    const d = (t.x - focus.x) ** 2 + (t.y - focus.y) ** 2;
    if (d > st.radius * st.radius || d >= bestD) continue;
    bestD = d;
    upgradable = { x: t.x, y: t.y, level: lv, ratio: load.ratio, structure: t.structure };
  }
  return { kind, underserved: Math.round(total), focus, blockUnderserved: Math.round(near), upgradable };
}
