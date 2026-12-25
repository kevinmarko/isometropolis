/** The Master Plan's list of staged pieces: what each one would do, and taking one out. */
import { describe, expect, it } from 'vitest';
import { captureBlueprint, type Blueprint } from '../sim/blueprints.ts';
import {
  addDraftItem,
  evaluateDraftPlan,
  removeDraftItem,
  stageBlueprintIntoDraft,
  type DraftPlanEvaluation,
} from '../sim/draftPlan.ts';
import type { WorldState } from '../sim/engine.ts';
import type { Coord, DraftPlanItem, ToolId } from '../types.ts';
import { arena, row } from './support/blueprintArena.ts';

function sketch(w: WorldState, tool: ToolId, tiles: Coord[], label: string, extra: Partial<DraftPlanItem> = {}): string {
  const item = addDraftItem(w.draftPlan, { tool, tiles, label, ...extra });
  expect(item).not.toBeNull();
  return item!.id;
}

/** Four tiles of street, two of them wide enough to copy. */
function streetBlueprint(): Blueprint {
  const source = arena();
  source.activeRoadStyle = 'street';
  source.applyToolToTiles('civ_road', row(32, 35, 33));
  return captureBlueprint(source, { x: 32, y: 33, w: 4, h: 1 }, source.getChosenCiv().id, { id: 'bp-s', name: 'Lane' })
    .blueprint as Blueprint;
}

const total = (res: DraftPlanEvaluation, key: 'wood' | 'stone' | 'gold' | 'faith'): number =>
  res.items.reduce((n, item) => n + item.cost[key], 0);

describe('the list of staged pieces', () => {
  it('each item reports whether it can be built and why not', () => {
    const w = arena();
    const bp = streetBlueprint();
    sketch(w, 'civ_road', row(40, 45, 40), 'Street', { roadStyle: 'street' });
    w.tiles[44][44].terrain = 'water';
    w.tiles[44][44].elevation = 0;
    sketch(w, 'civ_house', [{ x: 44, y: 44 }], 'House');
    stageBlueprintIntoDraft(w.draftPlan, bp, { x: 50, y: 50 });
    // Something else now stands on one of the blueprint's four tiles.
    w.tiles[50][50].structure = 'house';

    const res = evaluateDraftPlan(w, w.draftPlan, { fresh: true });
    expect(res.items.map((i) => i.id)).toEqual(w.draftPlan.items.map((i) => i.id));

    const [street, house, lane] = res.items;
    expect(street).toMatchObject({ label: 'Street', okTiles: 6, blockedTiles: 0 });
    expect(street.reason).toBeUndefined();
    expect(street.cost.gold + street.cost.wood + street.cost.stone).toBeGreaterThan(0);

    expect(house).toMatchObject({ label: 'House', okTiles: 0, blockedTiles: 1 });
    expect(house.reason!.length).toBeGreaterThan(5);
    expect(house.cost).toEqual({ wood: 0, stone: 0, gold: 0, faith: 0 });

    expect(lane).toMatchObject({ label: 'Blueprint: Lane', okTiles: 3, blockedTiles: 1 });
    expect(lane.reason!.length).toBeGreaterThan(5);

    // The rows add up to the price on the bar.
    for (const key of ['wood', 'stone', 'gold', 'faith'] as const) expect(total(res, key)).toBe(res.totalCost[key]);
  });

  it('removing one item keeps the rest', () => {
    const w = arena();
    const first = sketch(w, 'civ_road', row(40, 43, 40), 'Street', { roadStyle: 'street' });
    stageBlueprintIntoDraft(w.draftPlan, streetBlueprint(), { x: 50, y: 50 });
    const block = w.draftPlan.items[1].id;
    const last = sketch(w, 'zone_res', row(40, 43, 42), 'Homes');

    expect(removeDraftItem(w.draftPlan, block)?.label).toBe('Blueprint: Lane');
    expect(w.draftPlan.items.map((i) => i.id)).toEqual([first, last]);
    expect(removeDraftItem(w.draftPlan, block)).toBeNull();
    expect(removeDraftItem(w.draftPlan, 'no-such-piece')).toBeNull();
    expect(w.draftPlan.items.map((i) => i.id)).toEqual([first, last]);
  });
});
