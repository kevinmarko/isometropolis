/** Save Master Plan as Blueprint: what was sketched can be kept in the library and stamped elsewhere. */
import { describe, expect, it } from 'vitest';
import { applyStamp, captureBlueprint, parseBlueprint, type Blueprint } from '../sim/blueprints.ts';
import { addDraftItem, draftPlanToBlueprint, stageBlueprintIntoDraft } from '../sim/draftPlan.ts';
import type { WorldState } from '../sim/engine.ts';
import type { Coord, DraftPlanItem, ToolId } from '../types.ts';
import { arena, region, row, stocks } from './support/blueprintArena.ts';

const AT: Coord = { x: 40, y: 40 };
const at = (dx: number, dy: number): Coord => ({ x: AT.x + dx, y: AT.y + dy });
const line = (dx0: number, dx1: number, dy: number): Coord[] => row(AT.x + dx0, AT.x + dx1, AT.y + dy);

function sketch(w: WorldState, tool: ToolId, tiles: Coord[], extra: Partial<DraftPlanItem> = {}): void {
  expect(addDraftItem(w.draftPlan, { tool, tiles, label: tool, ...extra })).not.toBeNull();
}

/** Roads of three kinds, zoning, rail, pipes, a turned building and a 2×2 one. */
function sketchBlock(w: WorldState): void {
  sketch(w, 'civ_road', line(0, 7, 0), { roadStyle: 'tree_avenue' });
  sketch(w, 'civ_road', line(0, 7, 2).reverse(), { roadStyle: 'one_way' });
  // Crosses both: the tiles already sketched keep their own road.
  sketch(w, 'civ_road', [at(3, 0), at(3, 1), at(3, 2), at(3, 3)], { roadStyle: 'street' });
  sketch(w, 'zone_res', [...line(0, 2, 4), ...line(0, 2, 5)], { zoneDensity: 2 });
  sketch(w, 'civ_library', [at(5, 4)], { buildingRot: 1 });
  sketch(w, 'civ_university', [at(6, 4)]);
  sketch(w, 'civ_rail', line(0, 7, 7));
  sketch(w, 'civ_aqueduct', line(0, 3, 8));
}

describe('saving the Master Plan as a blueprint', () => {
  it('a sketched block saves and stamps the same', () => {
    const planned = arena();
    sketchBlock(planned);
    const res = draftPlanToBlueprint(planned, planned.draftPlan, 'My block');
    expect(res.ok).toBe(true);
    expect(res.skipped).toEqual([]);
    const bp = res.blueprint as Blueprint;
    expect(bp.name).toBe('My block');
    expect([bp.width, bp.height]).toEqual([8, 9]);
    expect(parseBlueprint(bp).ok).toBe(true);
    // Saving is free and leaves the sketch and the city alone.
    expect(planned.draftPlan.items).toHaveLength(8);
    expect(region(planned, AT)).toBe(region(arena(), AT));

    const stamped = arena();
    expect(applyStamp(stamped, bp, AT, stamped.getChosenCiv().id).ok).toBe(true);
    expect(planned.commitDraftPlan().ok).toBe(true);
    expect(region(stamped, AT)).toBe(region(planned, AT));
    expect(stocks(stamped)).toEqual(stocks(planned));
  });

  it('staged blueprints are merged in', () => {
    const source = arena();
    source.activeRoadStyle = 'tree_avenue';
    source.applyToolToTiles('civ_road', row(32, 35, 33));
    source.applyToolToTiles('civ_road', row(32, 35, 33));
    source.applyToolToTiles('zone_com', row(32, 35, 34));
    const small = captureBlueprint(source, { x: 32, y: 33, w: 4, h: 2 }, source.getChosenCiv().id, { id: 'bp-small' })
      .blueprint as Blueprint;

    const planned = arena();
    stageBlueprintIntoDraft(planned.draftPlan, small, at(0, 0));
    stageBlueprintIntoDraft(planned.draftPlan, small, at(6, 0));
    sketch(planned, 'civ_road', line(0, 9, 2), { roadStyle: 'street' });
    // Drawn over the blueprint's zoning: the road wins, as it does on commit.
    sketch(planned, 'civ_road', [at(1, 1)], { roadStyle: 'street' });
    const res = draftPlanToBlueprint(planned, planned.draftPlan, 'Merged');
    expect(res.ok).toBe(true);
    const bp = res.blueprint as Blueprint;
    expect([bp.width, bp.height]).toEqual([10, 3]);

    const stamped = arena();
    applyStamp(stamped, bp, AT, stamped.getChosenCiv().id);
    planned.commitDraftPlan();
    // Stamp keeps the direction of one-way streets and bridges only; a plain street is drawn the same either way.
    expect(region(stamped, AT, 20, true)).toBe(region(planned, AT, 20, true));
  });

  it('a level crossing in the plan is kept, and commits in full when staged again', () => {
    const planned = arena();
    sketch(planned, 'civ_road', line(0, 4, 1), { roadStyle: 'street' });
    sketch(planned, 'civ_rail', [at(2, 0), at(2, 1), at(2, 2)]);
    const res = draftPlanToBlueprint(planned, planned.draftPlan, 'Crossing');
    expect(res.skipped).toEqual([]);
    const bp = res.blueprint as Blueprint;

    const staged = arena();
    stageBlueprintIntoDraft(staged.draftPlan, bp, AT);
    expect(staged.commitDraftPlan().ok).toBe(true);
    planned.commitDraftPlan();
    expect(region(staged, AT)).toBe(region(planned, AT));
    expect(staged.tiles[AT.y + 1][AT.x + 2].hasRailCrossing).toBe(true);
    // Nothing is missing, so the piece does not stay behind in the plan.
    expect(staged.draftPlan.items).toEqual([]);
  });

  it('a water pipe under a building is left out, and said so', () => {
    const w = arena();
    sketch(w, 'civ_library', [at(1, 0)], { label: 'Library' });
    sketch(w, 'civ_aqueduct', line(0, 3, 0), { label: 'Water Pipe' });
    const res = draftPlanToBlueprint(w, w.draftPlan, 'Piped');
    expect(res.ok).toBe(true);
    expect(res.skipped.map((s) => s.label)).toEqual(['Water Pipe']);
    expect(parseBlueprint(res.blueprint as Blueprint).ok).toBe(true);
  });

  it('a plan wider than 64 tiles is refused plainly', () => {
    const w = arena();
    sketch(w, 'civ_road', [at(0, 0)], { roadStyle: 'street' });
    sketch(w, 'civ_road', [{ x: AT.x + 70, y: AT.y }], { roadStyle: 'street' });
    const res = draftPlanToBlueprint(w, w.draftPlan, 'Too wide');
    expect(res.ok).toBe(false);
    expect(res.blueprint).toBeUndefined();
    expect(res.message).toContain('71 by 1');
    expect(res.message).toContain('64');
  });

  it('things blueprints cannot hold are listed', () => {
    const w = arena();
    sketch(w, 'civ_road', line(0, 5, 0), { roadStyle: 'street' });
    sketch(w, 'civ_bus_stop', [at(1, 0)], { label: 'Bus Stop' });
    sketch(w, 'civ_highway', line(0, 5, 3), { label: 'Highway' });
    sketch(w, 'paint_district', line(0, 5, 5), { label: 'District' });
    sketch(w, 'civ_wonder', [at(0, 8)], { label: 'Wonder' });
    sketch(w, 'civ_library', [at(2, 0)], { label: 'Library' }); // under a sketched road, so Commit could not build it
    const res = draftPlanToBlueprint(w, w.draftPlan, 'Partial');
    expect(res.ok).toBe(true);
    expect(res.skipped.map((s) => s.label)).toEqual(['Bus Stop', 'Highway', 'District', 'Wonder', 'Library']);
    for (const s of res.skipped) expect(s.reason.length).toBeGreaterThan(10);
    expect(res.message).toContain('Bus Stop');
    const bp = res.blueprint as Blueprint;
    expect(bp.cells.every((c) => c.road && !c.building)).toBe(true);
    expect([bp.width, bp.height]).toEqual([6, 1]);
  });

  it('says so when nothing in the plan can be kept', () => {
    const w = arena();
    const empty = draftPlanToBlueprint(w, w.draftPlan, 'Nothing');
    expect(empty.ok).toBe(false);
    expect(empty.message).toContain('empty');
    sketch(w, 'civ_bus_stop', [at(1, 0)], { label: 'Bus Stop' });
    const res = draftPlanToBlueprint(w, w.draftPlan, 'Nothing');
    expect(res.ok).toBe(false);
    expect(res.skipped).toHaveLength(1);
  });
});
