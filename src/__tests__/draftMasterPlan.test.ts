import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  addDraftItem,
  evaluateDraftPlan,
  removeDraftAt,
  undoLastDraftItem,
} from '../sim/draftPlan.ts';

describe('Draft / Master-Plan Ghost Blueprints', () => {
  it('stages unpaid roads & zones, refuses commit when unaffordable, commits atomically when ready, and reverses with one undo', () => {
    const w = new WorldState('living_pantheon', 8101);
    const civ = w.getChosenCiv();
    const cap = civ.capital!;
    const rx0 = cap.x + 2;
    const ry0 = cap.y + 2;
    for (let dy = 0; dy <= 2; dy++) {
      for (let dx = 0; dx <= 2; dx++) {
        const t = w.tiles[ry0 + dy][rx0 + dx];
        t.terrain = 'grass';
        t.elevation = 1;
        t.structure = 'none';
        t.zone = 'none';
        t.ownerCivId = civ.id;
      }
    }

    w.draftPlan.active = true;
    addDraftItem(w.draftPlan, {
      tool: 'civ_road',
      tiles: [
        { x: rx0, y: ry0 },
        { x: rx0 + 1, y: ry0 },
        { x: rx0 + 2, y: ry0 },
      ],
      label: 'Road (street)',
      roadStyle: 'street',
    });
    addDraftItem(w.draftPlan, {
      tool: 'zone_res',
      tiles: [
        { x: rx0, y: ry0 + 1 },
        { x: rx0 + 1, y: ry0 + 1 },
      ],
      label: 'Residential Zone',
      zoneDensity: 1,
    });
    addDraftItem(w.draftPlan, {
      tool: 'civ_tavern',
      tiles: [{ x: rx0 + 2, y: ry0 + 1 }],
      label: 'Inn & Tavern',
    });

    // Save/load preserves draft plan
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.draftPlan.active).toBe(true);
    expect(loaded.draftPlan.items.length).toBe(3);

    // Nothing has touched the real map yet
    expect(w.tiles[ry0][rx0].structure).toBe('none');
    expect(w.tiles[ry0 + 1][rx0].zone).toBe('none');
    expect(w.tiles[ry0 + 1][rx0 + 2].structure).toBe('none');

    const evalTooPoor = ((): ReturnType<typeof evaluateDraftPlan> => {
      civ.gold = 0;
      civ.wood = 0;
      civ.stone = 0;
      return evaluateDraftPlan(w, w.draftPlan);
    })();
    expect(evalTooPoor.totalCost.gold).toBeGreaterThan(0);
    expect(evalTooPoor.totalCost.wood).toBeGreaterThan(0);
    expect(evalTooPoor.affordable).toBe(false);
    expect(w.commitDraftPlan().ok).toBe(false);
    expect(w.tiles[ry0][rx0].structure).toBe('none');

    // Undo / remove works cleanly
    addDraftItem(w.draftPlan, {
      tool: 'zone_com',
      tiles: [{ x: rx0 + 2, y: ry0 + 2 }],
      label: 'Commercial Zone',
    });
    expect(undoLastDraftItem(w.draftPlan)?.tool).toBe('zone_com');
    expect(removeDraftAt(w.draftPlan, { x: rx0 + 2, y: ry0 })).toBe(1);

    // Top up treasury and commit atomically
    civ.gold = 1000;
    civ.wood = 1000;
    civ.stone = 1000;
    const goldBefore = civ.gold;
    const commitRes = w.commitDraftPlan();
    expect(commitRes.ok).toBe(true);
    expect(w.tiles[ry0][rx0].structure).toBe('road');
    expect(w.tiles[ry0][rx0 + 1].structure).toBe('road');
    expect(w.tiles[ry0 + 1][rx0].zone).toBe('residential');
    expect(civ.gold).toBeLessThan(goldBefore);
    expect(w.draftPlan.items.length).toBe(0);

    // Single Undo reverses the entire commit and refunds treasury
    const undone = w.undo();
    expect(undone.restored).toBe(true);
    expect(w.tiles[ry0][rx0].structure).toBe('none');
    expect(w.tiles[ry0 + 1][rx0].zone).toBe('none');
    expect(civ.gold).toBe(goldBefore);
  });
});
