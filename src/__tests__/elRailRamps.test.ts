/**
 * AD9 el-rail ramps: an elevated rail viaduct never meets ground track directly (sim/elRailRamps.ts). Covers
 * placement (player tool), fix-up of direct joins on load, removal, the rendered slope and vehicles riding it.
 */
import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { HIGHWAY_DECK_H } from '../render3d/coords3d.ts';
import { sampleWorldHeight } from '../render3d/dynamic/paths.ts';
import { TransitManager } from '../render3d/dynamic/transit.ts';
import type { DynamicEmitter } from '../render3d/dynamic/types.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { ensureElRailRamps, isElRailDeck, isElRailRamp, isGroundTrack } from '../sim/elRailRamps.ts';
import { MAP_SIZE, type Tile, type TransitLine } from '../types.ts';
import { resetTile } from './helpers/render3dProbe.ts';

const Y = 50;

function flatWorld(): WorldState {
  const w = new WorldState();
  for (const row of w.tiles) for (const t of row) resetTile(t);
  w.districts = [];
  w.units = [];
  w.transitLines = [];
  w.infiniteMana = true;
  return w;
}

/** Viaduct x0..x1 (east-west) at row Y, ground track g0..g1. */
function layout(w: WorldState, x0: number, x1: number, g0: number, g1: number): void {
  for (let x = x0; x <= x1; x++) w.tiles[Y][x].elevatedDeck = { kind: 'el_rail', roadDir: 2 };
  for (let x = g0; x <= g1; x++) w.tiles[Y][x].structure = 'rail_track';
}

/** Every direct level-viaduct / ground-track join along an east-west row. */
function directJoins(tiles: Tile[][]): string[] {
  const out: string[] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE - 1; x++) {
      const a = tiles[y][x];
      const b = tiles[y][x + 1];
      const ground = (t: Tile): boolean => isGroundTrack(t) || Boolean(t.hasRailCrossing && !t.elevatedDeck);
      if ((isElRailDeck(a) && ground(b)) || (ground(a) && isElRailDeck(b))) out.push(`${x},${y}`);
    }
  }
  return out;
}

function heightProfile(w: WorldState, mesh: TerrainMeshCache, xa: number, xb: number): number[] {
  const hs = { y: 0, hidden: false };
  const out: number[] = [];
  for (let x = xa; x <= xb + 1e-9; x += 0.02) {
    sampleWorldHeight(mesh, w.tiles, x, Y + 0.5, 'rail', hs);
    out.push(hs.y);
  }
  return out;
}

describe('AD9 el-rail ramps', () => {
  it('player placement: laying a viaduct onto ground track inserts a two-tile ramp on the ground side', () => {
    const w = flatWorld();
    for (let x = 40; x <= 46; x++) w.tiles[Y][x].structure = 'rail_track';
    const coords = [];
    for (let x = 30; x <= 39; x++) coords.push({ x, y: Y });
    const res = w.applyToolToTiles('civ_el_rail', coords);
    expect(res.appliedCount).toBe(10);
    const r1 = w.tiles[Y][40].elevatedDeck;
    const r0 = w.tiles[Y][41].elevatedDeck;
    expect(r1).toMatchObject({ kind: 'el_rail', isRamp: true, rampConnectDir: 2, rampLen: 2, rampStep: 1 });
    expect(r0).toMatchObject({ kind: 'el_rail', isRamp: true, rampConnectDir: 2, rampLen: 2, rampStep: 0 });
    expect(w.tiles[Y][42].elevatedDeck).toBeUndefined();
    expect(directJoins(w.tiles)).toEqual([]);
    // Stable: a second evaluation changes nothing
    expect(ensureElRailRamps(w.tiles)).toEqual([]);
  });

  it('old saves / direct joins are fixed up on load, and both viaduct ends get ramps', () => {
    const w = flatWorld();
    layout(w, 30, 39, 40, 46);
    for (let x = 24; x <= 29; x++) w.tiles[Y][x].structure = 'rail_track';
    // Bypass the evaluation the tool would run: this is what an old save looks like.
    expect(directJoins(w.tiles).length).toBe(2);
    const restored = WorldState.deserialize(w.serialize());
    expect(directJoins(restored.tiles)).toEqual([]);
    expect(isElRailRamp(restored.tiles[Y][29])).toBe(true);
    expect(restored.tiles[Y][29].elevatedDeck?.rampConnectDir).toBe(6);
    expect(isElRailRamp(restored.tiles[Y][40])).toBe(true);
  });

  it('falls back to the viaduct side when the ground side has no room, and to a steep tile at a level crossing', () => {
    const w = flatWorld();
    layout(w, 30, 39, 40, 40); // a single ground track tile, then a house
    w.tiles[Y][41].structure = 'house';
    evaluateCitySystems(w);
    expect(isElRailRamp(w.tiles[Y][39])).toBe(true);
    expect(isElRailRamp(w.tiles[Y][38])).toBe(true);
    expect(w.tiles[Y][39].elevatedDeck?.rampStep).toBe(0);
    expect(w.tiles[Y][38].elevatedDeck?.rampStep).toBe(1);
    expect(directJoins(w.tiles)).toEqual([]);

    const c = flatWorld();
    layout(c, 30, 39, 41, 44);
    c.tiles[Y][40].structure = 'road';
    c.tiles[Y][40].hasRailCrossing = true;
    c.tiles[Y][38].structure = 'road'; // under the viaduct: no slope there
    ensureElRailRamps(c.tiles);
    expect(c.tiles[Y][39].elevatedDeck).toMatchObject({ isRamp: true, rampLen: 1, rampStep: 0 });
    expect(directJoins(c.tiles)).toEqual([]);
  });

  it('ramps revert to plain track when their viaduct is removed', () => {
    const w = flatWorld();
    layout(w, 30, 39, 40, 46);
    evaluateCitySystems(w);
    expect(isElRailRamp(w.tiles[Y][41])).toBe(true);
    for (let x = 30; x <= 39; x++) w.tiles[Y][x].elevatedDeck = undefined;
    evaluateCitySystems(w);
    expect(w.tiles[Y][40].elevatedDeck).toBeUndefined();
    expect(w.tiles[Y][41].elevatedDeck).toBeUndefined();
    expect(w.tiles[Y][41].structure).toBe('rail_track');
  });

  it('the height blends continuously from deck to grade, level at both ends', () => {
    const w = flatWorld();
    layout(w, 30, 39, 40, 46);
    evaluateCitySystems(w);
    const mesh = new TerrainMeshCache();
    w.markAllRenderDirty();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    const prof = heightProfile(w, mesh, 38.5, 43.5);
    const top = prof[0];
    const bottom = prof[prof.length - 1];
    expect(top - bottom).toBeGreaterThan(HIGHWAY_DECK_H * 0.9);
    let maxStep = 0;
    for (let i = 1; i < prof.length; i++) maxStep = Math.max(maxStep, Math.abs(prof[i] - prof[i - 1]));
    // 0.02 apart along a ~2-tile eased ramp: max slope 1.5 * 0.58 / 2 per tile
    expect(maxStep).toBeLessThan(0.02 * (1.5 * HIGHWAY_DECK_H) / 2 + 0.002);
    // Monotone descent
    for (let i = 1; i < prof.length; i++) expect(prof[i]).toBeLessThanOrEqual(prof[i - 1] + 1e-6);
  });

  it('renders a sloped deck with retaining walls, and track that follows the slope', () => {
    const w = flatWorld();
    layout(w, 30, 39, 40, 46);
    evaluateCitySystems(w);
    const mesh = new TerrainMeshCache();
    w.markAllRenderDirty();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    const batches = { solid: new GeoBatch(), emissive: new GeoBatch(), glass: new GeoBatch(), metal: new GeoBatch(), ground: new GeoBatch(), water: new GeoBatch() };
    buildRoadsChunk({ state: w, tiles: w.tiles, mesh, x0: 32, y0: 48, x1: 32 + CHUNK, y1: 48 + CHUNK, season: 'Summer', batches });
    const hs = { y: 0, hidden: false };
    sampleWorldHeight(mesh, w.tiles, 45.5, Y + 0.5, 'rail', hs);
    const ground = hs.y;
    // Rails on the ramp tiles sit at intermediate heights (track follows the slope)
    const railY: number[] = [];
    for (let i = 0; i < batches.metal.pos.length; i += 3) {
      const x = batches.metal.pos[i];
      if (x > 40.2 && x < 41.8 && Math.abs(batches.metal.pos[i + 2] - Y - 0.5) < 0.25) railY.push(batches.metal.pos[i + 1] - ground);
    }
    expect(railY.some((y) => y > 0.15 && y < HIGHWAY_DECK_H - 0.1)).toBe(true);
    // Brick retaining walls under the ramp (solid geometry below the deck on the ramp tiles)
    let wallVerts = 0;
    for (let i = 0; i < batches.solid.pos.length; i += 3) {
      const x = batches.solid.pos[i];
      if (x > 40 && x < 41 && batches.solid.pos[i + 1] < ground + 0.05) wallVerts++;
    }
    expect(wallVerts).toBeGreaterThan(0);
  });

  it('trains ride the ramp with continuous height and pitch along the slope', () => {
    const w = flatWorld();
    layout(w, 30, 39, 40, 52);
    evaluateCitySystems(w);
    const mesh = new TerrainMeshCache();
    w.markAllRenderDirty();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    const line: TransitLine = {
      id: 'ramp-line',
      civId: 1,
      from: { x: 30, y: Y },
      to: { x: 52, y: Y },
      mode: 'rail',
      riders: 10,
      fleetSize: 1,
      path: Array.from({ length: 23 }, (_v, k) => ({ x: 30 + k, y: Y })),
    };
    w.transitLines = [line];
    let loco: { x: number; y: number; dy: number } | null = null;
    const emitter: DynamicEmitter = {
      emitVehicle: (id, x, y, _z, _dx, dy) => {
        if (id === 'train_loco') loco = { x, y, dy };
      },
      emitWake: () => {},
      emitTrailFromPoints: () => {},
    };
    const tm = new TransitManager();
    let prev: { x: number; y: number } | null = null;
    let maxDy = 0;
    let sawPitch = false;
    let sawRamp = false;
    for (let t = 0; t < 60; t += 1 / 30) {
      loco = null;
      tm.update(w, mesh, 1 / 30, t, 0, 41, Y, 200, emitter);
      const l = loco as { x: number; y: number; dy: number } | null;
      if (!l) continue;
      if (prev && Math.abs(l.x - prev.x) < 0.5) maxDy = Math.max(maxDy, Math.abs(l.y - prev.y));
      if (l.x > 40.2 && l.x < 41.8) {
        sawRamp = true;
        if (Math.abs(l.dy) > 0.05) sawPitch = true;
      }
      prev = { x: l.x, y: l.y };
    }
    expect(sawRamp).toBe(true);
    expect(sawPitch).toBe(true);
    expect(maxDy).toBeLessThan(0.05);
  });
});
