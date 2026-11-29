/**
 * Commute realism (transit/roads overhaul, phase 1 A): door-to-door pairing, a search that finds long routes,
 * unreachable trips reported apart from the average, modes a civ does not have getting no share, and the motorway
 * graph (two-way interchanges, deck access only through ramps, ground expressways at highway speed).
 */
import { describe, expect, it } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import { stampElevatedHighwayPair, stampHighwayRamp } from '../sim/highwayBuild.ts';
import { findCarRoute, findCarRouteInfo, runMultiModalTrafficSolver } from '../sim/trafficSolver.ts';
import { MAP_SIZE } from '../types.ts';
import type { CommuteStats, SimulatedOdFlow, StructureType, Tile } from '../types.ts';

/** A world whose chosen civ owns nothing but what the test builds (every other tile cleared and unowned). */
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
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
      t.roadDir = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = undefined;
      t.hasOverpass = undefined;
      t.diagEdges = undefined;
      t.hasBusStop = undefined;
      t.manualStopKind = undefined;
      t.subwayTunnel = undefined;
      t.roadCondition = 100;
      t.trafficLoad = 0;
      t.transitCoverage = 0;
    }
  }
  return w;
}

function own(w: WorldState, x: number, y: number): Tile {
  const t = w.tiles[y][x];
  t.ownerCivId = w.getChosenCiv().id;
  return t;
}

function road(w: WorldState, x: number, y: number, style: Tile['roadStyle'] = 'street'): void {
  const t = own(w, x, y);
  t.structure = 'road';
  t.roadStyle = style;
}

function building(w: WorldState, x: number, y: number, st: StructureType, level = 3): void {
  const t = own(w, x, y);
  t.structure = st;
  t.level = level as Tile['level'];
  t.zoneDensity = 3;
  t.zone = st === 'apartment' ? 'residential' : 'commercial';
}

function solve(w: WorldState): CommuteStats {
  runMultiModalTrafficSolver(w);
  return w.getChosenCiv().commuteStats!;
}

function allFlows(w: WorldState): SimulatedOdFlow[] {
  const out: SimulatedOdFlow[] = [];
  w.odFlowIndex.forEach((b) => out.push(...b.filter((f) => f.category === 'commute')));
  return out;
}

describe('commute realism', () => {
  it('home across the street from a job walks there in a few minutes', () => {
    const w = blankWorld();
    for (let x = 40; x <= 60; x++) road(w, x, 50);
    building(w, 45, 49, 'apartment', 2);
    building(w, 45, 51, 'emporium', 2);
    const s = solve(w);
    const flows = allFlows(w);
    expect(flows.length).toBeGreaterThan(0);
    expect(flows[0].primaryMode).toBe('walk');
    expect(flows[0].travelMin).toBeLessThanOrEqual(5);
    expect(s.avgCommuteMin).toBeLessThanOrEqual(5);
    expect(s.modeSplitPct.walk).toBeGreaterThanOrEqual(90);
    expect(s.unreachableTrips ?? 0).toBe(0);
  });

  it('a 40-tile commute across a dense street grid is found and takes well under 40 minutes', () => {
    const w = blankWorld();
    for (let y = 40; y <= 60; y++) {
      for (let x = 16; x <= 76; x++) {
        if (y % 3 === 1 || x % 3 === 1) road(w, x, y);
      }
    }
    // A few homes on the west side, jobs ~40 tiles east (different zones, nothing to walk to); light demand, so the
    // drive is close to free flow
    for (let y = 44; y <= 56; y += 3) {
      building(w, 29, y, 'apartment', 1);
      building(w, 71, y, 'emporium');
    }
    const s = solve(w);
    expect(s.unreachableTrips ?? 0).toBe(0);
    expect(s.totalDailyTrips).toBeGreaterThan(0);
    const far = allFlows(w).filter((f) => Math.abs(f.dest.x - f.origin.x) >= 38);
    expect(far.length).toBeGreaterThan(0);
    for (const f of far) {
      expect(f.path.length).toBeGreaterThan(38); // a real road route, not a two-point stand-in
      expect(f.primaryMode === 'car' || f.primaryMode === 'highway').toBe(true);
      // Close to free flow: under a minute per street tile driven (the old solver billed ~2.2 min per tile)
      expect(f.travelMin).toBeLessThan(f.path.length * 0.9);
      // The straight ~42-tile run along one street is under 40 minutes
      if (f.dest.y === f.origin.y) expect(f.travelMin).toBeLessThan(40);
    }
    expect(far.some((f) => f.dest.y === f.origin.y)).toBe(true);
    expect(s.avgCommuteMin).toBeLessThan(40);
    expect(s.avgCommuteMin).toBeGreaterThan(20); // ~40 tiles of street driving is not a 5-minute hop either
  });

  it('a pair on two road networks with no transit is unreachable: counted apart, kept out of the average', () => {
    const w = blankWorld();
    // Island A (x 20..40): homes and a corner shop. Island B (x 60..80): the big job centre. Water between.
    for (let y = 40; y <= 60; y++) {
      for (let x = 41; x <= 59; x++) {
        w.tiles[y][x].terrain = 'water';
        w.tiles[y][x].elevation = 0;
      }
    }
    for (let x = 20; x <= 40; x++) road(w, x, 50);
    for (let x = 60; x <= 80; x++) road(w, x, 50);
    for (let x = 22; x <= 27; x++) building(w, x, 49, 'apartment');
    building(w, 24, 51, 'emporium', 2);
    for (let x = 62; x <= 78; x++) {
      building(w, x, 49, 'emporium');
      building(w, x, 51, 'emporium');
    }
    const s = solve(w);
    expect(s.unreachableTrips ?? 0).toBeGreaterThan(0);
    expect(s.totalDailyTrips).toBeGreaterThan(0); // the corner-shop trips still count
    expect(s.avgCommuteMin).toBeLessThanOrEqual(5); // and only they are averaged (no 88-minute stand-in)
    // Every worker is either a counted trip or an unreachable one
    const workers = 6 * 3 * 3 * 4;
    expect(Math.abs(s.totalDailyTrips + (s.unreachableTrips ?? 0) - workers)).toBeLessThanOrEqual(2);
  });

  it('a civ with no transit lines puts nobody on transit', () => {
    const w = blankWorld();
    for (let x = 18; x <= 60; x++) road(w, x, 24);
    for (let x = 20; x <= 25; x++) building(w, x, 23, 'apartment');
    for (let x = 50; x <= 55; x++) building(w, x, 23, 'emporium');
    evaluateCitySystems(w);
    const civ = w.getChosenCiv();
    expect(w.transitLines.filter((l) => l.civId === civ.id).length).toBe(0);
    const s = civ.commuteStats!;
    expect(s.totalDailyTrips).toBeGreaterThan(0);
    const m = s.modeSplitPct;
    expect(m.bus + m.tram + m.subway + m.rail + m.ferry + m.park_and_ride).toBe(0);
    expect(m.walk + m.car + m.highway).toBeGreaterThanOrEqual(99);
  });

  it('an elevated (non-at-grade) interchange is drivable both ways', () => {
    const w = blankWorld();
    // Ground expressway north-south through a 4x4 interchange whose deck roadDir points south
    for (let y = 30; y <= 60; y++) {
      if (y >= 44 && y <= 47) continue;
      road(w, 45, y, 'highway');
    }
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        const c = own(w, 44 + dx, 44 + dy);
        c.structure = 'highway_interchange';
        c.multiTileOrigin = { x: 44, y: 44 };
        c.multiTileSize = { w: 4, h: 4 };
        c.elevatedDeck = { kind: 'highway', interchangeId: 44 * MAP_SIZE + 44, roadDir: 4 };
      }
    }
    expect(findCarRoute(w.tiles, { x: 45, y: 32 }, { x: 45, y: 58 })).not.toBeNull(); // southbound
    expect(findCarRoute(w.tiles, { x: 45, y: 58 }, { x: 45, y: 32 })).not.toBeNull(); // northbound
  });

  it('a highway deck cannot be entered mid-span from a parallel street, only through its ramps', () => {
    const w = blankWorld();
    const civId = w.getChosenCiv().id;
    // Eastbound lane y=40, westbound partner y=41, over open land x 30..50
    for (let x = 30; x <= 50; x++) stampElevatedHighwayPair(w.tiles, x, 40, 2, civId);
    expect(w.tiles[40][35].elevatedDeck?.roadDir).toBe(2);
    expect(w.tiles[41][35].elevatedDeck?.roadDir).toBe(6);
    // Street right beside the westbound lane, plus a link up to where the on-ramp will be
    for (let x = 24; x <= 56; x++) road(w, x, 42);
    for (let y = 40; y <= 41; y++) road(w, 27, y);
    road(w, 28, 40);

    expect(findCarRoute(w.tiles, { x: 35, y: 42 }, { x: 40, y: 40 })).toBeNull();
    expect(findCarRoute(w.tiles, { x: 35, y: 42 }, { x: 40, y: 41 })).toBeNull();

    // On-ramp at the west end of the eastbound lane, climbing east
    stampHighwayRamp(w.tiles[40][29], 2, civId, 3);
    const route = findCarRoute(w.tiles, { x: 35, y: 42 }, { x: 40, y: 40 });
    expect(route).not.toBeNull();
    expect(route!.some((c) => c.x === 29 && c.y === 40)).toBe(true);
    // Never straight from the street onto a deck lane, and no hop across the median
    for (let i = 1; i < route!.length; i++) {
      const a = w.tiles[route![i - 1].y][route![i - 1].x];
      const b = w.tiles[route![i].y][route![i].x];
      const aDeck = a.elevatedDeck?.kind === 'highway' && a.structure !== 'highway_ramp';
      const bDeck = b.elevatedDeck?.kind === 'highway' && b.structure !== 'highway_ramp';
      if (bDeck && !aDeck) expect(a.structure).toBe('highway_ramp');
      if (aDeck && bDeck) expect(a.y).toBe(b.y);
    }
    // The westbound lane has no on-ramp, so it stays out of reach (no U-turn across from the eastbound lane)
    expect(findCarRoute(w.tiles, { x: 35, y: 42 }, { x: 40, y: 41 })).toBeNull();

    // A cross street under the deck still drives straight through underneath, without reaching the deck
    for (let y = 36; y <= 44; y++) road(w, 45, y);
    expect(w.tiles[40][45].elevatedDeck?.kind).toBe('highway');
    const under = findCarRoute(w.tiles, { x: 45, y: 36 }, { x: 45, y: 44 });
    expect(under).not.toBeNull();
    expect(under!.length).toBe(9);
    expect(findCarRoute(w.tiles, { x: 45, y: 36 }, { x: 40, y: 41 })).toBeNull();
  });

  it('a ground expressway drives faster than a street of the same length', () => {
    const w = blankWorld();
    for (let x = 20; x <= 60; x++) road(w, x, 30, 'street');
    for (let x = 20; x <= 60; x++) road(w, x, 50, 'highway');
    const street = findCarRouteInfo(w.tiles, { x: 20, y: 30 }, { x: 60, y: 30 });
    const hwy = findCarRouteInfo(w.tiles, { x: 20, y: 50 }, { x: 60, y: 50 });
    expect(street).not.toBeNull();
    expect(hwy).not.toBeNull();
    expect(hwy!.usedHighway).toBe(true);
    expect(hwy!.travelMin).toBeLessThan(street!.travelMin / 2);
  });
});
