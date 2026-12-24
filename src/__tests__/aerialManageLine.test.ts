/**
 * AER4: a gondola or funicular station offers "Manage line", which opens City Hall's Transit tab at that line's card.
 * No DOM library here, so the HUD and City Hall are driven with small hand-made elements.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aerialLinesAtStation } from '../sim/aerialTransit.ts';
import { WorldState } from '../sim/engine.ts';
import type { AerialTransitLine, Tile } from '../types.ts';
import { HudView } from '../ui/hud.ts';
import { ModalsController } from '../ui/modals.ts';

const line = (id: string, from: [number, number], to: [number, number], extra: Partial<AerialTransitLine> = {}): AerialTransitLine => ({
  id,
  ownerCivId: 1,
  kind: 'gondola',
  name: `Line ${id}`,
  from: { x: from[0], y: from[1] },
  to: { x: to[0], y: to[1] },
  pylons: [],
  cabins: 4,
  ...extra,
});

/** An element that holds what is written to it and swallows every method. */
function stubEl(): Record<string, unknown> {
  const store: Record<string, unknown> = {
    textContent: '',
    innerHTML: '',
    value: '',
    open: false,
    dataset: {},
    style: { setProperty: () => {}, removeProperty: () => {} },
  };
  const noop = (): undefined => undefined;
  return new Proxy(store, {
    get(t, p: string) {
      if (p in t) return t[p];
      if (p === 'classList') return { add: noop, remove: noop, toggle: noop, contains: () => false };
      if (p === 'querySelectorAll') return () => [];
      if (p === 'querySelector' || p === 'closest' || p === 'getAttribute') return () => null;
      return noop;
    },
  });
}

function stubDocument(): Map<string, Record<string, unknown>> {
  const els = new Map<string, Record<string, unknown>>();
  const get = (id: string) => els.get(id) ?? els.set(id, stubEl()).get(id)!;
  vi.stubGlobal('document', {
    getElementById: get,
    createElement: () => stubEl(),
    querySelector: () => null,
    querySelectorAll: () => [],
  });
  return els;
}

afterEach(() => vi.unstubAllGlobals());

describe('lines at a station', () => {
  it('a station lists the lines that end there', () => {
    const lines = [line('a', [10, 10], [20, 10]), line('b', [30, 30], [10, 10]), line('c', [20, 10], [40, 10])];
    const ids = (x: number, y: number) => aerialLinesAtStation(lines, { x, y }).map((l) => l.id);
    expect(ids(10, 10)).toEqual(['a', 'b']);
    expect(ids(40, 10)).toEqual(['c']);
    // Passing over a tile is not ending there
    expect(ids(15, 10)).toEqual([]);
  });
});

function stationWorld(): { w: WorldState; station: Tile } {
  const w = new WorldState('living_pantheon', 2026, false, { rivals: false });
  const me = w.getChosenCiv();
  const station = w.tiles[50][50];
  Object.assign(station, {
    terrain: 'grass',
    elevation: 1,
    ownerCivId: me.id,
    structure: 'gondola_station',
    buildProgress: 100,
    hp: 100,
    maxHp: 100,
    multiTileOrigin: null,
    multiTileSize: null,
    roadConnected: true,
    powered: true,
  });
  return { w, station };
}

function inspect(w: WorldState, t: Tile): string {
  const els = stubDocument();
  new HudView().updateInspector(t, w, false);
  return String(els.get('tile-inspector')?.innerHTML);
}

const manageButtons = (html: string): { id: string; label: string }[] =>
  [...html.matchAll(/data-inspector-action="manage-aerial-line" data-line-id="([^"]*)"[^>]*>([^<]*)</g)].map((m) => ({
    id: m[1],
    label: m[2],
  }));

describe('the station inspector', () => {
  it('offers "Manage line" for the line that ends here', () => {
    const { w, station } = stationWorld();
    expect(manageButtons(inspect(w, station))).toEqual([]);
    w.aerialLines = [line('a', [50, 50], [60, 50], { ownerCivId: w.chosenCivId })];
    expect(manageButtons(inspect(w, station))).toEqual([{ id: 'a', label: '🚡 Manage line' }]);
  });

  it('names each line when several end here, and leaves out other cities', () => {
    const { w, station } = stationWorld();
    w.aerialLines = [
      line('a', [50, 50], [60, 50], { ownerCivId: w.chosenCivId, name: 'Sky "Ride"' }),
      line('b', [50, 60], [50, 50], { ownerCivId: w.chosenCivId }),
      line('z', [50, 50], [40, 50], { ownerCivId: w.chosenCivId + 1 }),
    ];
    expect(manageButtons(inspect(w, station))).toEqual([
      { id: 'a', label: '🚡 Manage Sky &quot;Ride&quot;' },
      { id: 'b', label: '🚡 Manage Line b' },
    ]);
  });
});

describe('City Hall from a station', () => {
  function cityHall(w: WorldState) {
    const els = stubDocument();
    const modals = new ModalsController({
      getState: () => w,
      replaceState: () => {},
      focusTile: () => {},
      onStateMutated: () => {},
      saveToLocalStorage: () => true,
      loadFromLocalStorage: () => true,
    });
    const body = document.getElementById('city-transit-manager-body') as unknown as Record<string, unknown>;
    const done: string[] = [];
    body.querySelector = (sel: string) =>
      sel.startsWith('[data-aerial-card=')
        ? { scrollIntoView: () => done.push(`scroll ${sel}`), focus: () => done.push(`focus ${sel}`) }
        : null;
    return { modals, els, done, html: () => String(body.innerHTML) };
  }

  it('opens on the Transit tab at that line', () => {
    const { w } = stationWorld();
    w.aerialLines = [line('a', [50, 50], [60, 50], { ownerCivId: w.chosenCivId })];
    const ui = cityHall(w);
    ui.modals.openAerialLine('a');
    expect((ui.modals as unknown as { cityTab: string }).cityTab).toBe('transit');
    expect(ui.html()).toContain('data-aerial-card="a"');
    expect(ui.done).toEqual(['scroll [data-aerial-card="a"]', 'focus [data-aerial-card="a"]']);
  });

  it('does not say there are no transit lines above the aerial ones', () => {
    const { w } = stationWorld();
    const ui = cityHall(w);
    ui.modals.renderCityHall();
    expect(ui.html()).toContain('No active transit lines for this realm yet.');
    w.aerialLines = [line('a', [50, 50], [60, 50], { ownerCivId: w.chosenCivId })];
    ui.modals.renderCityHall();
    expect(ui.html()).not.toContain('No active transit lines');
    expect(ui.html()).toContain('No bus, tram, rail or ferry lines yet. Your aerial lines are below.');
  });
});
