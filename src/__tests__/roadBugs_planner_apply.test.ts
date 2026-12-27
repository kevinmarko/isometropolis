import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

// Repro tests for the road drag planner / applyCorridorPlan. it.fails = bug confirmed; flips when fixed.

function strip(world: WorldState, x0: number, x1: number, y: number): void {
  const civ = world.getChosenCiv().id;
  for (let yy = y - 2; yy <= y + 2; yy++) {
    for (let xx = x0 - 1; xx <= x1 + 1; xx++) {
      const t = world.tiles[yy][xx];
      t.elevation = 1;
      t.terrain = 'grass';
      t.structure = 'none';
      t.roadStyle = undefined;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.ownerCivId = civ;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }
}

function setup(infinite: boolean, era = 2) {
  const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
  world.infiniteMana = infinite;
  const civ = world.getChosenCiv();
  civ.autoBuild = false;
  civ.era = era as 1 | 2 | 3;
  civ.wood = 5000;
  civ.stone = 5000;
  civ.gold = 5000;
  return { world, civ };
}

function lake(world: WorldState, x0: number, x1: number, y: number, terrain: 'water' | 'deep_water' = 'water'): void {
  for (let x = x0; x <= x1; x++) {
    const t = world.tiles[y][x];
    t.elevation = 0;
    t.terrain = terrain;
  }
}

describe('applyCorridorPlan bugs', () => {
  it('charges plan.cost for tiles skipped (foreign-owned) instead of only built tiles', () => {
    const { world, civ } = setup(false);
    strip(world, 40, 49, 60);
    world.tiles[60][44].ownerCivId = civ.id + 1;
    world.tiles[60][44].structure = 'house';
    world.setRoadStyle('cobble');
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: 40, y: 60 }, end: { x: 49, y: 60 }, straightLock: true });
    const before = civ.wood + civ.stone + civ.gold;
    const res = world.applyCorridorPlan(plan, { tool: 'civ_road' });
    const spent = before - (civ.wood + civ.stone + civ.gold);
    expect(res.appliedCount).toBe(9);
    expect(spent).toBeLessThan(plan.cost.wood + plan.cost.stone + plan.cost.gold);
  });

  it('does not overwrite own town hall with road', () => {
    const { world, civ } = setup(true);
    strip(world, 40, 49, 62);
    const t = world.tiles[62][44];
    t.structure = 'town_hall';
    t.ownerCivId = civ.id;
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: 40, y: 62 }, end: { x: 49, y: 62 }, straightLock: true });
    world.applyCorridorPlan(plan, { tool: 'civ_road' });
    expect(world.tiles[62][44].structure).toBe('town_hall');
  });

  it('clears zone on tiles turned into road (standard path does)', () => {
    const { world, civ } = setup(true);
    strip(world, 40, 49, 64);
    const t = world.tiles[64][44];
    t.zone = 'residential';
    t.ownerCivId = civ.id;
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: 40, y: 64 }, end: { x: 49, y: 64 }, straightLock: true });
    world.applyCorridorPlan(plan, { tool: 'civ_road' });
    expect(world.tiles[64][44].structure).toBe('road');
    expect(world.tiles[64][44].zone).toBe('none');
  });

  it('enforces road style era gate on the corridor path (highway style in era 1)', () => {
    const { world } = setup(false, 1);
    strip(world, 40, 49, 66);
    world.setRoadStyle('highway'); // minEra 3
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: 40, y: 66 }, end: { x: 49, y: 66 }, straightLock: true });
    const res = world.applyCorridorPlan(plan, { tool: 'civ_road' });
    expect(res.appliedCount).toBe(0);
  });

  it('enforces bridge kind era gate (suspension in era 1)', () => {
    const { world } = setup(false, 1);
    strip(world, 40, 49, 68);
    lake(world, 43, 46, 68);
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: 40, y: 68 }, end: { x: 49, y: 68 }, straightLock: true });
    world.applyCorridorPlan(plan, { tool: 'civ_road', bridgeKind: 'suspension' });
    expect(world.tiles[68][44].structure).not.toBe('bridge');
  });

  it('enforces bridge maxSpan (trestle max 6, 9-tile span)', () => {
    const { world } = setup(true);
    strip(world, 40, 59, 70);
    lake(world, 43, 51, 70);
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: 40, y: 70 }, end: { x: 55, y: 70 }, straightLock: true });
    world.applyCorridorPlan(plan, { tool: 'civ_road', bridgeKind: 'wooden_trestle' });
    expect(world.tiles[70][47].structure).not.toBe('bridge');
  });

  it('enforces allowDeepWater (trestle over deep_water)', () => {
    const { world } = setup(true);
    strip(world, 40, 49, 72);
    lake(world, 43, 45, 72, 'deep_water');
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: 40, y: 72 }, end: { x: 49, y: 72 }, straightLock: true });
    world.applyCorridorPlan(plan, { tool: 'civ_road', bridgeKind: 'wooden_trestle' });
    expect(world.tiles[72][44].structure).not.toBe('bridge');
  });

  it('enforces allowRail (rail over water with drawbridge kind)', () => {
    const { world } = setup(true);
    strip(world, 40, 49, 74);
    lake(world, 43, 45, 74);
    const plan = world.planCorridor({ tool: 'civ_rail', start: { x: 40, y: 74 }, end: { x: 49, y: 74 }, straightLock: true });
    world.applyCorridorPlan(plan, { tool: 'civ_rail', bridgeKind: 'drawbridge' });
    expect(world.tiles[74][44].bridgeKind).not.toBe('drawbridge');
  });

  it('charges the bridge kind actually chosen, not the one the plan was priced with', () => {
    const { world, civ } = setup(false);
    strip(world, 40, 49, 76);
    lake(world, 43, 45, 76);
    // plan priced with default stone_arch (UI picks kind AFTER planning)
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: 40, y: 76 }, end: { x: 49, y: 76 }, straightLock: true });
    const g0 = civ.gold;
    world.applyCorridorPlan(plan, { tool: 'civ_road', bridgeKind: 'suspension' });
    // suspension costs 12 gold per water tile (36 for 3 tiles); stone arch only 2
    expect(g0 - civ.gold).toBeGreaterThanOrEqual(12 * 3);
  });

  it('keeps widened road level when a corridor drag crosses it (standard path widens)', () => {
    const { world } = setup(true);
    strip(world, 40, 49, 78);
    world.setRoadStyle('cobble');
    world.applyToolToTiles('civ_road', [{ x: 44, y: 78 }]);
    world.applyToolToTiles('civ_road', [{ x: 44, y: 78 }]); // widen to Lv2
    expect(world.tiles[78][44].level).toBe(2);
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: 40, y: 78 }, end: { x: 49, y: 78 }, straightLock: true });
    world.applyCorridorPlan(plan, { tool: 'civ_road' });
    expect(world.tiles[78][44].level).toBeGreaterThanOrEqual(2);
  });

  it('rail corridor across a road bridge keeps the road bridge (crossing)', () => {
    const { world } = setup(true);
    strip(world, 40, 49, 80);
    lake(world, 43, 45, 80);
    world.setRoadStyle('cobble');
    world.applyToolToTiles('civ_road', [43, 44, 45].map((x) => ({ x, y: 80 })));
    expect(world.tiles[80][44].structure).toBe('bridge');
    strip(world, 44, 44, 76);
    strip(world, 44, 44, 84);
    const plan = world.planCorridor({ tool: 'civ_rail', start: { x: 44, y: 76 }, end: { x: 44, y: 84 }, straightLock: true });
    world.applyCorridorPlan(plan, { tool: 'civ_rail' });
    expect(world.tiles[80][44].structure).toBe('bridge');
  });
});

describe('planner shape / truncation / bridge-end bugs', () => {
  it('a drag that ends in water does not leave a bridge stub with no landing', () => {
    const { world } = setup(true);
    strip(world, 40, 49, 90);
    lake(world, 46, 55, 90);
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: 40, y: 90 }, end: { x: 50, y: 90 }, straightLock: true });
    world.applyCorridorPlan(plan, { tool: 'civ_road' });
    expect(world.tiles[90][50].structure).not.toBe('bridge');
  });

  it('long diagonal drag is not silently truncated at 96 tiles', () => {
    const { world } = setup(true);
    for (let i = 0; i <= 120; i++) {
      const t = world.tiles[20 + i][20 + i];
      t.elevation = 1;
      t.terrain = 'grass';
      t.structure = 'none';
    }
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: 20, y: 20 }, end: { x: 140, y: 140 }, straightLock: true });
    expect(plan.coords.length).toBe(121);
  });

  it('block ring bigger than 128 tiles is not silently truncated', () => {
    const { world } = setup(true);
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: 20, y: 20 }, end: { x: 70, y: 70 }, blockRing: true });
    expect(plan.coords.length).toBe(200);
  });
});
