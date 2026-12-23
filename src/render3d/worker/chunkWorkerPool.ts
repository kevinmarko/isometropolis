/**
 * Pool of Web Workers for off-main-thread chunk geometry building.
 *
 * - Spawns `min(3, max(1, hardwareConcurrency - 1))` module workers when `Worker` is available.
 * - Falls back cleanly (`isAvailable() === false`) in Node/Vitest or if worker construction fails.
 * - Broadcasts full world snapshots (`init`), incremental tile deltas (`tiles`), and metadata
 *   updates (`meta`) in strict FIFO order on each worker's `MessagePort`.
 * - Tracks in-flight jobs per chunk and drops stale `sig` / pre-invalidation results cleanly.
 * - `dispose()` terminates every worker and clears all queues.
 */
import { MAP_SIZE, type MapPreset, type Season, type Tile, type WorldClimate } from '../../types.ts';
import { getParkDrynessBucket } from '../../sim/budget.ts';
import type { ChunkCivView, ChunkDistrictView } from '../chunkTypes.ts';
import type { PerfAB } from '../perf/perfFlags.ts';
import type {
  WorkerBuildMessage,
  WorkerInMessage,
  WorkerInitMessage,
  WorkerMetaMessage,
  WorkerOutMessage,
  WorkerResultMessage,
  WorkerTilesMessage,
  WorkerWorldMeta,
} from './protocol.ts';

/** Minimal Worker interface so tests can inject an in-memory worker without a DOM/browser. */
export interface ChunkWorkerLike {
  onmessage: ((ev: MessageEvent<WorkerOutMessage>) => void) | null;
  onerror: ((ev: ErrorEvent | Event) => void) | null;
  postMessage(message: WorkerInMessage): void;
  terminate(): void;
}

/** Narrow world input required by `ChunkWorkerPool.syncWorld` (`WorldState` satisfies this). */
export interface WorkerSyncWorldInput {
  readonly tiles: Tile[][];
  readonly districts: ReadonlyArray<ChunkDistrictView>;
  readonly civs: ReadonlyArray<ChunkCivView>;
  readonly climate?: WorldClimate;
  readonly mapPreset?: MapPreset;
  readonly renderDirtyVersion: number;
  readonly renderFullDirtyVersion?: number;
  readonly dirtyTileCoords: ReadonlyArray<number>;
  readonly dirtyTileOverflow?: boolean;
  readonly dirtyTileSeqBase?: number;
}

export interface ChunkWorkerPoolOptions {
  /** Override worker count (defaults to `min(3, max(1, hardwareConcurrency - 1))`). */
  workerCount?: number;
  /** Max concurrent jobs queued per worker (default 1 so priority order stays responsive). */
  maxInFlightPerWorker?: number;
  /** Optional custom worker factory (tests); defaults to Vite module `new Worker(...)`. */
  workerFactory?: () => ChunkWorkerLike;
}

export interface ChunkDispatchParams {
  idx: number;
  sig: number;
  season: Season;
  snowyWinter: boolean;
  dynamicDrawbridgeLeaves: boolean;
  perfAB?: PerfAB;
  bldgLod?: boolean;
}

interface InFlightEntry {
  jobId: number;
  sig: number;
  workerIdx: number;
  generation: number;
}

interface WorkerSlot {
  worker: ChunkWorkerLike;
  busy: number;
  alive: boolean;
}

export function defaultWorkerCount(): number {
  const hc =
    typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency > 0
      ? navigator.hardwareConcurrency
      : 2;
  return Math.min(3, Math.max(1, hc - 1));
}

function extractWorldMeta(state: WorkerSyncWorldInput): { meta: WorkerWorldMeta; key: string } {
  const districts: ChunkDistrictView[] = state.districts.map((d) => ({
    id: d.id,
    archTheme: d.archTheme,
    specialization: d.specialization,
  }));
  const civs: ChunkCivView[] = state.civs.map((c) => ({
    id: c.id,
    color: c.color,
    era: c.era,
    themeParkMiniGame: c.themeParkMiniGame?.customCoaster
      ? { customCoaster: c.themeParkMiniGame.customCoaster }
      : undefined,
  }));
  const climate: WorldClimate = state.climate ?? 'temperate';
  const mapPreset: MapPreset = state.mapPreset ?? 'living_pantheon';
  const parkDryness: Array<[number, number]> = [];
  for (let i = 0; i < state.civs.length; i++) {
    const id = state.civs[i].id;
    const b = getParkDrynessBucket(id);
    if (b > 0) parkDryness.push([id, b]);
  }
  const key = JSON.stringify({ climate, mapPreset, districts, civs, parkDryness });
  return {
    meta: { districts, civs, climate, mapPreset, parkDryness },
    key,
  };
}

export class ChunkWorkerPool {
  private readonly slots: WorkerSlot[] = [];
  private readonly maxInFlightPerWorker: number;
  private readonly inFlightByChunk = new Map<number, InFlightEntry>();
  private readonly completed: WorkerResultMessage[] = [];
  private readonly pendingStreamDirty: number[] = [];
  private available = false;
  private disposed = false;
  private initialized = false;
  private generation = 0;
  private nextJobId = 1;
  private mirrorVersion = 0;

  private lastStateRef: WorkerSyncWorldInput | null = null;
  private lastTilesRef: Tile[][] | null = null;
  private lastDirtyVersion = -1;
  private lastFullDirtyVersion = -1;
  private lastDirtyArrLen = 0;
  private lastDirtySeqBase: number | undefined = undefined;
  private lastMetaKey = '';

  /** Optional callback fired when a worker reports a job error or dies mid-job (allows caller to re-queue `idx`). */
  public onJobFailed: ((idx: number) => void) | null = null;

  constructor(opts: ChunkWorkerPoolOptions = {}) {
    this.maxInFlightPerWorker = Math.max(1, opts.maxInFlightPerWorker ?? 1);
    const factory = opts.workerFactory;
    if (!factory && typeof Worker === 'undefined') {
      this.available = false;
      return;
    }

    const targetCount = Math.max(1, opts.workerCount ?? defaultWorkerCount());
    try {
      for (let i = 0; i < targetCount; i++) {
        const w: ChunkWorkerLike = factory
          ? factory()
          : (new Worker(new URL('./chunkWorker.ts', import.meta.url), { type: 'module' }) as unknown as ChunkWorkerLike);
        const slotIdx = i;
        const slot: WorkerSlot = { worker: w, busy: 0, alive: true };
        w.onmessage = (ev: MessageEvent<WorkerOutMessage>) => this.handleWorkerMessage(slotIdx, ev.data);
        w.onerror = () => this.handleWorkerError(slotIdx);
        this.slots.push(slot);
      }
      this.available = this.slots.length > 0;
    } catch {
      this.dispose();
    }
  }

  public isAvailable(): boolean {
    return this.available && !this.disposed;
  }

  public getWorkerCount(): number {
    let alive = 0;
    for (let i = 0; i < this.slots.length; i++) {
      if (this.slots[i].alive) alive++;
    }
    return alive;
  }

  public isChunkInFlight(idx: number): boolean {
    return this.inFlightByChunk.has(idx);
  }

  public inFlightCount(): number {
    return this.inFlightByChunk.size;
  }

  public completedCount(): number {
    return this.completed.length;
  }

  public hasPendingWork(): boolean {
    return this.inFlightByChunk.size > 0 || this.completed.length > 0;
  }

  public canDispatch(): boolean {
    if (!this.isAvailable() || !this.initialized) return false;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s.alive && s.busy < this.maxInFlightPerWorker) return true;
    }
    return false;
  }

  /**
   * Synchronizes every live worker's tile mirror & metadata with `state`.
   * Call BEFORE `state.trimRenderDirtyTiles()`, and call `noteDirtyTilesTrimmed(state)` right after trimming.
   */
  public syncWorld(state: WorkerSyncWorldInput, forceInit = false): void {
    if (!this.isAvailable()) return;

    const prevLen = this.lastDirtyArrLen;
    const len = state.dirtyTileCoords.length;
    const base = state.dirtyTileSeqBase ?? 0;
    const prevBase = this.lastDirtySeqBase ?? base;
    const fullVer = state.renderFullDirtyVersion ?? 0;
    const fullDirtyChanged = fullVer !== this.lastFullDirtyVersion;
    const start = base === prevBase ? (len < prevLen ? -1 : prevLen) : prevBase + prevLen === base ? 0 : -1;
    const overflowed = Boolean(state.dirtyTileOverflow) || len >= 512;

    const needsInit =
      !this.initialized ||
      forceInit ||
      state !== this.lastStateRef ||
      state.tiles !== this.lastTilesRef ||
      fullDirtyChanged ||
      overflowed ||
      start < 0;

    const { meta, key: metaKey } = extractWorldMeta(state);

    if (needsInit) {
      this.mirrorVersion++;
      const msg: WorkerInitMessage = {
        type: 'init',
        tileVersion: this.mirrorVersion,
        tiles: state.tiles,
        ...meta,
      };
      this.broadcast(msg);
      this.initialized = true;
      this.lastStateRef = state;
      this.lastTilesRef = state.tiles;
      this.lastDirtyVersion = state.renderDirtyVersion;
      this.lastFullDirtyVersion = fullVer;
      this.lastDirtyArrLen = len;
      this.lastDirtySeqBase = base;
      this.lastMetaKey = metaKey;
      return;
    }

    if (state.renderDirtyVersion !== this.lastDirtyVersion) {
      if (len > start) {
        const seen = new Set<number>();
        const coords: number[] = [];
        const tiles: Tile[] = [];
        for (let i = start; i < len; i++) {
          const packed = state.dirtyTileCoords[i];
          if (seen.has(packed)) continue;
          seen.add(packed);
          const tx = packed % MAP_SIZE;
          const ty = (packed / MAP_SIZE) | 0;
          const t = state.tiles[ty]?.[tx];
          if (t) {
            coords.push(packed);
            tiles.push(t);
          }
        }
        if (coords.length > 0) {
          this.mirrorVersion++;
          const msg: WorkerTilesMessage = {
            type: 'tiles',
            tileVersion: this.mirrorVersion,
            coords,
            tiles,
          };
          this.broadcast(msg);
        }
      }
      this.lastDirtyVersion = state.renderDirtyVersion;
      this.lastFullDirtyVersion = fullVer;
      this.lastDirtyArrLen = len;
      this.lastDirtySeqBase = base;
    }

    if (metaKey !== this.lastMetaKey) {
      const msg: WorkerMetaMessage = {
        type: 'meta',
        ...meta,
      };
      this.broadcast(msg);
      this.lastMetaKey = metaKey;
    }
  }

  /** Aligns the dirty-tile cursor right after the renderer calls `state.trimRenderDirtyTiles()`. */
  public noteDirtyTilesTrimmed(state: Pick<WorkerSyncWorldInput, 'dirtyTileSeqBase'>): void {
    this.lastDirtyArrLen = 0;
    this.lastDirtySeqBase = state.dirtyTileSeqBase;
  }

  /**
   * Dispatches a chunk build to the least-busy worker.
   * Returns `true` if dispatched (or already in flight for the exact same `sig`), `false` if all workers are busy.
   */
  public dispatch(params: ChunkDispatchParams): boolean {
    if (!this.isAvailable() || !this.initialized) return false;

    const existing = this.inFlightByChunk.get(params.idx);
    if (existing && existing.sig === params.sig && existing.generation === this.generation) {
      return true;
    }

    let bestIdx = -1;
    let bestBusy = this.maxInFlightPerWorker;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s.alive && s.busy < bestBusy) {
        bestBusy = s.busy;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) return false;

    const jobId = this.nextJobId++;
    const slot = this.slots[bestIdx];
    slot.busy++;
    this.inFlightByChunk.set(params.idx, {
      jobId,
      sig: params.sig,
      workerIdx: bestIdx,
      generation: this.generation,
    });

    const msg: WorkerBuildMessage = {
      type: 'build',
      jobId,
      idx: params.idx,
      sig: params.sig,
      season: params.season,
      snowyWinter: params.snowyWinter,
      dynamicDrawbridgeLeaves: params.dynamicDrawbridgeLeaves,
      perfAB: params.perfAB,
      bldgLod: params.bldgLod,
    };
    slot.worker.postMessage(msg);
    return true;
  }

  /** Pops the oldest ready chunk result waiting for main-thread mesh wrapping. */
  public shiftCompleted(): WorkerResultMessage | undefined {
    return this.completed.shift();
  }

  /** Drains any extra chunk indices dirtied by scenic stream tracing inside workers. */
  public takeStreamDirtyChunks(): number[] {
    if (this.pendingStreamDirty.length === 0) return [];
    return this.pendingStreamDirty.splice(0, this.pendingStreamDirty.length);
  }

  /** Drops any queued completed result or in-flight tracking for a specific chunk (e.g. urgent rebuild). */
  public invalidateChunk(idx: number): void {
    this.inFlightByChunk.delete(idx);
    for (let i = this.completed.length - 1; i >= 0; i--) {
      if (this.completed[i].idx === idx) this.completed.splice(i, 1);
    }
  }

  /** Invalidates all in-flight and queued results (e.g. world reload, season change, `invalidateAll()`). */
  public invalidateAll(): void {
    this.generation++;
    this.inFlightByChunk.clear();
    this.completed.length = 0;
    this.pendingStreamDirty.length = 0;
  }

  /** Terminates every worker cleanly and releases all pool state. */
  public dispose(): void {
    this.disposed = true;
    this.available = false;
    this.initialized = false;
    this.generation++;
    this.inFlightByChunk.clear();
    this.completed.length = 0;
    this.pendingStreamDirty.length = 0;
    this.lastStateRef = null;
    this.lastTilesRef = null;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      s.alive = false;
      s.busy = 0;
      s.worker.onmessage = null;
      s.worker.onerror = null;
      try {
        s.worker.terminate();
      } catch {
        // ignore termination errors on already-closed workers
      }
    }
    this.slots.length = 0;
  }

  private broadcast(msg: WorkerInMessage): void {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s.alive) s.worker.postMessage(msg);
    }
  }

  private handleWorkerMessage(slotIdx: number, msg: WorkerOutMessage): void {
    if (this.disposed) return;
    const slot = this.slots[slotIdx];
    if (slot && slot.busy > 0) slot.busy--;

    const inflight = this.inFlightByChunk.get(msg.idx);
    if (!inflight || inflight.jobId !== msg.jobId || inflight.generation !== this.generation) {
      // Stale result (superseded by a newer job, urgent rebuild, or invalidateAll): discard cleanly.
      return;
    }
    this.inFlightByChunk.delete(msg.idx);

    if (msg.type === 'error') {
      console.warn(`[3D:worker] chunk #${msg.idx} build error: ${msg.message}`);
      this.onJobFailed?.(msg.idx);
      return;
    }

    if (msg.streamDirtyChunks && msg.streamDirtyChunks.length > 0) {
      for (let i = 0; i < msg.streamDirtyChunks.length; i++) {
        this.pendingStreamDirty.push(msg.streamDirtyChunks[i]);
      }
    }

    // Replace any older completed result for the same chunk index.
    for (let i = this.completed.length - 1; i >= 0; i--) {
      if (this.completed[i].idx === msg.idx) {
        this.completed.splice(i, 1);
      }
    }
    this.completed.push(msg);
  }

  private handleWorkerError(slotIdx: number): void {
    if (this.disposed) return;
    const slot = this.slots[slotIdx];
    if (!slot) return;
    slot.alive = false;
    slot.busy = 0;
    slot.worker.onmessage = null;
    slot.worker.onerror = null;
    try {
      slot.worker.terminate();
    } catch {
      // ignore
    }

    const failedChunks: number[] = [];
    for (const [idx, entry] of this.inFlightByChunk) {
      if (entry.workerIdx === slotIdx) {
        failedChunks.push(idx);
      }
    }
    for (let i = 0; i < failedChunks.length; i++) {
      const idx = failedChunks[i];
      this.inFlightByChunk.delete(idx);
      this.onJobFailed?.(idx);
    }

    this.available = this.slots.some((s) => s.alive);
  }
}
