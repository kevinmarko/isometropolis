import type { Coord, StructureType, Tile } from '../types.ts';
import { BRIDGE_KIND_DEFS } from './constants.ts';

export interface FloodBarrierShield {
  protected: boolean;
  bySeawall: boolean;
  byFloodDam: boolean;
  byTidalBarrier?: boolean;
  surgeReduction: number;
}

export interface WaterTaxiLanding {
  x: number;
  y: number;
  structure: StructureType;
  waterCoord: Coord;
}

export interface WaterTaxiNetwork {
  stops: WaterTaxiLanding[];
  clusters: WaterTaxiLanding[][];
}

/**
 * Small craft (`water_taxi`, `boat`) pass under arched `canal_footbridge`s as well as through `canal`s,
 * `drawbridge`s, and navigable water (while ocean cargo/cruise ships stay blocked by low footbridges).
 */
export function isWaterTaxiNavigable(tile: Tile | null | undefined): boolean {
  if (!tile || tile.terrain === 'lava') return false;
  if (
    tile.structure === 'canal' ||
    tile.structure === 'canal_footbridge' ||
    tile.structure === 'drawbridge' ||
    (tile.structure === 'rail_bridge' && Boolean(tile.underCanal))
  ) {
    return true;
  }
  if (tile.elevation !== 0) return false;
  if (tile.terrain !== 'water' && tile.terrain !== 'deep_water') return false;
  if (tile.structure === 'bridge' || tile.structure === 'rail_bridge') {
    return !tile.bridgeKind || BRIDGE_KIND_DEFS[tile.bridgeKind]?.shipClearance !== 'none';
  }
  return tile.structure === 'none' || tile.structure === 'aqueduct' || tile.structure === 'flood_dam';
}

export function isCanalOrWaterEdge(tile: Tile | null | undefined): boolean {
  if (!tile || tile.terrain === 'lava') return false;
  if (
    tile.structure === 'canal' ||
    tile.structure === 'canal_footbridge' ||
    tile.structure === 'drawbridge' ||
    Boolean(tile.underCanal)
  ) {
    return true;
  }
  return tile.elevation === 0 && (tile.terrain === 'water' || tile.terrain === 'deep_water');
}

/**
 * Evaluates engineered coastal seawalls (`seawall`, r <= 4) and delta flood dams (`flood_dam`, r <= 8)
 * protecting lowland tile `(x, y)` from coastal storm surges and river inundation.
 */
export function evaluateFloodBarrierShield(tiles: Tile[][], x: number, y: number): FloodBarrierShield {
  const h = tiles.length;
  let byFloodDam = false;
  let bySeawall = false;
  let byTidalBarrier = false;

  const minY10 = Math.max(0, y - 10);
  const maxY10 = Math.min(h - 1, y + 10);
  for (let ny = minY10; ny <= maxY10; ny++) {
    const row = tiles[ny];
    if (!row) continue;
    const minX10 = Math.max(0, x - 10);
    const maxX10 = Math.min(row.length - 1, x + 10);
    for (let nx = minX10; nx <= maxX10; nx++) {
      const s = row[nx];
      if (!s || s.buildProgress < 100) continue;
      if (s.structure === 'tidal_surge_barrier') {
        byTidalBarrier = true;
      } else if (s.structure === 'flood_dam' && Math.abs(nx - x) <= 8 && Math.abs(ny - y) <= 8) {
        byFloodDam = true;
      } else if (s.structure === 'seawall' && Math.abs(nx - x) <= 4 && Math.abs(ny - y) <= 4) {
        bySeawall = true;
      }
      if (byTidalBarrier && byFloodDam && bySeawall) break;
    }
    if (byTidalBarrier && byFloodDam && bySeawall) break;
  }

  return {
    protected: byTidalBarrier || byFloodDam || bySeawall,
    bySeawall,
    byFloodDam,
    byTidalBarrier,
    surgeReduction: byTidalBarrier ? 0.95 : byFloodDam ? 0.9 : bySeawall ? 0.75 : 0,
  };
}

/** Clean hydroelectric MW output for a completed, intact `flood_dam` tile. */
export function computeFloodDamHydroMw(tiles: Tile[][], t: Tile): number {
  if (t.structure !== 'flood_dam' || t.buildProgress < 100) return 0;
  if ((t.onFire ?? 0) > 0 || (t.plagueTimer ?? 0) > 0) return 0;
  if (t.maxHp > 0 && t.hp < t.maxHp * 0.35) return 0;
  let waterSides = 0;
  for (const [dx, dy] of [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ]) {
    const nt = tiles[t.y + dy]?.[t.x + dx];
    if (isCanalOrWaterEdge(nt) || nt?.structure === 'flood_dam') {
      waterSides++;
    }
  }
  if (waterSides >= 2) return 22;
  if (waterSides >= 1) return 14;
  return 8;
}

let wtNetworkGen = 0;
let wtNetworkVisited = new Uint32Array(0);

/** Discovers connected `water_taxi_stop` landings (plus nearby waterfront `quay`/`ferry_terminal` piers). */
export function findWaterTaxiNetwork(
  tiles: Tile[][],
  civId: number,
  candidates?: readonly Tile[]
): WaterTaxiNetwork {
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;
  if (h === 0 || w === 0) return { stops: [], clusters: [] };

  const rawLandings: WaterTaxiLanding[] = [];
  let dedicatedCount = 0;

  const inspectTile = (t: Tile | undefined): void => {
    if (!t || t.ownerCivId !== civId || t.buildProgress < 80) return;
    if (
      t.structure !== 'water_taxi_stop' &&
      t.structure !== 'ferry_terminal' &&
      t.structure !== 'ferry_transit_hub' &&
      t.structure !== 'quay'
    ) return;
    let waterCoord: Coord | null = null;
    for (const [dx, dy] of [
      [0, 1],
      [1, 0],
      [0, -1],
      [-1, 0],
    ]) {
      const nt = tiles[t.y + dy]?.[t.x + dx];
      if (isWaterTaxiNavigable(nt)) {
        waterCoord = { x: t.x + dx, y: t.y + dy };
        break;
      }
    }
    if (!waterCoord) return;
    if (t.structure === 'water_taxi_stop') dedicatedCount++;
    rawLandings.push({ x: t.x, y: t.y, structure: t.structure, waterCoord });
  };

  if (candidates) {
    for (let i = 0; i < candidates.length; i++) inspectTile(candidates[i]);
  } else {
    for (let y = 0; y < h; y++) {
      const row = tiles[y];
      for (let x = 0; x < w; x++) inspectTile(row[x]);
    }
  }

  // Only include quay/ferry_terminal landings when at least one dedicated water_taxi_stop exists
  const stops = dedicatedCount > 0 ? rawLandings : [];
  if (stops.length < 2) return { stops, clusters: [] };

  const stopByWaterKey = new Map<number, WaterTaxiLanding[]>();
  for (const s of stops) {
    const k = s.waterCoord.y * w + s.waterCoord.x;
    const list = stopByWaterKey.get(k);
    if (list) list.push(s);
    else stopByWaterKey.set(k, [s]);
  }

  const visitedStop = new Set<WaterTaxiLanding>();
  const clusters: WaterTaxiLanding[][] = [];
  const total = w * h;
  if (wtNetworkVisited.length < total) wtNetworkVisited = new Uint32Array(total);
  const queue: number[] = [];

  for (const seed of stops) {
    if (visitedStop.has(seed)) continue;
    wtNetworkGen++;
    if (wtNetworkGen === 0xffffffff) {
      wtNetworkVisited.fill(0);
      wtNetworkGen = 1;
    }
    const gen = wtNetworkGen;
    const cluster: WaterTaxiLanding[] = [];
    queue.length = 0;
    const startIdx = seed.waterCoord.y * w + seed.waterCoord.x;
    wtNetworkVisited[startIdx] = gen;
    queue.push(startIdx);

    let head = 0;
    while (head < queue.length && queue.length < 2400) {
      const idx = queue[head++];
      const attached = stopByWaterKey.get(idx);
      if (attached) {
        for (const st of attached) {
          if (!visitedStop.has(st)) {
            visitedStop.add(st);
            cluster.push(st);
          }
        }
      }
      const cx = idx % w;
      const cy = Math.floor(idx / w);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nIdx = ny * w + nx;
        if (wtNetworkVisited[nIdx] === gen) continue;
        if (isWaterTaxiNavigable(tiles[ny]?.[nx])) {
          wtNetworkVisited[nIdx] = gen;
          queue.push(nIdx);
        }
      }
    }

    if (cluster.length >= 2) {
      cluster.sort((a, b) => a.y - b.y || a.x - b.x);
      clusters.push(cluster);
    }
  }

  return { stops, clusters };
}

/** Auto-compute perpendicular roadDir (0=N/S span across E/W canal, 2=E/W span across N/S canal) for a canal_footbridge. */
export function inferFootbridgeCrossingRot(tiles: Tile[][], x: number, y: number): 0 | 1 {
  const n = isCanalOrWaterEdge(tiles[y - 1]?.[x]);
  const s = isCanalOrWaterEdge(tiles[y + 1]?.[x]);
  const e = isCanalOrWaterEdge(tiles[y]?.[x + 1]);
  const w = isCanalOrWaterEdge(tiles[y]?.[x - 1]);
  const nsCanal = (n ? 1 : 0) + (s ? 1 : 0);
  const ewCanal = (e ? 1 : 0) + (w ? 1 : 0);
  // If canal runs N-S, footbridge spans E-W (rot 1); if canal runs E-W, footbridge spans N-S (rot 0).
  return nsCanal >= ewCanal ? 1 : 0;
}
