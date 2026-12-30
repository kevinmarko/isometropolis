/**
 * Main-thread client coordinating off-thread macro ticks with `simWorker.ts`.
 *
 * - Falls back cleanly (`isAvailable() === false`) in Node/Vitest (unless a mock `workerFactory` is passed)
 *   or if worker construction or execution throws an error.
 * - Uses monotonically increasing `generation` counters so edits, undo/redo, loads, or scenario switches
 *   discard any stale in-flight tick result safely.
 * - Off by default (`isSimWorkerEnabled`); turn on with `setSimWorkerEnabled(true)` or `globalThis.__simWorker = true`.
 */
import { MAP_SIZE } from '../../types.ts';
import type { WorldState } from '../engine.ts';
import { TileStore } from '../tileStore.ts';
import { applySimWorldPatch } from './simWorkerEngine.ts';
import type {
  SimWorkerInMessage,
  SimWorkerOutMessage,
  SimWorkerTickResultMessage,
  UnitStateSync,
} from './simProtocol.ts';

export interface SimWorkerLike {
  onmessage: ((ev: MessageEvent<SimWorkerOutMessage>) => void) | null;
  onerror: ((ev: ErrorEvent | Event) => void) | null;
  postMessage(message: SimWorkerInMessage): void;
  terminate(): void;
}

export interface SimWorkerClientOptions {
  workerFactory?: () => SimWorkerLike;
}

export interface SimWorkerStats {
  enabled: boolean;
  available: boolean;
  inFlight: boolean;
  generation: number;
  ticksOffloaded: number;
  staleDrops: number;
  lastWorkerTickMs: number;
  lastMainApplyMs: number;
  lastSoaChangedCount: number;
  lastColdDeltaCount: number;
  lastError: string | null;
}

let simWorkerEnabledOverride: boolean | undefined;

export function setSimWorkerEnabled(on: boolean | undefined): void {
  simWorkerEnabledOverride = on;
}

/**
 * Off unless asked for. The worker ticks its own copy of the city and sends whole lists back, but it is never told what
 * happened between ticks: policies, peace deals, districts and other choices that mark no tile, income earned frame by
 * frame, and how far a fire crew has got. Each finished tick then undoes them. Until the worker is sent all of that, the
 * tick runs in slices on the main thread.
 */
export function isSimWorkerEnabled(): boolean {
  const g = globalThis as unknown as { __simWorker?: boolean };
  if (typeof g.__simWorker === 'boolean') return g.__simWorker;
  if (simWorkerEnabledOverride !== undefined) return simWorkerEnabledOverride;
  return false;
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export class SimWorkerClient {
  private worker: SimWorkerLike | null = null;
  private rxStore = new TileStore(MAP_SIZE, MAP_SIZE);
  private available = false;
  private disposed = false;
  private needsInit = true;
  private generation = 1;
  private nextJobId = 1;
  private inFlightJobId: number | null = null;
  private pendingResult: SimWorkerTickResultMessage | null = null;

  private ticksOffloaded = 0;
  private staleDrops = 0;
  private lastWorkerTickMs = 0;
  private lastMainApplyMs = 0;
  private lastSoaChangedCount = 0;
  private lastColdDeltaCount = 0;
  private lastError: string | null = null;

  constructor(opts: SimWorkerClientOptions = {}) {
    const factory = opts.workerFactory;
    if (!factory && typeof Worker === 'undefined') {
      this.available = false;
      return;
    }
    try {
      const w: SimWorkerLike = factory
        ? factory()
        : (new Worker(new URL('./simWorker.ts', import.meta.url), { type: 'module' }) as unknown as SimWorkerLike);
      w.onmessage = (ev: MessageEvent<SimWorkerOutMessage>) => this.handleMessage(ev.data);
      w.onerror = () => this.disableWithError('sim worker crashed');
      this.worker = w;
      this.available = true;
    } catch (err) {
      this.disableWithError(err instanceof Error ? err.message : String(err));
    }
  }

  public isAvailable(): boolean {
    return this.available && !this.disposed && this.worker !== null;
  }

  public isTickInFlight(): boolean {
    return this.inFlightJobId !== null || this.pendingResult !== null;
  }

  /** Invalidates any in-flight tick and forces a fresh mirror snapshot on the next request. */
  public invalidate(): void {
    this.generation++;
    this.needsInit = true;
    this.inFlightJobId = null;
    this.pendingResult = null;
  }

  public getStats(): SimWorkerStats {
    return {
      enabled: isSimWorkerEnabled(),
      available: this.isAvailable(),
      inFlight: this.inFlightJobId !== null,
      generation: this.generation,
      ticksOffloaded: this.ticksOffloaded,
      staleDrops: this.staleDrops,
      lastWorkerTickMs: this.lastWorkerTickMs,
      lastMainApplyMs: this.lastMainApplyMs,
      lastSoaChangedCount: this.lastSoaChangedCount,
      lastColdDeltaCount: this.lastColdDeltaCount,
      lastError: this.lastError,
    };
  }

  /**
   * Sends the next macro tick request to the worker.
   * Returns `false` if unavailable, disabled, or a tick is already in flight.
   */
  public requestTick(state: WorldState): boolean {
    if (!this.isAvailable() || !isSimWorkerEnabled()) return false;
    if (this.inFlightJobId !== null || this.pendingResult !== null) return false;
    const worker = this.worker!;
    try {
      if (this.needsInit) {
        worker.postMessage({
          type: 'init',
          generation: this.generation,
          worldJson: state.serialize(),
        });
        this.needsInit = false;
      }
      const unitStates: UnitStateSync[] = new Array(state.units.length);
      for (let i = 0; i < state.units.length; i++) {
        const u = state.units[i];
        unitStates[i] = {
          id: u.id,
          x: u.x,
          y: u.y,
          tx: u.tx,
          ty: u.ty,
          hp: u.hp,
          state: u.state,
          stateTimer: u.stateTimer,
          cooldown: u.cooldown,
        };
      }
      const jobId = this.nextJobId++;
      this.inFlightJobId = jobId;
      worker.postMessage({
        type: 'tick',
        jobId,
        generation: this.generation,
        dayTime: state.dayTime,
        autoCycleDay: state.autoCycleDay,
        unitStates,
      });
      return true;
    } catch (err) {
      this.disableWithError(err instanceof Error ? err.message : String(err));
      return false;
    }
  }

  /**
   * Applies a finished worker tick to `state` if one is ready.
   * Returns `{ eraAdvanced }` when applied, or `null` when none is ready.
   */
  public pollCompleted(state: WorldState): { eraAdvanced: boolean } | null {
    const res = this.pendingResult;
    if (!res) return null;
    this.pendingResult = null;
    if (res.generation !== this.generation) {
      this.staleDrops++;
      return null;
    }

    const t0 = nowMs();
    this.rxStore.importBuffers(res.soaBuffers);
    this.rxStore.applyChangedIndicesToGrid(state.tiles, res.changedSoaIndices);

    // Apply sparse cold-field deltas
    const deltas = res.coldTileDeltas;
    for (let i = 0; i < deltas.length; i++) {
      const d = deltas[i];
      const y = (d.idx / MAP_SIZE) | 0;
      const x = d.idx - y * MAP_SIZE;
      const t = state.tiles[y]?.[x] as unknown as Record<string, unknown> | undefined;
      if (!t) continue;
      const p = d.patch;
      for (const k in p) {
        t[k] = p[k];
      }
    }

    applySimWorldPatch(state, res.worldPatch);

    // Merge units (keep live main-thread smooth positions for surviving units)
    if (res.unitsRemovedIds.length > 0) {
      const drop = new Set(res.unitsRemovedIds);
      state.units = state.units.filter((u) => !drop.has(u.id));
    }
    if (res.unitHpPatches.length > 0) {
      const hpById = new Map<number, { hp: number; maxHp: number; era: typeof state.units[number]['era']; attack: number }>();
      for (let i = 0; i < res.unitHpPatches.length; i++) {
        const p = res.unitHpPatches[i];
        hpById.set(p.id, p);
      }
      for (let i = 0; i < state.units.length; i++) {
        const u = state.units[i];
        const hp = hpById.get(u.id);
        if (hp) {
          u.hp = hp.hp;
          u.maxHp = hp.maxHp;
          u.era = hp.era;
          u.attack = hp.attack;
        }
      }
    }
    if (res.unitsAdded.length > 0) {
      for (let i = 0; i < res.unitsAdded.length; i++) {
        state.units.push(res.unitsAdded[i]);
      }
    }
    if (res.effectsAdded.length > 0) {
      for (let i = 0; i < res.effectsAdded.length; i++) {
        state.effects.push(res.effectsAdded[i]);
      }
    }

    if (res.dirtyTileOverflow) {
      state.markAllRenderDirty();
    } else {
      for (let i = 0; i < res.dirtyTileCoords.length; i++) {
        const packed = res.dirtyTileCoords[i];
        const y = (packed / MAP_SIZE) | 0;
        const x = packed - y * MAP_SIZE;
        state.markTileDirty(x, y, true);
      }
    }

    this.ticksOffloaded++;
    this.lastWorkerTickMs = res.workerMs;
    this.lastMainApplyMs = nowMs() - t0;
    this.lastSoaChangedCount = res.changedSoaIndices.length;
    this.lastColdDeltaCount = deltas.length;
    return { eraAdvanced: res.eraAdvanced };
  }

  public dispose(): void {
    this.disposed = true;
    this.available = false;
    this.inFlightJobId = null;
    this.pendingResult = null;
    if (this.worker) {
      this.worker.onmessage = null;
      this.worker.onerror = null;
      try {
        this.worker.terminate();
      } catch {
        // ignore termination errors
      }
      this.worker = null;
    }
  }

  private handleMessage(msg: SimWorkerOutMessage): void {
    if (this.disposed) return;
    if (msg.generation !== this.generation || msg.jobId !== this.inFlightJobId) {
      this.staleDrops++;
      return;
    }
    this.inFlightJobId = null;
    if (msg.type === 'error') {
      this.disableWithError(msg.message);
      return;
    }
    this.pendingResult = msg;
  }

  private disableWithError(message: string): void {
    this.lastError = message;
    this.available = false;
    this.inFlightJobId = null;
    this.pendingResult = null;
    if (this.worker) {
      this.worker.onmessage = null;
      this.worker.onerror = null;
      try {
        this.worker.terminate();
      } catch {
        // ignore
      }
      this.worker = null;
    }
  }
}
