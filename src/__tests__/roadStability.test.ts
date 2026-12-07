import { describe, expect, it } from 'vitest';
import { linkDisconnectedRoadIslands } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { AI_WIDE_ROAD_MIN, AI_WIDE_ROAD_SHARE, isThroughRoad, wideRoadRoom } from '../sim/roadWidening.ts';
import type { RoadStyle, Tile } from '../types.ts';

const ALL_STYLES: RoadStyle[] = [
  'street',
  'dirt',
  'cobble',
  'one_way',
  'tree_avenue',
  'bike_green',
  'bus_tram',
  'bus_lane',
  'avenue_4lane',
  'highway',
  'highway_elevated',
];

const X0 = 20;
const Y0 = 20;

function flatWorld(): WorldState {
  const world = new WorldState();
  world.infiniteMana = true;
  for (let y = Y0; y <= Y0 + 24; y++) {
    for (let x = X0; x <= X0 + 40; x++) {
      const t = world.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = world.getChosenCiv().id;
    }
  }
  return world;
}

function putRoad(world: WorldState, x: number, y: number, style: RoadStyle, level: 1 | 2 | 3 | 4): void {
  const t = world.tiles[y][x];
  t.structure = 'road';
  t.roadStyle = style;
  t.level = level;
  t.buildProgress = 100;
  t.roadCondition = 100;
}

/** Pins a tile's traffic load: the city pass rewrites the field every tick, so a getter holds it at `value`. */
function pinTrafficLoad(world: WorldState, x: number, y: number, value: number): void {
  Object.defineProperty(world.tiles[y][x], 'trafficLoad', {
    get: () => value,
    set: () => {},
    configurable: true,
    enumerable: true,
  });
}

describe('roads never change by themselves', () => {
  it('roads keep structure, style and level across serialize/deserialize', () => {
    const world = flatWorld();
    const expected: { x: number; y: number; style: RoadStyle; level: number }[] = [];
    let i = 0;
    for (const style of ALL_STYLES) {
      for (const level of [1, 2, 3, 4] as const) {
        const x = X0 + 2 + (i % 20) * 2;
        const y = Y0 + 2 + Math.floor(i / 20) * 2;
        putRoad(world, x, y, style, level);
        expected.push({ x, y, style, level });
        i++;
      }
    }
    const loaded = WorldState.deserialize(world.serialize());
    for (const e of expected) {
      const t = loaded.tiles[e.y][e.x];
      expect(t.structure, `${e.x},${e.y}`).toBe('road');
      expect(t.roadStyle, `${e.x},${e.y}`).toBe(e.style);
      expect(t.level, `${e.x},${e.y}`).toBe(e.level);
    }
  });

  // The old widening upgraded one road per civ per tick at a 20-35% chance, so with ~30 candidate roads it fired within
  // the first few ticks; 25 ticks is a wide margin. A full-world tick costs ~250 ms, so keep the loops short and yield
  // between ticks (a single test that runs for a minute without yielding times out CI's worker).
  it("heavy traffic never restyles the player's roads", { timeout: 120_000 }, async () => {
    const world = flatWorld();
    const civ = world.getChosenCiv();
    civ.era = 3;
    const th = world.tiles[Y0 + 1][X0 + 1];
    th.structure = 'town_hall';
    th.buildProgress = 100;
    const roads: { x: number; y: number; style: RoadStyle; level: number }[] = [];
    const styles: RoadStyle[] = ['street', 'cobble', 'tree_avenue', 'bus_tram', 'avenue_4lane'];
    for (let x = X0 + 3; x < X0 + 33; x++) {
      const level = x % 2 === 0 ? 2 : 3;
      const style = styles[x % styles.length];
      putRoad(world, x, Y0 + 4, style, level);
      pinTrafficLoad(world, x, Y0 + 4, 95);
      roads.push({ x, y: Y0 + 4, style, level });
    }
    for (let n = 0; n < 25; n++) {
      civ.stone = 100000;
      civ.gold = 100000;
      world.stepWorldTick();
      await yieldToEventLoop();
    }
    for (const r of roads) {
      const t = world.tiles[r.y][r.x];
      expect(t.structure, `${r.x}`).toBe('road');
      expect(t.roadStyle, `${r.x}`).toBe(r.style);
      expect(t.level, `${r.x}`).toBe(r.level);
    }
  });

  it('other civs still widen under load but are never given a highway', { timeout: 120_000 }, async () => {
    const world = flatWorld();
    const ai = world.civs.find((c) => c.id !== world.chosenCivId && c.isAlive);
    expect(ai).toBeDefined();
    if (!ai) return;
    ai.era = 3;
    for (let y = Y0; y <= Y0 + 24; y++) {
      for (let x = X0; x <= X0 + 40; x++) world.tiles[y][x].ownerCivId = ai.id;
    }
    const xs: number[] = [];
    for (let x = X0 + 3; x < X0 + 33; x++) {
      putRoad(world, x, Y0 + 4, 'street', x % 2 === 0 ? 2 : 3);
      pinTrafficLoad(world, x, Y0 + 4, 99);
      xs.push(x);
    }
    let widened = 0;
    for (let n = 0; n < 8; n++) {
      ai.stone = 100000;
      ai.gold = 100000;
      world.stepWorldTick();
      await yieldToEventLoop();
    }
    for (const x of xs) {
      const t = world.tiles[Y0 + 4][x];
      if (t.structure !== 'road') continue;
      expect(t.roadStyle).not.toBe('highway');
      expect(t.roadStyle).not.toBe('highway_elevated');
      if (t.roadStyle !== 'street') widened++;
    }
    expect(widened).toBeGreaterThan(0);
  });

  it('a computer-run civ only gets a few wide main roads, never a whole grid of them', () => {
    const world = flatWorld();
    const roads: Tile[] = [];
    for (let y = Y0 + 2; y <= Y0 + 20; y += 3) {
      for (let x = X0 + 2; x < X0 + 40; x++) {
        putRoad(world, x, y, 'street', 1);
        roads.push(world.tiles[y][x]);
      }
    }
    const civId = world.getChosenCiv().id;
    const allowed = Math.max(AI_WIDE_ROAD_MIN, Math.floor(roads.length * AI_WIDE_ROAD_SHARE));
    expect(wideRoadRoom(roads).get(civId)).toBe(allowed);
    for (let i = 0; i < allowed; i++) roads[i].roadStyle = 'avenue_4lane';
    expect(wideRoadRoom(roads).get(civId)).toBe(0);
    // dead ends and corners stay small streets
    expect(isThroughRoad(world.tiles, X0 + 2, Y0 + 2)).toBe(false);
    expect(isThroughRoad(world.tiles, X0 + 3, Y0 + 2)).toBe(true);
  });

  it('link roads never copy a highway style', () => {
    const world = flatWorld();
    const civ = world.getChosenCiv();
    // Connected highway tile, a 1-tile gap, then a disconnected island road.
    for (const style of ['highway', 'highway_elevated'] as const) {
      const y = style === 'highway' ? Y0 + 4 : Y0 + 12;
      putRoad(world, X0 + 5, y, style, 3);
      world.tiles[y][X0 + 5].roadConnected = true;
      putRoad(world, X0 + 7, y, style, 3);
      world.tiles[y][X0 + 7].roadConnected = false;
      world.tiles[y][X0 + 7].ownerCivId = civ.id;
      const gap = world.tiles[y][X0 + 6];
      expect(gap.structure).toBe('none');
    }
    const linked = linkDisconnectedRoadIslands(world, civ.id, 8);
    expect(linked).toBeGreaterThan(0);
    for (const y of [Y0 + 4, Y0 + 12]) {
      const gap = world.tiles[y][X0 + 6];
      expect(gap.structure).toBe('road');
      expect(gap.roadStyle).not.toBe('highway');
      expect(gap.roadStyle).not.toBe('highway_elevated');
    }
  });
});
