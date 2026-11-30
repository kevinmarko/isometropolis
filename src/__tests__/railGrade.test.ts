/**
 * Ground rail grading (render/railGrade.ts via TerrainMeshCache): track over a hill follows a smooth, slope-limited
 * profile with no cross-bank, terrain beside it meets it, anchors (stations, viaduct ends, ramps) hold, and a rail
 * edit invalidates every chunk whose heights it moved.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { RAIL_MAX_GRADE } from '../render/railGrade.ts';
import { surfaceRoadYAt } from '../render3d/roads/splines.ts';
import { ELEV_UNIT, HIGHWAY_DECK_H, ROAD_LIFT } from '../render3d/coords3d.ts';
import { resetTile } from './helpers/render3dProbe.ts';
import { MAP_SIZE, type Tile } from '../types.ts';

const Y = 60;
const X0 = 30;
const X1 = 70;

function world(): WorldState {
  const w = new WorldState();
  for (const row of w.tiles) for (const t of row) resetTile(t);
  w.districts = [];
  w.units = [];
  w.transitLines = [];
  return w;
}

/** A steep stepped hill (elevation 1 -> 4 -> 1) across x = 44..56, every row. */
function hill(w: WorldState): void {
  for (const row of w.tiles) {
    for (const t of row) {
      const d = Math.abs(t.x - 50);
      t.elevation = d <= 4 ? 4 : d <= 5 ? 3 : d <= 6 ? 2 : 1;
    }
  }
}

function layEW(w: WorldState, y = Y, x0 = X0, x1 = X1): void {
  for (let x = x0; x <= x1; x++) w.tiles[y][x].structure = 'rail_track';
}

function build(w: WorldState, mesh = new TerrainMeshCache(), v = 1): TerrainMeshCache {
  mesh.rebuildIfNeeded(w.tiles, v);
  return mesh;
}

const vh = (m: TerrainMeshCache, x: number, y: number): number => m.vertexH[y * m.stride + x];

describe('ground rail grading', () => {
  it('rail over a hill: continuous, slope-limited, no cross-bank, smooth', () => {
    const w = world();
    hill(w);
    layEW(w);
    const m = build(w);
    // No cross-bank: both corners of every edge across the track agree
    for (let x = X0; x <= X1 + 1; x++) expect(vh(m, x, Y)).toBeCloseTo(vh(m, x, Y + 1), 6);
    // Slope bounded per tile, and no sharp kinks between consecutive tiles
    let prevSlope = 0;
    for (let x = X0; x <= X1; x++) {
      const s = vh(m, x + 1, Y) - vh(m, x, Y);
      expect(Math.abs(s)).toBeLessThanOrEqual(RAIL_MAX_GRADE * 1.05);
      if (x > X0) expect(Math.abs(s - prevSlope)).toBeLessThanOrEqual(0.2);
      prevSlope = s;
    }
    // Height continuous across tile seams along the centreline (exact surface the track and trains use)
    for (let x = X0 + 1; x <= X1; x++) {
      const a = surfaceRoadYAt(m, w.tiles, x - 1e-4, Y + 0.5);
      const b = surfaceRoadYAt(m, w.tiles, x + 1e-4, Y + 0.5);
      expect(Math.abs(a - b)).toBeLessThan(1e-3);
    }
    // The hilltop is cut and the profile stays between the valley and the summit
    expect(vh(m, 50, Y)).toBeLessThan(4);
    expect(vh(m, 50, Y)).toBeGreaterThan(1);
    // Terrain off the corridor keeps its natural heights
    expect(vh(m, 50, Y - 3)).toBeCloseTo(4, 6);
  });

  it('flat ground is untouched', () => {
    const w = world();
    for (const row of w.tiles) for (const t of row) t.elevation = 2;
    layEW(w);
    const m = build(w);
    for (let x = X0; x <= X1 + 1; x++) {
      expect(vh(m, x, Y)).toBeCloseTo(2, 6);
      expect(vh(m, x, Y + 1)).toBeCloseTo(2, 6);
    }
  });

  it('diagonal staircase and level crossing are graded too', () => {
    const w = world();
    hill(w);
    for (let k = 0; k < 30; k++) {
      w.tiles[40 + k][35 + k].structure = 'rail_track';
      w.tiles[40 + k][36 + k].structure = 'rail_track';
    }
    const cross = w.tiles[55][51];
    cross.structure = 'road';
    cross.hasRailCrossing = true;
    const m = build(w);
    for (let k = 0; k < 29; k++) {
      const a = vh(m, 36 + k, 41 + k);
      const b = vh(m, 37 + k, 42 + k);
      expect(Math.abs(b - a)).toBeLessThanOrEqual(RAIL_MAX_GRADE * Math.SQRT2 * 1.1);
    }
  });

  it('a station at the track end pins the grade to its platform', () => {
    const w = world();
    hill(w);
    layEW(w, Y, 44, 60);
    // 2x2 station pad west of the track at x=42..43, elevation 5 terrain under it
    for (let y = Y; y <= Y + 1; y++) {
      for (let x = 42; x <= 43; x++) {
        const t = w.tiles[y][x];
        t.structure = 'train_station';
        t.multiTileOrigin = { x: 42, y: Y };
      }
    }
    const m = build(w);
    const pad = w.tiles[Y][42].elevation;
    expect(vh(m, 44, Y)).toBeCloseTo(pad, 6);
    expect(vh(m, 45, Y)).toBeCloseTo(vh(m, 45, Y + 1), 6);
    expect(Math.abs(vh(m, 45, Y) - pad)).toBeLessThanOrEqual(RAIL_MAX_GRADE * 1.05);
  });

  it('ground near a viaduct end and under its ramp stays below the deck, level across the track', () => {
    // Coordinator repro shape: viaduct x=21 y=112..124 at elevation 1; ground track north into a hill (4, then 3)
    const w = world();
    const X = 21;
    for (const row of w.tiles) for (const t of row) t.elevation = t.y >= 111 ? 1 : t.y >= 104 ? 4 : 3;
    for (let y = 112; y <= 124; y++) w.tiles[y][X].elevatedDeck = { kind: 'el_rail', roadDir: 4 };
    for (let y = 95; y <= 111; y++) w.tiles[y][X].structure = 'rail_track';
    // Ground-origin ramp on 110 (step 0) / 111 (step 1), downhill to the north
    for (const [y, step] of [[110, 0], [111, 1]] as const) {
      w.tiles[y][X].elevatedDeck = { kind: 'el_rail', roadDir: 0, isRamp: true, rampConnectDir: 0, rampLen: 2, rampStep: step, rampOrigin: 'ground' };
    }
    const m = build(w);
    const deckE = 1 + (HIGHWAY_DECK_H - ROAD_LIFT) / ELEV_UNIT;
    // Ramp tiles: every corner at or below the low edge (row 110) and the deck, level across the track
    const low = vh(m, X, 110);
    expect(low).toBeLessThanOrEqual(deckE + 1e-6);
    for (let y = 110; y <= 112; y++) {
      expect(vh(m, X, y)).toBeCloseTo(vh(m, X + 1, y), 6);
      expect(vh(m, X, y)).toBeLessThanOrEqual(low + 1e-6);
    }
    // The viaduct's own ground stays at its elevation (its deck height reads the ground under it)
    expect(vh(m, X, 112)).toBeLessThanOrEqual(1 + 1e-6);
    // Ground track north of the ramp: a cutting from the deck level, slope-limited
    for (let y = 95; y < 110; y++) {
      expect(Math.abs(vh(m, X, y + 1) - vh(m, X, y))).toBeLessThanOrEqual(RAIL_MAX_GRADE * 1.05);
      expect(vh(m, X, y)).toBeLessThanOrEqual(deckE + (110 - y) * RAIL_MAX_GRADE + 1e-6);
    }
  });

  it('a rail edit regrades far vertices, stamps their blocks and queues their chunks', () => {
    const w = world();
    hill(w);
    layEW(w, Y, 20, 47);
    const m = build(w);
    m.takeGradeDirtyChunks();
    const prev = Float32Array.from(m.vertexH);
    // A station at the line's end on the summit pins the grade there: the approach regrades well outside the edit
    for (let y = Y; y <= Y + 1; y++) {
      for (let x = 48; x <= 49; x++) {
        w.tiles[y][x].structure = 'train_station';
        w.tiles[y][x].multiTileOrigin = { x: 48, y: Y };
      }
    }
    build(w, m, 2);
    const FAR = 39; // 9 tiles from the edit, beyond its own GEO_EDIT_RADIUS
    expect(vh(m, FAR, Y)).toBeGreaterThan(prev[Y * m.stride + FAR] + 0.05);
    const chunks = m.takeGradeDirtyChunks();
    const cps = MAP_SIZE / 16;
    for (let vx = 18; vx <= 49; vx++) {
      if (m.vertexH[Y * m.stride + vx] !== prev[Y * m.stride + vx]) expect(chunks).toContain((Y >> 4) * cps + (vx >> 4));
    }
    expect(m.blockStamp[(Y >> 4) * Math.ceil(MAP_SIZE / 16) + (FAR >> 4)]).toBe(m.geoVersion);
    expect(m.takeGradeDirtyChunks()).toEqual([]);
  });

  it('is deterministic and a no-op rebuild changes nothing', () => {
    const w = world();
    hill(w);
    layEW(w);
    const a = build(w);
    const b = build(w);
    expect(Array.from(a.vertexH)).toEqual(Array.from(b.vertexH));
    const geo = a.geoVersion;
    a.rebuildIfNeeded(w.tiles, 7);
    expect(a.geoVersion).toBe(geo);
  });
});

void (null as unknown as Tile);
