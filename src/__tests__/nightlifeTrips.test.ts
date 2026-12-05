/**
 * Nightlife in the trip economy: after dark, residents head for the clubs, bars and casinos, so the traffic solver
 * sends more trips to a venue cluster than to an equally big cluster of ordinary shops (and the roads and transit
 * lines on the way carry them). By day the two clusters draw alike.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { NIGHTLIFE_VENUES, nightlifeNightDraw } from '../sim/nightlife.ts';
import { runMultiModalTrafficSolver } from '../sim/trafficSolver.ts';
import { MAP_SIZE } from '../types.ts';
import type { SimulatedOdFlow, StructureType, Tile } from '../types.ts';

function blankWorld(): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  w.getChosenCiv().era = 3;
  w.transitLines = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = null;
      t.districtId = null;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.roadStyle = undefined;
      t.roadCondition = 100;
      t.trafficLoad = 0;
      t.transitCoverage = 0;
    }
  }
  return w;
}

function place(w: WorldState, x: number, y: number, st: StructureType, zone: Tile['zone']): void {
  const t = w.tiles[y][x];
  t.ownerCivId = w.getChosenCiv().id;
  t.structure = st;
  t.level = 3;
  t.zoneDensity = 3;
  t.zone = zone;
  t.powered = true;
}

/** A street with apartments in the middle and a shop cluster at each end: ordinary markets west, `venue` east. */
function cityWith(venue: StructureType): WorldState {
  const w = blankWorld();
  const me = w.getChosenCiv().id;
  for (let x = 12; x <= 116; x++) {
    const t = w.tiles[64][x];
    t.ownerCivId = me;
    t.structure = 'road';
    t.roadStyle = 'street';
  }
  for (let i = 0; i < 4; i++) place(w, 62 + i, 63, 'apartment', 'residential');
  for (let i = 0; i < 4; i++) place(w, 16 + i, 63, 'market', 'commercial');
  for (let i = 0; i < 4; i++) place(w, 108 + i, 63, venue, 'commercial');
  return w;
}

/** Share of commuter trips that end in the east (venue) cluster. */
function venueShare(venue: StructureType, dayTime: number): number {
  const w = cityWith(venue);
  w.dayTime = dayTime;
  runMultiModalTrafficSolver(w);
  let west = 0;
  let east = 0;
  w.odFlowIndex.forEach((bucket: SimulatedOdFlow[]) => {
    for (const f of bucket) {
      if (f.category !== 'commute') continue;
      if (f.dest.x < 64) west += f.trips;
      else east += f.trips;
    }
  });
  expect(west + east).toBeGreaterThan(0);
  return east / (west + east);
}

describe('nightlife trips: night draw', () => {
  it('every venue has a positive night draw and the casino out-draws a pub', () => {
    for (const v of NIGHTLIFE_VENUES) expect(nightlifeNightDraw(v), v).toBeGreaterThan(0);
    expect(nightlifeNightDraw('neon_casino')).toBeGreaterThan(nightlifeNightDraw('pool_hall'));
  });
});

describe('nightlife trips: the traffic solver', () => {
  it('by day a venue cluster is just a few jobs: it draws far less than an equal cluster of shops', () => {
    const day = venueShare('jazz_club', 0.5);
    expect(day).toBeGreaterThan(0);
    expect(day).toBeLessThan(0.35);
  });

  it('after dark residents flock to the venues: their cluster takes a clearly bigger share than by day', () => {
    const day = venueShare('jazz_club', 0.5);
    const night = venueShare('jazz_club', 0.95);
    expect(night).toBeGreaterThan(day + 0.15);
  });

  it('a stronger draw pulls more: nightclubs out-pull pool halls after dark', () => {
    expect(venueShare('nightclub', 0.95)).toBeGreaterThan(venueShare('pool_hall', 0.95));
  });
});
