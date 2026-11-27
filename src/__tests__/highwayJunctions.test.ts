/**
 * Ground expressways never meet at grade: a drag that crosses another expressway builds a cloverleaf, one that ends
 * against its side builds a T, and a junction with no room passes over as an unconnected overpass. An expressway
 * over a street is an overpass the street runs under without being able to turn onto the highway.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { findCarRoute } from '../sim/trafficSolver.ts';
import {
  OVERPASS_LIFT,
  computeRoadTileTopology,
  getCloverleafPaths,
  isSpannedOverpass,
  overpassLiftAt,
} from '../render3d/roads/splines.ts';
import { HIGHWAY_DECK_H, ROAD_LIFT } from '../render3d/coords3d.ts';
import type { TerrainMeshCache } from '../render/terrainMesh.ts';
import type { Coord, Tile } from '../types.ts';

function arena(): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;
  for (let y = 30; y < 60; y++) {
    for (let x = 30; x < 60; x++) {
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
      t.tunnelTube = undefined;
      t.isTunnel = undefined;
      t.hasOverpass = undefined;
      t.hasRailCrossing = undefined;
      t.historic = undefined;
    }
  }
  return w;
}

function line(a: Coord, b: Coord): Coord[] {
  const out: Coord[] = [];
  const dx = Math.sign(b.x - a.x);
  const dy = Math.sign(b.y - a.y);
  for (let x = a.x, y = a.y; ; x += dx, y += dy) {
    out.push({ x, y });
    if (x === b.x && y === b.y) break;
  }
  return out;
}

function drag(w: WorldState, a: Coord, b: Coord, style: 'highway' | 'street' = 'highway') {
  w.activeRoadStyle = style;
  const res = w.applyToolToTiles('civ_road', line(a, b));
  expect(res.appliedCount).toBeGreaterThan(0);
  return res;
}

const mesh = {} as TerrainMeshCache; // getCloverleafPaths does not read the mesh

function isAtGradeHighway(t: Tile): boolean {
  return t.structure === 'road' && t.roadStyle === 'highway' && !t.hasOverpass;
}

describe('expressway junctions', () => {
  it('an X crossing becomes a 4x4 cloverleaf centred on it, the new road flying over', () => {
    const w = arena();
    drag(w, { x: 36, y: 44 }, { x: 54, y: 44 });
    drag(w, { x: 45, y: 36 }, { x: 45, y: 54 });
    const j = w.tiles[44][45];
    expect(j.structure).toBe('highway_interchange');
    expect(j.multiTileSize).toEqual({ w: 4, h: 4 });
    expect(j.multiTileOrigin).toEqual({ x: 44, y: 43 });
    expect(j.elevatedDeck?.roadDir).toBe(4); // the north-south drag is the flyover
    expect(j.elevatedDeck?.atGrade).toEqual({ x: 45, y: 44 });
    // No flat 4-way expressway tile anywhere on the two roads
    for (let i = 36; i <= 54; i++) {
      for (const t of [w.tiles[44][i], w.tiles[i][45]]) {
        if (!isAtGradeHighway(t)) continue;
        const arms = [w.tiles[t.y - 1][t.x], w.tiles[t.y + 1][t.x], w.tiles[t.y][t.x - 1], w.tiles[t.y][t.x + 1]].filter(isAtGradeHighway);
        expect(arms.length).toBeLessThan(3);
      }
    }
    // The approach roads draw an arm into it on all four sides (N=1 E=2 S=4 W=8)
    expect(computeRoadTileTopology(w.tiles, 45, 42).orthoMask & 4).toBe(4);
    expect(computeRoadTileTopology(w.tiles, 45, 47).orthoMask & 1).toBe(1);
    expect(computeRoadTileTopology(w.tiles, 43, 44).orthoMask & 2).toBe(2);
    expect(computeRoadTileTopology(w.tiles, 48, 44).orthoMask & 8).toBe(8);
    // Traffic changes between the two highways through it
    const route = findCarRoute(w.tiles, { x: 36, y: 44 }, { x: 45, y: 36 });
    expect(route).not.toBeNull();
    expect(route!.some((c) => w.tiles[c.y][c.x].structure === 'highway_interchange')).toBe(true);
    // And runs straight through both ways on both roads
    expect(findCarRoute(w.tiles, { x: 54, y: 44 }, { x: 36, y: 44 })).not.toBeNull();
    expect(findCarRoute(w.tiles, { x: 45, y: 54 }, { x: 45, y: 36 })).not.toBeNull();
  }, 60000);

  it('an expressway ending against the side of another becomes a 3x3 T', () => {
    const w = arena();
    drag(w, { x: 36, y: 44 }, { x: 54, y: 44 });
    drag(w, { x: 45, y: 36 }, { x: 45, y: 43 });
    const j = w.tiles[44][45];
    expect(j.structure).toBe('highway_interchange');
    expect(j.multiTileSize).toEqual({ w: 3, h: 3 });
    expect(j.multiTileOrigin).toEqual({ x: 44, y: 43 });
    expect(j.elevatedDeck?.roadDir).toBe(2); // the through road flies over
    expect(j.elevatedDeck?.atGrade).toEqual({ x: 45, y: 44, stem: -1 }); // joining road comes from the north
    expect(computeRoadTileTopology(w.tiles, 45, 42).orthoMask & 4).toBe(4);
    expect(computeRoadTileTopology(w.tiles, 43, 44).orthoMask & 2).toBe(2);
    expect(computeRoadTileTopology(w.tiles, 47, 44).orthoMask & 8).toBe(8);
    expect(findCarRoute(w.tiles, { x: 45, y: 36 }, { x: 54, y: 44 })).not.toBeNull();
    expect(findCarRoute(w.tiles, { x: 45, y: 36 }, { x: 36, y: 44 })).not.toBeNull();
  }, 60000);

  it('a drag that ends on the other expressway is a T too', () => {
    const w = arena();
    drag(w, { x: 36, y: 44 }, { x: 54, y: 44 });
    drag(w, { x: 45, y: 54 }, { x: 45, y: 44 });
    const j = w.tiles[44][45];
    expect(j.multiTileSize).toEqual({ w: 3, h: 3 });
    expect(j.elevatedDeck?.atGrade).toEqual({ x: 45, y: 44, stem: 1 }); // from the south
  }, 60000);

  it('the corridor drag builds the interchange as well', () => {
    const w = arena();
    drag(w, { x: 36, y: 44 }, { x: 54, y: 44 });
    w.activeRoadStyle = 'highway';
    const plan = w.planCorridor({ tool: 'civ_road', start: { x: 45, y: 36 }, end: { x: 45, y: 54 }, roadStyle: 'highway' });
    expect(w.applyCorridorPlan(plan, { tool: 'civ_road', roadStyle: 'highway' }).appliedCount).toBeGreaterThan(0);
    expect(w.tiles[44][45].multiTileSize).toEqual({ w: 4, h: 4 });
  }, 60000);

  it('a blocked site falls back to an unconnected overpass, with a notice', () => {
    const w = arena();
    drag(w, { x: 36, y: 44 }, { x: 54, y: 44 });
    // A house in every 4x4 that could hold the crossing
    const h = w.tiles[45][46];
    h.structure = 'house';
    h.buildProgress = 100;
    const res = drag(w, { x: 45, y: 36 }, { x: 45, y: 54 });
    const j = w.tiles[44][45];
    expect(j.structure).toBe('road');
    expect(j.hasOverpass).toBe(true);
    expect(j.roadDir).toBe(4);
    expect(w.tiles[45][46].structure).toBe('house');
    expect(res.reason).toMatch(/overpass/);
    // The two roads pass through each other without connecting
    expect(findCarRoute(w.tiles, { x: 45, y: 40 }, { x: 50, y: 44 })).toBeNull();
    expect(findCarRoute(w.tiles, { x: 40, y: 44 }, { x: 50, y: 44 })).not.toBeNull();
    expect(findCarRoute(w.tiles, { x: 45, y: 40 }, { x: 45, y: 50 })).not.toBeNull();
  }, 60000);

  it('an expressway over a street is an overpass the street cannot turn onto, drawn raised', () => {
    const w = arena();
    drag(w, { x: 45, y: 36 }, { x: 45, y: 54 }, 'street');
    drag(w, { x: 36, y: 44 }, { x: 54, y: 44 });
    const o = w.tiles[44][45];
    expect(o.structure).toBe('road');
    expect(o.roadStyle).toBe('highway');
    expect(o.hasOverpass).toBe(true);
    expect(findCarRoute(w.tiles, { x: 45, y: 40 }, { x: 50, y: 44 })).toBeNull();
    expect(findCarRoute(w.tiles, { x: 40, y: 44 }, { x: 45, y: 40 })).toBeNull();
    const under = findCarRoute(w.tiles, { x: 45, y: 40 }, { x: 45, y: 50 });
    expect(under?.some((c) => c.x === 45 && c.y === 44)).toBe(true);
    const over = findCarRoute(w.tiles, { x: 40, y: 44 }, { x: 50, y: 44 });
    expect(over?.some((c) => c.x === 45 && c.y === 44)).toBe(true);
    // 3D: the deck is up over the street and back at grade at the far end of each approach tile
    expect(isSpannedOverpass(w.tiles, 45, 44)).toBe(true);
    expect(overpassLiftAt(w.tiles, 45.5, 44.5)).toBe(OVERPASS_LIFT);
    expect(overpassLiftAt(w.tiles, 44.95, 44.5)).toBeGreaterThan(OVERPASS_LIFT * 0.95);
    expect(overpassLiftAt(w.tiles, 44.05, 44.5)).toBeLessThan(0.01);
    expect(overpassLiftAt(w.tiles, 42.5, 44.5)).toBe(0);
  }, 60000);

  it('cloverleaf and T geometry: finite, flyover ends at grade, everything inside the footprint', () => {
    for (const kind of ['X', 'T'] as const) {
      const w = arena();
      drag(w, { x: 36, y: 44 }, { x: 54, y: 44 });
      drag(w, { x: 45, y: 36 }, { x: 45, y: kind === 'X' ? 54 : 43 });
      const j = w.tiles[44][45];
      const p = getCloverleafPaths(j, mesh, w.tiles);
      expect(p.atGrade).toBe(true);
      const all = [p.upperDeck, p.lowerDeck, ...p.loops, ...p.slipConnectors].flat();
      for (const pt of all) for (const v of pt) expect(Number.isFinite(v)).toBe(true);
      const ox = p.origin.x;
      const oy = p.origin.y;
      // Loops keep their 0.19 half width inside the footprint
      for (const pt of p.loops.flat()) {
        expect(pt[0]).toBeGreaterThanOrEqual(ox + 0.19 - 1e-6);
        expect(pt[0]).toBeLessThanOrEqual(ox + p.w - 0.19 + 1e-6);
        expect(pt[2]).toBeGreaterThanOrEqual(oy + 0.19 - 1e-6);
        expect(pt[2]).toBeLessThanOrEqual(oy + p.h - 0.19 + 1e-6);
      }
      const gradeY = p.baseY + ROAD_LIFT;
      const deckY = p.baseY + HIGHWAY_DECK_H;
      const first = p.upperDeck[0];
      const last = p.upperDeck[p.upperDeck.length - 1];
      expect(first[1]).toBeCloseTo(gradeY, 5);
      expect(last[1]).toBeCloseTo(gradeY, 5);
      // X: the north-south drag flies over the east-west road. T: the east-west through road flies over.
      const upperNS = kind === 'X';
      expect(p.upperAxis).toBe(upperNS ? 'NS' : 'EW');
      const along = (q: number[]): number => (upperNS ? q[2] : q[0]);
      const across = (q: number[]): number => (upperNS ? q[0] : q[2]);
      // The flyover ends on the approach road's centre line, at the footprint edges
      const lineC = upperNS ? 45.5 : 44.5;
      const edge0 = upperNS ? oy : ox;
      const edge1 = edge0 + (upperNS ? p.h : p.w);
      for (const q of p.upperDeck) expect(across(q)).toBeCloseTo(lineC, 5);
      expect(Math.min(along(first), along(last))).toBeCloseTo(edge0, 5);
      expect(Math.max(along(first), along(last))).toBeCloseTo(edge1, 5);
      // ... and is up at deck height over the crossing
      const jAlong = upperNS ? 44.5 : 45.5;
      const mid = p.upperDeck.reduce((b, q) => (Math.abs(along(q) - jAlong) < Math.abs(along(b) - jAlong) ? q : b));
      expect(mid[1]).toBeCloseTo(deckY, 5);
      // The lower road runs on the other road's centre line
      for (const q of p.lowerDeck) expect(upperNS ? q[2] : q[0]).toBeCloseTo(upperNS ? 44.5 : 45.5, 5);
      expect(p.loops.length).toBe(kind === 'X' ? 4 : 2);
    }
  }, 60000);

  it('undo removes the auto-built interchange and restores the crossing roads', () => {
    const w = arena();
    drag(w, { x: 36, y: 44 }, { x: 54, y: 44 });
    drag(w, { x: 45, y: 36 }, { x: 45, y: 54 });
    expect(w.tiles[44][45].structure).toBe('highway_interchange');
    expect(w.undo().restored).toBe(true);
    for (let y = 43; y <= 46; y++) {
      for (let x = 44; x <= 47; x++) expect(w.tiles[y][x].structure).not.toBe('highway_interchange');
    }
    expect(isAtGradeHighway(w.tiles[44][45])).toBe(true);
    expect(w.tiles[43][45].structure).toBe('none');
  }, 60000);
});
