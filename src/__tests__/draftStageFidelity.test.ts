/**
 * A blueprint staged in the Master Plan is one exact piece: committing it builds what Stamp would build, at the price
 * Stamp would charge. It is removed, undone, saved and loaded as one piece.
 */
import { describe, expect, it, vi } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';
import {
  applyStamp,
  captureBlueprint,
  transformedBlueprint,
  validateStamp,
  type Blueprint,
} from '../sim/blueprints.ts';
import {
  MAX_STAGED_BLOCKS,
  addDraftItem,
  draftStageRefusal,
  evaluateDraftPlan,
  removeDraftAt,
  stageBlueprintIntoDraft,
  undoLastDraftItem,
} from '../sim/draftPlan.ts';
import type { Coord } from '../types.ts';

const AX0 = 30;
const AX1 = 70;

/** A flat, empty, player-owned patch with money to spend, the same every time it is built. */
function arena(): WorldState {
  const w = cachedWorldFromKey('draftStageFidelity:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
  w.infiniteMana = false;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.gold = 100000;
  civ.wood = 100000;
  civ.stone = 100000;
  w.faith = 1000;
  for (let y = AX0; y < AX1; y++) {
    for (let x = AX0; x < AX1; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.moisture = 20;
      t.structure = 'none';
      t.zone = 'none';
      t.zoneDensity = 1;
      t.resourceNode = 'none';
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
      t.roadDir = undefined;
      t.bridgeKind = undefined;
      t.bridgeGroupId = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = undefined;
      t.hasOverpass = undefined;
      t.hasRailCrossing = undefined;
      t.historic = undefined;
    }
  }
  return w;
}

const row = (x0: number, x1: number, y: number): Coord[] => {
  const out: Coord[] = [];
  for (let x = x0; x <= x1; x++) out.push({ x, y });
  return out;
};

/**
 * A block with the things that used to get lost when staged: a widened avenue, a westbound one-way street, a turned
 * building, denser zoning, rail and a water pipe.
 */
function sourceBlock(): Blueprint {
  const w = arena();
  w.activeRoadStyle = 'tree_avenue';
  w.applyToolToTiles('civ_road', row(32, 39, 33));
  w.applyToolToTiles('civ_road', row(32, 39, 33)); // drawn again: widens it
  w.activeRoadStyle = 'one_way';
  w.applyToolToTiles('civ_road', row(32, 39, 35).reverse());
  w.activeZoneDensity = 2;
  w.applyToolToTiles('zone_res', [...row(32, 35, 37), ...row(32, 35, 38)]);
  w.activeDecreeRotation = 1;
  w.applyToolToTiles('civ_library', [{ x: 37, y: 37 }]);
  w.resetActiveDecreeRotation();
  w.applyToolToTiles('civ_rail', row(32, 39, 40));
  w.applyToolToTiles('civ_aqueduct', row(32, 35, 41));
  const res = captureBlueprint(w, { x: 32, y: 33, w: 8, h: 9 }, w.getChosenCiv().id, {
    id: 'bp-fidelity',
    name: 'Fidelity block',
    createdAt: 1,
  });
  expect(res.ok).toBe(true);
  const bp = res.blueprint as Blueprint;
  // The source really holds what the tests are about.
  expect(bp.cells.some((c) => c.road && c.road.level > 2)).toBe(true);
  expect(bp.cells.some((c) => c.road?.style === 'one_way' && c.road.dir === 6)).toBe(true);
  expect(bp.cells.some((c) => c.building?.rot === 1)).toBe(true);
  expect(bp.cells.some((c) => c.zone?.density === 2)).toBe(true);
  return bp;
}

const ORIGIN: Coord = { x: 48, y: 48 };

function region(w: WorldState, size = 20): string {
  const out: unknown[] = [];
  for (let y = ORIGIN.y - 1; y < ORIGIN.y + size; y++) {
    for (let x = ORIGIN.x - 1; x < ORIGIN.x + size; x++) {
      const t = w.tiles[y][x];
      out.push([
        x,
        y,
        t.structure,
        t.roadStyle ?? null,
        t.level,
        t.roadDir ?? null,
        t.buildingRot ?? null,
        t.zone,
        t.zoneDensity,
        t.multiTileOrigin ?? null,
        t.multiTileSize ?? null,
        Boolean(t.waterPipe),
      ]);
    }
  }
  return JSON.stringify(out);
}

const stocks = (w: WorldState) => {
  const c = w.getChosenCiv();
  return { wood: c.wood, stone: c.stone, gold: c.gold };
};

describe('a staged blueprint is one exact piece', () => {
  it('committing a staged blueprint gives the same tiles as stamping it', () => {
    const bp = sourceBlock();
    for (const rot of [0, 1] as const) {
      const shape = transformedBlueprint(bp, { rot, flipX: false, flipY: false, symmetry: null });
      const stamped = arena();
      expect(applyStamp(stamped, shape, ORIGIN, stamped.getChosenCiv().id).ok).toBe(true);
      const planned = arena();
      expect(stageBlueprintIntoDraft(planned.draftPlan, shape, ORIGIN)).toBe(1);
      expect(planned.draftPlan.items).toHaveLength(1);
      expect(planned.commitDraftPlan().ok).toBe(true);
      expect(region(planned)).toBe(region(stamped));
      expect(stocks(planned)).toEqual(stocks(stamped));
      expect(planned.draftPlan.items).toHaveLength(0);
    }
  });

  it('a rotated mirrored pair stages as shown', () => {
    const shape = transformedBlueprint(sourceBlock(), { rot: 1, flipX: true, flipY: false, symmetry: 'x' });
    const stamped = arena();
    expect(applyStamp(stamped, shape, ORIGIN, stamped.getChosenCiv().id).ok).toBe(true);
    const planned = arena();
    stageBlueprintIntoDraft(planned.draftPlan, shape, ORIGIN);
    expect(planned.commitDraftPlan().ok).toBe(true);
    expect(region(planned, 24)).toBe(region(stamped, 24));
    expect(stocks(planned)).toEqual(stocks(stamped));
  });

  it('plan price equals stamp price', () => {
    const bp = sourceBlock();
    const w = arena();
    const price = validateStamp(w, bp, ORIGIN, w.getChosenCiv().id).cost;
    expect(price.gold).toBeGreaterThan(0);
    stageBlueprintIntoDraft(w.draftPlan, bp, ORIGIN);
    const before = stocks(w);
    expect(evaluateDraftPlan(w, w.draftPlan).totalCost).toEqual(price);
    expect(stocks(w)).toEqual(before); // staging and pricing are free
    w.commitDraftPlan();
    expect(before.gold - stocks(w).gold).toBe(price.gold);
    expect(before.stone - stocks(w).stone).toBe(price.stone);
    expect(before.wood - stocks(w).wood).toBe(price.wood);
  });

  it('a plan that cannot be afforded is refused before anything is built', () => {
    const w = arena();
    stageBlueprintIntoDraft(w.draftPlan, sourceBlock(), ORIGIN);
    w.getChosenCiv().gold = 0;
    const before = region(w);
    expect(evaluateDraftPlan(w, w.draftPlan).affordable).toBe(false);
    expect(w.commitDraftPlan().ok).toBe(false);
    expect(region(w)).toBe(before);
    expect(w.draftPlan.items).toHaveLength(1);
  });

  it('right-click removes the whole block, but takes a piece drawn on top of it first', () => {
    const w = arena();
    stageBlueprintIntoDraft(w.draftPlan, sourceBlock(), ORIGIN);
    const tiles = w.draftPlan.items[0].tiles;
    expect(tiles.length).toBeGreaterThan(20);
    addDraftItem(w.draftPlan, { tool: 'civ_bus_stop', tiles: [{ ...tiles[0] }], label: 'Bus Stop' });
    expect(removeDraftAt(w.draftPlan, tiles[0])).toBe(1);
    expect(w.draftPlan.items).toHaveLength(1);
    expect(removeDraftAt(w.draftPlan, tiles[3])).toBe(tiles.length);
    expect(w.draftPlan.items).toHaveLength(0);
  });

  it('the bar Undo takes the whole block off the plan in one press', () => {
    const w = arena();
    stageBlueprintIntoDraft(w.draftPlan, sourceBlock(), ORIGIN);
    expect(undoLastDraftItem(w.draftPlan)?.label).toContain('Fidelity block');
    expect(w.draftPlan.items).toHaveLength(0);
  });

  it('one undo removes the whole commit, and redo brings it back', () => {
    const w = arena();
    const before = region(w);
    const money = stocks(w);
    stageBlueprintIntoDraft(w.draftPlan, sourceBlock(), ORIGIN);
    expect(w.commitDraftPlan().ok).toBe(true);
    const built = region(w);
    const spent = stocks(w);
    expect(w.undo().restored).toBe(true);
    expect(region(w)).toBe(before);
    expect(stocks(w)).toEqual(money);
    expect(w.draftPlan.items).toHaveLength(1);
    expect(w.canUndo()).toBe(false);
    expect(w.redo().restored).toBe(true);
    expect(region(w)).toBe(built);
    expect(stocks(w)).toEqual(spent);
    expect(w.draftPlan.items).toHaveLength(0);
  });

  it('undoing a commit keeps what was staged after it', () => {
    const bp = sourceBlock();
    const w = arena();
    stageBlueprintIntoDraft(w.draftPlan, bp, ORIGIN);
    w.commitDraftPlan();
    stageBlueprintIntoDraft(w.draftPlan, bp, { x: 32, y: 50 });
    addDraftItem(w.draftPlan, { tool: 'civ_road', tiles: [{ x: 32, y: 32 }], label: 'Road', roadStyle: 'street' });
    w.undo();
    expect(w.draftPlan.items.map((it) => it.stamp?.origin.x ?? 'road')).toEqual([48, 32, 'road']);
    expect(new Set(w.draftPlan.items.map((it) => it.id)).size).toBe(3);
    w.redo();
    expect(w.draftPlan.items.map((it) => it.stamp?.origin.x ?? 'road')).toEqual([32, 'road']);
  });

  it('a partly built block stays staged and is not charged twice', () => {
    const bp = sourceBlock();
    const w = arena();
    const clean = validateStamp(w, bp, ORIGIN, w.getChosenCiv().id).cost;
    stageBlueprintIntoDraft(w.draftPlan, bp, ORIGIN);
    const spot = w.draftPlan.items[0].tiles[0];
    w.tiles[spot.y][spot.x].terrain = 'lava';
    const money = stocks(w);
    const first = w.commitDraftPlan();
    expect(first.ok).toBe(true);
    expect(first.message).toContain('kept');
    expect(w.draftPlan.items).toHaveLength(1);
    const afterFirst = stocks(w);
    w.tiles[spot.y][spot.x].terrain = 'grass';
    expect(w.commitDraftPlan().ok).toBe(true);
    expect(w.draftPlan.items).toHaveLength(0);
    expect(money.gold - stocks(w).gold).toBe(clean.gold);
    expect(money.stone - stocks(w).stone).toBe(clean.stone);
    // Undo only hands back what the second commit spent.
    w.undo();
    expect(stocks(w)).toEqual(afterFirst);
    w.undo();
    expect(stocks(w)).toEqual(money);
  });

  it('a stamp that only widens a road is built', () => {
    const w = arena();
    w.activeRoadStyle = 'tree_avenue';
    w.applyToolToTiles('civ_road', row(32, 35, 33));
    w.applyToolToTiles('civ_road', row(32, 35, 33));
    const wide = captureBlueprint(w, { x: 32, y: 33, w: 4, h: 1 }, w.getChosenCiv().id, { id: 'bp-wide' })
      .blueprint as Blueprint;
    const to = arena();
    to.activeRoadStyle = 'tree_avenue';
    to.applyToolToTiles('civ_road', row(48, 51, 48));
    expect(to.tiles[48][48].level).toBeLessThan(w.tiles[33][32].level);
    const res = applyStamp(to, wide, ORIGIN, to.getChosenCiv().id);
    expect(res.ok).toBe(true);
    expect(to.tiles[48][48].level).toBe(w.tiles[33][32].level);
  });

  it('a half-done city tick is never recorded as part of the commit', () => {
    const settled = arena();
    const running = arena();
    const bp = sourceBlock();
    for (const w of [settled, running]) {
      stageBlueprintIntoDraft(w.draftPlan, bp, ORIGIN);
      w.stepWorldTickSlice();
      expect(w.worldTickInProgress).toBe(true);
    }
    settled.finishWorldTick();
    for (const w of [settled, running]) {
      expect(w.commitDraftPlan().ok).toBe(true);
      w.undo();
    }
    expect(stocks(running)).toEqual(stocks(settled));
    expect(running.faith).toBe(settled.faith);
  });
});

describe('staged blueprints are saved', () => {
  it('staged blueprint survives save and load', () => {
    const w = arena();
    stageBlueprintIntoDraft(w.draftPlan, sourceBlock(), ORIGIN);
    const want = w.draftPlan.items[0];
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.draftPlan.items).toEqual([want]);
    expect(loaded.commitDraftPlan().ok).toBe(true);
    w.commitDraftPlan();
    expect(region(loaded)).toBe(region(w));
  });

  it('a snapshot holds its own copy of the staged blueprint', () => {
    const w = arena();
    stageBlueprintIntoDraft(w.draftPlan, sourceBlock(), ORIGIN);
    const snap = w.toSnapshot();
    const copy = snap.draftPlan!.items[0].stamp!;
    expect(copy).toEqual(w.draftPlan.items[0].stamp);
    expect(copy.blueprint.cells[0]).not.toBe(w.draftPlan.items[0].stamp!.blueprint.cells[0]);
    expect(copy.origin).not.toBe(w.draftPlan.items[0].stamp!.origin);
  });

  it('a save without stamp still loads, and a damaged staged blueprint is dropped alone', () => {
    const w = arena();
    stageBlueprintIntoDraft(w.draftPlan, sourceBlock(), ORIGIN);
    addDraftItem(w.draftPlan, { tool: 'civ_road', tiles: [{ x: 32, y: 32 }], label: 'Road', roadStyle: 'street' });
    const save = JSON.parse(w.serialize());

    const old = structuredClone(save);
    old.draftPlan.items = old.draftPlan.items.filter((it: { stamp?: unknown }) => !it.stamp);
    expect(WorldState.deserialize(JSON.stringify(old)).draftPlan.items.map((it) => it.tool)).toEqual(['civ_road']);

    // What a build without this field sees: an item whose tool cannot be drafted, which it drops.
    const stripped = structuredClone(save);
    delete stripped.draftPlan.items[0].stamp;
    expect(WorldState.deserialize(JSON.stringify(stripped)).draftPlan.items.map((it) => it.tool)).toEqual(['civ_road']);

    const damaged = structuredClone(save);
    damaged.draftPlan.items[0].stamp.blueprint.cells[0] = { dx: 0, dy: 0, building: { id: 'sky_castle', w: 1, h: 1 } };
    expect(WorldState.deserialize(JSON.stringify(damaged)).draftPlan.items.map((it) => it.tool)).toEqual(['civ_road']);
  });

  it('holds a limited number of blueprints and never the same one twice in one place', () => {
    const bp = sourceBlock();
    const w = arena();
    expect(stageBlueprintIntoDraft(w.draftPlan, bp, ORIGIN)).toBe(1);
    expect(draftStageRefusal(w.draftPlan, bp, ORIGIN)).toContain('already');
    expect(stageBlueprintIntoDraft(w.draftPlan, bp, ORIGIN)).toBe(0);
    for (let i = 1; i < MAX_STAGED_BLOCKS; i++) {
      expect(stageBlueprintIntoDraft(w.draftPlan, bp, { x: ORIGIN.x + i, y: ORIGIN.y })).toBe(1);
    }
    expect(draftStageRefusal(w.draftPlan, bp, { x: 30, y: 30 })).toContain(String(MAX_STAGED_BLOCKS));
    expect(stageBlueprintIntoDraft(w.draftPlan, bp, { x: 30, y: 30 })).toBe(0);
    expect(draftStageRefusal(w.draftPlan, bp, { x: -500, y: 30 })).toContain('map');
  });
});

describe('pricing staged blueprints each tick', () => {
  it('does not check unchanged ground again, and notices when the ground changes', () => {
    const w = arena();
    stageBlueprintIntoDraft(w.draftPlan, sourceBlock(), ORIGIN);
    const first = evaluateDraftPlan(w, w.draftPlan);
    const spy = vi.spyOn(w, 'previewToolDetails');
    expect(evaluateDraftPlan(w, w.draftPlan).totalCost).toEqual(first.totalCost);
    expect(spy).not.toHaveBeenCalled();
    const spot = w.draftPlan.items[0].tiles[0];
    w.tiles[spot.y][spot.x].terrain = 'lava';
    const after = evaluateDraftPlan(w, w.draftPlan);
    expect(after.ghostTiles.find((t) => t.x === spot.x && t.y === spot.y)?.state).toBe('blocked');
    expect(spy).toHaveBeenCalled();
  });
});
