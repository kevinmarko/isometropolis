/**
 * The blueprint library (BP2) never deletes what it cannot read: a list from a newer version, damaged or newer entries,
 * entries past the 60 limit, or a list it cannot make sense of at all. No DOM library here, so the panel is driven with
 * a small hand-made dialog stub.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BlueprintLibrary,
  BlueprintPanel,
  LIBRARY_FORMAT,
  LIBRARY_STORAGE_KEY,
  MAX_IMPORT_CHARS,
  MAX_LIBRARY_SIZE,
  parseLibraryJson,
  type StorageLike,
} from '../ui/blueprintPanel.ts';
import { BLUEPRINT_VERSION, parseBlueprint, type Blueprint } from '../sim/blueprints.ts';

function fakeStorage(initial?: string): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(LIBRARY_STORAGE_KEY, initial);
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

const sample = (id: string, name = id): Blueprint => ({
  version: BLUEPRINT_VERSION,
  id,
  name,
  width: 2,
  height: 1,
  cells: [{ dx: 0, dy: 0, pipe: true }],
});

/** An entry only a newer game understands. */
const fromTheFuture = { version: BLUEPRINT_VERSION + 1, id: 'bp-future', name: 'Sky garden', layers: [1, 2, 3] };

const file = (blueprints: unknown[], version = 1): string =>
  JSON.stringify({ format: LIBRARY_FORMAT, version, blueprints });

const stored = (s: { data: Map<string, string> }): unknown[] =>
  (JSON.parse(s.data.get(LIBRARY_STORAGE_KEY)!) as { blueprints: unknown[] }).blueprints;

function loaded(store: StorageLike): BlueprintLibrary {
  const lib = new BlueprintLibrary(store);
  lib.load();
  return lib;
}

describe('an imported blueprint only names things this game has', () => {
  // Every plain object answers `'constructor' in it`, so a name has to be one of the game's own.
  const inherited = ['constructor', 'toString', 'hasOwnProperty', '__proto__'];
  const cells: Record<string, (name: string) => object> = {
    'road style': (name) => ({ road: { style: name, level: 1 } }),
    bridge: (name) => ({ road: { style: 'street', level: 1, bridgeKind: name } }),
    building: (name) => ({ building: { id: name, w: 1, h: 1 } }),
    'park style': (name) => ({ building: { id: 'park', w: 1, h: 1, parkStyle: name } }),
    'casino design': (name) => ({ building: { id: 'neon_casino', w: 3, h: 3, casinoTheme: name } }),
  };

  /** A name the game does have, for each, so a refusal is about the name and nothing else. */
  const real: Record<string, string> = {
    'road style': 'street',
    bridge: 'drawbridge',
    building: 'library',
    'park style': 'classic',
    'casino design': 'paris',
  };
  const parse = (what: string, name: string) =>
    parseBlueprint({ ...sample('bp-odd'), width: 3, height: 3, cells: [{ dx: 0, dy: 0, ...cells[what](name) }] });

  it.each(Object.keys(cells))('refuses an inherited word as a %s', (what) => {
    expect(parse(what, real[what]).error).toBeUndefined();
    for (const name of inherited) expect({ name, ok: parse(what, name).ok }).toEqual({ name, ok: false });
  });
});

describe('blueprint library keeps what it cannot read', () => {
  it('a newer library is left untouched', () => {
    const original = file([sample('bp-a'), sample('bp-b')], 2);
    const store = fakeStorage(original);
    const lib = loaded(store);
    expect(lib.readOnlyReason).toMatch(/newer version/i);

    // The player can still make and use blueprints now; they just are not written over the newer list.
    const added = lib.add(sample('bp-new'));
    expect(added).not.toBeNull();
    expect(lib.save()).toBe(false);
    expect(lib.lastSaveError).toBe(lib.readOnlyReason);
    lib.rename(added!.id, 'Renamed');
    lib.remove(added!.id);
    lib.importJson(file([sample('bp-imported')]));
    expect(store.data.get(LIBRARY_STORAGE_KEY)).toBe(original);
  });

  it('an unreadable blueprint survives renaming and deleting others', () => {
    const store = fakeStorage(file([sample('bp-a'), fromTheFuture, sample('bp-b')]));
    const lib = loaded(store);
    expect(lib.readOnlyReason).toBe('');
    expect(lib.size).toBe(2);

    expect(lib.rename('bp-a', 'Harbour')).toBe(true);
    expect(stored(store)).toContainEqual(fromTheFuture);
    expect(lib.remove('bp-b')).toBe(true);
    lib.add(sample('bp-c'));

    const again = loaded(store);
    expect(again.list().map((b) => b.name)).toEqual(['Harbour', 'bp-c']);
    expect(again.unreadableCount).toBe(1);
    expect(stored(store)).toContainEqual(fromTheFuture);
    // "Export all" is the player's backup, so it carries the entry too.
    expect(again.exportJson()).toContain('Sky garden');
    expect(again.exportJson(['bp-a'])).not.toContain('Sky garden');
  });

  it('a new blueprint never takes the id of one that cannot be read', () => {
    const store = fakeStorage(file([fromTheFuture]));
    const lib = loaded(store);
    expect(lib.add(sample('bp-future'))!.id).not.toBe('bp-future');
  });

  it('the dropped count is reported', () => {
    const store = fakeStorage(file([sample('bp-a'), fromTheFuture, { junk: true }]));
    const lib = new BlueprintLibrary(store);
    expect(lib.load()).toBe(2);
    expect(lib.unreadableCount).toBe(2);
  });

  it('entries past the limit are written back', () => {
    const many = Array.from({ length: MAX_LIBRARY_SIZE + 2 }, (_, i) => sample(`bp-${i}`));
    const store = fakeStorage(file(many));
    const lib = loaded(store);
    expect(lib.size).toBe(MAX_LIBRARY_SIZE);
    expect(lib.unreadableCount).toBe(2);
    lib.rename('bp-0', 'First');
    expect(stored(store)).toHaveLength(MAX_LIBRARY_SIZE + 2);
    expect(stored(store)).toContainEqual(many[MAX_LIBRARY_SIZE + 1]);
  });

  it('a saved list longer than the import limit still loads', () => {
    const lib = loaded(fakeStorage());
    lib.add(sample('bp-a'));
    // Padding stands in for the size: JSON ignores the space.
    const again = loaded(fakeStorage(lib.exportJson() + ' '.repeat(MAX_IMPORT_CHARS)));
    expect(again.size).toBe(1);
    expect(again.readOnlyReason).toBe('');
  });

  it('what Export writes for a library of large blueprints can be imported again', () => {
    const big = (id: string): Blueprint => ({
      ...sample(id),
      width: 64,
      height: 64,
      cells: Array.from({ length: 64 * 64 }, (_, i) => ({ dx: i % 64, dy: Math.floor(i / 64), pipe: true })),
    });
    const lib = loaded(fakeStorage());
    // Each one a tile different, or the importer would take them for copies of one another
    for (let i = 0; i < 20; i++) lib.add({ ...big(`bp-${i}`), cells: big(`bp-${i}`).cells.filter((_, n) => n !== i) });
    const text = lib.exportJson();
    expect(text.length).toBeGreaterThan(2_000_000);
    const other = loaded(fakeStorage());
    other.importJson(text);
    expect(other.size).toBe(20);
  });

  it('a second damaged list is set aside too, and saving keeps working', () => {
    const store = fakeStorage('{{{{ first');
    loaded(store).add(sample('bp-a'));
    store.data.set(LIBRARY_STORAGE_KEY, '{{{{ second');
    const lib = loaded(store);
    lib.add(sample('bp-b'));
    expect(lib.readOnlyReason).toBe('');
    expect([...store.data.values()]).toEqual(expect.arrayContaining(['{{{{ first', '{{{{ second']));
    expect(stored(store)).toHaveLength(1);
  });

  it('a saved list that makes no sense is set aside, not overwritten', () => {
    const store = fakeStorage('{{{{ half a file');
    const lib = loaded(store);
    lib.add(sample('bp-a'));
    expect([...store.data.values()]).toContain('{{{{ half a file');
    expect(stored(store)).toHaveLength(1);
    expect(lib.loadNotice).toMatch(/set aside/i);
  });

  it('a damaged list that cannot be set aside is left alone', () => {
    const data = new Map<string, string>([[LIBRARY_STORAGE_KEY, '{{{{']]);
    const store: StorageLike = {
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => {
        if (k !== LIBRARY_STORAGE_KEY) throw new Error('quota');
        data.set(k, v);
      },
      removeItem: (k) => void data.delete(k),
    };
    const lib = loaded(store);
    lib.add(sample('bp-a'));
    expect(lib.readOnlyReason).not.toBe('');
    expect(data.get(LIBRARY_STORAGE_KEY)).toBe('{{{{');
  });

  it('storage that cannot be read is not written over', () => {
    let writes = 0;
    const lib = loaded({
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => void writes++,
      removeItem: () => {},
    });
    lib.add(sample('bp-a'));
    expect(lib.readOnlyReason).not.toBe('');
    expect(writes).toBe(0);
  });

  it('an emptied library is just empty', () => {
    const store = fakeStorage(file([]));
    const lib = loaded(store);
    expect(lib.readOnlyReason).toBe('');
    expect(lib.loadNotice).toBe('');
    expect(lib.add(sample('bp-a'))).not.toBeNull();
    expect(store.data.size).toBe(1);
    expect(stored(store)).toHaveLength(1);
  });

  it('parsing says whether the whole file is newer and keeps what it could not read', () => {
    expect(parseLibraryJson(file([sample('bp-a')], 2))).toMatchObject({ newerVersion: true, blueprints: [] });
    const mixed = parseLibraryJson(file([sample('bp-a'), fromTheFuture]));
    expect(mixed.newerVersion).toBe(false);
    expect(mixed.unreadable).toEqual([fromTheFuture]);
  });
});

describe('the Blueprints panel says what it kept', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Just enough of a <dialog> for the panel to draw into. */
  function stubDom(): { html: () => string } {
    const dlg = {
      open: false,
      innerHTML: '',
      setAttribute() {},
      getAttribute: () => null,
      addEventListener() {},
      querySelector: () => null,
      showModal() {
        this.open = true;
      },
      close() {
        this.open = false;
      },
    };
    vi.stubGlobal('HTMLDialogElement', class {});
    vi.stubGlobal('document', { createElement: () => dlg, body: { appendChild() {}, contains: () => true } });
    return { html: () => dlg.innerHTML };
  }

  function panelFor(lib: BlueprintLibrary): { panel: BlueprintPanel; press: (action: string) => void } {
    const panel = new BlueprintPanel({
      library: lib,
      onStartCapture: () => {},
      onStartStamp: () => {},
      announce: () => {},
    });
    const press = (action: string): void => {
      const target = { closest: () => ({ dataset: { bpAction: action } }) };
      (panel as unknown as { onClick(e: unknown): void }).onClick({ target });
    };
    return { panel, press };
  }

  it('says a newer library is left alone, and does not claim a new blueprint was saved', () => {
    const dom = stubDom();
    const { panel, press } = panelFor(loaded(fakeStorage(file([sample('bp-a')], 2))));
    panel.open();
    expect(dom.html()).toMatch(/made by a newer version/i);
    expect(dom.html()).not.toContain('No blueprints yet');

    panel.showCapture({ ok: true, blueprint: sample('bp-n', 'Corner'), copied: {}, skipped: {}, summary: 'ok' } as never);
    press('save-pending');
    expect(dom.html()).not.toContain('Saved &quot;Corner&quot;.');
    expect(dom.html()).not.toContain('Saved "Corner".');
    expect(dom.html()).toContain('not saved');
  });

  it('says how many saved blueprints it could not show', () => {
    const dom = stubDom();
    const { panel } = panelFor(loaded(fakeStorage(file([sample('bp-a'), fromTheFuture]))));
    panel.open();
    expect(dom.html()).toMatch(/1 saved blueprint cannot be shown/);
    expect(dom.html()).toMatch(/kept/);
  });

  it('a healthy library shows no warning', () => {
    const dom = stubDom();
    const { panel } = panelFor(loaded(fakeStorage(file([sample('bp-a')]))));
    panel.open();
    expect(dom.html()).not.toContain('bp-warning');
  });
});

describe('the same library open in two tabs', () => {
  const names = (s: { data: Map<string, string> }): string[] => stored(s).map((b) => (b as Blueprint).name);

  it('a blueprint saved in one tab is not wiped when the other tab saves its older list', () => {
    const store = fakeStorage(file([sample('bp-a', 'Corner')]));
    const tabA = loaded(store);
    const tabB = loaded(store);
    tabA.add(sample('bp-b', 'Harbour'));
    tabB.add(sample('bp-c', 'Depot'));
    expect(names(store)).toEqual(['Corner', 'Harbour', 'Depot']);
    expect(tabB.list().map((b) => b.name)).toEqual(['Corner', 'Harbour', 'Depot']);

    tabA.rename('bp-a', 'Corner shop');
    expect(names(store)).toEqual(['Corner shop', 'Harbour', 'Depot']);
    tabB.remove('bp-b');
    expect(names(store)).toEqual(['Corner shop', 'Depot']);
  });

  it('blueprints the browser would not store stay in the list while nothing else has saved', () => {
    const store = fakeStorage(file([sample('bp-a', 'Corner')]));
    const lib = loaded(store);
    const setItem = store.setItem;
    store.setItem = () => {
      throw new Error('full');
    };
    lib.add(sample('bp-b', 'Harbour'));
    lib.add(sample('bp-c', 'Depot'));
    expect(lib.list().map((b) => b.name)).toEqual(['Corner', 'Harbour', 'Depot']);
    store.setItem = setItem;
    expect(lib.save()).toBe(true);
    expect(names(store)).toEqual(['Corner', 'Harbour', 'Depot']);
  });
});

