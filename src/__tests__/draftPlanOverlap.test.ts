/**
 * Staged pieces that share tiles: the plan bar quotes exactly what Commit takes, a road drawn over another road
 * replaces it, and a partly built blueprint keeps only what is still missing.
 */
import { describe, expect, it, vi } from 'vitest';
import { parseBlueprint, type Blueprint, type BlueprintCell } from '../sim/blueprints.ts';
import {
  addDraftItem,
  evaluateDraftPlan,
  stageBlueprintIntoDraft,
  toDraftCorridorSpec,
} from '../sim/draftPlan.ts';
import type { WorldState } from '../sim/engine.ts';
import type { Coord, DraftPlanItem, RoadStyle, ToolId } from '../types.ts';
import { arena, region, row, stocks } from './support/blueprintArena.ts';
import { cachedWorldFactory } from './helpers/fastWorldClone.ts';
import { copyTilePlain } from '../sim/tileShape.ts';
import { copyTileInto } from '../sim/tileStore.ts';

const cloneArenaBase = cachedWorldFactory(arena);

function cloneArena(): WorldState {
  const w = cloneArenaBase();
  const civ = w.getChosenCiv();
  // restoreFromSnapshot recalculates territories; re-stamp the test patch owned by the player.
  for (let y = 30; y < 100; y++) {
    for (let x = 30; x < 100; x++) {
      w.tiles[y][x].ownerCivId = civ.id;
    }
  }
  return w;
}

const AT: Coord = { x: 40, y: 40 };
const W = 4;
const line = (): Coord[] => row(AT.x, AT.x + W - 1, AT.y);

/** A one-row blueprint, `W` tiles long, holding the same thing on every tile. */
function strip(name: string, cell: Omit<BlueprintCell, 'dx' | 'dy'>): Blueprint {
  const res = parseBlueprint({
    version: 1,
    id: `bp-${name}`,
    name,
    width: W,
    height: 1,
    cells: Array.from({ length: W }, (_, dx) => ({ dx, dy: 0, ...structuredClone(cell) })),
  });
  expect(res.ok).toBe(true);
  return res.blueprint as Blueprint;
}

const road = (style: RoadStyle, level: 1 | 2 | 3 | 4) => strip(`${style}-${level}`, { road: { style, level } });
const ZONE = () => strip('zone', { zone: { category: 'residential', density: 1 } });

const BLOCKS: Record<string, () => Blueprint> = {
  zone: ZONE,
  street: () => road('street', 1),
  wideStreet: () => road('street', 4),
  avenue: () => road('tree_avenue', 2),
  dirt: () => road('dirt', 1),
  rail: () => strip('rail', { rail: true }),
  pipe: () => strip('pipe', { pipe: true }),
  library: () => strip('library', { building: { id: 'library', w: 1, h: 1 } }),
};

const DRAWN: Record<string, { tool: ToolId; extra?: Partial<DraftPlanItem> }> = {
  zone: { tool: 'zone_res' },
  street: { tool: 'civ_road', extra: { roadStyle: 'street' } },
  avenue: { tool: 'civ_road', extra: { roadStyle: 'tree_avenue' } },
  dirt: { tool: 'civ_road', extra: { roadStyle: 'dirt' } },
  rail: { tool: 'civ_rail' },
  pipe: { tool: 'civ_aqueduct' },
  library: { tool: 'civ_library' },
};

/**
 * The same clean patch again, for the tests that try many combinations (a whole new world takes a second to make):
 * one world, with the tiles around `AT` put back and the plan emptied.
 */
let shared: { w: WorldState; tiles: WorldState['tiles'] } | null = null;
function cleanArena(): WorldState {
  const around = (fn: (x: number, y: number) => void): void => {
    for (let y = AT.y - 4; y < AT.y + 5; y++) for (let x = AT.x - 4; x < AT.x + W + 4; x++) fn(x, y);
  };
  if (!shared) {
    const w = cloneArena();
    shared = { w, tiles: w.tiles.map((r) => r.map((t) => structuredClone(copyTilePlain(t)))) };
  }
  const { w, tiles } = shared;
  around((x, y) => {
    copyTileInto(w.tiles[y][x], structuredClone(tiles[y][x]));
  });
  w.draftPlan.items = [];
  return w;
}

function draw(w: WorldState, key: string, tiles: Coord[] = line()): void {
  const d = DRAWN[key];
  // Single-click buildings are one piece each, as the toolbar stages them.
  const pieces = d.tool === 'civ_library' ? tiles.map((t) => [t]) : [tiles];
  for (const piece of pieces) {
    expect(addDraftItem(w.draftPlan, { tool: d.tool, tiles: piece, label: key, ...d.extra })).not.toBeNull();
  }
}

/**
 * Commit, and say what was quoted and what was taken. The treasury holds `spare` more than the quote: with nothing
 * to spare, a charge missing from the quote could not be paid and so would not show.
 */
function quoteAndTake(w: WorldState, spare = 500) {
  const quote = evaluateDraftPlan(w, w.draftPlan).totalCost;
  const civ = w.getChosenCiv();
  civ.wood = quote.wood + spare;
  civ.stone = quote.stone + spare;
  civ.gold = quote.gold + spare;
  const before = stocks(w);
  const res = w.commitDraftPlan();
  const after = stocks(w);
  return {
    res,
    quoted: { wood: quote.wood, stone: quote.stone, gold: quote.gold },
    taken: { wood: before.wood - after.wood, stone: before.stone - after.stone, gold: before.gold - after.gold },
  };
}

describe('the plan bar quotes what Commit takes when staged pieces overlap', () => {
  it('exactly the quoted money is enough to commit everything', () => {
    const w = cloneArena();
    stageBlueprintIntoDraft(w.draftPlan, BLOCKS.street(), AT);
    stageBlueprintIntoDraft(w.draftPlan, BLOCKS.wideStreet(), AT);
    const { res, quoted, taken } = quoteAndTake(w, 0);
    expect(res.ok).toBe(true);
    expect(taken).toEqual(quoted);
    expect(w.draftPlan.items).toEqual([]);
  });

  it('a tree avenue staged over a residential zone is priced', () => {
    const w = cloneArena();
    stageBlueprintIntoDraft(w.draftPlan, ZONE(), AT);
    stageBlueprintIntoDraft(w.draftPlan, BLOCKS.avenue(), AT);
    const { res, quoted, taken } = quoteAndTake(w);
    expect(res.ok).toBe(true);
    expect(quoted).toEqual({ wood: 12, stone: 8, gold: 8 });
    expect(taken).toEqual(quoted);
  });

  it('a level 4 street over a 2-lane street charges the widening', () => {
    const w = cloneArena();
    stageBlueprintIntoDraft(w.draftPlan, BLOCKS.street(), AT);
    stageBlueprintIntoDraft(w.draftPlan, BLOCKS.wideStreet(), AT);
    const { res, quoted, taken } = quoteAndTake(w);
    expect(res.ok).toBe(true);
    expect(taken.gold).toBeGreaterThan(0);
    expect(taken).toEqual(quoted);
    expect(w.tiles[AT.y][AT.x].level).toBe(4);
    expect(w.draftPlan.items).toHaveLength(0);
  });

  it('says money is short, not that something is blocked', () => {
    const w = cloneArena();
    stageBlueprintIntoDraft(w.draftPlan, ZONE(), AT);
    stageBlueprintIntoDraft(w.draftPlan, BLOCKS.avenue(), AT);
    const civ = w.getChosenCiv();
    civ.gold = 0;
    civ.wood = 0;
    civ.stone = 0;
    const before = region(w, AT, 6);
    const quote = evaluateDraftPlan(w, w.draftPlan);
    expect(quote.affordable).toBe(false);
    expect(quote.shortfallText).toMatch(/Need .*gold/);
    const res = w.commitDraftPlan();
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/Need .*gold/);
    expect(res.message).not.toContain('blocked');
    expect(region(w, AT, 6)).toBe(before);
  });

  it.each(Object.keys(BLOCKS))('blueprint pairs that start with %s', (first) => {
    for (const second of Object.keys(BLOCKS)) {
      if (second === first) continue;
      const w = cleanArena();
      stageBlueprintIntoDraft(w.draftPlan, BLOCKS[first](), AT);
      stageBlueprintIntoDraft(w.draftPlan, BLOCKS[second](), AT);
      const { quoted, taken } = quoteAndTake(w);
      expect({ second, ...taken }).toEqual({ second, ...quoted });
    }
  });

  it.each(Object.keys(BLOCKS))('pieces drawn over a staged %s blueprint', (first) => {
    for (const second of Object.keys(DRAWN)) {
      const w = cleanArena();
      stageBlueprintIntoDraft(w.draftPlan, BLOCKS[first](), AT);
      draw(w, second);
      const { quoted, taken } = quoteAndTake(w);
      expect({ second, ...taken }).toEqual({ second, ...quoted });
    }
  });

  it('drawn pieces over drawn pieces', () => {
    for (const first of Object.keys(DRAWN)) {
      for (const second of Object.keys(DRAWN)) {
        if (first === second) continue;
        const w = cleanArena();
        draw(w, first);
        draw(w, second);
        const { quoted, taken } = quoteAndTake(w);
        expect({ first, second, ...taken }).toEqual({ first, second, ...quoted });
      }
    }
  });
});

describe('a road drawn over another road replaces it', () => {
  it.each(['dirt', 'avenue'])('%s drawn over a staged street is built and priced', (key) => {
    const w = cloneArena();
    stageBlueprintIntoDraft(w.draftPlan, BLOCKS.street(), AT);
    draw(w, key);
    const { res, quoted, taken } = quoteAndTake(w);
    expect(res.ok).toBe(true);
    expect(taken).toEqual(quoted);
    for (const c of line()) expect(w.tiles[c.y][c.x].roadStyle).toBe(DRAWN[key].extra!.roadStyle);
    expect(w.draftPlan.items).toHaveLength(0);
  });

  it('the same street drawn over a staged street is neither widened nor charged twice', () => {
    const alone = cloneArena();
    stageBlueprintIntoDraft(alone.draftPlan, BLOCKS.street(), AT);
    const price = evaluateDraftPlan(alone, alone.draftPlan).totalCost;
    const w = cloneArena();
    stageBlueprintIntoDraft(w.draftPlan, BLOCKS.street(), AT);
    draw(w, 'street');
    expect(evaluateDraftPlan(w, w.draftPlan).totalCost).toEqual(price);
    const { res, quoted, taken } = quoteAndTake(w);
    expect(res.ok).toBe(true);
    expect(taken).toEqual(quoted);
    expect(w.tiles[AT.y][AT.x].level).toBe(1);
  });

  it('a later drawn road of another style replaces an earlier drawn one', () => {
    const w = cloneArena();
    draw(w, 'street');
    draw(w, 'dirt', [{ x: AT.x + 1, y: AT.y - 1 }, { x: AT.x + 1, y: AT.y }, { x: AT.x + 1, y: AT.y + 1 }]);
    const { res, quoted, taken } = quoteAndTake(w);
    expect(res.ok).toBe(true);
    expect(taken).toEqual(quoted);
    expect(w.tiles[AT.y][AT.x + 1].roadStyle).toBe('dirt');
    expect(w.tiles[AT.y][AT.x].roadStyle).toBe('street');
  });

  it('when the blueprint road could not be laid, the drawn road still is', () => {
    const w = cloneArena();
    stageBlueprintIntoDraft(w.draftPlan, BLOCKS.street(), AT);
    draw(w, 'street');
    // The blueprint's own road placement fails once (the engine refuses it); the drawn piece must not count on it.
    vi.spyOn(w, 'applyToolToTiles').mockImplementationOnce(() => ({ appliedCount: 0, faithSpent: 0, sound: 'click' }));
    expect(w.commitDraftPlan().ok).toBe(true);
    for (const c of line()) expect(w.tiles[c.y][c.x].structure).toBe('road');
  });

  it('a dragged stretch over the same staged road is not charged, and does not stay behind as blocked', () => {
    const w = cloneArena();
    stageBlueprintIntoDraft(w.draftPlan, BLOCKS.street(), AT);
    w.activeRoadStyle = 'street';
    const plan = w.planCorridor({ tool: 'civ_road', start: line()[0], end: line()[W - 1] });
    expect(plan.valid).toBe(true);
    addDraftItem(w.draftPlan, {
      tool: 'civ_road',
      tiles: plan.coords,
      label: 'Road',
      roadStyle: 'street',
      corridorPlan: toDraftCorridorSpec(plan),
    });
    const { res, quoted, taken } = quoteAndTake(w);
    expect(res.ok).toBe(true);
    expect(taken).toEqual(quoted);
    expect(res.message).not.toContain('kept');
    expect(w.draftPlan.items).toHaveLength(0);
  });
});

describe('the quote covers what Commit adds for crossing pieces', () => {
  function drag(w: WorldState, a: Coord, b: Coord): void {
    w.activeRoadStyle = 'highway';
    const plan = w.planCorridor({ tool: 'civ_road', start: a, end: b });
    expect(plan.valid).toBe(true);
    addDraftItem(w.draftPlan, {
      tool: 'civ_road',
      tiles: plan.coords,
      label: 'Expressway',
      roadStyle: 'highway',
      corridorPlan: toDraftCorridorSpec(plan),
    });
  }
  const off = (dx: number, dy: number): Coord => ({ x: AT.x + dx, y: AT.y + dy });

  it('the interchange where two dragged expressways cross is in the quote', () => {
    const w = cloneArena();
    drag(w, off(0, -8), off(0, 8));
    drag(w, off(-8, 0), off(8, 0));
    const { quoted, taken } = quoteAndTake(w);
    expect(w.tiles[AT.y][AT.x].structure).toBe('highway_interchange');
    expect(taken).toEqual(quoted);
  });

  it('a bus stop on a planned sunken expressway is in the quote', () => {
    const w = cloneArena();
    addDraftItem(w.draftPlan, { tool: 'civ_sunken_highway', tiles: line(), label: 'Sunken' });
    addDraftItem(w.draftPlan, { tool: 'civ_bus_stop', tiles: [off(1, 0)], label: 'Stop' });
    const { quoted, taken } = quoteAndTake(w);
    expect(taken).toEqual(quoted);
  });

  it('a highway stretch across a rail bridge is not quoted an overpass on the water', () => {
    const w = cloneArena();
    const water = off(1, 0);
    Object.assign(w.tiles[water.y][water.x], { terrain: 'water', elevation: 0, structure: 'rail_bridge' });
    drag(w, off(-4, 0), off(6, 0));
    const { quoted, taken } = quoteAndTake(w);
    expect(taken).toEqual(quoted);
  });

  it('a road stop on a planned Age I dirt road is shown as blocked, not priced', () => {
    const w = cloneArena();
    w.getChosenCiv().era = 1;
    draw(w, 'dirt');
    addDraftItem(w.draftPlan, { tool: 'civ_tram_stop', tiles: [AT], label: 'Stop' });
    expect(evaluateDraftPlan(w, w.draftPlan).items[1].okTiles).toBe(0);
    const { quoted, taken } = quoteAndTake(w);
    expect(taken).toEqual(quoted);
  });

  it('rail laid across a staged rail piece by hand is seen without a fresh check', () => {
    const w = cloneArena();
    const t = w.tiles[AT.y][AT.x];
    Object.assign(t, { structure: 'road', roadStyle: 'street' });
    stageBlueprintIntoDraft(w.draftPlan, BLOCKS.rail(), AT);
    evaluateDraftPlan(w, w.draftPlan);
    t.hasRailCrossing = true;
    expect(evaluateDraftPlan(w, w.draftPlan).items).toEqual(evaluateDraftPlan(w, w.draftPlan, { fresh: true }).items);
  });

  it('a park cap drawn on a street is shown as blocked, not charged for', () => {
    const w = cloneArena();
    draw(w, 'street');
    addDraftItem(w.draftPlan, { tool: 'civ_park_cap', tiles: [AT], label: 'Cap' });
    const evaluation = evaluateDraftPlan(w, w.draftPlan);
    expect(evaluation.items[1].okTiles).toBe(0);
    const { quoted, taken } = quoteAndTake(w);
    expect(taken).toEqual(quoted);
  });
});

describe('a partly built blueprint keeps only what is still missing', () => {
  /** A street with one tile that cannot take a road yet. */
  function partly(): WorldState {
    const w = cloneArena();
    stageBlueprintIntoDraft(w.draftPlan, BLOCKS.street(), AT);
    w.tiles[AT.y][AT.x].terrain = 'lava';
    return w;
  }
  const clear = (w: WorldState): void => {
    w.tiles[AT.y][AT.x].terrain = 'grass';
  };

  it('does not rebuild what was bulldozed after the commit', () => {
    const w = partly();
    expect(w.commitDraftPlan().ok).toBe(true);
    expect(w.draftPlan.items).toHaveLength(1);
    expect(w.draftPlan.items[0].tiles).toEqual([AT]);
    w.applyToolToTiles('smite_clear', [line()[2]]);
    expect(w.tiles[AT.y][AT.x + 2].structure).toBe('none');
    clear(w);
    const before = stocks(w);
    expect(w.commitDraftPlan().ok).toBe(true);
    expect(w.tiles[AT.y][AT.x].structure).toBe('road');
    expect(w.tiles[AT.y][AT.x + 2].structure).toBe('none');
    expect(before.wood - stocks(w).wood).toBe(1);
    expect(w.draftPlan.items).toHaveLength(0);
  });

  it('undo brings the whole block back, and redo trims it again', () => {
    const w = partly();
    const whole = structuredClone(w.draftPlan.items);
    w.commitDraftPlan();
    const trimmed = structuredClone(w.draftPlan.items);
    expect(trimmed).not.toEqual(whole);
    expect(w.undo().restored).toBe(true);
    expect(w.draftPlan.items).toEqual(whole);
    expect(w.redo().restored).toBe(true);
    expect(w.draftPlan.items).toEqual(trimmed);
  });

  it('two commits undo one at a time', () => {
    const w = cloneArena();
    stageBlueprintIntoDraft(w.draftPlan, BLOCKS.street(), AT);
    w.tiles[AT.y][AT.x].terrain = 'lava';
    w.tiles[AT.y][AT.x + 1].terrain = 'lava';
    const first = structuredClone(w.draftPlan.items);
    w.commitDraftPlan();
    const second = structuredClone(w.draftPlan.items);
    w.tiles[AT.y][AT.x + 1].terrain = 'grass';
    w.commitDraftPlan();
    expect(w.draftPlan.items[0].tiles).toEqual([AT]);
    w.undo();
    expect(w.draftPlan.items).toEqual(second);
    w.undo();
    expect(w.draftPlan.items).toEqual(first);
  });

  it('a remainder the player removed stays removed after undo', () => {
    const w = partly();
    w.commitDraftPlan();
    w.draftPlan.items = [];
    w.undo();
    expect(w.draftPlan.items).toEqual([]);
  });

  it('the trimmed block survives save and load', () => {
    const w = partly();
    w.commitDraftPlan();
    const items = structuredClone(w.draftPlan.items);
    const loaded = (w.constructor as typeof WorldState).deserialize(w.serialize());
    expect(loaded.draftPlan.items).toEqual(items);
  });
});
