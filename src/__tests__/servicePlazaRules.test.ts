/**
 * Service plaza rules (PR #5 review should-fix #2 and #3): placement and road-utility agree for plazas beside an
 * elevated highway, and plaza income is shared rather than stacked.
 */
import { describe, expect, it } from 'vitest';
import { computeEconomyBreakdown, servicePlazaGoldAt } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { STRUCTURE_DEFS, TOOL_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';

function arena(): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;
  for (let y = 30; y < 60; y++) {
    for (let x = 30; x < 60; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.resourceNode = 'none';
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
    }
  }
  return w;
}

/** A town hall with a street leading to the highway start, so the network is road-connected. */
function connectNetwork(w: WorldState): void {
  const civ = w.getChosenCiv();
  const th = w.tiles[44][32];
  th.structure = 'town_hall';
  th.buildProgress = 100;
  th.ownerCivId = civ.id;
  for (let x = 33; x <= 35; x++) {
    const t = w.tiles[44][x];
    t.structure = 'road';
    t.roadStyle = 'street';
    t.buildProgress = 100;
    t.ownerCivId = civ.id;
  }
}

describe('service plaza placement matches road utility', () => {
  it('a plaza beside an elevated highway is road-connected, has no missing utility and earns Gold', () => {
    const w = arena();
    connectNetwork(w);
    const plan = w.planCorridor({ tool: 'civ_highway', start: { x: 35, y: 44 }, end: { x: 50, y: 44 } });
    expect(w.applyCorridorPlan(plan, { tool: 'civ_highway' }).appliedCount).toBeGreaterThan(0);
    const deck = w.tiles[44][42];
    expect(deck.elevatedDeck?.kind).toBe('highway');
    const res = w.applyToolToTiles('civ_service_plaza', [{ x: 42, y: 43 }]);
    expect(res.appliedCount, res.reason ?? '').toBe(1);
    evaluateCitySystems(w);
    const plaza = w.tiles[43][42];
    expect(plaza.roadConnected).toBe(true);
    expect(plaza.missingUtility ?? 'none').not.toBe('road');
    // The pass recomputes load from real demand (an empty highway carries none), so set a busy highway afterwards.
    deck.trafficLoad = 90;
    const civ = w.getChosenCiv();
    civ.population = 40;
    civ.residents = 40;
    expect(servicePlazaGoldAt(w.tiles, 42, 43)).toBeGreaterThan(1);
    expect(computeEconomyBreakdown(w, civ).goldPerTick).toBeGreaterThan(0);
  });

  it('a plaza that is not road-connected earns nothing', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    civ.population = 40;
    civ.residents = 40;
    // Highway with no town hall or street feeding it: nothing is connected
    for (let x = 36; x <= 44; x++) {
      const t = w.tiles[40][x];
      t.structure = 'road';
      t.roadStyle = 'highway';
      t.trafficLoad = 100;
    }
    const base = computeEconomyBreakdown(w, civ).goldPerTick;
    expect(w.applyToolToTiles('civ_service_plaza', [{ x: 40, y: 41 }]).appliedCount).toBe(1);
    evaluateCitySystems(w);
    const plaza = w.tiles[41][40];
    expect(plaza.roadConnected).toBeFalsy();
    // Unconnected: the plaza is closed and earns no traffic Gold. A plaza far from the highway (no traffic income
    // at all) is the control; the economy re-evaluates connectivity itself.
    const closed = computeEconomyBreakdown(w, civ).goldPerTick;
    plaza.structure = 'none';
    w.tiles[55][55].structure = 'service_plaza';
    w.tiles[55][55].buildProgress = 100;
    w.tiles[55][55].ownerCivId = civ.id;
    const control = computeEconomyBreakdown(w, civ).goldPerTick;
    // The plaza's own income (servicePlazaGoldAt) would be >= ~2.7 Gold here (1 base + 100 load / 60). The control sits
    // elsewhere, and location-dependent economy terms (water reach, jobs, spatial supply, and the neighbourhood
    // staffing step that flips 0.90 / 0.93 with the job count) shift the total by up to ~0.7, so compare with a
    // tolerance well below one plaza's income instead of exact equality.
    expect(Math.abs(closed - control)).toBeLessThan(1.2);
    expect(closed).toBeGreaterThanOrEqual(base);
  });
});

describe('service plaza income is bounded', () => {
  it('drag placement is disabled and plazas keep a minimum spacing', () => {
    expect(TOOL_DEFS.civ_service_plaza.dragLine).toBe(false);
    const w = arena();
    for (let x = 36; x <= 56; x++) {
      const t = w.tiles[40][x];
      t.structure = 'road';
      t.roadStyle = 'highway';
      t.trafficLoad = 100;
    }
    const coords = [];
    for (let x = 37; x <= 55; x++) coords.push({ x, y: 41 });
    const res = w.applyToolToTiles('civ_service_plaza', coords);
    // Chebyshev spacing of 3: x = 37, 40, 43, 46, 49, 52, 55 at most
    expect(res.appliedCount).toBe(7);
    expect(w.applyToolToTiles('civ_service_plaza', [{ x: 38, y: 39 }]).appliedCount).toBe(0);
  });

  it('plazas sharing a highway split its traffic instead of each counting it in full', () => {
    const w = arena();
    for (let x = 36; x <= 56; x++) {
      const t = w.tiles[40][x];
      t.structure = 'road';
      t.roadStyle = 'highway';
      t.trafficLoad = 100;
    }
    w.tiles[41][40].structure = 'service_plaza';
    const single = servicePlazaGoldAt(w.tiles, 40, 41);
    expect(single).toBe(6);
    // Pack plazas along the whole highway, bypassing the placement spacing rule (e.g. old saves)
    let total = 0;
    for (let x = 37; x <= 55; x++) w.tiles[41][x].structure = 'service_plaza';
    for (let x = 37; x <= 55; x++) total += servicePlazaGoldAt(w.tiles, x, 41);
    // 19 plazas used to be worth 114 Gold; sharing keeps the row near the road's own traffic (21 tiles x 100 / 60)
    expect(total).toBeLessThan(45);
    expect(total / 19).toBeLessThan(single);
  });

  it('a lone plaza on a busy highway still pays about what it did before', () => {
    const w = arena();
    for (let dy = -1; dy <= 1; dy++) {
      const t = w.tiles[40 + dy][41];
      t.structure = 'road';
      t.roadStyle = 'highway';
      t.trafficLoad = 100;
    }
    w.tiles[40][40].structure = 'service_plaza';
    expect(servicePlazaGoldAt(w.tiles, 40, 40)).toBe(6);
    expect(STRUCTURE_DEFS.service_plaza).toBeDefined();
  });
});
