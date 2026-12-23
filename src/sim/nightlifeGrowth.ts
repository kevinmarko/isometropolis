/**
 * Nightlife Quarter growth: when a district is painted "Nightlife & Neon Quarter" and has commercial-zoned land,
 * the city fills that land with nightlife venues by itself. The venue kinds rotate (least built first) so the
 * strip gets variety, and each new venue is placed next to the existing ones so the strip forms a neon district
 * (see `neonDistrictSummary`). Hand-placed venues work anywhere; this only automates the painted quarters.
 *
 * Pure planning: returns what to build and where. `civAi.ts` places it.
 */
import { MAP_SIZE, type Tile } from '../types.ts';
import { STRUCTURE_DEFS, getFixedMultiTileDims } from './constants.ts';
import { NIGHTLIFE_VENUES, isNightlifeVenue, type NightlifeVenue } from './nightlife.ts';

/** Population a civ needs before the quarter grows each kind: pubs first, casinos last. */
export const NIGHTLIFE_GROWTH_POP_GATE: Record<NightlifeVenue, number> = {
  izakaya_alley: 12,
  jazz_club: 12,
  pool_hall: 12,
  card_room: 40,
  gay_bar: 24,
  cabaret_theater: 40,
  night_market: 40,
  rooftop_bar: 70,
  karaoke_tower: 70,
  nightclub: 70,
  neon_casino: 160,
};

/** One new venue per quarter at most every this many ticks. */
export const NIGHTLIFE_GROWTH_EVERY = 4;

export interface NightlifeGrowthInput {
  tiles: Tile[][];
  /** The civ's zoned tiles (multi-tile lots appear once, by their primary tile). */
  zonedTiles: readonly Tile[];
  /** Ids of the civ's districts whose specialization is `nightlife_quarter`. */
  quarterIds: ReadonlySet<number>;
  civId: number;
  era: number;
  pop: number;
  /** World tick, used to rotate between equally built kinds. */
  tick: number;
}

export interface NightlifeGrowthPick {
  kind: NightlifeVenue;
  /** Top-left tile of the footprint. */
  x: number;
  y: number;
}

function footprint(kind: NightlifeVenue): { w: number; h: number } {
  return getFixedMultiTileDims(kind) ?? { w: 1, h: 1 };
}

function isFreeCommercialLot(t: Tile, civId: number, quarterIds: ReadonlySet<number>): boolean {
  return (
    t.zone === 'commercial' &&
    t.structure === 'none' &&
    t.ownerCivId === civId &&
    t.districtId != null &&
    quarterIds.has(t.districtId) &&
    t.elevation > 0 &&
    t.elevation <= 3 &&
    t.onFire <= 0 &&
    t.plagueTimer <= 0 &&
    !t.multiTileOrigin &&
    !t.elevatedDeck &&
    t.terrain !== 'water' &&
    t.terrain !== 'deep_water' &&
    t.terrain !== 'lava' &&
    t.terrain !== 'mountain'
  );
}

/** Chooses the next venue and its site, or null when nothing fits (no free commercial land, era or pop too low). */
export function planNightlifeQuarterGrowth(input: NightlifeGrowthInput): NightlifeGrowthPick | null {
  const { tiles, zonedTiles, quarterIds, civId, era, pop, tick } = input;
  if (quarterIds.size === 0) return null;

  const free = new Set<number>();
  const freeList: Tile[] = [];
  const sites: Array<{ x: number; y: number }> = [];
  const built = new Map<NightlifeVenue, number>();
  for (const t of zonedTiles) {
    if (t.districtId == null || !quarterIds.has(t.districtId)) continue;
    if (isNightlifeVenue(t.structure)) {
      built.set(t.structure, (built.get(t.structure) ?? 0) + 1);
      sites.push({ x: t.x, y: t.y });
    } else if (isFreeCommercialLot(t, civId, quarterIds)) {
      free.add(t.y * MAP_SIZE + t.x);
      freeList.push(t);
    }
  }
  if (freeList.length === 0) return null;

  // Every kind this civ can build now, least built first; ties rotate with the tick so the strip mixes.
  const kinds = NIGHTLIFE_VENUES.filter((k) => STRUCTURE_DEFS[k].minEra <= era && NIGHTLIFE_GROWTH_POP_GATE[k] <= pop);
  if (kinds.length === 0) return null;
  const n = kinds.length;
  const order = kinds
    .map((k, i) => ({ k, count: built.get(k) ?? 0, rot: (i + tick) % n }))
    .sort((a, b) => a.count - b.count || a.rot - b.rot);

  let cx = 0;
  let cy = 0;
  for (const t of freeList) {
    cx += t.x;
    cy += t.y;
  }
  cx /= freeList.length;
  cy /= freeList.length;

  const nearRoad = (x0: number, y0: number, w: number, h: number): boolean => {
    for (let y = Math.max(0, y0 - 2); y <= Math.min(MAP_SIZE - 1, y0 + h + 1); y++) {
      for (let x = Math.max(0, x0 - 2); x <= Math.min(MAP_SIZE - 1, x0 + w + 1); x++) {
        const s = tiles[y][x].structure;
        if (s === 'road' || s === 'bridge' || s === 'pedestrian_street') return true;
      }
    }
    return false;
  };

  for (const { k } of order) {
    const { w, h } = footprint(k);
    let best: NightlifeGrowthPick | null = null;
    let bestScore = Infinity;
    for (const t of freeList) {
      let fits = true;
      for (let dy = 0; dy < h && fits; dy++) {
        for (let dx = 0; dx < w; dx++) {
          if (!free.has((t.y + dy) * MAP_SIZE + t.x + dx)) {
            fits = false;
            break;
          }
        }
      }
      if (!fits || !nearRoad(t.x, t.y, w, h)) continue;
      // Cluster: stay within the neon link radius of an existing venue; the first one goes to the middle.
      let score: number;
      if (sites.length > 0) {
        let d = Infinity;
        for (const s of sites) d = Math.min(d, Math.max(Math.abs(s.x - t.x), Math.abs(s.y - t.y)));
        score = d;
      } else {
        score = Math.hypot(t.x + w / 2 - cx, t.y + h / 2 - cy);
      }
      score += (t.y * MAP_SIZE + t.x) * 1e-7; // stable tie-break
      if (score < bestScore) {
        bestScore = score;
        best = { kind: k, x: t.x, y: t.y };
      }
    }
    if (best) return best;
  }
  return null;
}
