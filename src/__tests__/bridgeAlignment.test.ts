import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { inferBridgeAxisDir } from '../sim/roadPlanner.ts';
import { getBridgeSpanInfo } from '../render3d/roads/splines.ts';

function setup() {
  const world = new WorldState('living_pantheon', 2026);
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  civ.autoBuild = false;
  civ.era = 3;
  return { world, civ };
}

/** Land block with an optional set of water tiles cut into it. */
function land(world: WorldState, x0: number, x1: number, y0: number, y1: number, water: Array<[number, number]> = []): void {
  const civ = world.getChosenCiv().id;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = world.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.structure = 'none';
      t.roadStyle = undefined;
      t.zone = 'none';
      t.ownerCivId = civ;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }
  for (const [x, y] of water) {
    const t = world.tiles[y][x];
    t.elevation = 0;
    t.terrain = 'water';
  }
}

describe('bridge alignment', () => {
  it('a one-tile river crossed north-south gets a north-south deck (not the east-west default)', () => {
    const { world } = setup();
    const water: Array<[number, number]> = [];
    for (let x = 58; x <= 62; x++) water.push([x, 100]);
    land(world, 58, 62, 96, 104, water);
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: 60, y: 97 }, end: { x: 60, y: 103 }, straightLock: true });
    world.applyCorridorPlan(plan, { tool: 'civ_road' });
    const deck = world.tiles[100][60];
    expect(deck.structure).toBe('bridge');
    expect([0, 4]).toContain(deck.roadDir);
    expect(getBridgeSpanInfo(world.tiles, 60, 100).axis).toBe('NS');
    // both shore tiles carry road so the abutments meet something
    expect(world.tiles[99][60].structure).toBe('road');
    expect(world.tiles[101][60].structure).toBe('road');
  });

  it('a one-tile river crossed east-west still gets an east-west deck', () => {
    const { world } = setup();
    const water: Array<[number, number]> = [];
    for (let y = 108; y <= 112; y++) water.push([60, y]);
    land(world, 56, 64, 108, 112, water);
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: 57, y: 110 }, end: { x: 63, y: 110 }, straightLock: true });
    world.applyCorridorPlan(plan, { tool: 'civ_road' });
    expect(world.tiles[110][60].structure).toBe('bridge');
    expect([2, 6]).toContain(world.tiles[110][60].roadDir);
  });

  it('a diagonal drag across water is laid as an orthogonal bridge, never corner-touching decks', () => {
    const { world } = setup();
    const water: Array<[number, number]> = [];
    for (let x = 70; x <= 90; x++) for (let y = 120; y <= 122; y++) water.push([x, y]);
    land(world, 70, 90, 116, 126, water);
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: 72, y: 117 }, end: { x: 78, y: 123 }, straightLock: true });
    expect(plan.mode).not.toBe('diagonal_45');
    for (let i = 1; i < plan.coords.length; i++) {
      const a = plan.coords[i - 1];
      const b = plan.coords[i];
      expect(Math.abs(b.x - a.x) + Math.abs(b.y - a.y)).toBe(1);
    }
    world.applyCorridorPlan(plan, { tool: 'civ_road' });
    for (const c of plan.coords) {
      const t = world.tiles[c.y][c.x];
      if (t.structure === 'bridge') expect([0, 2, 4, 6]).toContain(t.roadDir);
    }
  });

  it('a diagonal drag over dry land stays diagonal', () => {
    const { world } = setup();
    land(world, 70, 90, 130, 145);
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: 72, y: 131 }, end: { x: 78, y: 137 }, straightLock: true });
    expect(plan.mode).toBe('diagonal_45');
  });

  it('inferBridgeAxisDir follows the shore road, and prefers a crossing with land on both sides', () => {
    const { world } = setup();
    land(world, 70, 76, 150, 156, [[73, 153]]);
    // road only to the north and south
    world.tiles[152][73].structure = 'road';
    world.tiles[154][73].structure = 'road';
    expect(inferBridgeAxisDir(world.tiles, 73, 153)).toBe(4);
    world.tiles[152][73].structure = 'none';
    world.tiles[154][73].structure = 'none';
    world.tiles[153][72].structure = 'road';
    world.tiles[153][74].structure = 'road';
    expect(inferBridgeAxisDir(world.tiles, 73, 153)).toBe(2);
  });
});

describe('L-shaped bridge corner', () => {
  /** Stamp bridge tiles of one group; deck tiles sit over water. */
  function stamp(world: WorldState, coords: Array<[number, number]>, groupId: number): void {
    for (const [x, y] of coords) {
      const t = world.tiles[y][x];
      t.elevation = 0;
      t.terrain = 'water';
      t.structure = 'bridge';
      t.bridgeKind = 'steel_truss';
      t.bridgeGroupId = groupId;
    }
  }

  it('the bend tile of an L bridge joins both legs even though the long leg out-runs the short one', () => {
    const { world } = setup();
    land(world, 58, 70, 96, 108);
    // long east-west leg (7 tiles) turning south at x=66 for a short 3-tile leg
    const coords: Array<[number, number]> = [];
    for (let x = 60; x <= 66; x++) coords.push([x, 100]);
    for (let y = 101; y <= 103; y++) coords.push([66, y]);
    stamp(world, coords, 9001);

    const corner = getBridgeSpanInfo(world.tiles, 66, 100);
    // run lengths alone would call this EW; the arms say it turns from west to south
    expect(corner.axis).toBe('EW');
    expect(corner.cornerArms).toBeDefined();
    expect([...corner.cornerArms!].sort()).toEqual([4, 6]);

    // straight tiles on either leg are not corners
    for (const [x, y] of [[60, 100], [63, 100], [65, 100], [66, 101], [66, 102]]) {
      expect(getBridgeSpanInfo(world.tiles, x, y).cornerArms).toBeUndefined();
    }
    // the short leg's own axis is north-south
    expect(getBridgeSpanInfo(world.tiles, 66, 102).axis).toBe('NS');
  });

  it('a straight 2-wide bridge has no corner tiles', () => {
    const { world } = setup();
    land(world, 58, 70, 110, 118);
    const coords: Array<[number, number]> = [];
    for (let x = 60; x <= 65; x++) coords.push([x, 112], [x, 113]);
    stamp(world, coords, 9002);
    for (const [x, y] of coords) expect(getBridgeSpanInfo(world.tiles, x, y).cornerArms).toBeUndefined();
  });
});
