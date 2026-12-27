/**
 * Wire protocol between `ChunkWorkerPool` (main thread) and `chunkWorker.ts` (Web Worker).
 *
 * Tile snapshots and deltas are structured-cloned over `postMessage`; built chunk vertex buffers
 * (`Float32Array`) are transferred zero-copy via the `Transferable[]` list.
 */
import type { MapPreset, Season, Tile, WorldClimate } from '../../types.ts';
import type { CatalogPackId } from '../buildings/catalogLoader.ts';
import type { ChunkCivView, ChunkDistrictView } from '../chunkTypes.ts';
import type { GeoLodRange } from '../geoKit.ts';
import type { PerfAB } from '../perf/perfFlags.ts';

/** Canonical batch keys emitted by chunk builders and consumed by `Renderer3D`. */
export const WORKER_BATCH_KEYS = [
  'ground',
  'solid',
  'emissive',
  'glass',
  'metal',
  'beam',
  'flag',
  'water',
  'treeNear',
  'treeFar',
] as const;

export type WorkerBatchKey = (typeof WORKER_BATCH_KEYS)[number];

/** Zero-copy transferable representation of one packed `GeoBatch` (matches `GeoBatch.toGeometry` bit-for-bit). */
export interface EncodedBatch {
  pos: Float32Array;
  nor: Float32Array;
  col: Float32Array;
  emis?: Float32Array;
  winCell?: Float32Array;
  lodRange?: GeoLodRange;
  bbox: [number, number, number, number, number, number];
}

export type EncodedChunkBatches = Partial<Record<WorkerBatchKey, EncodedBatch>>;

/** World metadata mirrored alongside tiles in every worker. */
export interface WorkerWorldMeta {
  districts: ChunkDistrictView[];
  civs: ChunkCivView[];
  climate: WorldClimate;
  mapPreset: MapPreset;
  parkDryness: Array<[number, number]>;
}

/** Full world snapshot sent on first load, world swap, or full invalidation/overflow. */
export interface WorkerInitMessage extends WorkerWorldMeta {
  type: 'init';
  tileVersion: number;
  tiles: Tile[][];
}

/** Incremental tile delta broadcast whenever specific tiles change between frames. */
export interface WorkerTilesMessage {
  type: 'tiles';
  tileVersion: number;
  /** Packed tile indices `ty * MAP_SIZE + tx` corresponding 1:1 with `tiles`. */
  coords: number[];
  tiles: Tile[];
}

/** Metadata-only update (districts, civ colours/coasters, climate, mapPreset, park dryness). */
export interface WorkerMetaMessage {
  type: 'meta';
  districts?: ChunkDistrictView[];
  civs?: ChunkCivView[];
  climate?: WorldClimate;
  mapPreset?: MapPreset;
  parkDryness?: Array<[number, number]>;
}

/** Request to build one 16x16 chunk and return its encoded transferable batches. */
export interface WorkerBuildMessage {
  type: 'build';
  jobId: number;
  idx: number;
  sig: number;
  season: Season;
  snowyWinter: boolean;
  dynamicDrawbridgeLeaves: boolean;
  /** Build-time A/B switches (`globalThis.__perfAB`) snapshot at dispatch time. */
  perfAB?: PerfAB;
  /** Building LOD override (`globalThis.__bldgLod`) snapshot at dispatch time. */
  bldgLod?: boolean;
}

/** Request to load one or more lazy building catalog packs inside the worker. */
export interface WorkerLoadPacksMessage {
  type: 'loadPacks';
  packs: CatalogPackId[];
}

export type WorkerInMessage =
  | WorkerInitMessage
  | WorkerTilesMessage
  | WorkerMetaMessage
  | WorkerBuildMessage
  | WorkerLoadPacksMessage;

/** Successful chunk build response with zero-copy transferred vertex buffers. */
export interface WorkerResultMessage {
  type: 'result';
  jobId: number;
  idx: number;
  sig: number;
  tileVersion: number;
  batches: EncodedChunkBatches;
  /** Any additional chunks dirtied by scenic stream re-tracing inside `buildTerrainChunk`. */
  streamDirtyChunks?: number[];
  buildMs: number;
}

/** Failure report for a build job (allows the pool to release its in-flight slot and recover). */
export interface WorkerErrorMessage {
  type: 'error';
  jobId: number;
  idx: number;
  sig: number;
  message: string;
}

export type WorkerOutMessage = WorkerResultMessage | WorkerErrorMessage;
