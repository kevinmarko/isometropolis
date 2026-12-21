/**
 * [feat-resource-deposits-fish-game] The Hunting Lodge is a 1x1 tool, so a real drag never takes the engine's "lot" paths
 * (a dragged rectangle that becomes one multi-tile building: `applyToolToTiles` and its `previewToolDetails` twin).
 * Those paths place structures separately from the single-tile decree loop, and `isReservedDeposit` does not guard them,
 * so this file forces the lodge tool into them (the one change below: `isSizableDecreeTool` says yes for it) and checks
 * that a lot over a coal seam or an oil field is refused, with the deposit untouched. That keeps the guard from being
 * lost the day the tool is ever made a lot tool.
 *
 * It lives in its own file because the mock changes how every drag of the lodge tool behaves.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../sim/constants.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../sim/constants.ts')>();
  return {
    ...actual,
    isSizableDecreeTool: (tool: string): boolean => tool === 'civ_hunting_lodge' || actual.isSizableDecreeTool(tool as never),
  };
});

import { isSizableDecreeTool } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { HUNTING_LODGE_ON_COAL_SEAM_MESSAGE, HUNTING_LODGE_ON_OIL_FIELD_MESSAGE } from '../sim/mineSites.ts';
import type { Tile } from '../types.ts';

const TOOL = 'civ_hunting_lodge' as const;
const TONS = 500;

function arena(): WorldState {
  const w = new WorldState('living_pantheon', 2026, false, { rivals: false });
  w.infiniteMana = false;
  for (const c of w.civs) c.autoBuild = false;
  const me = w.getChosenCiv();
  me.era = 1;
  me.wood = 500;
  me.stone = 500;
  me.gold = 50;
  for (let y = 30; y < 70; y++) {
    for (let x = 30; x < 70; x++) {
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
      t.roadStyle = undefined;
      t.districtId = null;
    }
  }
  return w;
}

const block = (x: number, y: number, n: number): Array<{ x: number; y: number }> => {
  const out: Array<{ x: number; y: number }> = [];
  for (let dy = 0; dy < n; dy++) for (let dx = 0; dx < n; dx++) out.push({ x: x + dx, y: y + dy });
  return out;
};

describe('the lot paths with the lodge forced into them', () => {
  it('the mock really sends the lodge down the lot path: a clean 2x2 drag becomes one lot', () => {
    expect(isSizableDecreeTool(TOOL)).toBe(true);
    const w = arena();
    const out = w.applyToolToTiles(TOOL, block(40, 40, 2));
    expect(out.appliedCount).toBe(1);
    expect(w.tiles[40][40].structure).toBe('hunting_lodge');
    expect(w.tiles[40][40].multiTileSize).toEqual({ w: 2, h: 2 });
    expect(w.tiles[41][41].multiTileOrigin).toEqual({ x: 40, y: 40 });
  });

  for (const k of [
    { node: 'coal', message: HUNTING_LODGE_ON_COAL_SEAM_MESSAGE },
    { node: 'oil', message: HUNTING_LODGE_ON_OIL_FIELD_MESSAGE },
  ] as const) {
    for (const [where, cx, cy] of [['the corner', 41, 41], ['the origin', 40, 40]] as const) {
      it(`a lot with ${k.node} in ${where} is refused, whole: nothing is built, spent or erased`, () => {
        const w = arena();
        const me = w.getChosenCiv();
        const d: Tile = w.tiles[cy][cx];
        d.resourceNode = k.node;
        d.resourceAmount = TONS;
        const before = { wood: me.wood, stone: me.stone, gold: me.gold };
        const lot = block(40, 40, 2);

        const out = w.applyToolToTiles(TOOL, lot);
        expect(out.appliedCount).toBe(0);
        expect(out.reason).toBe(k.message);
        for (const c of lot) {
          expect(w.tiles[c.y][c.x].structure).toBe('none');
          expect(w.tiles[c.y][c.x].multiTileSize).toBeNull();
        }
        expect(d.resourceNode).toBe(k.node);
        expect(d.resourceAmount).toBe(TONS);
        expect({ wood: me.wood, stone: me.stone, gold: me.gold }).toEqual(before);

        // the lot's preview says the same, and prices nothing
        const preview = w.previewToolDetails(TOOL, lot);
        expect(preview.validTiles).toBe(0);
        expect(preview.label).toBe(k.message);
        expect(preview.woodCost + preview.stoneCost + preview.goldCost).toBe(0);
      });
    }
  }

  it('a lot beside the deposit still stands, and the deposit stays', () => {
    const w = arena();
    const d = w.tiles[41][41];
    d.resourceNode = 'coal';
    d.resourceAmount = TONS;
    const out = w.applyToolToTiles(TOOL, block(42, 40, 2));
    expect(out.appliedCount).toBe(1);
    expect(w.tiles[40][42].structure).toBe('hunting_lodge');
    expect(d.structure).toBe('none');
    expect(d.resourceNode).toBe('coal');
    expect(d.resourceAmount).toBe(TONS);
  });
});
