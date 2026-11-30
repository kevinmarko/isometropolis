import { describe, expect, it } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { CONGESTED_TRAFFIC_LOAD } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { roadSpec } from '../sim/roadSpec.ts';
import type { RoadStyle } from '../types.ts';

const X0 = 20;
const Y0 = 20;
const X1 = 50;
const Y1 = 44;

function flatWorld(): { world: WorldState; civId: number } {
  const world = new WorldState();
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  for (let y = Y0; y <= Y1; y++) {
    for (let x = X0; x <= X1; x++) {
      const t = world.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.ownerCivId = civ.id;
      t.zone = 'none';
      t.pollution = 0;
      t.roadCondition = 100;
    }
  }
  // Town hall anchors the network; a spine road at x=22 links every horizontal street to it.
  const th = world.tiles[Y0 + 2][X0 + 2];
  th.structure = 'town_hall';
  th.buildProgress = 100;
  return { world, civId: civ.id };
}

function road(world: WorldState, x: number, y: number, style: RoadStyle = 'street', level: 1 | 2 | 3 = 1): void {
  const t = world.tiles[y][x];
  t.structure = 'road';
  t.roadStyle = style;
  t.level = level;
  t.buildProgress = 100;
}

function spine(world: WorldState, y1: number): void {
  for (let y = Y0 + 3; y <= y1; y++) road(world, X0 + 2, y);
}

function apartment(world: WorldState, x: number, y: number): void {
  const t = world.tiles[y][x];
  t.structure = 'apartment';
  t.level = 3;
  t.buildProgress = 100;
}

function load(world: WorldState, x: number, y: number): number {
  return world.tiles[y][x].trafficLoad ?? 0;
}

describe('road traffic load (workstream B)', () => {
  it('puts a building load on its nearest road, not the first road in scan order', () => {
    const { world } = flatWorld();
    // Two parallel streets; the building sits right next to the lower one (y=34) and 2 tiles from the upper (y=31).
    spine(world, 34);
    for (let x = X0 + 2; x <= 40; x++) {
      road(world, x, 31);
      road(world, x, 34);
    }
    apartment(world, 35, 33 + 0); // footprint y=33: road y=34 is adjacent (1), road y=31 is 2 away
    evaluateCitySystems(world);
    expect(world.tiles[34][35].roadConnected).toBe(true);
    expect(load(world, 35, 34)).toBeGreaterThan(0);
    // The farther street (first in scan order) gets nothing from this building.
    expect(load(world, 35, 31)).toBe(0);
  });

  it('stamps the same total load however many roads are nearby', () => {
    const sumNear = (world: WorldState): number => {
      let s = 0;
      for (let y = 28; y <= 40; y++) for (let x = 30; x <= 40; x++) if (world.tiles[y][x].structure === 'road') s += load(world, x, y);
      return s;
    };
    // Case A: a single street beside the building.
    const a = flatWorld();
    spine(a.world, 34);
    for (let x = X0 + 2; x <= 40; x++) road(a.world, x, 34);
    apartment(a.world, 35, 33);
    evaluateCitySystems(a.world);

    // Case B: the same street plus a crowd of extra roads within two tiles of the building.
    const b = flatWorld();
    spine(b.world, 34);
    for (let x = X0 + 2; x <= 40; x++) road(b.world, x, 34);
    for (let x = 30; x <= 40; x++) road(b.world, x, 31);
    for (let y = 31; y <= 34; y++) road(b.world, 33, y);
    for (let y = 31; y <= 34; y++) road(b.world, 37, y);
    apartment(b.world, 35, 33);
    evaluateCitySystems(b.world);

    const sa = sumNear(a.world);
    const sb = sumNear(b.world);
    expect(sa).toBeGreaterThan(0);
    // Rounding to whole load points per tile is the only allowed difference.
    expect(Math.abs(sa - sb)).toBeLessThanOrEqual(3);
  });

  it('gives a disconnected road zero load, with no floor', () => {
    const { world } = flatWorld();
    // An island street with a building, nowhere near any network anchor.
    for (let x = 40; x <= 46; x++) road(world, x, 40);
    apartment(world, 43, 41);
    evaluateCitySystems(world);
    for (let x = 40; x <= 46; x++) {
      expect(world.tiles[40][x].roadConnected).toBeFalsy();
      expect(load(world, x, 40)).toBe(0);
    }
  });

  it('does not load roads that belong to another civ', () => {
    const { world, civId } = flatWorld();
    spine(world, 34);
    for (let x = X0 + 2; x <= 40; x++) road(world, x, 34);
    apartment(world, 35, 33);
    const other = world.civs.find((c) => c.id !== civId);
    expect(other).toBeDefined();
    world.tiles[34][35].ownerCivId = other!.id;
    evaluateCitySystems(world);
    expect(load(world, 35, 34)).toBe(0);
  });

  it('widening a road to level 2 raises its capacity and lowers its load', () => {
    const lv1 = roadSpec({ structure: 'road', roadStyle: 'avenue_4lane', level: 1 });
    const lv2 = roadSpec({ structure: 'road', roadStyle: 'avenue_4lane', level: 2 });
    expect(lv2.capacity).toBeGreaterThan(lv1.capacity);
    expect(roadSpec({ structure: 'road', roadStyle: 'tree_avenue', level: 2 }).capacity).toBeGreaterThan(
      roadSpec({ structure: 'road', roadStyle: 'tree_avenue', level: 1 }).capacity
    );

    const build = (level: 1 | 2 | 3): WorldState => {
      const { world } = flatWorld();
      spine(world, 34);
      for (let x = X0 + 2; x <= 40; x++) road(world, x, 34, 'avenue_4lane', level);
      apartment(world, 35, 33);
      apartment(world, 36, 35);
      evaluateCitySystems(world);
      return world;
    };
    const w1 = build(1);
    const w2 = build(2);
    expect(load(w1, 35, 34)).toBeGreaterThan(load(w2, 35, 34));
    expect(load(w2, 35, 34)).toBeGreaterThan(0);
  });

  it('exports one congestion threshold used by the report', () => {
    expect(CONGESTED_TRAFFIC_LOAD).toBe(70);
  });
});
