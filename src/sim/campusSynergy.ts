/**
 * Campus synergy: a College Campus gets stronger the more different campus buildings stand together.
 *
 * Campus buildings (CAMPUS_STRUCTURES: university, library, academy, dorm, science hall, quad, field) are grouped
 * around each University: a building belongs to a University's cluster when the gap between their lots is at most
 * CAMPUS_CLUSTER_RADIUS tiles. A civ with no University clusters around each campus building instead. Every cluster
 * is rated on how many distinct campus types it holds:
 *
 *  - Tier I   (2+ types):  +15% Education capacity & reach, +20% Lore.
 *  - Tier II  (3+ types):  +25% Education capacity & reach, +35% Lore, +10% scholar graduation, +8 Land Value.
 *  - Tier III (University + Library + Dormitory + Science Hall + Quad or Field): +35% Education capacity & reach,
 *    +50% Lore, keeps Tier II's scholars and Land Value, +15% desirability for office towers near the University and
 *    +12% student riders on transit lines serving it.
 *
 * Education capacity and reach apply to the education stations (University, Library, Science Hall, Academy) of a
 * cluster, a building in several clusters takes the best tier. Lore, scholars, tourism and the inspector summary use
 * the civ's best cluster. This module is pure (no sim state): citySystems calls it once per civ each pass.
 */
import { CAMPUS_STRUCTURES, getMultiTileSize, isMultiTilePrimary } from './constants.ts';
import type { CampusSynergySummary, StructureType, Tile, TransitLine } from '../types.ts';
import { MAP_SIZE } from '../types.ts';

/** Gap (tiles) between two campus lots at which they still count as one cluster. */
export const CAMPUS_CLUSTER_RADIUS = 6;
/** Tiles around a Tier III University within which office towers feel the research spillover. */
export const CAMPUS_OFFICE_RADIUS = 8;
/** Tiles around a Tier III cluster within which a transit line's stops get student riders. */
export const CAMPUS_TRANSIT_RADIUS = 6;
/** Tiles around a campus lot that share the Land Value bonus (half strength). */
export const CAMPUS_LAND_VALUE_RING = 2;

/** Campus buildings that serve Education (their capacity and reach are what the tiers lift). */
export const CAMPUS_EDU_STATIONS: ReadonlySet<StructureType> = new Set<StructureType>([
  'university',
  'library',
  'science_hall',
  'lecture_hall',
  'academy',
]);

export interface CampusTierEffects {
  tier: 0 | 1 | 2 | 3;
  label: string;
  eduCapacityMult: number;
  eduReachMult: number;
  loreMult: number;
  scholarBonusPct: number;
  landValueBonus: number;
  tourismBonus: number;
  officeDesirabilityPct: number;
  transitRidershipPct: number;
}

export const CAMPUS_TIER_EFFECTS: readonly CampusTierEffects[] = [
  {
    tier: 0,
    label: 'Standalone Academic Site',
    eduCapacityMult: 1,
    eduReachMult: 1,
    loreMult: 1,
    scholarBonusPct: 0,
    landValueBonus: 0,
    tourismBonus: 0,
    officeDesirabilityPct: 0,
    transitRidershipPct: 0,
  },
  {
    tier: 1,
    label: 'Tier I — College Green',
    eduCapacityMult: 1.15,
    eduReachMult: 1.15,
    loreMult: 1.2,
    scholarBonusPct: 0,
    landValueBonus: 0,
    tourismBonus: 0,
    officeDesirabilityPct: 0,
    transitRidershipPct: 0,
  },
  {
    tier: 2,
    label: 'Tier II — Collegiate Campus',
    eduCapacityMult: 1.25,
    eduReachMult: 1.25,
    loreMult: 1.35,
    scholarBonusPct: 10,
    landValueBonus: 8,
    tourismBonus: 6,
    officeDesirabilityPct: 0,
    transitRidershipPct: 0,
  },
  {
    tier: 3,
    label: 'Tier III — Ivy Research Metropolis',
    eduCapacityMult: 1.35,
    eduReachMult: 1.35,
    loreMult: 1.5,
    scholarBonusPct: 10,
    landValueBonus: 8,
    tourismBonus: 12,
    officeDesirabilityPct: 15,
    transitRidershipPct: 12,
  },
];

/** A Tier III University whose surroundings get the office and student-transit effects. */
export interface CampusTechZone {
  civId: number;
  /** The University's lot. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The whole cluster's extent (lots of every member), used for the transit catchment. */
  members: ReadonlyArray<{ x: number; y: number; w: number; h: number }>;
  officePct: number;
  transitPct: number;
}

export interface CampusCluster {
  anchor: Tile;
  members: Tile[];
  kinds: ReadonlySet<StructureType>;
  tier: 0 | 1 | 2 | 3;
}

export interface CampusEvaluation {
  summary: CampusSynergySummary;
  /** Best tier of every campus lot (keyed by the primary Tile object). */
  tileTier: ReadonlyMap<Tile, number>;
  clusters: readonly CampusCluster[];
  techZones: readonly CampusTechZone[];
}

export function summaryFromTier(
  fx: CampusTierEffects,
  campusBuildings: number,
  distinctKinds: number
): CampusSynergySummary {
  return {
    tier: fx.tier,
    tierLabel: fx.label,
    campusBuildings,
    distinctKinds,
    loreMult: fx.loreMult,
    scholarBonusPct: fx.scholarBonusPct,
    landValueBonus: fx.landValueBonus,
    tourismBonus: fx.tourismBonus,
    eduCapacityMult: fx.eduCapacityMult,
    eduReachMult: fx.eduReachMult,
    officeDesirabilityPct: fx.officeDesirabilityPct,
    transitRidershipPct: fx.transitRidershipPct,
  };
}

/** Tier of a cluster from the campus types it holds. */
export function campusTierFor(kinds: ReadonlySet<StructureType>): 0 | 1 | 2 | 3 {
  if (
    kinds.has('university') &&
    kinds.has('library') &&
    kinds.has('campus_dorm') &&
    kinds.has('science_hall') &&
    (kinds.has('campus_quad') || kinds.has('campus_field'))
  ) {
    return 3;
  }
  if (kinds.size >= 3) return 2;
  if (kinds.size >= 2) return 1;
  return 0;
}

interface Lot {
  t: Tile;
  w: number;
  h: number;
}

function lotGap(a: Lot, b: Lot): number {
  const gx = Math.max(0, b.t.x - (a.t.x + a.w - 1) - 1, a.t.x - (b.t.x + b.w - 1) - 1);
  const gy = Math.max(0, b.t.y - (a.t.y + a.h - 1) - 1, a.t.y - (b.t.y + b.h - 1) - 1);
  return Math.max(gx, gy);
}

/**
 * Rates one civ's campus. `tiles` are the civ's campus structure tiles (anything else, unfinished buildings (< 80%) and
 * the secondary cells of multi-tile lots are ignored).
 */
export function evaluateCampusSynergy(tiles: readonly Tile[]): CampusEvaluation {
  const lots: Lot[] = [];
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    if (!CAMPUS_STRUCTURES.has(t.structure) || t.buildProgress < 80 || !isMultiTilePrimary(t)) continue;
    const sz = getMultiTileSize(t);
    lots.push({ t, w: sz.w, h: sz.h });
  }
  const none = summaryFromTier(CAMPUS_TIER_EFFECTS[0], lots.length, new Set(lots.map((l) => l.t.structure)).size);
  if (lots.length === 0) {
    return { summary: none, tileTier: new Map(), clusters: [], techZones: [] };
  }
  const hasUniversity = lots.some((l) => l.t.structure === 'university');
  const seeds = hasUniversity ? lots.filter((l) => l.t.structure === 'university') : lots;
  const tileTier = new Map<Tile, number>();
  const clusters: CampusCluster[] = [];
  const techZones: CampusTechZone[] = [];
  let best: CampusCluster | null = null;
  for (let si = 0; si < seeds.length; si++) {
    const seed = seeds[si];
    const memberLots: Lot[] = [];
    for (let li = 0; li < lots.length; li++) {
      const l = lots[li];
      if (l === seed || lotGap(seed, l) <= CAMPUS_CLUSTER_RADIUS) memberLots.push(l);
    }
    const kinds = new Set<StructureType>(memberLots.map((l) => l.t.structure));
    const tier = campusTierFor(kinds);
    const cluster: CampusCluster = { anchor: seed.t, members: memberLots.map((l) => l.t), kinds, tier };
    clusters.push(cluster);
    for (const m of cluster.members) {
      if ((tileTier.get(m) ?? 0) < tier) tileTier.set(m, tier);
      else if (!tileTier.has(m)) tileTier.set(m, tier);
    }
    if (
      !best ||
      tier > best.tier ||
      (tier === best.tier && (kinds.size > best.kinds.size || (kinds.size === best.kinds.size && cluster.members.length > best.members.length)))
    ) {
      best = cluster;
    }
    if (tier === 3 && seed.t.ownerCivId !== null) {
      const fx = CAMPUS_TIER_EFFECTS[3];
      techZones.push({
        civId: seed.t.ownerCivId,
        x: seed.t.x,
        y: seed.t.y,
        w: seed.w,
        h: seed.h,
        members: memberLots.map((l) => ({ x: l.t.x, y: l.t.y, w: l.w, h: l.h })),
        officePct: fx.officeDesirabilityPct,
        transitPct: fx.transitRidershipPct,
      });
    }
  }
  const b = best!;
  return {
    summary: summaryFromTier(CAMPUS_TIER_EFFECTS[b.tier], b.members.length, b.kinds.size),
    tileTier,
    clusters,
    techZones,
  };
}

/** Effects a campus lot enjoys (tier 0 effects for a lot outside any cluster). */
export function campusEffectsForTile(ev: CampusEvaluation, t: Tile): CampusTierEffects {
  return CAMPUS_TIER_EFFECTS[ev.tileTier.get(t) ?? 0];
}

/**
 * Adds the tier's Land Value bonus to each campus lot of `ev` (full strength) and to the tiles within
 * CAMPUS_LAND_VALUE_RING of it that the same civ owns (half strength). A tile in several lots' reach takes the
 * strongest bonus once, so clusters do not stack.
 */
export function applyCampusLandValue(tiles: Tile[][], ev: CampusEvaluation, civId: number): number {
  const bonus = new Map<number, number>();
  const put = (x: number, y: number, v: number): void => {
    if (x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE) return;
    const k = y * MAP_SIZE + x;
    if ((bonus.get(k) ?? 0) < v) bonus.set(k, v);
  };
  for (const [t, tier] of ev.tileTier) {
    const full = CAMPUS_TIER_EFFECTS[tier].landValueBonus;
    if (full <= 0) continue;
    const sz = getMultiTileSize(t);
    const half = Math.round(full / 2);
    for (let y = t.y - CAMPUS_LAND_VALUE_RING; y < t.y + sz.h + CAMPUS_LAND_VALUE_RING; y++) {
      for (let x = t.x - CAMPUS_LAND_VALUE_RING; x < t.x + sz.w + CAMPUS_LAND_VALUE_RING; x++) {
        const inside = x >= t.x && x < t.x + sz.w && y >= t.y && y < t.y + sz.h;
        put(x, y, inside ? full : half);
      }
    }
  }
  let n = 0;
  for (const [k, v] of bonus) {
    const tile = tiles[(k / MAP_SIZE) | 0]?.[k % MAP_SIZE];
    if (!tile || tile.ownerCivId !== civId || tile.elevation === 0) continue;
    tile.landValue = Math.min(100, (tile.landValue ?? 50) + v);
    n++;
  }
  return n;
}

// Tier III zones per tile grid, so desirability / transit can read them without a sim-state field (rebuilt each pass).
const TECH_ZONES = new WeakMap<object, CampusTechZone[]>();

export function setCampusTechZones(tiles: Tile[][], zones: CampusTechZone[]): void {
  if (zones.length === 0) TECH_ZONES.delete(tiles);
  else TECH_ZONES.set(tiles, zones);
}

export function getCampusTechZones(tiles: Tile[][]): readonly CampusTechZone[] {
  return TECH_ZONES.get(tiles) ?? [];
}

function gapToLot(x: number, y: number, z: { x: number; y: number; w: number; h: number }): number {
  const dx = x < z.x ? z.x - x : x > z.x + z.w - 1 ? x - (z.x + z.w - 1) : 0;
  const dy = y < z.y ? z.y - y : y > z.y + z.h - 1 ? y - (z.y + z.h - 1) : 0;
  return Math.max(dx, dy);
}

/** Office-tower desirability bonus (percent, 0 when none) for the lot at (x, y) owned by `ownerCivId`. */
export function campusOfficeDesirabilityPct(
  tiles: Tile[][],
  x: number,
  y: number,
  ownerCivId: number | null
): number {
  const zones = TECH_ZONES.get(tiles);
  if (!zones || ownerCivId === null) return 0;
  let pct = 0;
  for (const z of zones) {
    if (z.civId !== ownerCivId) continue;
    if (gapToLot(x, y, z) <= CAMPUS_OFFICE_RADIUS && z.officePct > pct) pct = z.officePct;
  }
  return pct;
}

/** Student ridership multiplier (>= 1) for a land transit line that stops near a Tier III campus of its civ. */
export function campusTransitRidershipMult(tiles: Tile[][], line: Pick<TransitLine, 'civId' | 'mode' | 'from' | 'to' | 'stops'>): number {
  const zones = TECH_ZONES.get(tiles);
  if (!zones || line.mode === 'freight_rail' || line.mode === 'ferry') return 1;
  let pct = 0;
  for (const z of zones) {
    if (z.civId !== line.civId || z.transitPct <= pct) continue;
    const pts = [line.from, line.to, ...(line.stops ?? [])];
    let near = false;
    for (const p of pts) {
      for (const m of z.members) {
        if (gapToLot(p.x, p.y, m) <= CAMPUS_TRANSIT_RADIUS) {
          near = true;
          break;
        }
      }
      if (near) break;
    }
    if (near) pct = z.transitPct;
  }
  return 1 + pct / 100;
}

/** One-line inspector text for a campus lot: tier, size and the effects the civ's best cluster enjoys. */
export function campusSynergyInspectorText(s: CampusSynergySummary): string {
  const pct = (m: number): number => Math.round((m - 1) * 100);
  const parts: string[] = [`${s.campusBuildings} halls`, `${s.distinctKinds} types`];
  if (s.tier > 0) {
    parts.push(`Edu +${pct(s.eduCapacityMult)}% cap & reach`);
    parts.push(`Lore +${pct(s.loreMult)}%`);
    if (s.scholarBonusPct > 0) parts.push(`+${s.scholarBonusPct}% scholars`);
    if (s.landValueBonus > 0) parts.push(`+${s.landValueBonus} LV`);
    if (s.officeDesirabilityPct > 0) parts.push(`+${s.officeDesirabilityPct}% office demand`);
    if (s.transitRidershipPct > 0) parts.push(`+${s.transitRidershipPct}% student transit`);
  }
  return `${s.tierLabel} (${parts.join(' · ')})`;
}
