/** A Master Plan is priced on every world tick, so an unchanged plan has to stay cheap and draw nothing anew. */
import { describe, expect, it, vi } from 'vitest';
import { BLUEPRINT_VERSION, parseBlueprint, type Blueprint } from '../sim/blueprints.ts';
import { addDraftItem, evaluateDraftPlan, stageBlueprintIntoDraft } from '../sim/draftPlan.ts';
import type { Coord } from '../types.ts';
import { arena, row } from './support/blueprintArena.ts';

const AT: Coord = { x: 40, y: 40 };

/** Two tiles of street. */
function twoStreets(): Blueprint {
  const road = { style: 'street', level: 1 };
  const parsed = parseBlueprint({
    version: BLUEPRINT_VERSION,
    id: 'bp-two',
    name: 'Two',
    width: 2,
    height: 1,
    cells: [
      { dx: 0, dy: 0, road },
      { dx: 1, dy: 0, road },
    ],
  });
  if (!parsed.blueprint) throw new Error(parsed.error);
  return parsed.blueprint;
}

const BLOCKS = 8;

function planned(): ReturnType<typeof arena> {
  const w = arena();
  for (let i = 0; i < BLOCKS; i++) stageBlueprintIntoDraft(w.draftPlan, twoStreets(), { x: AT.x, y: AT.y + i * 3 });
  addDraftItem(w.draftPlan, { tool: 'civ_road', tiles: row(50, 54, 40), label: 'Road' });
  return w;
}

describe('keeping a staged Master Plan up to date', () => {
  it('draws the same ghost array until something on the plan changes', () => {
    const w = planned();
    const first = evaluateDraftPlan(w, w.draftPlan);
    for (let tick = 0; tick < 90; tick++) {
      w.totalTicks++;
      expect(evaluateDraftPlan(w, w.draftPlan).ghostTiles).toBe(first.ghostTiles);
    }
    // Something is built on one of the blueprints.
    w.applyToolToTiles('civ_road', [AT]);
    const after = evaluateDraftPlan(w, w.draftPlan);
    expect(after.ghostTiles).not.toBe(first.ghostTiles);
    expect(after.ghostTiles.find((t) => t.x === AT.x && t.y === AT.y)?.state).toBe('noop');
  });

  it('looks at the staged blueprints again in turns, not all on one tick', () => {
    const w = planned();
    // As right after loading a game: every blueprint is checked for the first time on the same tick.
    const spy = vi.spyOn(w, 'previewToolDetails');
    evaluateDraftPlan(w, w.draftPlan);
    const all = spy.mock.calls.length;
    spy.mockClear();
    evaluateDraftPlan(w, w.draftPlan);
    const drawnOnly = spy.mock.calls.length;
    const perBlock = (all - drawnOnly) / BLOCKS;
    expect(perBlock).toBeGreaterThan(0);
    const perTick: number[] = [];
    for (let tick = 0; tick < 40; tick++) {
      w.totalTicks++;
      spy.mockClear();
      evaluateDraftPlan(w, w.draftPlan);
      perTick.push(spy.mock.calls.length - drawnOnly);
    }
    expect(Math.max(...perTick)).toBeLessThanOrEqual(2 * perBlock);
    // Each one is still looked at within 40 ticks.
    expect(perTick.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(BLOCKS * perBlock);
    spy.mockRestore();
  });
});
