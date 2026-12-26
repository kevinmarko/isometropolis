/**
 * Upland Impounding Hydroelectric Dam (`hydro_dam`) simulation.
 *
 * Distinct from the coastal `flood_dam` (which shields low deltas from sea-level surge):
 * an upland `hydro_dam` is a 2×2 concrete arch-gravity dam placed across an upland valley,
 * hillside saddle, or riverbank gorge (`elevation` 1..3 with surrounding higher terrain).
 * It impounds an upstream valley reservoir (bounded to at most `MAX_RESERVOIR_TILES` natural
 * unbuilt tiles behind its upstream face, never flooding buildings or leaking downstream),
 * computes hydraulic head + reservoir volume, and feeds high-output zero-carbon baseload MW
 * into the power grid.
 *
 * Determinism & saves:
 * - Zero `Math.random()`: BFS traversal order is fixed and deterministic.
 * - `reservoirDepth`, `reservoirWaterY`, and `reservoirDamKey` are derived from placed
 *   `hydro_dam` tiles via `recomputeAllHydroReservoirs(world)` on load and tick sync, keeping
 *   packed save bytes unchanged and 100% compatible with legacy saves.
 */
import type { Season, Tile } from '../types.ts';
import { ELEV_UNIT } from '../render3d/coords3d.ts';
import { hydroSeasonFactor } from './seasons.ts';

/** Hard cap on tiles impounded by a single hydroelectric dam (prevents map-wide flooding). */
export const MAX_RESERVOIR_TILES = 24;

/** Maximum BFS graph distance from the dam's upstream intake face. */
export const RESERVOIR_MAX_REACH = 7;

/** Minimum buildProgress for a `hydro_dam` to impound water and generate power. */
export const HYDRO_DAM_ACTIVE_PROGRESS = 80;

/** Clean renewable power calibration constants (MW). */
export const HYDRO_DAM_BASE_MW = 180;
export const HYDRO_DAM_HEAD_MW_PER_UNIT = 240;
export const HYDRO_DAM_VOLUME_MW_PER_TILE = 28;
export const HYDRO_DAM_MAX_MW = 1600;

export type DamRot = 0 | 1 | 2 | 3;

export interface DamDirectionVectors {
  /** Downstream (+V in Frame local coords: spillway, powerhouse, tailrace). */
  downX: number;
  downY: number;
  /** Upstream (-V in Frame local coords: impounded reservoir & intake gates). */
  upX: number;
  upY: number;
  /** Lateral axis (+U in Frame local coords: across the dam crest). */
  latX: number;
  latY: number;
}

export interface ImpoundedTileSpec {
  x: number;
  y: number;
  /** Water column depth above the tile's terrain elevation (in elevation units, > 0). */
  depth: number;
  /** World-space Y height of the impounded reservoir surface (`(elevation + depth) * ELEV_UNIT`). */
  waterY: number;
}

export interface HydroImpoundmentResult {
  damKey: string;
  damX: number;
  damY: number;
  rot: DamRot;
  /** Elevation of the dam crest water surface (elevation units). */
  crestElev: number;
  /** Elevation of the downstream tailwater edge (elevation units). */
  tailwaterElev: number;
  /** Effective hydraulic head (`crestElev - tailwaterElev`, in elevation units). */
  headElev: number;
  /** Ordered list of upstream tiles impounded by this dam (`length <= MAX_RESERVOIR_TILES`). */
  tiles: ImpoundedTileSpec[];
}

export interface HydroPlacementCheck {
  ok: boolean;
  reason?: string;
  suggestedRot: DamRot;
}

export interface HydroWorldLike {
  tiles: Tile[][];
  markTileDirty?: (x: number, y: number, immediate?: boolean) => void;
}

/**
 * Matches `render3d/buildings/kit.ts` `Frame` orientation:
 * - `rot = 0`: downstream `+V = (0, +1)` South, upstream `-V = (0, -1)` North
 * - `rot = 1`: downstream `+V = (+1, 0)` East,  upstream `-V = (-1, 0)` West
 * - `rot = 2`: downstream `+V = (0, -1)` North, upstream `-V = (0, +1)` South
 * - `rot = 3`: downstream `+V = (-1, 0)` West,  upstream `-V = (+1, 0)` East
 */
export function getDamUpstreamDownstreamDirs(rot: number | undefined): DamDirectionVectors {
  const r = ((((rot ?? 0) | 0) % 4) + 4) % 4;
  switch (r) {
    case 1:
      return { downX: 1, downY: 0, upX: -1, upY: 0, latX: 0, latY: -1 };
    case 2:
      return { downX: 0, downY: -1, upX: 0, upY: 1, latX: -1, latY: 0 };
    case 3:
      return { downX: -1, downY: 0, upX: 1, upY: 0, latX: 0, latY: 1 };
    default:
      return { downX: 0, downY: 1, upX: 0, upY: -1, latX: 1, latY: 0 };
  }
}

export function hydroDamKey(damX: number, damY: number): string {
  return `${damX},${damY}`;
}

/**
 * Natural unbuilt upland tile eligible to hold impounded reservoir water.
 * Never floods buildings, roads, bridges, canals, lava, or existing sea-level water.
 */
export function isImpoundableTile(t: Tile | undefined | null): boolean {
  if (!t) return false;
  if (t.structure !== 'none') return false;
  if (t.terrain === 'lava' || t.terrain === 'water' || t.terrain === 'deep_water') return false;
  return t.elevation >= 1;
}

function damFootprintDims(damTile: Tile | undefined): { ox: number; oy: number; mw: number; mh: number } {
  if (!damTile) return { ox: 0, oy: 0, mw: 2, mh: 2 };
  const ox = damTile.multiTileOrigin?.x ?? damTile.x;
  const oy = damTile.multiTileOrigin?.y ?? damTile.y;
  const mw = damTile.multiTileSize?.w ?? 2;
  const mh = damTile.multiTileSize?.h ?? 2;
  return { ox, oy, mw, mh };
}

function edgeCoordsForFace(
  ox: number,
  oy: number,
  mw: number,
  mh: number,
  dirX: number,
  dirY: number
): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  if (dirY === -1) {
    for (let dx = 0; dx < mw; dx++) out.push({ x: ox + dx, y: oy - 1 });
  } else if (dirY === 1) {
    for (let dx = 0; dx < mw; dx++) out.push({ x: ox + dx, y: oy + mh });
  } else if (dirX === -1) {
    for (let dy = 0; dy < mh; dy++) out.push({ x: ox - 1, y: oy + dy });
  } else {
    for (let dy = 0; dy < mh; dy++) out.push({ x: ox + mw, y: oy + dy });
  }
  return out;
}

/**
 * Pure deterministic BFS flood-fill behind the dam's upstream face.
 * Computes the impounded upland reservoir tiles, crest level, tailwater level, and hydraulic head.
 */
export function computeHydroImpoundment(
  tiles: ReadonlyArray<ReadonlyArray<Tile>>,
  damX: number,
  damY: number,
  damRot?: DamRot
): HydroImpoundmentResult {
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;
  const damTile = tiles[damY]?.[damX];
  const { ox, oy, mw, mh } = damTile
    ? damFootprintDims(damTile)
    : { ox: damX, oy: damY, mw: 2, mh: 2 };
  const rot = ((((damRot ?? damTile?.buildingRot ?? 0) | 0) % 4) + 4) % 4 as DamRot;
  const dirs = getDamUpstreamDownstreamDirs(rot);
  const key = hydroDamKey(ox, oy);

  if (h === 0 || w === 0 || !damTile) {
    return {
      damKey: key,
      damX: ox,
      damY: oy,
      rot,
      crestElev: 1.85,
      tailwaterElev: 1,
      headElev: 0.85,
      tiles: [],
    };
  }

  let damBaseElev = 0;
  for (let dy = 0; dy < mh; dy++) {
    for (let dx = 0; dx < mw; dx++) {
      const c = tiles[oy + dy]?.[ox + dx];
      if (c && c.elevation > damBaseElev) damBaseElev = c.elevation;
    }
  }
  if (damBaseElev < 1) damBaseElev = Math.max(1, damTile.elevation);

  const upEdge = edgeCoordsForFace(ox, oy, mw, mh, dirs.upX, dirs.upY);
  const downEdge = edgeCoordsForFace(ox, oy, mw, mh, dirs.downX, dirs.downY);

  // Sample downstream tailwater elevation from the downstream apron tiles.
  let tailwaterElev = damBaseElev;
  let sawDown = false;
  for (const p of downEdge) {
    const dt = tiles[p.y]?.[p.x];
    if (!dt) continue;
    const e = dt.elevation;
    if (!sawDown || e < tailwaterElev) {
      tailwaterElev = e;
      sawDown = true;
    }
  }
  tailwaterElev = Math.max(0, Math.min(damBaseElev, tailwaterElev));

  // Determine the upstream basin floor cap: handles both flat canyon floors (<= damBaseElev)
  // and gently stepped foothill valleys (+1 immediately behind the dam, bounded by +2 ridges).
  let minUpElev = Number.POSITIVE_INFINITY;
  for (const p of upEdge) {
    const ut = tiles[p.y]?.[p.x];
    if (!isImpoundableTile(ut)) continue;
    if (ut!.elevation < minUpElev) minUpElev = ut!.elevation;
  }

  let basinCapElev = damBaseElev;
  let crestElev = Number((damBaseElev + 0.85).toFixed(3));
  if (minUpElev === damBaseElev + 1) {
    basinCapElev = minUpElev;
    crestElev = Number((minUpElev + 0.75).toFixed(3));
  }

  const headElev = Math.max(0.5, Number((crestElev - tailwaterElev).toFixed(3)));

  if (!Number.isFinite(minUpElev) || minUpElev > basinCapElev) {
    return {
      damKey: key,
      damX: ox,
      damY: oy,
      rot,
      crestElev,
      tailwaterElev,
      headElev,
      tiles: [],
    };
  }

  // Upstream half-plane reference point (any point on the upstream edge row/col).
  const refX = upEdge[0].x;
  const refY = upEdge[0].y;
  const inUpstreamHalfPlane = (tx: number, ty: number): boolean =>
    (tx - refX) * dirs.upX + (ty - refY) * dirs.upY >= 0;

  const isInsideDamFootprint = (tx: number, ty: number): boolean =>
    tx >= ox && tx < ox + mw && ty >= oy && ty < oy + mh;

  // Deterministic BFS queue: [x, y, dist]
  const visited = new Set<number>();
  const queue: Array<[number, number, number]> = [];

  for (const p of upEdge) {
    if (p.x < 0 || p.y < 0 || p.x >= w || p.y >= h) continue;
    const ut = tiles[p.y]?.[p.x];
    if (!isImpoundableTile(ut)) continue;
    if (ut!.elevation > basinCapElev) continue;
    const idx = p.y * w + p.x;
    if (visited.has(idx)) continue;
    visited.add(idx);
    queue.push([p.x, p.y, 0]);
  }

  // Canonical neighbor order relative to the dam: upstream first, then lateral left/right, then back toward dam.
  const neighborDirs: ReadonlyArray<readonly [number, number]> = [
    [dirs.upX, dirs.upY],
    [dirs.latX, dirs.latY],
    [-dirs.latX, -dirs.latY],
    [dirs.downX, dirs.downY],
  ];

  const impounded: ImpoundedTileSpec[] = [];
  let qHead = 0;
  while (qHead < queue.length && impounded.length < MAX_RESERVOIR_TILES) {
    const [cx, cy, dist] = queue[qHead++];
    const ct = tiles[cy]?.[cx];
    if (!isImpoundableTile(ct)) continue;
    if (ct!.elevation > basinCapElev) continue;

    const depth = Math.max(0.25, Number((crestElev - ct!.elevation).toFixed(3)));
    const waterY = Number(((ct!.elevation + depth) * ELEV_UNIT).toFixed(4));
    impounded.push({ x: cx, y: cy, depth, waterY });

    if (dist >= RESERVOIR_MAX_REACH) continue;

    for (let i = 0; i < neighborDirs.length; i++) {
      const nx = cx + neighborDirs[i][0];
      const ny = cy + neighborDirs[i][1];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      if (isInsideDamFootprint(nx, ny)) continue;
      if (!inUpstreamHalfPlane(nx, ny)) continue;
      const nIdx = ny * w + nx;
      if (visited.has(nIdx)) continue;
      const nt = tiles[ny]?.[nx];
      if (!isImpoundableTile(nt)) continue;
      if (nt!.elevation > basinCapElev) continue;
      // Keep the reservoir anchored to valley walls or compact channel width:
      // lateral spread stays within +-4 tiles of the dam's centerline so open plains don't turn into squares.
      const centerU = ox + (mw - 1) * 0.5;
      const centerV = oy + (mh - 1) * 0.5;
      const latDist = Math.abs((nx - centerU) * dirs.latX + (ny - centerV) * dirs.latY);
      if (latDist > 4.5) continue;
      visited.add(nIdx);
      queue.push([nx, ny, dist + 1]);
    }
  }

  return {
    damKey: key,
    damX: ox,
    damY: oy,
    rot,
    crestElev,
    tailwaterElev,
    headElev,
    tiles: impounded,
  };
}

/**
 * Picks the best cardinal rotation (`0..3`) for placing an upland `hydro_dam` at `(ox, oy)`:
 * maximizes hydraulic head and upstream impoundable basin area, with deterministic tie-breaking.
 */
export function resolveHydroDamRot(
  tiles: ReadonlyArray<ReadonlyArray<Tile>>,
  ox: number,
  oy: number,
  mw = 2,
  mh = 2
): DamRot {
  const baseTile = tiles[oy]?.[ox];
  if (!baseTile) return 0;

  let bestRot: DamRot = 0;
  let bestScore = Number.NEGATIVE_INFINITY;

  for (const rot of [0, 1, 2, 3] as const) {
    const dirs = getDamUpstreamDownstreamDirs(rot);
    const upEdge = edgeCoordsForFace(ox, oy, mw, mh, dirs.upX, dirs.upY);
    const downEdge = edgeCoordsForFace(ox, oy, mw, mh, dirs.downX, dirs.downY);

    let upSum = 0;
    let upImpoundable = 0;
    for (const p of upEdge) {
      const ut = tiles[p.y]?.[p.x];
      if (!ut) continue;
      upSum += ut.elevation;
      if (isImpoundableTile(ut)) upImpoundable++;
    }
    let downSum = 0;
    let downCount = 0;
    for (const p of downEdge) {
      const dt = tiles[p.y]?.[p.x];
      if (!dt) continue;
      downSum += dt.elevation;
      downCount++;
    }

    // Score prefers lower downstream tailwater (higher head) and impoundable upstream basin.
    const downAvg = downCount > 0 ? downSum / downCount : baseTile.elevation;
    const upAvg = upEdge.length > 0 ? upSum / upEdge.length : baseTile.elevation;
    const probe = computeHydroImpoundment(tiles, ox, oy, rot);
    const score =
      probe.tiles.length * 10 +
      probe.headElev * 25 +
      (upAvg - downAvg) * 8 +
      upImpoundable * 4;
    if (score > bestScore) {
      bestScore = score;
      bestRot = rot;
    }
  }

  return bestRot;
}

/**
 * Validates upland valley / slope / riverbank placement for a 2×2 `hydro_dam`.
 * Rejects sea-level coastal water (`elevation === 0`, use `flood_dam` there), sheer cliffs,
 * volcanic lava, peaks (`elevation >= 4`), and completely flat lowland plains with no upland
 * valley or slope relief nearby.
 */
export function canPlaceHydroDamAt(
  tiles: ReadonlyArray<ReadonlyArray<Tile>>,
  ox: number,
  oy: number,
  mw = 2,
  mh = 2,
  rot?: DamRot
): HydroPlacementCheck {
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;
  const fallbackRot: DamRot = rot ?? 0;

  if (ox < 0 || oy < 0 || ox + mw > w || oy + mh > h) {
    return { ok: false, reason: 'Hydroelectric Dam footprint is out of map bounds.', suggestedRot: fallbackRot };
  }

  let minElev = 99;
  let maxElev = -1;
  for (let dy = 0; dy < mh; dy++) {
    for (let dx = 0; dx < mw; dx++) {
      const cell = tiles[oy + dy]?.[ox + dx];
      if (!cell || cell.terrain === 'lava') {
        return { ok: false, reason: 'Hydroelectric Dam cannot be built on volcanic terrain.', suggestedRot: fallbackRot };
      }
      if (cell.elevation <= 0 || cell.terrain === 'water' || cell.terrain === 'deep_water') {
        return {
          ok: false,
          reason: 'Hydroelectric Dam requires dry upland ground (use Delta Flood Dam on coastal water).',
          suggestedRot: fallbackRot,
        };
      }
      if (cell.elevation >= 4) {
        return {
          ok: false,
          reason: 'Hydroelectric Dam cannot sit on sheer mountain peaks (elevation 4); place in an upland valley or gorge.',
          suggestedRot: fallbackRot,
        };
      }
      if (cell.structure === 'hydro_dam' || cell.structure === 'flood_dam') {
        return { ok: false, reason: 'A dam already occupies this site.', suggestedRot: fallbackRot };
      }
      if (cell.elevation < minElev) minElev = cell.elevation;
      if (cell.elevation > maxElev) maxElev = cell.elevation;
    }
  }

  if (maxElev - minElev > 1) {
    return {
      ok: false,
      reason: 'Hydroelectric Dam requires a valley floor or gentle slope (max 1 elevation step across the 2×2 site).',
      suggestedRot: fallbackRot,
    };
  }

  // Must be on upland ground (elevation >= 2) OR beside upland hills/ridges/riverbanks within radius 2.
  let hasUplandOrValley = maxElev >= 2;
  if (!hasUplandOrValley) {
    outer: for (let ny = Math.max(0, oy - 2); ny <= Math.min(h - 1, oy + mh + 1); ny++) {
      for (let nx = Math.max(0, ox - 2); nx <= Math.min(w - 1, ox + mw + 1); nx++) {
        const nt = tiles[ny]?.[nx];
        if (!nt) continue;
        if (nt.elevation >= 2 || nt.hasWaterfall) {
          hasUplandOrValley = true;
          break outer;
        }
      }
    }
  }

  if (!hasUplandOrValley) {
    return {
      ok: false,
      reason: 'Hydroelectric Dam must be placed on upland terrain (hills/valleys) or foothills beside higher ground.',
      suggestedRot: fallbackRot,
    };
  }

  const suggestedRot = rot ?? resolveHydroDamRot(tiles, ox, oy, mw, mh);
  return { ok: true, suggestedRot };
}

/**
 * Computes clean zero-carbon hydroelectric output (MW) for the `hydro_dam` at `(damX, damY)`.
 * Scales monotonically with both hydraulic head (`headElev`) and upstream impounded reservoir volume.
 */
export function computeHydroDamPowerMW(
  tiles: ReadonlyArray<ReadonlyArray<Tile>>,
  damX: number,
  damY: number,
  season?: Season
): number {
  const t = tiles[damY]?.[damX];
  if (!t || t.structure !== 'hydro_dam') return 0;
  if (t.buildProgress < HYDRO_DAM_ACTIVE_PROGRESS) return 0;
  if ((t.onFire ?? 0) > 0 || (t.plagueTimer ?? 0) > 0) return 0;
  if (t.maxHp > 0 && t.hp < t.maxHp * 0.35) return 0;

  const imp = computeHydroImpoundment(tiles, damX, damY, t.buildingRot);
  const tileCount = imp.tiles.length;
  let totalVolume = 0;
  for (let i = 0; i < tileCount; i++) {
    totalVolume += imp.tiles[i].depth;
  }

  const headFactor = Math.max(0.5, imp.headElev);
  const rawMw =
    HYDRO_DAM_BASE_MW * (0.55 + 0.45 * headFactor) +
    totalVolume * HYDRO_DAM_VOLUME_MW_PER_TILE * (0.75 + 0.45 * headFactor) +
    (tileCount > 0 ? headFactor * HYDRO_DAM_HEAD_MW_PER_UNIT : 0);

  return Number(Math.min(HYDRO_DAM_MAX_MW, Math.max(0, rawMw * hydroSeasonFactor(season))).toFixed(2));
}

function isPrimaryActiveHydroDam(t: Tile | undefined): boolean {
  if (!t || t.structure !== 'hydro_dam') return false;
  if (t.multiTileOrigin && (t.multiTileOrigin.x !== t.x || t.multiTileOrigin.y !== t.y)) return false;
  if (t.buildProgress < HYDRO_DAM_ACTIVE_PROGRESS) return false;
  return true;
}

/**
 * Stamps `reservoirDepth`, `reservoirWaterY`, and `reservoirDamKey` onto upstream tiles impounded
 * by the `hydro_dam` at `(damX, damY)`, clearing any stale tiles formerly owned by that dam and
 * marking changed tiles dirty for chunk rebuild.
 */
export function applyHydroImpoundment(
  world: HydroWorldLike,
  damX: number,
  damY: number
): HydroImpoundmentResult {
  const tiles = world.tiles;
  const damTile = tiles[damY]?.[damX];
  const { ox, oy } = damTile ? damFootprintDims(damTile) : { ox: damX, oy: damY };
  const key = hydroDamKey(ox, oy);

  const primary = tiles[oy]?.[ox];
  if (!isPrimaryActiveHydroDam(primary)) {
    drainHydroReservoir(world, ox, oy);
    return {
      damKey: key,
      damX: ox,
      damY: oy,
      rot: (primary?.buildingRot ?? 0) as DamRot,
      crestElev: (primary?.elevation ?? 1) + 0.85,
      tailwaterElev: primary?.elevation ?? 1,
      headElev: 0.85,
      tiles: [],
    };
  }

  const result = computeHydroImpoundment(tiles, ox, oy, primary!.buildingRot);
  const nextByCoord = new Map<number, ImpoundedTileSpec>();
  const w = tiles[0]?.length ?? 0;
  for (let i = 0; i < result.tiles.length; i++) {
    const spec = result.tiles[i];
    nextByCoord.set(spec.y * w + spec.x, spec);
  }

  // Clear stale tiles previously owned by this dam that are no longer impounded.
  const h = tiles.length;
  for (let y = 0; y < h; y++) {
    const row = tiles[y];
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      if (t.reservoirDamKey !== key) continue;
      if (!nextByCoord.has(y * w + x)) {
        t.reservoirDepth = undefined;
        t.reservoirWaterY = undefined;
        t.reservoirDamKey = undefined;
        world.markTileDirty?.(x, y);
      }
    }
  }

  // Stamp current impounded tiles.
  for (let i = 0; i < result.tiles.length; i++) {
    const spec = result.tiles[i];
    const t = tiles[spec.y]?.[spec.x];
    if (!t) continue;
    const changed =
      t.reservoirDepth !== spec.depth ||
      t.reservoirWaterY !== spec.waterY ||
      t.reservoirDamKey !== key;
    if (changed) {
      t.reservoirDepth = spec.depth;
      t.reservoirWaterY = spec.waterY;
      t.reservoirDamKey = key;
      world.markTileDirty?.(spec.x, spec.y);
    }
  }

  return result;
}

/**
 * Drains every tile impounded by the demolished dam at `(damX, damY)` back to `undefined`,
 * marks those tiles dirty, and reconciles any remaining dams' reservoirs cleanly.
 */
export function drainHydroReservoir(world: HydroWorldLike, damX: number, damY: number): number {
  const tiles = world.tiles;
  const key = hydroDamKey(damX, damY);
  let drained = 0;
  const h = tiles.length;
  let hasOtherDams = false;

  for (let y = 0; y < h; y++) {
    const row = tiles[y];
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      if (t.reservoirDamKey === key) {
        t.reservoirDepth = undefined;
        t.reservoirWaterY = undefined;
        t.reservoirDamKey = undefined;
        world.markTileDirty?.(x, y);
        drained++;
      } else if (isPrimaryActiveHydroDam(t) && (t.x !== damX || t.y !== damY)) {
        hasOtherDams = true;
      }
    }
  }

  if (hasOtherDams) {
    recomputeAllHydroReservoirs(world);
  }
  return drained;
}

/**
 * Deterministic whole-map reservoir sync (used on save load, demolish reconciliation, and tick sync).
 * Recomputes every active `hydro_dam`'s upstream reservoir and updates only tiles whose reservoir
 * state actually changed, keeping legacy saves 100% compatible with zero extra packed tile bytes.
 */
export function recomputeAllHydroReservoirs(world: HydroWorldLike): number {
  const tiles = world.tiles;
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;
  if (h === 0 || w === 0) return 0;

  const activeDams: Tile[] = [];
  let hasAnyStamped = false;
  for (let y = 0; y < h; y++) {
    const row = tiles[y];
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      if (t.structure === 'hydro_dam' && isPrimaryActiveHydroDam(t)) {
        activeDams.push(t);
      }
      if (t.reservoirDamKey !== undefined || t.reservoirDepth !== undefined || t.reservoirWaterY !== undefined) {
        hasAnyStamped = true;
      }
    }
  }

  if (activeDams.length === 0 && !hasAnyStamped) return 0;

  // Build desired reservoir map in deterministic (y, x) dam order.
  // If two dams claim the same valley tile, keep the deeper impoundment (tie-break by earlier dam).
  const desired = new Map<number, { depth: number; waterY: number; damKey: string }>();
  for (let i = 0; i < activeDams.length; i++) {
    const dam = activeDams[i];
    const imp = computeHydroImpoundment(tiles, dam.x, dam.y, dam.buildingRot);
    for (let j = 0; j < imp.tiles.length; j++) {
      const spec = imp.tiles[j];
      const idx = spec.y * w + spec.x;
      const prev = desired.get(idx);
      if (!prev || spec.depth > prev.depth) {
        desired.set(idx, { depth: spec.depth, waterY: spec.waterY, damKey: imp.damKey });
      }
    }
  }

  let changedCount = 0;
  for (let y = 0; y < h; y++) {
    const row = tiles[y];
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      const want = desired.get(y * w + x);
      if (want) {
        if (
          t.reservoirDepth !== want.depth ||
          t.reservoirWaterY !== want.waterY ||
          t.reservoirDamKey !== want.damKey
        ) {
          t.reservoirDepth = want.depth;
          t.reservoirWaterY = want.waterY;
          t.reservoirDamKey = want.damKey;
          world.markTileDirty?.(x, y);
          changedCount++;
        }
      } else if (
        t.reservoirDepth !== undefined ||
        t.reservoirWaterY !== undefined ||
        t.reservoirDamKey !== undefined
      ) {
        t.reservoirDepth = undefined;
        t.reservoirWaterY = undefined;
        t.reservoirDamKey = undefined;
        world.markTileDirty?.(x, y);
        changedCount++;
      }
    }
  }

  return changedCount;
}

/** Per-tick reservoir sync hook called from `worldTick.ts` (zero allocations when no dams exist). */
export function stepHydroReservoirsTick(world: HydroWorldLike): void {
  recomputeAllHydroReservoirs(world);
}
