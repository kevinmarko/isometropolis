/**
 * Cemetery, crematorium and shelter upgrades, and the rule that a cemetery with burials cannot be cleared away (which
 * would empty it for free).
 */
import { describe, expect, it } from 'vitest';
import { getMultiTileSize } from '../sim/constants.ts';
import { cemeteryLotCapacity, stepDeathcareTick } from '../sim/deathcare.ts';
import { WorldState } from '../sim/engine.ts';
import { shelterLotCapacity } from '../sim/homelessness.ts';
import { serviceUpgradeCost } from '../sim/serviceCapacity.ts';
import type { Coord, StructureType, Tile, ToolId } from '../types.ts';

let shared: WorldState | undefined;

/** One world, its test ground (30..59) reset to flat empty grass owned by the player. */
function arena(): WorldState {
  const w = (shared ??= new WorldState());
  w.infiniteMana = false;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.population = 400;
  civ.gold = civ.wood = civ.stone = 100_000;
  for (let y = 30; y < 60; y++) {
    for (let x = 30; x < 60; x++) {
      Object.assign(w.tiles[y][x], {
        terrain: 'grass',
        elevation: 1,
        structure: 'none',
        zone: 'none',
        resourceNode: 'none',
        ownerCivId: civ.id,
        buildProgress: 100,
        level: 1,
        roadConnected: false,
        multiTileOrigin: null,
        multiTileSize: null,
        elevatedDeck: undefined,
        historic: undefined,
        waterPipe: false,
        cemeteryUsed: undefined,
        cemeteryTransferring: undefined,
        cemeteryConsecrated: undefined,
      } satisfies Partial<Tile>);
    }
  }
  return w;
}

/** A finished building with its main tile at (ox, oy). Returns its cells, main tile first. */
function place(w: WorldState, structure: StructureType, ox: number, oy: number): Tile[] {
  // Footprints are only reported for a lot with an origin.
  const size = getMultiTileSize({ structure, multiTileOrigin: { x: ox, y: oy } });
  const cells: Tile[] = [];
  for (let dy = 0; dy < size.h; dy++) {
    for (let dx = 0; dx < size.w; dx++) {
      const t = w.tiles[oy + dy][ox + dx];
      t.structure = structure;
      t.ownerCivId = w.chosenCivId;
      t.roadConnected = true;
      t.powered = true;
      t.watered = true;
      if (size.w > 1 || size.h > 1) {
        t.multiTileOrigin = { x: ox, y: oy };
        t.multiTileSize = { ...size };
      }
      cells.push(t);
    }
  }
  return cells;
}

const row = (from: number, to: number, y: number): Coord[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ x: from + i, y }));

describe('cemetery, crematorium and shelter upgrades', () => {
  it('a level-1 cemetery holds 1,200', () => {
    const w = arena();
    const cells = place(w, 'cemetery', 44, 44);
    expect(stepDeathcareTick(w, w.getChosenCiv(), cells, false).cemeteryCapacity).toBe(1200);
  });

  it('level 2 doubles cemetery plots', () => {
    const w = arena();
    const cells = place(w, 'cemetery', 44, 44);
    // Upgrading from any of its cells upgrades the whole lot.
    expect(w.upgradeServiceBuilding(45, 45)).toMatchObject({ ok: true, level: 2 });
    expect(cells.map((c) => c.level)).toEqual(cells.map(() => 2));
    expect(cemeteryLotCapacity(cells[0])).toBe(2400);
  });

  it('level 2 shelter has 120 beds', () => {
    const w = arena();
    const [shelter] = place(w, 'homeless_shelter', 44, 44);
    expect(shelterLotCapacity(shelter)).toBe(60);
    expect(w.upgradeServiceBuilding(44, 44)).toMatchObject({ ok: true, level: 2 });
    expect(shelterLotCapacity(shelter)).toBe(120);
  });

  it('upgrade charges gold and refuses when short', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    const [crem] = place(w, 'crematorium', 44, 44);
    const size = getMultiTileSize(crem);
    const cost = serviceUpgradeCost('crematorium', 1, size.w, size.h);
    civ.gold = cost - 1;
    expect(w.upgradeServiceBuilding(44, 44)).toEqual({ ok: false, reason: `Needs ${cost} gold.` });
    expect(crem.level).toBe(1);
    civ.gold = cost;
    expect(w.upgradeServiceBuilding(44, 44)).toEqual({ ok: true, level: 2, cost });
    expect(civ.gold).toBe(0);
  });

  it('a memorial park cannot be upgraded', () => {
    const w = arena();
    const cells = place(w, 'cemetery', 44, 44);
    for (const c of cells) c.cemeteryConsecrated = true;
    expect(w.upgradeServiceBuilding(44, 44).ok).toBe(false);
  });

  it('level survives save and load', () => {
    const w = arena();
    place(w, 'cemetery', 44, 44);
    w.upgradeServiceBuilding(44, 44);
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.tiles[44][44].level).toBe(2);
    expect(cemeteryLotCapacity(loaded.tiles[44][44])).toBe(2400);
  });
});

describe('a cemetery with burials stays put', () => {
  it('a used cemetery cannot be bulldozed until transferred or consecrated', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    const [main] = place(w, 'cemetery', 44, 44);
    main.cemeteryUsed = 5;
    const click = [{ x: 45, y: 45 }];

    expect(w.previewToolDetails('smite_clear', click).label).toMatch(/holds burials/);
    const refused = w.applyToolToTiles('smite_clear', click);
    expect(refused.appliedCount).toBe(0);
    expect(refused.reason).toMatch(/Transfer them to a Crematorium \(Age III\) first, or consecrate/);
    expect(w.tiles[45][45].structure).toBe('cemetery');

    // Transferred: a crematorium takes the burials, then the empty lot can be cleared.
    const [crem] = place(w, 'crematorium', 50, 44);
    expect(w.toggleCemeteryTransfer(44, 44).ok).toBe(true);
    // There is no real road or grid here, so set the flags the city pass just cleared.
    main.roadConnected = crem.roadConnected = crem.powered = crem.watered = true;
    stepDeathcareTick(w, civ, [main, crem], true);
    expect(main.cemeteryUsed).toBe(0);
    expect(w.applyToolToTiles('smite_clear', click).appliedCount).toBeGreaterThan(0);
    expect(w.tiles[45][45].structure).toBe('none');

    // Consecrated instead: it becomes a memorial park, which is permanent.
    const [park] = place(w, 'cemetery', 36, 36);
    park.cemeteryUsed = cemeteryLotCapacity(park);
    expect(w.consecrateCemeteryMemorial(36, 36).ok).toBe(true);
    expect(w.applyToolToTiles('smite_clear', [{ x: 36, y: 36 }]).reason).toMatch(/Memorial Park is permanent/);
    expect(park.structure).toBe('cemetery');
  });

  it('cannot be built over either', () => {
    const tools: ToolId[] = [
      'zone_res',
      'civ_road',
      'civ_rail',
      'civ_canal',
      'civ_highway_ramp',
      'civ_el_rail',
      'civ_hsr',
      'civ_sunken_highway',
      'civ_roundabout_grand',
      'civ_avenue_tram_corridor',
    ];
    for (const tool of tools) {
      const w = arena();
      w.infiniteMana = true;
      const cells = place(w, 'cemetery', 44, 44);
      cells[0].cemeteryUsed = 5;
      w.applyToolToTiles(tool, row(38, 52, 44));
      expect(cells.map((c) => c.structure), tool).toEqual(cells.map(() => 'cemetery'));
      expect(cells[0].cemeteryUsed, tool).toBe(5);
    }
    // The planned drag the mouse uses for roads and rail goes through its own path.
    for (const tool of ['civ_road', 'civ_rail'] as const) {
      const w = arena();
      w.infiniteMana = true;
      const cells = place(w, 'cemetery', 44, 44);
      cells[0].cemeteryUsed = 5;
      const plan = w.planCorridor({ tool, start: { x: 38, y: 44 }, end: { x: 52, y: 44 } });
      w.applyCorridorPlan(plan, { tool });
      expect(cells.map((c) => c.structure), tool).toEqual(cells.map(() => 'cemetery'));
    }
  });
});
