import { describe, expect, it, vi } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import type { AerialTransitLine, Coord } from '../types.ts';
import { ModalsController } from '../ui/modals.ts';

function flatWorld(): WorldState {
  const w = new WorldState();
  w.infiniteMana = false;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.gold = civ.wood = civ.stone = 5000;
  for (let y = 18; y < 48; y++) {
    for (let x = 18; x < 48; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.resourceNode = 'none';
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = undefined;
    }
  }
  return w;
}

function buildLine(w: WorldState, from: Coord, to: Coord): AerialTransitLine {
  const before = w.aerialLines.length;
  const out = w.applyToolToTiles('civ_gondola_line', w.computeDragTiles('civ_gondola_line', from, to));
  expect(out.reason ?? '').toBe('');
  expect(w.aerialLines).toHaveLength(before + 1);
  return w.aerialLines[w.aerialLines.length - 1];
}

const A: Coord = { x: 22, y: 28 };
const HUB: Coord = { x: 36, y: 28 };
const B: Coord = { x: 36, y: 40 };
const structureAt = (w: WorldState, c: Coord) => w.tiles[c.y][c.x].structure;
const gold = (w: WorldState) => w.getChosenCiv().gold;
const lineNow = (w: WorldState, id: string) => w.aerialLines.find((l) => l.id === id)!;

/** Gold charged by setting the cabin count. */
function setCabins(w: WorldState, id: string, cabins: number): number {
  const before = gold(w);
  expect(w.updateAerialLine(id, { cabins })).toBe(true);
  expect(lineNow(w, id).cabins).toBe(cabins);
  return before - gold(w);
}

describe('removing an aerial line', () => {
  it('keeps the stations unless asked to remove them', () => {
    const w = flatWorld();
    const line = buildLine(w, A, HUB);
    expect(w.deleteAerialLine(line.id)).toBe(true);
    expect(w.aerialLines).toHaveLength(0);
    expect(structureAt(w, A)).toBe('gondola_station');
    expect(structureAt(w, HUB)).toBe('gondola_station');
    expect(w.deleteAerialLine(line.id)).toBe(false);
  });

  it('undo brings a removed line back', () => {
    const w = flatWorld();
    const line = buildLine(w, A, HUB);
    for (const removeStations of [false, true]) {
      const goldBefore = gold(w);
      expect(w.deleteAerialLine(line.id, { removeStations })).toBe(true);
      expect(w.peekUndoLabel()).toBe(`Remove ${line.name}`);
      expect(w.undo()).toBeTruthy();
      expect(w.aerialLines.map((l) => l.id)).toEqual([line.id]);
      expect(structureAt(w, A)).toBe('gondola_station');
      expect(structureAt(w, HUB)).toBe('gondola_station');
      expect(gold(w)).toBe(goldBefore);
    }
    // One step each way: redo takes the line and its stations out again
    expect(w.redo()).toBeTruthy();
    expect(w.aerialLines).toHaveLength(0);
    expect(structureAt(w, A)).toBe('none');
  });

  it('removing stations spares ones another line uses', () => {
    const w = flatWorld();
    const first = buildLine(w, A, HUB);
    const second = buildLine(w, B, HUB);
    expect(w.deleteAerialLine(first.id, { removeStations: true })).toBe(true);
    expect(w.aerialLines.map((l) => l.id)).toEqual([second.id]);
    expect(structureAt(w, A)).toBe('none');
    expect(structureAt(w, HUB)).toBe('gondola_station');
    expect(structureAt(w, B)).toBe('gondola_station');
  });
});

describe('aerial cabin charges', () => {
  it('taking cabins off and putting them back is free', () => {
    const w = flatWorld();
    const line = buildLine(w, A, HUB);
    const start = line.cabins;
    expect(setCabins(w, line.id, start - 2)).toBe(0);
    expect(setCabins(w, line.id, start)).toBe(0);
    expect(w.aerialCabinCost(lineNow(w, line.id), start)).toBe(0);
  });

  it('buying above the old peak charges only the extra', () => {
    const w = flatWorld();
    const line = buildLine(w, A, HUB);
    const start = line.cabins;
    expect(setCabins(w, line.id, start + 2)).toBe(24);
    expect(setCabins(w, line.id, start - 2)).toBe(0);
    expect(w.aerialCabinCost(lineNow(w, line.id), start + 4)).toBe(24);
    expect(setCabins(w, line.id, start + 4)).toBe(24);
  });

  it('refuses when the city cannot pay for the extra, and changes nothing', () => {
    const w = flatWorld();
    const line = buildLine(w, A, HUB);
    const start = line.cabins;
    w.getChosenCiv().gold = 10;
    expect(w.updateAerialLine(line.id, { cabins: start + 2 })).toBe(false);
    expect(lineNow(w, line.id).cabins).toBe(start);
    expect(gold(w)).toBe(10);
    expect(w.chronicle[0].text).toContain('Need 24🪙');
  });

  it('an old save loads and charges as before', () => {
    const w = flatWorld();
    const line = buildLine(w, A, HUB);
    const data = JSON.parse(w.serialize());
    for (const l of data.aerialLines) delete l.paidCabins;
    const loaded = WorldState.deserialize(JSON.stringify(data));
    const old = lineNow(loaded, line.id);
    expect('paidCabins' in old).toBe(false);
    loaded.getChosenCiv().gold = 500;
    expect(setCabins(loaded, line.id, old.cabins + 2)).toBe(24);
  });

  it('paidCabins survives save and load', () => {
    const w = flatWorld();
    const line = buildLine(w, A, HUB);
    const start = line.cabins;
    setCabins(w, line.id, start + 2);
    setCabins(w, line.id, start - 2);

    const fromSave = WorldState.deserialize(w.serialize());
    const fromSnapshot = new WorldState();
    fromSnapshot.restoreFromSnapshot(JSON.parse(JSON.stringify(w.toSnapshot())));
    for (const loaded of [fromSave, fromSnapshot]) {
      expect(lineNow(loaded, line.id).paidCabins).toBe(start + 2);
      expect(setCabins(loaded, line.id, start + 2)).toBe(0);
    }

    // A damaged value is dropped rather than trusted
    const data = JSON.parse(w.serialize());
    data.aerialLines[0].paidCabins = 'lots';
    expect(lineNow(WorldState.deserialize(JSON.stringify(data)), line.id).paidCabins).toBeUndefined();
  });
});

describe('undo and redo leave what City Hall changed alone', () => {
  // City Hall changes are not undo steps, so an older or newer step must not write an old copy of the line over them.
  function shop(w: WorldState, id: string): { cabins: number } {
    const start = lineNow(w, id).cabins;
    expect(setCabins(w, id, start + 4)).toBe(48);
    expect(w.updateAerialLine(id, { name: 'Sky Ride', fareTier: 'premium' })).toBe(true);
    return { cabins: start + 4 };
  }
  function expectKept(w: WorldState, id: string, cabins: number): void {
    const line = lineNow(w, id);
    expect({ cabins: line.cabins, paid: line.paidCabins, name: line.name, fare: line.fareTier }).toEqual({
      cabins,
      paid: cabins,
      name: 'Sky Ride',
      fare: 'premium',
    });
  }

  it('undoing an unrelated map edit keeps bought cabins, the name and the fare', () => {
    const w = flatWorld();
    const line = buildLine(w, A, HUB);
    expect(w.applyToolToTiles('civ_museum', [{ x: A.x, y: A.y + 2 }]).appliedCount).toBeGreaterThan(0);
    // A powered, finished line beside a finished museum, so the line has a scenic score to lose.
    w.tiles[A.y - 2][A.x].structure = 'power_plant';
    w.tiles[HUB.y - 2][HUB.x].structure = 'power_plant';
    for (const row of w.tiles) for (const t of row) if (t.structure !== 'none') t.buildProgress = 100;
    evaluateCitySystems(w);
    expect(lineNow(w, line.id).destinationScore).toBeGreaterThan(0);
    // Demolishing it changes the line's scenic score, so this undo step holds a copy of the line.
    expect(w.applyToolToTiles('smite_clear', [{ x: A.x, y: A.y + 2 }]).appliedCount).toBeGreaterThan(0);
    const { cabins } = shop(w, line.id);
    expect(w.undo().restored).toBe(true);
    expect(structureAt(w, { x: A.x, y: A.y + 2 })).toBe('museum');
    expectKept(w, line.id, cabins);
  });

  it('undoing and redoing the build of the line keeps them', () => {
    const w = flatWorld();
    const line = buildLine(w, A, HUB);
    const { cabins } = shop(w, line.id);
    expect(w.undo().restored).toBe(true);
    expect(w.aerialLines).toHaveLength(0);
    expect(w.redo().restored).toBe(true);
    expectKept(w, line.id, cabins);
  });

  it('redoing and undoing a removal keeps what was bought between them', () => {
    const w = flatWorld();
    const line = buildLine(w, A, HUB);
    expect(w.deleteAerialLine(line.id)).toBe(true);
    expect(w.undo().restored).toBe(true);
    const { cabins } = shop(w, line.id);
    expect(w.redo().restored).toBe(true);
    expect(w.aerialLines).toHaveLength(0);
    expect(w.undo().restored).toBe(true);
    expectKept(w, line.id, cabins);
  });
});

describe('aerial and transit line edits during a world tick', () => {
  it('finish the tick first', () => {
    const w = flatWorld();
    const line = buildLine(w, A, HUB);
    const edits: [string, () => unknown][] = [
      ['updateAerialLine', () => w.updateAerialLine(line.id, { fareTier: 'free' })],
      ['updateTransitLine', () => w.updateTransitLine('none', {})],
      ['cycleTransitLineSchedule', () => w.cycleTransitLineSchedule('none')],
      ['deleteTransitLine', () => w.deleteTransitLine('none')],
      ['deleteAerialLine', () => w.deleteAerialLine(line.id)],
    ];
    for (const [name, edit] of edits) {
      w.stepWorldTickSlice();
      expect(w.worldTickInProgress, name).toBe(true);
      edit();
      expect(w.worldTickInProgress, name).toBe(false);
    }
  });
});

class FakeEl {
  innerHTML = '';
  textContent = '';
  value = '';
  className = '';
  checked = false;
  disabled = false;
  hidden = false;
  open = false;
  dataset: Record<string, string> = {};
  style = { setProperty: () => {} } as Record<string, unknown>;
  classList = { contains: () => false, toggle: () => {}, add: () => {}, remove: () => {} };
  listeners: Record<string, ((e: unknown) => void)[]> = {};
  addEventListener(type: string, fn: (e: unknown) => void): void {
    (this.listeners[type] ??= []).push(fn);
  }
  setAttribute(): void {}
  getAttribute(): null {
    return null;
  }
  removeAttribute(): void {}
  appendChild<T>(child: T): T {
    return child;
  }
  insertBefore<T>(child: T): T {
    return child;
  }
  querySelector(): null {
    return null;
  }
  querySelectorAll(): never[] {
    return [];
  }
  closest(): null {
    return null;
  }
  showModal(): void {
    this.open = true;
  }
  close(): void {
    this.open = false;
  }
}

describe('City Hall aerial controls', () => {
  function withCityHall(
    w: WorldState,
    run: (ui: { html: () => string; press: (op: string, lineId: string) => void; said: string[] }) => void
  ): void {
    const els = new Map<string, FakeEl>();
    const get = (id: string) => els.get(id) ?? els.set(id, new FakeEl()).get(id)!;
    vi.stubGlobal('document', {
      getElementById: get,
      createElement: () => new FakeEl(),
      querySelector: () => null,
      querySelectorAll: () => [],
    });
    try {
      const said: string[] = [];
      const modals = new ModalsController({
        getState: () => w,
        replaceState: () => {},
        focusTile: () => {},
        onStateMutated: (msg) => said.push(msg ?? ''),
        saveToLocalStorage: () => true,
        loadFromLocalStorage: () => true,
      });
      modals.renderCityHall();
      const body = get('city-transit-manager-body');
      run({
        said,
        html: () => body.innerHTML,
        press: (op, lineId) => {
          const target = {
            closest: (sel: string) => (sel.includes('data-aerial-op') ? { dataset: { aerialOp: op, lineId } } : null),
          };
          for (const fn of body.listeners.click ?? []) fn({ target });
        },
      });
    } finally {
      vi.unstubAllGlobals();
    }
  }

  it('the remove button asks first, and Cancel keeps the line', () => {
    const w = flatWorld();
    const line = buildLine(w, A, HUB);
    withCityHall(w, ({ html, press }) => {
      expect(html()).not.toContain('data-aerial-op="delete-keep"');
      press('delete', line.id);
      expect(w.aerialLines).toHaveLength(1);
      expect(html()).toContain('data-aerial-op="delete-keep"');
      expect(html()).toContain('data-aerial-op="delete-all"');
      expect(html()).toContain('No money is refunded');
      press('delete-cancel', line.id);
      expect(w.aerialLines).toHaveLength(1);
      expect(html()).not.toContain('data-aerial-op="delete-keep"');
    });
  });

  it('Keep stations and Remove stations too do what they say', () => {
    for (const [op, station, words] of [
      ['delete-keep', 'gondola_station', 'stations kept'],
      ['delete-all', 'none', 'and its stations'],
    ] as const) {
      const w = flatWorld();
      const line = buildLine(w, A, HUB);
      withCityHall(w, ({ press, said }) => {
        press('delete', line.id);
        press(op, line.id);
        expect(w.aerialLines).toHaveLength(0);
        expect(structureAt(w, A)).toBe(station);
        expect(said[0]).toContain(words);
        expect(said[0]).toContain('Undo');
      });
    }
  });

  it('says a shared station stayed', () => {
    const w = flatWorld();
    const first = buildLine(w, A, HUB);
    buildLine(w, B, HUB);
    withCityHall(w, ({ press, said }) => {
      press('delete', first.id);
      press('delete-all', first.id);
      expect(said[0]).toContain('kept a station another line uses');
    });
  });

  it('offers paid-for cabins back for free, even to an empty treasury', () => {
    const w = flatWorld();
    const line = buildLine(w, A, HUB);
    w.updateAerialLine(line.id, { cabins: line.cabins - 2 });
    w.getChosenCiv().gold = 0;
    withCityHall(w, ({ html }) => {
      const button = /<button[^>]*data-aerial-op="cabins-up"[^>]*>/.exec(html())![0];
      expect(button).not.toContain('disabled');
      expect(button).toContain('already paid for');
    });
  });
});
