/**
 * Painting a Nightlife & Neon Quarter and zoning commercial land inside it makes the district fill itself with
 * venues (jazz cellars, pool halls, clubs, markets, casinos), clustered into a neon district.
 */
import { describe, expect, it } from 'vitest';
import { getFixedMultiTileDims } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { growNightlifeQuarters } from '../sim/civAi.ts';
import { isNightlifeVenue, neonDistrictSummary } from '../sim/nightlife.ts';
import { NIGHTLIFE_GROWTH_POP_GATE, planNightlifeQuarterGrowth } from '../sim/nightlifeGrowth.ts';
import type { Tile } from '../types.ts';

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
      t.resourceNode = 'none';
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
      t.zone = 'none';
      t.districtId = null;
    }
  }
  return w;
}

/** A street along y=40 with a zoned-commercial block of `cols` x `rows` beside it, painted into a district. */
function neonBlock(w: WorldState, x0: number, y0: number, cols: number, rows: number, spec: 'nightlife_quarter' | 'general') {
  const civId = w.getChosenCiv().id;
  for (let x = 30; x < 60; x++) {
    const r = w.tiles[40][x];
    r.structure = 'road';
    r.roadStyle = 'street';
    r.roadConnected = true;
  }
  const d = w.createDistrict(civId, 'Neon Row');
  d.specialization = spec;
  const cells: Tile[] = [];
  for (let y = y0; y < y0 + rows; y++) {
    for (let x = x0; x < x0 + cols; x++) {
      const t = w.tiles[y][x];
      t.zone = 'commercial';
      t.districtId = d.id;
      t.roadWithin4 = true;
      cells.push(t);
    }
  }
  return { d, cells };
}

function venuesIn(w: WorldState, districtId: number): Tile[] {
  const out: Tile[] = [];
  for (const row of w.tiles) for (const t of row) {
    if (t.districtId === districtId && isNightlifeVenue(t.structure) && (!t.multiTileOrigin || (t.multiTileOrigin.x === t.x && t.multiTileOrigin.y === t.y))) out.push(t);
  }
  return out;
}

describe('nightlife quarter growth: planner', () => {
  it('picks nothing without commercial zoning or without a nightlife quarter', () => {
    const w = arena();
    const civId = w.getChosenCiv().id;
    const { d, cells } = neonBlock(w, 42, 41, 6, 4, 'nightlife_quarter');
    const base = { tiles: w.tiles, civId, era: 3, pop: 500, tick: 0 };
    expect(planNightlifeQuarterGrowth({ ...base, zonedTiles: cells, quarterIds: new Set() })).toBeNull();
    for (const t of cells) t.zone = 'residential';
    expect(planNightlifeQuarterGrowth({ ...base, zonedTiles: cells, quarterIds: new Set([d.id]) })).toBeNull();
  });

  it('only builds on commercial zoning inside the painted district, beside a street, never overlapping', () => {
    const w = arena();
    const civId = w.getChosenCiv().id;
    const { d, cells } = neonBlock(w, 42, 41, 6, 4, 'nightlife_quarter');
    const inside = new Set(cells.map((t) => `${t.x},${t.y}`));
    for (let tick = 0; tick < 12; tick++) {
      const pick = planNightlifeQuarterGrowth({ tiles: w.tiles, civId, era: 3, pop: 500, tick, zonedTiles: cells, quarterIds: new Set([d.id]) });
      expect(pick).not.toBeNull();
      const { w: fw, h: fh } = getFixedMultiTileDims(pick!.kind) ?? { w: 1, h: 1 };
      for (let dy = 0; dy < fh; dy++) for (let dx = 0; dx < fw; dx++) expect(inside.has(`${pick!.x + dx},${pick!.y + dy}`), `${pick!.kind} cell`).toBe(true);
    }
  });

  it('respects era and population gates (no casino in a village)', () => {
    const w = arena();
    const civId = w.getChosenCiv().id;
    const { d, cells } = neonBlock(w, 42, 41, 10, 4, 'nightlife_quarter');
    const ids = new Set([d.id]);
    const kinds = new Set<string>();
    for (let tick = 0; tick < 40; tick++) {
      const pick = planNightlifeQuarterGrowth({ tiles: w.tiles, civId, era: 3, pop: 15, tick, zonedTiles: cells, quarterIds: ids });
      if (pick) kinds.add(pick.kind);
    }
    expect(kinds.size).toBeGreaterThan(0);
    for (const k of kinds) expect(NIGHTLIFE_GROWTH_POP_GATE[k as keyof typeof NIGHTLIFE_GROWTH_POP_GATE], k).toBeLessThanOrEqual(15);
    expect(kinds.has('neon_casino')).toBe(false);
    expect(planNightlifeQuarterGrowth({ tiles: w.tiles, civId, era: 1, pop: 900, tick: 0, zonedTiles: cells, quarterIds: ids })).toBeNull();
  });
});

/** Runs the growth hook the way the city tick does, finishing each build so the next pick sees it. */
function grow(w: WorldState, ticks: number): void {
  const civ = w.getChosenCiv();
  for (let i = 0; i < ticks; i++) {
    w.totalTicks += 1;
    const zoned: Tile[] = [];
    for (const row of w.tiles) for (const t of row) {
      if (t.zone !== 'none' && (!t.multiTileOrigin || (t.multiTileOrigin.x === t.x && t.multiTileOrigin.y === t.y))) zoned.push(t);
    }
    growNightlifeQuarters(w, civ, zoned);
    for (const row of w.tiles) for (const t of row) if (isNightlifeVenue(t.structure)) t.buildProgress = 100;
  }
}

describe('nightlife quarter growth: in the world', () => {
  it('a painted quarter with commercial zoning fills with a mix of venues that form a neon district', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    civ.population = 400;
    const { d } = neonBlock(w, 42, 41, 12, 6, 'nightlife_quarter');
    grow(w, 120);
    const venues = venuesIn(w, d.id);
    expect(venues.length).toBeGreaterThanOrEqual(5);
    expect(new Set(venues.map((t) => t.structure)).size).toBeGreaterThanOrEqual(4);
    expect(venues.some((t) => (t.multiTileSize?.w ?? 1) * (t.multiTileSize?.h ?? 1) > 1)).toBe(true);
    const summary = neonDistrictSummary(venues.map((t) => ({ x: t.x, y: t.y, structure: t.structure })));
    expect(summary.districts).toBeGreaterThanOrEqual(1);
  });

  it('stays on the zoned land: unzoned tiles in the district and ordinary districts get nothing', () => {
    const w = arena();
    w.getChosenCiv().population = 400;
    const { d, cells } = neonBlock(w, 42, 41, 12, 6, 'nightlife_quarter');
    for (const t of cells) if (t.x >= 48) t.zone = 'residential';
    grow(w, 120);
    for (const t of venuesIn(w, d.id)) expect(t.x, `${t.structure} at ${t.x}`).toBeLessThan(48);

    const w2 = arena();
    w2.getChosenCiv().population = 400;
    const { d: d2 } = neonBlock(w2, 42, 41, 12, 6, 'general');
    grow(w2, 60);
    expect(venuesIn(w2, d2.id)).toHaveLength(0);
  });

  it('the city tick runs it: a quarter gets its first venue within a few ticks', () => {
    const w = arena();
    w.getChosenCiv().population = 400;
    const { d } = neonBlock(w, 42, 41, 12, 6, 'nightlife_quarter');
    for (let i = 0; i < 6; i++) w.stepWorldTick();
    expect(venuesIn(w, d.id).length).toBeGreaterThanOrEqual(1);
  }, 60_000);
});
