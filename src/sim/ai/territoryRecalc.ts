import { STRUCTURE_DEFS } from '../constants.ts';
import { excavateRuinsTile } from '../tourism.ts';
import { MAP_SIZE, type StructureType, type WorldContext } from '../../types.ts';

/**
 * Fallback structure stats for Phase 4 buildings (`fishing_wharf`, `cannery`) while B4 registers them in
 * `STRUCTURE_DEFS` in `src/sim/constants.ts`. Automatically yields to `STRUCTURE_DEFS[kind]` once present.
 */
const PHASE4_STRUCTURE_FALLBACKS: Record<
  string,
  { woodCost: number; stoneCost: number; goldCost: number; maxHp: number; minEra: number; territoryRadius: number }
> = {
  fishing_wharf: { woodCost: 18, stoneCost: 8, goldCost: 12, maxHp: 160, minEra: 1, territoryRadius: 3 },
  cannery: { woodCost: 22, stoneCost: 16, goldCost: 30, maxHp: 180, minEra: 2, territoryRadius: 3 },
};

function getStructureDefSafe(kind: StructureType): {
  woodCost: number;
  stoneCost: number;
  goldCost: number;
  maxHp: number;
  minEra: number;
  territoryRadius: number;
} {
  return STRUCTURE_DEFS[kind] ?? PHASE4_STRUCTURE_FALLBACKS[kind] ?? {
    woodCost: 16,
    stoneCost: 8,
    goldCost: 10,
    maxHp: 140,
    minEra: 1,
    territoryRadius: 3,
  };
}

const TERR_DIST_BUF = new Float32Array(MAP_SIZE * MAP_SIZE);
const TERR_OWNER_BUF = new Int16Array(MAP_SIZE * MAP_SIZE);

interface TerrKernel {
  dx: Int8Array;
  dy: Int8Array;
  dist: Float32Array;
  len: number;
}
const TERR_KERNEL_CACHE = new Map<number, TerrKernel>();
function getTerrKernel(rad: number): TerrKernel {
  let k = TERR_KERNEL_CACHE.get(rad);
  if (k) return k;
  const maxD = rad + 0.35;
  const dxs: number[] = [];
  const dys: number[] = [];
  const ds: number[] = [];
  for (let dy = -rad; dy <= rad; dy++) {
    for (let dx = -rad; dx <= rad; dx++) {
      const d = Math.hypot(dx, dy);
      if (d <= maxD) {
        dxs.push(dx);
        dys.push(dy);
        ds.push(d);
      }
    }
  }
  k = { dx: Int8Array.from(dxs), dy: Int8Array.from(dys), dist: Float32Array.from(ds), len: dxs.length };
  TERR_KERNEL_CACHE.set(rad, k);
  return k;
}

/**
 * Per-tile owner as `recalculateTerritories` read it in its first pass: -1 for null, the id for an integer id in
 * 0..32767, and TERR_OWNER_UNKNOWN for anything else (undefined, negative, fractional), which makes the second pass
 * re-read the tile instead of trusting the copy.
 */
const TERR_TILE_OWNER_BUF = new Int32Array(MAP_SIZE * MAP_SIZE);
const TERR_OWNER_UNKNOWN = -0x40000000;
const TOTAL_TERR_TILES = MAP_SIZE * MAP_SIZE;

/** Test hook: replaces recalculateTerritories everywhere (an equivalence test runs the sim on the old version). */
let territoryRecalcOverride: ((ctx: WorldContext) => void) | null = null;
export function setTerritoryRecalcOverride(fn: ((ctx: WorldContext) => void) | null): void {
  territoryRecalcOverride = fn;
}

/**
 * Gives every unclaimed tile (no building / zone of a living owner) the owner of the nearest claiming tile.
 *
 * Cost: on the showcase city this was ~6.6 ms per call, almost all of it two whole-map loops of slow (megamorphic)
 * tile reads; only a few hundred tiles claim land. The first loop now also copies each tile's owner into a typed
 * array, and the second loop compares that copy with the computed owner and only touches the tiles where they
 * differ, re-checking each of them with the original tests on the live tile. That is exact: nothing between the two
 * loops writes a tile, and the second loop only writes the tile it is on (excavateRuinsTile touches that tile and the
 * civ), so a tile whose copied owner equals the computed one would have been skipped by the original loop too.
 * `territoryRecalcEquivalence.test.ts` checks this against the original two-loop version.
 */
export function recalculateTerritories(ctx: WorldContext): number {
  if (territoryRecalcOverride) {
    territoryRecalcOverride(ctx);
    return -1;
  }
  const bestDist = TERR_DIST_BUF.fill(999);
  const ownerMap = TERR_OWNER_BUF.fill(-1);
  const tileOwner = TERR_TILE_OWNER_BUF;
  const tiles = ctx.tiles;
  let ownerChanged = 0;
  const deadCivIds = new Set<number>();
  for (let i = 0; i < ctx.civs.length; i++) {
    if (!ctx.civs[i].isAlive && ctx.civs[i].id !== ctx.chosenCivId) {
      deadCivIds.add(ctx.civs[i].id);
    }
  }

  for (let y = 0; y < MAP_SIZE; y++) {
    const row = tiles[y];
    const rowBase = y * MAP_SIZE;
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      const tileOwnerId = t.ownerCivId;
      // Nobody's pass would ever clear a camp on unowned land (older saves can hold some).
      if (tileOwnerId === null && t.hasEncampment) {
        t.hasEncampment = undefined;
        ctx.markTileDirty?.(x, y);
      }
      tileOwner[rowBase + x] =
        tileOwnerId === null
          ? -1
          : (tileOwnerId & 0x7fff) === tileOwnerId
            ? tileOwnerId
            : TERR_OWNER_UNKNOWN;
      // A Viaduct Station is a marker, not a building, but it claims land like a train station so it never drops out
      // of the rail network when it stands between stations (see isViaductStation).
      const halt = t.viaductHalt === true;
      const isArchPark = t.structure === 'ruins' && t.ruinKind === 'archaeological_park';
      const hasBuilding = (t.structure !== 'none' && (t.structure !== 'ruins' || isArchPark)) || halt;
      const hasZone = t.zone !== 'none';
      if ((!hasBuilding && !hasZone) || tileOwnerId === null || deadCivIds.has(tileOwnerId)) {
        continue;
      }
      const rad = hasBuilding
        ? Math.max(
            isArchPark ? 2 : t.structure !== 'none' && t.structure !== 'ruins' ? getStructureDefSafe(t.structure).territoryRadius : 0,
            halt ? STRUCTURE_DEFS.train_station.territoryRadius : 0
          )
        : 2;
      if (rad <= 0) continue;

      const kernel = getTerrKernel(rad);
      const kLen = kernel.len;
      const kDx = kernel.dx;
      const kDy = kernel.dy;
      const kDist = kernel.dist;
      const ownerId = tileOwnerId;
      const seaMaxD = t.structure === 'sea_fort' ? 3.5 : 1.5;

      for (let i = 0; i < kLen; i++) {
        const nx = x + kDx[i];
        const ny = y + kDy[i];
        if (nx < 0 || nx >= MAP_SIZE || ny < 0 || ny >= MAP_SIZE) continue;
        const d = kDist[i];
        const nt = tiles[ny][nx];
        if (nt.elevation === 0 && d > seaMaxD) continue;
        const nIdx = ny * MAP_SIZE + nx;
        if (d < bestDist[nIdx]) {
          bestDist[nIdx] = d;
          ownerMap[nIdx] = ownerId;
        }
      }
    }
  }

  for (let idx = 0; idx < TOTAL_TERR_TILES; idx++) {
    // Same owner as computed: the original loop would skip this tile (claiming or not), so do not read it again
    if (tileOwner[idx] === ownerMap[idx]) continue;
    const y = (idx / MAP_SIZE) | 0;
    const x = idx - y * MAP_SIZE;
    const t = tiles[y][x];
    if (
      ((t.structure !== 'none' && (t.structure !== 'ruins' || t.ruinKind === 'archaeological_park')) || t.zone !== 'none' || t.viaductHalt === true) &&
      t.ownerCivId !== null &&
      !deadCivIds.has(t.ownerCivId)
    ) {
      continue;
    }
    const o = ownerMap[idx];
    const nextOwner = o === -1 ? null : o;
    if (t.ownerCivId !== nextOwner) {
      ownerChanged++;
      t.ownerCivId = nextOwner;
      t.hasEncampment = undefined; // tents do not stay on land that changes hands
      if (nextOwner === null && t.zone !== 'none') {
        t.zone = 'none';
        t.zoneDensity = 1;
      }
      // AI civs auto-excavate newly claimed ruins for relic swap diversity; players actively choose Fund Dig vs Preserve Park.
      if (t.structure === 'ruins' && !t.excavated && nextOwner !== null && nextOwner !== ctx.chosenCivId) {
        const claimCiv = ctx.getCiv(nextOwner);
        if (claimCiv) excavateRuinsTile(ctx, claimCiv, t);
      }
      ctx.markTileDirty?.(x, y);
    }
  }
  return ownerChanged;
}
