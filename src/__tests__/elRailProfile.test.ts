/**
 * El-rail vertical profile (render3d/roads/elRailProfile.ts): the viaduct and its ramps are one continuous line over
 * uneven ground, instead of stepping and twisting with each tile's height.
 */
import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { computeChunkSignature } from '../render3d/renderer3d.ts';
import { EL_RAIL_MAX_GRADE, elRailArms, elRailNodeY, elRailTileProfile } from '../render3d/roads/elRailProfile.ts';
import { getRoadDeckHeightAt } from '../render3d/roads/splines.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { ensureElRailRamps } from '../sim/elRailRamps.ts';
import { WorldState } from '../sim/engine.ts';
import { resetTile } from './helpers/render3dProbe.ts';

const Y = 50;

function flatWorld(): WorldState {
  const w = new WorldState();
  for (const row of w.tiles) for (const t of row) resetTile(t);
  w.districts = [];
  w.units = [];
  w.transitLines = [];
  w.markAllRenderDirty();
  return w;
}

function deck(w: WorldState, x: number, y: number, roadDir: 2 | 4 = 2): void {
  w.tiles[y][x].elevatedDeck = { kind: 'el_rail', roadDir };
}

function meshFor(w: WorldState): TerrainMeshCache {
  const mesh = new TerrainMeshCache();
  mesh.rebuildIfNeeded(w.tiles, 1);
  return mesh;
}

/** Deck heights along an east-west row, sampled finely from xa to xb. */
function profileX(w: WorldState, mesh: TerrainMeshCache, xa: number, xb: number, z = Y + 0.5): number[] {
  const out: number[] = [];
  for (let x = xa; x <= xb + 1e-9; x += 0.05) out.push(getRoadDeckHeightAt(mesh, w.tiles, x, z, 'el_rail'));
  return out;
}

function maxStep(h: number[]): number {
  let m = 0;
  for (let i = 1; i < h.length; i++) m = Math.max(m, Math.abs(h[i] - h[i - 1]));
  return m;
}

describe('el-rail deck profile', () => {
  it('climbs over a hill in one continuous line with a limited grade', () => {
    const w = flatWorld();
    for (let x = 34; x <= 37; x++) for (let y = Y - 2; y <= Y + 2; y++) w.tiles[y][x].elevation = x === 35 || x === 36 ? 3 : 2;
    for (let x = 28; x <= 44; x++) deck(w, x, Y);
    const mesh = meshFor(w);
    const h = profileX(w, mesh, 28, 44.99);
    // 0.05 tile steps: no jump at any tile seam, and the grade stays near the limit
    expect(maxStep(h)).toBeLessThan(EL_RAIL_MAX_GRADE * 0.05 + 0.004);
    expect(elRailNodeY(mesh, w.tiles, 35, Y)).toBeGreaterThan(elRailNodeY(mesh, w.tiles, 28, Y));
  });

  it('is continuous round an L corner and does not twist across its width', () => {
    const w = flatWorld();
    for (let y = Y; y <= Y + 4; y++) w.tiles[y][34].elevation = y >= Y + 2 ? 2 : 1;
    for (let x = 28; x <= 34; x++) deck(w, x, Y);
    for (let y = Y + 1; y <= Y + 6; y++) deck(w, 34, y, 4);
    const mesh = meshFor(w);
    expect(elRailTileProfile(mesh, w.tiles, 34, Y).shape).toBe('corner');
    const at = (x: number, z: number): number => getRoadDeckHeightAt(mesh, w.tiles, x, z, 'el_rail');
    expect(at(34 - 1e-6, Y + 0.5)).toBeCloseTo(at(34, Y + 0.5), 4);
    expect(at(34.5, Y + 1 - 1e-6)).toBeCloseTo(at(34.5, Y + 1), 4);
    expect(at(31.5, Y + 0.2)).toBeCloseTo(at(31.5, Y + 0.8), 6);
  });

  it('crosses water level with its banks', () => {
    const w = flatWorld();
    for (let x = 32; x <= 38; x++) {
      for (let y = Y - 2; y <= Y + 2; y++) {
        w.tiles[y][x].terrain = 'water';
        w.tiles[y][x].elevation = 0;
      }
    }
    for (let x = 28; x <= 42; x++) deck(w, x, Y);
    const mesh = meshFor(w);
    const h = profileX(w, mesh, 29, 41);
    expect(Math.max(...h) - Math.min(...h)).toBeLessThan(0.01);
  });

  it('keeps two viaducts side by side separate', () => {
    const w = flatWorld();
    for (let x = 30; x <= 36; x++) {
      deck(w, x, Y);
      deck(w, x, Y + 1);
    }
    expect(elRailArms(w.tiles, 33, Y)).toEqual([false, true, false, true]);
    expect(elRailArms(w.tiles, 33, Y + 1)).toEqual([false, true, false, true]);
  });

  it('a ramp up to higher ground is one even incline with no crest, dip or twist', () => {
    const w = flatWorld();
    // The user's case: a viaduct on low ground meeting track on a bank three levels up
    for (let x = 41; x <= 50; x++) for (let y = Y - 3; y <= Y + 3; y++) w.tiles[y][x].elevation = 4;
    for (let x = 30; x <= 39; x++) deck(w, x, Y);
    for (let x = 40; x <= 48; x++) w.tiles[Y][x].structure = 'rail_track';
    ensureElRailRamps(w.tiles);
    const mesh = meshFor(w);
    const ramp = [];
    // (The viaduct's open west end gets its own ramp down to the ground; only the join with the track matters here.)
    for (let x = 34; x <= 48; x++) if (w.tiles[Y][x].elevatedDeck?.isRamp) ramp.push(x);
    expect(ramp.length).toBeGreaterThan(0);
    const a = ramp[0];
    const b = ramp[ramp.length - 1] + 1;
    const h = profileX(w, mesh, a + 1e-3, b - 1e-3);
    const rising = h[h.length - 1] >= h[0];
    for (let i = 1; i < h.length; i++) {
      if (rising) expect(h[i]).toBeGreaterThanOrEqual(h[i - 1] - 1e-6);
      else expect(h[i]).toBeLessThanOrEqual(h[i - 1] + 1e-6);
    }
    for (let x = a + 0.05; x < b; x += 0.1) {
      const at = (z: number): number => getRoadDeckHeightAt(mesh, w.tiles, x, z, 'el_rail');
      expect(at(Y + 0.2)).toBeCloseTo(at(Y + 0.8), 6);
    }
    // Meets the viaduct deck at its head
    expect(getRoadDeckHeightAt(mesh, w.tiles, a + 1e-4, Y + 0.5, 'el_rail')).toBeCloseTo(
      getRoadDeckHeightAt(mesh, w.tiles, a - 1e-4, Y + 0.5, 'el_rail'),
      3
    );
  });

  it('builds corner and junction tiles without throwing and with geometry', () => {
    const w = flatWorld();
    for (let x = 36; x <= 42; x++) deck(w, x, Y + 1);
    for (let y = Y + 2; y <= Y + 5; y++) deck(w, 39, y, 4);
    for (let y = Y + 2; y <= Y + 5; y++) deck(w, 42, y, 4);
    const mesh = meshFor(w);
    expect(elRailTileProfile(mesh, w.tiles, 39, Y + 1).shape).toBe('junction');
    expect(elRailTileProfile(mesh, w.tiles, 42, Y + 1).shape).toBe('corner');
    const batches = {
      ground: new GeoBatch(),
      solid: new GeoBatch(),
      metal: new GeoBatch(),
      emissive: new GeoBatch(),
      glass: new GeoBatch(),
      water: new GeoBatch(),
    };
    const x0 = Math.floor(39 / CHUNK) * CHUNK;
    const y0 = Math.floor(Y / CHUNK) * CHUNK;
    const ctx = { tiles: w.tiles, mesh, batches, x0, y0, x1: x0 + CHUNK, y1: y0 + CHUNK, cx: x0 / CHUNK, cy: y0 / CHUNK, season: 'summer' };
    expect(() => buildRoadsChunk(ctx as unknown as Parameters<typeof buildRoadsChunk>[0])).not.toThrow();
    expect(batches.solid.toGeometry()?.getAttribute('position').count ?? 0).toBeGreaterThan(0);
  });

  it('a chunk redraws when ground just over its edge raises its deck', () => {
    const w = flatWorld();
    const edge = CHUNK * 3;
    for (let x = edge - 8; x <= edge + 8; x++) deck(w, x, Y);
    const cy = Math.floor(Y / CHUNK);
    const before = computeChunkSignature(w.tiles, 2, cy);
    w.tiles[Y][edge + 4].elevation = 4;
    expect(computeChunkSignature(w.tiles, 2, cy)).not.toBe(before);
  });
});
