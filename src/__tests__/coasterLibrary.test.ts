import { describe, expect, it } from 'vitest';
import { DEFAULT_CUSTOM_COASTER } from '../render3d/buildings/ridePaths.ts';
import { COASTER_LIBRARY_KEY, CoasterLibrary, MAX_SAVED_COASTERS } from '../ui/coasterLibrary.ts';
import type { CustomCoasterDesign } from '../types.ts';

class FakeStorage {
  data = new Map<string, string>();
  full = false;
  blocked = false;
  getItem(key: string): string | null {
    if (this.blocked) throw new Error('SecurityError');
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.blocked || this.full) throw new Error('QuotaExceededError');
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

const design: CustomCoasterDesign = {
  ...DEFAULT_CUSTOM_COASTER,
  name: 'Sea Serpent',
  archetype: 'wooden_cyclone',
  preset: 'mini_park_custom',
  gridCode: 'SCCCCCCC/C......C/L......O/C......C/C......C/L......O/C......C/CCCCCCCC',
  heightScale: 1.2,
  trackHex: '#123456',
  lightingMode: 'spotlight_crown',
  hasTunnel: true,
  hasSplashPool: false,
  hasHeadchopper: false,
};

const stored = (s: FakeStorage) => JSON.parse(s.data.get(COASTER_LIBRARY_KEY)!);

function open(storage: FakeStorage | null): CoasterLibrary {
  const lib = new CoasterLibrary(storage);
  lib.load();
  return lib;
}

describe('saved coasters', () => {
  it('a saved coaster comes back unchanged', () => {
    const s = new FakeStorage();
    const res = open(s).add(design);
    expect(res.ok).toBe(true);
    expect(res.message).toContain('Sea Serpent');

    const [back] = open(s).list();
    expect(back.design).toEqual(design);
    expect(back.name).toBe('Sea Serpent');
    expect(back.savedAt).toBeGreaterThan(0);
    expect(stored(s)).toMatchObject({ format: 'isometropolis-coasters', version: 1 });
  });

  it('renaming and deleting keep the rest of the shelf', () => {
    const s = new FakeStorage();
    const lib = open(s);
    lib.add(design);
    lib.add({ ...design, name: 'Second' });
    const [first, second] = lib.list();
    expect(first.id).not.toBe(second.id);
    expect(lib.rename(first.id, '  Kraken  ')).toBe(true);
    expect(lib.rename(first.id, '   ')).toBe(false);
    expect(lib.rename('nobody', 'x')).toBe(false);
    expect(open(s).list().map((c) => [c.name, c.design.name])).toEqual([
      ['Kraken', 'Kraken'],
      ['Second', 'Second'],
    ]);
    expect(lib.remove(first.id)).toBe(true);
    expect(lib.remove(first.id)).toBe(false);
    expect(open(s).list().map((c) => c.name)).toEqual(['Second']);
  });

  it('saving the same coaster twice keeps one', () => {
    const lib = open(new FakeStorage());
    lib.add(design);
    const again = lib.add({ ...design });
    expect(again.message).toContain('already on your shelf');
    expect(lib.list()).toHaveLength(1);
  });

  it('saving in a second tab keeps what the first one saved', () => {
    const s = new FakeStorage();
    const a = open(s);
    const b = open(s);
    a.add(design);
    b.add({ ...design, name: 'From the other tab' });
    expect(open(s).list().map((c) => c.name)).toEqual(['Sea Serpent', 'From the other tab']);
  });

  it('blocked or full storage gives a plain message', () => {
    const none = open(null).add(design);
    expect(none.ok).toBe(false);
    expect(none.message).toMatch(/browser/i);

    const full = new FakeStorage();
    full.full = true;
    const lib = open(full);
    const res = lib.add(design);
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/full or blocked/);
    expect(lib.list()).toHaveLength(0);

    const blocked = new FakeStorage();
    blocked.blocked = true;
    const shut = open(blocked);
    expect(shut.readOnlyReason).toMatch(/not letting the game read/);
    expect(shut.add(design)).toEqual({ ok: false, message: shut.readOnlyReason });
  });

  it('hand-edited values are brought into range', () => {
    const s = new FakeStorage();
    s.data.set(
      COASTER_LIBRARY_KEY,
      JSON.stringify({
        format: 'isometropolis-coasters',
        version: 1,
        coasters: [
          {
            id: 'a',
            name: 'A name far longer than the twenty-eight letters allowed',
            savedAt: 'yesterday',
            design: {
              archetype: 'lsm_launch',
              preset: 'strata_tophat',
              name: 7,
              heightScale: 40,
              trackHex: ['#ffffff'],
              supportHex: 'red',
              trainHex: '#ABCDEF',
              hasTunnel: 'no',
              gridCode: { nope: true },
            },
          },
        ],
      })
    );
    const [c] = open(s).list();
    expect(c.name).toHaveLength(28);
    expect(c.design.name).toBe(c.name);
    expect(c.savedAt).toBe(0);
    expect(c.design.heightScale).toBe(1.35);
    expect(c.design.trackHex).toBe('#1888c8');
    expect(c.design.supportHex).toBe('#dce4ec');
    expect(c.design.trainHex).toBe('#abcdef');
    expect(c.design.hasTunnel).toBe(false);
    expect(c.design.gridCode).toBeUndefined();
  });

  it('a newer library is not overwritten', () => {
    const s = new FakeStorage();
    const newer = JSON.stringify({ format: 'isometropolis-coasters', version: 2, coasters: [{ id: 'z' }] });
    s.data.set(COASTER_LIBRARY_KEY, newer);
    const lib = open(s);
    expect(lib.readOnlyReason).toMatch(/newer version/);
    expect(lib.add(design)).toEqual({ ok: false, message: lib.readOnlyReason });
    expect(lib.rename('z', 'x')).toBe(false);
    expect(lib.remove('z')).toBe(false);
    expect(s.data.get(COASTER_LIBRARY_KEY)).toBe(newer);
  });

  it('a damaged library is copied aside before anything is written over it', () => {
    const s = new FakeStorage();
    s.data.set(COASTER_LIBRARY_KEY, '{"format":"isometropolis-coast');
    const lib = open(s);
    expect(lib.add(design).ok).toBe(true);
    expect(s.data.get(`${COASTER_LIBRARY_KEY}.unreadable`)).toBe('{"format":"isometropolis-coast');
    expect(open(s).list()).toHaveLength(1);
  });

  it('says when a damaged list was set aside, and keeps a copy of each one', () => {
    const s = new FakeStorage();
    for (const [i, damaged] of ['{"first', '{"second', '{"third'].entries()) {
      s.data.set(COASTER_LIBRARY_KEY, damaged);
      const lib = open(s);
      expect(lib.readOnlyReason, damaged).toBe('');
      expect(lib.loadNotice, damaged).toMatch(/could not be read/);
      expect(lib.add(design).ok, damaged).toBe(true);
      expect(s.data.get(`${COASTER_LIBRARY_KEY}.unreadable${i ? `-${i + 1}` : ''}`)).toBe(damaged);
    }
    expect(open(s).loadNotice).toBe('');
  });

  it('leaves a damaged list alone once every spare copy is taken', () => {
    const s = new FakeStorage();
    for (let n = 1; n <= 5; n++) {
      s.data.set(COASTER_LIBRARY_KEY, `{"damaged ${n}`);
      expect(open(s).readOnlyReason, `${n}`).toBe('');
    }
    s.data.set(COASTER_LIBRARY_KEY, '{"one too many');
    const lib = open(s);
    expect(lib.readOnlyReason).toMatch(/could not be copied aside/);
    expect(lib.add(design).ok).toBe(false);
    expect(s.data.get(COASTER_LIBRARY_KEY)).toBe('{"one too many');
  });

  it('unreadable entries survive a save', () => {
    const s = new FakeStorage();
    const junk = [null, 'hello', { id: 'later', design: { preset: 'a_layout_from_the_future' } }];
    s.data.set(COASTER_LIBRARY_KEY, JSON.stringify({ format: 'isometropolis-coasters', version: 1, coasters: junk }));
    const lib = new CoasterLibrary(s);
    expect(lib.load()).toBe(3);
    lib.add(design);
    const [mine] = lib.list();
    lib.rename(mine.id, 'Renamed');
    expect(stored(s).coasters.slice(1)).toEqual(junk);
    lib.remove(mine.id);
    expect(stored(s).coasters).toEqual(junk);
  });

  it('the 31st save is refused', () => {
    const lib = open(new FakeStorage());
    for (let i = 0; i < MAX_SAVED_COASTERS; i++) expect(lib.add({ ...design, name: `Ride ${i}` }).ok, `${i}`).toBe(true);
    const res = lib.add({ ...design, name: 'One too many' });
    expect(res.ok).toBe(false);
    expect(res.message).toContain('Delete one');
    expect(lib.list()).toHaveLength(30);
  });
});
