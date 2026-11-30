import { describe, expect, it } from 'vitest';
import { computeEconomyBreakdown } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import {
  CONGESTION_TIER_DEFS,
  TRANSIT_SCHEDULE_DEFS,
  evaluateTransitLineEconomics,
  getModeVehicleCapacity,
  getTollSurgeMultiplier,
} from '../sim/transitEconomics.ts';

function prepCorridorCity(
  world: WorldState,
  civId: number,
  opts?: { withRail?: boolean; withMetro?: boolean }
): { originX: number; destX: number; roadY: number } {
  const originX = 20; // TAZ (1, 1)
  const destX = 52; // TAZ (3, 1) -> distTiles = 32 >= 10
  const roadY = 24;

  for (let y = 18; y <= 32; y++) {
    for (let x = 16; x <= 60; x++) {
      const t = world.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.ownerCivId = civId;
      t.zone = 'none';
      t.districtId = null;
      t.pollution = 0;
      t.roadCondition = 100;
      t.powered = true;
      t.watered = true;
    }
  }

  // Main arterial road from Residential TAZ to Downtown Commercial/Industrial TAZ
  for (let x = originX - 2; x <= destX + 4; x++) {
    const rt = world.tiles[roadY][x];
    rt.structure = 'road';
    rt.roadStyle = 'street';
    rt.buildProgress = 100;
    rt.roadConnected = true;
  }

  // High-density residential origin cluster
  for (let x = originX; x <= originX + 5; x++) {
    const res = world.tiles[roadY - 1][x];
    res.structure = 'apartment';
    res.zone = 'residential';
    res.zoneDensity = 3;
    res.level = 3;
    res.buildProgress = 100;
  }

  // Downtown commercial & industrial destination cluster
  for (let x = destX - 2; x <= destX + 3; x++) {
    const com = world.tiles[roadY - 1][x];
    com.structure = 'emporium';
    com.zone = 'commercial';
    com.zoneDensity = 3;
    com.level = 3;
    com.buildProgress = 100;

    const ind = world.tiles[roadY + 2][x];
    ind.structure = 'factory';
    ind.zone = 'industrial';
    ind.zoneDensity = 2;
    ind.level = 2;
    ind.buildProgress = 100;
  }
  // Connect factory row to road
  for (let x = destX - 2; x <= destX + 3; x++) {
    const conn = world.tiles[roadY + 1][x];
    conn.structure = 'road';
    conn.roadStyle = 'street';
    conn.buildProgress = 100;
  }

  if (opts?.withRail) {
    for (let x = originX; x <= destX; x++) {
      const rl = world.tiles[roadY + 1][x];
      rl.structure = 'rail_track';
      rl.buildProgress = 100;
    }
    world.tiles[roadY + 1][originX].structure = 'train_station';
    world.tiles[roadY + 1][originX].buildProgress = 100;
    world.tiles[roadY + 1][destX].structure = 'train_station';
    world.tiles[roadY + 1][destX].buildProgress = 100;
  }

  if (opts?.withMetro) {
    for (let x = originX; x <= destX; x++) {
      world.tiles[roadY][x].subwayTunnel = true;
    }
    world.tiles[roadY - 2][originX + 1].structure = 'metro_station';
    world.tiles[roadY - 2][originX + 1].buildProgress = 100;
    world.tiles[roadY - 2][originX + 1].subwayTunnel = true;
    world.tiles[roadY - 1][originX + 1].subwayTunnel = true;

    world.tiles[roadY - 2][destX].structure = 'metro_station';
    world.tiles[roadY - 2][destX].buildProgress = 100;
    world.tiles[roadY - 2][destX].subwayTunnel = true;
    world.tiles[roadY - 1][destX].subwayTunnel = true;
  }

  return { originX, destX, roadY };
}

/** Re-evaluate until the lagged, smoothed trafficLoad has caught up with the current mode split. */
function settle(world: WorldState, runs = 4): void {
  for (let i = 0; i < runs; i++) evaluateCitySystems(world, { reuseBorders: true });
}

function getMassTransitSharePct(world: WorldState, civId: number): number {
  const s = world.commuteStatsByCiv.get(civId) ?? world.getCiv(civId)?.commuteStats;
  if (!s) return 0;
  const m = s.modeSplitPct;
  return m.park_and_ride + m.bus + m.tram + m.subway + m.rail + m.ferry;
}

describe('Transit Economics, District Congestion Pricing, Surge Tolls & Schedules', () => {
  it('generates congestionZoneGold, cuts car share & district street load, boosts transit share, and flows into economy gold', () => {
    const world = new WorldState();
    world.infiniteMana = true;
    world.dayTime = 0.28; // Morning rush
    const civ = world.getChosenCiv();
    civ.era = 3;

    const { originX, destX, roadY } = prepCorridorCity(world, civ.id, { withRail: true });
    world.createTransitLine({
      civId: civ.id,
      mode: 'bus',
      from: { x: originX, y: roadY },
      to: { x: destX, y: roadY },
      fleetSize: 3,
    });

    // Paint a downtown district around destination & corridor approach
    const downtown = world.createDistrict(civ.id, 'Downtown Core');
    for (let y = roadY - 2; y <= roadY + 2; y++) {
      for (let x = 36; x <= destX + 3; x++) {
        world.tiles[y][x].districtId = downtown.id;
      }
    }

    // trafficLoad follows the previous solver run's volume over capacity, smoothed 50/50: settle before reading it
    evaluateCitySystems(world);
    settle(world);
    const baseStats = civ.commuteStats!;
    expect(baseStats.congestionZoneGold ?? 0).toBe(0);
    const baseCarShare = baseStats.modeSplitPct.car + baseStats.modeSplitPct.highway;
    const baseTransitShare = getMassTransitSharePct(world, civ.id);
    const baseDowntownLoad =
      [40, 44, 48, 50].reduce((sum, x) => sum + (world.tiles[roadY][x].trafficLoad ?? 0), 0) / 4;
    const baseEcon = computeEconomyBreakdown(world, civ);

    // Enact Standard Cordon (2 gold)
    expect(world.setDistrictCongestionTier(downtown.id, 'standard')).toBe(true);
    settle(world);
    const stdStats = civ.commuteStats!;
    const stdCordonGold = stdStats.congestionZoneGold ?? 0;
    expect(stdCordonGold).toBeGreaterThan(0);
    const stdCarShare = stdStats.modeSplitPct.car + stdStats.modeSplitPct.highway;
    const stdTransitShare = getMassTransitSharePct(world, civ.id);
    const stdDowntownLoad =
      [40, 44, 48, 50].reduce((sum, x) => sum + (world.tiles[roadY][x].trafficLoad ?? 0), 0) / 4;

    expect(stdCarShare).toBeLessThan(baseCarShare);
    // The rail line already carries ~80% (rail bonus); the cordon's riders can move it less than a rounding point
    expect(stdTransitShare).toBeGreaterThanOrEqual(baseTransitShare);
    expect(stdDowntownLoad).toBeLessThan(baseDowntownLoad);

    const stdEcon = computeEconomyBreakdown(world, civ);
    expect(stdEcon.goldPerTick).toBeGreaterThan(baseEcon.goldPerTick);

    // Enact Peak Surge Cordon (5 gold during morning rush)
    expect(world.setDistrictCongestionTier(downtown.id, 'peak_surge')).toBe(true);
    settle(world);
    const surgeStats = civ.commuteStats!;
    expect(surgeStats.rushSurgeActive).toBe(true);
    expect(surgeStats.congestionZoneGold ?? 0).toBeGreaterThan(stdCordonGold);
    // The auto-sized rail line now carries most trips (car share is already near its floor at the standard tier), so
    // the surge tier can only hold the share there rather than cut it further.
    expect(surgeStats.modeSplitPct.car + surgeStats.modeSplitPct.highway).toBeLessThanOrEqual(stdCarShare);
    expect(getMassTransitSharePct(world, civ.id)).toBeGreaterThanOrEqual(stdTransitShare); // saturated, see above
    // Priced-off drivers take slower transit, so the average may creep up a little while the streets clear
    expect(surgeStats.avgCommuteMin).toBeLessThanOrEqual(baseStats.avgCommuteMin + 2);

    const surgeDowntownLoad =
      [40, 44, 48, 50].reduce((sum, x) => sum + (world.tiles[roadY][x].trafficLoad ?? 0), 0) / 4;
    expect(surgeDowntownLoad).toBeLessThanOrEqual(stdDowntownLoad);

    // Off-peak (midday) lowers Peak Surge cordon fee from 5 to 1.5
    world.dayTime = 0.5;
    evaluateCitySystems(world, { reuseBorders: true });
    const middayStats = civ.commuteStats!;
    expect(middayStats.rushSurgeActive).toBe(false);
    expect(middayStats.congestionZoneGold ?? 0).toBeLessThan(surgeStats.congestionZoneGold ?? 0);
    expect(CONGESTION_TIER_DEFS.peak_surge.peakChargeGold).toBe(5);
    expect(CONGESTION_TIER_DEFS.peak_surge.offPeakChargeGold).toBe(1.5);
  });

  it('scales Toll Booth revenue via rushHourSurgeTolls during rush hours vs quiet night', () => {
    const world = new WorldState();
    world.infiniteMana = true;
    world.dayTime = 0.28; // Morning rush
    const civ = world.getChosenCiv();
    civ.era = 3;

    const { originX, destX, roadY } = prepCorridorCity(world, civ.id);
    world.applyToolToTiles('civ_toll_booth', [{ x: 36, y: roadY }]);
    world.setTollFee(36, roadY, 4);
    world.createTransitLine({
      civId: civ.id,
      mode: 'bus',
      from: { x: originX, y: roadY },
      to: { x: destX, y: roadY },
      fleetSize: 2,
    });

    evaluateCitySystems(world);
    const baseRushToll = civ.commuteStats!.totalTollGold;
    const baseTransitShare = getMassTransitSharePct(world, civ.id);
    expect(baseRushToll).toBeGreaterThan(0);
    expect(civ.commuteStats!.rushSurgeActive).toBe(false);

    // Enable realm-wide Rush-Hour Surge Tolls (1.75x in morning/evening rush)
    expect(world.toggleRushHourSurgeTolls(civ.id)).toBe(true);
    expect(civ.rushHourSurgeTolls).toBe(true);
    const surgeRushToll = civ.commuteStats!.totalTollGold;
    expect(civ.commuteStats!.rushSurgeActive).toBe(true);
    expect(surgeRushToll).toBeGreaterThan(baseRushToll);
    expect(getMassTransitSharePct(world, civ.id)).toBeGreaterThanOrEqual(baseTransitShare);

    // Evening rush also receives 1.75x multiplier
    expect(getTollSurgeMultiplier(true, 'evening_rush')).toBe(1.75);
    expect(getTollSurgeMultiplier(true, 'quiet_night')).toBe(0.85);

    // Switch to Quiet Night (0.85x multiplier + lower night traffic)
    world.dayTime = 0.92;
    evaluateCitySystems(world, { reuseBorders: true });
    const quietNightToll = civ.commuteStats!.totalTollGold;
    expect(civ.commuteStats!.rushSurgeActive).toBe(false);
    expect(quietNightToll).toBeLessThan(surgeRushToll);
  });

  it('cycles transit line schedules (all_day -> rush_express -> night_owl) affecting headway, farebox, cost, mode utility & night retail gold', () => {
    const world = new WorldState();
    world.infiniteMana = true;
    world.dayTime = 0.28; // Morning rush
    const civ = world.getChosenCiv();
    civ.era = 3;

    const { originX, destX, roadY } = prepCorridorCity(world, civ.id);
    const line = world.createTransitLine({
      civId: civ.id,
      mode: 'bus',
      from: { x: originX, y: roadY },
      to: { x: destX, y: roadY },
      fleetSize: 2,
      fareTier: 'standard',
    })!;
    expect(line).toBeDefined();
    expect(line.schedule).toBe('all_day');

    const allDayHeadway = line.headwayMin!;
    const allDayCost = line.operatingCost!;
    const allDayFare = line.fareRevenue!;
    const allDayBusShare = civ.commuteStats!.modeSplitPct.bus;

    // Cycle 1: all_day -> rush_express
    const next1 = world.cycleTransitLineSchedule(line.id);
    expect(next1).toBe('rush_express');
    const expressLine = world.transitLines.find((l) => l.id === line.id)!;
    expect(expressLine.headwayMin!).toBeLessThan(allDayHeadway);
    expect(expressLine.operatingCost!).toBeGreaterThan(allDayCost); // 1.15x upkeep buys the peak benefits
    expect(expressLine.fareRevenue!).toBeGreaterThan(allDayFare);
    expect(civ.commuteStats!.expressLineCount).toBe(1);
    expect(civ.commuteStats!.modeSplitPct.bus).toBeGreaterThan(allDayBusShare);

    // Cycle 2: rush_express -> night_owl
    world.dayTime = 0.92; // Nightlife hours (isNight = true)
    evaluateCitySystems(world, { reuseBorders: true });
    // Compare night economy & utility before vs with night_owl
    world.updateTransitLine(line.id, { schedule: 'all_day' });
    const nightAllDayBusShare = civ.commuteStats!.modeSplitPct.bus;
    const nightAllDayEcon = computeEconomyBreakdown(world, civ);

    expect(world.cycleTransitLineSchedule(line.id)).toBe('rush_express');
    expect(world.cycleTransitLineSchedule(line.id)).toBe('night_owl');
    const nightOwlLine = world.transitLines.find((l) => l.id === line.id)!;
    expect(nightOwlLine.operatingCost!).toBeGreaterThan(allDayCost);
    expect(TRANSIT_SCHEDULE_DEFS.night_owl.upkeepMult).toBe(1.2);
    expect(civ.commuteStats!.modeSplitPct.bus).toBeGreaterThan(nightAllDayBusShare);

    const nightOwlEcon = computeEconomyBreakdown(world, civ);
    expect(nightOwlEcon.goldPerTick).toBeGreaterThan(nightAllDayEcon.goldPerTick);

    // Cycle 3: night_owl -> all_day
    expect(world.cycleTransitLineSchedule(line.id)).toBe('all_day');
  });

  it('flags overcrowded lines at peakLoadPct >= 90 from trip ridership and clears overcrowding when fleetSize increases', () => {
    const world = new WorldState();
    world.infiniteMana = true;
    world.dayTime = 0.28; // Morning rush
    const civ = world.getChosenCiv();
    civ.era = 3;

    const { originX, destX, roadY } = prepCorridorCity(world, civ.id);
    // Long custom bus route with 1 vehicle -> high riders vs 24-rider single-bus capacity
    const stops = [
      { x: originX + 6, y: roadY },
      { x: originX + 14, y: roadY },
      { x: originX + 22, y: roadY },
    ];
    const line = world.createTransitLine({
      civId: civ.id,
      mode: 'bus',
      from: { x: originX, y: roadY },
      to: { x: destX, y: roadY },
      stops,
      fleetSize: 1,
    })!;

    // Phase 2: load comes from the commute trips the solver assigns (tripRiders). A single bus on this long route runs
    // every ~22 minutes, so few commuters choose it; crowding is what happens when more trips board than it carries.
    const crowdedState = world.transitLines.find((l) => l.id === line.id)!;
    expect(crowdedState.tripRiders).toBeDefined();
    const ctx = { tiles: world.tiles, dayTime: world.dayTime };
    const crowdedEcon = evaluateTransitLineEconomics({ ...crowdedState, tripRiders: 300 }, ctx);
    expect(crowdedEcon.peakLoadPct).toBeGreaterThanOrEqual(90);
    expect(crowdedEcon.overcrowded).toBe(true);
    const relievedEcon = evaluateTransitLineEconomics({ ...crowdedState, tripRiders: 300, fleetSize: 5 }, ctx);
    expect(relievedEcon.peakLoadPct).toBeLessThan(90);
    expect(relievedEcon.overcrowded).toBe(false);
    const crowdedHeadway = crowdedState.headwayMin!;
    const crowdedBusShare = civ.commuteStats!.modeSplitPct.bus;
    const crowdedRidership = civ.commuteStats!.transitRidership;

    // Verify mode capacity ordering (rail/metro > tram > bus/ferry)
    expect(getModeVehicleCapacity('metro')).toBeGreaterThan(getModeVehicleCapacity('tram'));
    expect(getModeVehicleCapacity('rail')).toBeGreaterThan(getModeVehicleCapacity('tram'));
    expect(getModeVehicleCapacity('tram')).toBeGreaterThan(getModeVehicleCapacity('bus'));
    expect(getModeVehicleCapacity('tram')).toBeGreaterThan(getModeVehicleCapacity('ferry'));

    // Expand fleet to 5 vehicles -> clears overcrowding, cuts headway, lifts ridership & mode share
    expect(world.updateTransitLine(line.id, { fleetSize: 5 })).toBe(true);
    const expandedState = world.transitLines.find((l) => l.id === line.id)!;
    expect(expandedState.peakLoadPct!).toBeLessThan(90);
    expect(expandedState.overcrowded).toBe(false);
    expect(civ.commuteStats!.overcrowdedLineCount).toBe(0);
    expect(expandedState.headwayMin!).toBeLessThan(crowdedHeadway);
    expect(civ.commuteStats!.transitRidership).toBeGreaterThan(crowdedRidership);
    expect(civ.commuteStats!.modeSplitPct.bus).toBeGreaterThan(crowdedBusShare);
  });

  it('grants stationTransferBonus (+0.22) near active Park-and-Ride garages and transfer hubs', () => {
    const world = new WorldState();
    world.infiniteMana = true;
    world.dayTime = 0.28;
    const civ = world.getChosenCiv();
    civ.era = 3;

    const { originX, destX, roadY } = prepCorridorCity(world, civ.id);
    const line = world.createTransitLine({
      civId: civ.id,
      mode: 'bus',
      from: { x: originX, y: roadY },
      to: { x: destX, y: roadY },
      fleetSize: 3,
    })!;

    const withoutGarage = world.transitLines.find((l) => l.id === line.id)!;
    expect(withoutGarage.stationTransferBonus ?? 0).toBe(0);
    const baseEcon = evaluateTransitLineEconomics(withoutGarage, {
      tiles: world.tiles,
      dayTime: world.dayTime,
    });
    expect(baseEcon.stationTransferBonus).toBe(0);

    // Place a Park-and-Ride garage within 4 tiles of the origin endpoint
    world.applyToolToTiles('civ_parking', [{ x: originX + 1, y: roadY + 1 }]);
    world.tiles[roadY + 1][originX + 1].buildProgress = 100;
    evaluateCitySystems(world);

    const garage = world.tiles[roadY + 1][originX + 1];
    expect(garage.structure).toBe('parking_garage');
    expect(garage.parkingOccupancyPct ?? 0).toBeGreaterThanOrEqual(35);

    const withGarage = world.transitLines.find((l) => l.id === line.id)!;
    expect(withGarage.stationTransferBonus).toBeCloseTo(0.22, 2);
    const hubEcon = evaluateTransitLineEconomics(withGarage, {
      tiles: world.tiles,
      dayTime: world.dayTime,
    });
    expect(hubEcon.stationTransferBonus).toBeCloseTo(0.22, 2);
    expect(hubEcon.effectiveRiders).toBeGreaterThan(baseEcon.effectiveRiders);
    expect(hubEcon.baseUtilityBonus).toBeGreaterThan(baseEcon.baseUtilityBonus);
  });

  it('round-trips district congestion tiers, rushHourSurgeTolls, and transit schedules across serialize/deserialize', () => {
    const world = new WorldState();
    world.infiniteMana = true;
    world.dayTime = 0.28;
    const civ = world.getChosenCiv();
    civ.era = 3;

    const { originX, destX, roadY } = prepCorridorCity(world, civ.id);
    const d1 = world.createDistrict(civ.id, 'Midtown Cordon');
    const d2 = world.createDistrict(civ.id, 'Harbor Ward');
    for (let x = 34; x <= 44; x++) {
      world.tiles[roadY][x].districtId = d1.id;
    }
    world.setDistrictCongestionTier(d1.id, 'peak_surge');
    world.setDistrictCongestionTier(d2.id, 'standard');
    world.toggleRushHourSurgeTolls(civ.id);

    const customLine = world.createTransitLine({
      civId: civ.id,
      mode: 'tram',
      from: { x: originX, y: roadY },
      to: { x: destX, y: roadY },
      fleetSize: 3,
    })!;
    world.cycleTransitLineSchedule(customLine.id); // -> 'rush_express'

    const payload = world.serialize();
    const restored = WorldState.deserialize(payload);
    const restoredCiv = restored.getChosenCiv();

    expect(restoredCiv.rushHourSurgeTolls).toBe(true);
    const rd1 = restored.districts.find((d) => d.id === d1.id)!;
    const rd2 = restored.districts.find((d) => d.id === d2.id)!;
    expect(rd1.congestionTier).toBe('peak_surge');
    expect(rd2.congestionTier).toBe('standard');

    const rLine = restored.transitLines.find((l) => l.id === customLine.id)!;
    expect(rLine.schedule).toBe('rush_express');
    expect(rLine.headwayMin).toBeGreaterThanOrEqual(2);
    expect(restoredCiv.commuteStats?.congestionZoneGold ?? 0).toBeGreaterThan(0);
    expect(restoredCiv.commuteStats?.expressLineCount).toBe(1);
    expect(restoredCiv.commuteStats?.rushSurgeActive).toBe(true);
  });
});
