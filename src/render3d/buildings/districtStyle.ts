/**
 * Render-only district identity (docs/features/buildings-districts.md).
 *
 * Neighbourhoods read differently by deriving a visual district per lot from what is already on the map,
 * never from new sim state:
 *  - `oldtown`   : blocks next to historic (preserved) buildings, or low-density classical-Mediterranean wards.
 *                  (It used to key off cobbled streets; a road's surface no longer decides how buildings look.)
 *                  Terracotta pitched roofs, narrow ochre/stucco facades, courtyard insulae.
 *  - `financial` : the dense office/bank core (coreFactor). Glass curtain-wall offices.
 *  - `port`      : lots near warehouses / factories / cargo port. Corrugated metal sheds, brick, cranes.
 *  - `portFringe`: residential at the edge of the port. Brick warehouse loft conversions.
 *  - `mixed`     : everything else (unchanged look).
 *
 * The classification reads tile structures/historic flags/district themes only. It is recomputed per lot build
 * (~400 tile reads, far cheaper than the building geometry), so edits re-classify neighbours on rebuild.
 */
import type { StructureType, Tile, DistrictArchTheme } from '../../types.ts';
import { coreFactor } from './kit.ts';

export type VisualDistrict = 'oldtown' | 'financial' | 'port' | 'portFringe' | 'mixed';

/** Tunables (see the feature doc). */
export const DISTRICT_TUNING = {
  /** coreFactor at or above which a lot belongs to the financial core. */
  financialCore: 0.45,
  /** Weighted maritime/freight score (radius PORT_R, linear falloff) for the port district. */
  portScore: 2.4,
  /** Lower bound of the port fringe (loft conversions). */
  fringeScore: 1.2,
  portR: 5,
  /** A historic building within this Chebyshev distance makes a lot old town. */
  historicR: 2,
  /** Classical-Mediterranean wards below this coreFactor read as old town. */
  medCore: 0.3,
};

export const PORT_W: Partial<Record<StructureType, number>> = {
  cargo_seaport: 3.2,
  dock: 2.0,
  // quays and ferry piers line leisure/residential waterfronts too, so they barely count; docks and the seaport carry the signal
  ferry_terminal: 0.3,
  quay: 0.2,
  freight_depot: 1.5,
  warehouse: 0.9,
  factory: 0.55,
  forge: 0.35,
  workshop: 0.2,
};

export interface DistrictLot {
  tiles: Tile[][];
  tx: number;
  ty: number;
  w: number;
  h: number;
  theme?: DistrictArchTheme;
}

/** Weighted industrial/port density around the lot centre (0 = none). */
export function portScore(lot: DistrictLot): number {
  const R = DISTRICT_TUNING.portR;
  const cx = lot.tx + (lot.w - 1) / 2, cy = lot.ty + (lot.h - 1) / 2;
  let score = 0;
  const seen = new Set<number>();
  for (let y = Math.floor(cy) - R; y <= Math.ceil(cy) + R; y++) {
    const row = lot.tiles[y];
    if (!row) continue;
    for (let x = Math.floor(cx) - R; x <= Math.ceil(cx) + R; x++) {
      const t = row[x];
      if (!t) continue;
      const w = PORT_W[t.structure];
      if (!w) continue;
      // multi-tile structures count once (at their origin)
      const o = t.multiTileOrigin;
      const key = o ? o.y * 100000 + o.x : y * 100000 + x;
      if (seen.has(key)) continue;
      seen.add(key);
      const d = Math.hypot(x - cx, y - cy);
      if (d < R) score += w * (1 - d / R);
    }
  }
  return score;
}

export function historicNear(lot: DistrictLot): boolean {
  const R = DISTRICT_TUNING.historicR;
  for (let y = lot.ty - R; y < lot.ty + lot.h + R; y++) {
    const row = lot.tiles[y];
    if (!row) continue;
    for (let x = lot.tx - R; x < lot.tx + lot.w + R; x++) {
      const t = row[x];
      if (t && t.historic && t.structure !== 'none' && t.structure !== 'ruins') return true;
    }
  }
  return false;
}

/** Classifies the visual district of a lot. Deterministic, render-only. */
export function lotDistrict(lot: DistrictLot): VisualDistrict {
  const core = coreFactor(lot);
  const ps = portScore(lot);
  let d: VisualDistrict = 'mixed';
  if (ps >= DISTRICT_TUNING.portScore) d = 'port';
  else if (core >= DISTRICT_TUNING.financialCore) d = 'financial';
  else if (historicNear(lot) || (lot.theme === 'classical_mediterranean' && core < DISTRICT_TUNING.medCore)) d = 'oldtown';
  else if (ps >= DISTRICT_TUNING.fringeScore) d = 'portFringe';
  return d;
}
