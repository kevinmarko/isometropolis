/**
 * A cargo ship with no reachable trade target used to run findCargoShipTargets (a water BFS over up to the whole map)
 * on every realtime frame: its 2 s retry timer was set but never read. These tests count the BFS calls.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Maritime from '../sim/maritime.ts';

const bfs = vi.hoisted(() => ({ calls: 0 }));
vi.mock('../sim/maritime.ts', async (importOriginal) => {
  const real = await importOriginal<typeof Maritime>();
  return {
    ...real,
    findCargoShipTargets: (...args: Parameters<typeof real.findCargoShipTargets>) => {
      bfs.calls++;
      return real.findCargoShipTargets(...args);
    },
  };
});

import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { CARGO_SHIP_RETRY_S, stepUnitsRealtime } from '../sim/units.ts';
import { MAP_SIZE, type Tile, type UnitAgent } from '../types.ts';

const DT = 1 / 60;

function setSt(world: WorldState, x: number, y: number, st: Tile['structure'], civId: number): Tile {
  const t = world.tiles[y][x];
  t.ownerCivId = civId;
  t.structure = st;
  t.structureEra = 2;
  t.level = 1;
  t.maxHp = STRUCTURE_DEFS[st].maxHp;
  t.hp = t.maxHp;
  t.buildProgress = 100;
  return t;
}

/** All land, one enclosed pond x 30..45, y 30..35 (no map edge), and civ 1's 2x2 cargo seaport on its west shore. */
function harborWorld(): { world: WorldState; ship: UnitAgent } {
  const world = new WorldState('living_pantheon', 2026);
  world.infiniteMana = true;
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      const pond = x >= 30 && x <= 45 && y >= 30 && y <= 35;
      t.elevation = pond ? 0 : 1;
      t.terrain = pond ? 'water' : 'grass';
      t.ownerCivId = null;
      t.structure = 'none';
      t.buildProgress = 100;
      t.blockaded = false;
      t.drawbridgeOpen = false;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }
  const civ1 = world.civs[0];
  for (let dy = 0; dy < 2; dy++) {
    for (let dx = 0; dx < 2; dx++) {
      const t = setSt(world, 28 + dx, 31 + dy, 'cargo_seaport', civ1.id);
      t.multiTileOrigin = { x: 28, y: 31 };
      t.multiTileSize = { w: 2, h: 2 };
    }
  }
  world.units = [];
  const ship = world.spawnUnit({
    role: 'cargo_ship',
    civId: civ1.id,
    x: 30.5,
    y: 31.5,
    tx: 30.5,
    ty: 31.5,
    state: 'idle',
    homeX: 28,
    homeY: 31,
    carryType: 'none',
    carryAmount: 0,
    hp: 150,
    maxHp: 150,
    attack: 0,
    cooldown: 0,
    era: 2,
    animPhase: 0,
    stateTimer: 0,
  });
  return { world, ship };
}

/** Civ 2's dock on the pond's east shore, at peace with civ 1. */
function addForeignDock(world: WorldState): void {
  const [civ1, civ2] = world.civs;
  civ1.relations[civ2.id] = 'trade';
  civ2.relations[civ1.id] = 'trade';
  setSt(world, 46, 33, 'dock', civ2.id);
}

describe('cargo ship retry cadence', () => {
  beforeEach(() => {
    bfs.calls = 0;
  });

  it('a ship with nowhere to go searches once per retry interval, not every frame', () => {
    const { world, ship } = harborWorld();
    stepUnitsRealtime(world, DT);
    expect(bfs.calls).toBe(1);
    expect(ship.state).toBe('idle');
    expect(ship.railDestX).toBeUndefined();

    // Just under one retry interval: no further search (it used to search on all of these frames).
    const framesPerRetry = Math.round(CARGO_SHIP_RETRY_S / DT);
    for (let i = 0; i < framesPerRetry - 2; i++) stepUnitsRealtime(world, DT);
    expect(bfs.calls).toBe(1);
    expect(ship.hp).toBeGreaterThan(0);

    // Past it: exactly one more search, then quiet again.
    for (let i = 0; i < 4; i++) stepUnitsRealtime(world, DT);
    expect(bfs.calls).toBe(2);
    for (let i = 0; i < framesPerRetry - 6; i++) stepUnitsRealtime(world, DT);
    expect(bfs.calls).toBe(2);
  });

  it('a ship stuck in "move" with no destination also falls back to the timed retry', () => {
    const { world, ship } = harborWorld();
    ship.state = 'move'; // as the showcase spawns its harbor ship
    ship.stateTimer = 4;
    stepUnitsRealtime(world, DT);
    expect(bfs.calls).toBe(1);
    expect(ship.state).toBe('idle');
    for (let i = 0; i < 60; i++) stepUnitsRealtime(world, DT);
    expect(bfs.calls).toBe(1);
  });

  it('a ship with a reachable partner port still sets sail on its first step', () => {
    const { world, ship } = harborWorld();
    addForeignDock(world);
    stepUnitsRealtime(world, DT);
    expect(bfs.calls).toBe(1);
    expect(ship.state).toBe('move');
    expect(ship.railDestX).toBe(45);
    expect(ship.railDestY).toBe(33);
  });

  it('a partner port that appears later is found within one retry interval', () => {
    const { world, ship } = harborWorld();
    stepUnitsRealtime(world, DT);
    expect(ship.state).toBe('idle');
    addForeignDock(world);
    let frames = 0;
    while (ship.state === 'idle' && frames < 600) {
      stepUnitsRealtime(world, DT);
      frames++;
    }
    expect(ship.state).toBe('move');
    expect(frames * DT).toBeLessThanOrEqual(CARGO_SHIP_RETRY_S + 2 * DT);
    expect(bfs.calls).toBe(2);
  });
});
