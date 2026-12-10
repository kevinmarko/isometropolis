import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { runMultiModalTrafficSolver } from '../sim/trafficSolver.ts';
import {
  collectCruiseBerthCandidates,
  findCruiseShipTargets,
  isDeepHarborWater,
} from '../sim/maritime.ts';
import { scanBorderConnections } from '../sim/regional.ts';
import { resolveBuildingPlacementRot } from '../sim/stationAlignment.ts';
import {
  evaluateTransitLineEconomics,
  getModeMinPerTile,
  getModeVehicleCapacity,
} from '../sim/transitEconomics.ts';
import {
  computeEconomyBreakdown,
  findBuildSiteForCiv,
  pickArchetypeForZone,
  stepCivilizationsTick,
} from '../sim/civAi.ts';
import { stepUnitsRealtime } from '../sim/units.ts';
import { evaluateHazardResilience } from '../sim/disasters.ts';
import { classifyConstructionTier } from '../sim/construction.ts';
import { createDefaultDistrictPolicies } from '../sim/districts.ts';
import { getMultiTileSize } from '../sim/constants.ts';
import { MAP_SIZE, type StructureType, type TransitLine } from '../types.ts';

function makeFlatWorld(era: 1 | 2 | 3 = 3): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = era;
  civ.wood = 2000;
  civ.stone = 2000;
  civ.gold = 2000;
  civ.food = 1000;
  w.units = [];
  w.transitLines = [];
  w.districts = [];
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
      t.buildingRot = undefined;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.roadStyle = undefined;
      t.roadCondition = 100;
      t.trafficLoad = 0;
      t.transitCoverage = 0;
      t.hasBusStop = false;
      t.hasTourBusStop = false;
      t.manualStopKind = undefined;
      t.blockaded = false;
      t.powered = true;
      t.watered = true;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
    }
  }
  // Place chosen capital at (60, 60)
  const cap = w.tiles[60][60];
  cap.ownerCivId = civ.id;
  cap.structure = 'town_hall';
  cap.buildProgress = 100;
  civ.capital = { x: 60, y: 60 };
  civ.cities = [{ x: 60, y: 60 }];
  return w;
}

function paintRoadLine(w: WorldState, x0: number, y0: number, x1: number, y1: number, civId: number): void {
  const dx = Math.sign(x1 - x0);
  const dy = Math.sign(y1 - y0);
  let x = x0;
  let y = y0;
  while (true) {
    const t = w.tiles[y][x];
    t.ownerCivId = civId;
    t.structure = 'road';
    t.roadStyle = 'street';
    t.buildProgress = 100;
    if (x === x1 && y === y1) break;
    if (x !== x1) x += dx;
    else y += dy;
  }
}

function stampCompleted(
  w: WorldState,
  ox: number,
  oy: number,
  st: StructureType,
  civId: number,
  mw = 1,
  mh = 1,
  rot?: 0 | 1 | 2 | 3
): void {
  const multi = mw * mh > 1;
  for (let dy = 0; dy < mh; dy++) {
    for (let dx = 0; dx < mw; dx++) {
      const cell = w.tiles[oy + dy][ox + dx];
      cell.ownerCivId = civId;
      cell.structure = st;
      cell.buildProgress = 100;
      cell.powered = true;
      cell.watered = true;
      cell.hp = 300;
      cell.maxHp = 300;
      cell.multiTileOrigin = multi ? { x: ox, y: oy } : null;
      cell.multiTileSize = multi ? { w: mw, h: mh } : null;
      cell.buildingRot = rot;
    }
  }
}

describe('Tourism gateways, coastal cruise terminal, tour bus stops & save/load', () => {
  it('places all 5 tourism buildings with exact footprints, persists buildingRot, and enforces coastal rules on cruise_terminal', () => {
    const w = makeFlatWorld(3);
    const civ = w.getChosenCiv();
    // Claim buildable territory
    for (let y = 40; y <= 85; y++) {
      for (let x = 40; x <= 90; x++) {
        w.tiles[y][x].ownerCivId = civ.id;
      }
    }
    // Create navigable water bay along y >= 72 (South coast) and x >= 82 (East coast)
    for (let y = 72; y <= 82; y++) {
      for (let x = 40; x <= 82; x++) {
        w.tiles[y][x].elevation = 0;
        w.tiles[y][x].terrain = 'water';
      }
    }
    for (let y = 55; y <= 75; y++) {
      for (let x = 82; x <= 88; x++) {
        w.tiles[y][x].elevation = 0;
        w.tiles[y][x].terrain = 'water';
      }
    }

    // 1. Regional Airport (3x2)
    w.activeDecreeRotation = 0;
    const regRes = w.applyToolToTiles('civ_regional_airport', [{ x: 45, y: 45 }]);
    expect(regRes.appliedCount).toBe(1);
    expect(w.tiles[45][45].structure).toBe('regional_airport');
    expect(getMultiTileSize(w.tiles[45][45])).toEqual({ w: 3, h: 2 });
    expect(w.tiles[45][45].buildingRot).toBe(0);

    // 2. International Airport (5x3) rotated (3x5)
    w.activeDecreeRotation = 1;
    const intlRes = w.applyToolToTiles('civ_international_airport', [{ x: 52, y: 45 }]);
    expect(intlRes.appliedCount).toBe(1);
    expect(w.tiles[45][52].structure).toBe('international_airport');
    expect(getMultiTileSize(w.tiles[45][52])).toEqual({ w: 3, h: 5 });
    expect(w.tiles[45][52].buildingRot).toBe(1);

    // 3. Tour Bus Depot (2x1)
    w.activeDecreeRotation = 0;
    const depotRes = w.applyToolToTiles('civ_tour_bus_depot', [{ x: 60, y: 45 }]);
    expect(depotRes.appliedCount).toBe(1);
    expect(w.tiles[45][60].structure).toBe('tour_bus_depot');
    expect(getMultiTileSize(w.tiles[45][60])).toEqual({ w: 2, h: 1 });
    expect(w.tiles[45][60].buildingRot).toBe(0);

    // 4. Grand Hotel (2x2)
    const hotelRes = w.applyToolToTiles('civ_grand_hotel', [{ x: 64, y: 45 }]);
    expect(hotelRes.appliedCount).toBe(1);
    expect(w.tiles[45][64].structure).toBe('grand_hotel');
    expect(getMultiTileSize(w.tiles[45][64])).toEqual({ w: 2, h: 2 });

    // 5. Cruise Terminal (3x2) — rejected inland
    w.activeDecreeRotationManual = false;
    const inlandCruise = w.applyToolToTiles('civ_cruise_terminal', [{ x: 45, y: 55 }]);
    expect(inlandCruise.appliedCount).toBe(0);

    // Rejected on elevation-2 coastal bluff
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 3; dx++) {
        w.tiles[70 + dy][50 + dx].elevation = 2;
      }
    }
    const hillCruise = w.applyToolToTiles('civ_cruise_terminal', [{ x: 50, y: 70 }]);
    expect(hillCruise.appliedCount).toBe(0);

    // Accepted on elevation-1 South shoreline -> auto-aligns rot=0 (+v South) with 3x2 footprint
    const southRot = resolveBuildingPlacementRot(w.tiles, 'cruise_terminal', 56, 70, 1, 1, null);
    expect(southRot).toBe(0);
    const southCruise = w.applyToolToTiles('civ_cruise_terminal', [{ x: 56, y: 70 }]);
    expect(southCruise.appliedCount).toBe(1);
    expect(w.tiles[70][56].structure).toBe('cruise_terminal');
    expect(getMultiTileSize(w.tiles[70][56])).toEqual({ w: 3, h: 2 });
    expect(w.tiles[70][56].buildingRot).toBe(0);

    // Accepted on elevation-1 East shoreline -> auto-aligns rot=1 (+v East) with 2x3 footprint
    const eastRot = resolveBuildingPlacementRot(w.tiles, 'cruise_terminal', 80, 60, 1, 1, null);
    expect(eastRot).toBe(1);
    const eastCruise = w.applyToolToTiles('civ_cruise_terminal', [{ x: 80, y: 60 }]);
    expect(eastCruise.appliedCount).toBe(1);
    expect(w.tiles[60][80].structure).toBe('cruise_terminal');
    expect(getMultiTileSize(w.tiles[60][80])).toEqual({ w: 2, h: 3 });
    expect(w.tiles[60][80].buildingRot).toBe(1);

    // 6. Tour Bus Stop on road (Age II+) & cleared on demolish
    paintRoadLine(w, 60, 50, 68, 50, civ.id);
    const stopRes = w.applyToolToTiles('civ_tour_bus_stop', [{ x: 62, y: 50 }]);
    expect(stopRes.appliedCount).toBe(1);
    expect(w.tiles[50][62].manualStopKind).toBe('tour_bus');
    expect(w.tiles[50][62].hasTourBusStop).toBe(true);

    // Reject tour bus stop on empty grass
    const badStop = w.applyToolToTiles('civ_tour_bus_stop', [{ x: 62, y: 52 }]);
    expect(badStop.appliedCount).toBe(0);

    // Reject tour bus stop in Age I when infiniteMana is false
    w.infiniteMana = false;
    civ.era = 1;
    const age1Stop = w.applyToolToTiles('civ_tour_bus_stop', [{ x: 64, y: 50 }]);
    expect(age1Stop.appliedCount).toBe(0);
    civ.era = 3;
    w.infiniteMana = true;

    // 7. Save/load round-trip via serialize() / deserialize()
    const saved = w.serialize();
    const reloaded = WorldState.deserialize(saved);
    expect(reloaded.tiles[45][45].structure).toBe('regional_airport');
    expect(getMultiTileSize(reloaded.tiles[45][45])).toEqual({ w: 3, h: 2 });
    expect(reloaded.tiles[45][45].buildingRot).toBe(0);
    expect(reloaded.tiles[45][52].structure).toBe('international_airport');
    expect(getMultiTileSize(reloaded.tiles[45][52])).toEqual({ w: 3, h: 5 });
    expect(reloaded.tiles[45][52].buildingRot).toBe(1);
    expect(reloaded.tiles[70][56].structure).toBe('cruise_terminal');
    expect(reloaded.tiles[70][56].buildingRot).toBe(0);
    expect(reloaded.tiles[60][80].structure).toBe('cruise_terminal');
    expect(getMultiTileSize(reloaded.tiles[60][80])).toEqual({ w: 2, h: 3 });
    expect(reloaded.tiles[60][80].buildingRot).toBe(1);
    expect(reloaded.tiles[45][60].structure).toBe('tour_bus_depot');
    expect(reloaded.tiles[45][60].buildingRot).toBe(0);
    expect(reloaded.tiles[45][64].structure).toBe('grand_hotel');
    expect(reloaded.tiles[50][62].manualStopKind).toBe('tour_bus');
    expect(reloaded.tiles[50][62].hasTourBusStop).toBe(true);

    // Demolishing the road clears hasTourBusStop & manualStopKind
    reloaded.destroyStructureAt(62, 50, false);
    expect(reloaded.tiles[50][62].hasTourBusStop).toBe(false);
    expect(reloaded.tiles[50][62].manualStopKind).toBeUndefined();
  });

  it('enables air trade routes via regional_airport and grants +35% bonus with international_airport', () => {
    const w = makeFlatWorld(3);
    const civ = w.getChosenCiv();
    // Second town hall for domestic trade route
    stampCompleted(w, 80, 60, 'town_hall', civ.id);
    w.rebuildTradeRoutes();
    const landRoute = w.tradeRoutes.find((r) => r.fromCivId === civ.id && r.toCivId === civ.id);
    expect(landRoute?.mode).toBe('land');

    // Add regional airport -> switches domestic route to air
    stampCompleted(w, 64, 60, 'regional_airport', civ.id, 3, 2, 0);
    w.rebuildTradeRoutes();
    const regAirRoute = w.tradeRoutes.find((r) => r.fromCivId === civ.id && r.toCivId === civ.id);
    expect(regAirRoute?.mode).toBe('air');
    const regGold = regAirRoute!.goldPerTick;

    // Add international airport -> +35% air trade gold
    stampCompleted(w, 64, 64, 'international_airport', civ.id, 5, 3, 0);
    w.rebuildTradeRoutes();
    const intlAirRoute = w.tradeRoutes.find((r) => r.fromCivId === civ.id && r.toCivId === civ.id);
    expect(intlAirRoute?.mode).toBe('air');
    expect(intlAirRoute!.goldPerTick).toBeGreaterThan(regGold * 1.3);
  });
});

describe('Auto tour bus loops, custom Line Builder, and upgraded regular bus hubs', () => {
  it('auto-routes a tour_bus Circle Loop connecting gateways, hotel, museum, opera, casino, retail & manual tour stops', () => {
    const w = makeFlatWorld(3);
    const civ = w.getChosenCiv();

    // Build a connected street loop from x=50..80, y=56..68
    paintRoadLine(w, 50, 56, 80, 56, civ.id);
    paintRoadLine(w, 50, 68, 80, 68, civ.id);
    paintRoadLine(w, 50, 56, 50, 68, civ.id);
    paintRoadLine(w, 80, 56, 80, 68, civ.id);
    paintRoadLine(w, 65, 56, 65, 68, civ.id);

    // Place Tour Bus Depot + diverse tourism landmarks along the loop
    stampCompleted(w, 52, 54, 'tour_bus_depot', civ.id, 2, 1, 0);
    stampCompleted(w, 56, 53, 'regional_airport', civ.id, 3, 2, 0);
    stampCompleted(w, 62, 54, 'grand_hotel', civ.id, 2, 2, 0);
    stampCompleted(w, 70, 54, 'museum', civ.id, 2, 2, 0);
    stampCompleted(w, 76, 54, 'opera_house', civ.id, 2, 2, 0);
    stampCompleted(w, 74, 69, 'neon_casino', civ.id, 3, 3, 0);
    stampCompleted(w, 56, 69, 'department_store', civ.id, 1, 1, 0);
    // Manual tour bus stop on West street
    w.tiles[62][50].manualStopKind = 'tour_bus';
    w.tiles[62][50].hasTourBusStop = true;

    // Also place a regular transit depot to verify upgraded auto-bus links tourism hubs too
    stampCompleted(w, 52, 69, 'transit_depot', civ.id, 1, 1);

    evaluateCitySystems(w);

    const tourLines = w.transitLines.filter((l) => l.civId === civ.id && l.mode === 'tour_bus');
    expect(tourLines.length).toBeGreaterThanOrEqual(1);
    const loop = tourLines[0];
    expect(loop.loop).toBe(true);
    expect(loop.fareTier).toBe('premium');
    expect(loop.path && loop.path.length).toBeGreaterThanOrEqual(8);
    // Closes back to the depot
    expect(loop.path![0]).toEqual(loop.from);
    expect(loop.path![loop.path!.length - 1]).toEqual(loop.from);
    // Stamps hasTourBusStop on road tiles adjacent to stops
    const stampedTourStops: number[] = [];
    for (let y = 50; y <= 72; y++) {
      for (let x = 48; x <= 82; x++) {
        if (w.tiles[y][x].hasTourBusStop) stampedTourStops.push(y * MAP_SIZE + x);
      }
    }
    expect(stampedTourStops.length).toBeGreaterThanOrEqual(4);

    // Regular bus routes connect to tourism/gateway hubs
    const busLines = w.transitLines.filter((l) => l.civId === civ.id && l.mode === 'bus');
    expect(busLines.length).toBeGreaterThanOrEqual(1);
    const busConnectsTourismHub = busLines.some((bl) => {
      const dstSt = w.tiles[bl.to.y]?.[bl.to.x]?.structure;
      return (
        dstSt === 'regional_airport' ||
        dstSt === 'grand_hotel' ||
        dstSt === 'museum' ||
        dstSt === 'opera_house' ||
        dstSt === 'neon_casino'
      );
    });
    expect(busConnectsTourismHub).toBe(true);

    // Custom Line Builder for mode === 'tour_bus'
    const preview = w.previewTransitLineRoute(
      'tour_bus',
      [
        { x: 52, y: 56 },
        { x: 70, y: 56 },
        { x: 70, y: 68 },
      ],
      true
    );
    expect(preview.valid).toBe(true);
    expect(preview.path.length).toBeGreaterThanOrEqual(10);

    const customTour = w.createTransitLine({
      civId: civ.id,
      mode: 'tour_bus',
      from: { x: 52, y: 56 },
      stops: [{ x: 70, y: 56 }],
      to: { x: 70, y: 68 },
    });
    expect(customTour).not.toBeNull();
    expect(customTour!.mode).toBe('tour_bus');
    expect(customTour!.loop).toBe(true); // defaults to loop=true for >=3 anchors
    expect(customTour!.fareTier).toBe('premium');
    expect(['#c42636', '#d97706', '#be185d', '#b45309']).toContain(customTour!.color);

    // Round-trip custom tour_bus line through serialize/deserialize
    const reloaded = WorldState.deserialize(w.serialize());
    const savedCustom = reloaded.transitLines.find((l) => l.id === customTour!.id);
    expect(savedCustom?.mode).toBe('tour_bus');
    expect(savedCustom?.loop).toBe(true);
    expect(savedCustom?.fareTier).toBe('premium');
  });

  it('spawns tour_bus vehicles along active tour_bus lines and pays 0.55 gold on sightseeing stops', () => {
    const w = makeFlatWorld(3);
    const civ = w.getChosenCiv();
    paintRoadLine(w, 55, 61, 70, 61, civ.id);
    paintRoadLine(w, 55, 66, 70, 66, civ.id);
    paintRoadLine(w, 55, 61, 55, 66, civ.id);
    paintRoadLine(w, 70, 61, 70, 66, civ.id);
    stampCompleted(w, 56, 59, 'tour_bus_depot', civ.id, 2, 1, 0);
    stampCompleted(w, 66, 59, 'museum', civ.id, 2, 2, 0);
    stampCompleted(w, 66, 67, 'grand_hotel', civ.id, 2, 2, 0);

    evaluateCitySystems(w);
    const tourLines = w.transitLines.filter((l) => l.civId === civ.id && l.mode === 'tour_bus');
    expect(tourLines.length).toBeGreaterThanOrEqual(1);

    stepCivilizationsTick(w);
    const tourBuses = w.units.filter((u) => u.civId === civ.id && u.role === 'tour_bus');
    expect(tourBuses.length).toBeGreaterThanOrEqual(1);

    const goldBefore = civ.gold;
    for (let i = 0; i < 60; i++) {
      stepUnitsRealtime(w, 0.25);
    }
    expect(civ.gold).toBeGreaterThan(goldBefore);
  });
});

describe('Maritime cruise ships, sea borders & drawbridge interaction', () => {
  it('registers cruise_terminal in sea borders, finds ocean targets, spawns cruise_ship, sails & dwells at berth', () => {
    const w = makeFlatWorld(3);
    const civ = w.getChosenCiv();

    // Create a navigable sea channel from the cruise terminal at (10, 60) straight to the West map border (x = 0)
    for (let y = 56; y <= 66; y++) {
      for (let x = 0; x <= 9; x++) {
        w.tiles[y][x].elevation = 0;
        w.tiles[y][x].terrain = 'water';
      }
    }
    // Place Cruise Terminal (2x3 N-S, +v West facing water at x=9) at (10, 59)
    stampCompleted(w, 10, 59, 'cruise_terminal', civ.id, 2, 3, 3);
    paintRoadLine(w, 12, 61, 60, 61, civ.id);

    // 1. Border connections recognize cruise_terminal as a sea port seed
    const borders = scanBorderConnections(w.tiles);
    expect(borders.some((b) => b.civId === civ.id && b.kind === 'sea' && b.side === 'W')).toBe(true);

    // 2. findCruiseShipTargets discovers the open-sea border exit at x = 0
    const targets = findCruiseShipTargets(w.tiles, 10, 59, civ.id, w.civs);
    expect(targets.length).toBeGreaterThanOrEqual(1);
    expect(targets.some((t) => t.x === 0)).toBe(true);

    // 3. stepCivsTick spawns cruise_ship unit onto open harbor water
    evaluateCitySystems(w);
    stepCivilizationsTick(w);
    const ships = w.units.filter((u) => u.civId === civ.id && u.role === 'cruise_ship');
    expect(ships.length).toBeGreaterThanOrEqual(1);
    const ship = ships[0];
    expect(w.tiles[Math.floor(ship.y)][Math.floor(ship.x)].elevation).toBe(0);

    // 4. Add a drawbridge along the channel at (5, 60) and step realtime until the ship sails out, opens bridge, and returns to berth
    const bridge = w.tiles[60][5];
    bridge.ownerCivId = civ.id;
    bridge.structure = 'drawbridge';
    bridge.buildProgress = 100;

    let sawDrawbridgeOpen = false;
    let sawBerthDwell = false;
    const goldBefore = civ.gold;
    for (let i = 0; i < 160; i++) {
      stepUnitsRealtime(w, 0.25);
      if (bridge.drawbridgeOpen) sawDrawbridgeOpen = true;
      if (ship.state === 'idle' && ship.stateTimer >= 8.0) {
        sawBerthDwell = true;
        break;
      }
    }
    expect(sawDrawbridgeOpen).toBe(true);
    expect(sawBerthDwell).toBe(true);
    expect(civ.gold).toBeGreaterThanOrEqual(goldBefore + 6);
    // Deepwater berth clearance: berthed cruise ship dwells 2 tiles outward from shoreline in open deep harbor water (x = 8, clear of x = 9 beach shelf)
    const berthX = Math.floor(ship.x);
    const berthY = Math.floor(ship.y);
    expect(isDeepHarborWater(w.tiles, berthX, berthY)).toBe(true);
    expect(berthX).toBe(8);

    // Narrow 1-tile channel fallback: shallow candidates still available when deepwater is absent
    const wNarrow = makeFlatWorld(3);
    const nc = wNarrow.getChosenCiv();
    for (let y = 58; y <= 64; y++) {
      wNarrow.tiles[y][19].elevation = 0;
      wNarrow.tiles[y][19].terrain = 'water';
    }
    stampCompleted(wNarrow, 20, 59, 'cruise_terminal', nc.id, 2, 3, 3);
    const narrowCands = collectCruiseBerthCandidates(wNarrow.tiles, 20, 59, 2, 3, 3);
    expect(narrowCands.deep.length).toBe(0);
    expect(narrowCands.shallow.length).toBeGreaterThan(0);
  });

  it('anchors isolated island road networks at regional_airport, international_airport, cruise_terminal & tour_bus_depot', () => {
    const w = makeFlatWorld(3);
    const civ = w.getChosenCiv();

    // Place 4 disconnected island hubs far from the Capitol at (60, 60) with local roads & hotels, zero road bridge to Capitol
    stampCompleted(w, 20, 20, 'regional_airport', civ.id, 3, 2, 0);
    paintRoadLine(w, 20, 22, 24, 22, civ.id);
    stampCompleted(w, 23, 23, 'grand_hotel', civ.id, 2, 2, 0);

    stampCompleted(w, 95, 20, 'international_airport', civ.id, 5, 3, 0);
    paintRoadLine(w, 95, 23, 100, 23, civ.id);

    stampCompleted(w, 20, 95, 'cruise_terminal', civ.id, 3, 2, 0);
    paintRoadLine(w, 20, 94, 24, 94, civ.id);

    stampCompleted(w, 95, 95, 'tour_bus_depot', civ.id, 2, 1, 0);
    paintRoadLine(w, 95, 96, 98, 96, civ.id);

    evaluateCitySystems(w);

    expect(w.tiles[20][20].roadConnected).toBe(true);
    expect(w.tiles[22][24].roadConnected).toBe(true);
    expect(w.tiles[23][23].roadConnected).toBe(true);
    expect(w.tiles[20][95].roadConnected).toBe(true);
    expect(w.tiles[23][100].roadConnected).toBe(true);
    expect(w.tiles[95][20].roadConnected).toBe(true);
    expect(w.tiles[94][24].roadConnected).toBe(true);
    expect(w.tiles[95][95].roadConnected).toBe(true);
    expect(w.tiles[96][98].roadConnected).toBe(true);
  });
});

describe('Tourism traffic OD flows, aviation noise, transit economics, disasters, construction & economy breakdown', () => {
  it('injects tourism OD flows from airport & hotel to museum & casino and stamps aviation noise', () => {
    const w = makeFlatWorld(3);
    const civ = w.getChosenCiv();

    paintRoadLine(w, 20, 60, 75, 60, civ.id);
    // Tourist origins in West TAZ (x=20..30)
    stampCompleted(w, 20, 57, 'international_airport', civ.id, 5, 3, 0);
    stampCompleted(w, 28, 58, 'regional_airport', civ.id, 3, 2, 0);
    stampCompleted(w, 33, 58, 'grand_hotel', civ.id, 2, 2, 0);
    // Tourist attractions in East TAZ (x=66..75)
    stampCompleted(w, 66, 58, 'museum', civ.id, 2, 2, 0);
    stampCompleted(w, 70, 57, 'neon_casino', civ.id, 3, 3, 0);
    stampCompleted(w, 74, 59, 'department_store', civ.id, 1, 1, 0);

    // Run at midday (peak sightseeing)
    w.dayTime = 0.5;
    runMultiModalTrafficSolver(w);

    const flows: Array<{ purpose?: string; trips: number }> = [];
    w.odFlowIndex.forEach((bucket) => flows.push(...bucket));
    const tourismFlows = flows.filter((f) => f.purpose === 'tourism' && f.trips > 0);
    expect(tourismFlows.length).toBeGreaterThan(0);
    expect(civ.commuteStats?.byPurpose?.tourism?.dailyTrips).toBeGreaterThan(0);

    // Stationary aviation noise: international_airport = 78 dB, regional_airport = 64 dB
    expect(w.tiles[57][20].noiseLevel).toBeGreaterThanOrEqual(78);
    expect(w.tiles[58][28].noiseLevel).toBeGreaterThanOrEqual(64);
    expect(w.tiles[57][20].noiseLevel!).toBeGreaterThan(w.tiles[58][28].noiseLevel!);
  });

  it('applies tour_bus transit economics, visitor lift, plague exemption, construction tiers, ledger & EconomyBreakdown', () => {
    expect(getModeVehicleCapacity('tour_bus')).toBe(44);
    expect(getModeMinPerTile('tour_bus')).toBe(0.85);
    expect(classifyConstructionTier('regional_airport', 3, 2)).toBe('large');
    expect(classifyConstructionTier('international_airport', 5, 3)).toBe('large');
    expect(classifyConstructionTier('cruise_terminal', 3, 2)).toBe('large');
    expect(classifyConstructionTier('grand_hotel', 2, 2)).toBe('large');
    expect(classifyConstructionTier('tour_bus_depot', 2, 1)).toBe('medium');

    const line: TransitLine = {
      id: 'tour-test',
      civId: 1,
      mode: 'tour_bus',
      from: { x: 10, y: 10 },
      to: { x: 20, y: 10 },
      fleetSize: 2,
      fareTier: 'premium',
      riders: 20,
      path: Array.from({ length: 20 }, (_, i) => ({ x: 10 + i, y: 10 })),
      loop: true,
    };
    const lowTour = evaluateTransitLineEconomics(line, { dayTime: 0.5, tourismVisitors: 0 });
    const highTour = evaluateTransitLineEconomics(line, { dayTime: 0.5, tourismVisitors: 150 });
    expect(lowTour.vehicleCapacity).toBe(44);
    expect(lowTour.operatingCost).toBeCloseTo(5.2, 1); // 2 * 2.6
    expect(highTour.effectiveRiders).toBeGreaterThan(lowTour.effectiveRiders);
    expect(highTour.fareRevenue).toBeGreaterThan(lowTour.fareRevenue);

    // Disasters: overcrowded tour_bus line excluded from commuter plague epidemic risk
    const w = makeFlatWorld(3);
    const civ = w.getChosenCiv();
    w.transitLines = [
      {
        ...line,
        civId: civ.id,
        overcrowded: true,
        peakLoadPct: 100,
      },
    ];
    const hazard = evaluateHazardResilience(w, civ);
    expect(hazard.epidemicRiskPct).toBe(0);

    // CitySystems Municipal Sector Ledger & EconomyBreakdown fields + weightedOutputMult
    paintRoadLine(w, 55, 60, 72, 60, civ.id);
    stampCompleted(w, 56, 57, 'regional_airport', civ.id, 3, 2, 0);
    stampCompleted(w, 62, 58, 'grand_hotel', civ.id, 2, 2, 0);
    stampCompleted(w, 66, 58, 'museum', civ.id, 2, 2, 0);
    stampCompleted(w, 70, 59, 'market', civ.id, 1, 1);

    const sysMap = evaluateCitySystems(w);
    const sys = sysMap.get(civ.id)!;
    const tourRow = sys.sectors.find((r) => r.sector.includes('Tourism & Hospitality'));
    expect(tourRow).toBeDefined();
    expect(tourRow!.structures).toBeGreaterThanOrEqual(3);

    const econBase = computeEconomyBreakdown(w, civ, sys);
    expect(typeof econBase.tourismGrossGoldPerTick).toBe('number');
    expect(typeof econBase.tourismUpkeepGoldPerTick).toBe('number');
    expect(typeof econBase.tourismNetGoldPerTick).toBe('number');
    expect(econBase.tourismUpkeepGoldPerTick).toBeGreaterThan(0);

    // Boosting businessEcosystem.weightedOutputMult increases goldPerTick
    if (civ.businessEcosystem) {
      civ.businessEcosystem = { ...civ.businessEcosystem, weightedOutputMult: 1.0 };
      const econ10 = computeEconomyBreakdown(w, civ, sys);
      civ.businessEcosystem = { ...civ.businessEcosystem, weightedOutputMult: 1.35 };
      const econ135 = computeEconomyBreakdown(w, civ, sys);
      expect(econ135.goldPerTick).toBeGreaterThan(econ10.goldPerTick);
    }

    // Organic Grand Hotel zoning in tourism_leisure commercial district & AI site finding
    w.districts.push({
      id: 1,
      civId: civ.id,
      name: 'Riviera',
      color: '#f59e0b',
      specialization: 'tourism_leisure',
      policies: createDefaultDistrictPolicies(),
    });
    const zTile = w.tiles[61][62];
    zTile.ownerCivId = civ.id;
    zTile.districtId = 1;
    zTile.zone = 'commercial';
    zTile.zoneDensity = 3;
    let sawGrandHotel = false;
    for (let k = 0; k < 40; k++) {
      const picked = pickArchetypeForZone(w, zTile, 'commercial', 3, undefined, undefined, () => k / 40);
      if (picked === 'grand_hotel') {
        sawGrandHotel = true;
        break;
      }
    }
    expect(sawGrandHotel).toBe(true);

    // AI site finding works for regional_airport and grand_hotel
    expect(findBuildSiteForCiv(w, civ, 'regional_airport')).not.toBeNull();
    expect(findBuildSiteForCiv(w, civ, 'grand_hotel')).not.toBeNull();
  });
});
