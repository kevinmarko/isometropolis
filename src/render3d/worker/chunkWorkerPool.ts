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
import { MAP_SIZE, type CustomCoasterDesign, type MapPreset, type Season, type Tile, type WorldClimate } from '../../types.ts';
import type { CatalogPackId } from '../buildings/catalogLoader.ts';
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

function hashInt(h: number, v: number): number {
  return Math.imul((h ^ (v | 0)) | 0, 16777619) | 0;
}

function hashStr(h: number, s: string | undefined): number {
  if (!s) return hashInt(h, 0);
  h = hashInt(h, s.length);
  for (let i = 0; i < s.length; i++) {
    h = Math.imul((h ^ s.charCodeAt(i)) | 0, 16777619) | 0;
  }
  return h;
}

function hashCoaster(h: number, c: CustomCoasterDesign | undefined): number {
  if (!c) return hashInt(h, 0);
  h = hashInt(h, 1);
  h = hashStr(h, c.archetype);
  h = hashStr(h, c.preset);
  h = hashStr(h, c.gridCode);
  h = hashInt(h, Math.round(c.heightScale * 1000));
  h = hashStr(h, c.trackHex);
  h = hashStr(h, c.supportHex);
  h = hashStr(h, c.trainHex);
  h = hashStr(h, c.trainAccentHex);
  h = hashStr(h, c.lightingMode);
  h = hashInt(h, (c.hasTunnel ? 1 : 0) | (c.hasSplashPool ? 2 : 0) | (c.hasHeadchopper ? 4 : 0));
  return h;
}

function extractWorldMeta(state: WorkerSyncWorldInput): WorkerWorldMeta {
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
  return { districts, civs, climate, mapPreset, parkDryness };
}

export class ChunkWorkerPool {
  private readonly slots: WorkerSlot[] = [];
  private readonly maxInFlightPerWorker: number;
  private readonly inFlightByChunk = new Map<number, InFlightEntry>();
  private readonly jobGenerations = new Map<number, number>();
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
  private lastMetaHash = 0;
  private lastMetaDistrictCount = -1;
  private lastMetaCivCount = -1;
  private lastMetaClimate: WorldClimate | null = null;
  private lastMetaPreset: MapPreset | null = null;
  private readonly lastCoasterRefs: Array<CustomCoasterDesign | undefined> = [];
  private readonly syncedPackIds = new Set<CatalogPackId>();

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

  /** True when chunk `idx` is either actively building in a worker or waiting in the completed queue. */
  public isChunkPending(idx: number): boolean {
    if (this.inFlightByChunk.has(idx)) return true;
    for (let i = 0; i < this.completed.length; i++) {
      if (this.completed[i].idx === idx) return true;
    }
    return false;
  }

  /** Returns all chunk indices currently in flight or queued in `completed` (deduplicated). */
  public getPendingChunkIndices(): number[] {
    const out: number[] = [];
    const seen = new Set<number>();
    for (const idx of this.inFlightByChunk.keys()) {
      seen.add(idx);
      out.push(idx);
    }
    for (let i = 0; i < this.completed.length; i++) {
      const idx = this.completed[i].idx;
      if (!seen.has(idx)) {
        seen.add(idx);
        out.push(idx);
      }
    }
    return out;
  }

  public inFlightCount(): number {
    return this.inFlightByChunk.size;
  }

  public completedCount(): number {
    return this.completed.length;
  }

  public hasPendingWork(): boolean {
    if (!this.isAvailable()) return false;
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

  /** Allocation-free metadata fingerprint check against the last synced metadata snapshot. */
  private checkMetaFingerprint(state: WorkerSyncWorldInput): { changed: boolean; hash: number } {
    const climate: WorldClimate = state.climate ?? 'temperate';
    const mapPreset: MapPreset = state.mapPreset ?? 'living_pantheon';
    const districts = state.districts;
    const civs = state.civs;

    let changed =
      climate !== this.lastMetaClimate ||
      mapPreset !== this.lastMetaPreset ||
      districts.length !== this.lastMetaDistrictCount ||
      civs.length !== this.lastMetaCivCount;

    let h = 2166136261 | 0;
    h = hashStr(h, climate);
    h = hashStr(h, mapPreset);
    h = hashInt(h, districts.length);
    for (let i = 0; i < districts.length; i++) {
      const d = districts[i];
      h = hashInt(h, d.id);
      h = hashStr(h, d.archTheme);
      h = hashStr(h, d.specialization);
    }
    h = hashInt(h, civs.length);
    for (let i = 0; i < civs.length; i++) {
      const c = civs[i];
      const coaster = c.themeParkMiniGame?.customCoaster;
      if (!changed && coaster !== this.lastCoasterRefs[i]) changed = true;
      h = hashInt(h, c.id);
      h = hashStr(h, c.color);
      h = hashInt(h, c.era);
      h = hashInt(h, getParkDrynessBucket(c.id));
      h = hashCoaster(h, coaster);
    }
    if (h !== this.lastMetaHash) changed = true;
    return { changed, hash: h };
  }

  private recordMetaSnapshot(state: WorkerSyncWorldInput, hash: number): void {
    this.lastMetaHash = hash;
    this.lastMetaClimate = state.climate ?? 'temperate';
    this.lastMetaPreset = state.mapPreset ?? 'living_pantheon';
    this.lastMetaDistrictCount = state.districts.length;
    const civs = state.civs;
    this.lastMetaCivCount = civs.length;
    this.lastCoasterRefs.length = civs.length;
    for (let i = 0; i < civs.length; i++) {
      this.lastCoasterRefs[i] = civs[i].themeParkMiniGame?.customCoaster;
    }
  }

  /**
   * Synchronizes every live worker's tile mirror & metadata with `state`.
   * Call BEFORE `state.trimRenderDirtyTiles()`, and call `noteDirtyTilesTrimmed(state)` right after trimming.
   */
  public syncWorld(state: WorkerSyncWorldInput, forceInit = false): void {
    if (!this.isAvailable()) return;

    const dirtyVersionChanged = state.renderDirtyVersion !== this.lastDirtyVersion;
    const prevLen = this.lastDirtyArrLen;
    const len = state.dirtyTileCoords.length;
    const base = state.dirtyTileSeqBase ?? 0;
    const prevBase = this.lastDirtySeqBase ?? base;
    const fullVer = state.renderFullDirtyVersion ?? 0;
    const fullDirtyChanged = fullVer !== this.lastFullDirtyVersion;
    const start = base === prevBase ? (len < prevLen ? -1 : prevLen) : prevBase + prevLen === base ? 0 : -1;
    const overflowed = Boolean(state.dirtyTileOverflow) || len >= 512;

    let scanStart = start;
    let emptyDirtyBump = false;
    if (dirtyVersionChanged && scanStart === len) {
      if (len > 0) {
        // Matches TerrainMeshCache.rebuildIfNeeded: bumped dirtyVersion with same non-empty length rescans from 0.
        scanStart = 0;
      } else {
        // Bumped dirtyVersion with 0 recorded tile coords (unlogged bulk edit): resync full snapshot.
        emptyDirtyBump = true;
      }
    }

    const needsInit =
      !this.initialized ||
      forceInit ||
      state !== this.lastStateRef ||
      state.tiles !== this.lastTilesRef ||
      fullDirtyChanged ||
      overflowed ||
      scanStart < 0 ||
      emptyDirtyBump;

    const metaCheck = this.checkMetaFingerprint(state);

    if (needsInit) {
      const meta = extractWorldMeta(state);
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
      this.recordMetaSnapshot(state, metaCheck.hash);
      return;
    }

    if (dirtyVersionChanged) {
      if (len > scanStart) {
        const seen = new Set<number>();
        const coords: number[] = [];
        const tiles: Tile[] = [];
        for (let i = scanStart; i < len; i++) {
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

    if (metaCheck.changed) {
      const meta = extractWorldMeta(state);
      const msg: WorkerMetaMessage = {
        type: 'meta',
        ...meta,
      };
      this.broadcast(msg);
      this.recordMetaSnapshot(state, metaCheck.hash);
    }
  }

  /** Broadcasts newly loaded lazy catalog packs to all live workers so worker geometry matches main. */
  public loadCatalogPacks(packs: readonly CatalogPackId[]): void {
    if (!this.isAvailable() || packs.length === 0) return;
    const fresh: CatalogPackId[] = [];
    for (let i = 0; i < packs.length; i++) {
      const p = packs[i];
      if (!this.syncedPackIds.has(p)) {
        this.syncedPackIds.add(p);
        fresh.push(p);
      }
    }
    if (fresh.length === 0) return;
    this.broadcast({ type: 'loadPacks', packs: fresh });
  }

  /** Aligns the dirty-tile cursor right after the renderer calls `state.trimRenderDirtyTiles()`. */
  public noteDirtyTilesTrimmed(state: Pick<WorkerSyncWorldInput, 'dirtyTileSeqBase'>): void {
    this.lastDirtyArrLen = 0;
    this.lastDirtySeqBase = state.dirtyTileSeqBase;
  }

  /**
   * Dispatches a chunk build to the least-busy worker.
   * Returns `true` if dispatched (or already in flight / queued in `completed` for the exact same `sig`),
   * `false` if all workers are busy or `postMessage` fails.
   */
  public dispatch(params: ChunkDispatchParams): boolean {
    if (!this.isAvailable() || !this.initialized) return false;

    const existing = this.inFlightByChunk.get(params.idx);
    if (existing && existing.sig === params.sig && existing.generation === this.generation) {
      return true;
    }

    // If a ready result for the exact same `sig` is already waiting in `completed`, skip re-dispatching;
    // otherwise evict any stale-sig entry for `params.idx` before dispatching the newer job.
    for (let i = this.completed.length - 1; i >= 0; i--) {
      if (this.completed[i].idx === params.idx) {
        if (this.completed[i].sig === params.sig) return true;
        this.completed.splice(i, 1);
      }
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

    slot.busy++;
    this.inFlightByChunk.set(params.idx, {
      jobId,
      sig: params.sig,
      workerIdx: bestIdx,
      generation: this.generation,
    });
    this.jobGenerations.set(jobId, this.generation);
    try {
      slot.worker.postMessage(msg);
    } catch (err) {
      if (slot.busy > 0) slot.busy--;
      const cur = this.inFlightByChunk.get(params.idx);
      if (cur && cur.jobId === jobId) this.inFlightByChunk.delete(params.idx);
      this.jobGenerations.delete(jobId);
      console.warn(`[3D:worker] failed to dispatch chunk #${params.idx}`, err);
      return false;
    }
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
    this.jobGenerations.clear();
    this.completed.length = 0;
    this.pendingStreamDirty.length = 0;
    this.lastStateRef = null;
    this.lastTilesRef = null;
    this.lastMetaClimate = null;
    this.lastMetaPreset = null;
    this.lastMetaDistrictCount = -1;
    this.lastMetaCivCount = -1;
    this.lastCoasterRefs.length = 0;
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

    const jobGen = this.jobGenerations.get(msg.jobId);
    this.jobGenerations.delete(msg.jobId);

    // Preserve streamDirtyChunks reported by any same-generation build (even if this specific
    // chunk was superseded by an urgent rebuild or newer dispatch before invalidateAll).
    if (
      msg.type === 'result' &&
      jobGen === this.generation &&
      msg.streamDirtyChunks &&
      msg.streamDirtyChunks.length > 0
    ) {
      for (let i = 0; i < msg.streamDirtyChunks.length; i++) {
        this.pendingStreamDirty.push(msg.streamDirtyChunks[i]);
      }
    }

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
        this.jobGenerations.delete(entry.jobId);
      }
    }
    for (let i = 0; i < failedChunks.length; i++) {
      const idx = failedChunks[i];
      this.inFlightByChunk.delete(idx);
      this.onJobFailed?.(idx);
    }

    this.available = this.slots.some((s) => s.alive);
    if (!this.available) {
      // No live workers remain: drain queued completed chunks back to the caller so nothing is orphaned
      // and `hasPendingWork()` cleanly reports false.
      const orphanedCompleted = this.completed.splice(0, this.completed.length);
      this.pendingStreamDirty.length = 0;
      this.jobGenerations.clear();
      for (let i = 0; i < orphanedCompleted.length; i++) {
        this.onJobFailed?.(orphanedCompleted[i].idx);
      }
    }
  }
}
