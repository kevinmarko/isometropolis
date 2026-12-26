/**
 * The Coal Mine: a decree building that stands only on a coal seam, keeps the seam under it, digs a fixed load of coal
 * out of it every macro tick into the civ's coal stock, and drains the seam by the same amount until it runs dry.
 *
 * Small hand-made arenas on a `living_pantheon` world with no rivals; a few macro ticks at most.
 */
import { OVERLAY_COPY } from '../ui/overlayGroups.ts';
import { describe, expect, it } from 'vitest';
import { computeEconomyBreakdown, createEmptyCounts, stepCivilizationsTick } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import {
  COAL_MINE_DRAIN_PER_TICK,
  COAL_MINE_YIELD_PER_TICK,
  STRUCTURE_DEFS,
  TOOL_DEFS,
  ZONE_REDEVELOPABLE_STRUCTURES,
  coalSale,
  getStructureZoneCategory,
  isSizableDecreeTool,
} from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';
import {
  COAL_MINE_NEEDS_SEAM_MESSAGE,
  COAL_SEAM_PROTECTED_MESSAGE,
  isCoalMineToolVisible,
} from '../sim/mineSites.ts';
import { ALL_SMART_TOOLS } from '../sim/smartTools.ts';
import { isVillagerWorkSite } from '../sim/units.ts';
import type { Civilization, Tile } from '../types.ts';

const REPO_ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname);
const SEED = 2026;
const A0 = 30;
const A1 = 70;
const HALL = 50;

/** A flat, empty, owned arena for the player, with a finished town hall in the middle so the income step runs. */
function arena(): { w: WorldState; me: Civilization } {
  const w = cachedWorldFromKey('coal-mine:living_pantheon:2026:norivals', () => new WorldState('living_pantheon', SEED, false, { rivals: false }));
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const me = w.getChosenCiv();
  for (let y = A0; y < A1; y++) {
    for (let x = A0; x < A1; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.ownerCivId = me.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.districtId = null;
    }
  }
  const hall = w.tiles[HALL][HALL];
  hall.structure = 'town_hall';
  hall.hp = hall.maxHp = 500;
  me.capital = { x: HALL, y: HALL };
  me.cities = [{ x: HALL, y: HALL }];
  me.coal = 30;
  return { w, me };
}

function set(t: Tile, over: Partial<Tile>): Tile {
  Object.assign(t, over);
  return t;
}

/** Lays a coal seam of `amount` tons on a bare hill tile. */
function seam(w: WorldState, x: number, y: number, amount = 150): Tile {
  return set(w.tiles[y][x], { terrain: 'hill', elevation: 2, resourceNode: 'coal', resourceAmount: amount });
}

/** A finished Coal Mine, placed with the real decree, on a fresh seam of `amount` tons. */
function mineOnSeam(w: WorldState, x: number, y: number, amount = 150): Tile {
  seam(w, x, y, amount);
  expect(w.applyToolToTiles('civ_coal_mine', [{ x, y }]).appliedCount).toBe(1);
  const t = w.tiles[y][x];
  t.buildProgress = 100;
  return t;
}

const coalOf = (me: Civilization): number => me.coal ?? Number.NaN;

/**
 * The stockpile after one macro tick per entry of `dug`, starting from `stock`: each tick adds what its mines dug, then a
 * share of the stock sells for gold (`coalSale`, pinned in coalSales.test.ts). The seam side is unchanged by selling:
 * a seam loses exactly what was dug.
 */
function stockAfter(stock: number, ...dug: number[]): number {
  let held = stock;
  for (const tons of dug) {
    held += tons;
    held -= coalSale(held).tons;
  }
  return held;
}

describe('the Coal Mine decree: where it may stand', () => {
  it('is defined like the other mines: era 1, industrial, no coal cost', () => {
    const def = STRUCTURE_DEFS.coal_mine;
    expect(def.label).toBe('Coal Mine');
    expect(def.minEra).toBe(1);
    expect(getStructureZoneCategory('coal_mine')).toBe('industrial');
    expect(Object.keys(def)).not.toContain('coalCost');
    expect(TOOL_DEFS.civ_coal_mine.category).toBe('decree');
    expect(TOOL_DEFS.civ_coal_mine.label).toBe('Decree: Coal Mine');
  });

  it('only a coal seam takes it: a bare hill and a stone deposit are refused with a plain message', () => {
    const { w } = arena();
    set(w.tiles[40][40], { terrain: 'hill', elevation: 2 });
    set(w.tiles[40][42], { terrain: 'hill', elevation: 2, resourceNode: 'stone', resourceAmount: 120 });
    set(w.tiles[40][44], { terrain: 'grass', elevation: 1, resourceNode: 'timber', resourceAmount: 80 });
    for (const x of [40, 42, 44]) {
      const out = w.applyToolToTiles('civ_coal_mine', [{ x, y: 40 }]);
      expect(out.appliedCount).toBe(0);
      expect(out.reason).toBe(COAL_MINE_NEEDS_SEAM_MESSAGE);
      expect(w.tiles[40][x].structure).toBe('none');
    }
    expect(COAL_MINE_NEEDS_SEAM_MESSAGE).toMatch(/needs a coal seam/);
    // It names the layer by the words on its button, so a player can find it.
    expect(COAL_MINE_NEEDS_SEAM_MESSAGE).toContain(`${OVERLAY_COPY.resources.label} map layer`); // the real label of the overlay button
    expect(COAL_MINE_NEEDS_SEAM_MESSAGE).not.toMatch(/resourceNode|isCoalSeam|undefined/);
  });

  it('a seam takes it, on a hill or on bare grass, and the mine is a Coal Mine', () => {
    const { w, me } = arena();
    seam(w, 40, 40);
    set(w.tiles[40][42], { terrain: 'grass', elevation: 1, resourceNode: 'coal', resourceAmount: 110 }); // a capital's seam
    const out = w.applyToolToTiles('civ_coal_mine', [
      { x: 40, y: 40 },
      { x: 42, y: 40 },
    ]);
    expect(out.appliedCount).toBe(2);
    for (const x of [40, 42]) {
      expect(w.tiles[40][x].structure).toBe('coal_mine');
      expect(w.tiles[40][x].ownerCivId).toBe(me.id);
      expect(w.tiles[40][x].zone).toBe('industrial');
    }
  });

  it('a drag over a patch builds a mine on every seam in it and skips the bare tiles', () => {
    const { w } = arena();
    seam(w, 40, 40);
    seam(w, 42, 41);
    set(w.tiles[41][41], { terrain: 'hill', elevation: 2 });
    const drag = [40, 41, 42].flatMap((x) => [40, 41].map((y) => ({ x, y })));
    const out = w.applyToolToTiles('civ_coal_mine', drag);
    expect(out.appliedCount).toBe(2);
    const built = drag.filter(({ x, y }) => w.tiles[y][x].structure === 'coal_mine');
    expect(built).toEqual([
      { x: 40, y: 40 },
      { x: 42, y: 41 },
    ]);
  });

  it('costs wood and stone like a stone mine and never any coal', () => {
    const { w, me } = arena();
    w.infiniteMana = false;
    me.wood = 100;
    me.stone = 100;
    me.gold = 100;
    me.coal = 0;
    seam(w, 40, 40);
    expect(w.applyToolToTiles('civ_coal_mine', [{ x: 40, y: 40 }]).appliedCount).toBe(1);
    expect(100 - me.wood).toBe(STRUCTURE_DEFS.coal_mine.woodCost);
    expect(100 - me.stone).toBe(STRUCTURE_DEFS.coal_mine.stoneCost);
    expect(me.gold).toBe(100);
    expect(me.coal).toBe(0);
    expect(STRUCTURE_DEFS.coal_mine.woodCost).toBe(STRUCTURE_DEFS.mine.woodCost);
    expect(STRUCTURE_DEFS.coal_mine.stoneCost).toBe(STRUCTURE_DEFS.mine.stoneCost);
  });

  it('the preview says why a bare tile is refused and never throws', () => {
    const { w } = arena();
    set(w.tiles[40][40], { terrain: 'hill', elevation: 2 });
    seam(w, 42, 40);
    const bare = w.previewToolDetails('civ_coal_mine', [{ x: 40, y: 40 }]);
    expect(bare.validTiles).toBe(0);
    expect(bare.label).toBe(COAL_MINE_NEEDS_SEAM_MESSAGE);
    const onSeam = w.previewToolDetails('civ_coal_mine', [{ x: 42, y: 40 }]);
    expect(onSeam.validTiles).toBe(1);
    expect(onSeam.label).toBe('Coal Mine');
  });

  it('the Mill / Mine decree still refuses a seam, and its message names this decree by its toolbar label', () => {
    const { w } = arena();
    seam(w, 40, 40);
    const out = w.applyToolToTiles('civ_industry', [{ x: 40, y: 40 }]);
    expect(out.appliedCount).toBe(0);
    expect(out.reason).toBe(COAL_SEAM_PROTECTED_MESSAGE);
    // "use the Coal Mine decree" must match the button the player can actually press ("Decree: Coal Mine")
    const decreeName = TOOL_DEFS.civ_coal_mine.label.replace(/^Decree: /, '');
    expect(COAL_SEAM_PROTECTED_MESSAGE).toContain(`${decreeName} decree`);
  });

  it('is not a sizable lot tool, and zoning or redevelopment cannot replace a Coal Mine (that would erase the seam)', () => {
    expect(isSizableDecreeTool('civ_coal_mine')).toBe(false);
    expect(ZONE_REDEVELOPABLE_STRUCTURES.has('coal_mine')).toBe(false);
    expect(ZONE_REDEVELOPABLE_STRUCTURES.has('mine')).toBe(true); // control: the stone mine is still replaceable
    expect(ALL_SMART_TOOLS).toContain('civ_coal_mine');
  });
});

describe('the seam under the mine', () => {
  it('stays under the mine, with its amount', () => {
    const { w } = arena();
    const t = mineOnSeam(w, 40, 40, 123);
    expect(t.structure).toBe('coal_mine');
    expect(t.resourceNode).toBe('coal');
    expect(t.resourceAmount).toBe(123);
  });

  it('is still wiped by any other building, as before (only the Coal Mine keeps its seam)', () => {
    const { w } = arena();
    set(w.tiles[40][40], { terrain: 'hill', elevation: 2, resourceNode: 'stone', resourceAmount: 90 });
    expect(w.applyToolToTiles('civ_industry', [{ x: 40, y: 40 }]).appliedCount).toBe(1);
    expect(w.tiles[40][40].structure).toBe('mine');
    expect(w.tiles[40][40].resourceNode).toBe('none'); // control: the stone mine clears its node
  });

  it('demolishing the mine leaves the remaining seam', () => {
    const { w } = arena();
    mineOnSeam(w, 40, 40, 88);
    expect(w.applyToolToTiles('smite_clear', [{ x: 40, y: 40 }]).appliedCount).toBeGreaterThan(0);
    const t = w.tiles[40][40];
    expect(t.structure).toBe('none');
    expect(t.resourceNode).toBe('coal');
    expect(t.resourceAmount).toBe(88);
    // and the seam can be mined again
    expect(w.applyToolToTiles('civ_coal_mine', [{ x: 40, y: 40 }]).appliedCount).toBe(1);
  });
});

describe('what a working mine digs, once per macro tick', () => {
  it('the yield and the drain are the same load', () => {
    expect(COAL_MINE_YIELD_PER_TICK).toBe(2.4);
    expect(COAL_MINE_DRAIN_PER_TICK).toBe(2.4);
    expect(COAL_MINE_YIELD_PER_TICK).toBe(COAL_MINE_DRAIN_PER_TICK); // what the stock gains is what the seam loses
  });

  it('one macro tick adds one load to the stock and takes the same load out of the seam', () => {
    const { w, me } = arena();
    const t = mineOnSeam(w, 40, 40, 150);
    const before = coalOf(me);
    w.stepWorldTick();
    expect(coalOf(me)).toBeCloseTo(stockAfter(before, COAL_MINE_YIELD_PER_TICK), 9);
    expect(150 - t.resourceAmount).toBeCloseTo(COAL_MINE_DRAIN_PER_TICK, 9);
    expect(t.structure).toBe('coal_mine');
    expect(t.resourceNode).toBe('coal');
  });

  it('several mines dig side by side, each from its own seam', () => {
    const { w, me } = arena();
    const mines = [mineOnSeam(w, 40, 40, 150), mineOnSeam(w, 42, 40, 100), mineOnSeam(w, 44, 40, 60)];
    const before = coalOf(me);
    w.stepWorldTick();
    expect(coalOf(me)).toBeCloseTo(stockAfter(before, 3 * COAL_MINE_YIELD_PER_TICK), 9);
    expect(mines.map((t) => t.resourceAmount)).toEqual([
      expect.closeTo(150 - 2.4, 9),
      expect.closeTo(100 - 2.4, 9),
      expect.closeTo(60 - 2.4, 9),
    ]);
  });

  it('three ticks dig three loads: each macro tick digs once', () => {
    const { w, me } = arena();
    const t = mineOnSeam(w, 40, 40, 150);
    const before = coalOf(me);
    for (let i = 0; i < 3; i++) w.stepWorldTick();
    const load = COAL_MINE_YIELD_PER_TICK;
    expect(coalOf(me)).toBeCloseTo(stockAfter(before, load, load, load), 9);
    expect(150 - t.resourceAmount).toBeCloseTo(3 * COAL_MINE_DRAIN_PER_TICK, 9);
  });

  it('the rate preview and the city evaluation never dig: only the income step does', () => {
    const { w, me } = arena();
    const t = mineOnSeam(w, 40, 40, 150);
    const before = coalOf(me);

    // The HUD asks for the rate on every refresh.
    for (let i = 0; i < 4; i++) {
      const econ = computeEconomyBreakdown(w, me);
      expect(econ.coalPerTick).toBeCloseTo(COAL_MINE_YIELD_PER_TICK, 9);
    }
    expect(coalOf(me)).toBe(before);
    expect(t.resourceAmount).toBe(150);

    // The city evaluation runs many times a tick (and after every player edit).
    evaluateCitySystems(w);
    evaluateCitySystems(w);
    expect(coalOf(me)).toBe(before);
    expect(t.resourceAmount).toBe(150);

    // One income step digs once; the next tick digs once more.
    stepCivilizationsTick(w);
    expect(coalOf(me)).toBeCloseTo(stockAfter(before, COAL_MINE_YIELD_PER_TICK), 9);
    expect(150 - t.resourceAmount).toBeCloseTo(COAL_MINE_DRAIN_PER_TICK, 9);
    w.totalTicks++;
    stepCivilizationsTick(w);
    expect(coalOf(me)).toBeCloseTo(stockAfter(before, COAL_MINE_YIELD_PER_TICK, COAL_MINE_YIELD_PER_TICK), 9);
    expect(150 - t.resourceAmount).toBeCloseTo(2 * COAL_MINE_DRAIN_PER_TICK, 9);
  });

  it('the rate preview counts only finished mines, so it matches what the income step pays', () => {
    const { w, me } = arena();
    const t = mineOnSeam(w, 40, 40, 150);
    t.buildProgress = 60; // half built: the preview census sees it, the income step does not
    expect(computeEconomyBreakdown(w, me).coalPerTick).toBe(0);
    const before = coalOf(me);
    t.buildProgress = 100;
    expect(computeEconomyBreakdown(w, me).coalPerTick).toBeCloseTo(COAL_MINE_YIELD_PER_TICK, 9);
    w.stepWorldTick();
    expect(coalOf(me)).toBeCloseTo(stockAfter(before, COAL_MINE_YIELD_PER_TICK), 9);
  });

  it('a Coal Mine is not counted as a stone mine: it adds coal, and next to none of the stone a stone mine adds', () => {
    const { w, me } = arena();
    const base = computeEconomyBreakdown(w, me);
    mineOnSeam(w, 40, 40, 150);
    const withCoal = computeEconomyBreakdown(w, me);
    expect(base.coalPerTick).toBe(0);
    expect(withCoal.coalPerTick).toBeGreaterThan(0);
    // Control: a real stone mine on a stone deposit adds a stone mine's worth of stone (2.4 a tick, less the city's
    // staffing). A Coal Mine only nudges the city-wide industry multipliers, as any industrial lot does.
    set(w.tiles[40][44], { terrain: 'hill', elevation: 2, resourceNode: 'stone', resourceAmount: 120 });
    expect(w.applyToolToTiles('civ_industry', [{ x: 44, y: 40 }]).appliedCount).toBe(1);
    w.tiles[40][44].buildProgress = 100;
    const withStone = computeEconomyBreakdown(w, me);
    const coalMineStone = withCoal.stonePerTick - base.stonePerTick;
    const stoneMineStone = withStone.stonePerTick - withCoal.stonePerTick;
    expect(stoneMineStone).toBeGreaterThan(1);
    expect(coalMineStone).toBeLessThan(stoneMineStone / 4);
    // and the count of finished coal seams is its own list, fresh for every census
    expect(createEmptyCounts().coalSeams).toEqual([]);
    expect(createEmptyCounts().coalSeams).not.toBe(createEmptyCounts().coalSeams);
  });

  it('the dirty-tile notice goes out only when the seam runs dry, never for a plain decrement', () => {
    const { w } = arena();
    const t = mineOnSeam(w, 40, 40, 150);
    const dirty: string[] = [];
    const original = w.markTileDirty.bind(w);
    w.markTileDirty = (...args: Parameters<typeof w.markTileDirty>) => {
      dirty.push(`${args[0]},${args[1]}`);
      return original(...args);
    };
    w.stepWorldTick();
    expect(dirty).not.toContain('40,40');
    t.resourceAmount = 1;
    w.stepWorldTick();
    expect(dirty).toContain('40,40');
  });
});

describe('a seam that runs dry', () => {
  it('pays out exactly what was left, empties the node, and then idles without error', () => {
    const { w, me } = arena();
    const t = mineOnSeam(w, 40, 40, 7); // 2.4 + 2.4 + 2.2
    const before = coalOf(me);
    w.stepWorldTick();
    w.stepWorldTick();
    expect(t.resourceNode).toBe('coal');
    expect(t.resourceAmount).toBeCloseTo(7 - 2 * 2.4, 9);
    expect(computeEconomyBreakdown(w, me).coalPerTick).toBeCloseTo(2.2, 1); // the preview caps at what is left
    w.stepWorldTick();
    expect(coalOf(me)).toBeCloseTo(stockAfter(before, 2.4, 2.4, 2.2), 9); // 7 tons dug in all, each tick's share sold
    expect(t.resourceNode).toBe('none');
    expect(t.resourceAmount).toBe(0);
    expect(t.structure).toBe('coal_mine'); // the mine stands, idle

    expect(computeEconomyBreakdown(w, me).coalPerTick).toBe(0);
    const after = coalOf(me);
    expect(() => w.stepWorldTick()).not.toThrow();
    expect(coalOf(me)).toBeCloseTo(stockAfter(after, 0), 9); // nothing dug: the stock only sells down
    expect(t.resourceNode).toBe('none');
  });

  it('a mine on a tile with no coal left digs nothing', () => {
    const { w, me } = arena();
    const t = mineOnSeam(w, 40, 40, 150);
    t.resourceNode = 'none';
    t.resourceAmount = 0;
    const before = coalOf(me);
    expect(() => w.stepWorldTick()).not.toThrow();
    expect(coalOf(me)).toBeCloseTo(stockAfter(before, 0), 9); // nothing dug: the stock only sells down
  });
});

describe('a seam erased from under a standing mine', () => {
  it('idles without error and digs nothing when a terraform or another build cleared it before the tick', () => {
    const { w, me } = arena();
    const gone = mineOnSeam(w, 40, 40, 150);
    const swapped = mineOnSeam(w, 42, 40, 150);
    const kept = mineOnSeam(w, 44, 40, 150);
    gone.resourceNode = 'none';
    gone.resourceAmount = 0;
    set(swapped, { resourceNode: 'stone', resourceAmount: 90 }); // the ground now holds something else
    const before = coalOf(me);
    expect(() => w.stepWorldTick()).not.toThrow();
    expect(coalOf(me)).toBeCloseTo(stockAfter(before, COAL_MINE_YIELD_PER_TICK), 9); // only the mine that still has its seam
    expect(gone.resourceNode).toBe('none');
    expect(swapped.resourceNode).toBe('stone');
    expect(swapped.resourceAmount).toBe(90); // a stone deposit under a coal mine is never dug
    expect(150 - kept.resourceAmount).toBeCloseTo(COAL_MINE_DRAIN_PER_TICK, 9);
  });

  it('erased in the middle of a tick, after the buildings were counted, credits no coal it did not dig', () => {
    const { w, me } = arena();
    const gone = mineOnSeam(w, 40, 40, 150);
    const kept = mineOnSeam(w, 42, 40, 150);
    const before = coalOf(me);
    // Run the sliced tick up to the city pass: the buildings are counted by now, the income step comes next.
    for (let i = 0; i < 20; i++) {
      if (w.stepWorldTickSlice().phase === 'cityBefore') break;
    }
    expect(w.worldTickInProgress).toBe(true);
    gone.resourceNode = 'none';
    gone.resourceAmount = 0;
    expect(() => w.finishWorldTick()).not.toThrow();
    expect(coalOf(me)).toBeCloseTo(stockAfter(before, COAL_MINE_YIELD_PER_TICK), 9);
    expect(150 - kept.resourceAmount).toBeCloseTo(COAL_MINE_DRAIN_PER_TICK, 9);
    expect(gone.resourceNode).toBe('none');
  });
});

describe('villagers never walk to coal', () => {
  it('a bare seam and the seam under a standing Coal Mine are not work sites; other nodes still are', () => {
    const { w, me } = arena();
    const bareSeam = seam(w, 40, 40);
    const mine = mineOnSeam(w, 42, 40);
    expect(isVillagerWorkSite(w, me, bareSeam, false)).toBe(false);
    expect(isVillagerWorkSite(w, me, mine, false)).toBe(false);
    expect(isVillagerWorkSite(w, me, mine, true)).toBe(false);

    // Controls: the same tiles with another deposit, and a stone mine, are work sites.
    const stone = set(w.tiles[40][44], { terrain: 'hill', elevation: 2, resourceNode: 'stone', resourceAmount: 90 });
    const berries = set(w.tiles[40][46], { resourceNode: 'berries', resourceAmount: 40 });
    const stoneMine = set(w.tiles[40][48], { structure: 'mine', buildProgress: 100 });
    expect(isVillagerWorkSite(w, me, stone, false)).toBe(true);
    expect(isVillagerWorkSite(w, me, berries, false)).toBe(true);
    expect(isVillagerWorkSite(w, me, stoneMine, false)).toBe(true);
    // An empty node (or none) is nothing to work either way.
    expect(isVillagerWorkSite(w, me, set(w.tiles[40][50], { resourceNode: 'none', resourceAmount: 0 }), false)).toBe(false);
  });
});

describe('villagers never gather from coal, even when they end up standing on it', () => {
  /** A villager already at (x, y) with its work timer run out, so its next step is the harvest. */
  function workerAt(w: WorldState, me: Civilization, x: number, y: number): ReturnType<WorldState['spawnUnit']> {
    return w.spawnUnit({
      role: 'villager',
      civId: me.id,
      x: x + 0.5,
      y: y + 0.5,
      tx: x + 0.5,
      ty: y + 0.5,
      state: 'work',
      stateTimer: 0,
      homeX: HALL,
      homeY: HALL,
      carryType: 'none',
      carryAmount: 0,
      hp: 40,
      maxHp: 40,
      attack: 0,
      cooldown: 0,
      era: 1,
      animPhase: 0,
    });
  }

  it('a villager working a bare seam takes nothing off it and carries nothing home', () => {
    const { w, me } = arena();
    // Control: the same harvest on a bare stone node does take 5 off the node and carries stone home.
    set(w.tiles[44][44], { terrain: 'hill', elevation: 2, resourceNode: 'stone', resourceAmount: 90 });
    const stoneWorker = workerAt(w, me, 44, 44);
    w.stepRealtime(0.1);
    expect(w.tiles[44][44].resourceAmount).toBe(85);
    expect(stoneWorker.state).toBe('return');
    expect(stoneWorker.carryType).toBe('stone');

    const bare = seam(w, 40, 40, 90);
    const worker = workerAt(w, me, 40, 40);
    w.stepRealtime(0.1);
    expect(bare.resourceNode).toBe('coal');
    expect(bare.resourceAmount).toBe(90);
    expect(worker.carryType).toBe('none');
    expect(worker.carryAmount).toBe(0);
    expect(worker.state).not.toBe('return');
  });

  it('nor a villager working a standing Coal Mine tile', () => {
    const { w, me } = arena();
    const mine = mineOnSeam(w, 42, 40, 120);
    const worker = workerAt(w, me, 42, 40);
    w.stepRealtime(0.1);
    expect(mine.structure).toBe('coal_mine');
    expect(mine.resourceNode).toBe('coal');
    expect(mine.resourceAmount).toBe(120);
    expect(worker.carryType).toBe('none');
    expect(worker.carryAmount).toBe(0);
    expect(worker.state).not.toBe('return');
  });
});

describe('a city from before coal existed', () => {
  it('has no coal income, keeps its seam, shows no rate and no Coal Mine button', () => {
    const { w, me } = arena();
    const t = mineOnSeam(w, 40, 40, 150);
    me.coal = undefined; // a legacy save
    expect(isCoalMineToolVisible(me)).toBe(false);
    expect(computeEconomyBreakdown(w, me).coalPerTick).toBe(0);
    expect(() => w.stepWorldTick()).not.toThrow();
    expect(me.coal).toBeUndefined();
    expect(t.resourceAmount).toBe(150);
    expect(t.resourceNode).toBe('coal');
  });

  it('the button shows for a city with a coal stock, even an empty one', () => {
    expect(isCoalMineToolVisible({ coal: 0 })).toBe(true);
    expect(isCoalMineToolVisible({ coal: 30 })).toBe(true);
    expect(isCoalMineToolVisible({ coal: undefined })).toBe(false);
  });

  it('the toolbar button is in the Direct Plop group beside the Mill / Mine button', async () => {
    const fsMod = (await import('node:fs' as string)) as { readFileSync(filePath: string, encoding: string): string };
    const html = fsMod.readFileSync(`${REPO_ROOT}index.html`, 'utf8');
    const groupOf = (tool: string): string => {
      const at = html.indexOf(`data-tool="${tool}"`);
      expect(at).toBeGreaterThan(0);
      const start = html.lastIndexOf('<details', at);
      const end = html.indexOf('</details>', at);
      expect(html.slice(start, start + 40)).toContain('smart-subpalette');
      return html.slice(start, end);
    };
    expect(groupOf('civ_coal_mine')).toBe(groupOf('civ_industry'));
    expect(html.match(/data-tool="civ_coal_mine"/g)).toHaveLength(1);
  });
});

describe('saving a Coal Mine', () => {
  it('a mine, its seam and the coal stock survive a save and load, and the mine keeps digging', () => {
    const { w, me } = arena();
    const t = mineOnSeam(w, 40, 40, 150);
    w.stepWorldTick(); // 147.6 left: a fractional amount must survive too
    const stockBefore = coalOf(me);
    const left = t.resourceAmount;

    const loaded = WorldState.deserialize(w.serialize());
    const back = loaded.tiles[40][40];
    expect(back.structure).toBe('coal_mine');
    expect(back.resourceNode).toBe('coal');
    expect(back.resourceAmount).toBeCloseTo(left, 9);
    expect(loaded.getChosenCiv().coal).toBeCloseTo(stockBefore, 9);

    loaded.stepWorldTick();
    expect(coalOf(loaded.getChosenCiv())).toBeCloseTo(stockAfter(stockBefore, COAL_MINE_YIELD_PER_TICK), 9);
    expect(left - back.resourceAmount).toBeCloseTo(COAL_MINE_DRAIN_PER_TICK, 9);
  });

  it('the snapshot path used by undo keeps the mine and its seam', () => {
    const { w } = arena();
    mineOnSeam(w, 40, 40, 77);
    const copy = cachedWorldFromKey('coal-mine:living_pantheon:2026:norivals', () => new WorldState('living_pantheon', SEED, false, { rivals: false }));
    copy.restoreFromSnapshot(JSON.parse(JSON.stringify(w.toSnapshot())));
    expect(copy.tiles[40][40].structure).toBe('coal_mine');
    expect(copy.tiles[40][40].resourceNode).toBe('coal');
    expect(copy.tiles[40][40].resourceAmount).toBe(77);
  });
});
