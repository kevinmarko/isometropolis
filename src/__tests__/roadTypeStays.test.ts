/**
 * The player can paint a new road type directly over any existing road, bridge, or road tunnel bore without
 * demolishing it first. Perpendicular crossings with a ground highway still form grade-separated overpasses /
 * underpasses, while painting the same road type again continues to widen it (road level).
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import type { Coord, RoadStyle } from '../types.ts';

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

function drag(w: WorldState, a: Coord, b: Coord, style: RoadStyle) {
  w.activeRoadStyle = style;
  return w.applyToolToTiles('civ_road', line(a, b));
}

const styles = (w: WorldState, a: Coord, b: Coord): Array<string | undefined> =>
  line(a, b).map((c) => w.tiles[c.y][c.x].roadStyle);

describe('painting road types directly over existing roads', () => {
  for (const [first, second] of [
    ['street', 'tree_avenue'],
    ['tree_avenue', 'street'],
    ['dirt', 'avenue_4lane'],
    ['cobble', 'bus_tram'],
    ['bus_tram', 'bike_green'],
    ['street', 'highway'],
    ['highway', 'street'],
    ['highway', 'tree_avenue'],
  ] as Array<[RoadStyle, RoadStyle]>) {
    it(`repaints a ${first} into a ${second} via brush drag and corridor drag without demolishing`, () => {
      const w = arena();
      drag(w, { x: 36, y: 44 }, { x: 50, y: 44 }, first);
      const res = drag(w, { x: 36, y: 44 }, { x: 50, y: 44 }, second);
      expect(res.appliedCount).toBe(15);
      expect(styles(w, { x: 36, y: 44 }, { x: 50, y: 44 }).every((s) => s === second)).toBe(true);
      // Converting along a road stays at grade (no spurious overpass on straight repaint)
      expect(line({ x: 36, y: 44 }, { x: 50, y: 44 }).every((c) => !w.tiles[c.y][c.x].hasOverpass)).toBe(true);

      // Corridor planner also repaints directly back to `first`
      const plan = w.planCorridor({ tool: 'civ_road', start: { x: 36, y: 44 }, end: { x: 50, y: 44 }, roadStyle: first });
      expect(plan.valid).toBe(true);
      const corrRes = w.applyCorridorPlan(plan, { tool: 'civ_road', roadStyle: first });
      expect(corrRes.appliedCount).toBe(15);
      expect(styles(w, { x: 36, y: 44 }, { x: 50, y: 44 }).every((s) => s === first)).toBe(true);
    });
  }

  it('allows single-tile repainting and shows a Convert preview label', () => {
    const w = arena();
    drag(w, { x: 36, y: 44 }, { x: 50, y: 44 }, 'street');
    w.activeRoadStyle = 'highway';
    const preview = w.previewToolDetails('civ_road', line({ x: 36, y: 44 }, { x: 50, y: 44 }));
    expect(preview.validTiles).toBe(15);
    expect(preview.label).toMatch(/Convert/i);

    const res = drag(w, { x: 40, y: 44 }, { x: 40, y: 44 }, 'highway');
    expect(res.appliedCount).toBe(1);
    expect(w.tiles[44][40].roadStyle).toBe('highway');
    expect(w.tiles[44][40].hasOverpass).toBeFalsy();
  });

  it('repaints an existing bridge in place via both brush drag and corridor drag', () => {
    const w = arena();
    for (let x = 42; x <= 44; x++) {
      w.tiles[44][x].elevation = 0;
      w.tiles[44][x].terrain = 'water';
    }
    drag(w, { x: 40, y: 44 }, { x: 46, y: 44 }, 'street');
    expect(w.tiles[44][43].structure).toBe('bridge');
    expect(w.tiles[44][43].roadStyle).toBe('street');

    expect(drag(w, { x: 40, y: 44 }, { x: 46, y: 44 }, 'tree_avenue').appliedCount).toBe(7);
    expect(w.tiles[44][43].structure).toBe('bridge');
    expect(w.tiles[44][43].roadStyle).toBe('tree_avenue');

    const plan = w.planCorridor({ tool: 'civ_road', start: { x: 40, y: 44 }, end: { x: 46, y: 44 }, roadStyle: 'avenue_4lane' });
    expect(w.applyCorridorPlan(plan, { tool: 'civ_road', roadStyle: 'avenue_4lane' }).appliedCount).toBe(7);
    expect(w.tiles[44][43].structure).toBe('bridge');
    expect(w.tiles[44][43].roadStyle).toBe('avenue_4lane');
  });

  it('extending past an old road repaints the overlapped part and builds the extension, with undo/redo', () => {
    const w = arena();
    drag(w, { x: 36, y: 44 }, { x: 42, y: 44 }, 'street');
    const res = drag(w, { x: 36, y: 44 }, { x: 48, y: 44 }, 'tree_avenue');
    expect(res.appliedCount).toBe(13);
    expect(styles(w, { x: 36, y: 44 }, { x: 48, y: 44 }).every((s) => s === 'tree_avenue')).toBe(true);

    expect(w.undo().restored).toBe(true);
    expect(styles(w, { x: 36, y: 44 }, { x: 42, y: 44 }).every((s) => s === 'street')).toBe(true);
    expect(w.tiles[44][48].structure).toBe('none');

    expect(w.redo().restored).toBe(true);
    expect(styles(w, { x: 36, y: 44 }, { x: 48, y: 44 }).every((s) => s === 'tree_avenue')).toBe(true);
  });

  it('drawing the same type again still widens it', () => {
    const w = arena();
    drag(w, { x: 36, y: 44 }, { x: 42, y: 44 }, 'street');
    drag(w, { x: 36, y: 44 }, { x: 42, y: 44 }, 'street');
    expect(w.tiles[44][39].level).toBe(2);
    expect(w.tiles[44][39].roadStyle).toBe('street');
  });
});

describe('grade-separated highway crossings stay intact when repainting', () => {
  it('a ground highway dragged perpendicularly across a street builds an overpass over it', () => {
    const w = arena();
    drag(w, { x: 45, y: 36 }, { x: 45, y: 54 }, 'street');
    const res = drag(w, { x: 36, y: 44 }, { x: 54, y: 44 }, 'highway');
    expect(res.appliedCount).toBeGreaterThan(0);
    expect(w.tiles[44][45].roadStyle).toBe('highway');
    expect(w.tiles[44][45].hasOverpass).toBe(true);
    expect(w.tiles[40][45].roadStyle).toBe('street');
    expect(w.tiles[44][40].hasOverpass).toBeFalsy();
  });

  it('a ground highway crosses two parallel streets side by side as overpasses', () => {
    const w = arena();
    drag(w, { x: 45, y: 36 }, { x: 45, y: 54 }, 'street');
    drag(w, { x: 46, y: 36 }, { x: 46, y: 54 }, 'street');
    expect(drag(w, { x: 36, y: 44 }, { x: 54, y: 44 }, 'highway').appliedCount).toBeGreaterThan(0);
    expect(w.tiles[44][45].hasOverpass).toBe(true);
    expect(w.tiles[44][46].hasOverpass).toBe(true);
  });

  it('still lets an elevated highway run above a street, which stays', () => {
    const w = arena();
    drag(w, { x: 36, y: 44 }, { x: 50, y: 44 }, 'street');
    const res = w.applyToolToTiles('civ_highway', line({ x: 36, y: 44 }, { x: 50, y: 44 }));
    expect(res.appliedCount).toBeGreaterThan(0);
    expect(w.tiles[44][43].roadStyle).toBe('street');
    expect(w.tiles[44][43].elevatedDeck?.kind).toBe('highway');
  });

  for (const via of ['brush', 'corridor'] as const) {
    it(`a street drawn perpendicularly across a highway passes under it, and repainting that street keeps the overpass (${via})`, () => {
      const w = arena();
      drag(w, { x: 36, y: 44 }, { x: 54, y: 44 }, 'highway');
      if (via === 'brush') {
        expect(drag(w, { x: 45, y: 38 }, { x: 45, y: 50 }, 'street').appliedCount).toBeGreaterThan(0);
      } else {
        const plan = w.planCorridor({ tool: 'civ_road', start: { x: 45, y: 38 }, end: { x: 45, y: 50 }, roadStyle: 'street' });
        expect(w.applyCorridorPlan(plan, { tool: 'civ_road', roadStyle: 'street' }).appliedCount).toBeGreaterThan(0);
      }
      expect(w.tiles[44][45].roadStyle).toBe('highway');
      expect(w.tiles[44][45].hasOverpass).toBe(true);
      expect(w.tiles[43][45].roadStyle).toBe('street');
      expect(w.tiles[45][45].roadStyle).toBe('street');

      // Repainting the N-S cross-street into a tree_avenue keeps the E-W highway overpass intact
      if (via === 'brush') {
        expect(drag(w, { x: 45, y: 38 }, { x: 45, y: 50 }, 'tree_avenue').appliedCount).toBe(12);
      } else {
        const plan = w.planCorridor({ tool: 'civ_road', start: { x: 45, y: 38 }, end: { x: 45, y: 50 }, roadStyle: 'tree_avenue' });
        expect(w.applyCorridorPlan(plan, { tool: 'civ_road', roadStyle: 'tree_avenue' }).appliedCount).toBe(12);
      }
      expect(w.tiles[44][45].roadStyle).toBe('highway');
      expect(w.tiles[44][45].hasOverpass).toBe(true);
      expect(w.tiles[43][45].roadStyle).toBe('tree_avenue');
      expect(w.tiles[45][45].roadStyle).toBe('tree_avenue');
    });
  }
});
