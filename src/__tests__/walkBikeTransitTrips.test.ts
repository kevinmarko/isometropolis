/**
 * Transit/roads overhaul phase 2 A: walking and biking as real modes on a pedestrian graph, generalized-cost mode
 * choice, ridership from the trips assigned to lines (with overcrowding spilling back to the car), and the
 * per-tile road volume the solver hands to the traffic-load pass.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { walkDistancesFrom, beginPedestrianNet } from '../sim/pedestrianNet.ts';
import { runMultiModalTrafficSolver } from '../sim/trafficSolver.ts';
import { evaluateTransitLineEconomics } from '../sim/transitEconomics.ts';
import { MAP_SIZE } from '../types.ts';
import type { CommuteStats, SimulatedOdFlow, StructureType, Tile, WorldContext } from '../types.ts';

function blankWorld(era: 1 | 2 | 3 = 3): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  w.getChosenCiv().era = era;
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
      t.hasRailCrossing = undefined;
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

function road(w: WorldState, x: number, y: number, style: Tile['roadStyle'] = 'street'): Tile {
  const t = own(w, x, y);
  t.structure = 'road';
  t.roadStyle = style;
  return t;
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

const idx = (x: number, y: number): number => y * MAP_SIZE + x;

function walk(w: WorldState, from: [number, number], to: [number, number]): number {
  beginPedestrianNet(w.tiles);
  const out = [0];
  walkDistancesFrom(w.tiles, idx(from[0], from[1]), [idx(to[0], to[1])], 30, out);
  return out[0];
}

describe('pedestrian graph', () => {
  it('a highway is a barrier to walkers, crossed only where the street passes under an overpass', () => {
    const w = blankWorld();
    for (let x = 40; x <= 60; x++) road(w, x, 50);
    // A north-south expressway cutting the street at x = 50, at grade
    for (let y = 40; y <= 60; y++) {
      const h = road(w, 50, y, 'highway');
      h.roadDir = 4;
    }
    expect(walk(w, [45, 50], [55, 50])).toBe(Infinity);
    // Nobody walks along the expressway either
    expect(walk(w, [50, 44], [50, 56])).toBe(Infinity);

    // Grade-separate the crossing: the street now runs under the highway
    w.tiles[50][50].hasOverpass = true;
    expect(walk(w, [45, 50], [55, 50])).toBe(10);
    // ... but only along the cross street, never up or down the highway through the overpass tile
    w.tiles[49][50].structure = 'park';
    w.tiles[49][50].roadStyle = undefined;
    expect(walk(w, [50, 49], [50, 51])).toBe(Infinity);

    // Rail track under the overpass instead of a street: nothing to walk on
    w.tiles[50][50].hasRailCrossing = true;
    expect(walk(w, [45, 50], [55, 50])).toBe(Infinity);
  });

  it('rail track is a barrier except at a level crossing; parks are walkable everywhere', () => {
    const w = blankWorld();
    for (let x = 40; x <= 60; x++) road(w, x, 50);
    for (let y = 40; y <= 60; y++) {
      const r = own(w, 50, y);
      r.structure = 'rail_track';
    }
    expect(walk(w, [45, 50], [55, 50])).toBe(Infinity);
    const xing = road(w, 50, 50);
    xing.hasRailCrossing = true;
    expect(walk(w, [45, 50], [55, 50])).toBe(10);

    // A park across the street grid: a shortcut through it
    const p = blankWorld();
    for (let x = 40; x <= 50; x++) road(p, x, 40);
    for (let y = 40; y <= 50; y++) road(p, 50, y);
    expect(walk(p, [40, 40], [50, 50])).toBe(20);
    for (let y = 41; y <= 50; y++) {
      const t = own(p, 40, y);
      t.structure = 'park';
    }
    for (let x = 41; x <= 49; x++) {
      const t = own(p, x, 50);
      t.structure = 'park';
    }
    expect(walk(p, [40, 40], [50, 50])).toBe(20);
    // Take the street away: the walk still goes, through the park
    for (let x = 41; x <= 50; x++) p.tiles[40][x].structure = 'none';
    expect(walk(p, [40, 40], [50, 50])).toBe(20);
  });
});

describe('walking and biking as commute modes', () => {
  function shortCommute(era: 1 | 2 | 3, style: Tile['roadStyle'] = 'street'): WorldState {
    const w = blankWorld(era);
    for (let x = 36; x <= 60; x++) road(w, x, 50, style);
    // Homes in zone x 32..47, jobs in zone x 48..63, six tiles apart along one street
    for (let x = 44; x <= 45; x++) building(w, x, 49, 'apartment', 2);
    for (let x = 50; x <= 51; x++) building(w, x, 51, 'emporium', 2);
    return w;
  }

  it('a ~6-tile commute is mostly biked', () => {
    const w = shortCommute(3);
    const s = solve(w);
    const flows = allFlows(w).filter((f) => f.dest.x - f.origin.x >= 4);
    expect(flows.length).toBeGreaterThan(0);
    expect(flows[0].primaryMode).toBe('bike');
    expect(flows[0].travelMin).toBeLessThanOrEqual(11); // 1.4 min/tile x ~6 tiles + 2 to lock up
    expect(s.modeSplitPct.bike).toBeGreaterThan(s.modeSplitPct.walk);
    expect(s.modeSplitPct.bike).toBeGreaterThan(s.modeSplitPct.car);
    expect(s.modeSplitPct.walk).toBeGreaterThan(0); // walking is always an option this close
  });

  it('green bike lanes make the ride quicker; first-era civs have no bicycles', () => {
    const plain = solve(shortCommute(3));
    const green = solve(shortCommute(3, 'bike_green'));
    expect(green.modeSplitPct.bike).toBeGreaterThan(plain.modeSplitPct.bike);

    const ancient = solve(shortCommute(1));
    expect(ancient.modeSplitPct.bike).toBe(0);
    expect(ancient.modeSplitPct.walk).toBeGreaterThan(0);
  });

  /** One home block and one job block `dist` tiles apart along a single uncongested street. */
  function commuteAt(dist: number): CommuteStats {
    const w = blankWorld(3);
    for (let x = 16; x <= 26 + dist; x++) road(w, x, 40);
    for (let x = 20; x <= 23; x++) building(w, x, 39, 'apartment', 2);
    for (let x = 20 + dist; x <= 23 + dist; x++) building(w, x, 41, 'emporium', 2);
    return solve(w);
  }

  it('trips of up to ~10 tiles are walked or biked by nearly everyone', () => {
    for (const d of [3, 6]) {
      const m = commuteAt(d).modeSplitPct;
      expect(m.walk + m.bike).toBeGreaterThanOrEqual(93);
    }
    // Before bicycles, the short trips are walked
    const w = blankWorld(1);
    for (let x = 16; x <= 32; x++) road(w, x, 40);
    for (let x = 20; x <= 23; x++) building(w, x, 39, 'apartment', 2);
    for (let x = 26; x <= 29; x++) building(w, x, 41, 'emporium', 2);
    expect(solve(w).modeSplitPct.walk).toBeGreaterThanOrEqual(93);
  });

  it('longer trips take the fastest way: nobody walks half an hour when a car does it far quicker', () => {
    const m20 = commuteAt(20).modeSplitPct;
    expect(m20.walk).toBeLessThanOrEqual(2);
    const m28 = commuteAt(28).modeSplitPct;
    expect(m28.bike).toBe(0); // beyond the 25-tile reach
    expect(m28.walk).toBe(0);
    expect(m28.car + m28.highway).toBeGreaterThanOrEqual(75); // the no-car households have nothing else that reaches
  });
});

describe('metro and downtown parking', () => {
  function metro(w: WorldState, from: [number, number], to: [number, number]): void {
    w.transitLines.push({
      id: `metro-${from[0]}-${to[0]}`,
      civId: w.getChosenCiv().id,
      name: 'Test Metro',
      from: { x: from[0], y: from[1] },
      to: { x: to[0], y: to[1] },
      mode: 'metro',
      serviceKind: 'passenger',
      fleetSize: 6,
      riders: 0,
    });
  }

  it('a short trip between two metro stations goes by metro, not on foot or by bike', () => {
    const w = blankWorld(3);
    for (let x = 16; x <= 36; x++) road(w, x, 40);
    for (let x = 20; x <= 23; x++) building(w, x, 39, 'apartment', 2);
    for (let x = 29; x <= 32; x++) building(w, x, 41, 'emporium', 2);
    const without = solve(w).modeSplitPct;
    expect(without.walk + without.bike).toBeGreaterThan(50);
    metro(w, [21, 40], [30, 40]);
    const m = solve(w).modeSplitPct;
    expect(m.subway).toBeGreaterThan(m.bike);
    expect(m.subway).toBeGreaterThan(m.walk);
    expect(m.subway).toBeGreaterThanOrEqual(50);
    expect(m.walk + m.bike).toBeLessThan(without.walk + without.bike);
  });

  it('a metro on the same route as a bus carries far more riders', () => {
    const lineTo = (mode: 'bus' | 'metro'): CommuteStats => {
      const w = blankWorld(3);
      for (let x = 16; x <= 63; x++) road(w, x, 40, 'bus_lane');
      for (let x = 20; x <= 27; x++) building(w, x, 39, 'apartment');
      for (let x = 54; x <= 61; x++) building(w, x, 41, 'emporium');
      if (mode === 'metro') metro(w, [22, 40], [57, 40]);
      else w.createTransitLine({ civId: w.getChosenCiv().id, mode: 'bus', from: { x: 22, y: 40 }, to: { x: 57, y: 40 }, fleetSize: 6 });
      return solve(w);
    };
    const bus = lineTo('bus').modeSplitPct;
    const sub = lineTo('metro').modeSplitPct;
    expect(sub.subway).toBeGreaterThan(bus.bus + 10);
  });

  it('a dense downtown costs drivers parking time, so more of them take transit', () => {
    const withJobs = (jobRows: number): CommuteStats => {
      const w = blankWorld(3);
      for (let x = 16; x <= 63; x++) road(w, x, 40);
      for (let x = 20; x <= 27; x++) building(w, x, 39, 'apartment');
      // Jobs in the zone x 48..63, y 32..47: one row of shops, or a packed downtown block south of the street
      for (let r = 1; r <= jobRows; r++) for (let x = 48; x <= 63; x++) building(w, x, 40 + r, 'emporium', 5);
      w.createTransitLine({ civId: w.getChosenCiv().id, mode: 'bus', from: { x: 22, y: 40 }, to: { x: 55, y: 40 }, fleetSize: 6 });
      return solve(w);
    };
    const sparse = withJobs(1).modeSplitPct;
    const dense = withJobs(7).modeSplitPct;
    expect(dense.car + dense.highway).toBeLessThan(sparse.car + sparse.highway);
    expect(dense.bus).toBeGreaterThan(sparse.bus);
  });
});

describe('ridership from real trips', () => {
  /** Homes in zone (1, 2) and jobs in zone (3, 2) on one long street (~34 tiles: too far to walk or bike). */
  function corridor(homeRows: number, style: Tile['roadStyle'] = 'street'): { w: WorldState; roadY: number } {
    const w = blankWorld();
    const roadY = 40;
    for (let x = 16; x <= 63; x++) road(w, x, roadY, style);
    for (let r = 1; r <= homeRows; r++) for (let x = 20; x <= 27; x++) building(w, x, roadY - r, 'apartment');
    for (let x = 54; x <= 61; x++) building(w, x, roadY + 1, 'emporium');
    return { w, roadY };
  }

  it('fills tripRiders and per-stop boardings from the commute trips the line serves', () => {
    const { w, roadY } = corridor(1);
    const line = w.createTransitLine({
      civId: w.getChosenCiv().id,
      mode: 'bus',
      from: { x: 20, y: roadY },
      to: { x: 58, y: roadY },
      stops: [{ x: 32, y: roadY }, { x: 44, y: roadY }],
      fleetSize: 5,
    })!;
    solve(w);
    const l = w.transitLines.find((q) => q.id === line.id)!;
    const s = w.getChosenCiv().commuteStats!;
    expect(s.modeSplitPct.bus).toBeGreaterThan(0);
    expect(l.tripRiders ?? 0).toBeGreaterThan(0);
    expect(l.stopBoardings).toBeDefined();
    expect(l.stopBoardings!.map((b) => [b.x, b.y])).toEqual([
      [20, roadY],
      [32, roadY],
      [44, roadY],
      [58, roadY],
    ]);
    const boarded = l.stopBoardings!.reduce((sum, b) => sum + b.boardings, 0);
    expect(Math.abs(boarded - l.tripRiders!)).toBeLessThanOrEqual(2);
    // Everyone boards at the home end
    expect(l.stopBoardings![0].boardings).toBeGreaterThan(0);
    expect(l.stopBoardings![3].boardings).toBe(0);
    // Fares come from those trips
    const econ = evaluateTransitLineEconomics(l, { tiles: w.tiles, dayTime: w.dayTime });
    expect(econ.effectiveRiders).toBe(Math.round(l.tripRiders! * 0.3));
    expect(l.fareRevenue ?? 0).toBeGreaterThan(0);
  });

  function jammedCorridorBus(style: Tile['roadStyle']): { w: WorldState; lineId: string; s: CommuteStats } {
    // ~2300 workers on one street: the drive jams
    const { w, roadY } = corridor(8, style);
    const line = w.createTransitLine({
      civId: w.getChosenCiv().id,
      mode: 'bus',
      from: { x: 20, y: roadY },
      to: { x: 58, y: roadY },
      fleetSize: 2,
    })!;
    solve(w);
    return { w, lineId: line.id, s: solve(w) };
  }

  it('buses stuck in the jam lose riders; a bus lane keeps them moving', () => {
    const street = jammedCorridorBus('street');
    const lane = jammedCorridorBus('bus_lane');
    const sRiders = street.w.transitLines.find((q) => q.id === street.lineId)!.tripDemand ?? 0;
    const lRiders = lane.w.transitLines.find((q) => q.id === lane.lineId)!.tripDemand ?? 0;
    expect(lRiders).toBeGreaterThan(sRiders * 3);
    expect(lane.s.modeSplitPct.bus).toBeGreaterThan(street.s.modeSplitPct.bus);
  });

  it('a line loaded past its capacity sends the overflow back to the car', () => {
    // On a bus lane everyone the stops cover wants the two-bus line; it cannot carry them all
    const { w, lineId, s } = jammedCorridorBus('bus_lane');
    const l = w.transitLines.find((q) => q.id === lineId)!;
    const econ = evaluateTransitLineEconomics(l, { tiles: w.tiles, dayTime: w.dayTime });
    expect(l.tripRiders ?? 0).toBeGreaterThan(0);
    expect(l.tripDemand ?? 0).toBeGreaterThan(l.tripRiders!);
    expect(l.tripRiders!).toBeLessThanOrEqual(Math.ceil(econ.tripCapacity) + 1);
    expect(l.overcrowded).toBe(true);
    expect(s.overcrowdedLineCount).toBeGreaterThanOrEqual(1);
    expect(s.modeSplitPct.bus).toBeGreaterThan(0);
    expect(s.modeSplitPct.car + s.modeSplitPct.highway).toBeGreaterThan(s.modeSplitPct.bus);
  });

  it('a full line makes riders wait for a later vehicle, so fewer choose it than an uncrowded one', () => {
    // ~550 workers on a bus-lane street: busy enough that a one-bus line fills up, not so jammed that any wait wins
    const demandWith = (fleetSize: number): number => {
      const { w, roadY } = corridor(3, 'bus_lane');
      const line = w.createTransitLine({
        civId: w.getChosenCiv().id,
        mode: 'bus',
        from: { x: 20, y: roadY },
        to: { x: 58, y: roadY },
        fleetSize,
      })!;
      solve(w);
      solve(w);
      return w.transitLines.find((q) => q.id === line.id)!.tripDemand ?? 0;
    };
    const small = demandWith(1);
    const big = demandWith(12);
    expect(small).toBeGreaterThan(0);
    expect(big).toBeGreaterThan(small);
  });

  it('writes peak vehicles per tile to roadVolumeVeh, reusing one buffer', () => {
    const { w, roadY } = corridor(1);
    solve(w);
    const vol = (w as WorldContext).roadVolumeVeh;
    expect(vol).toBeInstanceOf(Float32Array);
    expect(vol!.length).toBe(MAP_SIZE * MAP_SIZE);
    expect(vol![idx(38, roadY)]).toBeGreaterThan(0);
    for (let x = 16; x <= 63; x++) {
      const t = w.tiles[roadY][x];
      if (t.dirFlow && t.dirFlow.some((f) => f > 0)) expect(vol![idx(x, roadY)]).toBeGreaterThan(0);
    }
    expect(vol![idx(38, roadY - 5)]).toBe(0);
    solve(w);
    expect((w as WorldContext).roadVolumeVeh).toBe(vol);
  });
});

describe('save compatibility', () => {
  it('commute stats saved before the bike mode load with bike = 0', () => {
    const w = blankWorld();
    for (let x = 36; x <= 60; x++) road(w, x, 50);
    building(w, 44, 49, 'apartment', 2);
    building(w, 50, 51, 'emporium', 2);
    solve(w);
    const snap = w.toSnapshot();
    for (const c of snap.civs) {
      if (c.commuteStats) delete (c.commuteStats.modeSplitPct as Partial<Record<string, number>>).bike;
    }
    const restored = new WorldState();
    restored.restoreFromSnapshot(JSON.parse(JSON.stringify(snap)), true);
    const civ = restored.getCiv(w.getChosenCiv().id)!;
    expect(civ.commuteStats).toBeDefined();
    expect(civ.commuteStats!.modeSplitPct.bike).toBe(0);
  });
});
