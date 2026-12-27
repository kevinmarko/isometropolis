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
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { EL_RAIL_RESYNC_TICKS, ensureElRailRamps, isElRailDeck, isElRailRamp, isGroundTrack, syncElRailRamps } from '../sim/elRailRamps.ts';
import { computeRoadTileTopology } from '../render3d/roads/splines.ts';
import { RAIL_GAUGE_HALF, RAIL_TRACK_OFFSET, railTrackFactorAt } from '../render3d/roads/railGeom.ts';
import { MAP_SIZE, type Tile, type TransitLine } from '../types.ts';
import { resetTile } from './helpers/render3dProbe.ts';

const Y = 50;

function flatWorld(): WorldState {
  const w = cachedWorldFromKey('elRailRamps:default', () => new WorldState());
  for (const row of w.tiles) for (const t of row) resetTile(t);
  w.districts = [];
  w.units = [];
  w.transitLines = [];
  w.infiniteMana = true;
  // Direct tile writes must invalidate like the game's own edits do (the ramp fix-up is gated on the dirty versions)
  w.markAllRenderDirty();
  return w;
}

/** Viaduct x0..x1 (east-west) at row Y, ground track g0..g1. */
function layout(w: WorldState, x0: number, x1: number, g0: number, g1: number): void {
  for (let x = x0; x <= x1; x++) w.tiles[Y][x].elevatedDeck = { kind: 'el_rail', roadDir: 2 };
  for (let x = g0; x <= g1; x++) w.tiles[Y][x].structure = 'rail_track';
  w.markAllRenderDirty();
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
    w.markTileDirty(41, Y);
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
    c.markAllRenderDirty();
    ensureElRailRamps(c.tiles);
    expect(c.tiles[Y][39].elevatedDeck).toMatchObject({ isRamp: true, rampLen: 1, rampStep: 0 });
    expect(directJoins(c.tiles)).toEqual([]);
  });

  it('ramps revert to plain track when their viaduct is removed', () => {
    const w = flatWorld();
    layout(w, 30, 39, 40, 46);
    evaluateCitySystems(w);
    expect(isElRailRamp(w.tiles[Y][41])).toBe(true);
    for (let x = 30; x <= 39; x++) {
      w.tiles[Y][x].elevatedDeck = undefined;
      w.markTileDirty(x, Y);
    }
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
      emitTrailFromPoints: () => {}, emitLight: () => {},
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

/** Compact row read-out: D = level deck, R<len><step> = ramp, T = plain track, X = crossing, . = other. */
function row(w: WorldState, x0: number, x1: number): string {
  const out: string[] = [];
  for (let x = x0; x <= x1; x++) {
    const t = w.tiles[Y][x];
    const d = t.elevatedDeck;
    if (d?.kind === 'el_rail') out.push(d.isRamp ? `R${d.rampLen}${d.rampStep}` : 'D');
    else if (isGroundTrack(t)) out.push('T');
    else if (t.hasRailCrossing) out.push('X');
    else out.push('.');
  }
  return out.join(' ');
}

const lineCoords = (x0: number, x1: number): Array<{ x: number; y: number }> => {
  const c = [];
  for (let x = x0; x <= x1; x++) c.push({ x, y: Y });
  return c;
};

/** No level deck meets ground track, and no ramp slopes down into a deck. */
function expectConsistent(w: WorldState, label = ''): void {
  expect(directJoins(w.tiles), label).toEqual([]);
  for (let x = 1; x < MAP_SIZE - 1; x++) {
    const t = w.tiles[Y][x];
    if (!isElRailRamp(t)) continue;
    const dx = t.elevatedDeck!.rampConnectDir === 2 ? 1 : -1;
    expect(isElRailDeck(w.tiles[Y][x + dx]), `${label} ramp at ${x} slopes into a deck: ${row(w, x - 6, x + 6)}`).toBe(false);
  }
}

describe('AD9 el-rail ramps: convergent fix-up (review transit-ad9 #1, #2, #3, #5, #6)', () => {
  it('extending a viaduct past its ground-side ramp levels the old ramp and ramps at the new end', () => {
    const w = flatWorld();
    for (let x = 40; x <= 52; x++) w.tiles[Y][x].structure = 'rail_track';
    w.markAllRenderDirty();
    w.applyToolToTiles('civ_el_rail', lineCoords(30, 39));
    expect(row(w, 38, 43)).toBe('D D R21 R20 T T');
    // Drag the viaduct further, over the ramp tiles
    const res = w.applyToolToTiles('civ_el_rail', lineCoords(39, 46));
    expect(res.appliedCount).toBe(7); // 40..46 (39 is already built)
    expect(row(w, 38, 50)).toBe('D D D D D D D D D R21 R20 T T');
    // The track under the old ramp is still there, under the deck
    expect(w.tiles[Y][41].structure).toBe('rail_track');
    expectConsistent(w);
    expect(ensureElRailRamps(w.tiles)).toEqual([]);
  });

  it('laying deck on the ground track beyond a viaduct-side ramp levels that ramp again', () => {
    const w = flatWorld();
    layout(w, 30, 39, 40, 40);
    w.tiles[Y][41].structure = 'house';
    w.markTileDirty(41, Y);
    evaluateCitySystems(w);
    expect(row(w, 36, 41)).toBe('D D R21 R20 T .');
    // The house goes, track continues, and the player extends the viaduct onto it
    for (let x = 41; x <= 50; x++) w.tiles[Y][x].structure = 'rail_track';
    w.markAllRenderDirty();
    w.applyToolToTiles('civ_el_rail', lineCoords(40, 45));
    expect(row(w, 36, 49)).toBe('D D D D D D D D D D R21 R20 T T');
    expectConsistent(w);
    expect(ensureElRailRamps(w.tiles)).toEqual([]);
  });

  it('a one-tile viaduct beside a level crossing is stable over 5 evaluations and never loses the player tile', () => {
    for (const overTrack of [false, true]) {
      const w = flatWorld();
      w.tiles[Y][39].elevatedDeck = { kind: 'el_rail', roadDir: 2 };
      if (overTrack) w.tiles[Y][39].structure = 'rail_track';
      w.tiles[Y][40].structure = 'road';
      w.tiles[Y][40].hasRailCrossing = true;
      for (let x = 41; x <= 44; x++) w.tiles[Y][x].structure = 'rail_track';
      for (let x = 34; x <= 38; x++) w.tiles[Y][x].structure = 'rail_track';
      w.markAllRenderDirty();
      const counts: number[] = [];
      for (let i = 0; i < 5; i++) {
        counts.push(ensureElRailRamps(w.tiles).length);
        expect(w.tiles[Y][39].elevatedDeck?.kind, `overTrack=${overTrack} eval ${i}`).toBe('el_rail');
      }
      // The west side gets its ground ramp once; nothing changes after that
      expect(counts.slice(1)).toEqual([0, 0, 0, 0]);
      expect(isElRailDeck(w.tiles[Y][39])).toBe(true);
      expect(row(w, 36, 41)).toBe('T R20 R21 D X T');
      // The evaluation loop stops marking tiles dirty
      for (let i = 0; i < 2; i++) evaluateCitySystems(w);
      const v0 = w.renderDirtyVersion;
      for (let i = 0; i < 5; i++) evaluateCitySystems(w);
      expect(w.renderDirtyVersion).toBe(v0);
      expect(isElRailDeck(w.tiles[Y][39])).toBe(true);
    }
  });

  it('short viaducts between crossings and track settle in one pass and keep every player tile', () => {
    const crossing = (w: WorldState, x: number): void => {
      w.tiles[Y][x].structure = 'road';
      w.tiles[Y][x].hasRailCrossing = true;
    };
    const fixtures: Array<(w: WorldState) => void> = [
      // 2-tile viaduct, crossing east, track west
      (w) => {
        layout(w, 38, 39, 33, 37);
        crossing(w, 40);
      },
      // 3-tile viaduct with crossings at both ends
      (w) => {
        layout(w, 37, 39, 41, 44);
        crossing(w, 36);
        crossing(w, 40);
      },
      // Two viaducts with two track tiles between them
      (w) => {
        layout(w, 30, 37, 38, 39);
        for (let x = 40; x <= 45; x++) w.tiles[Y][x].elevatedDeck = { kind: 'el_rail', roadDir: 2 };
      },
      // Two viaducts with one track tile between them
      (w) => {
        layout(w, 30, 37, 38, 38);
        for (let x = 39; x <= 45; x++) w.tiles[Y][x].elevatedDeck = { kind: 'el_rail', roadDir: 2 };
      },
      // A viaduct laid over the middle of a track run
      (w) => {
        layout(w, 35, 39, 30, 45);
      },
    ];
    for (const [k, f] of fixtures.entries()) {
      const w = flatWorld();
      f(w);
      const playerTiles = (): number[] =>
        w.tiles[Y].filter((t) => t.elevatedDeck?.kind === 'el_rail' && t.elevatedDeck.rampOrigin !== 'ground').map((t) => t.x);
      const before = playerTiles();
      ensureElRailRamps(w.tiles);
      for (let i = 0; i < 4; i++) expect(ensureElRailRamps(w.tiles), `fixture ${k} eval ${i + 2}`).toEqual([]);
      expect(playerTiles(), `fixture ${k}: player tiles kept`).toEqual(before);
      expectConsistent(w, `fixture ${k}`);
    }
  });

  it('never slopes a deck over a road, and a crossing street gets no arm into a rail ramp', () => {
    const w = flatWorld();
    layout(w, 30, 39, 41, 44);
    w.tiles[Y][39].structure = 'road'; // the viaduct's end tile stands over a road
    w.tiles[Y][38].structure = 'road';
    w.tiles[Y][40].structure = 'road';
    w.tiles[Y][40].hasRailCrossing = true;
    w.markAllRenderDirty();
    ensureElRailRamps(w.tiles);
    expect(isElRailDeck(w.tiles[Y][39])).toBe(true); // no valid ramp position: the join is left as it is
    expect(isElRailDeck(w.tiles[Y][38])).toBe(true);
    expect(ensureElRailRamps(w.tiles)).toEqual([]);

    // Ground-side ramp next to a level-crossing street: the street keeps its N/S arms only
    const c = flatWorld();
    layout(c, 30, 39, 40, 41);
    for (const y of [Y - 1, Y, Y + 1]) c.tiles[y][42].structure = 'road';
    c.tiles[Y][42].hasRailCrossing = true;
    c.markAllRenderDirty();
    ensureElRailRamps(c.tiles);
    expect(isElRailRamp(c.tiles[Y][41])).toBe(true);
    expect(computeRoadTileTopology(c.tiles, 42, Y).orthoMask & 8).toBe(0);
  });

  it('a steep ramp next to a station tapers its drawn tracks the way the trains do', () => {
    const w = flatWorld();
    layout(w, 30, 39, 40, 40);
    w.tiles[Y][41].structure = 'train_station';
    w.tiles[Y][38].structure = 'road'; // no viaduct-side room: a single steep ramp on the ground side
    w.markAllRenderDirty();
    evaluateCitySystems(w);
    expect(w.tiles[Y][40].elevatedDeck).toMatchObject({ isRamp: true, rampLen: 1 });
    const mesh = new TerrainMeshCache();
    w.markAllRenderDirty();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    const batches = { solid: new GeoBatch(), emissive: new GeoBatch(), glass: new GeoBatch(), metal: new GeoBatch(), ground: new GeoBatch(), water: new GeoBatch() };
    buildRoadsChunk({ state: w, tiles: w.tiles, mesh, x0: 32, y0: 48, x1: 32 + CHUNK, y1: 48 + CHUNK, season: 'Summer', batches });
    const f = railTrackFactorAt(w.tiles, 40.9, Y + 0.5, 1, 0);
    expect(f).toBeLessThan(0.5);
    let maxLat = 0;
    const g = batches.metal;
    for (let i = 0; i < g.pos.length; i += 3) {
      if (g.pos[i] > 40.88 && g.pos[i] < 40.92 && Math.abs(g.pos[i + 2] - Y - 0.5) < 0.3) maxLat = Math.max(maxLat, Math.abs(g.pos[i + 2] - Y - 0.5));
    }
    // Rails close in with the taper (full double track would put them at offset + half gauge)
    expect(maxLat).toBeGreaterThan(0);
    expect(maxLat).toBeLessThan(RAIL_TRACK_OFFSET * (f + 0.15) + RAIL_GAUGE_HALF + 0.02);
  });

  it('costs nothing between topology changes: gated on the rail topology version', () => {
    const w = flatWorld();
    layout(w, 30, 39, 40, 46);
    expect(syncElRailRamps(w)).toBeGreaterThan(0);
    // Unchanged topology: the gate skips the work (so a write that skipped markTileDirty goes unnoticed)
    w.tiles[Y][41].elevatedDeck = undefined;
    expect(syncElRailRamps(w)).toBe(0);
    expect(w.tiles[Y][41].elevatedDeck).toBeUndefined();
    // Marking that tile (it is next to an el-rail tile) re-runs the fix-up and repairs the ramp
    w.markTileDirty(41, Y);
    expect(syncElRailRamps(w)).toBe(1);
    expect(isElRailRamp(w.tiles[Y][41])).toBe(true);
    // Edits far from any el-rail tile do not bump the version
    const v = w.railTopologyVersion;
    w.markTileDirty(100, 100);
    expect(w.railTopologyVersion).toBe(v);
    const t0 = performance.now();
    for (let i = 0; i < 1000; i++) syncElRailRamps(w);
    expect(performance.now() - t0).toBeLessThan(25);

    // A map with no el-rail at all: one scan, then nothing
    const empty = flatWorld();
    expect(syncElRailRamps(empty)).toBe(0);
    const t1 = performance.now();
    for (let i = 0; i < 1000; i++) syncElRailRamps(empty);
    expect(performance.now() - t1).toBeLessThan(25);
  });
});

describe('AD9 el-rail ramps: round-2 review (#2 junctions, #5 resync, #10 non-track joins and old saves)', () => {
  it('never slopes a T-junction viaduct tile: the branch deck keeps meeting a level deck', () => {
    const w = flatWorld();
    layout(w, 30, 39, 40, 40);
    w.tiles[Y][41].structure = 'house';
    // Branch going south from tile 38 (the tile behind the end tile)
    w.tiles[Y + 1][38].elevatedDeck = { kind: 'el_rail', roadDir: 4 };
    w.tiles[Y + 2][38].elevatedDeck = { kind: 'el_rail', roadDir: 4 };
    w.markAllRenderDirty();
    ensureElRailRamps(w.tiles);
    expect(isElRailDeck(w.tiles[Y][38])).toBe(true);
    expect(isElRailDeck(w.tiles[Y][39])).toBe(true);
    expect(isElRailDeck(w.tiles[Y + 1][38])).toBe(true);
    expect(ensureElRailRamps(w.tiles)).toEqual([]);

    // The junction at the end tile itself (L shape) is level too
    const l = flatWorld();
    layout(l, 30, 39, 40, 40);
    l.tiles[Y][41].structure = 'house';
    l.tiles[Y - 1][39].elevatedDeck = { kind: 'el_rail', roadDir: 0 };
    l.markAllRenderDirty();
    ensureElRailRamps(l.tiles);
    expect(isElRailDeck(l.tiles[Y][39])).toBe(true);
    expect(isElRailDeck(l.tiles[Y][38])).toBe(true);
  });

  it('a junction at a level crossing is left alone instead of sloping the junction tile', () => {
    const w = flatWorld();
    layout(w, 30, 39, 41, 41);
    w.tiles[Y][40].structure = 'road';
    w.tiles[Y][40].hasRailCrossing = true;
    w.tiles[Y + 1][39].elevatedDeck = { kind: 'el_rail', roadDir: 4 };
    w.markAllRenderDirty();
    ensureElRailRamps(w.tiles);
    expect(isElRailDeck(w.tiles[Y][39])).toBe(true);
    // The same fixture without the branch does ramp the end tile
    const n = flatWorld();
    layout(n, 30, 39, 41, 41);
    n.tiles[Y][40].structure = 'road';
    n.tiles[Y][40].hasRailCrossing = true;
    n.markAllRenderDirty();
    ensureElRailRamps(n.tiles);
    expect(isElRailRamp(n.tiles[Y][39])).toBe(true);
  });

  it('the safety-net resync repairs an unmarked tile write within about a minute of play', () => {
    expect(EL_RAIL_RESYNC_TICKS).toBeLessThanOrEqual(48);
    const w = flatWorld();
    layout(w, 30, 39, 40, 46);
    expect(syncElRailRamps(w)).toBeGreaterThan(0);
    w.tiles[Y][41].elevatedDeck = undefined;
    w.totalTicks += EL_RAIL_RESYNC_TICKS - 1;
    expect(syncElRailRamps(w)).toBe(0);
    w.totalTicks += 1;
    expect(syncElRailRamps(w)).toBe(1);
    expect(isElRailRamp(w.tiles[Y][41])).toBe(true);
  });

  it('a viaduct ending at a grade-transition station, rail bridge or depot ramps, while an elevated-only station/freight stays level', () => {
    for (const structure of ['train_station', 'rail_bridge', 'transit_depot', 'freight_depot'] as const) {
      const w = flatWorld();
      layout(w, 30, 39, 41, 41);
      w.tiles[Y][40].structure = structure;
      w.markAllRenderDirty();
      ensureElRailRamps(w.tiles);
      expect(isElRailRamp(w.tiles[Y][39]), structure).toBe(true);
      expect(ensureElRailRamps(w.tiles), structure).toEqual([]);
    }
    for (const structure of ['train_station', 'freight_depot'] as const) {
      const w = flatWorld();
      layout(w, 30, 39, 100, 100);
      w.tiles[Y][40].structure = structure;
      w.markAllRenderDirty();
      ensureElRailRamps(w.tiles);
      expect(isElRailDeck(w.tiles[Y][39]), `${structure} elevated terminus`).toBe(true);
      expect(ensureElRailRamps(w.tiles), structure).toEqual([]);
    }
  });

  it('an old-save steep crossing ramp on a viaduct tile over track keeps its player tile', () => {
    const w = flatWorld();
    layout(w, 30, 38, 41, 41);
    w.tiles[Y][39].structure = 'rail_track';
    w.tiles[Y][39].elevatedDeck = { kind: 'el_rail', roadDir: 2, isRamp: true, rampConnectDir: 2, rampLen: 1, rampStep: 0 }; // no rampOrigin
    w.tiles[Y][40].structure = 'road';
    w.tiles[Y][40].hasRailCrossing = true;
    w.markAllRenderDirty();
    ensureElRailRamps(w.tiles);
    expect(w.tiles[Y][39].elevatedDeck?.kind).toBe('el_rail');
    expect(w.tiles[Y][39].structure).toBe('rail_track');
    expect(ensureElRailRamps(w.tiles)).toEqual([]);
    // An old ground-side ramp (downhill neighbour is track) is still taken for a ground-origin ramp
    const g = flatWorld();
    layout(g, 30, 39, 40, 43);
    g.tiles[Y][40].elevatedDeck = { kind: 'el_rail', roadDir: 2, isRamp: true, rampConnectDir: 2, rampLen: 2, rampStep: 1 };
    g.tiles[Y][41].elevatedDeck = { kind: 'el_rail', roadDir: 2, isRamp: true, rampConnectDir: 2, rampLen: 2, rampStep: 0 };
    g.markAllRenderDirty();
    ensureElRailRamps(g.tiles);
    expect(row(g, 38, 42)).toBe('D D R21 R20 T');
    expect(g.tiles[Y][40].elevatedDeck?.rampOrigin).toBe('ground');
  });
});
