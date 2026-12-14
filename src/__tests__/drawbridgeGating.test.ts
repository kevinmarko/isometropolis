import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import {
  clearDrawbridgeLiftPhases,
  clearDrawbridgeVehicles,
  isDrawbridgeBlocked,
  isDrawbridgeLeafOccupied,
  mustStopForDrawbridge,
  setDrawbridgeLeafTile,
  setDrawbridgeLiftPhase,
} from '../render3d/dynamic/drawbridgeState.ts';
import { StreetLife3D } from '../render3d/dynamic/streetLife.ts';
import { TrafficManager } from '../render3d/dynamic/traffic.ts';
import type { DynamicEmitter } from '../render3d/dynamic/types.ts';
import { WorldState } from '../sim/engine.ts';
import { MAP_SIZE, type Tile } from '../types.ts';
import { resetTile } from './helpers/render3dProbe.ts';

const tile = (structure: string, open = false) => ({ structure, drawbridgeOpen: open }) as unknown as Tile;

describe('isDrawbridgeBlocked', () => {
  afterEach(() => clearDrawbridgeLiftPhases());

  it('falls back to the sim flag when no phase is published', () => {
    expect(isDrawbridgeBlocked(tile('drawbridge', true), 3, 4)).toBe(true);
    expect(isDrawbridgeBlocked(tile('drawbridge', false), 3, 4)).toBe(false);
  });

  it('stays blocked after the flag clears while the leaves are still raised', () => {
    setDrawbridgeLiftPhase(3, 4, 0.6);
    expect(isDrawbridgeBlocked(tile('drawbridge', false), 3, 4)).toBe(true);
  });

  it('unblocks once the published phase settles to 0', () => {
    setDrawbridgeLiftPhase(3, 4, 0.6);
    setDrawbridgeLiftPhase(3, 4, 0);
    expect(isDrawbridgeBlocked(tile('drawbridge', false), 3, 4)).toBe(false);
  });

  it('phase is per tile', () => {
    setDrawbridgeLiftPhase(3, 4, 1);
    expect(isDrawbridgeBlocked(tile('drawbridge', false), 5, 4)).toBe(false);
  });

  it('never blocks non-drawbridge tiles or missing tiles', () => {
    setDrawbridgeLiftPhase(3, 4, 1);
    expect(isDrawbridgeBlocked(tile('road', true), 3, 4)).toBe(false);
    expect(isDrawbridgeBlocked(undefined, 3, 4)).toBe(false);
  });
});

describe('mustStopForDrawbridge (3-tile span at x 5..7, leaf on the middle tile)', () => {
  afterEach(() => clearDrawbridgeLiftPhases());

  const raised = (): void => {
    for (const x of [5, 6, 7]) setDrawbridgeLiftPhase(x, 4, 1);
    setDrawbridgeLeafTile(6, 4);
  };
  const at = (x: number) => (x >= 5 && x <= 7 ? tile('drawbridge', true) : tile('road'));
  const stop = (from: number, to: number) => mustStopForDrawbridge(at(from), from, 4, at(to), to, 4);

  it('stops at the end of the span, and short of the leaf from either approach deck', () => {
    raised();
    expect(stop(4, 5)).toBe(true);
    expect(stop(8, 7)).toBe(true);
    expect(stop(5, 6)).toBe(true);
    expect(stop(7, 6)).toBe(true);
  });

  it('lets anyone on the leaf, or past it, drive off', () => {
    raised();
    expect(stop(6, 7)).toBe(false);
    expect(stop(6, 5)).toBe(false);
    expect(stop(7, 8)).toBe(false);
    expect(stop(5, 4)).toBe(false);
    expect(stop(6, 6)).toBe(false);
  });
});

describe('road vehicles stop before a raised leaf tile', () => {
  const ROW = 40;
  const LEAF = 39;
  const NOOP: DynamicEmitter = { emitVehicle() {}, emitWake() {}, emitTrailFromPoints() {}, emitLight() {} };

  afterEach(() => {
    clearDrawbridgeLiftPhases();
    delete (globalThis as { __wx?: unknown }).__wx;
  });

  interface Car {
    s: number;
    dir: 1 | -1;
    speed: number;
    routeIdx?: number;
    streamIdx?: number;
  }
  interface Spline {
    totalLen: number;
    sampleAt(s: number, out: Float64Array): void;
  }

  /** A street along row 40 with a 3-tile drawbridge at x 38..40, raised, its leaf on the middle tile. */
  function raisedBridge(): { world: WorldState; mesh: TerrainMeshCache } {
    const world = new WorldState();
    for (const row of world.tiles) for (const t of row) resetTile(t);
    for (let x = 20; x <= 60; x++) {
      const t = world.tiles[ROW][x];
      t.structure = 'road';
      t.roadStyle = 'street';
      t.level = 2;
      t.powered = true;
      t.roadCondition = 100;
    }
    for (let x = 38; x <= 40; x++) {
      const t = world.tiles[ROW][x];
      t.terrain = 'water';
      t.elevation = 0;
      t.structure = 'drawbridge';
      t.bridgeKind = 'drawbridge';
      t.bridgeGroupId = 3;
    }
    world.season = 'Summer';
    world.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    return { world, mesh };
  }

  function raise(world: WorldState): void {
    for (let x = 38; x <= 40; x++) {
      world.tiles[ROW][x].drawbridgeOpen = true;
      setDrawbridgeLiftPhase(x, ROW, 1);
    }
    setDrawbridgeLeafTile(LEAF, ROW);
  }

  /** Puts the car at x heading east, moving at `speed`. */
  function place(car: Car, spline: Spline, x: number, speed: number): () => number {
    const out = new Float64Array(8);
    let best = 0;
    let bestErr = Infinity;
    for (let s = 0; s <= spline.totalLen; s += 0.01) {
      spline.sampleAt(s, out);
      if (Math.abs(out[0] - x) < bestErr) {
        bestErr = Math.abs(out[0] - x);
        best = s;
      }
    }
    spline.sampleAt(best, out);
    car.s = best;
    car.dir = out[3] > 0 ? 1 : -1;
    car.speed = speed;
    return () => {
      spline.sampleAt(car.s, out);
      return out[0];
    };
  }

  /** Where one car that started at `x` is after two seconds, and the furthest it got. */
  function driveCar(x: number, speed: number): number {
    const { world, mesh } = raisedBridge();
    const tm = new TrafficManager();
    tm.update(world, mesh, 0.01, 0, 0, 39, ROW, 40, NOOP);
    const inner = tm as unknown as { agents: Car[]; streams: Array<{ spline: Spline }>; order: number[] };
    const car = inner.agents[0];
    // Only one car on the street, so nothing but the bridge holds it up (`order` indexes into `agents`)
    const alone = (): void => {
      inner.agents.splice(1);
      inner.order[0] = 0;
    };
    alone();
    raise(world);
    const where = place(car, inner.streams[car.streamIdx!].spline, x, speed);
    let furthest = where();
    for (let f = 0; f < 40; f++) {
      tm.update(world, mesh, 0.05, 1 + f * 0.05, 0, 39, ROW, 40, NOOP);
      alone();
      furthest = Math.max(furthest, where());
    }
    return furthest;
  }

  function drivePlow(x: number, speed: number): number {
    const { world, mesh: _mesh } = raisedBridge();
    (globalThis as { __wx?: unknown }).__wx = { season: 'Winter', snow: 1 };
    const sl = new StreetLife3D(new THREE.Group());
    sl.update(world, 0.01, 0, 0, 39, ROW, 40, NOOP);
    const inner = sl as unknown as { snowplows: Car[]; routes: Array<{ spline: Spline }> };
    const car = inner.snowplows[0];
    inner.snowplows.splice(1);
    raise(world);
    const where = place(car, inner.routes[car.routeIdx!].spline, x, speed);
    let furthest = where();
    for (let f = 0; f < 40; f++) {
      sl.update(world, 0.05, 1 + f * 0.05, 0, 39, ROW, 40, NOOP);
      inner.snowplows.splice(1);
      furthest = Math.max(furthest, where());
    }
    sl.dispose();
    return furthest;
  }

  it('cars and service vehicles report themselves on a leaf, so it can wait for them', () => {
    for (const drive of [driveCar, drivePlow]) {
      clearDrawbridgeLiftPhases();
      clearDrawbridgeVehicles();
      drive(LEAF + 0.3, 0.1);
      expect(isDrawbridgeLeafOccupied(ROW * MAP_SIZE + LEAF)).toBe(true);
    }
  });

  for (const [name, drive] of [
    ['car', driveCar],
    ['snowplow', drivePlow],
  ] as const) {
    it(`${name} on the road stops before the span`, () => {
      expect(drive(37.4, 0.8)).toBeLessThan(38);
    });

    it(`${name} on the fixed approach deck stops short of the leaf`, () => {
      expect(drive(38.2, 0.8)).toBeLessThan(LEAF);
    });

    it(`${name} too fast to brake still does not roll onto the leaf`, () => {
      expect(drive(38.9, 2.5)).toBeLessThan(LEAF);
    });

    it(`${name} already on the leaf drives off it`, () => {
      expect(drive(39.5, 0.8)).toBeGreaterThan(LEAF + 1);
    });
  }
});
