/**
 * The 3D transit layer (TransitManager) rebuilt every line spline whenever `renderDirtyVersion` moved, which is
 * almost every sim tick. It now rebuilds only when an input of the build changed: the world / tile grid / mesh
 * objects, `transitLinesVersion` or the line count, or, on a tile the last build read, a SPLINE_TILE_FIELDS value or
 * the terrain mesh values under it. These tests pin down that contract.
 */
import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { SPLINE_TILE_FIELDS, TransitManager } from '../render3d/dynamic/transit.ts';
import type { DynamicEmitter } from '../render3d/dynamic/types.ts';
import { WorldState } from '../sim/engine.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import type { Tile, TransitLine } from '../types.ts';
import { resetTile } from './helpers/render3dProbe.ts';

interface SplineView {
  line: TransitLine;
  routeKey: string;
  spline: { xs: Float32Array; ys: Float32Array; zs: Float32Array; totalLen: number };
}
const splinesOf = (tm: TransitManager): SplineView[] => (tm as unknown as { transitSplines: SplineView[] }).transitSplines;
const emitter: DynamicEmitter = { emitVehicle: () => {}, emitWake: () => {}, emitTrailFromPoints: () => {}, emitLight: () => {} };
const frame = (tm: TransitManager, w: WorldState, mesh: TerrainMeshCache, t = 1): void =>
  tm.update(w, mesh, 1 / 60, t, 0, 128, 128, 0, emitter);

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
  for (let x = x0; x <= x1; x++) out.push({ x, y });
  return out;
};

function busWorld(): { world: WorldState; mesh: TerrainMeshCache } {
  const world = flatWorld();
  for (let x = 60; x <= 75; x++) world.tiles[45][x].structure = 'road';
  world.transitLines = [
    { id: 'bus-a', civId: 1, from: { x: 60, y: 45 }, to: { x: 75, y: 45 }, mode: 'bus', riders: 20, fleetSize: 1, path: path(60, 75, 45) },
  ];
  return { world, mesh: meshFor(world) };
}

function sameSplines(a: SplineView[], b: SplineView[]): void {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i++) {
    expect(a[i].line.id).toBe(b[i].line.id);
    expect(a[i].routeKey).toBe(b[i].routeKey);
    expect(Array.from(a[i].spline.xs)).toEqual(Array.from(b[i].spline.xs));
    expect(Array.from(a[i].spline.ys)).toEqual(Array.from(b[i].spline.ys));
    expect(Array.from(a[i].spline.zs)).toEqual(Array.from(b[i].spline.zs));
  }
}

describe('transit spline cache', () => {
  it('keeps the splines when a tile away from every line changes', () => {
    const { world, mesh } = busWorld();
    const tm = new TransitManager();
    frame(tm, world, mesh);
    const before = splinesOf(tm)[0];
    expect(before).toBeDefined();
    world.tiles[120][120].structure = 'house';
    world.tiles[120][120].elevation = 2;
    world.markTileDirty(120, 120);
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    frame(tm, world, mesh, 2);
    expect(splinesOf(tm)[0]).toBe(before);
  });

  it('rebuilds when a road under the route changes', () => {
    const { world, mesh } = busWorld();
    const tm = new TransitManager();
    frame(tm, world, mesh);
    const before = splinesOf(tm)[0];
    world.tiles[45][75].structure = 'house'; // the last tile is no carriageway any more: the route is trimmed
    world.markTileDirty(75, 45);
    frame(tm, world, mesh, 2);
    const after = splinesOf(tm)[0];
    expect(after).not.toBe(before);
    expect(after.spline.totalLen).toBeLessThan(before.spline.totalLen);
  });

  it('rebuilds when the terrain height under the route changes, even when the mesh catches up a frame later', () => {
    const { world, mesh } = busWorld();
    const tm = new TransitManager();
    frame(tm, world, mesh);
    const before = splinesOf(tm)[0];
    // Raise the land along the road's north side: the road tiles' shared corner heights move, their own fields do not
    for (let x = 58; x <= 77; x++) world.tiles[44][x].elevation = 3;
    for (let x = 58; x <= 77; x++) world.markTileDirty(x, 44);
    frame(tm, world, mesh, 2); // mesh not rebuilt yet: nothing the build reads has changed
    expect(splinesOf(tm)[0]).toBe(before);
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    frame(tm, world, mesh, 3);
    const after = splinesOf(tm)[0];
    expect(after).not.toBe(before);
    expect(Array.from(after.spline.ys)).not.toEqual(Array.from(before.spline.ys));
  });

  it('rebuilds on a line version bump, a new tile grid or a new world', () => {
    const { world, mesh } = busWorld();
    const tm = new TransitManager();
    frame(tm, world, mesh);
    let prev = splinesOf(tm)[0];
    world.transitLinesVersion++;
    frame(tm, world, mesh, 2);
    expect(splinesOf(tm)[0]).not.toBe(prev);
    prev = splinesOf(tm)[0];
    world.tiles = world.tiles.map((row) => row.slice());
    frame(tm, world, mesh, 3);
    expect(splinesOf(tm)[0]).not.toBe(prev);
    prev = splinesOf(tm)[0];
    const other = busWorld();
    frame(tm, other.world, other.mesh, 4);
    expect(splinesOf(tm)[0]).not.toBe(prev);
  });

  it('cached splines stay identical to a fresh build while the showcase city ticks', () => {
    const w = createShowcaseMetropolis();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    const tm = new TransitManager();
    frame(tm, w, mesh);
    let kept = 0;
    for (let tick = 0; tick < 5; tick++) {
      w.stepWorldTick();
      w.stepRealtime(1.35);
      mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
      const before = splinesOf(tm)[0];
      frame(tm, w, mesh, tick + 2);
      if (splinesOf(tm)[0] === before) kept++;
      const fresh = new TransitManager();
      frame(fresh, w, mesh, tick + 2);
      sameSplines(splinesOf(tm), splinesOf(fresh));
    }
    expect(kept).toBeGreaterThan(0); // the cache really is used on a ticking city
  }, 60_000);

  it('the build reads no tile field outside SPLINE_TILE_FIELDS and only the mesh values the footprint check snapshots', () => {
    const w = createShowcaseMetropolis();
    // Plus a flat corridor with every surface mode, so bus / tram / rail / freight / ferry code paths all run
    for (let x = 30; x <= 50; x++) {
      resetTile(w.tiles[20][x]);
      w.tiles[20][x].structure = 'road';
      resetTile(w.tiles[22][x]);
      w.tiles[22][x].structure = x === 30 || x === 50 ? 'train_station' : 'rail_track';
    }
    w.transitLines = [
      ...w.transitLines,
      { id: 't-bus', civId: 1, from: { x: 30, y: 20 }, to: { x: 50, y: 20 }, mode: 'bus', riders: 9, fleetSize: 3, path: path(30, 50, 20) },
      { id: 't-tram', civId: 1, from: { x: 30, y: 20 }, to: { x: 50, y: 20 }, mode: 'tram', riders: 9, path: path(30, 50, 20) },
      { id: 't-rail', civId: 1, from: { x: 30, y: 22 }, to: { x: 50, y: 22 }, mode: 'rail', riders: 9, path: path(30, 50, 22) },
      { id: 't-fr', civId: 1, from: { x: 30, y: 22 }, to: { x: 50, y: 22 }, mode: 'freight_rail', riders: 9, path: path(30, 50, 22) },
      // A ferry without a valid path takes the water A* route
      { id: 't-ferry', civId: 1, from: { x: 30, y: 20 }, to: { x: 50, y: 22 }, mode: 'ferry', riders: 9, customEdited: true },
    ];
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);

    const fieldsRead = new Set<string>();
    const wrapTile = (t: Tile): Tile =>
      new Proxy(t, {
        get(target, p, r) {
          if (typeof p === 'string') fieldsRead.add(p);
          return Reflect.get(target, p, r);
        },
      });
    const proxiedTiles = w.tiles.map((row) => row.map(wrapTile));
    const meshRead = new Set<string>();
    const proxiedMesh = new Proxy(mesh, {
      get(target, p, r) {
        if (typeof p === 'string') meshRead.add(p);
        return Reflect.get(target, p, r);
      },
    });
    w.tiles = proxiedTiles;
    const tm = new TransitManager();
    frame(tm, w, proxiedMesh as TerrainMeshCache);
    expect(splinesOf(tm).length).toBeGreaterThan(4);

    const allowed = new Set<string>(SPLINE_TILE_FIELDS);
    allowed.add('x'); // tile coordinates never change
    allowed.add('y');
    expect([...fieldsRead].filter((f) => !allowed.has(f))).toEqual([]);
    const meshAllowed = new Set(['isPad', 'vertexH', 'stride', 'size', 'geoVersion']);
    expect([...meshRead].filter((f) => !meshAllowed.has(f))).toEqual([]);
  }, 60_000);
});
