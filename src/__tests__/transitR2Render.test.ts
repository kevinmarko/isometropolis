/**
 * Transit review round 2, group C (renderers): line edits refresh the vehicle layer, reversed lines share one
 * timetable, freight is hauled both ways, the ferry turns at its terminus, the overlay key is cheap, and the
 * underground stop cache follows the stops.
 */
import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { TransitManager } from '../render3d/dynamic/transit.ts';
import type { ArchetypeId, DynamicEmitter } from '../render3d/dynamic/types.ts';
import { transitOverlayHash } from '../render3d/transitOverlay3d.ts';
import { metroRunFor } from '../render/undergroundRenderer.ts';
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

function meshFor(w: WorldState): TerrainMeshCache {
  w.markAllRenderDirty();
  const m = new TerrainMeshCache();
  m.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
  return m;
}

const path = (x0: number, x1: number, y: number): Array<{ x: number; y: number }> => {
  const out: Array<{ x: number; y: number }> = [];
  if (x1 >= x0) for (let x = x0; x <= x1; x++) out.push({ x, y });
  else for (let x = x0; x >= x1; x--) out.push({ x, y });
  return out;
};

function busWorld(): { world: WorldState; mesh: TerrainMeshCache } {
  const world = flatWorld();
  for (let x = 60; x <= 75; x++) world.tiles[45][x].structure = 'road';
  return { world, mesh: meshFor(world) };
}

const busLine = (over: Partial<TransitLine> = {}): TransitLine => ({
  id: 'bus-a',
  civId: 1,
  from: { x: 60, y: 45 },
  to: { x: 75, y: 45 },
  mode: 'bus',
  riders: 20,
  fleetSize: 1,
  color: '#fb7185',
  path: path(60, 75, 45),
  ...over,
});

describe('transit vehicle layer follows line edits (R2 #3 consumer)', () => {
  it('re-reads colour, fleet and the articulated flag when transitLinesVersion changes, with no tile edit', () => {
    const { world, mesh } = busWorld();
    const w = world as unknown as { transitLinesVersion?: number };
    w.transitLinesVersion = 1;
    world.transitLines = [busLine()];
    const tints: number[] = [];
    const arch: ArchetypeId[] = [];
    const emitter: DynamicEmitter = {
      emitVehicle: (id, _x, _y, _z, _dx, _dy, _dz, tint) => {
        arch.push(id);
        tints.push(tint);
      },
      emitWake: () => {},
      emitTrailFromPoints: () => {}, emitLight: () => {},
    };
    const tm = new TransitManager();
    const frame = (): void => {
      tints.length = 0;
      arch.length = 0;
      tm.update(world, mesh, 1 / 60, 5, 0, 67, 45, 200, emitter);
    };
    frame();
    expect(tints[0]).toBe(0xfb7185);
    // Riders waiting at the stops are drawn too; the vehicles are just the one bus
    expect(arch.filter((a) => a !== 'commuter' && a !== 'pedestrian')).toEqual(['bus']);
    const dirty = world.renderDirtyVersion;
    // Edit in place (as updateTransitLine does): no tile changes, renderDirtyVersion unchanged
    world.transitLines[0].color = '#00ff00';
    world.transitLines[0].fleetSize = 3;
    frame();
    expect(tints[0]).toBe(0xfb7185); // still cached until the counter moves
    w.transitLinesVersion = 2;
    frame();
    expect(world.renderDirtyVersion).toBe(dirty);
    expect(tints[0]).toBe(0x00ff00);
    expect(arch.filter((a) => a === 'bus').length).toBe(3);
    expect(arch).toContain('bus_trailer'); // fleet >= 3 articulates
  });
});

describe('reversed lines on one corridor share a timetable (R2 #9)', () => {
  it('A->B and B->A get one canonical route key and the reverse runs half a cycle behind', () => {
    const { world, mesh } = busWorld();
    world.transitLines = [busLine({ id: 'ab' }), busLine({ id: 'ba', from: { x: 75, y: 45 }, to: { x: 60, y: 45 }, path: path(75, 60, 45) })];
    const tm = new TransitManager();
    const emitter: DynamicEmitter = { emitVehicle: () => {}, emitWake: () => {}, emitTrailFromPoints: () => {}, emitLight: () => {} };
    tm.update(world, mesh, 1 / 60, 1, 0, 67, 45, 200, emitter);
    const splines = (tm as unknown as { transitSplines: Array<{ routeKey: string; reversed: boolean; groupTotal: number; groupBase: number }> }).transitSplines;
    expect(splines.length).toBe(2);
    expect(splines[0].routeKey).toBe(splines[1].routeKey);
    expect(splines[0].reversed).not.toBe(splines[1].reversed);
    expect(splines[0].groupTotal).toBe(2);
    expect(new Set(splines.map((s) => s.groupBase)).size).toBe(2);
  });
});

describe('freight is hauled both ways (R2 #12)', () => {
  it('a freight line emits a loco at each end, the rear one facing back', () => {
    const world = flatWorld();
    world.tiles[40][60].structure = 'train_station';
    world.tiles[40][80].structure = 'train_station';
    for (let x = 61; x <= 79; x++) world.tiles[40][x].structure = 'rail_track';
    const mesh = meshFor(world);
    world.transitLines = [{ id: 'fr', civId: 1, from: { x: 60, y: 40 }, to: { x: 80, y: 40 }, mode: 'freight_rail', riders: 10, fleetSize: 1, path: path(60, 80, 40) }];
    const locos: Array<{ x: number; dx: number }> = [];
    const emitter: DynamicEmitter = {
      emitVehicle: (id, x, _y, _z, dx) => {
        if (id === 'freight_loco') locos.push({ x, dx });
      },
      emitWake: () => {},
      emitTrailFromPoints: () => {}, emitLight: () => {},
    };
    const tm = new TransitManager();
    tm.update(world, mesh, 1 / 60, 10, 0, 70, 40, 200, emitter);
    expect(locos.length).toBe(2);
    const [a, b] = locos.sort((p, q) => p.x - q.x);
    expect(Math.sign(a.dx)).toBe(-Math.sign(b.dx));
  });
});

describe('ferry turns at its terminus (R2 test gap)', () => {
  it('turns the whole hull round without a position jump', () => {
    const world = flatWorld();
    for (let y = 30; y <= 60; y++) {
      for (let x = 40; x <= 90; x++) {
        world.tiles[y][x].terrain = 'water';
        world.tiles[y][x].elevation = 0;
      }
    }
    const mesh = meshFor(world);
    world.transitLines = [{ id: 'fy', civId: 1, from: { x: 50, y: 45 }, to: { x: 70, y: 45 }, mode: 'ferry', riders: 10, fleetSize: 1, customEdited: true, path: path(50, 70, 45) }];
    let cur: { x: number; z: number; dx: number } | null = null;
    const emitter: DynamicEmitter = {
      emitVehicle: (id, x, _y, z, dx) => {
        if (id === 'ferry') cur = { x, z, dx };
      },
      emitWake: () => {},
      emitTrailFromPoints: () => {}, emitLight: () => {},
    };
    const tm = new TransitManager();
    let prev: { x: number; z: number } | null = null;
    let maxStep = 0;
    const heads = new Set<number>();
    let frames = 0;
    for (let t = 0; t < 120; t += 1 / 60) {
      cur = null;
      tm.update(world, mesh, 1 / 60, t, 0, 60, 45, 300, emitter);
      const c = cur as { x: number; z: number; dx: number } | null;
      if (!c) continue;
      frames++;
      if (prev) maxStep = Math.max(maxStep, Math.hypot(c.x - prev.x, c.z - prev.z));
      if (Math.abs(c.dx) > 0.9) heads.add(Math.sign(c.dx));
      prev = c;
    }
    expect(frames).toBeGreaterThan(1000);
    expect([...heads].sort()).toEqual([-1, 1]);
    expect(maxStep).toBeLessThan(0.1);
  });
});

describe('short routes stay finite', () => {
  it('2-tile bus, rail and tram lines emit only finite values', () => {
    const world = flatWorld();
    for (let x = 60; x <= 61; x++) {
      world.tiles[45][x].structure = 'road';
      world.tiles[50][x].structure = 'rail_track';
    }
    const mesh = meshFor(world);
    world.transitLines = [
      busLine({ id: 's-bus', to: { x: 61, y: 45 }, path: path(60, 61, 45), fleetSize: 2 }),
      busLine({ id: 's-rail', mode: 'rail', from: { x: 60, y: 50 }, to: { x: 61, y: 50 }, path: path(60, 61, 50), fleetSize: 2 }),
      busLine({ id: 's-tram', mode: 'tram', to: { x: 61, y: 45 }, path: path(60, 61, 45), fleetSize: 2 }),
    ];
    let bad = 0;
    const emitter: DynamicEmitter = {
      emitVehicle: (_id, ...v) => {
        for (const n of v) if (!Number.isFinite(n)) bad++;
      },
      emitWake: () => {},
      emitTrailFromPoints: () => {}, emitLight: () => {},
    };
    const tm = new TransitManager();
    for (let t = 0; t < 60; t += 0.25) tm.update(world, mesh, 0.25, t, 0, 60, 47, 300, emitter);
    expect(bad).toBe(0);
  });
});

describe('overlay key and underground stop cache', () => {
  it('transitOverlayHash moves with colour, path and moved stops (same stop count)', () => {
    const a = [busLine({ stops: [{ x: 65, y: 45 }] })];
    const h0 = transitOverlayHash(a);
    expect(transitOverlayHash([busLine({ stops: [{ x: 65, y: 45 }] })])).toBe(h0);
    expect(transitOverlayHash([busLine({ stops: [{ x: 66, y: 45 }] })])).not.toBe(h0);
    expect(transitOverlayHash([busLine({ color: '#000000', stops: [{ x: 65, y: 45 }] })])).not.toBe(h0);
  });

  it('metroRunFor rebuilds when a station is added without the path changing', () => {
    const world = flatWorld();
    const line: TransitLine = { ...busLine({ id: 'm', mode: 'metro', stops: [{ x: 65, y: 45 }] }) };
    const r1 = metroRunFor(line, world.tiles, 1);
    expect(metroRunFor(line, world.tiles, 1)).toBe(r1);
    line.stops = [
      { x: 65, y: 45 },
      { x: 70, y: 45 },
    ];
    const r2 = metroRunFor(line, world.tiles, 1);
    expect(r2).not.toBe(r1);
    expect(r2!.stopS.length).toBe(r1!.stopS.length + 1);
    expect(metroRunFor(line, world.tiles, 2)).not.toBe(r2);
  });
});
