/**
 * recalculateTerritories (civAi.ts) reads each tile once and only revisits the tiles whose owner changes. It must give
 * exactly what the original two-loop version gives. The original is kept below as the oracle and is driven through
 * `setTerritoryRecalcOverride`:
 *
 * 1. Random edits (structures, zones, ruins, viaduct halts, dead civs, odd owner values) on a seeded world: the same
 *    tiles, civs, chronicle and markTileDirty calls, in the same order.
 * 2. The showcase city stepped tick by tick with the oracle and with the new version: the same state hash every tick.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { recalculateTerritories, setTerritoryRecalcOverride } from '../sim/civAi.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { excavateRuinsTile } from '../sim/tourism.ts';
import { MAP_SIZE, type StructureType, type Tile, type WorldContext } from '../types.ts';
import { SHOWCASE_SIM_TIMEOUT_MS } from './support/timeouts.ts';

// ---- The original recalculateTerritories (before the single-read rewrite), verbatim apart from its buffers ----
const REF_DIST_BUF = new Float32Array(MAP_SIZE * MAP_SIZE);
const REF_OWNER_BUF = new Int16Array(MAP_SIZE * MAP_SIZE);
const REF_KERNELS = new Map<number, { dx: Int8Array; dy: Int8Array; dist: Float32Array; len: number }>();
function getTerrKernel(rad: number): { dx: Int8Array; dy: Int8Array; dist: Float32Array; len: number } {
  let k = REF_KERNELS.get(rad);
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
  REF_KERNELS.set(rad, k);
  return k;
}

function referenceRecalculateTerritories(ctx: WorldContext): void {
  const bestDist = REF_DIST_BUF.fill(999);
  const ownerMap = REF_OWNER_BUF.fill(-1);
  const tiles = ctx.tiles;
  const deadCivIds = new Set<number>();
  for (let i = 0; i < ctx.civs.length; i++) {
    if (!ctx.civs[i].isAlive && ctx.civs[i].id !== ctx.chosenCivId) {
      deadCivIds.add(ctx.civs[i].id);
    }
  }

  for (let y = 0; y < MAP_SIZE; y++) {
    const row = tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      // A Viaduct Station is a marker, not a building, but it claims land like a train station so it never drops out
      // of the rail network when it stands between stations (see isViaductStation).
      const halt = t.viaductHalt === true;
      // Ruins preserved as an archaeological park claim land like a small building
      const isArchPark = t.structure === 'ruins' && t.ruinKind === 'archaeological_park';
      const hasBuilding = (t.structure !== 'none' && (t.structure !== 'ruins' || isArchPark)) || halt;
      const hasZone = t.zone !== 'none';
      if ((!hasBuilding && !hasZone) || t.ownerCivId === null || deadCivIds.has(t.ownerCivId)) {
        continue;
      }
      const rad = hasBuilding
        ? Math.max(
            isArchPark
              ? 2
              : t.structure !== 'none' && t.structure !== 'ruins'
                ? STRUCTURE_DEFS[t.structure].territoryRadius
                : 0,
            halt ? STRUCTURE_DEFS.train_station.territoryRadius : 0
          )
        : 2;
      if (rad <= 0) continue;

      const kernel = getTerrKernel(rad);
      const kLen = kernel.len;
      const kDx = kernel.dx;
      const kDy = kernel.dy;
      const kDist = kernel.dist;
      const ownerId = t.ownerCivId;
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

  for (let y = 0; y < MAP_SIZE; y++) {
    const row = tiles[y];
    const rowBase = y * MAP_SIZE;
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (
        ((t.structure !== 'none' && (t.structure !== 'ruins' || t.ruinKind === 'archaeological_park')) ||
          t.zone !== 'none' ||
          t.viaductHalt === true) &&
        t.ownerCivId !== null &&
        !deadCivIds.has(t.ownerCivId)
      ) {
        continue;
      }
      const o = ownerMap[rowBase + x];
      const nextOwner = o === -1 ? null : o;
      if (t.ownerCivId !== nextOwner) {
        t.ownerCivId = nextOwner;
        if (nextOwner === null && t.zone !== 'none') {
          t.zone = 'none';
          t.zoneDensity = 1;
        }
        // The player chooses what to do with their own ruins; only AI civs excavate automatically
        if (t.structure === 'ruins' && !t.excavated && nextOwner !== null && nextOwner !== ctx.chosenCivId) {
          const claimCiv = ctx.getCiv(nextOwner);
          if (claimCiv) excavateRuinsTile(ctx, claimCiv, t);
        }
        ctx.markTileDirty?.(x, y);
      }
    }
  }
}

// ---- end of the original ----

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function fnv(str: string, seed = 0x811c9dc5): number {
  let h = seed;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

function stateHash(world: WorldState): string {
  let h = fnv(world.serialize());
  for (const row of world.tiles) h = fnv(JSON.stringify(row), h);
  h = fnv(JSON.stringify(world.units), h);
  h = fnv(JSON.stringify(world.civs), h);
  h = fnv(JSON.stringify(world.chronicle), h);
  h = fnv(String(world.rng()), h); // the rng stream position (consumes one draw identically on both sides)
  return h.toString(16);
}

const STRUCTS: StructureType[] = (Object.keys(STRUCTURE_DEFS) as StructureType[]).filter((s) => s !== 'none');

/** Same random edits on any world built from the same seed. */
function scramble(world: WorldState, seed: number): void {
  const rand = lcg(seed);
  const civIds = world.civs.map((c) => c.id);
  const zones: Tile['zone'][] = ['none', 'residential', 'commercial', 'industrial'];
  for (let i = 0; i < 1500; i++) {
    const t = world.tiles[Math.floor(rand() * MAP_SIZE)][Math.floor(rand() * MAP_SIZE)];
    const r = rand();
    if (r < 0.3) {
      t.structure = STRUCTS[Math.floor(rand() * STRUCTS.length)];
      t.ownerCivId = civIds[Math.floor(rand() * civIds.length)];
    } else if (r < 0.45) {
      t.structure = 'none';
      t.zone = zones[Math.floor(rand() * zones.length)];
      t.ownerCivId = rand() < 0.8 ? civIds[Math.floor(rand() * civIds.length)] : null;
    } else if (r < 0.55) {
      t.structure = 'ruins';
      t.excavated = false;
      t.ruinKind = rand() < 0.5 ? 'archaeological_park' : undefined;
      t.ownerCivId = rand() < 0.5 ? null : civIds[0];
    } else if (r < 0.6) {
      t.viaductHalt = true;
      t.ownerCivId = civIds[Math.floor(rand() * civIds.length)];
    } else if (r < 0.75) {
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = civIds[Math.floor(rand() * civIds.length)];
    } else if (r < 0.8) {
      // Owner values outside the usual range must take the same path as in the original
      const odd = [undefined, -1, 1.5, 40000, 0];
      (t as { ownerCivId: unknown }).ownerCivId = odd[Math.floor(rand() * odd.length)];
    } else {
      t.ownerCivId = null;
    }
  }
}

function recordDirty(world: WorldState): number[] {
  const marks: number[] = [];
  const orig = world.markTileDirty.bind(world);
  world.markTileDirty = (x: number, y: number, ...rest: unknown[]) => {
    marks.push(y * MAP_SIZE + x);
    (orig as (...a: unknown[]) => void)(x, y, ...rest);
  };
  return marks;
}

afterEach(() => setTerritoryRecalcOverride(null));

describe('recalculateTerritories single-read rewrite', () => {
  it('matches the original on randomly edited worlds, including dead civs and odd owner values', () => {
    for (let trial = 0; trial < 4; trial++) {
      const results: Array<{ hash: string; marks: number[]; changedOwners: number }> = [];
      for (const useRef of [true, false]) {
        setTerritoryRecalcOverride(useRef ? referenceRecalculateTerritories : null);
        const world = new WorldState('living_pantheon', 2026 + trial);
        scramble(world, 99 + trial);
        if (trial % 2 === 1 && world.civs.length > 1) {
          const victim = world.civs.find((c) => c.id !== world.chosenCivId);
          if (victim) victim.isAlive = false;
        }
        const before = world.tiles.flat().map((t) => t.ownerCivId);
        const marks = recordDirty(world);
        recalculateTerritories(world);
        recalculateTerritories(world); // a second run on its own output (claims by newly owned zone tiles)
        const after = world.tiles.flat().map((t) => t.ownerCivId);
        let changedOwners = 0;
        for (let i = 0; i < after.length; i++) if (after[i] !== before[i]) changedOwners++;
        results.push({ hash: stateHash(world), marks, changedOwners });
      }
      expect(results[0].changedOwners).toBeGreaterThan(50); // the edits really moved borders
      expect(results[1].marks).toEqual(results[0].marks);
      expect(results[1].hash).toBe(results[0].hash);
    }
  }, 60_000);

  it(
    'steps the showcase city to the same state hash, tick for tick',
    () => {
      const TICKS = 8;
      const FRAMES = 20;
      const run = (useRef: boolean): string[] => {
        setTerritoryRecalcOverride(useRef ? referenceRecalculateTerritories : null);
        const world = createShowcaseMetropolis();
        const hashes = [stateHash(world)];
        for (let i = 0; i < TICKS; i++) {
          for (let f = 0; f < FRAMES; f++) world.stepRealtime(1 / 60, 1 / 60);
          world.stepWorldTick();
          hashes.push(stateHash(world));
        }
        return hashes;
      };
      const base = run(true);
      const opt = run(false);
      expect(opt).toEqual(base);
    },
    SHOWCASE_SIM_TIMEOUT_MS
  );
});
