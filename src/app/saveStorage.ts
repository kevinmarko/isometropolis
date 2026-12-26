import { centerCameraOnTile } from '../render/isoMath.ts';
import { WorldState } from '../sim/engine.ts';
import {
  MAP_PRESET_LABELS,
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
}

export function createSaveStorageController(deps: SaveStorageDeps) {
  const saveSlots = createSaveSlots(browserStorage());
  let activeSlotId: string | null = null;
  let currentMap: { key?: string; label?: string } = {};
  let startedFreshShowcase = false;
  let hasUnsavedChanges = false;
  let autosaveScheduled = false;
  let autosaveFailureShown = false;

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
    try {
      const targetId = opts.asNew ? null : (opts.intoId ?? activeSlotId);
      res = saveSlots.saveSlot({
        id: targetId,
        name: opts.name,
        nameIfNew: state.worldName,
        data: state.serialize(),
        meta: currentSlotMeta(),
      });
    } catch {
      res = { ok: false, reason: 'unavailable', message: 'Could not save the world.' };
    }
    if (res.ok) {
      activeSlotId = res.slot.id;
      saveSlots.setActiveId(res.slot.id);
      hasUnsavedChanges = false;
      autosaveFailureShown = false;
      if (!silent) {
        state.addChronicle(`World "${state.worldName}" saved as "${res.slot.name}".`, 'good');
        hud.updateMetrics(state, true);
        hud.announce(`Saved "${res.slot.name}"`);
      }
    } else if (!silent) {
      hud.announceFailure(res.message);
    } else if (!autosaveFailureShown) {
      autosaveFailureShown = true;
      hud.announceFailure(`Autosave failed. ${res.message}`);
    }
    return res;
  }

  function flushBeforeWorldSwap(): void {
    deps.settleWorldTick();
    if (hasUnsavedChanges) saveWorld(true);
  }

  function enterSlot(id: string, map: { key?: string; label?: string }): void {
    activeSlotId = id;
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
      flushBeforeWorldSwap();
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

  function exportSlotToFile(id: string): boolean {
    const raw = saveSlots.load(id);
    const info = saveSlots.list().find((s) => s.id === id);
    if (!raw || !info) return false;
    const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeFileStem(info.name)}.isometropolis.json`;
    a.click();
    URL.revokeObjectURL(url);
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
    enterSlot,
    loadWorldFromSlot,
    exportSlotToFile,
    importSlotFromFile,
    scheduleBackgroundAutosave,
    startedFreshShowcase: () => startedFreshShowcase,
    getActiveSlotId: () => activeSlotId,
    clearActiveSlot: () => {
      activeSlotId = null;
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
