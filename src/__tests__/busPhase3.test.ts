/**
 * Phase 3 buses: they hold for red signals and the car in front (their own clock lags the timetable, then catches
 * up), and riders wait at the stops and board during the dwell.
 */
import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { TransitManager } from '../render3d/dynamic/transit.ts';
import { CarOccupancy } from '../render3d/dynamic/carOccupancy.ts';
import {
  BUS_CATCHUP_RATE,
  BUS_CAR_PATIENCE_SEC,
  busRateTarget,
  busStopsForSignal,
  makeBusHold,
  stepBusHold,
} from '../render3d/dynamic/busHold.ts';
import { isTrafficAxisGreen } from '../render3d/dynamic/paths.ts';
import type { ArchetypeId, DynamicEmitter } from '../render3d/dynamic/types.ts';
import { WorldState } from '../sim/engine.ts';
import type { TransitLine } from '../types.ts';
import { resetTile } from './helpers/render3dProbe.ts';

function flatWorld(): WorldState {
  const w = new WorldState();
  for (const row of w.tiles) for (const t of row) resetTile(t);
  w.districts = [];
  w.units = [];
  w.transitLines = [];
  return w;
}

function busLine(x0: number, x1: number, y: number): TransitLine {
  return {
    id: 'bus-p3',
    civId: 1,
    from: { x: x0, y },
    to: { x: x1, y },
    mode: 'bus',
    riders: 40,
    fleetSize: 1,
    path: Array.from({ length: x1 - x0 + 1 }, (_v, k) => ({ x: x0 + k, y })),
  };
}

type Call = { id: ArchetypeId; x: number; z: number; dx: number };

function recorder(): { calls: Call[]; emitter: DynamicEmitter } {
  const calls: Call[] = [];
  const emitter = {
    emitVehicle: (id: ArchetypeId, x: number, _y: number, z: number, dx: number) => {
      calls.push({ id, x, z, dx });
    },
    emitWake: () => {},
    emitTrailFromPoints: () => {},
    emitLight: () => {},
  } as DynamicEmitter;
  return { calls, emitter };
}

describe('bus hold model', () => {
  it('plans to stop short of an obstacle and runs free (or catches up) when clear', () => {
    expect(busRateTarget(Infinity, 1.5, 0)).toBe(1);
    expect(busRateTarget(Infinity, 1.5, 3)).toBe(BUS_CATCHUP_RATE);
    expect(busRateTarget(0, 1.5, 0)).toBe(0);
    const near = busRateTarget(0.1, 1.5, 0);
    const far = busRateTarget(0.5, 1.5, 0);
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThan(far);
    expect(far).toBeLessThanOrEqual(1);
  });

  it('a held bus falls behind the timetable and makes the time up once clear', () => {
    const h = makeBusHold();
    for (let i = 0; i < 60; i++) stepBusHold(h, 0, 0.1, false);
    expect(h.rate).toBe(0);
    expect(h.lag).toBeCloseTo(6, 5);
    for (let i = 0; i < 400 && h.lag > 0; i++) stepBusHold(h, busRateTarget(Infinity, 1.5, h.lag), 0.1, false);
    expect(h.lag).toBe(0);
  });

  it('stops waiting on a car after a long hold so a jam never strands it', () => {
    const h = makeBusHold();
    for (let t = 0; t < BUS_CAR_PATIENCE_SEC + 0.2; t += 0.1) stepBusHold(h, 0, 0.1, true);
    expect(h.squeeze).toBeGreaterThan(0);
  });

  it('runs the amber when it is too close to stop', () => {
    expect(busStopsForSignal(0.5, 1.5)).toBe(true);
    expect(busStopsForSignal(0.05, 1.5)).toBe(false);
    expect(busStopsForSignal(0.05, 0)).toBe(true);
    expect(busStopsForSignal(0, 0)).toBe(true);
  });
});

describe('car occupancy', () => {
  it('finds the nearest car ahead in the same lane and direction only', () => {
    const occ = new CarOccupancy(16);
    occ.add(12, 10.16, 1, 0); // ahead, same lane
    occ.add(11.5, 10.16, -1, 0); // ahead but oncoming
    occ.add(11.4, 10.6, 1, 0); // ahead, other lane
    occ.add(9.5, 10.16, 1, 0); // behind
    expect(occ.aheadDistance(10, 10.16, 1, 0, 3, 0.09)).toBeCloseTo(2, 5);
    occ.add(10.7, 10.2, 1, 0.05);
    expect(occ.aheadDistance(10, 10.16, 1, 0, 3, 0.09)).toBeCloseTo(0.7, 3);
    occ.reset();
    expect(occ.size).toBe(0);
    expect(occ.aheadDistance(10, 10.16, 1, 0, 3, 0.09)).toBe(Infinity);
  });
});

describe('buses in traffic', () => {
  it('a bus queues behind a stopped car in its lane and moves on once it has gone', () => {
    const world = flatWorld();
    for (let x = 60; x <= 75; x++) world.tiles[45][x].structure = 'road';
    world.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    world.transitLines = [busLine(60, 75, 45)];
    const { calls, emitter } = recorder();
    const tm = new TransitManager();
    const occ = new CarOccupancy(8);
    // Eastbound buses keep right: lane at z = 45.5 + 0.16
    const carX = 70;
    let maxFrontEast = -Infinity;
    // Under BUS_CAR_PATIENCE_SEC of waiting (the bus reaches the car at ~6.5 s)
    for (let t = 0; t < 15; t += 1 / 30) {
      occ.reset();
      occ.add(carX, 45.66, 1, 0);
      calls.length = 0;
      tm.update(world, mesh, 1 / 30, t, 0, 67, 45, 200, emitter, occ);
      const bus = calls.find((c) => c.id === 'bus');
      if (bus && bus.dx > 0.9) maxFrontEast = Math.max(maxFrontEast, bus.x + 0.165);
    }
    expect(maxFrontEast).toBeGreaterThan(carX - 0.4);
    expect(maxFrontEast).toBeLessThan(carX - 0.09);
    // Car gone: the bus carries on past it
    let passed = false;
    for (let t = 15; t < 60 && !passed; t += 1 / 30) {
      occ.reset();
      calls.length = 0;
      tm.update(world, mesh, 1 / 30, t, 0, 67, 45, 200, emitter, occ);
      const bus = calls.find((c) => c.id === 'bus');
      if (bus && bus.dx > 0.9 && bus.x > carX + 0.5) passed = true;
    }
    expect(passed).toBe(true);
  });

  it('publishes each drawn bus (rear end, heading) so cars behind can find it', () => {
    const world = flatWorld();
    for (let x = 60; x <= 75; x++) world.tiles[45][x].structure = 'road';
    world.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    world.transitLines = [busLine(60, 75, 45)];
    const { calls, emitter } = recorder();
    const tm = new TransitManager();
    let found = false;
    for (let t = 0; t < 20 && !found; t += 1 / 10) {
      calls.length = 0;
      tm.update(world, mesh, 1 / 10, t, 0, 67, 45, 200, emitter, new CarOccupancy(1));
      const bus = calls.find((c) => c.id === 'bus' && Math.abs(c.dx) > 0.9);
      if (!bus || tm.busOccupancy.size === 0) continue;
      const h = Math.sign(bus.dx);
      // From a car 0.6 behind the bus centre in its lane: the rear end is ~0.6 - half a bus ahead
      const d = tm.busOccupancy.aheadDistance(bus.x - h * 0.6, bus.z, h, 0, 1.4, 0.09);
      if (d < Infinity) {
        expect(d).toBeGreaterThan(0.3);
        expect(d).toBeLessThan(0.5);
        found = true;
      }
    }
    expect(found).toBe(true);
  });

  it('a bus stops at the line of a red signal and goes on green', () => {
    const world = flatWorld();
    for (let x = 60; x <= 76; x++) world.tiles[45][x].structure = 'road';
    for (let y = 40; y <= 50; y++) world.tiles[y][68].structure = 'road';
    world.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    world.transitLines = [busLine(60, 76, 45)];
    const { calls, emitter } = recorder();
    const tm = new TransitManager();
    let waitedAtRed = 0;
    let prevFront = -Infinity;
    let redEntries = 0;
    let redSince = -Infinity;
    for (let t = 0; t < 180; t += 1 / 30) {
      calls.length = 0;
      tm.update(world, mesh, 1 / 30, t, 0, 67, 45, 200, emitter, new CarOccupancy(1));
      const green = isTrafficAxisGreen(t, true);
      if (green) redSince = -Infinity;
      else if (redSince === -Infinity) redSince = t;
      const bus = calls.find((c) => c.id === 'bus');
      if (!bus || bus.dx < 0.9) {
        prevFront = -Infinity;
        continue;
      }
      const front = bus.x + 0.165;
      if (!green && front > 67.6 && front < 68 && Math.abs(front - prevFront) < 1e-4) waitedAtRed++;
      // Entering the junction on a red that has been showing a while (not an amber run)
      if (prevFront < 68 && front >= 68 && !green && t - redSince > 0.6) redEntries++;
      prevFront = front;
    }
    expect(waitedAtRed).toBeGreaterThan(5);
    expect(redEntries).toBe(0);
  });
});

describe('riders at the stops', () => {
  it('a crowd gathers at the terminus kerb and is gone once the bus has left', () => {
    const world = flatWorld();
    for (let x = 60; x <= 75; x++) world.tiles[45][x].structure = 'road';
    world.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const line = busLine(60, 75, 45);
    line.stopBoardings = [
      { x: 60, y: 45, boardings: 150 },
      { x: 75, y: 45, boardings: 150 },
    ];
    world.transitLines = [line];
    const { calls, emitter } = recorder();
    const tm = new TransitManager();
    const counts: number[] = [];
    let kerbOk = true;
    for (let t = 0; t < 80; t += 1 / 10) {
      calls.length = 0;
      tm.update(world, mesh, 1 / 10, t, 0, 67, 45, 200, emitter, new CarOccupancy(1));
      const riders = calls.filter((c) => (c.id === 'commuter' || c.id === 'pedestrian') && c.x < 63);
      counts.push(riders.length);
      // Waiting riders stand off the carriageway, on one side of the street
      for (const r of riders) if (Math.abs(r.z - 45.5) < 0.15) kerbOk = false;
    }
    const peak = Math.max(...counts);
    expect(peak).toBeGreaterThanOrEqual(3);
    const peakAt = counts.indexOf(peak);
    // After the crowd peaks, the bus takes everyone (count back to 0) and a new crowd builds
    const emptyAfter = counts.findIndex((c, i) => i > peakAt && c === 0);
    expect(emptyAfter).toBeGreaterThan(peakAt);
    expect(Math.max(...counts.slice(emptyAfter))).toBeGreaterThan(0);
    expect(kerbOk).toBe(true);
  });
});
