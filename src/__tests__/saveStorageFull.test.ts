/**
 * Browser storage that will not take the city being played: opening another world must not throw that city away. It
 * stays open until the player exports it or says to leave it unsaved, and the failing autosave stays visible.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSaveStorageController } from '../app/saveStorage.ts';
import { WorldState } from '../sim/engine.ts';
import type { StorageLike } from '../sim/saveSlots.ts';
import { CameraState } from '../types.ts';
import { renderWorldImpl, type WorldSavesHost } from '../ui/modals/worldSavesDialog.ts';

/** A browser's localStorage, with a character limit that a test can change. */
class CappedStorage implements StorageLike {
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

/** Worlds are slow to build and nothing here changes one, so each is made once. */
const worlds = new Map<string, WorldState>();
function worldNamed(name: string): WorldState {
  let w = worlds.get(name);
  if (!w) {
    w = new WorldState('living_pantheon', 11 + worlds.size);
    w.worldName = name;
    worlds.set(name, w);
  }
  return w;
}

/** City 1 is saved, storage is then full, and City 2 is being played without a save of its own. */
function setup() {
  const storage = new CappedStorage();
  vi.stubGlobal('localStorage', storage);
  let state = worldNamed('City 1');
  const cam: CameraState = { x: 0, y: 0, zoom: 1, rotation: 0 };
  const failures: string[] = [];
  const problems: (string | null)[] = [];
  const onSwapBlocked = vi.fn();
  const saves = createSaveStorageController({
    getState: () => state,
    setState: (next) => {
      state = next;
    },
    getCam: () => cam,
    getHud: () =>
      ({
        announce: () => {},
        announceFailure: (m: string) => failures.push(m),
        updateMetrics: () => {},
        updateInspector: () => {},
      }) as never,
    getSound: () => ({ playBlessing: () => {} }) as never,
    getRouteQueryActive: () => false,
    settleWorldTick: () => {},
    resetUiForNewWorld: () => {},
    syncHudPlannerToggles: () => {},
    maybeOpenPendingDilemma: () => {},
    onSavingProblem: (p) => problems.push(p),
    onSwapBlocked,
  });
  const first = saves.saveWorld(true);
  if (!first.ok) throw new Error('City 1 should save');
  storage.quotaChars = storage.used() + 1000;
  saves.clearActiveSlot();
  state = worldNamed('City 2');
  saves.setHasUnsavedChanges(true);
  problems.length = 0;
  return { saves, storage, failures, problems, onSwapBlocked, city1: first.slot.id, playing: () => state.worldName };
}

describe('browser storage is full', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('loading another city keeps the unsaved one open and asks, instead of dropping it', () => {
    const t = setup();
    expect(t.saves.loadWorldFromSlot(t.city1)).toBe(false);
    expect(t.playing()).toBe('City 2');
    expect(t.onSwapBlocked).toHaveBeenCalledTimes(1);
    expect(t.saves.getBlockedSwapProblem()).toContain('Browser storage is full');
    expect(t.saves.getHasUnsavedChanges()).toBe(true);

    // "Leave without saving" then does what was asked for, and the sign goes away with the city it was about.
    expect(t.saves.leaveCityUnsaved()).toBe(true);
    expect(t.playing()).toBe('City 1');
    expect(t.saves.getActiveSlotId()).toBe(t.city1);
    expect(t.saves.getBlockedSwapProblem()).toBeNull();
    expect(t.problems.at(-1)).toBeNull();
  });

  it('starting a new world waits the same way, and "Keep playing" forgets it', () => {
    const t = setup();
    const start = vi.fn();
    expect(t.saves.flushBeforeWorldSwap(start)).toBe(false);
    expect(start).not.toHaveBeenCalled();
    t.saves.stayInCity();
    expect(t.saves.leaveCityUnsaved()).toBe(false);
    expect(start).not.toHaveBeenCalled();

    expect(t.saves.flushBeforeWorldSwap(start)).toBe(false);
    expect(t.saves.leaveCityUnsaved()).toBe(true);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('once there is room again the city saves and the swap goes ahead', () => {
    const t = setup();
    expect(t.saves.loadWorldFromSlot(t.city1)).toBe(false);
    t.storage.quotaChars = Infinity;
    expect(t.saves.loadWorldFromSlot(t.city1)).toBe(true);
    expect(t.playing()).toBe('City 1');
    expect(t.saves.getBlockedSwapProblem()).toBeNull();
    expect(t.saves.saveSlots.list().map((s) => s.name).sort()).toEqual(['City 1', 'City 2']);
  });

  it('exports the city being played, not a stored one', async () => {
    const t = setup();
    const blobs: Blob[] = [];
    vi.stubGlobal('document', { createElement: () => ({ click: () => {} }) });
    const create = vi.spyOn(URL, 'createObjectURL').mockImplementation((b: Blob | MediaSource) => {
      blobs.push(b as Blob);
      return 'blob:test';
    });
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    try {
      expect(t.saves.exportCurrentCity()).toBe(true);
      expect(WorldState.deserialize(await blobs[0].text()).worldName).toBe('City 2');
    } finally {
      create.mockRestore();
      revoke.mockRestore();
    }
  });

  it('a failing autosave raises the sign, reminds every few minutes, and clears when a save works', () => {
    let now = 1_000_000;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      const t = setup();
      for (let minute = 0; minute < 5; minute++, now += 60_000) t.saves.saveWorld(true);
      expect(t.failures).toHaveLength(1);
      expect(t.problems.at(-1)).toContain('Browser storage is full');
      t.saves.saveWorld(true); // five minutes after the first
      expect(t.failures).toHaveLength(2);
      t.storage.quotaChars = Infinity;
      expect(t.saves.saveWorld(true).ok).toBe(true);
      expect(t.problems.at(-1)).toBeNull();
    } finally {
      clock.mockRestore();
    }
  });
});

describe('World dialog: the city could not be saved', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Just enough DOM for the dialog: buttons found by attribute in the rendered HTML, clickable by their value. */
  function openDialog(problem: string | null) {
    vi.stubGlobal('document', { getElementById: () => null });
    const clicks = new Map<string, () => void>();
    const waiting = { problem: () => problem, exportCity: vi.fn(() => true), leave: vi.fn(() => true), stay: vi.fn() };
    const replaceState = vi.fn(() => false);
    const body = {
      innerHTML: '',
      querySelector: () => null,
      querySelectorAll(selector: string) {
        const attr = selector.slice(1, -1);
        const key = attr.slice(5).replace(/-(\w)/g, (_m, c: string) => c.toUpperCase());
        return [...body.innerHTML.matchAll(new RegExp(`\\s${attr}="([^"]*)"`, 'g'))].map((m) => ({
          dataset: { [key]: m[1] },
          addEventListener: (_type: string, fn: () => void) => clicks.set(`${attr}=${m[1]}`, fn),
        }));
      },
    };
    const world = worldNamed('Gull & Sons');
    const host = {
      deps: {
        getState: () => world,
        replaceState,
        onStateMutated: () => {},
        saveSlots: { list: () => [], activeId: () => null, totalBytes: () => 0, unsavedSwap: waiting },
      },
      worldDialog: { open: true },
      worldBody: body,
      savesEditing: null,
      savesNote: '',
      savesNoteBad: false,
      saveNameDirty: false,
      renderPresetCards: () => '<button data-preset="living_pantheon"></button>',
      paintPresetThumbs: () => {},
      getPickerSeed: () => 7,
      rerollPickerSeed: () => {},
    } as unknown as WorldSavesHost;
    renderWorldImpl(host);
    return { body, host, waiting, replaceState, click: (key: string) => clicks.get(key)!() };
  }

  it('offers export, leaving and staying only while a world is waiting', () => {
    expect(openDialog(null).body.innerHTML).not.toContain('data-unsaved-act');
    const d = openDialog('Browser storage is full.');
    expect(d.body.innerHTML).toContain('“Gull &amp; Sons” could not be saved, so it is still open.');
    expect(d.body.innerHTML).toContain('Browser storage is full.');
    d.click('data-unsaved-act=export');
    expect(d.waiting.exportCity).toHaveBeenCalledTimes(1);
    expect(d.waiting.leave).not.toHaveBeenCalled();
    expect(d.host.savesNote).toBe('Exported this city to a file.');
  });

  it('a refused new world leaves the dialog open with the question', () => {
    const closed = vi.fn();
    const d = openDialog('Browser storage is full.');
    (d.host.worldDialog as unknown as { hasAttribute: () => boolean }).hasAttribute = () => {
      closed();
      return false;
    };
    vi.stubGlobal('HTMLDialogElement', class {});
    d.click('data-preset=living_pantheon');
    expect(d.replaceState).toHaveBeenCalledTimes(1);
    expect(closed).not.toHaveBeenCalled();
  });
});

describe('main.ts and the page', () => {
  it('stops every world swap that could not save, and has the "Not saving" sign in the World button', async () => {
    const fsMod = (await import('node:fs' as string)) as { readFileSync(filePath: string, encoding: string): string };
    const root = decodeURIComponent(new URL('../../', import.meta.url).pathname);
    const main = fsMod.readFileSync(`${root}src/main.ts`, 'utf8');
    const calls = [...main.matchAll(/^ +(.*)\bflushBeforeWorldSwap\(.*$/gm)].filter((m) => !m[1].startsWith('return'));
    expect(calls).toHaveLength(3); // the World dialog, the Map Generator, and the Map Generator into Sculpt Mode
    for (const m of calls) expect(m[0]).toMatch(/if \(!flushBeforeWorldSwap\(\(\) => .*\) return( false)?;$/);
    const html = fsMod.readFileSync(`${root}index.html`, 'utf8');
    expect(html).toMatch(/popovertarget="menu-world"[^\n]*<span id="save-fail-badge" class="badge-count" hidden>Not saving<\/span><\/button>/);
    expect(main).toContain("getElementById('save-fail-badge')");
  });
});
