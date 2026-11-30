/**
 * Expressway overpass drawing: the deck stays raised over bends, junction-side tiles, diagonal runs and road ends
 * (never at grade), street cars drive under it at grade while expressway cars ride over it, and a chunk redraws when
 * a tile a few away along the overpass changes.
 */
import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { TrafficManager } from '../render3d/dynamic/traffic.ts';
import { HeightSample, buildFilletedSpline, sampleWorldHeight } from '../render3d/dynamic/paths.ts';
import type { DynamicEmitter } from '../render3d/dynamic/types.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { computeChunkSignature, overpassHaloTiles } from '../render3d/renderer3d.ts';
import { emitOverpassDeck } from '../render3d/roads/overpassDeck.ts';
import {
  OVERPASS_INFLUENCE_RADIUS,
  OVERPASS_LIFT,
  overpassCrossMask,
  overpassDeckPoints,
  overpassLift,
  overpassSpanAt,
} from '../render3d/roads/overpassGeometry.ts';
import { surfaceRoadYAt } from '../render3d/roads/splines.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { WorldState } from '../sim/engine.ts';
import type { Tile } from '../types.ts';

function arena(): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  for (let y = 28; y < 62; y++) {
    for (let x = 28; x < 62; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.resourceNode = 'none';
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
      t.roadDir = undefined;
      t.diagEdges = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = undefined;
      t.hasOverpass = undefined;
      t.hasRailCrossing = undefined;
      t.historic = undefined;
    }
  }
  return w;
}

function road(w: WorldState, x: number, y: number, style: 'highway' | 'street', dir?: Tile['roadDir']): Tile {
  const t = w.tiles[y][x];
  t.structure = 'road';
  t.roadStyle = style;
  t.roadDir = dir;
  t.buildProgress = 100;
  return t;
}

function overpass(w: WorldState, x: number, y: number, dir: Tile['roadDir']): Tile {
  const t = road(w, x, y, 'highway', dir);
  t.hasOverpass = true;
  return t;
}

/** A vertical street through column x, rows y0..y1 (under any overpass tile in it). */
function streetV(w: WorldState, x: number, y0: number, y1: number): void {
  for (let y = y0; y <= y1; y++) if (!w.tiles[y][x].hasOverpass) road(w, x, y, 'street');
}

function makeMesh(w: WorldState): TerrainMeshCache {
  const mesh = new TerrainMeshCache();
  mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
  return mesh;
}

function makeCtx(w: WorldState, mesh: TerrainMeshCache, cx: number, cy: number): ChunkBuildContext {
  const batches: ChunkBatches = {
    solid: new GeoBatch(),
    emissive: new GeoBatch(),
    glass: new GeoBatch(),
    metal: new GeoBatch(),
    ground: new GeoBatch(),
    water: new GeoBatch(),
  };
  return {
    state: w,
    tiles: w.tiles,
    mesh,
    x0: cx * CHUNK,
    y0: cy * CHUNK,
    x1: (cx + 1) * CHUNK,
    y1: (cy + 1) * CHUNK,
    season: 'Summer',
    batches,
  };
}

function yRange(ctx: ChunkBuildContext): { minY: number; maxY: number } {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const b of [ctx.batches.ground, ctx.batches.solid]) {
    for (let i = 1; i < b.pos.length; i += 3) {
      minY = Math.min(minY, b.pos[i]);
      maxY = Math.max(maxY, b.pos[i]);
    }
  }
  return { minY, maxY };
}

/** Highest point of the deck alone, over the bare road surface. */
function deckRise(w: WorldState, tx: number, ty: number): number {
  const mesh = makeMesh(w);
  const ctx = makeCtx(w, mesh, Math.floor(tx / CHUNK), Math.floor(ty / CHUNK));
  emitOverpassDeck(ctx, tx, ty, w.tiles[ty][tx]);
  const { maxY } = yRange(ctx);
  return maxY - surfaceRoadYAt(mesh, w.tiles, tx + 0.5, ty + 0.5);
}

describe('overpass deck over bends, ends and diagonals', () => {
  it('a straight approach: level over the tile, easing to grade over the neighbour', () => {
    const w = arena();
    for (let x = 36; x <= 44; x++) road(w, x, 40, 'highway', 2);
    overpass(w, 40, 40, 2);
    streetV(w, 40, 37, 43);
    expect(overpassSpanAt(w.tiles, 40, 40)?.sideB).toBe('approach');
    expect(overpassLift(w.tiles, 40.5, 40.5)).toBe(OVERPASS_LIFT);
    expect(overpassLift(w.tiles, 41.02, 40.5)).toBeGreaterThan(OVERPASS_LIFT * 0.9);
    expect(overpassLift(w.tiles, 41.99, 40.5)).toBeLessThan(0.01);
    expect(overpassLift(w.tiles, 43.5, 40.5)).toBe(0);
  });

  it('an approach that is a bend still gets a raised deck, curving along the bend', () => {
    const w = arena();
    // East-west highway, overpass at (40,40) over a street, then the road turns south at (41,40)
    for (let x = 36; x <= 39; x++) road(w, x, 40, 'highway', 2);
    overpass(w, 40, 40, 2);
    road(w, 41, 40, 'highway', 2);
    for (let y = 41; y <= 44; y++) road(w, 41, y, 'highway', 4);
    streetV(w, 40, 37, 43);
    const span = overpassSpanAt(w.tiles, 40, 40)!;
    expect(span.sideA).toBe('approach');
    expect(span.sideB).toBe('approach');
    // The bend tile eases down along its own curve: high at the shared edge, grade at the south exit
    expect(overpassLift(w.tiles, 41.02, 40.5)).toBeGreaterThan(OVERPASS_LIFT * 0.9);
    expect(overpassLift(w.tiles, 41.5, 40.98)).toBeLessThan(0.01);
    expect(overpassLift(w.tiles, 41.5, 40.5)).toBeGreaterThan(0.01);
    // The deck follows the bend: some of its points have turned south of the highway line
    const pts = overpassDeckPoints(w.tiles, 40, 40)!;
    expect(Math.max(...pts.map((p) => p[2]))).toBeGreaterThan(40.62);
    expect(Math.max(...pts.map((p) => p[1]))).toBe(OVERPASS_LIFT);
    // And the built geometry is raised over the road surface (not drawn at grade)
    expect(deckRise(w, 40, 40)).toBeGreaterThan(OVERPASS_LIFT - 0.02);
  });

  it('a junction on the approach, a bridge or the road end land the deck inside its own tile, still raised', () => {
    const w = arena();
    // East side: next tile has a street joining it (a junction), west side: the road simply ends
    overpass(w, 40, 40, 2);
    road(w, 41, 40, 'highway', 2);
    road(w, 42, 40, 'highway', 2);
    road(w, 41, 41, 'street');
    streetV(w, 40, 37, 43);
    const span = overpassSpanAt(w.tiles, 40, 40)!;
    expect(span.sideA).toBe('end');
    expect(span.sideB).toBe('end');
    // Climbs inside the tile: grade at each edge, full height over the crossing street
    expect(overpassLift(w.tiles, 40.01, 40.5)).toBeLessThan(0.02);
    expect(overpassLift(w.tiles, 40.99, 40.5)).toBeLessThan(0.02);
    expect(overpassLift(w.tiles, 40.5, 40.5)).toBe(OVERPASS_LIFT);
    expect(overpassLift(w.tiles, 41.5, 40.5)).toBe(0); // the junction tile itself stays flat
    expect(deckRise(w, 40, 40)).toBeGreaterThan(OVERPASS_LIFT - 0.02);
    // The lone overpass tile at a road end is raised too
    const lone = arena();
    overpass(lone, 45, 45, 2);
    streetV(lone, 45, 42, 48);
    expect(overpassLift(lone.tiles, 45.5, 45.5)).toBe(OVERPASS_LIFT);
    expect(deckRise(lone, 45, 45)).toBeGreaterThan(OVERPASS_LIFT - 0.02);
  });

  it('a diagonal run draws raised, corner to corner', () => {
    const w = arena();
    for (const [x, y] of [
      [38, 39],
      [39, 40],
      [40, 41],
    ] as const) {
      const t = road(w, x, y, 'highway', 3);
      t.diagEdges = x === 38 ? 2 : x === 40 ? 8 : 2 | 8;
    }
    w.tiles[40][39].hasOverpass = true;
    streetV(w, 39, 38, 43);
    const span = overpassSpanAt(w.tiles, 39, 40)!;
    expect(span).not.toBeNull();
    expect(Math.abs(span.armA.dx) + Math.abs(span.armA.dy)).toBe(2);
    expect(Math.abs(span.armB.dx) + Math.abs(span.armB.dy)).toBe(2);
    expect(overpassLift(w.tiles, 39.5, 40.5)).toBe(OVERPASS_LIFT);
    const pts = overpassDeckPoints(w.tiles, 39, 40)!;
    // Inside its own tile the deck runs corner to corner (NW to SE)...
    const inside = pts.filter((p) => Math.floor(p[0]) === 39 && Math.floor(p[2]) === 40);
    expect(inside.length).toBeGreaterThan(4);
    for (const p of inside) expect(Math.abs(p[0] - 39 - (p[2] - 40))).toBeLessThan(0.01);
    // ...and carries on, easing down, into the staircase tiles at each end
    expect(Math.min(...pts.map((p) => p[0]))).toBeLessThan(39);
    expect(Math.max(...pts.map((p) => p[0]))).toBeGreaterThan(40);
    expect(Math.max(...pts.map((p) => p[1]))).toBe(OVERPASS_LIFT);
    expect(deckRise(w, 39, 40)).toBeGreaterThan(OVERPASS_LIFT - 0.02);
  });

  it('two overpasses a tile apart are level through the gap', () => {
    const w = arena();
    for (let x = 36; x <= 46; x++) road(w, x, 40, 'highway', 2);
    overpass(w, 39, 40, 2);
    overpass(w, 41, 40, 2);
    streetV(w, 39, 37, 43);
    streetV(w, 41, 37, 43);
    expect(overpassLift(w.tiles, 40.5, 40.5)).toBe(OVERPASS_LIFT);
    expect(overpassLift(w.tiles, 40.05, 40.5)).toBe(OVERPASS_LIFT);
  });

  it('buildRoadsChunk draws the overpass tile with a deck above the road, and finite geometry', () => {
    const w = arena();
    for (let x = 36; x <= 39; x++) road(w, x, 40, 'highway', 2);
    overpass(w, 40, 40, 2);
    road(w, 41, 40, 'highway', 2);
    for (let y = 41; y <= 44; y++) road(w, 41, y, 'highway', 4);
    streetV(w, 40, 37, 43);
    const mesh = makeMesh(w);
    const ctx = makeCtx(w, mesh, 2, 2);
    buildRoadsChunk(ctx);
    const base = surfaceRoadYAt(mesh, w.tiles, 40.5, 40.5);
    expect(yRange(ctx).maxY).toBeGreaterThan(base + OVERPASS_LIFT - 0.02);
    for (const b of [ctx.batches.ground, ctx.batches.solid]) {
      expect(b.pos.every((v) => Number.isFinite(v))).toBe(true);
      expect(b.pos.length).toBe(b.nor.length);
    }
  });
});

describe('traffic over and under an overpass', () => {
  it('street cars under the deck stay at grade; expressway cars ride up over it', () => {
    const w = arena();
    for (let x = 33; x <= 47; x++) road(w, x, 40, 'highway', 2);
    overpass(w, 40, 40, 2);
    streetV(w, 40, 34, 46);
    const mesh = makeMesh(w);
    const hs: HeightSample = { y: 0, hidden: false };
    const grade = sampleWorldHeight(mesh, w.tiles, 40.5, 40.5, 'surface', hs, true).y;
    expect(grade).toBeCloseTo(surfaceRoadYAt(mesh, w.tiles, 40.5, 40.5), 2);
    expect(sampleWorldHeight(mesh, w.tiles, 40.5, 40.5, 'surface', hs).y).toBeCloseTo(grade + OVERPASS_LIFT, 5);
    // Trains (rail layer) crossing under are at grade too
    expect(sampleWorldHeight(mesh, w.tiles, 40.5, 40.5, 'rail', hs).y).toBeCloseTo(grade, 5);

    const tm = new TrafficManager();
    const street: Array<[number, number, number]> = [];
    const highway: Array<[number, number, number]> = [];
    const emitter: DynamicEmitter = {
      emitVehicle(_id, x, y, z, dx, _dy, dz) {
        if (Math.floor(x) !== 40 || Math.floor(z) !== 40) return;
        (Math.abs(dz) > Math.abs(dx) ? street : highway).push([x, y, z]);
      },
      emitWake() {},
      emitTrailFromPoints() {}, emitLight() {},
    };
    for (let i = 0; i < 400; i++) tm.update(w, mesh, 0.1, i * 0.1, 0, 40, 40, 1000, emitter);
    // Cars on the cross street do drive through the overpass tile (the run no longer stops short of it)...
    expect(street.length).toBeGreaterThan(0);
    // ...at grade, passing under the span
    for (const [, y] of street) expect(y).toBeCloseTo(grade, 2);
    // Expressway cars over the middle of the span are on the deck
    const onDeck = highway.filter(([x]) => x > 40.35 && x < 40.65);
    expect(onDeck.length).toBeGreaterThan(0);
    for (const [, y] of onDeck) expect(y).toBeGreaterThan(grade + OVERPASS_LIFT - 0.03);
  });
});

describe('buses and units by heading, and side structures', () => {
  it('a bus-like path along the expressway gets the lift at the overpass tile; one crossing gets none', () => {
    const w = arena();
    for (let x = 33; x <= 47; x++) road(w, x, 40, 'highway', 2);
    overpass(w, 40, 40, 2);
    streetV(w, 40, 34, 46);
    const mesh = makeMesh(w);
    const grade = surfaceRoadYAt(mesh, w.tiles, 40.5, 40.5);
    const hs: HeightSample = { y: 0, hidden: false };
    // By heading: along the expressway rides the deck, across it (the street) stays at grade
    expect(sampleWorldHeight(mesh, w.tiles, 40.5, 40.5, 'surface', hs, [1, 0]).y).toBeCloseTo(grade + OVERPASS_LIFT, 5);
    expect(sampleWorldHeight(mesh, w.tiles, 40.5, 40.5, 'surface', hs, [0, -1]).y).toBeCloseTo(grade, 5);
    // Whole spline, in 'auto' mode: a route along the highway
    const along = buildFilletedSpline(
      [
        [38.5, 40.5],
        [40.5, 40.5],
        [42.5, 40.5],
      ],
      mesh,
      w.tiles,
      'surface',
      false,
      0.28,
      undefined,
      'auto'
    );
    expect(Math.max(...along.ys)).toBeGreaterThan(grade + OVERPASS_LIFT - 0.03);
    // A route along the street, through the overpass tile
    const across = buildFilletedSpline(
      [
        [40.5, 38.5],
        [40.5, 40.5],
        [40.5, 42.5],
      ],
      mesh,
      w.tiles,
      'surface',
      false,
      0.28,
      undefined,
      'auto'
    );
    for (const y of across.ys) expect(y).toBeLessThan(grade + 0.01);
  });

  it('a side ramp or elevated deck beside an overpass no longer bends the deck', () => {
    const build = (side: (w: WorldState) => void): WorldState => {
      const w = arena();
      for (let x = 36; x <= 44; x++) road(w, x, 40, 'highway', 2);
      overpass(w, 40, 40, 2);
      streetV(w, 40, 37, 43);
      side(w);
      return w;
    };
    const straight = (w: WorldState): void => {
      const span = overpassSpanAt(w.tiles, 40, 40)!;
      expect(Math.abs(span.armA.dx) + Math.abs(span.armB.dx)).toBe(2);
      expect(span.armA.dy).toBe(0);
      expect(span.armB.dy).toBe(0);
      expect(Math.max(...overpassDeckPoints(w.tiles, 40, 40)!.map((p) => Math.abs(p[2] - 40.5)))).toBeLessThan(0.01);
    };
    // El-Hwy deck pillar tile just south of the overpass
    straight(
      build((w) => {
        const t = w.tiles[41][40];
        t.structure = 'none';
        t.roadStyle = 'highway_elevated';
        t.elevatedDeck = { kind: 'highway', roadDir: 4 };
      })
    );
    // An on-ramp beside it that leads elsewhere, and one whose connect end points at the overpass tile
    for (const connect of [0, 4] as const) {
      straight(
        build((w) => {
          const t = w.tiles[39][40];
          t.structure = 'highway_ramp';
          t.elevatedDeck = { kind: 'highway', isRamp: true, rampConnectDir: connect };
        })
      );
    }
    // A tile at the end of the line with only a side ramp: still straight along the drag axis
    const lone = arena();
    overpass(lone, 45, 45, 2);
    streetV(lone, 45, 42, 48);
    lone.tiles[44][45].structure = 'highway_ramp';
    lone.tiles[44][45].elevatedDeck = { kind: 'highway', isRamp: true, rampConnectDir: 4 };
    straight2(lone);
    // The street under is still found, and a real bend (ground expressway to the side) still bends
    expect(overpassCrossMask(lone.tiles, 45, 45) & 4).toBe(4);
    const bend = arena();
    overpass(bend, 45, 45, 2);
    road(bend, 46, 45, 'highway', 2);
    streetV(bend, 45, 42, 48);
    road(bend, 45, 46, 'highway', 4);
    const bs = overpassSpanAt(bend.tiles, 45, 45)!;
    expect(bs.armA.dx === 0 || bs.armB.dx === 0).toBe(true);
    function straight2(wl: WorldState): void {
      const sp = overpassSpanAt(wl.tiles, 45, 45)!;
      expect(sp.armA.dy).toBe(0);
      expect(sp.armB.dy).toBe(0);
    }
  });
});

describe('chunk redraw around an overpass', () => {
  it('folds the tiles up to the influence radius around an overpass in the window, once each', () => {
    const w = arena();
    for (let x = 40; x <= 55; x++) road(w, x, 40, 'highway', 2);
    overpass(w, 46, 40, 2);
    // Chunk (2,2) is x 32..47; its signature window is x 31..48
    const xs = 2 * CHUNK - 1;
    const xe = 3 * CHUNK + 1;
    const ys = xs;
    const ye = xe;
    const tiles = overpassHaloTiles(w.tiles, xs, xe, ys, ye);
    const has = (x: number, y: number): boolean => tiles.some((p) => p.x === x && p.y === y);
    expect(has(49, 40)).toBe(true); // two tiles past the 1-tile halo along the highway
    expect(has(46 + OVERPASS_INFLUENCE_RADIUS, 40)).toBe(true);
    expect(has(46 + OVERPASS_INFLUENCE_RADIUS + 1, 40)).toBe(false);
    expect(has(47, 40)).toBe(false); // already inside the window
    expect(new Set(tiles.map((p) => p.y * 1000 + p.x)).size).toBe(tiles.length);
    // No overpass in view: nothing to fold
    expect(overpassHaloTiles(arena().tiles, xs, xe, ys, ye)).toEqual([]);
  });

  it('a tile beyond the halo changes the chunk signature only when an overpass in the chunk reads it', () => {
    const build = (withOverpass: boolean): WorldState => {
      const w = arena();
      for (let x = 40; x <= 55; x++) road(w, x, 40, 'highway', 2);
      if (withOverpass) overpass(w, 46, 40, 2);
      streetV(w, 46, 37, 43);
      return w;
    };
    for (const withOverpass of [true, false]) {
      const w = build(withOverpass);
      const before = computeChunkSignature(w.tiles, 2, 2);
      // (49,40) is two tiles past the chunk's 1-tile halo; give it a side street
      road(w, 49, 41, 'street');
      const after = computeChunkSignature(w.tiles, 2, 2);
      if (withOverpass) expect(after).not.toBe(before);
      else expect(after).toBe(before);
    }
    // Far enough away (beyond the influence radius) never matters
    const w = build(true);
    const before = computeChunkSignature(w.tiles, 2, 2);
    road(w, 46 + OVERPASS_INFLUENCE_RADIUS + 1, 41, 'street');
    expect(computeChunkSignature(w.tiles, 2, 2)).toBe(before);
  });
});

describe('2-wide parallel expressway overpasses', () => {
  it('keeps parallel divided carriageways straight, level across 1-tile overpass gaps, and unbroken on the cross-street beneath', () => {
    const w = arena();
    // 2-wide NS ground expressway at x = 40 (roadDir = 0) and x = 41 (roadDir = 4)
    for (let y = 32; y <= 50; y++) {
      road(w, 40, y, 'highway', 0);
      road(w, 41, y, 'highway', 4);
    }
    // Two EW cross-streets 1 tile apart at y = 40 and y = 42 (gap at y = 41)
    for (const cy of [40, 42]) {
      for (let x = 34; x <= 47; x++) {
        if (x === 40 || x === 41) continue;
        road(w, x, cy, 'street');
      }
      overpass(w, 40, cy, 0);
      overpass(w, 41, cy, 4);
    }

    // Both lanes at y = 40 and y = 42 stay strictly NS (no 90° lateral snap toward parallel partner)
    for (const cx of [40, 41]) {
      const span40 = overpassSpanAt(w.tiles, cx, 40)!;
      const span42 = overpassSpanAt(w.tiles, cx, 42)!;
      expect(span40).not.toBeNull();
      expect(span42).not.toBeNull();
      expect(span40.armA.dx).toBe(0);
      expect(span40.armB.dx).toBe(0);
      expect(span42.armA.dx).toBe(0);
      expect(span42.armB.dx).toBe(0);
      // Both ends connect to approach/gap expressway tiles ('approach' rather than 'end'),
      // and the deck stays flat at full OVERPASS_LIFT across the 1-tile gap at y = 41 (zero rollercoaster dip)
      const northSide40 = span40.armA.dy < 0 ? span40.sideA : span40.sideB;
      const southSide40 = span40.armA.dy > 0 ? span40.sideA : span40.sideB;
      const northSide42 = span42.armA.dy < 0 ? span42.sideA : span42.sideB;
      const southSide42 = span42.armA.dy > 0 ? span42.sideA : span42.sideB;
      expect(northSide40).toBe('approach');
      expect(southSide40).toBe('approach');
      expect(northSide42).toBe('approach');
      expect(southSide42).toBe('approach');

      const deck40 = overpassDeckPoints(w.tiles, cx, 40)!;
      const gapHalf40 = deck40.filter(([, , z]) => z >= 40.5);
      expect(gapHalf40.length).toBeGreaterThan(2);
      for (const [, lift] of gapHalf40) expect(lift).toBeCloseTo(OVERPASS_LIFT, 5);

      // Gap tile y = 41 stays flat at full OVERPASS_LIFT
      expect(overpassLift(w.tiles, cx + 0.5, 41.5)).toBeCloseTo(OVERPASS_LIFT, 5);

      // Both parallel overpass lanes report full EW crossMask (2 | 8 = 10) so cross-streets don't dead-end in the middle
      expect(overpassCrossMask(w.tiles, cx, 40)).toBe(10);
      expect(overpassCrossMask(w.tiles, cx, 42)).toBe(10);
    }

    // Verify cross-street cars traverse BOTH x = 40 and x = 41 at grade beneath the 2-wide overpass
    const mesh = makeMesh(w);
    const grade = surfaceRoadYAt(mesh, w.tiles, 40.5, 40.5);
    const tm = new TrafficManager();
    let seen40 = 0;
    let seen41 = 0;
    const emitter: DynamicEmitter = {
      emitVehicle(_id, x, y, z, dx, _dy, dz) {
        if (Math.floor(z) !== 40 || Math.abs(dx) <= Math.abs(dz)) return;
        if (Math.floor(x) === 40) {
          seen40++;
          expect(y).toBeCloseTo(grade, 2);
        } else if (Math.floor(x) === 41) {
          seen41++;
          expect(y).toBeCloseTo(grade, 2);
        }
      },
      emitWake() {},
      emitTrailFromPoints() {}, emitLight() {},
    };
    for (let i = 0; i < 450; i++) tm.update(w, mesh, 0.1, i * 0.1, 0, 40.5, 40.5, 1000, emitter);
    expect(seen40).toBeGreaterThan(0);
    expect(seen41).toBeGreaterThan(0);
  });
});
