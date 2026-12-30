/**
 * Coordinates the simulation macro-tick loop with optional off-thread execution via `SimWorkerClient`.
 *
 * - By default every macro tick runs on the main thread in phase slices (`state.stepWorldTickSlice()`): the worker is
 *   off because its results undo choices made between ticks (see `isSimWorkerEnabled()`).
 * - When a Web Worker is available and switched on (`globalThis.__simWorker = true`), each due macro tick runs
 *   on the worker against a mirrored `WorldState` and merges back via `TileStore` sparse typed-array diffs.
 * - Tracks `state` reference and edit/dirty versions so player edits, undo/redo, loads, or scenario
 *   switches invalidate any in-flight worker tick cleanly. Only changes that move one of those versions count.
 * - Falls back seamlessly to main-thread phase slicing in Node or after any worker error.
 */
import type { WorldState } from '../sim/engine.ts';
import { SimWorkerClient, isSimWorkerEnabled, type SimWorkerStats } from '../sim/worker/simWorkerClient.ts';

/** Tick phases to run in one frame once the next tick is already due (a tick has ~16). */
export const OVERDUE_PHASES_PER_FRAME = 5;

export interface SimLoopControllerDeps {
  getState: () => WorldState;
  onTickCompleted: (done: { eraAdvanced: boolean }, state: WorldState) => void;
}

export interface SimLoopAdvanceInput {
  simDt: number;
  dt: number;
  unitDt: number;
  daySpeed: number;
  tickDuration: number;
  macroAccum: number;
  canStartMacroTick: boolean;
}

export interface SimLoopAdvanceResult {
  macroAccum: number;
  didMacroTick: boolean;
}

export interface SimLoopController {
  settleWorldTick: () => void;
  followUpWorldTick: () => void;
  advanceRunning: (input: SimLoopAdvanceInput) => SimLoopAdvanceResult;
  advancePaused: (dt: number) => void;
  invalidateWorker: () => void;
  getWorkerStats: () => SimWorkerStats;
  dispose: () => void;
}

export function createSimLoopController(deps: SimLoopControllerDeps): SimLoopController {
  const worker = new SimWorkerClient();
  let lastStateRef: WorldState | null = null;
  let lastStructureDirtyVersion = -1;
  let lastRoadOrWaterDirtyVersion = -1;
  let lastRenderFullDirtyVersion = -1;

  const syncObservedVersions = (state: WorldState): void => {
    lastStateRef = state;
    lastStructureDirtyVersion = state.structureDirtyVersion;
    lastRoadOrWaterDirtyVersion = state.roadOrWaterDirtyVersion;
    lastRenderFullDirtyVersion = state.renderFullDirtyVersion;
  };

  const hasExternalMutation = (state: WorldState): boolean =>
    lastStateRef !== state ||
    state.structureDirtyVersion !== lastStructureDirtyVersion ||
    state.roadOrWaterDirtyVersion !== lastRoadOrWaterDirtyVersion ||
    state.renderFullDirtyVersion !== lastRenderFullDirtyVersion;

  const finishAndNotify = (done: { eraAdvanced: boolean } | null, state: WorldState): void => {
    if (!done) return;
    syncObservedVersions(state);
    deps.onTickCompleted(done, state);
  };

  const followUpWorldTick = (): void => {
    const state = deps.getState();
    const slicedDone = state.takeFinishedWorldTick();
    if (slicedDone) {
      finishAndNotify(slicedDone, state);
    }
  };

  const settleWorldTick = (): void => {
    const state = deps.getState();
    if (worker.isTickInFlight()) {
      if (hasExternalMutation(state)) {
        worker.invalidate();
      } else {
        const completed = worker.pollCompleted(state);
        if (completed) {
          finishAndNotify(completed, state);
        } else {
          worker.invalidate();
        }
      }
    }
    state.finishWorldTick();
    followUpWorldTick();
    syncObservedVersions(state);
  };

  const advanceRunning = (input: SimLoopAdvanceInput): SimLoopAdvanceResult => {
    const state = deps.getState();
    let { macroAccum } = input;
    let didMacroTick = false;

    state.stepRealtime(input.simDt, input.dt, input.unitDt);
    if (input.daySpeed !== 1 && state.autoCycleDay) {
      state.dayTime = (((state.dayTime + input.simDt * 0.014 * (input.daySpeed - 1)) % 1) + 1) % 1;
    }

    // Drop any in-flight worker result if the player edited the world or swapped saves.
    if (lastStateRef !== null && hasExternalMutation(state)) {
      worker.invalidate();
      syncObservedVersions(state);
    }

    // Apply a completed off-thread macro tick first (cheap sparse diff onto state).
    const workerDone = worker.pollCompleted(state);
    if (workerDone) {
      didMacroTick = true;
      finishAndNotify(workerDone, state);
    }

    const useWorker = worker.isAvailable() && isSimWorkerEnabled();
    if (useWorker) {
      if (
        !state.worldTickInProgress &&
        !worker.isTickInFlight() &&
        input.canStartMacroTick &&
        macroAccum >= input.tickDuration
      ) {
        syncObservedVersions(state);
        if (worker.requestTick(state)) {
          macroAccum -= input.tickDuration;
        }
      }
    }

    // Fallback to main-thread phase slicing when worker is unavailable, disabled, or a slice is mid-flight.
    if (!useWorker || state.worldTickInProgress) {
      if (
        !state.worldTickInProgress &&
        input.canStartMacroTick &&
        macroAccum >= input.tickDuration
      ) {
        macroAccum -= input.tickDuration;
        didMacroTick = true;
        state.stepWorldTickSlice();
      } else if (state.worldTickInProgress) {
        didMacroTick = true;
        let phasesLeft = macroAccum >= input.tickDuration ? OVERDUE_PHASES_PER_FRAME : 1;
        while (phasesLeft-- > 0 && !state.stepWorldTickSlice().done);
      }
    }

    return { macroAccum, didMacroTick };
  };

  const advancePaused = (dt: number): void => {
    const state = deps.getState();
    state.stepVisualEffectsRealtime(dt);
    if (state.worldTickInProgress) {
      state.finishWorldTick();
    }
  };

  const invalidateWorker = (): void => {
    worker.invalidate();
    lastStateRef = null;
  };

  return {
    settleWorldTick,
    followUpWorldTick,
    advanceRunning,
    advancePaused,
    invalidateWorker,
    getWorkerStats: () => worker.getStats(),
    dispose: () => worker.dispose(),
  };
}
