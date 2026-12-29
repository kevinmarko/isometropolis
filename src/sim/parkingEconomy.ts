/**
 * Active Parking Economy (CS2 + TM:PE style).
 *
 * Pure helpers plus a transient per-world 16x16 TAZ pressure grid (`WeakMap<WorldContext, Float32Array>`),
 * avoiding any Tile bitfield bloat or full-map per-frame scans.
 *
 * Wired directly into `trafficSolver.ts` (`processSolverTile` + `ASSIGN_SLICES`):
 * - Curb stalls come from non-motorway, non-tunnel roads unless `noStreetParking`, `hasBusLane`, or `hasBikeLane`.
 * - Off-street stalls come from `parking_garage` capacity + small building base stalls (reduced 60% by `noParkingMinimums`).
 * - District `parkingFeeTier` and per-garage `parkingFee` overrides translate directly into car Generalized Cost minutes
 *   and capped city parking revenue.
 */
import type { CityDistrict, DistrictParkingFeeTier, Tile, WorldContext } from '../types.ts';
import { getEffectiveRoadStyle, getMultiTileSize, isMultiTilePrimary, lotCapacityMult } from './constants.ts';
import { DISTRICT_PARKING_FEE_DEFS } from './districts.ts';

const TAZ_CELL = 16;
const TAZ_GRID = 16;
const TAZ_COUNT = TAZ_GRID * TAZ_GRID;

const WORLD_PARKING_PRESSURE = new WeakMap<WorldContext, Float32Array>();

/** Curb parking stalls on a single road/bridge tile. Returns 0 when street parking is banned or dedicated. */
export function curbStallsForRoadTile(
  t: Pick<Tile, 'structure' | 'roadStyle' | 'level' | 'isTunnel' | 'hasBusLane' | 'hasBikeLane' | 'noStreetParking'> & {
    elevatedDeck?: Tile['elevatedDeck'];
  }
): number {
  if (t.structure !== 'road' && t.structure !== 'bridge') return 0;
  if (t.isTunnel || t.elevatedDeck?.kind === 'highway') return 0;
  if (t.noStreetParking || t.hasBusLane || t.hasBikeLane) return 0;
  const rs = getEffectiveRoadStyle(t);
  if (
    rs === 'highway' ||
    rs === 'highway_elevated' ||
    rs === 'bus_lane' ||
    rs === 'bus_tram' ||
    rs === 'bike_green'
  ) {
    return 0;
  }
  const base = rs === 'avenue_4lane' || rs === 'tree_avenue' ? 4 : 3;
  const lvBonus = t.level >= 3 ? 1 : 0;
  return base + lvBonus;
}

/** Small off-street parking stalls baked into completed commercial, residential & industrial buildings. */
export function buildingBaseParkingStalls(
  t: Pick<Tile, 'x' | 'y' | 'structure' | 'buildProgress' | 'zone' | 'zoneDensity' | 'multiTileOrigin' | 'multiTileSize'>,
  noParkingMinimums: boolean
): number {
  if (t.structure === 'none' || t.structure === 'road' || t.structure === 'bridge' || t.buildProgress < 80) return 0;
  if (!isMultiTilePrimary(t)) return 0;
  if (t.structure === 'parking_garage') return 0; // counted separately via garageCapacityStalls
  let base = 0;
  if (t.zone === 'commercial' || t.structure === 'office_tower' || t.structure === 'department_store') {
    base = 1;
  } else if (t.zone === 'industrial' || t.structure === 'factory' || t.structure === 'warehouse') {
    base = 2;
  } else if (
    t.zone === 'mixed' ||
    t.structure === 'shophouse' ||
    t.structure === 'mixed_block' ||
    t.structure === 'mixed_tower'
  ) {
    base = (t.zoneDensity ?? 1) >= 3 || t.structure === 'mixed_tower' ? 2 : 1;
  } else if (t.zone === 'residential') {
    base = 1;
  }
  if (base <= 0) return 0;
  return noParkingMinimums ? Math.max(0, base - 1) : base;
}

/** Stall capacity of a completed `parking_garage` tile (scaled by footprint & upgrade level). */
export function garageCapacityStalls(
  t: Pick<Tile, 'x' | 'y' | 'structure' | 'buildProgress' | 'level' | 'multiTileOrigin' | 'multiTileSize'>
): number {
  if (t.structure !== 'parking_garage' || t.buildProgress < 80 || !isMultiTilePrimary(t)) return 0;
  const lv = Math.max(1, Math.min(4, Math.round(t.level || 1)));
  const sz = getMultiTileSize(t);
  return Math.round(75 * lotCapacityMult(t.structure, sz.w, sz.h) * (1 + (lv - 1) * 0.45));
}

/** Effective parking fee (gold) for a district or a specific parking garage tile override. */
export function effectiveParkingFeeGold(
  district: Pick<CityDistrict, 'parkingFeeTier'> | null | undefined,
  garageTile?: Pick<Tile, 'parkingFee'> | null
): 0 | 1 | 2 | 4 {
  if (
    garageTile &&
    (garageTile.parkingFee === 0 ||
      garageTile.parkingFee === 1 ||
      garageTile.parkingFee === 2 ||
      garageTile.parkingFee === 4)
  ) {
    return garageTile.parkingFee;
  }
  const tier: DistrictParkingFeeTier = district?.parkingFeeTier ?? 'free';
  return (DISTRICT_PARKING_FEE_DEFS[tier] ?? DISTRICT_PARKING_FEE_DEFS.free).feeGold;
}

/** Dynamic circling / search time (minutes) based on local parking demand vs supply. */
export function computeParkingSearchMinutes(demand: number, supply: number): number {
  if (demand <= 0) return 1.0;
  const ratio = demand / Math.max(1, supply);
  if (ratio <= 0.9) {
    return 1.0 + ratio * 0.8;
  }
  return Math.min(10.0, 1.72 + Math.pow(ratio - 0.9, 1.3) * 4.5);
}

/** Normalized parking pressure `0..1` for the 3D `'parking'` heatmap lens. */
export function computeParkingPressure01(demand: number, supply: number): number {
  if (demand <= 0) return 0;
  const ratio = demand / Math.max(1, supply);
  if (ratio <= 0.25) return 0;
  return Math.max(0, Math.min(1, 1 - Math.exp(-(ratio - 0.25) / 0.85)));
}

/** Store the chosen civ's 16x16 TAZ parking pressure grid (transient, zero Tile allocation). */
export function recordCivParkingPressureGrid(ctx: WorldContext, tazPressure: Float32Array): void {
  let buf = WORLD_PARKING_PRESSURE.get(ctx);
  if (!buf || buf.length !== TAZ_COUNT) {
    buf = new Float32Array(TAZ_COUNT);
    WORLD_PARKING_PRESSURE.set(ctx, buf);
  }
  buf.set(tazPressure);
}

/** Bilinear O(1) lookup for the 3D `'parking'` heatmap lens (eliminates hard 16x16 TAZ seams). */
export function getTileParkingPressure(
  ctx: WorldContext | null | undefined,
  tx: number,
  ty: number
): number {
  if (!ctx) return 0;
  const buf = WORLD_PARKING_PRESSURE.get(ctx);
  if (!buf) return 0;
  const fx = (tx + 0.5) / TAZ_CELL - 0.5;
  const fy = (ty + 0.5) / TAZ_CELL - 0.5;
  const gx0 = Math.max(0, Math.min(TAZ_GRID - 1, Math.floor(fx)));
  const gy0 = Math.max(0, Math.min(TAZ_GRID - 1, Math.floor(fy)));
  const gx1 = Math.min(TAZ_GRID - 1, gx0 + 1);
  const gy1 = Math.min(TAZ_GRID - 1, gy0 + 1);
  const ux = Math.max(0, Math.min(1, fx - gx0));
  const uy = Math.max(0, Math.min(1, fy - gy0));
  const top = (buf[gy0 * TAZ_GRID + gx0] ?? 0) * (1 - ux) + (buf[gy0 * TAZ_GRID + gx1] ?? 0) * ux;
  const bot = (buf[gy1 * TAZ_GRID + gx0] ?? 0) * (1 - ux) + (buf[gy1 * TAZ_GRID + gx1] ?? 0) * ux;
  return top * (1 - uy) + bot * uy;
}

/** Cap on parking fee gold credited per macro tick so aggressive fee spam cannot break treasury balance. */
export const MAX_PARKING_GOLD_PER_TICK = 45;
