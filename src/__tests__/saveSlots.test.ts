import { describe, expect, it } from 'vitest';
import {
  LEGACY_AUTOSAVE_KEY,
  SAVES_INDEX_KEY,
  SAVE_SLOT_KEY_PREFIX,
  createSaveSlots,
  type StorageLike,
} from '../sim/saveSlots.ts';

/** In-memory Storage with an optional character quota, like a browser's localStorage. */
class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  constructor(private quotaChars = Infinity) {}
  get length(): number {
    return this.map.size;
  }
  key(i: number): string | null {
    return [...this.map.keys()][i] ?? null;
  }
  getItem(k: string): string | null {
    return this.map.has(k) ? (this.map.get(k) as string) : null;
  }
  setItem(k: string, v: string): void {
    const others = [...this.map.entries()].filter(([key]) => key !== k);
    const used = others.reduce((n, [key, val]) => n + key.length + val.length, 0);
    if (used + k.length + v.length > this.quotaChars) {
      throw new DOMException('quota', 'QuotaExceededError');
    }
    this.map.set(k, v);
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
}

function make(storage: StorageLike = new MemoryStorage()) {
  let t = 1_000;
  let n = 0;
  const saves = createSaveSlots(storage, { now: () => (t += 10), newId: () => `slot${++n}` });
  return { storage, saves };
}

describe('saveSlots', () => {
  it('saves a world to a new slot, lists it and loads it back', () => {
    const { saves } = make();
    const res = saves.saveSlot({
      name: 'Bay City',
      data: '{"world":1}',
      meta: { mapKey: 'living_pantheon', mapLabel: 'Pantheon Valley', seed: 7, era: 2, population: 1234 },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.slot).toMatchObject({ name: 'Bay City', mapLabel: 'Pantheon Valley', era: 2, population: 1234, bytes: 11 });
    expect(saves.list().map((s) => s.id)).toEqual([res.slot.id]);
    expect(saves.load(res.slot.id)).toBe('{"world":1}');
  });

  it('keeps several saved games on different maps independent', () => {
    const { saves } = make();
    const a = saves.saveSlot({ name: 'Valley', data: 'A', meta: { mapKey: 'living_pantheon' } });
    const b = saves.saveSlot({ name: 'Islands', data: 'B', meta: { mapKey: 'archipelago_realms' } });
    if (!a.ok || !b.ok) throw new Error('save failed');
    expect(a.slot.id).not.toBe(b.slot.id);
    expect(saves.load(a.slot.id)).toBe('A');
    expect(saves.load(b.slot.id)).toBe('B');
    saves.saveSlot({ id: a.slot.id, name: 'Valley', data: 'A2', meta: { mapKey: 'living_pantheon' } });
    expect(saves.load(a.slot.id)).toBe('A2');
    expect(saves.load(b.slot.id)).toBe('B');
    expect(saves.list()).toHaveLength(2);
  });

  it('keeps the name and map facts when an overwrite does not restate them', () => {
    const { saves } = make();
    const a = saves.saveSlot({ name: 'My Name', data: '1', meta: { mapLabel: 'Twin Continents', seed: 5 } });
    if (!a.ok) throw new Error('save failed');
    const b = saves.saveSlot({ id: a.slot.id, data: '2', meta: { population: 900 } });
    if (!b.ok) throw new Error('save failed');
    expect(b.slot).toMatchObject({ name: 'My Name', mapLabel: 'Twin Continents', seed: 5, population: 900 });
  });

  it('lists the most recently saved slot first', () => {
    const { saves } = make();
    const a = saves.saveSlot({ name: 'First', data: '1' });
    const b = saves.saveSlot({ name: 'Second', data: '2' });
    if (!a.ok || !b.ok) throw new Error('save failed');
    expect(saves.list().map((s) => s.name)).toEqual(['Second', 'First']);
    saves.saveSlot({ id: a.slot.id, name: 'First', data: '1b' });
    expect(saves.list().map((s) => s.name)).toEqual(['First', 'Second']);
  });

  it('overwriting keeps the id and refreshes the stamp and size', () => {
    const { saves } = make();
    const a = saves.saveSlot({ name: 'City', data: 'short' });
    if (!a.ok) throw new Error('save failed');
    const b = saves.saveSlot({ id: a.slot.id, name: 'City', data: 'a much longer save' });
    if (!b.ok) throw new Error('save failed');
    expect(b.slot.id).toBe(a.slot.id);
    expect(b.slot.savedAt).toBeGreaterThan(a.slot.savedAt);
    expect(b.slot.bytes).toBe('a much longer save'.length);
    expect(saves.list()).toHaveLength(1);
  });

  it('renames a slot without touching its data and rejects blank names', () => {
    const { saves } = make();
    const a = saves.saveSlot({ name: 'Old', data: 'D' });
    if (!a.ok) throw new Error('save failed');
    expect(saves.rename(a.slot.id, '  New Name  ').ok).toBe(true);
    expect(saves.list()[0].name).toBe('New Name');
    expect(saves.load(a.slot.id)).toBe('D');
    expect(saves.rename(a.slot.id, '   ').ok).toBe(false);
    expect(saves.list()[0].name).toBe('New Name');
    expect(saves.rename('nope', 'x').ok).toBe(false);
  });

  it('deletes a slot, its data and its active marker', () => {
    const { saves, storage } = make();
    const a = saves.saveSlot({ name: 'Gone', data: 'D' });
    if (!a.ok) throw new Error('save failed');
    saves.setActiveId(a.slot.id);
    expect(saves.remove(a.slot.id)).toBe(true);
    expect(saves.list()).toEqual([]);
    expect(saves.load(a.slot.id)).toBeNull();
    expect(saves.getActiveId()).toBeNull();
    expect(storage.getItem(SAVE_SLOT_KEY_PREFIX + a.slot.id)).toBeNull();
    expect(saves.remove(a.slot.id)).toBe(false);
  });

  it('duplicates a slot into an independent copy', () => {
    const { saves } = make();
    const a = saves.saveSlot({ name: 'Metro', data: 'D', meta: { mapLabel: 'Twin Continents', era: 3 } });
    if (!a.ok) throw new Error('save failed');
    const copy = saves.duplicate(a.slot.id);
    if (!copy.ok) throw new Error('duplicate failed');
    expect(copy.slot.id).not.toBe(a.slot.id);
    expect(copy.slot.name).toBe('Metro (copy)');
    expect(copy.slot).toMatchObject({ mapLabel: 'Twin Continents', era: 3 });
    saves.saveSlot({ id: a.slot.id, name: 'Metro', data: 'CHANGED' });
    expect(saves.load(copy.slot.id)).toBe('D');
  });

  it('numbers repeated duplicates instead of stacking "(copy)"', () => {
    const { saves } = make();
    const a = saves.saveSlot({ name: 'Metro', data: 'D' });
    if (!a.ok) throw new Error('save failed');
    const c1 = saves.duplicate(a.slot.id);
    if (!c1.ok) throw new Error('duplicate failed');
    const c2 = saves.duplicate(a.slot.id);
    const c3 = saves.duplicate(c1.slot.id); // copying a copy still counts from the original's name
    expect([c1.slot.name, c2.ok && c2.slot.name, c3.ok && c3.slot.name]).toEqual([
      'Metro (copy)',
      'Metro (copy 2)',
      'Metro (copy 3)',
    ]);
  });

  it('fills in a slot\'s map facts without rewriting or renaming it', () => {
    const { saves, storage } = make();
    const a = saves.saveSlot({ name: 'Old', data: 'DATA' });
    if (!a.ok) throw new Error('save failed');
    const before = storage.getItem(SAVE_SLOT_KEY_PREFIX + a.slot.id);
    expect(saves.updateMeta(a.slot.id, { era: 2, population: 77, seed: 9 })).toBe(true);
    expect(saves.list()[0]).toMatchObject({ name: 'Old', era: 2, population: 77, seed: 9, savedAt: a.slot.savedAt });
    expect(storage.getItem(SAVE_SLOT_KEY_PREFIX + a.slot.id)).toBe(before);
    expect(saves.updateMeta('ghost', { era: 1 })).toBe(false);
  });

  it('remembers which slot is active, and forgets an id that does not exist', () => {
    const { saves } = make();
    const a = saves.saveSlot({ name: 'A', data: '1' });
    if (!a.ok) throw new Error('save failed');
    expect(saves.getActiveId()).toBeNull();
    saves.setActiveId(a.slot.id);
    expect(saves.getActiveId()).toBe(a.slot.id);
    saves.setActiveId('ghost');
    expect(saves.getActiveId()).toBeNull();
    saves.setActiveId(a.slot.id);
    saves.setActiveId(null);
    expect(saves.getActiveId()).toBeNull();
  });

  describe('legacy autosave migration', () => {
    it('moves the single v9 autosave into a slot, once', () => {
      const { saves, storage } = make();
      storage.setItem(LEGACY_AUTOSAVE_KEY, '{"old":true}');
      const slot = saves.migrateLegacy(LEGACY_AUTOSAVE_KEY, { name: 'Autosave' });
      expect(slot).not.toBeNull();
      expect(slot?.name).toBe('Autosave');
      expect(saves.load(slot!.id)).toBe('{"old":true}');
      expect(saves.getActiveId()).toBe(slot!.id);
      // The old key is gone only once the copy is safely in a slot.
      expect(storage.getItem(LEGACY_AUTOSAVE_KEY)).toBeNull();
      // Idempotent: a second call imports nothing.
      expect(saves.migrateLegacy(LEGACY_AUTOSAVE_KEY, { name: 'Autosave' })).toBeNull();
      expect(saves.list()).toHaveLength(1);
    });

    it('does nothing when there is no legacy save', () => {
      const { saves } = make();
      expect(saves.migrateLegacy(LEGACY_AUTOSAVE_KEY, { name: 'Autosave' })).toBeNull();
      expect(saves.list()).toEqual([]);
    });

    it('never loses the old save when the slot write fails', () => {
      const legacy = 'x'.repeat(600);
      const storage = new MemoryStorage(700); // room for the old save, not for a copy beside it
      storage.setItem(LEGACY_AUTOSAVE_KEY, legacy);
      const { saves } = make(storage);
      // Even with no room for a second copy, a move must succeed (old key freed first) or roll back intact.
      const slot = saves.migrateLegacy(LEGACY_AUTOSAVE_KEY, { name: 'Autosave' });
      if (slot) expect(saves.load(slot.id)).toBe(legacy);
      else expect(storage.getItem(LEGACY_AUTOSAVE_KEY)).toBe(legacy);
    });

    it('restores the old save if the slot cannot be written at all', () => {
      const legacy = 'y'.repeat(500);
      const storage = new MemoryStorage(550); // old save fits; the slot key + index overhead does not
      storage.setItem(LEGACY_AUTOSAVE_KEY, legacy);
      const { saves } = make(storage);
      expect(saves.migrateLegacy(LEGACY_AUTOSAVE_KEY, { name: 'Autosave' })).toBeNull();
      expect(storage.getItem(LEGACY_AUTOSAVE_KEY)).toBe(legacy);
      expect(saves.list()).toEqual([]);
    });
  });

  describe('failure handling', () => {
    it('reports a quota failure without touching the index or other slots', () => {
      const storage = new MemoryStorage(400);
      const { saves } = make(storage);
      const a = saves.saveSlot({ name: 'Small', data: 'a'.repeat(50) });
      if (!a.ok) throw new Error('first save should fit');
      const indexBefore = storage.getItem(SAVES_INDEX_KEY);
      const big = saves.saveSlot({ name: 'Huge', data: 'b'.repeat(5_000) });
      expect(big.ok).toBe(false);
      if (!big.ok) expect(big.reason).toBe('quota');
      expect(storage.getItem(SAVES_INDEX_KEY)).toBe(indexBefore);
      expect(saves.list()).toHaveLength(1);
      expect(saves.load(a.slot.id)).toBe('a'.repeat(50));
      expect(storage.getItem(SAVE_SLOT_KEY_PREFIX + 'slot2')).toBeNull();
    });

    it('keeps the previous data when an overwrite hits the quota', () => {
      const storage = new MemoryStorage(400);
      const { saves } = make(storage);
      const a = saves.saveSlot({ name: 'City', data: 'a'.repeat(50) });
      if (!a.ok) throw new Error('first save should fit');
      const res = saves.saveSlot({ id: a.slot.id, name: 'City', data: 'z'.repeat(5_000) });
      expect(res.ok).toBe(false);
      expect(saves.load(a.slot.id)).toBe('a'.repeat(50));
    });

    it('refuses a new slot past the cap but still lets existing slots be overwritten', () => {
      const storage = new MemoryStorage();
      let n = 0;
      const saves = createSaveSlots(storage, { maxSlots: 2, newId: () => `s${++n}` });
      const a = saves.saveSlot({ name: 'A', data: '1' });
      saves.saveSlot({ name: 'B', data: '2' });
      const c = saves.saveSlot({ name: 'C', data: '3' });
      expect(c.ok).toBe(false);
      if (!c.ok) expect(c.reason).toBe('limit');
      if (!a.ok) throw new Error('save failed');
      expect(saves.saveSlot({ id: a.slot.id, name: 'A', data: '1b' }).ok).toBe(true);
    });

    it('rejects an empty world and a blank name', () => {
      const { saves } = make();
      expect(saves.saveSlot({ name: 'x', data: '' }).ok).toBe(false);
      const blank = saves.saveSlot({ name: '   ', data: 'D' });
      expect(blank.ok).toBe(true); // a blank name falls back to a default rather than losing the save
      if (blank.ok) expect(blank.slot.name.length).toBeGreaterThan(0);
    });

    it('rebuilds the list from the slot keys when the index is corrupted', () => {
      const { saves, storage } = make();
      const a = saves.saveSlot({ name: 'Keep Me', data: 'DATA', meta: { mapLabel: 'Caldera' } });
      if (!a.ok) throw new Error('save failed');
      storage.setItem(SAVES_INDEX_KEY, '{not json!!');
      const list = saves.list();
      expect(list).toHaveLength(1);
      expect(list[0].id).toBe(a.slot.id);
      expect(saves.load(a.slot.id)).toBe('DATA');
      // The rebuilt index is written back so it is healthy next time.
      expect(() => JSON.parse(storage.getItem(SAVES_INDEX_KEY) as string)).not.toThrow();
    });

    it('drops index entries whose data has gone missing', () => {
      const { saves, storage } = make();
      const a = saves.saveSlot({ name: 'Ghost', data: 'D' });
      const b = saves.saveSlot({ name: 'Real', data: 'R' });
      if (!a.ok || !b.ok) throw new Error('save failed');
      storage.removeItem(SAVE_SLOT_KEY_PREFIX + a.slot.id);
      expect(saves.list().map((s) => s.name)).toEqual(['Real']);
    });

    it('survives a storage that throws on every call', () => {
      const dead: StorageLike = {
        length: 0,
        key: () => {
          throw new Error('denied');
        },
        getItem: () => {
          throw new Error('denied');
        },
        setItem: () => {
          throw new Error('denied');
        },
        removeItem: () => {
          throw new Error('denied');
        },
      };
      const { saves } = make(dead);
      expect(saves.list()).toEqual([]);
      const res = saves.saveSlot({ name: 'x', data: 'D' });
      expect(res.ok).toBe(false);
      expect(saves.load('x')).toBeNull();
      expect(saves.getActiveId()).toBeNull();
    });
  });

  it('reports how much browser storage the saves use', () => {
    const { saves } = make();
    saves.saveSlot({ name: 'A', data: 'x'.repeat(100) });
    saves.saveSlot({ name: 'B', data: 'y'.repeat(50) });
    expect(saves.totalBytes()).toBe(150);
  });
});
