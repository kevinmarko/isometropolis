import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { buildTintGeometry } from '../render3d/overlays3d.ts';
import {
  buildRentContext,
  tileCoverageGapScore,
  tileRentScore,
  tileResourceTint,
} from '../sim/heatmapMetrics.ts';
import {
  MAX_WATCH_CARDS,
  addWatchPin,
  classifyWatchTarget,
  evaluateWatchCard,
  parseWatchPins,
  pushSparkSample,
  removeWatchPin,
  serializeWatchPins,
} from '../sim/watchCards.ts';
import { WatchCardsHud } from '../ui/watchCardsHud.ts';

const { readFileSync } = (await import('node:fs' as string)) as { readFileSync(path: URL, encoding: string): string };

describe('Unified 3D Heatmap Lens Metrics & Geometry', () => {
  it('scores rent pressure, coverage gaps, and discrete resources including fish shoals', () => {
    const world = new WorldState('living_pantheon', 21);
    const civId = world.chosenCivId;
    const land = world.tiles[20][20];
    land.terrain = 'grass';
    land.elevation = 1;
    land.ownerCivId = civId;
    land.structure = 'house';
    land.zone = 'residential';
    land.buildProgress = 100;
    land.landValue = 90;
    land.missingUtility = 'power';

    const loft = world.tiles[20][21];
    loft.terrain = 'grass';
    loft.elevation = 1;
    loft.ownerCivId = civId;
    loft.structure = 'loft_apartments';
    loft.zone = 'residential';
    loft.buildProgress = 100;
    loft.landValue = 90;

    const rentCtx = buildRentContext(world);
    const houseRent = tileRentScore(land, rentCtx);
    const loftRent = tileRentScore(loft, rentCtx);
    expect(houseRent).toBeGreaterThan(loftRent);
    expect(tileCoverageGapScore(land, world)).toBeCloseTo(0.95, 2);

    const coal = world.tiles[21][20];
    coal.terrain = 'grass';
    coal.elevation = 1;
    coal.resourceNode = 'coal';
    coal.resourceAmount = 100;
    expect(tileResourceTint(coal)).not.toBeNull();

    const water = world.tiles[22][20];
    water.terrain = 'water';
    water.elevation = 0;
    water.resourceNode = 'fish';
    water.resourceAmount = 80;
    expect(tileResourceTint(water)).not.toBeNull();

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, 1);
    const win = { x0: 18, y0: 18, x1: 24, y1: 24 };
    for (const kind of ['rent', 'coverageGaps', 'resources'] as const) {
      const geo = buildTintGeometry(world.tiles, mesh, kind, win, undefined, null, world);
      expect(geo.tileCount).toBeGreaterThan(0);
      expect(geo.indices.length).toBeGreaterThan(0);
      for (let i = 0; i < geo.positions.length; i++) {
        expect(Number.isFinite(geo.positions[i])).toBe(true);
      }
    }
  });
});

describe('Watch Cards', () => {
  it('classifies and evaluates intersections, mines, and stations and enforces max-6 pin cap', () => {
    const world = new WorldState('living_pantheon', 33);
    const civId = world.chosenCivId;

    // 3-way intersection
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1]] as const) {
      const t = world.tiles[30 + dy][30 + dx];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civId;
      t.structure = 'road';
      t.buildProgress = 100;
      t.trafficLoad = 92;
      t.transitCoverage = 10;
    }
    const intPin = classifyWatchTarget(world, 30, 30)!;
    expect(intPin.kind).toBe('intersection');
    expect(intPin.label).toContain('Intersection');
    const intSnap = evaluateWatchCard(world, intPin);
    expect(intSnap.severity).toBe('crit');
    expect(intSnap.alertText).toContain('bus/tram');

    // Coal mine
    const mine = world.tiles[35][35];
    mine.terrain = 'grass';
    mine.elevation = 1;
    mine.ownerCivId = civId;
    mine.structure = 'coal_mine';
    mine.resourceNode = 'coal';
    mine.resourceAmount = 15;
    mine.buildProgress = 100;
    mine.missingUtility = 'power';
    const minePin = classifyWatchTarget(world, 35, 35)!;
    expect(minePin.kind).toBe('mine');
    const mineSnap = evaluateWatchCard(world, minePin);
    expect(mineSnap.severity).toBe('crit');
    expect(mineSnap.alertText).toContain('power');

    // Pin list cap + persistence round-trip + sparkline trimming
    let pins: ReturnType<typeof parseWatchPins> = [];
    for (let i = 0; i < MAX_WATCH_CARDS + 2; i++) {
      pins = addWatchPin(pins, { id: `tile:${i},0`, x: i, y: 0, kind: 'tile', label: `T${i}` }).pins;
    }
    expect(pins.length).toBe(MAX_WATCH_CARDS);
    expect(pins[0].id).toBe('tile:2,0');
    expect(parseWatchPins(serializeWatchPins(pins))).toEqual(pins);
    expect(removeWatchPin(pins, 'tile:2,0').length).toBe(MAX_WATCH_CARDS - 1);

    const hist = new Map<string, number[]>();
    for (let i = 0; i < 20; i++) pushSparkSample(hist, 'tile:2,0', i, 12);
    expect(hist.get('tile:2,0')!.length).toBe(12);
  });
});

describe('Watch Cards when another city is opened', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** Just enough of a page for the tray to build itself. */
  function fakeDoc(): Document {
    const el = (): Record<string, unknown> => ({
      classList: { toggle: () => false },
      setAttribute: () => {},
      addEventListener: () => {},
      appendChild: () => {},
      querySelector: () => el(),
    });
    return { getElementById: () => null, createElement: () => el(), querySelector: () => null, head: el(), body: el() } as never;
  }

  it("shows the new city's pins, not the old one's, and leaves the old city's saved pins alone", () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
    const keyA = 'isometropolis_watch_cards_v1_111';
    const pinsA = serializeWatchPins([{ id: 'tile:5,5', x: 5, y: 5, kind: 'tile', label: 'Fire Station' }]);
    store.set(keyA, pinsA);
    const world = new WorldState('living_pantheon', 33);
    const cards = new WatchCardsHud({ getState: () => world, onJump: () => {} }, fakeDoc());

    cards.bindWorld(111);
    expect(cards.getPins().map((p) => p.id)).toEqual(['tile:5,5']);
    cards.bindWorld(222);
    expect(cards.getPins()).toEqual([]);
    expect(cards.isPinned(5, 5)).toBe(false);
    cards.clear(); // a change made in city B is written under city B
    expect(store.get(keyA)).toBe(pinsA);
    cards.bindWorld(111);
    expect(cards.getPins().map((p) => p.id)).toEqual(['tile:5,5']);
  });

  it('main.ts re-reads the pins every time the world is swapped', () => {
    const main = readFileSync(new URL('../main.ts', import.meta.url), 'utf8');
    const body = main.slice(main.indexOf('function resetUiForNewWorld(): void {'), main.indexOf('const modalsDeps'));
    expect(body).toContain('watchCardsHud.bindWorld(state.worldSeed)');
  });
});
