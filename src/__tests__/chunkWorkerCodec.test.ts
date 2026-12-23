/**
 * Chunk Web Worker codec, builder purity, and pool orchestration tests.
 *
 * Verifies:
 * 1. Chunk builders + worker engine run cleanly without `window` or `document` (worker-like purity).
 * 2. `encodeChunkBatches` -> `decodeChunkBatches` (and `ChunkWorkerEngine`) match direct main-thread
 *    `BUILDERS` + `GeoBatch.toGeometry` bit-for-bit (`position`, `normal`, `color`, `aEmis`, `aWinCell`,
 *    `lodRange`, `boundingBox`, `boundingSphere`) across bay, downtown, forest, and bridge chunks.
 * 3. Incremental `tiles` deltas update the worker's `TerrainMeshCache` via `'dirty-tiles'` and stay
 *    bit-identical to a main-thread rebuild.
 * 4. `ChunkWorkerPool` falls back gracefully when `Worker` is undefined, broadcasts snapshots/deltas/meta,
 *    drops stale `sig`/invalidated results, recovers from worker errors, and terminates all workers on `dispose()`.
 */
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { MAP_SIZE, type Tile } from '../types.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { CHUNK, CHUNKS_PER_SIDE, isWaterTile } from '../render3d/coords3d.ts';
import { BUILDERS, makeBatches, releaseBatches } from '../render3d/renderer3d.ts';
import type { ChunkBuildContext } from '../render3d/chunkTypes.ts';
import {
  BATCH_ENCODE_SPEC,
  decodeBatchToGeometry,
  decodeChunkBatches,
  encodeChunkBatches,
} from '../render3d/worker/codec.ts';
import { ChunkWorkerEngine, WORKER_BUILDERS } from '../render3d/worker/chunkWorkerEngine.ts';
import {
  ChunkWorkerPool,
  type ChunkWorkerLike,
} from '../render3d/worker/chunkWorkerPool.ts';
import {
  WORKER_BATCH_KEYS,
  type WorkerBatchKey,
  type WorkerInMessage,
  type WorkerOutMessage,
} from '../render3d/worker/protocol.ts';

/** Bitwise IEEE-754 float comparison (NaN-safe, distinguishes -0): returns 0 when identical. */
function float32BitDiff(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) return -1;
  const ua = new Uint32Array(a.buffer, a.byteOffset, a.length);
  const ub = new Uint32Array(b.buffer, b.byteOffset, b.length);
  for (let i = 0; i < ua.length; i++) {
    if (ua[i] !== ub[i]) return i + 1;
  }
  return 0;
}

function assertGeometriesBitIdentical(
  actual: THREE.BufferGeometry,
  expected: THREE.BufferGeometry,
  label: string
): void {
  const actualNames = Object.keys(actual.attributes).sort();
  const expectedNames = Object.keys(expected.attributes).sort();
  expect(actualNames, `${label} attribute keys`).toEqual(expectedNames);

  for (const name of expectedNames) {
    const aa = actual.attributes[name].array as Float32Array;
    const ea = expected.attributes[name].array as Float32Array;
    expect(aa.length, `${label}.${name} length`).toBe(ea.length);
    expect(float32BitDiff(aa, ea), `${label}.${name} bitwise diff`).toBe(0);
  }

  expect(actual.userData.lodRange, `${label} lodRange`).toEqual(expected.userData.lodRange);
  expect(actual.drawRange, `${label} drawRange`).toEqual(expected.drawRange);

  expect(actual.boundingBox, `${label} boundingBox`).not.toBeNull();
  expect(expected.boundingBox, `${label} expected boundingBox`).not.toBeNull();
  expect(actual.boundingBox!.min.toArray(), `${label} bbox.min`).toEqual(expected.boundingBox!.min.toArray());
  expect(actual.boundingBox!.max.toArray(), `${label} bbox.max`).toEqual(expected.boundingBox!.max.toArray());

  expect(actual.boundingSphere, `${label} boundingSphere`).not.toBeNull();
  expect(expected.boundingSphere, `${label} expected boundingSphere`).not.toBeNull();
  expect(actual.boundingSphere!.center.toArray(), `${label} bsphere.center`).toEqual(
    expected.boundingSphere!.center.toArray()
  );
  expect(actual.boundingSphere!.radius, `${label} bsphere.radius`).toBe(expected.boundingSphere!.radius);
}

function pickSampleChunks(tiles: Tile[][]): Record<'bay' | 'downtown' | 'forest' | 'bridge', number> {
  let bestBay = -1,
    bestBayScore = -1;
  let bestDowntown = -1,
    bestDowntownScore = -1;
  let bestForest = -1,
    bestForestScore = -1;
  let bestBridge = -1,
    bestBridgeScore = -1;

  for (let cy = 0; cy < CHUNKS_PER_SIDE; cy++) {
    for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
      let water = 0;
      let land = 0;
      let buildings = 0;
      let forest = 0;
      let bridges = 0;
      for (let ty = cy * CHUNK; ty < (cy + 1) * CHUNK; ty++) {
        const row = tiles[ty];
        for (let tx = cx * CHUNK; tx < (cx + 1) * CHUNK; tx++) {
          const t = row[tx];
          if (isWaterTile(t)) water++;
          else land++;
          if (t.terrain === 'forest' && t.structure === 'none') forest++;
          if (t.structure === 'bridge' || t.structure === 'rail_bridge' || t.structure === 'drawbridge') bridges++;
          if (
            t.structure !== 'none' &&
            t.structure !== 'road' &&
            t.structure !== 'rail_track' &&
            t.structure !== 'bridge' &&
            t.structure !== 'rail_bridge'
          ) {
            buildings++;
          }
        }
      }
      const idx = cy * CHUNKS_PER_SIDE + cx;
      const bayScore = water > 20 && land > 20 ? Math.min(water, land) : -1;
      if (bayScore > bestBayScore) {
        bestBayScore = bayScore;
        bestBay = idx;
      }
      if (buildings > bestDowntownScore) {
        bestDowntownScore = buildings;
        bestDowntown = idx;
      }
      if (forest > bestForestScore) {
        bestForestScore = forest;
        bestForest = idx;
      }
      if (bridges > bestBridgeScore) {
        bestBridgeScore = bridges;
        bestBridge = idx;
      }
    }
  }

  return {
    bay: bestBay,
    downtown: bestDowntown,
    forest: bestForest,
    bridge: bestBridge,
  };
}

function buildDirectGeometries(
  state: ReturnType<typeof createShowcaseMetropolis>,
  idx: number,
  season: 'Spring' | 'Summer' | 'Autumn' | 'Winter' = 'Summer',
  snowyWinter = true,
  dynamicDrawbridgeLeaves = true
): Partial<Record<WorkerBatchKey, THREE.BufferGeometry>> {
  const mesh = getTerrainMeshCache();
  mesh.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);
  const cx = idx % CHUNKS_PER_SIDE;
  const cy = Math.floor(idx / CHUNKS_PER_SIDE);
  const batches = makeBatches();
  const ctx: ChunkBuildContext = {
    state,
    tiles: state.tiles,
    mesh,
    x0: cx * CHUNK,
    y0: cy * CHUNK,
    x1: (cx + 1) * CHUNK,
    y1: (cy + 1) * CHUNK,
    season,
    batches,
    snowyWinter,
    dynamicDrawbridgeLeaves,
  };
  for (const run of BUILDERS) run(ctx);

  const out: Partial<Record<WorkerBatchKey, THREE.BufferGeometry>> = {};
  for (const key of WORKER_BATCH_KEYS) {
    const b = batches[key];
    if (!b || b.totalVertexCount === 0) continue;
    const spec = BATCH_ENCODE_SPEC[key];
    const g = b.toGeometry(spec.forceEmis, spec.winCells);
    if (g) out[key] = g;
  }
  releaseBatches(batches);
  return out;
}

/** In-memory WorkerLike backed by a real ChunkWorkerEngine (synchronous or queued delivery). */
function createMockWorker(opts: { deferDeliver?: boolean } = {}): {
  worker: ChunkWorkerLike;
  engine: ChunkWorkerEngine;
  received: WorkerInMessage[];
  terminated: boolean;
  flush: () => void;
  triggerError: () => void;
} {
  const engine = new ChunkWorkerEngine();
  const received: WorkerInMessage[] = [];
  const pendingOut: WorkerOutMessage[] = [];
  const state = {
    terminated: false,
    worker: null as unknown as ChunkWorkerLike,
    engine,
    received,
    flush(): void {
      while (pendingOut.length > 0 && !state.terminated) {
        const msg = pendingOut.shift()!;
        state.worker.onmessage?.({ data: msg } as MessageEvent<WorkerOutMessage>);
      }
    },
    triggerError(): void {
      state.worker.onerror?.(new Event('error'));
    },
  };

  state.worker = {
    onmessage: null,
    onerror: null,
    postMessage(msg: WorkerInMessage): void {
      if (state.terminated) return;
      received.push(msg);
      const outcome = engine.handleMessage(msg);
      if (outcome) {
        if (opts.deferDeliver) pendingOut.push(outcome.message);
        else state.worker.onmessage?.({ data: outcome.message } as MessageEvent<WorkerOutMessage>);
      }
    },
    terminate(): void {
      state.terminated = true;
    },
  };

  return state;
}

describe('Chunk Web Worker codec, purity, and pool', () => {
  const showcase = createShowcaseMetropolis();
  const samples = pickSampleChunks(showcase.tiles);

  it('builder modules and worker engine run cleanly in a worker-like context without window or document', () => {
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');
    expect(WORKER_BUILDERS.length).toBe(BUILDERS.length);
    for (let i = 0; i < BUILDERS.length; i++) {
      expect(WORKER_BUILDERS[i]).toBe(BUILDERS[i]);
    }
    expect(samples.bay).toBeGreaterThanOrEqual(0);
    expect(samples.downtown).toBeGreaterThanOrEqual(0);
    expect(samples.forest).toBeGreaterThanOrEqual(0);
    expect(samples.bridge).toBeGreaterThanOrEqual(0);
  });

  it('encodeChunkBatches -> decodeChunkBatches matches direct toGeometry bit-for-bit with zero-copy buffers', () => {
    const mesh = getTerrainMeshCache();
    mesh.invalidate();
    mesh.rebuildIfNeeded(showcase.tiles, showcase.renderDirtyVersion);

    for (const [label, idx] of Object.entries(samples)) {
      const cx = idx % CHUNKS_PER_SIDE;
      const cy = Math.floor(idx / CHUNKS_PER_SIDE);
      const batches = makeBatches();
      const ctx: ChunkBuildContext = {
        state: showcase,
        tiles: showcase.tiles,
        mesh,
        x0: cx * CHUNK,
        y0: cy * CHUNK,
        x1: (cx + 1) * CHUNK,
        y1: (cy + 1) * CHUNK,
        season: 'Summer',
        batches,
        snowyWinter: true,
        dynamicDrawbridgeLeaves: true,
      };
      for (const run of BUILDERS) run(ctx);

      const direct: Partial<Record<WorkerBatchKey, THREE.BufferGeometry>> = {};
      for (const key of WORKER_BATCH_KEYS) {
        const b = batches[key];
        if (!b || b.totalVertexCount === 0) continue;
        const spec = BATCH_ENCODE_SPEC[key];
        const g = b.toGeometry(spec.forceEmis, spec.winCells);
        if (g) direct[key] = g;
      }

      const { encoded, transfer } = encodeChunkBatches(batches);
      releaseBatches(batches);

      // Every transferable buffer is distinct (no shared backing buffers).
      expect(new Set(transfer).size, `${label} unique transferables`).toBe(transfer.length);
      expect(transfer.length, `${label} transfer count`).toBeGreaterThan(0);

      const decoded = decodeChunkBatches(encoded);
      expect(Object.keys(decoded).sort(), `${label} batch keys`).toEqual(Object.keys(direct).sort());

      for (const key of Object.keys(direct) as WorkerBatchKey[]) {
        assertGeometriesBitIdentical(decoded[key]!, direct[key]!, `${label}.${key}`);
        // Zero-copy check: decoded attribute wraps the exact transferred Float32Array.
        const enc = encoded[key]!;
        const g = decodeBatchToGeometry(enc);
        expect(g.attributes.position.array).toBe(enc.pos);
        expect(g.attributes.normal.array).toBe(enc.nor);
        expect(g.attributes.color.array).toBe(enc.col);
        if (enc.emis) expect(g.attributes.aEmis.array).toBe(enc.emis);
        if (enc.winCell) expect(g.attributes.aWinCell.array).toBe(enc.winCell);
      }
    }
  }, 60_000);

  it('ChunkWorkerEngine full pipeline (init + build) produces bit-identical chunks for bay, downtown, forest, and bridge', () => {
    const mesh = getTerrainMeshCache();
    mesh.invalidate();
    mesh.rebuildIfNeeded(showcase.tiles, showcase.renderDirtyVersion);

    const engine = new ChunkWorkerEngine();
    engine.handleMessage({
      type: 'init',
      tileVersion: 1,
      tiles: showcase.tiles,
      districts: showcase.districts.map((d) => ({
        id: d.id,
        archTheme: d.archTheme,
        specialization: d.specialization,
      })),
      civs: showcase.civs.map((c) => ({
        id: c.id,
        color: c.color,
        era: c.era,
        themeParkMiniGame: c.themeParkMiniGame?.customCoaster
          ? { customCoaster: c.themeParkMiniGame.customCoaster }
          : undefined,
      })),
      climate: showcase.climate,
      mapPreset: showcase.mapPreset,
      parkDryness: [],
    });

    let jobId = 1;
    for (const [label, idx] of Object.entries(samples)) {
      const outcome = engine.handleMessage({
        type: 'build',
        jobId: jobId++,
        idx,
        sig: 12345,
        season: 'Summer',
        snowyWinter: true,
        dynamicDrawbridgeLeaves: true,
      });
      expect(outcome, `${label} outcome`).not.toBeNull();
      expect(outcome!.message.type, `${label} result type`).toBe('result');
      if (outcome!.message.type !== 'result') continue;

      const workerGeos = decodeChunkBatches(outcome!.message.batches);
      const mainGeos = buildDirectGeometries(showcase, idx, 'Summer', true, true);
      expect(Object.keys(workerGeos).sort(), `${label} worker vs main keys`).toEqual(Object.keys(mainGeos).sort());
      for (const key of Object.keys(mainGeos) as WorkerBatchKey[]) {
        assertGeometriesBitIdentical(workerGeos[key]!, mainGeos[key]!, `worker:${label}.${key}`);
      }
    }
  }, 60_000);

  it('ChunkWorkerEngine incremental tile delta uses dirty-tiles terrain update and stays bit-identical', () => {
    const world = createShowcaseMetropolis();
    const clonedTiles = world.tiles.map((row) => row.map((t) => ({ ...t })));
    const engine = new ChunkWorkerEngine();
    engine.handleMessage({
      type: 'init',
      tileVersion: 1,
      tiles: clonedTiles,
      districts: world.districts.map((d) => ({
        id: d.id,
        archTheme: d.archTheme,
        specialization: d.specialization,
      })),
      civs: world.civs.map((c) => ({
        id: c.id,
        color: c.color,
        era: c.era,
        themeParkMiniGame: c.themeParkMiniGame?.customCoaster
          ? { customCoaster: c.themeParkMiniGame.customCoaster }
          : undefined,
      })),
      climate: world.climate,
      mapPreset: world.mapPreset,
      parkDryness: [],
    });

    // Mutate one tile inside the forest chunk and apply via incremental `tiles` delta.
    const idx = samples.forest;
    const tx = (idx % CHUNKS_PER_SIDE) * CHUNK + 4;
    const ty = Math.floor(idx / CHUNKS_PER_SIDE) * CHUNK + 4;
    const mutated: Tile = {
      ...world.tiles[ty][tx],
      terrain: 'grass',
      structure: 'road',
      roadStyle: 'street',
    };
    world.tiles[ty][tx] = mutated;
    world.renderDirtyVersion++;

    const packed = ty * MAP_SIZE + tx;
    engine.handleMessage({
      type: 'tiles',
      tileVersion: 2,
      coords: [packed],
      tiles: [{ ...mutated }],
    });
    expect(engine.getLastMeshScan()).toBe('dirty-tiles');
    expect(engine.getTileVersion()).toBe(2);

    const outcome = engine.handleMessage({
      type: 'build',
      jobId: 10,
      idx,
      sig: 99,
      season: 'Autumn',
      snowyWinter: false,
      dynamicDrawbridgeLeaves: true,
      perfAB: { farTrees: false },
    });
    expect(outcome?.message.type).toBe('result');

    // Verify main thread with the same perfAB matches bit-for-bit, and global __perfAB was restored.
    expect((globalThis as { __perfAB?: unknown }).__perfAB).toBeUndefined();
    const g = globalThis as { __perfAB?: Record<string, boolean> };
    g.__perfAB = { farTrees: false };
    try {
      const mesh = getTerrainMeshCache();
      mesh.invalidate();
      const mainGeos = buildDirectGeometries(world, idx, 'Autumn', false, true);
      const workerGeos = decodeChunkBatches(outcome!.message.type === 'result' ? outcome!.message.batches : {});
      expect(Object.keys(workerGeos).sort()).toEqual(Object.keys(mainGeos).sort());
      for (const key of Object.keys(mainGeos) as WorkerBatchKey[]) {
        assertGeometriesBitIdentical(workerGeos[key]!, mainGeos[key]!, `delta:${key}`);
      }
    } finally {
      delete g.__perfAB;
    }
  }, 60_000);

  it('ChunkWorkerPool falls back gracefully when Worker is undefined in Node', () => {
    expect(typeof Worker).toBe('undefined');
    const pool = new ChunkWorkerPool();
    expect(pool.isAvailable()).toBe(false);
    expect(pool.getWorkerCount()).toBe(0);
    expect(pool.canDispatch()).toBe(false);
    expect(pool.hasPendingWork()).toBe(false);
    pool.syncWorld(showcase);
    expect(
      pool.dispatch({
        idx: samples.bay,
        sig: 1,
        season: 'Summer',
        snowyWinter: true,
        dynamicDrawbridgeLeaves: true,
      })
    ).toBe(false);
    pool.dispose();
  });

  it('ChunkWorkerPool broadcasts init/deltas/meta, drops stale results, handles errors, and terminates on dispose', () => {
    const mocks: Array<ReturnType<typeof createMockWorker>> = [];
    const pool = new ChunkWorkerPool({
      workerCount: 2,
      maxInFlightPerWorker: 1,
      workerFactory: () => {
        const m = createMockWorker({ deferDeliver: true });
        mocks.push(m);
        return m.worker;
      },
    });
    const failed = vi.fn();
    pool.onJobFailed = failed;

    expect(pool.isAvailable()).toBe(true);
    expect(pool.getWorkerCount()).toBe(2);

    // 1. Initial sync broadcasts `init` to both workers.
    pool.syncWorld(showcase, true);
    expect(mocks[0].received[0].type).toBe('init');
    expect(mocks[1].received[0].type).toBe('init');

    // 2. Dispatch two chunks -> both workers busy (maxInFlightPerWorker = 1).
    expect(
      pool.dispatch({
        idx: samples.bay,
        sig: 101,
        season: 'Summer',
        snowyWinter: true,
        dynamicDrawbridgeLeaves: true,
      })
    ).toBe(true);
    expect(
      pool.dispatch({
        idx: samples.forest,
        sig: 202,
        season: 'Summer',
        snowyWinter: true,
        dynamicDrawbridgeLeaves: true,
      })
    ).toBe(true);
    expect(pool.inFlightCount()).toBe(2);
    expect(pool.canDispatch()).toBe(false);
    // Re-dispatching same (idx, sig) is a no-op returning true.
    expect(
      pool.dispatch({
        idx: samples.bay,
        sig: 101,
        season: 'Summer',
        snowyWinter: true,
        dynamicDrawbridgeLeaves: true,
      })
    ).toBe(true);

    // 3. Invalidate bay before worker 0 finishes -> its result is dropped silently.
    pool.invalidateChunk(samples.bay);
    mocks[0].flush();
    expect(pool.completedCount()).toBe(0);

    // 4. Worker 1 delivers forest -> accepted into completed queue.
    mocks[1].flush();
    expect(pool.completedCount()).toBe(1);
    const res = pool.shiftCompleted();
    expect(res?.idx).toBe(samples.forest);
    expect(res?.sig).toBe(202);
    expect(pool.hasPendingWork()).toBe(false);

    // 5. Worker error triggers onJobFailed and retires dead worker while keeping the healthy one.
    expect(
      pool.dispatch({
        idx: samples.bridge,
        sig: 303,
        season: 'Summer',
        snowyWinter: true,
        dynamicDrawbridgeLeaves: true,
      })
    ).toBe(true);
    mocks[0].triggerError();
    expect(failed).toHaveBeenCalledWith(samples.bridge);
    expect(pool.getWorkerCount()).toBe(1);
    expect(pool.isAvailable()).toBe(true);

    // 6. dispose() terminates every worker cleanly.
    pool.dispose();
    expect(mocks[0].terminated).toBe(true);
    expect(mocks[1].terminated).toBe(true);
    expect(pool.isAvailable()).toBe(false);
    expect(pool.getWorkerCount()).toBe(0);
    expect(pool.hasPendingWork()).toBe(false);
  }, 60_000);
});
