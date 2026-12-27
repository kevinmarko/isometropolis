/**
 * Stateful worker-side chunk builder engine.
 *
 * Pure JS/Three-math implementation (no `window`, `document`, or WebGL): maintains a mirror of
 * `tiles`, its own `TerrainMeshCache`, and the narrow `ChunkWorldView` metadata (`districts`,
 * `civs`, `climate`, `mapPreset`, `parkDryness`). Separated from `chunkWorker.ts` so unit tests
 * can drive the exact worker message handler in Node without a browser Worker global.
 */
import { MAP_SIZE, type MapPreset, type Tile, type WorldClimate } from '../../types.ts';
import { TerrainMeshCache } from '../../render/terrainMesh.ts';
import { setParkDrynessBucket } from '../../sim/budget.ts';
import type {
  ChunkBuildContext,
  ChunkBuilder,
  ChunkCivView,
  ChunkDistrictView,
  ChunkWorldView,
} from '../chunkTypes.ts';
import { CHUNK, CHUNKS_PER_SIDE } from '../coords3d.ts';
import { makeBatches, releaseBatches } from '../core/chunkSignatures.ts';
import { buildTerrainChunk, takeStreamDirtyChunks } from '../terrain3d.ts';
import { buildWaterChunk, takeMountainStreamDirtyChunks } from '../water3d.ts';
import { buildRoadsChunk } from '../roads3d.ts';
import { buildBuildingsChunk } from '../buildings3d.ts';
import { buildVegetationChunk } from '../vegetation3d.ts';
import type { PerfAB } from '../perf/perfFlags.ts';
import { encodeChunkBatches } from './codec.ts';
import type {
  WorkerBuildMessage,
  WorkerInMessage,
  WorkerInitMessage,
  WorkerMetaMessage,
  WorkerOutMessage,
  WorkerTilesMessage,
  WorkerWorldMeta,
} from './protocol.ts';

/** Canonical chunk builder list (must match `Renderer3D`'s `BUILDERS`). */
export const WORKER_BUILDERS: readonly ChunkBuilder[] = [
  buildTerrainChunk,
  buildWaterChunk,
  buildRoadsChunk,
  buildBuildingsChunk,
  buildVegetationChunk,
];

export interface WorkerDispatchOutcome {
  message: WorkerOutMessage;
  transfer: ArrayBuffer[];
}

interface GlobalPerfScope {
  __perfAB?: PerfAB;
  __bldgLod?: boolean;
}

export class ChunkWorkerEngine {
  private tiles: Tile[][] | null = null;
  private tileVersion = -1;
  private fullVersion = 0;
  private dirtySeqBase = 0;
  private readonly mesh = new TerrainMeshCache();
  private districts: ChunkDistrictView[] = [];
  private readonly civMap = new Map<number, ChunkCivView>();
  private climate: WorldClimate = 'temperate';
  private mapPreset: MapPreset = 'living_pantheon';
  private readonly activeDryCivs = new Set<number>();

  /** Read-only mirror diagnostics for tests. */
  public getTileVersion(): number {
    return this.tileVersion;
  }

  public getLastMeshScan(): 'none' | 'dirty-tiles' | 'whole-map' {
    return this.mesh.lastScan;
  }

  public handleMessage(msg: WorkerInMessage): WorkerDispatchOutcome | null {
    switch (msg.type) {
      case 'init':
        this.handleInit(msg);
        return null;
      case 'tiles':
        this.handleTiles(msg);
        return null;
      case 'meta':
        this.handleMeta(msg);
        return null;
      case 'build':
        return this.handleBuild(msg);
      case 'loadPacks':
        return null;
    }
  }

  private applyMeta(meta: Partial<WorkerWorldMeta>): void {
    if (meta.districts !== undefined) this.districts = meta.districts;
    if (meta.civs !== undefined) {
      this.civMap.clear();
      for (let i = 0; i < meta.civs.length; i++) {
        const c = meta.civs[i];
        this.civMap.set(c.id, c);
      }
    }
    if (meta.climate !== undefined) this.climate = meta.climate;
    if (meta.mapPreset !== undefined) this.mapPreset = meta.mapPreset;
    if (meta.parkDryness !== undefined) {
      const next = new Set<number>();
      for (let i = 0; i < meta.parkDryness.length; i++) {
        const [civId, bucket] = meta.parkDryness[i];
        setParkDrynessBucket(civId, bucket);
        if (bucket > 0) next.add(civId);
      }
      for (const prevId of this.activeDryCivs) {
        if (!next.has(prevId)) setParkDrynessBucket(prevId, 0);
      }
      this.activeDryCivs.clear();
      for (const id of next) this.activeDryCivs.add(id);
    }
  }

  private handleInit(msg: WorkerInitMessage): void {
    this.tiles = msg.tiles;
    this.tileVersion = msg.tileVersion;
    this.fullVersion++;
    this.dirtySeqBase = 0;
    this.applyMeta(msg);
    this.mesh.invalidate();
    this.mesh.rebuildIfNeeded(this.tiles, this.tileVersion, undefined, false, this.fullVersion, 0);
  }

  private handleTiles(msg: WorkerTilesMessage): void {
    const tiles = this.tiles;
    if (!tiles) return;
    const coords = msg.coords;
    const updates = msg.tiles;
    const len = Math.min(coords.length, updates.length);
    for (let i = 0; i < len; i++) {
      const packed = coords[i];
      const tx = packed % MAP_SIZE;
      const ty = (packed / MAP_SIZE) | 0;
      const row = tiles[ty];
      if (row && tx >= 0 && tx < row.length) {
        row[tx] = updates[i];
      }
    }
    this.tileVersion = msg.tileVersion;
    const seqBase = this.dirtySeqBase;
    this.dirtySeqBase += len;
    this.mesh.rebuildIfNeeded(tiles, this.tileVersion, coords, false, this.fullVersion, seqBase);
  }

  private handleMeta(msg: WorkerMetaMessage): void {
    this.applyMeta(msg);
  }

  private handleBuild(msg: WorkerBuildMessage): WorkerDispatchOutcome {
    const tiles = this.tiles;
    if (!tiles) {
      return {
        message: {
          type: 'error',
          jobId: msg.jobId,
          idx: msg.idx,
          sig: msg.sig,
          message: 'ChunkWorkerEngine received build before init',
        },
        transfer: [],
      };
    }

    const t0 = performance.now();
    const g = globalThis as GlobalPerfScope;
    const hasPrevPerfAB = Object.prototype.hasOwnProperty.call(g, '__perfAB');
    const prevPerfAB = g.__perfAB;
    const hasPrevBldgLod = Object.prototype.hasOwnProperty.call(g, '__bldgLod');
    const prevBldgLod = g.__bldgLod;

    if (msg.perfAB !== undefined) g.__perfAB = msg.perfAB;
    else delete g.__perfAB;
    if (msg.bldgLod !== undefined) g.__bldgLod = msg.bldgLod;
    else delete g.__bldgLod;

    const batches = makeBatches();
    try {
      const cx = msg.idx % CHUNKS_PER_SIDE;
      const cy = Math.floor(msg.idx / CHUNKS_PER_SIDE);
      const stateView: ChunkWorldView = {
        tiles,
        districts: this.districts,
        getCiv: (id: number | null) => (id === null ? undefined : this.civMap.get(id)),
        climate: this.climate,
        mapPreset: this.mapPreset,
        getSnowyWinter: () => msg.snowyWinter,
      };
      const ctx: ChunkBuildContext = {
        state: stateView,
        tiles,
        mesh: this.mesh,
        x0: cx * CHUNK,
        y0: cy * CHUNK,
        x1: (cx + 1) * CHUNK,
        y1: (cy + 1) * CHUNK,
        season: msg.season,
        batches,
        snowyWinter: msg.snowyWinter,
        dynamicDrawbridgeLeaves: msg.dynamicDrawbridgeLeaves,
      };

      for (let i = 0; i < WORKER_BUILDERS.length; i++) {
        try {
          WORKER_BUILDERS[i](ctx);
        } catch (err) {
          console.warn('[3D:worker] chunk builder failed', err);
        }
      }

      const { encoded, transfer } = encodeChunkBatches(batches);
      const streamDirty = takeStreamDirtyChunks();
      const mountainDirty = takeMountainStreamDirtyChunks();
      if (mountainDirty.length > 0) {
        const seen = new Set(streamDirty);
        for (const idx of mountainDirty) {
          if (!seen.has(idx)) {
            seen.add(idx);
            streamDirty.push(idx);
          }
        }
      }
      const buildMs = performance.now() - t0;

      return {
        message: {
          type: 'result',
          jobId: msg.jobId,
          idx: msg.idx,
          sig: msg.sig,
          tileVersion: this.tileVersion,
          batches: encoded,
          streamDirtyChunks: streamDirty.length > 0 ? streamDirty : undefined,
          buildMs,
        },
        transfer,
      };
    } catch (err) {
      return {
        message: {
          type: 'error',
          jobId: msg.jobId,
          idx: msg.idx,
          sig: msg.sig,
          message: err instanceof Error ? err.message : String(err),
        },
        transfer: [],
      };
    } finally {
      releaseBatches(batches);
      if (hasPrevPerfAB) g.__perfAB = prevPerfAB;
      else delete g.__perfAB;
      if (hasPrevBldgLod) g.__bldgLod = prevBldgLod;
      else delete g.__bldgLod;
    }
  }
}
