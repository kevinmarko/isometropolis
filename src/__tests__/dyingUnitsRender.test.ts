import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { MAP_SIZE, type UnitAgent, type VisualEffect } from '../types.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { PedestrianManager } from '../render3d/dynamic/pedestrians.ts';
import { TransitManager } from '../render3d/dynamic/transit.ts';
import type { DynamicEmitter } from '../render3d/dynamic/types.ts';

/**
 * A unit the sim has killed with a shot that is still in the air is kept in `WorldState.dyingUnits`; the 3D layer draws
 * it until the shot touches down. Draw it from that list and from nowhere else: a unit with no hit points in
 * `state.units` is never drawn.
 */

function world(): WorldState {
  const w = new WorldState();
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
    }
  }
  w.units = [];
  w.dyingUnits = [];
  w.effects = [];
  return w;
}

const soldier = (id: number, hp: number): UnitAgent =>
  ({ id, role: 'soldier', civId: 0, hp, maxHp: 100, x: 10.5, y: 10.5, tx: 10.5, ty: 10.5, state: 'idle', animPhase: 0 }) as unknown as UnitAgent;

/** An arrow at unit `unitId` that took `hp` off it, `share` (0..1) of the way through its life. */
const arrow = (unitId: number, hp: number, share = 0): VisualEffect => ({
  id: 1,
  type: 'projectile',
  projectileKind: 'arrow',
  x: 4.5,
  y: 10.5,
  x2: 10.5,
  y2: 10.5,
  timer: 0.4 * (1 - share),
  maxTimer: 0.4,
  hit: { unitId, hp },
});

function recorder(seen: string[]): DynamicEmitter {
  return {
    emitVehicle: (arch: string) => {
      seen.push(arch);
    },
    emitWake() {},
    emitTrailFromPoints() {},
    emitLight() {},
  } as unknown as DynamicEmitter;
}

/** The archetype of every unit body the people layer draws in one frame. */
function drawnBodies(w: WorldState): string[] {
  const seen: string[] = [];
  new PedestrianManager().update(w, getTerrainMeshCache(), 0.05, 1, 0, 10, 10, 40, recorder(seen));
  return seen;
}

/** The same for the vehicle layer, which owns airships (and ships, buses, trains). */
function drawnVehicles(w: WorldState): string[] {
  const seen: string[] = [];
  new TransitManager().update(w, getTerrainMeshCache(), 0.05, 1, 0, 10, 10, 40, recorder(seen));
  return seen;
}

describe('a unit killed by a shot is drawn until the shot lands', () => {
  it('draws a casualty while the shot that killed it is in the air', () => {
    const w = world();
    w.dyingUnits = [soldier(7, -5)];
    w.effects = [arrow(7, 25, 0.4)];
    expect(drawnBodies(w)).toEqual(['soldier']);
  });

  it('stops drawing it the moment the shot touches down', () => {
    const w = world();
    w.dyingUnits = [soldier(7, -5)];
    w.effects = [arrow(7, 25, 1)];
    expect(drawnBodies(w)).toEqual([]);
  });

  it('stops drawing it once the shot is gone, even before the sim has tidied the list', () => {
    const w = world();
    w.dyingUnits = [soldier(7, -5)];
    w.effects = [];
    expect(drawnBodies(w)).toEqual([]);
  });

  it('does not draw a casualty whose killing blow already landed (a sword) while an old arrow is still flying', () => {
    const w = world();
    w.dyingUnits = [soldier(7, -60)];
    w.effects = [arrow(7, 10, 0.4)];
    expect(drawnBodies(w)).toEqual([]);
  });

  it('never draws a dead unit that is still in the sim list', () => {
    const w = world();
    w.units = [soldier(7, -5)];
    w.effects = [arrow(7, 25, 0.4)];
    expect(drawnBodies(w)).toEqual([]);
  });

  it('still draws a live unit as before', () => {
    const w = world();
    w.units = [soldier(7, 40)];
    expect(drawnBodies(w)).toEqual(['soldier']);
  });
});

describe('a shot-down airship is drawn until the shot lands', () => {
  // Airships are drawn by the vehicle layer, not the people layer: it needs the same hold
  const airship = (id: number, hp: number): UnitAgent =>
    ({ id, role: 'airship', civId: 0, hp, maxHp: 100, x: 10.5, y: 10.5, tx: 12.5, ty: 10.5, state: 'idle', animPhase: 0 }) as unknown as UnitAgent;

  it('draws it while the shot that killed it is in the air, and not after it lands', () => {
    const w = world();
    w.dyingUnits = [airship(7, -5)];
    w.effects = [arrow(7, 25, 0.4)];
    expect(drawnVehicles(w)).toEqual(['airship']);
    w.effects = [arrow(7, 25, 1)];
    expect(drawnVehicles(w)).toEqual([]);
  });

  it('draws a live airship as before, and a soldier casualty is left to the people layer', () => {
    const w = world();
    w.units = [airship(7, 60)];
    expect(drawnVehicles(w)).toEqual(['airship']);
    const w2 = world();
    w2.dyingUnits = [soldier(8, -5)];
    w2.effects = [arrow(8, 25, 0.4)];
    expect(drawnVehicles(w2)).toEqual([]);
  });
});
