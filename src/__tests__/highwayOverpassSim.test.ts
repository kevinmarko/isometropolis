/**
 * Sim side of expressway overpasses: a diagonal expressway over a street splits into two traffic levels (highway on its
 * diagonal arms, street on the orthogonal ones, never connected), and a rail drag cannot tear down an auto-built interchange.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { findCarRoute } from '../sim/trafficSolver.ts';
import { isDiagonalOverpass, overpassAxis } from '../sim/constants.ts';
import type { Coord } from '../types.ts';

function arena(): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 5;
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
      t.diagEdges = undefined;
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

function corridor(w: WorldState, tool: 'civ_road' | 'civ_rail', a: Coord, b: Coord, style: 'highway' | 'street', diag = false) {
  w.activeRoadStyle = style;
  const plan = w.planCorridor({ tool, start: a, end: b, roadStyle: style, allowDiagonal: diag, snap: true });
  return w.applyCorridorPlan(plan, { tool, roadStyle: style });
}

function drag(w: WorldState, tool: string, a: Coord, b: Coord, style: 'highway' | 'street' = 'highway') {
  w.activeRoadStyle = style;
  return w.applyToolToTiles(tool as never, line(a, b));
}

describe('diagonal expressway overpass traffic', () => {
  it('splits into a diagonal highway level and an orthogonal street level that never connect', () => {
    const w = arena();
    drag(w, 'civ_road', { x: 36, y: 44 }, { x: 54, y: 44 }, 'street');
    expect(corridor(w, 'civ_road', { x: 38, y: 37 }, { x: 52, y: 51 }, 'highway', true).appliedCount).toBeGreaterThan(0);
    const o = w.tiles[44][45];
    expect(o.structure).toBe('road');
    expect(o.roadStyle).toBe('highway');
    expect(o.hasOverpass).toBe(true);
    expect(isDiagonalOverpass(o)).toBe(true);
    expect(overpassAxis(o)).toBeNull();

    // Both roads stay routable through the crossing
    const streetRoute = findCarRoute(w.tiles, { x: 36, y: 44 }, { x: 54, y: 44 });
    expect(streetRoute).not.toBeNull();
    expect(streetRoute!.some((c) => c.x === 45 && c.y === 44)).toBe(true);
    const hwyRoute = findCarRoute(w.tiles, { x: 38, y: 37 }, { x: 52, y: 51 });
    expect(hwyRoute).not.toBeNull();
    expect(hwyRoute!.some((c) => c.x === 45 && c.y === 44)).toBe(true);

    // Cut the street east of the crossing and the highway at its north-west arm, so the only way from the street's
    // end onto the highway's south-east half is to turn at the crossing tile itself
    for (let x = 46; x <= 54; x++) w.tiles[44][x].structure = 'none';
    w.tiles[43][44].structure = 'none';
    expect(findCarRoute(w.tiles, { x: 44, y: 44 }, { x: 47, y: 46 })).toBeNull();
    expect(findCarRoute(w.tiles, { x: 47, y: 46 }, { x: 44, y: 44 })).toBeNull();
    // Both roads still pass through it
    expect(findCarRoute(w.tiles, { x: 36, y: 44 }, { x: 45, y: 44 })).not.toBeNull();
    expect(findCarRoute(w.tiles, { x: 46, y: 45 }, { x: 52, y: 51 })).not.toBeNull();
  }, 60000);

  it('an orthogonal expressway overpass still splits as before', () => {
    const w = arena();
    drag(w, 'civ_road', { x: 36, y: 44 }, { x: 54, y: 44 }, 'street');
    drag(w, 'civ_road', { x: 45, y: 36 }, { x: 45, y: 54 }, 'highway');
    const o = w.tiles[44][45];
    expect(overpassAxis(o)).toBe('NS');
    expect(isDiagonalOverpass(o)).toBe(false);
    expect(findCarRoute(w.tiles, { x: 36, y: 44 }, { x: 45, y: 36 })).toBeNull();
    expect(findCarRoute(w.tiles, { x: 36, y: 44 }, { x: 54, y: 44 })).not.toBeNull();
  }, 60000);
});

describe('rail drags and auto-built interchanges', () => {
  it('a rail drag through a cloverleaf leaves the interchange tiles intact', () => {
    const w = arena();
    drag(w, 'civ_road', { x: 36, y: 44 }, { x: 54, y: 44 });
    drag(w, 'civ_road', { x: 45, y: 36 }, { x: 45, y: 54 });
    const j = w.tiles[44][45];
    expect(j.structure).toBe('highway_interchange');
    const cells: Coord[] = [];
    for (let y = 0; y < 60; y++)
      for (let x = 0; x < 60; x++) if (w.tiles[y][x].structure === 'highway_interchange') cells.push({ x, y });
    expect(cells.length).toBeGreaterThan(0);
    const before = cells.map((c) => w.tiles[c.y][c.x].elevatedDeck?.atGrade);

    corridor(w, 'civ_rail', { x: 36, y: 43 }, { x: 54, y: 43 }, 'street');
    corridor(w, 'civ_rail', { x: 44, y: 36 }, { x: 44, y: 54 }, 'street');
    w.applyToolToTiles('civ_rail', line({ x: 36, y: 45 }, { x: 54, y: 45 }));
    for (const c of cells) {
      expect(w.tiles[c.y][c.x].structure).toBe('highway_interchange');
    }
    expect(cells.map((c) => w.tiles[c.y][c.x].elevatedDeck?.atGrade)).toEqual(before);
    expect(w.tiles[44][45].multiTileSize).toEqual({ w: 4, h: 4 });
  }, 60000);
});
