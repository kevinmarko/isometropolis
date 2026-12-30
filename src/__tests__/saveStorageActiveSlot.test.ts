/**
 * The slot of the city being played (app/saveStorage.ts): a copy or an export of it holds the city as it is now, not as
 * it was at the last autosave.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSaveStorageController } from '../app/saveStorage.ts';
import { WorldState } from '../sim/engine.ts';
import type { StorageLike } from '../sim/saveSlots.ts';
import { CameraState } from '../types.ts';

/** One browser's localStorage, shared by every tab made from it. A test can cap how much it takes. */
class SharedStorage implements StorageLike {
  private map = new Map<string, string>();
  quotaChars = Infinity;
  get length(): number {
    return this.map.size;
  }
  used(): number {
    return [...this.map].reduce((n, [k, v]) => n + k.length + v.length, 0);
  }
  key(i: number): string | null {
    return [...this.map.keys()][i] ?? null;
  }
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    const old = this.map.get(k);
    const next = this.used() - (old === undefined ? 0 : k.length + old.length) + k.length + v.length;
    if (next > this.quotaChars) throw new DOMException('quota', 'QuotaExceededError');
    this.map.set(k, v);
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
}

/** A tab: its own world and save controller over the shared storage. */
function openTab(world: WorldState) {
  let state = world;
  const cam: CameraState = { x: 0, y: 0, zoom: 1, rotation: 0 };
  const said: string[] = [];
  const saves = createSaveStorageController({
    getState: () => state,
    setState: (next) => {
      state = next;
    },
    getCam: () => cam,
    getHud: () =>
      ({
        announce: (m: string) => said.push(m),
        announceFailure: (m: string) => said.push(m),
        updateMetrics: () => {},
        updateInspector: () => {},
      }) as never,
    getSound: () => ({ playBlessing: () => {} }) as never,
    getRouteQueryActive: () => false,
    settleWorldTick: () => {},
    resetUiForNewWorld: () => {},
    syncHudPlannerToggles: () => {},
    maybeOpenPendingDilemma: () => {},
  });
  const play = (gold: number): void => {
    state.getChosenCiv().gold = gold;
    saves.setHasUnsavedChanges(true);
  };
  return { saves, said, play, world: () => state };
}

const goldIn = (raw: string | null): number => WorldState.deserialize(raw!).getChosenCiv().gold;

describe('copying or exporting the city being played', () => {
  afterEach(() => vi.unstubAllGlobals());

  function playedSinceAutosave() {
    const storage = new SharedStorage();
    vi.stubGlobal('localStorage', storage);
    const tab = openTab(new WorldState('living_pantheon', 71));
    tab.play(1000);
    const saved = tab.saves.saveWorld(true);
    if (!saved.ok) throw new Error('the city should save');
    tab.play(99_999); // the last minute of play, not autosaved yet
    return { storage, tab, id: saved.slot.id };
  }

  it('Duplicate copies the city as it is now', () => {
    const t = playedSinceAutosave();
    const copy = t.tab.saves.duplicateSlot(t.id);
    expect(copy.ok).toBe(true);
    if (!copy.ok) return;
    expect(goldIn(t.tab.saves.saveSlots.load(copy.slot.id))).toBe(99_999);
    expect(t.tab.saves.getHasUnsavedChanges()).toBe(false);
    expect(t.tab.saves.getActiveSlotId()).toBe(t.id); // still playing the original
  });

  it('Export downloads the city as it is now', async () => {
    const t = playedSinceAutosave();
    const blobs: Blob[] = [];
    vi.stubGlobal('document', { createElement: () => ({ click: () => {} }) });
    const create = vi.spyOn(URL, 'createObjectURL').mockImplementation((b: Blob | MediaSource) => {
      blobs.push(b as Blob);
      return 'blob:test';
    });
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    try {
      expect(t.tab.saves.exportSlotToFile(t.id)).toBe(true);
      expect(goldIn(await blobs[0].text())).toBe(99_999);
    } finally {
      create.mockRestore();
      revoke.mockRestore();
    }
  });

  it('says so, instead of handing over the older city, when it cannot be saved first', () => {
    const t = playedSinceAutosave();
    t.storage.quotaChars = t.storage.used() - 1000;
    const copy = t.tab.saves.duplicateSlot(t.id);
    expect(copy.ok).toBe(false);
    expect(t.tab.saves.exportSlotToFile(t.id)).toBe(false);
    expect(t.tab.saves.saveSlots.list()).toHaveLength(1);
  });
});
