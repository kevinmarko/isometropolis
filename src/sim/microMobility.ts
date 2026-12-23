import { MAP_SIZE, type RoadStyle, type Tile } from '../types.ts';
import { getEffectiveRoadStyle } from './constants.ts';

export const BIKE_SHARE_RADIUS = 6;

const BIKE_PAINTABLE_ROAD_STYLES: ReadonlySet<RoadStyle> = new Set<RoadStyle>([
  'street',
  'cobble',
  'one_way',
  'tree_avenue',
  'avenue_4lane',
  'bus_lane',
  'bus_tram',
]);

export type BikeLanePaintAction = 'paint' | 'new_greenway' | 'already' | 'blocked';

/**
 * Checks whether `civ_bike_lane` can paint a protected green cycleway onto `t`.
 * Preserves existing `roadStyle` (never mutates a street or avenue's type), and supports
 * streets, bridges, pedestrian plazas, canals, and quays, plus laying a new `bike_green` path on bare land.
 */
export function canPaintBikeLane(t: Tile | undefined, civId: number): { action: BikeLanePaintAction; reason?: string } {
  if (!t) return { action: 'blocked', reason: 'Off map.' };
  if (t.terrain === 'lava') return { action: 'blocked', reason: 'Cannot paint cycleway on lava.' };
  if (t.ownerCivId !== null && t.ownerCivId !== civId && t.structure !== 'none') {
    return { action: 'blocked', reason: "Belongs to another realm." };
  }
  if (t.isTunnel || t.tunnelTube || t.sunkenHighway) {
    return { action: 'blocked', reason: 'Cannot paint protected bike lanes inside tunnels or sunken trenches.' };
  }

  if (t.structure === 'road' || t.structure === 'bridge') {
    const rStyle = getEffectiveRoadStyle(t);
    if (rStyle === 'highway' || rStyle === 'highway_elevated') {
      return { action: 'blocked', reason: 'Expressway highways do not carry surface bike lanes.' };
    }
    if (rStyle === 'bike_green' || t.hasBikeLane) {
      return { action: 'already', reason: 'Protected bike lane already present.' };
    }
    if (BIKE_PAINTABLE_ROAD_STYLES.has(rStyle) || rStyle === 'dirt') {
      return { action: 'paint' };
    }
  }

  if (t.structure === 'pedestrian_street' || t.structure === 'canal' || t.structure === 'quay') {
    if (t.hasBikeLane) return { action: 'already', reason: 'Protected bike lane already present.' };
    return { action: 'paint' };
  }

  if (
    (t.structure === 'none' || t.structure === 'ruins') &&
    t.elevation > 0 &&
    t.elevation < 3 &&
    !t.elevatedDeck &&
    !t.multiTileOrigin
  ) {
    return { action: 'new_greenway' };
  }

  return { action: 'blocked', reason: 'Paint over streets, bridges, canals, quays, or open land.' };
}

/** Marks the tiles within a dock's radius in a `w` x `h` coverage mask. */
export function paintBikeShareDock(cov: Uint8Array, x: number, y: number, w = MAP_SIZE, h = MAP_SIZE): void {
  const minY = Math.max(0, y - BIKE_SHARE_RADIUS);
  const maxY = Math.min(h - 1, y + BIKE_SHARE_RADIUS);
  const minX = Math.max(0, x - BIKE_SHARE_RADIUS);
  const maxX = Math.min(w - 1, x + BIKE_SHARE_RADIUS);
  for (let ny = minY; ny <= maxY; ny++) {
    for (let nx = minX; nx <= maxX; nx++) {
      if (Math.hypot(nx - x, ny - y) <= BIKE_SHARE_RADIUS) {
        cov[ny * w + nx] = 1;
      }
    }
  }
}

/**
 * Computes a per-tile mask (`1` where within radius 6 of an active, powered `bike_share_dock` owned by `civId`).
 * A caller that already holds the docks passes them as `docks`, which saves a walk over the whole map.
 */
export function computeBikeShareCoverage(tiles: Tile[][], civId?: number, docks?: readonly Tile[]): Uint8Array {
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;
  const cov = new Uint8Array(w * h);
  const add = (t: Tile): void => {
    if (!t || t.structure !== 'bike_share_dock' || t.buildProgress < 80 || t.powered === false) return;
    if (civId !== undefined && t.ownerCivId !== civId) return;
    paintBikeShareDock(cov, t.x, t.y, w, h);
  };
  if (docks) docks.forEach(add);
  else for (const row of tiles) row.forEach(add);
  return cov;
}

export interface MicroMobilitySummary {
  bikeLaneTiles: number;
  bikeShareDocks: number;
  emissionsSavedPct: number;
}

/**
 * Computes citywide micro-mobility stats & tailpipe emissions reduction percentage (0..35%) for all civs in one pass.
 * `ownedTiles`: every owned tile, in row-major order.
 */
export function computeAllCivMicroMobilitySavings(ownedTiles: readonly Tile[]): Map<number, MicroMobilitySummary> {
  const counts = new Map<number, { bikeLaneTiles: number; bikeShareDocks: number; roadTiles: number }>();
  const ensure = (civId: number) => {
    let entry = counts.get(civId);
    if (!entry) {
      entry = { bikeLaneTiles: 0, bikeShareDocks: 0, roadTiles: 0 };
      counts.set(civId, entry);
    }
    return entry;
  };

  for (let i = 0; i < ownedTiles.length; i++) {
    const t = ownedTiles[i];
    if (t.ownerCivId === null) continue;
    if (t.structure === 'none') continue;
    const isDock = t.structure === 'bike_share_dock' && t.buildProgress >= 80 && t.powered !== false;
    const isRoad = t.structure === 'road' || t.structure === 'bridge';
    const isPath = t.structure === 'canal' || t.structure === 'quay' || t.structure === 'pedestrian_street';
    if (!isDock && !isRoad && !isPath) continue;
    const c = ensure(t.ownerCivId);
    if (isDock) c.bikeShareDocks++;
    if (isRoad) {
      c.roadTiles++;
      if (t.hasBikeLane || getEffectiveRoadStyle(t) === 'bike_green') c.bikeLaneTiles++;
    } else if (isPath && t.hasBikeLane) {
      c.bikeLaneTiles++;
    }
  }

  const out = new Map<number, MicroMobilitySummary>();
  for (const [civId, c] of counts) {
    const coverageRatio = c.roadTiles > 0 ? Math.min(1, c.bikeLaneTiles / Math.max(12, c.roadTiles * 0.6)) : Math.min(1, c.bikeLaneTiles / 16);
    const dockBonus = Math.min(12, c.bikeShareDocks * 2.5);
    const emissionsSavedPct = Math.min(
      35,
      Math.round(coverageRatio * 23 + (c.bikeLaneTiles > 0 ? dockBonus : Math.min(6, c.bikeShareDocks * 1.5)))
    );
    out.set(civId, {
      bikeLaneTiles: c.bikeLaneTiles,
      bikeShareDocks: c.bikeShareDocks,
      emissionsSavedPct,
    });
  }
  return out;
}

/** Computes citywide micro-mobility stats & tailpipe emissions reduction percentage (0..35%). */
export function computeMicroMobilitySavings(tiles: Tile[][], civId: number): MicroMobilitySummary {
  let bikeLaneTiles = 0;
  let bikeShareDocks = 0;
  let roadTiles = 0;

  for (let y = 0; y < tiles.length; y++) {
    const row = tiles[y];
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      if (!t || t.ownerCivId !== civId) continue;
      if (t.structure === 'bike_share_dock' && t.buildProgress >= 80 && t.powered !== false) {
        bikeShareDocks++;
      }
      if (t.structure === 'road' || t.structure === 'bridge') {
        roadTiles++;
        if (t.hasBikeLane || getEffectiveRoadStyle(t) === 'bike_green') {
          bikeLaneTiles++;
        }
      } else if ((t.structure === 'canal' || t.structure === 'quay' || t.structure === 'pedestrian_street') && t.hasBikeLane) {
        bikeLaneTiles++;
      }
    }
  }

  const coverageRatio = roadTiles > 0 ? Math.min(1, bikeLaneTiles / Math.max(12, roadTiles * 0.6)) : Math.min(1, bikeLaneTiles / 16);
  const dockBonus = Math.min(12, bikeShareDocks * 2.5);
  const emissionsSavedPct = Math.min(35, Math.round(coverageRatio * 23 + (bikeLaneTiles > 0 ? dockBonus : Math.min(6, bikeShareDocks * 1.5))));

  return { bikeLaneTiles, bikeShareDocks, emissionsSavedPct };
}

export function isBikeCorridorTile(t: Tile | undefined): boolean {
  if (!t) return false;
  if (t.hasBikeLane) return true;
  if ((t.structure === 'road' || t.structure === 'bridge') && getEffectiveRoadStyle(t) === 'bike_green') return true;
  if (t.sunkenHighway && t.parkCapStyle === 'promenade') return true;
  return false;
}

export function isTileInBikeShareCov(cov: Uint8Array, x: number, y: number, w = MAP_SIZE): boolean {
  if (x < 0 || y < 0 || x >= w) return false;
  const idx = y * w + x;
  return idx < cov.length && cov[idx] === 1;
}
