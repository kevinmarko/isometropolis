import { WorldState } from '../../sim/engine.ts';
import { createShowcaseMetropolis } from '../../sim/showcaseCity.ts';
import { lastWearTickByGrid } from '../../sim/city/roadNetworkHelpers.ts';
import { copyTilePlain } from '../../sim/tileShape.ts';
import { seedWaterContamRegistryTick } from '../../sim/utilities/water.ts';
import { cloneCurveTileGeom } from '../../sim/world/packedTiles.ts';
import type { Tile } from '../../types.ts';

function cloneNestedTileFields(c: Tile, src: Tile): void {
  if (src.multiTileOrigin) c.multiTileOrigin = { x: src.multiTileOrigin.x, y: src.multiTileOrigin.y };
  if (src.multiTileSize) c.multiTileSize = { w: src.multiTileSize.w, h: src.multiTileSize.h };
  if (src.skybridgeTo) c.skybridgeTo = { x: src.skybridgeTo.x, y: src.skybridgeTo.y };
  if (src.elevatedDeck) {
    const d = { ...src.elevatedDeck };
    if (d.partnerOffset) d.partnerOffset = { x: d.partnerOffset.x, y: d.partnerOffset.y };
    if (d.atGrade) d.atGrade = { ...d.atGrade };
    if (d.curveGeom) d.curveGeom = cloneCurveTileGeom(d.curveGeom);
    c.elevatedDeck = d;
  }
  if (src.tunnelTube) c.tunnelTube = { ...src.tunnelTube };
  if (src.curveGeom) c.curveGeom = cloneCurveTileGeom(src.curveGeom);
  if (src.railCurveGeom) c.railCurveGeom = cloneCurveTileGeom(src.railCurveGeom);
  if (src.subwayCurveGeom) c.subwayCurveGeom = cloneCurveTileGeom(src.subwayCurveGeom);
  if (src.dirFlow) c.dirFlow = [src.dirFlow[0], src.dirFlow[1], src.dirFlow[2], src.dirFlow[3]];
  if (src.customCoaster) c.customCoaster = JSON.parse(JSON.stringify(src.customCoaster));
}

function cloneTileFast(t: Tile): Tile {
  const c: Tile = copyTilePlain(t);
  cloneNestedTileFields(c, t);
  return c;
}

function cloneTilesFast(src: Tile[][]): Tile[][] {
  const h = src.length;
  const out = new Array<Tile[]>(h);
  for (let y = 0; y < h; y++) {
    const row = src[y];
    const w = row.length;
    const dst = new Array<Tile>(w);
    for (let x = 0; x < w; x++) {
      dst[x] = cloneTileFast(row[x]);
    }
    out[y] = dst;
  }
  return out;
}

interface CachedWorldEntry {
  base: WorldState;
  meta: Record<string, unknown>;
  typedArrayKeys: string[];
  mapKeys: string[];
  hasWaterContam: boolean;
}

function createEntry(buildBase: () => WorldState): CachedWorldEntry {
  // Round-trip through serialize/deserialize once so cached `base` matches the exact post-deserialize state.
  const base = WorldState.deserialize(buildBase().serialize());
  const meta: Record<string, unknown> = {};
  const typedArrayKeys: string[] = [];
  const mapKeys: string[] = [];
  const rec = base as unknown as Record<string, unknown>;
  for (const key of Object.keys(rec)) {
    if (
      key === 'tiles' ||
      key === 'tickSteps' ||
      key === 'deferredResults' ||
      key === 'deferredIndependent'
    ) {
      continue;
    }
    const v = rec[key];
    if (typeof v === 'function') continue;
    if (v instanceof Map) {
      mapKeys.push(key);
    } else if (ArrayBuffer.isView(v)) {
      typedArrayKeys.push(key);
    } else if (v instanceof Set || v instanceof WeakMap || v instanceof WeakSet) {
      // Handled via fresh empty instance or skipped if transient
      continue;
    } else {
      meta[key] = v;
    }
  }
  let hasWaterContam = false;
  for (let y = 0; y < base.tiles.length && !hasWaterContam; y++) {
    const row = base.tiles[y];
    for (let x = 0; x < row.length; x++) {
      if ((row[x].waterContam ?? 0) > 0) {
        hasWaterContam = true;
        break;
      }
    }
  }
  return {
    base,
    meta: structuredClone(meta),
    typedArrayKeys,
    mapKeys,
    hasWaterContam,
  };
}

function instantiateFromEntry(entry: CachedWorldEntry): WorldState {
  const base = entry.base;
  const w = new WorldState(base.mapPreset, base.worldSeed, true);
  const meta = structuredClone(entry.meta);
  const dst = w as unknown as Record<string, unknown>;
  const src = base as unknown as Record<string, unknown>;
  for (const key of Object.keys(meta)) {
    dst[key] = meta[key];
  }
  for (const key of entry.typedArrayKeys) {
    const arr = src[key] as ArrayBufferView & { slice: () => unknown };
    dst[key] = typeof arr?.slice === 'function' ? arr.slice() : arr;
  }
  for (const key of entry.mapKeys) {
    const m = src[key] as Map<unknown, unknown>;
    if (key === 'playerClearedUntil') {
      dst[key] = new Map(m);
    } else {
      dst[key] = structuredClone(m);
    }
  }
  w.tiles = cloneTilesFast(base.tiles);
  seedWaterContamRegistryTick(w.tiles, w.totalTicks, entry.hasWaterContam);
  lastWearTickByGrid.set(w.tiles, w.totalTicks);
  return w;
}

/**
 * Lazily builds a base world once, caches an immutable post-deserialize copy plus
 * compact metadata JSON, and returns a fresh isolated WorldState on every call
 * without re-running JSON tile parsing or full city evaluations.
 */
export function cachedWorldFactory(buildBase: () => WorldState): () => WorldState {
  let entry: CachedWorldEntry | null = null;
  return () => {
    if (entry === null) {
      entry = createEntry(buildBase);
    }
    return instantiateFromEntry(entry);
  };
}

const keyedCache = new Map<string, CachedWorldEntry>();

/**
 * Keyed variant of {@link cachedWorldFactory} for test files that use multiple
 * preset or seed combinations. Each key is built once and cloned fresh per call.
 */
export function cachedWorldFromKey(key: string, buildBase: () => WorldState): WorldState {
  let entry = keyedCache.get(key);
  if (entry === undefined) {
    entry = createEntry(buildBase);
    keyedCache.set(key, entry);
  }
  return instantiateFromEntry(entry);
}

/**
 * Convenience helper for tests that repeatedly mutate a fresh `createShowcaseMetropolis()`.
 */
export function cachedShowcaseWorld(key = 'showcase'): WorldState {
  return cachedWorldFromKey(key, () => createShowcaseMetropolis());
}
