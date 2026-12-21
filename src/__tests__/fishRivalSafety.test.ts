/**
 * [feat-resource-deposits-fish-game] A fish shoal must not change what a computer civ builds.
 *
 * The AI's seaside front (civAi.ts `stepAiLeisureBuild`) picks sites for an Arcade Pier and a Marina Berth over shallow water,
 * and it used to refuse any footprint cell that held a resource node. Shallow water never had one; now it can (a shoal), and
 * the game's own placement rule allows building there. So the AI must treat a shoal as nothing, while a coal seam or an oil
 * field still keeps it off, exactly as before.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { AI_LEISURE_KINDS, stepAiLeisureBuild, type AiLeisureBuild } from '../sim/civAi.ts';
import { isMultiTilePrimary } from '../sim/constants.ts';
import type { Civilization, ResourceNode, StructureType, Tile } from '../types.ts';

// The same arena as civAiNatureWaterfront.test.ts: wide enough that nothing of the real map is within the civ's search radius.
const ARENA = { x0: 2, y0: 2, x1: 56, y1: 56 };
/** Land for y < 24, shallow sea for y >= 24, the town at (26, 20) on the shore. */
const SHORE_Y = 24;
const FISH_STOCK = 40;

function setTile(w: WorldState, civ: Civilization, x: number, y: number): void {
  const t = w.tiles[y][x];
  t.structure = 'none';
  t.zone = 'none';
  t.ownerCivId = civ.id;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
  t.elevatedDeck = undefined;
  t.underCanal = undefined;
  t.hasWaterfall = undefined;
  t.historic = false;
  t.resourceNode = 'none';
  t.resourceAmount = 0;
  t.buildProgress = 100;
  t.powered = true;
  t.watered = true;
  if (y >= SHORE_Y) {
    t.terrain = 'water';
    t.elevation = 0;
  } else {
    t.terrain = 'grass';
    t.elevation = 1;
  }
}

/** A solo world whose only civ is a computer civ: rich, in the third age, with a town on the shore. The arena is its own. */
function shoreWorld(): { w: WorldState; civ: Civilization } {
  const w = new WorldState('living_pantheon', 4242, false, { rivals: false });
  w.chosenCivId = 999;
  const civ = w.civs[0];
  civ.isAlive = true;
  civ.era = 3;
  civ.population = 400;
  civ.gold = 6000;
  civ.wood = 600;
  civ.stone = 600;
  civ.cities = [{ x: 26, y: 20 }];
  civ.capital = { x: 26, y: 20 };
  for (let y = ARENA.y0; y <= ARENA.y1; y++) for (let x = ARENA.x0; x <= ARENA.x1; x++) setTile(w, civ, x, y);
  return { w, civ };
}

function structTiles(w: WorldState, civ: Civilization): Tile[] {
  const out: Tile[] = [];
  for (let y = ARENA.y0; y <= ARENA.y1; y++) {
    for (let x = ARENA.x0; x <= ARENA.x1; x++) {
      const t = w.tiles[y][x];
      if (t.ownerCivId === civ.id && t.structure !== 'none' && t.structure !== 'ruins') out.push(t);
    }
  }
  return out;
}

/** Every unfinished piece of the leisure kinds is finished (and powered), as a few ticks of construction would. */
function finishAll(w: WorldState, civ: Civilization): void {
  for (const t of structTiles(w, civ)) {
    if (AI_LEISURE_KINDS.includes(t.structure as never)) {
      t.buildProgress = 100;
      t.powered = true;
      t.hp = t.maxHp;
    }
  }
}

interface Placed extends AiLeisureBuild {
  tick: number;
}

/** The civ's seaside turns for `ticks` ticks, with each piece finished before the next turn. Returns every piece it placed. */
function run(w: WorldState, civ: Civilization, ticks: number): Placed[] {
  const placed: Placed[] = [];
  for (let i = 0; i < ticks; i++) {
    w.totalTicks++;
    const b = stepAiLeisureBuild(w, civ, structTiles(w, civ), { powerReady: true });
    if (b) placed.push({ ...b, tick: w.totalTicks });
    finishAll(w, civ);
  }
  return placed;
}

const overWater = (placed: readonly Placed[]): Placed[] => placed.filter((p) => p.kind === 'arcade_pier' || p.kind === 'marina_berth');

/** Puts `node` on every shallow-water tile of the arena. */
function coverWater(w: WorldState, node: ResourceNode, amount: number): void {
  for (let y = SHORE_Y; y <= ARENA.y1; y++) {
    for (let x = ARENA.x0; x <= ARENA.x1; x++) {
      w.tiles[y][x].resourceNode = node;
      w.tiles[y][x].resourceAmount = amount;
    }
  }
}

function count(w: WorldState, civ: Civilization, kind: StructureType): number {
  return structTiles(w, civ).filter((t) => t.structure === kind && isMultiTilePrimary(t)).length;
}

const TICKS = 600;

describe('a fish shoal does not change where a computer civ puts its pier and berth', () => {
  it('without any shoal the civ builds boardwalks, a pier, a yacht club and a berth (the baseline the next tests compare with)', () => {
    const { w, civ } = shoreWorld();
    const placed = run(w, civ, TICKS);
    expect(count(w, civ, 'arcade_pier')).toBeGreaterThanOrEqual(1);
    expect(count(w, civ, 'marina_berth')).toBeGreaterThanOrEqual(1);
    expect(overWater(placed).length).toBeGreaterThanOrEqual(2);
  });

  it('puts the same pier and berth in the same places with a shoal under the best footprint as without one', () => {
    const base = shoreWorld();
    const baseline = run(base.w, base.civ, TICKS);
    const pieces = overWater(baseline);
    expect(pieces.some((p) => p.kind === 'arcade_pier')).toBe(true);
    expect(pieces.some((p) => p.kind === 'marina_berth')).toBe(true);

    // A fish shoal on every water cell of the chosen pier and berth footprints (and the cells around them): the sites the
    // civ picked without any shoal are the ones it must still pick.
    const shoaled = shoreWorld();
    let shoalCells = 0;
    for (const p of pieces) {
      for (let dy = -1; dy <= p.h; dy++) {
        for (let dx = -1; dx <= p.w; dx++) {
          const t = shoaled.w.tiles[p.y + dy]?.[p.x + dx];
          if (!t || t.terrain !== 'water') continue;
          t.resourceNode = 'fish';
          t.resourceAmount = FISH_STOCK;
          shoalCells++;
        }
      }
    }
    expect(shoalCells).toBeGreaterThan(0);
    const withShoals = run(shoaled.w, shoaled.civ, TICKS);
    expect(withShoals).toEqual(baseline);
  });

  it('puts the same pieces in the same places with a shoal on every shallow tile, and never refuses for it', () => {
    const base = shoreWorld();
    const baseline = run(base.w, base.civ, TICKS);

    const shoaled = shoreWorld();
    coverWater(shoaled.w, 'fish', FISH_STOCK);
    const withShoals = run(shoaled.w, shoaled.civ, TICKS);
    expect(overWater(withShoals).length).toBeGreaterThanOrEqual(2);
    expect(withShoals).toEqual(baseline);
  });
});

describe('a coal seam or an oil field still keeps the computer civ off, exactly as before', () => {
  for (const node of ['coal', 'oil'] as const) {
    it(`builds no pier and no berth when every shallow tile holds ${node === 'coal' ? 'a coal seam' : 'an oil field'}`, () => {
      const base = shoreWorld();
      expect(overWater(run(base.w, base.civ, TICKS)).length).toBeGreaterThanOrEqual(2);

      const { w, civ } = shoreWorld();
      coverWater(w, node, 100);
      const placed = run(w, civ, TICKS);
      expect(overWater(placed)).toEqual([]);
      expect(count(w, civ, 'arcade_pier')).toBe(0);
      expect(count(w, civ, 'marina_berth')).toBe(0);
      // The land pieces still go up (the civ is not stuck, only its over-water sites are taken), and the deposits stand.
      expect(count(w, civ, 'shore_boardwalk')).toBeGreaterThanOrEqual(2);
      expect(w.tiles[ARENA.y1][ARENA.x1].resourceNode).toBe(node);
    });
  }
});
