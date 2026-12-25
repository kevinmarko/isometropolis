/**
 * Master Plan safety (BP1): a plan saved with a road style or bridge design this game does not have must still load
 * and be priced, and "Clear" must not throw a plan away on one press.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  DRAFT_CLEAR_CONFIRM_MS,
  DRAFT_CLEAR_MIN_GAP_MS,
  addDraftItem,
  evaluateDraftPlan,
  isDraftClearArmed,
  pressDraftClear,
  sanitizeDraftPlan,
  toDraftCorridorSpec,
  undoLastDraftItem,
} from '../sim/draftPlan.ts';
import type {
  BridgeKind,
  CasinoTheme,
  CorridorDragPlan,
  DraftPlan,
  DraftPlanItem,
  ParkStyle,
  RoadStyle,
} from '../types.ts';

function flatWorld(): { w: WorldState; x: number; y: number } {
  const w = new WorldState('living_pantheon', 8101);
  const civ = w.getChosenCiv();
  const x = civ.capital!.x + 2;
  const y = civ.capital!.y + 2;
  for (let dy = 0; dy < 6; dy++) {
    for (let dx = 0; dx < 6; dx++) {
      const t = w.tiles[y + dy][x + dx];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = civ.id;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }
  return { w, x, y };
}

const item = (over: Partial<DraftPlanItem> & Pick<DraftPlanItem, 'id' | 'tool' | 'tiles'>): DraftPlanItem => ({
  label: over.tool,
  ...over,
});

/** A plan exactly as a newer (or hand-edited) save would hold it, taken through the real save and load. */
function reload(w: WorldState, items: DraftPlanItem[]): WorldState {
  w.draftPlan = { active: true, items };
  return WorldState.deserialize(w.serialize());
}

const bridgeDrag = (x: number, y: number): CorridorDragPlan => ({
  mode: 'ortho_l',
  coords: [{ x, y }],
  diagEdgesByKey: new Map(),
  dirByKey: new Map(),
  bridgeSpans: [{ coords: [{ x, y }], waterDepth: 'shallow', spanLen: 1 }],
  tunnelBores: [],
  slopeTiles: [],
  cost: { wood: 1, stone: 2, gold: 3, faith: 0 },
  valid: true,
});

describe('loading a Master Plan with styles this game does not have', () => {
  it('a saved plan with an unknown road style loads and can be priced', () => {
    const { w, x, y } = flatWorld();
    const loaded = reload(w, [
      item({ id: 'dp-1', tool: 'civ_road', tiles: [{ x, y }], roadStyle: 'hover_lane' as RoadStyle }),
      item({ id: 'dp-2', tool: 'civ_road', tiles: [{ x: x + 1, y }], roadStyle: 'street' }),
      // The toolbar's road style rides along on every staged piece; a zone is not built out of it.
      item({ id: 'dp-3', tool: 'zone_res', tiles: [{ x, y: y + 2 }], roadStyle: 'hover_lane' as RoadStyle }),
    ]);

    expect(() => evaluateDraftPlan(loaded, loaded.draftPlan)).not.toThrow();
    // The unknown road is left out (a road is never rebuilt as another style); everything else stays.
    expect(loaded.draftPlan.items.map((it) => it.id)).toEqual(['dp-2', 'dp-3']);
    expect(loaded.draftPlan.items[1].roadStyle).toBeUndefined();
    expect(evaluateDraftPlan(loaded, loaded.draftPlan).totalCost.gold + evaluateDraftPlan(loaded, loaded.draftPlan).totalCost.wood)
      .toBeGreaterThan(0);
  });

  it('a saved plan with an unknown bridge design loads and can be priced', () => {
    const { w, x, y } = flatWorld();
    const bogus = 'rainbow_span' as BridgeKind;
    const loaded = reload(w, [
      // A drawn bridge in a design this game lacks: left out, rather than built as something else.
      item({ id: 'dp-1', tool: 'civ_road', tiles: [{ x, y }], roadStyle: 'street', bridgeKind: bogus, corridorPlan: toDraftCorridorSpec(bridgeDrag(x, y)) }),
      // Road and zone on dry land: the bridge design was only the toolbar's setting, so the pieces stay.
      item({ id: 'dp-2', tool: 'civ_road', tiles: [{ x: x + 1, y: y + 1 }], roadStyle: 'street', bridgeKind: bogus }),
      item({ id: 'dp-3', tool: 'zone_res', tiles: [{ x, y: y + 2 }], bridgeKind: bogus }),
    ]);

    expect(() => evaluateDraftPlan(loaded, loaded.draftPlan)).not.toThrow();
    expect(loaded.draftPlan.items.map((it) => it.id)).toEqual(['dp-2', 'dp-3']);
    expect(loaded.draftPlan.items.every((it) => it.bridgeKind === undefined)).toBe(true);
  });

  it('unknown park and casino styles fall back', () => {
    const plan = sanitizeDraftPlan({
      active: true,
      items: [
        item({ id: 'dp-1', tool: 'civ_park', tiles: [{ x: 1, y: 1 }], parkStyle: 'moon_garden' as ParkStyle }),
        item({ id: 'dp-2', tool: 'civ_neon_casino', tiles: [{ x: 3, y: 3 }], casinoTheme: 'atlantis' as CasinoTheme }),
        item({ id: 'dp-3', tool: 'civ_park', tiles: [{ x: 5, y: 5 }], parkStyle: 'garden', casinoTheme: 'paris' }),
      ],
    });
    expect(plan.items.map((it) => it.id)).toEqual(['dp-1', 'dp-2', 'dp-3']);
    expect(plan.items[0].parkStyle).toBe('classic');
    expect(plan.items[1].casinoTheme).toBeUndefined();
    expect(plan.items[2]).toMatchObject({ parkStyle: 'garden', casinoTheme: 'paris' });
  });
});

describe('Master Plan Clear asks twice', () => {
  function twoPieces(): DraftPlan {
    const plan: DraftPlan = { active: true, items: [] };
    addDraftItem(plan, { tool: 'zone_res', tiles: [{ x: 1, y: 1 }], label: 'Res' });
    addDraftItem(plan, { tool: 'zone_com', tiles: [{ x: 2, y: 1 }], label: 'Com' });
    return plan;
  }

  it('the first press only arms it and the second clears', () => {
    const plan = twoPieces();
    const first = pressDraftClear(plan, null, 1000);
    expect(first.clear).toBe(false);
    expect(first.arm).not.toBeNull();
    expect(plan.items).toHaveLength(2);
    expect(isDraftClearArmed(plan, first.arm, 1500)).toBe(true);

    const second = pressDraftClear(plan, first.arm, 1000 + DRAFT_CLEAR_MIN_GAP_MS);
    expect(second).toEqual({ clear: true, arm: null });
  });

  it('a double-click does not count as the second press', () => {
    const plan = twoPieces();
    const first = pressDraftClear(plan, null, 1000);
    const bounce = pressDraftClear(plan, first.arm, 1080);
    expect(bounce.clear).toBe(false);
    expect(bounce.arm).toBe(first.arm);
  });

  it('a press long after the first one asks again', () => {
    const plan = twoPieces();
    const first = pressDraftClear(plan, null, 1000);
    const late = 1000 + DRAFT_CLEAR_CONFIRM_MS + 1;
    expect(isDraftClearArmed(plan, first.arm, late)).toBe(false);
    const again = pressDraftClear(plan, first.arm, late);
    expect(again.clear).toBe(false);
    expect(again.arm).not.toBe(first.arm);
  });

  it('a plan that changed since the first press asks again', () => {
    const plan = twoPieces();
    const first = pressDraftClear(plan, null, 1000);
    // Same number of pieces as before, but not the same pieces.
    undoLastDraftItem(plan);
    addDraftItem(plan, { tool: 'zone_ind', tiles: [{ x: 9, y: 9 }], label: 'Ind' });
    expect(isDraftClearArmed(plan, first.arm, 1500)).toBe(false);
    expect(pressDraftClear(plan, first.arm, 1500).clear).toBe(false);

    // A different plan altogether (a save was loaded) asks again too.
    const other = twoPieces();
    expect(pressDraftClear(other, first.arm, 1500).clear).toBe(false);
  });

  it('an empty plan has nothing to arm', () => {
    expect(pressDraftClear({ active: true, items: [] }, null, 1000)).toEqual({ clear: false, arm: null });
  });
});
