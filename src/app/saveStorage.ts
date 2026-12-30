import { centerCameraOnTile } from '../render/isoMath.ts';
import { WorldState } from '../sim/engine.ts';
import {
  MAP_PRESET_LABELS,
  MAX_NAME_LEN,
  createSaveSlots,
  type SaveResult,
  type SlotMeta,
  type StorageLike,
} from '../sim/saveSlots.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { CameraState, MAP_SIZE } from '../types.ts';
import type { HudView } from '../ui/hud.ts';
import type { SoundEngine } from '../audio.ts';

export const STORAGE_KEY = 'isometropolis_autosave_v9';

/** Browser storage for saved games; a blocked/unavailable localStorage degrades to "saving fails with a message". */
export function browserStorage(): StorageLike {
  try {
    return localStorage;
  } catch {
    const no = (): never => {
      throw new Error('storage unavailable');
    };
    return { length: 0, key: no, getItem: no, setItem: no, removeItem: no };
  }
}

export function safeFileStem(name: string): string {
  return name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 40) || 'isometropolis-save';
}

/** While autosave keeps failing, say so again this often (the "Not saving" sign stays up in between). */
const AUTOSAVE_FAILURE_REMINDER_MS = 5 * 60_000;

function downloadSave(name: string, raw: string): void {
  const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeFileStem(name)}.isometropolis.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export interface SaveStorageDeps {
  getState: () => WorldState;
  setState: (next: WorldState) => void;
  getCam: () => CameraState;
  getHud: () => HudView;
  getSound: () => SoundEngine;
  getRouteQueryActive: () => boolean;
  settleWorldTick: () => void;
  resetUiForNewWorld: () => void;
  syncHudPlannerToggles: () => void;
  maybeOpenPendingDilemma: () => void;
  /** Saving the city being played started failing (why, in plain words) or works again (null). */
  onSavingProblem?: (problem: string | null) => void;
  /** Another world was asked for but this city could not be saved: ask the player (`leaveCityUnsaved`, `stayInCity`). */
  onSwapBlocked?: () => void;
}

export function createSaveStorageController(deps: SaveStorageDeps) {
  const saveSlots = createSaveSlots(browserStorage());
  let activeSlotId: string | null = null;
  /** `savedAt` of the active slot when this tab last loaded or saved it. A newer one in storage is another tab's save. */
  let activeSlotSeenAt: number | null = null;
  let currentMap: { key?: string; label?: string } = {};
  let startedFreshShowcase = false;
  let hasUnsavedChanges = false;
  let autosaveScheduled = false;
  let lastAutosaveFailureAt = -Infinity;
  /** The world swap that is waiting because this city could not be saved. */
  let blockedSwap: { problem: string; swap: () => unknown } | null = null;
  let leavingUnsaved = false;

  function setSavingProblem(problem: string | null): void {
    if (problem === null) lastAutosaveFailureAt = -Infinity;
    deps.onSavingProblem?.(problem);
  }

  function loadInitialWorld(): WorldState {
    try {
      saveSlots.migrateLegacy(STORAGE_KEY, { name: 'Autosave' });
      const slots = saveSlots.list();
      const lastId = saveSlots.getActiveId();
      const order = [...slots].sort((a, b) => Number(b.id === lastId) - Number(a.id === lastId));
      for (const slot of order) {
        const raw = saveSlots.load(slot.id);
        if (!raw) continue;
        try {
          const world = WorldState.deserialize(raw);
          if (slot.era == null) {
            const chosen = world.getChosenCiv();
            saveSlots.updateMeta(slot.id, {
              seed: world.worldSeed,
              era: chosen.era,
              population: chosen.population,
              year: world.paceYear,
            });
          }
          activeSlotId = slot.id;
          activeSlotSeenAt = slot.savedAt;
          currentMap = { key: slot.mapKey, label: slot.mapLabel };
          saveSlots.setActiveId(slot.id);
          return world;
        } catch {
          // Stale/invalid slot: leave it in the list and try the next.
        }
      }
    } catch {
      // Ignore unreadable storage and start fresh Simtropolis Bay
    }
    startedFreshShowcase = true;
    currentMap = { key: 'showcase', label: MAP_PRESET_LABELS.showcase };
    return createShowcaseMetropolis();
  }

  function currentSlotMeta(): SlotMeta {
    const state = deps.getState();
    const chosen = state.getChosenCiv();
    return {
      mapKey: currentMap.key,
      mapLabel: currentMap.label,
      seed: state.worldSeed,
      era: chosen.era,
      population: chosen.population,
      year: state.paceYear,
    };
  }

  function saveWorld(
    silent = false,
    opts: { asNew?: boolean; name?: string; intoId?: string } = {}
  ): SaveResult {
    let res: SaveResult;
    deps.settleWorldTick();
    const state = deps.getState();
    const hud = deps.getHud();
    let otherTabs: string | null = null;
    try {
      let targetId = opts.asNew ? null : (opts.intoId ?? activeSlotId);
      // The same city open in a second tab: writing over that tab's newer save would undo what was played there, so
      // this tab carries on in a slot of its own. "Save here" (`intoId`) is the player's own choice and still overwrites.
      if (targetId && !opts.intoId && activeSlotSeenAt !== null) {
        const stored = saveSlots.get(targetId);
        if (stored && stored.savedAt > activeSlotSeenAt) {
          otherTabs = stored.name;
          targetId = null;
        }
      }
      res = saveSlots.saveSlot({
        id: targetId,
        name: opts.name ?? (otherTabs === null ? undefined : `${otherTabs.slice(0, MAX_NAME_LEN - 11)} (this tab)`),
        nameIfNew: state.worldName,
        data: state.serialize(),
        meta: currentSlotMeta(),
      });
    } catch {
      res = { ok: false, reason: 'unavailable', message: 'Could not save the world.' };
    }
    if (res.ok) {
      activeSlotId = res.slot.id;
      activeSlotSeenAt = res.slot.savedAt;
      saveSlots.setActiveId(res.slot.id);
      hasUnsavedChanges = false;
      blockedSwap = null;
      setSavingProblem(null);
      if (!silent) {
        state.addChronicle(`World "${state.worldName}" saved as "${res.slot.name}".`, 'good');
        hud.updateMetrics(state, true);
        hud.announce(`Saved "${res.slot.name}"`);
      }
      if (otherTabs !== null) {
        hud.announce(`"${otherTabs}" was saved in another tab. This tab now saves as "${res.slot.name}", so neither is lost.`);
      }
    } else {
      // A refused "Save as new" or "Save here" says nothing about the slot this city autosaves into.
      if (!opts.asNew && (opts.intoId ?? activeSlotId) === activeSlotId) setSavingProblem(res.message);
      if (!silent) {
        hud.announceFailure(res.message);
      } else if (Date.now() - lastAutosaveFailureAt >= AUTOSAVE_FAILURE_REMINDER_MS) {
        lastAutosaveFailureAt = Date.now();
        hud.announceFailure(`Autosave failed. ${res.message}`);
      }
    }
    return res;
  }

  /**
   * Saves the city being played before another world replaces it. False means it could not be saved: the caller must
   * leave it in play, and `swap` waits until the player says to go without saving.
   */
  function flushBeforeWorldSwap(swap?: () => unknown): boolean {
    deps.settleWorldTick();
    if (!hasUnsavedChanges || leavingUnsaved) return true;
    const res = saveWorld(true);
    if (res.ok) return true;
    if (swap) {
      blockedSwap = { problem: res.message, swap };
      deps.onSwapBlocked?.();
    }
    return false;
  }

  /** The player chose to lose what is not saved: run the swap that was waiting. */
  function leaveCityUnsaved(): boolean {
    const waiting = blockedSwap;
    if (!waiting) return false;
    blockedSwap = null;
    leavingUnsaved = true;
    try {
      if (waiting.swap() === false) return false;
    } finally {
      leavingUnsaved = false;
    }
    setSavingProblem(null); // the new world has not failed to save yet
    return true;
  }

  function stayInCity(): void {
    blockedSwap = null;
  }

  /** Downloads the city being played as it is now, for when browser storage will not take it. */
  function exportCurrentCity(): boolean {
    try {
      deps.settleWorldTick();
      const state = deps.getState();
      downloadSave(state.worldName, state.serialize());
      return true;
    } catch {
      return false;
    }
  }

  function enterSlot(id: string, map: { key?: string; label?: string }): void {
    activeSlotId = id;
    activeSlotSeenAt = saveSlots.get(id)?.savedAt ?? null;
    currentMap = map;
    saveSlots.setActiveId(id);
  }

  function loadWorldFromSlot(id: string): boolean {
    const hud = deps.getHud();
    const raw = saveSlots.load(id);
    const info = saveSlots.list().find((s) => s.id === id);
    if (!raw || !info) {
      hud.announceFailure('That saved game could not be found');
      return false;
    }
    try {
      if (!flushBeforeWorldSwap(() => loadWorldFromSlot(id))) return false;
      const next = WorldState.deserialize(raw);
      deps.setState(next);
      deps.resetUiForNewWorld();
      enterSlot(id, { key: info.mapKey, label: info.mapLabel });
      hud.updateInspector(null, next, deps.getRouteQueryActive());
      const cap = next.getChosenCiv().capital ?? { x: MAP_SIZE / 2, y: MAP_SIZE / 2 };
      const cam = deps.getCam();
      cam.rotation = 0;
      centerCameraOnTile(cam, cap.x, cap.y);
      deps.syncHudPlannerToggles();
      hasUnsavedChanges = false;
      hud.updateMetrics(next, true);
      hud.announce(`Loaded "${info.name}"`);
      deps.getSound().playBlessing();
      deps.maybeOpenPendingDilemma();
      return true;
    } catch {
      hud.announceFailure('Failed to load that saved game. It may be damaged; it was not deleted.');
      return false;
    }
  }

  /**
   * A copy or export of the city being played must hold what was played since the last autosave, so that city is
   * saved first. Returns the slot that now holds it (its own, unless another tab took that one), or why it could not
   * be saved.
   */
  function saveActiveSlotFirst(id: string): string | SaveResult {
    if (id !== activeSlotId || !hasUnsavedChanges) return id;
    const res = saveWorld(true);
    return res.ok ? res.slot.id : res;
  }

  function duplicateSlot(id: string): SaveResult {
    const from = saveActiveSlotFirst(id);
    return typeof from === 'string' ? saveSlots.duplicate(from) : from;
  }

  function exportSlotToFile(slotId: string): boolean {
    const id = saveActiveSlotFirst(slotId);
    if (typeof id !== 'string') return false;
    const raw = saveSlots.load(id);
    const info = saveSlots.list().find((s) => s.id === id);
    if (!raw || !info) return false;
    downloadSave(info.name, raw);
    return true;
  }

  async function importSlotFromFile(file: File): Promise<SaveResult> {
    let raw = '';
    let world: WorldState;
    try {
      raw = await file.text();
      world = WorldState.deserialize(raw);
    } catch {
      return { ok: false, reason: 'invalid', message: 'That file is not an Isometropolis saved game.' };
    }
    return saveSlots.saveSlot({
      name: world.worldName || file.name.replace(/\.[^.]*$/, ''),
      data: raw,
      meta: {
        mapLabel: 'Imported',
        seed: world.worldSeed,
        era: world.getChosenCiv().era,
        population: world.getChosenCiv().population,
        year: world.paceYear,
      },
    });
  }

  function scheduleBackgroundAutosave(): void {
    if (autosaveScheduled) return;
    autosaveScheduled = true;
    const run = () => {
      autosaveScheduled = false;
      if (deps.getState().worldTickInProgress) return scheduleBackgroundAutosave();
      if (!hasUnsavedChanges) return;
      saveWorld(true);
    };
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    if (typeof ric === 'function') {
      ric(run, { timeout: 5000 });
    } else {
      setTimeout(run, 150);
    }
  }

  return {
    saveSlots,
    loadInitialWorld,
    saveWorld,
    flushBeforeWorldSwap,
    getBlockedSwapProblem: () => blockedSwap?.problem ?? null,
    leaveCityUnsaved,
    stayInCity,
    exportCurrentCity,
    enterSlot,
    loadWorldFromSlot,
    duplicateSlot,
    exportSlotToFile,
    importSlotFromFile,
    scheduleBackgroundAutosave,
    startedFreshShowcase: () => startedFreshShowcase,
    getActiveSlotId: () => activeSlotId,
    clearActiveSlot: () => {
      activeSlotId = null;
      activeSlotSeenAt = null;
      saveSlots.setActiveId(null);
    },
    setCurrentMap: (map: { key?: string; label?: string }) => {
      currentMap = map;
    },
    getHasUnsavedChanges: () => hasUnsavedChanges,
    setHasUnsavedChanges: (v: boolean) => {
      hasUnsavedChanges = v;
    },
  };
}
