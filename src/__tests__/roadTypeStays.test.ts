/**
 * A road keeps the type it was built as. Dragging another type over it leaves it alone, and a ground highway may cross
 * a street (going over it) but never replaces one: that drag is refused whole, so no half-built highway is left.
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

const styles = (w: WorldState, a: Coord, b: Coord): Array<string | undefined> => line(a, b).map((c) => w.tiles[c.y][c.x].roadStyle);

describe('a ground highway never replaces a street', () => {
  for (const street of ['street', 'cobble', 'tree_avenue', 'avenue_4lane', 'bus_tram'] as RoadStyle[]) {
    it(`refuses a highway drawn along a ${street}`, () => {
      const w = arena();
      drag(w, { x: 36, y: 44 }, { x: 50, y: 44 }, street);
      const res = drag(w, { x: 34, y: 44 }, { x: 52, y: 44 }, 'highway');
      expect(res.appliedCount).toBe(0);
      expect(res.reason).toMatch(/replace a street/i);
      expect(styles(w, { x: 36, y: 44 }, { x: 50, y: 44 }).every((s) => s === street)).toBe(true);
      // nothing of the refused drag is left on the open ground either side
      expect(w.tiles[44][34].structure).toBe('none');
      expect(w.tiles[44][52].structure).toBe('none');
    });
  }

  it('refuses a click that would turn one street tile into highway', () => {
    const w = arena();
    drag(w, { x: 36, y: 44 }, { x: 50, y: 44 }, 'street');
    const res = drag(w, { x: 40, y: 44 }, { x: 40, y: 44 }, 'highway');
    expect(res.appliedCount).toBe(0);
    expect(w.tiles[44][40].roadStyle).toBe('street');
  });

  it('says so while the drag is still being drawn', () => {
    const w = arena();
    drag(w, { x: 36, y: 44 }, { x: 50, y: 44 }, 'street');
    w.activeRoadStyle = 'highway';
    const preview = w.previewToolDetails('civ_road', line({ x: 36, y: 44 }, { x: 50, y: 44 }));
    expect(preview.validTiles).toBe(0);
    expect(preview.label).toMatch(/street/i);
    const plan = w.planCorridor({ tool: 'civ_road', start: { x: 36, y: 44 }, end: { x: 50, y: 44 } });
    expect(plan.valid).toBe(false);
    expect(plan.invalidReason).toMatch(/replace a street/i);
  });

  it('refuses the same drag when it comes through the corridor planner', () => {
    const w = arena();
    drag(w, { x: 36, y: 44 }, { x: 50, y: 44 }, 'tree_avenue');
    const plan = w.planCorridor({ tool: 'civ_road', start: { x: 36, y: 44 }, end: { x: 50, y: 44 }, roadStyle: 'highway' });
    const res = w.applyCorridorPlan(plan, { tool: 'civ_road', roadStyle: 'highway' });
    expect(res.appliedCount).toBe(0);
    expect(w.tiles[44][43].roadStyle).toBe('tree_avenue');
  });

  it('still crosses a street, going over it', () => {
    const w = arena();
    drag(w, { x: 45, y: 36 }, { x: 45, y: 54 }, 'street');
    const res = drag(w, { x: 36, y: 44 }, { x: 54, y: 44 }, 'highway');
    expect(res.appliedCount).toBeGreaterThan(0);
    expect(w.tiles[44][45].roadStyle).toBe('highway');
    expect(w.tiles[44][45].hasOverpass).toBe(true);
    expect(w.tiles[40][45].roadStyle).toBe('street');
  });

  it('still crosses two streets side by side', () => {
    const w = arena();
    drag(w, { x: 45, y: 36 }, { x: 45, y: 54 }, 'street');
    drag(w, { x: 46, y: 36 }, { x: 46, y: 54 }, 'street');
    expect(drag(w, { x: 36, y: 44 }, { x: 54, y: 44 }, 'highway').appliedCount).toBeGreaterThan(0);
  });

  it('still lets an elevated highway run above a street, which stays', () => {
    const w = arena();
    drag(w, { x: 36, y: 44 }, { x: 50, y: 44 }, 'street');
    const res = w.applyToolToTiles('civ_highway', line({ x: 36, y: 44 }, { x: 50, y: 44 }));
    expect(res.appliedCount).toBeGreaterThan(0);
    expect(w.tiles[44][43].roadStyle).toBe('street');
    expect(w.tiles[44][43].elevatedDeck?.kind).toBe('highway');
  });
});

describe('a road keeps the type it was built as', () => {
  for (const [first, second] of [['street', 'tree_avenue'], ['tree_avenue', 'street'], ['highway', 'street'], ['dirt', 'avenue_4lane']] as Array<[RoadStyle, RoadStyle]>) {
    it(`a ${first} stays when a ${second} is drawn along it`, () => {
      const w = arena();
      drag(w, { x: 36, y: 44 }, { x: 50, y: 44 }, first);
      const res = drag(w, { x: 36, y: 44 }, { x: 50, y: 44 }, second);
      expect(res.appliedCount).toBe(0);
      expect(res.reason).toMatch(/keep the type/i);
      const plan = w.planCorridor({ tool: 'civ_road', start: { x: 36, y: 44 }, end: { x: 50, y: 44 }, roadStyle: second });
      expect(w.applyCorridorPlan(plan, { tool: 'civ_road', roadStyle: second }).appliedCount).toBe(0);
      expect(styles(w, { x: 36, y: 44 }, { x: 50, y: 44 }).every((s) => s === first)).toBe(true);
    });
  }

  it('extending past an old road builds only the new part, and only charges for it', () => {
    const w = arena();
    drag(w, { x: 36, y: 44 }, { x: 42, y: 44 }, 'street');
    const res = drag(w, { x: 36, y: 44 }, { x: 48, y: 44 }, 'tree_avenue');
    expect(res.appliedCount).toBe(6);
    expect(styles(w, { x: 36, y: 44 }, { x: 42, y: 44 }).every((s) => s === 'street')).toBe(true);
    expect(styles(w, { x: 43, y: 44 }, { x: 48, y: 44 }).every((s) => s === 'tree_avenue')).toBe(true);
  });

  it('drawing the same type again still widens it', () => {
    const w = arena();
    drag(w, { x: 36, y: 44 }, { x: 42, y: 44 }, 'street');
    drag(w, { x: 36, y: 44 }, { x: 42, y: 44 }, 'street');
    expect(w.tiles[44][39].level).toBe(2);
    expect(w.tiles[44][39].roadStyle).toBe('street');
  });

  for (const via of ['brush', 'corridor'] as const) {
    it(`a street drawn across a highway passes under it (${via})`, () => {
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
    });
  }

});
