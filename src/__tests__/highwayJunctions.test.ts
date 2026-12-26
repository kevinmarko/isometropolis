/**
 * Ground expressways never meet at grade: a drag that crosses another expressway builds a cloverleaf, one that ends
 * against its side builds a T, and a junction with no room passes over as an unconnected overpass. An expressway
 * over a street is an overpass the street runs under without being able to turn onto the highway.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';
import { findCarRoute } from '../sim/trafficSolver.ts';
import { computeRoadTileTopology, getCloverleafPaths } from '../render3d/roads/splines.ts';
import { OVERPASS_LIFT, isOverpassTile, overpassLift } from '../render3d/roads/overpassGeometry.ts';
import { HIGHWAY_DECK_H, ROAD_LIFT } from '../render3d/coords3d.ts';
import type { TerrainMeshCache } from '../render/terrainMesh.ts';
import type { Coord, Tile } from '../types.ts';

function arena(): WorldState {
  const w = cachedWorldFromKey('highwayJunctions:default', () => new WorldState());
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
    expect(isOverpassTile(w.tiles[44][45])).toBe(true);
    expect(overpassLift(w.tiles, 45.5, 44.5)).toBe(OVERPASS_LIFT);
    expect(overpassLift(w.tiles, 44.95, 44.5)).toBeGreaterThan(OVERPASS_LIFT * 0.95);
    expect(overpassLift(w.tiles, 44.05, 44.5)).toBeLessThan(0.01);
    expect(overpassLift(w.tiles, 42.5, 44.5)).toBe(0);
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
      // Loops keep their 0.19 half width inside the footprint. A T's ramps also reach the edge the joining road
      // comes in by (north here), end on, to meet it.
      for (const pt of p.loops.flat()) {
        expect(pt[0]).toBeGreaterThanOrEqual(ox + 0.19 - 1e-6);
        expect(pt[0]).toBeLessThanOrEqual(ox + p.w - 0.19 + 1e-6);
        expect(pt[2]).toBeGreaterThanOrEqual(oy + (kind === 'T' ? 0 : 0.19) - 1e-6);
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

  it('a T has no dead end: both ramps start on the joining road and end up on the flyover', () => {
    for (const from of ['north', 'south', 'east', 'west'] as const) {
      const w = arena();
      const ns = from === 'east' || from === 'west'; // the through road, which flies over
      drag(w, ns ? { x: 45, y: 36 } : { x: 36, y: 44 }, ns ? { x: 45, y: 54 } : { x: 54, y: 44 });
      const start = { north: { x: 45, y: 36 }, south: { x: 45, y: 54 }, east: { x: 54, y: 44 }, west: { x: 36, y: 44 } }[from];
      drag(w, start, { x: 45 + (from === 'east' ? 1 : from === 'west' ? -1 : 0), y: 44 + (from === 'south' ? 1 : from === 'north' ? -1 : 0) });
      const p = getCloverleafPaths(w.tiles[44][45], mesh, w.tiles);
      expect(p.loops.length, from).toBe(2);
      // the edge of the footprint the joining road arrives at
      const edge = {
        north: { x: 45.5, z: p.origin.y },
        south: { x: 45.5, z: p.origin.y + p.h },
        west: { x: p.origin.x, z: 44.5 },
        east: { x: p.origin.x + p.w, z: 44.5 },
      }[from];
      for (const ramp of p.loops) {
        const ends = [ramp[0], ramp[ramp.length - 1]].sort((a, b) => a[1] - b[1]);
        const [low, high] = ends;
        expect(low[1], from).toBeCloseTo(p.baseY + ROAD_LIFT, 3);
        expect(Math.hypot(low[0] - edge.x, low[2] - edge.z), from).toBeLessThan(0.25);
        expect(high[1], from).toBeCloseTo(p.baseY + HIGHWAY_DECK_H, 2);
        expect(Math.hypot(high[0] - 45.5, high[2] - 44.5), from).toBeLessThan(0.45);
      }
      // the lower road stops at the fork, well short of the flyover
      for (const q of p.lowerDeck) expect(Math.hypot(q[0] - 45.5, q[2] - 44.5), from).toBeGreaterThan(0.9);
      expect(p.lowerCapStart || p.lowerCapEnd).toBe(false);
    }
  }, 60000);

  it('the X cloverleaf is symmetric on the crossing although its 4x4 footprint cannot centre on it', () => {
    for (const upper of ['NS', 'EW'] as const) {
      const w = arena();
      // The second drag flies over
      if (upper === 'NS') {
        drag(w, { x: 36, y: 44 }, { x: 54, y: 44 });
        drag(w, { x: 45, y: 36 }, { x: 45, y: 54 });
      } else {
        drag(w, { x: 45, y: 36 }, { x: 45, y: 54 });
        drag(w, { x: 36, y: 44 }, { x: 54, y: 44 });
      }
      const j = w.tiles[44][45];
      expect(j.structure).toBe('highway_interchange');
      const p = getCloverleafPaths(j, mesh, w.tiles);
      expect(p.upperAxis).toBe(upper);
      expect(p.atGrade).toBe(true);
      const ox = p.origin.x;
      const oy = p.origin.y;
      // The junction is off the footprint's middle: 1.5 to one edge, 2.5 to the other, on both axes
      expect(p.centre).toEqual({ x: 45.5, z: 44.5 });
      expect([45.5 - ox, ox + p.w - 45.5].sort()).toEqual([1.5, 2.5]);
      expect([44.5 - oy, oy + p.h - 44.5].sort()).toEqual([1.5, 2.5]);

      const ns = upper === 'NS';
      const along = (q: number[]): number => (ns ? q[2] : q[0]);
      const across = (q: number[]): number => (ns ? q[0] : q[2]);
      const jAlong = ns ? 44.5 : 45.5;
      const jAcross = ns ? 45.5 : 44.5;
      const gradeY = p.baseY + ROAD_LIFT;
      const deckY = p.baseY + HIGHWAY_DECK_H;

      // Upper deck: on the junction column (row) end to end, at deck height over the junction centre
      for (const q of p.upperDeck) expect(across(q)).toBeCloseTo(jAcross, 6);
      const over = p.upperDeck.find((q) => Math.abs(along(q) - jAlong) < 1e-6);
      expect(over).toBeDefined();
      expect(over![1]).toBeCloseTo(deckY, 6);
      // Lower deck: on the junction row (column), passing through the junction centre at grade
      for (const q of p.lowerDeck) expect(along(q)).toBeCloseTo(jAlong, 6);
      const under = p.lowerDeck.find((q) => Math.abs(across(q) - jAcross) < 1e-6);
      expect(under).toBeDefined();
      expect(under![1]).toBeCloseTo(gradeY, 6);

      // Both roads line up with the expressway tiles just outside the footprint on all four sides
      const uEnds = [p.upperDeck[0], p.upperDeck[p.upperDeck.length - 1]];
      const lEnds = [p.lowerDeck[0], p.lowerDeck[p.lowerDeck.length - 1]];
      for (const [ends, alongUpper] of [
        [uEnds, true],
        [lEnds, false],
      ] as const) {
        for (const e of ends) {
          // Step just past the footprint edge in the direction the road leaves
          const ax = alongUpper === ns ? 0 : Math.sign(e[0] - 45.5);
          const az = alongUpper === ns ? Math.sign(e[2] - 44.5) : 0;
          const tx = Math.floor(e[0] + ax * 0.5);
          const tz = Math.floor(e[2] + az * 0.5);
          const outside = w.tiles[tz][tx];
          expect(isAtGradeHighway(outside)).toBe(true);
          expect(outside.multiTileOrigin ?? null).toBeNull();
          // The end sits on the footprint edge, on that tile's centre line, at grade
          if (ax !== 0) {
            expect(e[0]).toBeCloseTo(ax > 0 ? ox + p.w : ox, 6);
            expect(e[2]).toBeCloseTo(outside.y + 0.5, 6);
          } else {
            expect(e[2]).toBeCloseTo(az > 0 ? oy + p.h : oy, 6);
            expect(e[0]).toBeCloseTo(outside.x + 0.5, 6);
          }
          expect(e[1]).toBeCloseTo(gradeY, 6);
        }
      }

      // The flyover ramps are the same length each side: it leaves deck height and lands at grade at the same
      // distance from the junction on both sides, and is mirror-symmetric where both sides exist
      const ramp = (s: 1 | -1): { top: number; foot: number } => {
        const side = p.upperDeck
          .map((q) => ({ d: (along(q) - jAlong) * s, y: q[1] }))
          .filter((r) => r.d >= -1e-6)
          .sort((a, b) => a.d - b.d);
        const top = Math.max(...side.filter((r) => r.y > deckY - 1e-6).map((r) => r.d));
        const foot = side.find((r) => r.y < gradeY + 1e-6)!.d;
        return { top, foot };
      };
      const r0 = ramp(-1);
      const r1 = ramp(1);
      expect(r0.top).toBeCloseTo(r1.top, 6);
      expect(r0.foot).toBeCloseTo(r1.foot, 6);
      expect(r0.foot - r0.top).toBeCloseTo(1, 6);
      expect(r0.foot).toBeLessThanOrEqual(1.5 + 1e-6);
      const yAt = (d: number): number => {
        const q = p.upperDeck.find((qq) => Math.abs(along(qq) - jAlong - d) < 1e-6);
        expect(q).toBeDefined();
        return q![1];
      };
      for (let k = 1; k <= 12; k++) expect(yAt(k / 8)).toBeCloseTo(yAt(-k / 8), 6);
      // Past the ramp foot on the long side it carries on at grade to the edge
      for (const q of p.upperDeck) if (Math.abs(along(q) - jAlong) >= 1.5 - 1e-6) expect(q[1]).toBeCloseTo(gradeY, 6);

      // The loops stay inside the footprint, and within the 1.5 the junction has on its short sides
      expect(p.loops.length).toBe(4);
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const q of p.loops.flat()) {
        expect(q[0]).toBeGreaterThanOrEqual(ox + 0.19 - 1e-6);
        expect(q[0]).toBeLessThanOrEqual(ox + p.w - 0.19 + 1e-6);
        expect(q[2]).toBeGreaterThanOrEqual(oy + 0.19 - 1e-6);
        expect(q[2]).toBeLessThanOrEqual(oy + p.h - 0.19 + 1e-6);
        expect(Math.abs(q[0] - 45.5)).toBeLessThanOrEqual(1.5 - 0.19 + 1e-6);
        expect(Math.abs(q[2] - 44.5)).toBeLessThanOrEqual(1.5 - 0.19 + 1e-6);
        minX = Math.min(minX, q[0]);
        maxX = Math.max(maxX, q[0]);
        minZ = Math.min(minZ, q[2]);
        maxZ = Math.max(maxZ, q[2]);
      }
      // ... and sit symmetrically round the junction
      expect(45.5 - minX).toBeCloseTo(maxX - 45.5, 6);
      expect(44.5 - minZ).toBeCloseTo(maxZ - 44.5, 6);
      // Each loop lands at grade and tops out at the flyover's height
      for (const loop of p.loops) {
        expect(Math.min(loop[0][1], loop[loop.length - 1][1])).toBeCloseTo(gradeY, 6);
        expect(Math.max(loop[0][1], loop[loop.length - 1][1])).toBeCloseTo(deckY, 6);
      }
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
