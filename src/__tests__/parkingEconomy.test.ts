import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  buildingBaseParkingStalls,
  computeParkingPressure01,
  computeParkingSearchMinutes,
  curbStallsForRoadTile,
  effectiveParkingFeeGold,
  garageCapacityStalls,
  getTileParkingPressure,
} from '../sim/parkingEconomy.ts';
import { roadSpec } from '../sim/roadSpec.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { createDefaultDistrictPolicies } from '../sim/districts.ts';
import { parkingPressureColor, tileParkingPressureScore, HEATMAP_LENS_DEFS } from '../sim/heatmapMetrics.ts';
import { computeBudgetProjection } from '../sim/budgetSystem.ts';
import type { Tile } from '../types.ts';

function makeRoadTown(): WorldState {
  const w = new WorldState();
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.gold = 5000;
  civ.wood = 5000;
  civ.stone = 5000;
  const cx = 120;
  const cy = 120;
  for (let y = cy - 12; y <= cy + 12; y++) {
    for (let x = cx - 12; x <= cx + 12; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civ.id;
      t.structure = 'none';
      t.zone = 'none';
      t.multiTileOrigin = undefined;
      t.multiTileSize = undefined;
      t.buildProgress = 100;
      t.powered = true;
      t.watered = true;
      t.roadConnected = true;
      t.missingUtility = undefined;
    }
  }
  // Residential strip west (x = 112..115), commercial strip east (x = 124..127), connected by avenue (y = 120)
  for (let x = 112; x <= 127; x++) {
    const r = w.tiles[120][x];
    r.structure = 'road';
    r.roadStyle = 'avenue_4lane';
    r.level = 1;
    r.buildProgress = 100;
  }
  for (let x = 112; x <= 115; x++) {
    const h = w.tiles[119][x];
    h.structure = 'apartment';
    h.zone = 'residential';
    h.zoneDensity = 3;
    h.level = 2;
    h.buildProgress = 100;
  }
  for (let x = 124; x <= 127; x++) {
    const o = w.tiles[119][x];
    o.structure = 'office_tower';
    o.zone = 'commercial';
    o.zoneDensity = 3;
    o.level = 2;
    o.buildProgress = 100;
  }
  // Place a parking garage right beside the commercial strip
  const g = w.tiles[121][125];
  g.structure = 'parking_garage';
  g.level = 1;
  g.buildProgress = 100;
  g.multiTileOrigin = { x: 125, y: 121 };
  g.multiTileSize = { w: 1, h: 1 };
  // Add a bus line linking west <-> east so transit is available for mode-share tests
  w.tiles[120][113].hasBusStop = true;
  w.tiles[120][125].hasBusStop = true;
  w.transitLines.push({
    id: 'bus-park-test',
    civId: civ.id,
    name: 'Test Bus',
    color: '#2563eb',
    mode: 'bus',
    from: { x: 113, y: 120 },
    to: { x: 125, y: 120 },
    stops: [{ x: 113, y: 120 }, { x: 125, y: 120 }],
    fleetSize: 3,
    frequency: 1.0,
    ridership: 0,
    fareGold: 1,
    path: [],
  } as unknown as (typeof w.transitLines)[number]);
  return w;
}

describe('Active Parking Economy (Wave 2)', () => {
  it('computes curb stalls, noStreetParking roadSpec boost, and never mutates roadStyle', () => {
    const t: Partial<Tile> = {
      structure: 'road',
      roadStyle: 'avenue_4lane',
      level: 1,
      roadCondition: 100,
      hasBusLane: false,
      hasBikeLane: false,
      noStreetParking: false,
    };
    expect(curbStallsForRoadTile(t as Tile)).toBe(4);
    const baseSpec = roadSpec(t as Tile);

    t.noStreetParking = true;
    expect(curbStallsForRoadTile(t as Tile)).toBe(0);
    const reclaimedSpec = roadSpec(t as Tile);
    expect(reclaimedSpec.capacity).toBeCloseTo(baseSpec.capacity * 1.18, 2);
    expect(reclaimedSpec.speed).toBeCloseTo(baseSpec.speed * 1.08, 2);
    expect(t.roadStyle).toBe('avenue_4lane');

    t.noStreetParking = false;
    t.hasBusLane = true;
    expect(curbStallsForRoadTile(t as Tile)).toBe(0);

    t.hasBusLane = false;
    t.hasBikeLane = true;
    expect(curbStallsForRoadTile(t as Tile)).toBe(0);

    t.hasBikeLane = false;
    t.roadStyle = 'highway';
    expect(curbStallsForRoadTile(t as Tile)).toBe(0);
  });

  it('scales search minutes, parking pressure, building base stalls, and garage capacities cleanly', () => {
    expect(computeParkingSearchMinutes(0, 50)).toBe(1.0);
    expect(computeParkingSearchMinutes(20, 50)).toBeGreaterThan(1.0);
    expect(computeParkingSearchMinutes(120, 40)).toBeGreaterThan(computeParkingSearchMinutes(20, 50));
    expect(computeParkingSearchMinutes(1000, 10)).toBe(10.0);

    expect(computeParkingPressure01(10, 100)).toBe(0);
    expect(computeParkingPressure01(200, 100)).toBeGreaterThan(0.85);
    expect(computeParkingPressure01(1000, 100)).toBeGreaterThan(0.99);

    const office: Partial<Tile> = { x: 10, y: 10, structure: 'office_tower', zone: 'commercial', zoneDensity: 3, buildProgress: 100 };
    expect(buildingBaseParkingStalls(office as Tile, false)).toBe(1);
    expect(buildingBaseParkingStalls(office as Tile, true)).toBe(0);

    const garage: Partial<Tile> = { x: 10, y: 10, structure: 'parking_garage', buildProgress: 100, level: 2 };
    expect(garageCapacityStalls(garage as Tile)).toBeGreaterThanOrEqual(105);

    expect(effectiveParkingFeeGold({ parkingFeeTier: 'high' }, { parkingFee: 1 })).toBe(1);
    expect(effectiveParkingFeeGold({ parkingFeeTier: 'standard' }, null)).toBe(2);
    expect(effectiveParkingFeeGold(null, null)).toBe(0);
  });

  it('toggles noStreetParking across blocks (BFS <= 18), sets district parking tier and garage fees, and persists in saves', () => {
    const w = makeRoadTown();
    const civ = w.getChosenCiv();
    const changed = w.toggleNoStreetParking(120, 120, true);
    expect(changed).toBeGreaterThan(1);
    expect(changed).toBeLessThanOrEqual(18);
    expect(w.tiles[120][120].noStreetParking).toBe(true);
    expect(w.tiles[120][120].roadStyle).toBe('avenue_4lane');

    // District parking tier + policy
    w.districts.push({
      id: 1,
      civId: civ.id,
      name: 'Downtown Core',
      color: '#3b82f6',
      specialization: 'general',
      policies: { ...createDefaultDistrictPolicies(), noParkingMinimums: true },
      parkingFeeTier: 'free',
    });
    for (let x = 124; x <= 127; x++) {
      w.tiles[119][x].districtId = 1;
      w.tiles[120][x].districtId = 1;
      w.tiles[121][x].districtId = 1;
    }
    expect(w.setDistrictParkingTier(1, 'high')).toBe(true);
    expect(w.districts[0].parkingFeeTier).toBe('high');
    expect(w.setGarageParkingFee(125, 121, 2)).toBe(true);
    expect(w.tiles[121][125].parkingFee).toBe(2);

    // Compact save round-trip
    const raw = w.serialize();
    const loaded = WorldState.deserialize(raw);
    expect(loaded.tiles[120][120].noStreetParking).toBe(true);
    expect(loaded.tiles[121][125].parkingFee).toBe(2);
    expect(loaded.districts[0].parkingFeeTier).toBe('high');
    expect(loaded.districts[0].policies.noParkingMinimums).toBe(true);

    // Legacy missing-key load defaults cleanly
    const parsed = JSON.parse(raw);
    if (parsed.districts?.[0]) delete parsed.districts[0].parkingFeeTier;
    const legacy = WorldState.deserialize(JSON.stringify(parsed));
    expect(legacy.districts[0].parkingFeeTier).toBe('free');

    // Snapshot round-trip
    const snap = JSON.parse(JSON.stringify(w.toSnapshot()));
    const restored = new WorldState();
    restored.restoreFromSnapshot(snap);
    expect(restored.tiles[120][120].noStreetParking).toBe(true);
    expect(restored.tiles[121][125].parkingFee).toBe(2);
    expect(restored.districts[0].parkingFeeTier).toBe('high');
  });

  it('tracks active parking demand/supply, raises revenue under district fees, and exposes parking heatmap lens', () => {
    const w = makeRoadTown();
    const civ = w.getChosenCiv();
    w.districts.push({
      id: 1,
      civId: civ.id,
      name: 'Midtown',
      color: '#2563eb',
      specialization: 'general',
      policies: createDefaultDistrictPolicies(),
      parkingFeeTier: 'free',
    });
    for (let x = 123; x <= 127; x++) {
      w.tiles[119][x].districtId = 1;
      w.tiles[120][x].districtId = 1;
      w.tiles[121][x].districtId = 1;
    }

    evaluateCitySystems(w);
    const freeStats = civ.commuteStats!;
    expect(freeStats.parkingSupply).toBeGreaterThan(50);
    expect(freeStats.parkingRevenueGold).toBe(0);

    // Ban curb parking & enact high district fee -> revenue rises and car mode share drops or stays <= free
    w.toggleNoStreetParking(125, 120, true);
    w.setDistrictParkingTier(1, 'high');
    evaluateCitySystems(w);
    const highStats = civ.commuteStats!;
    expect(highStats.parkingRevenueGold!).toBeGreaterThan(0);
    expect(highStats.parkingSupply!).toBeLessThan(freeStats.parkingSupply!);

    const proj = computeBudgetProjection(w, civ, { taxGoldPerTick: 10, ordinanceUpkeepPerTick: 0 });
    expect(typeof proj.parkingPerMonth).toBe('number');

    // Heatmap lens registered & returns valid RGB/scores
    expect(HEATMAP_LENS_DEFS.some((d) => d.id === 'parking')).toBe(true);
    expect(parkingPressureColor(0.5).every((c) => c >= 0 && c <= 1)).toBe(true);
    expect(Number.isNaN(tileParkingPressureScore(w.tiles[119][125], w))).toBe(false);
    expect(getTileParkingPressure(w, 125, 119)).toBeGreaterThanOrEqual(0);
  });
});
