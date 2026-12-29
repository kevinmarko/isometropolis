import { getMultiTileSize, isMultiTilePrimary } from '../../sim/constants.ts';
import { isAbandonedLook } from '../../sim/vacancy.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import { Tile } from '../../types.ts';
import { HIGHWAY_DECK_H, ROAD_LIFT, groundHeightAt, tileBaseY } from '../coords3d.ts';
import { isOverpassTile, overpassLift } from '../roads/overpassGeometry.ts';
import { computeRoadTileTopology, getBridgeSpanInfo, getRoadDeckHeightAt, surfaceRoadYAt } from '../roads/splines.ts';
import { SUNKEN_HIGHWAY_DEPTH } from '../roads/sunkenHighway.ts';

export const MAX_LAMP_POOLS = 16384;
/** Drawn pool width as a fraction of the placement diameter. */
export const LAMP_POOL_SPREAD = 0.8;
/** Minimum spacing of lamp-pool rebuilds while chunk rebuilds are still queued (see Renderer3D.render). */
export const LAMP_POOL_REBUILD_MIN_MS = 250;

export const LAMP_WARM: readonly [number, number, number] = [1.0, 0.55, 0.18];
export const LAMP_WARM_SOFT: readonly [number, number, number] = [0.65, 0.36, 0.12];
export const LAMP_COOL: readonly [number, number, number] = [0.62, 0.76, 0.96];
/** Dim, warm amber oil/gas-lantern spill for unpowered historic cobblestone streets, canals & wooden bridges. */
export const LAMP_OIL: readonly [number, number, number] = [0.48, 0.22, 0.06];

export interface LampPoolPlacement {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  diameter: number;
  color: readonly [number, number, number];
  tier: 1 | 2;
}

export interface LampPoolCollectionResult {
  pools: LampPoolPlacement[];
  tier1Total: number;
  tier2Total: number;
  truncated: boolean;
}

type LampPoolSurface = 'ground' | 'bridge' | 'highway' | 'overpass' | 'fixed';

const COMMERCIAL_PLAZA_LAMP_STRUCTS = new Set<string>([
  'emporium',
  'market',
  'tavern',
  'bank',
  'jazz_club',
  'izakaya_alley',
  'rooftop_bar',
  'karaoke_tower',
  'nightclub',
  'cabaret_theater',
  'night_market',
  'neon_casino',
  'pool_hall',
  'card_room',
  'gay_bar',
]);

const CIVIC_LANDMARK_LAMP_STRUCTS = new Set<string>([
  'courthouse',
  'museum',
  'art_museum',
  'natural_history_museum',
  'cathedral',
  'service_plaza',
  'amphitheater',
  'grand_central',
  'town_hall',
  'opera_house',
  'train_station',
  'ferry_terminal',
  'cargo_seaport',
  'stadium',
  'arena',
  'post_office',
  'hospital',
  'cemetery',
  'crematorium',
  'homeless_shelter',
  'school',
  'high_school',
  'university',
  'library',
  'academy',
  'science_hall',
  'campus_dorm',
  'campus_quad',
  'campus_field',
  'student_union',
  'lecture_hall',
  'campus_chapel',
  'fire_station',
  'police_station',
  'transit_depot',
  'metro_station',
  'mayors_manor',
  'mayors_statue',
  'botanical_dome',
  'stock_exchange',
  'observation_tower',
  'lighthouse',
  'shrine',
  'war_memorial',
  'sovereign_monument',
  'commemorative_plaza',
  'fishing_wharf',
  'hydro_dam',
  'transit_portal',
  'neighborhood_clinic',
  'medical_research_center',
  'emergency_ops_center',
  'early_warning_radar',
  'emergency_shelter',
  'fire_aviation_base',
  'police_hq',
  'ski_resort',
  'thermal_spa',
  'hilltop_observatory',
  'broadcast_tower',
  'embassy',
  'convention_center',
  'vertical_farm',
  'desalination_plant',
  'fusion_reactor',
  'cinema',
  'aquatics_center',
  'public_bathhouse',
  'botanical_conservatory',
]);

export function isLotLit(t: Tile): boolean {
  return (
    (t.buildProgress ?? 100) >= 100 &&
    t.powered !== false &&
    t.missingUtility !== 'power' &&
    !isAbandonedLook(t) &&
    !(t.maxHp > 0 && t.hp < t.maxHp * 0.45)
  );
}

function forEachLampPoolCandidate(
  tiles: Tile[][],
  emit: (
    tier: 1 | 2,
    lx: number,
    lz: number,
    diameter: number,
    surface: LampPoolSurface,
    color: readonly [number, number, number],
    fixedY?: number
  ) => void
): void {
  const mapH = tiles.length;
  const mapW = tiles[0]?.length ?? 0;
  for (let ty = 0; ty < mapH; ty++) {
    const row = tiles[ty];
    if (!row) continue;
    for (let tx = 0; tx < mapW; tx++) {
      const t = row[tx];
      if (!t) continue;
      if (t.isTunnel || (t.tunnelTube && !t.tunnelTube.isPortal)) continue;
      const st = t.structure;
      const powered = t.powered !== false;

      if (st === 'highway_interchange') {
        if (powered && isMultiTilePrimary(t)) {
          const { w, h } = getMultiTileSize(t);
          emit(1, tx + w * 0.5, ty + h * 0.5, 2.6, 'fixed', LAMP_COOL, tileBaseY(t) + HIGHWAY_DECK_H + 0.04);
        }
        continue;
      }
      if (st === 'highway_ramp' || (t.elevatedDeck?.isRamp && t.elevatedDeck.kind !== 'el_rail')) {
        if (powered) emit(1, tx + 0.5, ty + 0.5, 1.75, 'highway', LAMP_COOL);
        continue;
      }
      if (t.elevatedDeck?.kind === 'highway') {
        if (powered) {
          const pOff = t.elevatedDeck.partnerOffset;
          if (pOff && (pOff.x !== 0 || pOff.y !== 0)) {
            if (pOff.x >= 0 && pOff.y >= 0 && (tx + ty) % 2 === 0) {
              const isNS = pOff.x !== 0;
              const seamX = isNS ? tx + 1.0 : tx + 0.5;
              const seamZ = isNS ? ty + 0.5 : ty + 1.0;
              emit(1, seamX, seamZ, 2.35, 'highway', LAMP_COOL);
            }
          } else if ((tx + ty) % 2 === 0) {
            emit(1, tx + 0.5, ty + 0.5, 1.95, 'highway', LAMP_COOL);
          }
        }
      }

      if (st === 'none') continue;
      if (st === 'road') {
        if (t.sunkenHighway) {
          if (t.parkCapStyle) {
            if (powered && (tx + ty) % 2 === 0) emit(1, tx + 0.5, ty + 0.5, 1.75, 'ground', LAMP_WARM);
          } else if (powered && (tx + ty) % 2 === 0) {
            emit(1, tx + 0.5, ty + 0.5, 1.85, 'fixed', LAMP_COOL, tileBaseY(t) - SUNKEN_HIGHWAY_DEPTH + 0.036);
          }
          continue;
        }
        const rs = t.roadStyle ?? 'cobble';
        if (rs === 'cobble') {
          if (powered) {
            emit(1, tx + 0.16, ty + 0.16, 1.15, 'ground', LAMP_WARM);
            emit(2, tx + 0.84, ty + 0.84, 1.15, 'ground', LAMP_WARM);
          } else if ((tx + ty) % 2 === 0) {
            emit(2, tx + 0.16, ty + 0.16, 0.88, 'ground', LAMP_OIL);
          }
        } else if (!powered) {
          // Modern electric streets/avenues/highways go dark without grid power
        } else if (rs === 'street') {
          if ((tx + ty) % 2 === 0) {
            emit(1, tx + 0.18, ty + 0.18, 1.85, 'ground', LAMP_WARM);
          } else {
            emit(2, tx + 0.82, ty + 0.82, 1.45, 'ground', LAMP_WARM_SOFT);
          }
        } else if (rs === 'one_way' && (tx + ty) % 2 === 0) {
          emit(1, tx + 0.82, ty + 0.18, 1.85, 'ground', LAMP_WARM);
        } else if (rs === 'tree_avenue' && (tx + ty) % 2 === 0) {
          emit(1, tx + 0.5, ty + 0.5, 2.05, 'ground', LAMP_WARM);
        } else if (rs === 'bus_tram' && (tx + ty) % 2 === 0) {
          emit(1, tx + 0.5, ty + 0.5, 2.05, 'ground', LAMP_WARM);
        } else if (rs === 'avenue_4lane' && (tx + ty) % 2 === 1) {
          emit(1, tx + 0.5, ty + 0.5, 2.1, 'ground', LAMP_WARM);
        } else if (rs === 'highway' && (tx + ty) % 2 === 0) {
          const isOver = isOverpassTile(t) || overpassLift(tiles, tx + 0.5, ty + 0.5) > 0.01;
          if (isOver) {
            emit(1, tx + 0.5, ty + 0.5, 2.05, 'overpass', LAMP_COOL);
          } else {
            emit(1, tx + 0.5, ty + 0.5, 1.95, 'ground', LAMP_COOL);
          }
        }
      } else if (st === 'pedestrian_street') {
        if (powered) {
          emit(1, tx + 0.78, ty + 0.22, 1.85, 'ground', LAMP_WARM);
        } else if ((tx + ty) % 2 === 0) {
          emit(2, tx + 0.78, ty + 0.22, 0.9, 'ground', LAMP_OIL);
        }
      } else if (st === 'roundabout') {
        if (powered) {
          emit(1, tx + 0.5, ty + 0.5, 2.3, 'ground', LAMP_WARM);
        } else if ((t.roadStyle ?? 'cobble') === 'cobble') {
          emit(2, tx + 0.5, ty + 0.5, 1.05, 'ground', LAMP_OIL);
        }
      } else if (st === 'toll_booth') {
        if (powered) emit(1, tx + 0.5, ty + 0.5, 2.1, 'ground', LAMP_COOL);
      } else if ((st === 'canal' || st === 'canal_footbridge') && (tx + ty) % 2 === 0) {
        const m = computeRoadTileTopology(tiles, tx, ty).canalMask;
        if ((m & 1) === 0 || (m & 8) === 0) {
          emit(powered ? 1 : 2, tx + 0.18, ty + 0.18, powered ? 1.7 : 0.9, 'fixed', powered ? LAMP_WARM : LAMP_OIL, tileBaseY(t) + 0.062);
        }
      } else if (st === 'drawbridge' || (st === 'bridge' && t.bridgeKind === 'drawbridge')) {
        if (powered) {
          const info = getBridgeSpanInfo(tiles, tx, ty);
          const latCount = info.latMax - info.latMin + 1;
          if (latCount < 2 || info.isLatPrimary) {
            const latCenter =
              latCount >= 2 ? (info.latMin + info.latMax + 1) * 0.5 : info.axis === 'EW' ? ty + 0.5 : tx + 0.5;
            const lx = info.axis === 'EW' ? tx + 0.5 : latCenter;
            const lz = info.axis === 'EW' ? latCenter : ty + 0.5;
            const isHwyBridge = t.roadStyle === 'highway' || t.roadStyle === 'highway_elevated';
            const col = isHwyBridge ? LAMP_COOL : LAMP_WARM;
            if (t.drawbridgeOpen) {
              if (info.spanLen >= 3 && (info.indexInSpan === 0 || info.indexInSpan === info.spanLen - 1)) {
                emit(1, lx, lz, 1.75, 'bridge', col);
              }
            } else {
              emit(1, lx, lz, 1.85, 'bridge', col);
            }
          }
        }
      } else if (st === 'bridge') {
        const isHistoricBridge = t.bridgeKind === 'stone_arch' || t.bridgeKind === 'covered_bridge';
        if (powered) {
          const info = getBridgeSpanInfo(tiles, tx, ty);
          const latCount = info.latMax - info.latMin + 1;
          const isHwyBridge = t.roadStyle === 'highway' || t.roadStyle === 'highway_elevated';
          const col = isHwyBridge ? LAMP_COOL : LAMP_WARM;
          if (t.bridgeKind === 'suspension' && latCount >= 2) {
            if (info.isLatPrimary && info.indexInSpan % 2 === 0) {
              const latCenter = (info.latMin + info.latMax + 1) * 0.5;
              const lx = info.axis === 'EW' ? tx + 0.5 : latCenter;
              const lz = info.axis === 'EW' ? latCenter : ty + 0.5;
              emit(1, lx, lz, 2.4, 'bridge', col);
            }
          } else if ((tx + ty) % 2 === 0) {
            emit(1, tx + 0.5, ty + 0.5, 1.85, 'bridge', col);
          }
        } else if (isHistoricBridge && (tx + ty) % 2 === 0) {
          emit(2, tx + 0.5, ty + 0.5, 0.95, 'bridge', LAMP_OIL);
        }
      } else if (st === 'park') {
        if ((tx + ty) % 2 === 0 && isLotLit(t)) {
          emit(1, tx + 0.5, ty + 0.5, 1.75, 'ground', LAMP_WARM);
        }
      } else if (COMMERCIAL_PLAZA_LAMP_STRUCTS.has(st) || CIVIC_LANDMARK_LAMP_STRUCTS.has(st)) {
        if (isMultiTilePrimary(t) && isLotLit(t)) {
          const { w, h } = getMultiTileSize(t);
          const isPlaza = COMMERCIAL_PLAZA_LAMP_STRUCTS.has(st);
          const diameter = isPlaza ? (w > 1 || h > 1 ? 2.2 : 1.75) : w > 1 || h > 1 ? 2.45 : 1.85;
          const col = st === 'service_plaza' ? LAMP_COOL : LAMP_WARM;
          emit(1, tx + w * 0.5, ty + h * 0.5, diameter, 'fixed', col, tileBaseY(t) + 0.046);
        }
      }
    }
  }
}

const LAMP_SURFACES: readonly LampPoolSurface[] = ['ground', 'bridge', 'highway', 'overpass', 'fixed'];
export const LAMP_COLORS: readonly (readonly [number, number, number])[] = [LAMP_WARM, LAMP_WARM_SOFT, LAMP_COOL, LAMP_OIL];
const lampColorIndex = (c: readonly [number, number, number]): number =>
  c === LAMP_WARM ? 0 : c === LAMP_WARM_SOFT ? 1 : c === LAMP_COOL ? 2 : 3;

class LampCandidateBuffer {
  n = 0;
  tier1 = 0;
  tier2 = 0;
  tier: Uint8Array = new Uint8Array(1024);
  surface: Uint8Array = new Uint8Array(1024);
  color: Uint8Array = new Uint8Array(1024);
  x: Float64Array = new Float64Array(1024);
  z: Float64Array = new Float64Array(1024);
  diameter: Float64Array = new Float64Array(1024);
  fixedY: Float64Array = new Float64Array(1024);

  reset(): void {
    this.n = 0;
    this.tier1 = 0;
    this.tier2 = 0;
  }

  private grow(): void {
    const cap = this.tier.length * 2;
    const g8 = (a: Uint8Array): Uint8Array => {
      const b = new Uint8Array(cap);
      b.set(a);
      return b;
    };
    const g64 = (a: Float64Array): Float64Array => {
      const b = new Float64Array(cap);
      b.set(a);
      return b;
    };
    this.tier = g8(this.tier);
    this.surface = g8(this.surface);
    this.color = g8(this.color);
    this.x = g64(this.x);
    this.z = g64(this.z);
    this.diameter = g64(this.diameter);
    this.fixedY = g64(this.fixedY);
  }

  readonly push = (
    tier: 1 | 2,
    lx: number,
    lz: number,
    diameter: number,
    surface: LampPoolSurface,
    color: readonly [number, number, number],
    fixedY?: number
  ): void => {
    if (this.n >= this.tier.length) this.grow();
    const i = this.n++;
    this.tier[i] = tier;
    this.x[i] = lx;
    this.z[i] = lz;
    this.diameter[i] = diameter;
    this.surface[i] = surface === 'fixed' && fixedY === undefined ? 0 : LAMP_SURFACES.indexOf(surface);
    this.color[i] = lampColorIndex(color);
    this.fixedY[i] = fixedY ?? 0;
    if (tier === 1) this.tier1++;
    else this.tier2++;
  };
}

export interface LampPoolSoA {
  count: number;
  x: Float64Array;
  y: Float64Array;
  z: Float64Array;
  nx: Float64Array;
  ny: Float64Array;
  nz: Float64Array;
  diameter: Float64Array;
  color: Uint8Array;
  tier: Uint8Array;
}

function ensureLampSoA(out: LampPoolSoA | null, n: number): LampPoolSoA {
  if (out && out.x.length >= n) return out;
  const cap = Math.max(n, 16);
  return {
    count: 0,
    x: new Float64Array(cap),
    y: new Float64Array(cap),
    z: new Float64Array(cap),
    nx: new Float64Array(cap),
    ny: new Float64Array(cap),
    nz: new Float64Array(cap),
    diameter: new Float64Array(cap),
    color: new Uint8Array(cap),
    tier: new Uint8Array(cap),
  };
}

const _lampCandidates = new LampCandidateBuffer();

export function collectLampPoolsInto(
  tiles: Tile[][],
  mesh: TerrainMeshCache,
  maxPools: number,
  outBuf: LampPoolSoA | null
): { out: LampPoolSoA; tier1Total: number; tier2Total: number; truncated: boolean } {
  const cap = Number.isFinite(maxPools) ? Math.max(0, Math.floor(maxPools)) : MAX_LAMP_POOLS;
  const cand = _lampCandidates;
  cand.reset();
  forEachLampPoolCandidate(tiles, cand.push);
  const tier1Total = cand.tier1;
  const tier2Total = cand.tier2;
  const total = tier1Total + tier2Total;
  const truncated = total > cap;
  const out = ensureLampSoA(outBuf, Math.min(cap, total));
  out.count = 0;
  if (cap === 0 || total === 0) return { out, tier1Total, tier2Total, truncated };

  const budget1 = tier1Total <= cap ? tier1Total : cap;
  const budget2 = tier1Total <= cap ? Math.min(tier2Total, cap - tier1Total) : 0;
  let acc1 = 0;
  let acc2 = 0;

  const sampleSurfaceY = (surface: number, x: number, z: number): number => {
    if (surface === 1) return getRoadDeckHeightAt(mesh, tiles, x, z, 'bridge') + 0.04;
    if (surface === 2) return getRoadDeckHeightAt(mesh, tiles, x, z, 'highway') + 0.04;
    if (surface === 3) return surfaceRoadYAt(mesh, tiles, x, z) + overpassLift(tiles, x, z) + 0.04;
    return groundHeightAt(mesh, tiles, x, z) + ROAD_LIFT + 0.036;
  };

  let k = 0;
  for (let i = 0; i < cand.n && k < cap; i++) {
    const tier = cand.tier[i];
    if (tier === 1) {
      if (tier1Total > budget1) {
        acc1 += budget1;
        if (acc1 < tier1Total) continue;
        acc1 -= tier1Total;
      }
    } else {
      if (budget2 <= 0) continue;
      if (tier2Total > budget2) {
        acc2 += budget2;
        if (acc2 < tier2Total) continue;
        acc2 -= tier2Total;
      }
    }
    const lx = cand.x[i];
    const lz = cand.z[i];
    const surface = cand.surface[i];
    let y: number;
    let nx = 0;
    let ny = 1;
    let nz = 0;
    if (surface === 4) {
      y = cand.fixedY[i];
    } else {
      y = sampleSurfaceY(surface, lx, lz);
      const hx = sampleSurfaceY(surface, lx + 0.2, lz) - sampleSurfaceY(surface, lx - 0.2, lz);
      const hz = sampleSurfaceY(surface, lx, lz + 0.2) - sampleSurfaceY(surface, lx, lz - 0.2);
      const len = Math.hypot(-hx, 0.4, -hz) || 1;
      nx = -hx / len;
      ny = 0.4 / len;
      nz = -hz / len;
    }
    out.x[k] = lx;
    out.y[k] = y;
    out.z[k] = lz;
    out.nx[k] = nx;
    out.ny[k] = ny;
    out.nz[k] = nz;
    out.diameter[k] = cand.diameter[i];
    out.color[k] = cand.color[i];
    out.tier[k] = tier;
    k++;
  }
  out.count = k;
  return { out, tier1Total, tier2Total, truncated };
}

export function collectLampPoolPlacements(
  tiles: Tile[][],
  mesh: TerrainMeshCache,
  maxPools = MAX_LAMP_POOLS
): LampPoolCollectionResult {
  const { out, tier1Total, tier2Total, truncated } = collectLampPoolsInto(tiles, mesh, maxPools, null);
  const pools: LampPoolPlacement[] = new Array(out.count);
  for (let i = 0; i < out.count; i++) {
    pools[i] = {
      x: out.x[i],
      y: out.y[i],
      z: out.z[i],
      nx: out.nx[i],
      ny: out.ny[i],
      nz: out.nz[i],
      diameter: out.diameter[i],
      color: LAMP_COLORS[out.color[i]],
      tier: out.tier[i] as 1 | 2,
    };
  }
  return { pools, tier1Total, tier2Total, truncated };
}

export function collectLampPoolPlacementsReference(
  tiles: Tile[][],
  mesh: TerrainMeshCache,
  maxPools = MAX_LAMP_POOLS
): LampPoolCollectionResult {
  const cap = Number.isFinite(maxPools) ? Math.max(0, Math.floor(maxPools)) : MAX_LAMP_POOLS;
  let tier1Total = 0;
  let tier2Total = 0;
  forEachLampPoolCandidate(tiles, (tier) => {
    if (tier === 1) tier1Total++;
    else tier2Total++;
  });
  const pools: LampPoolPlacement[] = [];
  if (cap === 0 || (tier1Total === 0 && tier2Total === 0)) {
    return { pools, tier1Total, tier2Total, truncated: tier1Total + tier2Total > cap };
  }
  const truncated = tier1Total + tier2Total > cap;
  const budget1 = tier1Total <= cap ? tier1Total : cap;
  const budget2 = tier1Total <= cap ? Math.min(tier2Total, cap - tier1Total) : 0;
  let acc1 = 0;
  let acc2 = 0;
  const sampleSurfaceY = (surface: LampPoolSurface, x: number, z: number): number => {
    if (surface === 'bridge') return getRoadDeckHeightAt(mesh, tiles, x, z, 'bridge') + 0.04;
    if (surface === 'highway') return getRoadDeckHeightAt(mesh, tiles, x, z, 'highway') + 0.04;
    if (surface === 'overpass') return surfaceRoadYAt(mesh, tiles, x, z) + overpassLift(tiles, x, z) + 0.04;
    return groundHeightAt(mesh, tiles, x, z) + ROAD_LIFT + 0.036;
  };
  forEachLampPoolCandidate(tiles, (tier, lx, lz, diameter, surface, color, fixedY) => {
    if (pools.length >= cap) return;
    if (tier === 1) {
      if (tier1Total > budget1) {
        acc1 += budget1;
        if (acc1 < tier1Total) return;
        acc1 -= tier1Total;
      }
    } else {
      if (budget2 <= 0) return;
      if (tier2Total > budget2) {
        acc2 += budget2;
        if (acc2 < tier2Total) return;
        acc2 -= tier2Total;
      }
    }
    let y: number;
    let nx = 0;
    let ny = 1;
    let nz = 0;
    if (surface === 'fixed' && fixedY !== undefined) {
      y = fixedY;
    } else {
      y = sampleSurfaceY(surface, lx, lz);
      const hx = sampleSurfaceY(surface, lx + 0.2, lz) - sampleSurfaceY(surface, lx - 0.2, lz);
      const hz = sampleSurfaceY(surface, lx, lz + 0.2) - sampleSurfaceY(surface, lx, lz - 0.2);
      const len = Math.hypot(-hx, 0.4, -hz) || 1;
      nx = -hx / len;
      ny = 0.4 / len;
      nz = -hz / len;
    }
    pools.push({ x: lx, y, z: lz, nx, ny, nz, diameter, color, tier });
  });
  return { pools, tier1Total, tier2Total, truncated };
}
