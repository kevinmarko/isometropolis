/**
 * Polish on the expressway interchanges: the drag preview prices (and names) the interchanges the drag will build,
 * and dragging an expressway over an existing one is a free no-op that keeps it at level 3.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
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

function rich(w: WorldState): void {
  const civ = w.getChosenCiv();
  civ.wood = civ.stone = civ.gold = 100000;
  w.infiniteMana = false;
}

function stock(w: WorldState): [number, number, number] {
  const c = w.getChosenCiv();
  return [c.wood, c.stone, c.gold];
}

/** Preview, then apply, and return both prices. */
function previewVsApply(w: WorldState, drag: Coord[]) {
  w.activeRoadStyle = 'highway';
  const pre = w.previewToolDetails('civ_road', drag);
  const before = stock(w);
  const res = w.applyToolToTiles('civ_road', drag);
  expect(res.appliedCount).toBeGreaterThan(0);
  const after = stock(w);
  return { pre, spent: { wood: before[0] - after[0], stone: before[1] - after[1], gold: before[2] - after[2] } };
}

describe('expressway drag preview includes the interchange', () => {
  it('an X drag previews the cloverleaf price and matches what applying charges', () => {
    const w = arena();
    w.activeRoadStyle = 'highway';
    w.applyToolToTiles('civ_road', line({ x: 35, y: 45 }, { x: 55, y: 45 }));
    rich(w);
    const { pre, spent } = previewVsApply(w, line({ x: 45, y: 35 }, { x: 45, y: 55 }));
    expect(pre.label).toContain('+ cloverleaf');
    expect(pre.woodCost).toBe(spent.wood);
    expect(pre.stoneCost).toBe(spent.stone);
    expect(pre.goldCost).toBe(spent.gold);
    // The same drag with no junction costs strictly less
    const plain = arena();
    rich(plain);
    plain.activeRoadStyle = 'highway';
    const base = plain.previewToolDetails('civ_road', line({ x: 45, y: 35 }, { x: 45, y: 55 }));
    expect(pre.stoneCost).toBeGreaterThan(base.stoneCost);
    expect(base.label).not.toContain('interchange');
  });

  it('a T drag previews the T price and matches what applying charges', () => {
    const w = arena();
    w.activeRoadStyle = 'highway';
    w.applyToolToTiles('civ_road', line({ x: 35, y: 45 }, { x: 55, y: 45 }));
    rich(w);
    const { pre, spent } = previewVsApply(w, line({ x: 45, y: 35 }, { x: 45, y: 44 }));
    expect(pre.label).toContain('+ T-interchange');
    expect(pre.woodCost).toBe(spent.wood);
    expect(pre.stoneCost).toBe(spent.stone);
    expect(pre.goldCost).toBe(spent.gold);
  });

  it('a blocked site previews as an overpass with no interchange price', () => {
    const w = arena();
    w.activeRoadStyle = 'highway';
    w.applyToolToTiles('civ_road', line({ x: 35, y: 45 }, { x: 55, y: 45 }));
    // Uneven ground on every footprint the cloverleaf could take
    for (let y = 43; y <= 46; y++) for (let x = 43; x <= 46; x++) if (y !== 45) w.tiles[y][x].elevation = 2;
    rich(w);
    const { pre, spent } = previewVsApply(w, line({ x: 45, y: 35 }, { x: 45, y: 55 }));
    expect(pre.label).toContain('overpass (no room for interchange)');
    expect(pre.label).not.toContain('cloverleaf');
    expect(pre.woodCost).toBe(spent.wood);
    expect(pre.stoneCost).toBe(spent.stone);
    expect(pre.goldCost).toBe(spent.gold);
  });

  it('a plain expressway drag with no junction keeps its old label', () => {
    const w = arena();
    rich(w);
    w.activeRoadStyle = 'highway';
    const d = w.previewToolDetails('civ_road', line({ x: 35, y: 40 }, { x: 40, y: 40 }));
    expect(d.label).toBe('6 Hwy');
  });
});

describe('re-dragging an expressway', () => {
  it('leaves it at level 3 and charges nothing', () => {
    const w = arena();
    w.activeRoadStyle = 'highway';
    const drag = line({ x: 35, y: 40 }, { x: 45, y: 40 });
    w.applyToolToTiles('civ_road', drag);
    rich(w);
    const before = stock(w);
    const pre = w.previewToolDetails('civ_road', drag);
    expect([pre.woodCost, pre.stoneCost, pre.goldCost]).toEqual([0, 0, 0]);
    expect(pre.validTiles).toBe(0);
    const res = w.applyToolToTiles('civ_road', drag);
    expect(res.appliedCount).toBe(0);
    expect(stock(w)).toEqual(before);
    for (const c of drag) expect(w.tiles[c.y][c.x].level).toBe(3);
  });

  it('repeated re-drags never push an expressway past level 3', () => {
    const w = arena();
    w.activeRoadStyle = 'highway';
    const drag = line({ x: 35, y: 40 }, { x: 40, y: 40 });
    w.applyToolToTiles('civ_road', drag);
    rich(w);
    for (let i = 0; i < 3; i++) w.applyToolToTiles('civ_road', drag);
    for (const c of drag) expect(w.tiles[c.y][c.x].level).toBeLessThanOrEqual(3);
  });

  it('does not tear down an interchange it already built', () => {
    const w = arena();
    w.activeRoadStyle = 'highway';
    w.applyToolToTiles('civ_road', line({ x: 35, y: 45 }, { x: 55, y: 45 }));
    w.applyToolToTiles('civ_road', line({ x: 45, y: 35 }, { x: 45, y: 55 }));
    const decks = () => {
      let n = 0;
      for (let y = 30; y < 60; y++) for (let x = 30; x < 60; x++) if (w.tiles[y][x].elevatedDeck?.atGrade) n++;
      return n;
    };
    const built = decks();
    expect(built).toBeGreaterThan(0);
    rich(w);
    const before = stock(w);
    w.applyToolToTiles('civ_road', line({ x: 35, y: 45 }, { x: 55, y: 45 }));
    expect(decks()).toBe(built);
    expect(stock(w)).toEqual(before);
  });
});
