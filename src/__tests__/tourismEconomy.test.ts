import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateBusinessEcosystem } from '../sim/businessEcosystem.ts';
import {
  MACRO_CYCLE_DEFS,
  buildMacroCycleState,
  cloneMacroCycle,
  stepMacroEconomyTick,
} from '../sim/macroFinance.ts';
import { getSeasonalTourismModifiers } from '../sim/seasons.ts';
import {
  collectThemeParkLots,
  evaluateThemeParkSynergy,
  getAttractionSeasonalMult,
  getThemeParkSeasonalMult,
} from '../sim/themeParkSynergy.ts';
import {
  autoCurateArtifactsInWorld,
  cloneTourismReport,
  collectCuratableLandmarkTiles,
  createDefaultTourismEconomyBreakdown,
  createDefaultTourismReport,
  evaluateCivTourism,
  getTourismInfrastructureUpkeep,
  isCuratableMuseumOrCathedral,
  isSightseeingStructure,
  recomputeCurationState,
  slotArtifactInWorld,
  stampCurationLandValuePass,
} from '../sim/tourism.ts';
import { STRUCTURE_DEFS, getFixedMultiTileDims } from '../sim/constants.ts';
import {
  BorderEdgeConnection,
  EraId,
  MAP_SIZE,
  StructureType,
  Tile,
  TransitLine,
  WorldContext,
} from '../types.ts';

function makeFlatWorld(era: EraId = 3): { world: WorldState; ctx: WorldContext; civId: number } {
  const world = new WorldState('living_pantheon', 7373);
  world.infiniteMana = true;
  world.autoCycleDay = false;
  world.dayTime = 0.45;
  world.season = 'Spring';
  world.macroCycle = buildMacroCycleState('balanced_growth', 'maritime_boom');

  for (const c of world.civs) {
    c.autoBuild = false;
    if (c.id !== world.chosenCivId) c.isAlive = false;
  }

  const civ = world.getChosenCiv();
  civ.isAlive = true;
  civ.era = era;
  civ.residents = 160;
  civ.population = 160;
  civ.archaeology = undefined;
  civ.tourism = undefined;
  civ.tourismTileMetrics = undefined;
  civ.themeParkSynergy = undefined;
  civ.neighborhoodReport = undefined;
  civ.activeDeals = [];

  for (let y = 0; y < MAP_SIZE; y++) {
    const row = world.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.ownerCivId = null;
      t.structure = 'none';
      t.zone = 'none';
      t.level = 1;
      t.buildProgress = 100;
      t.powered = true;
      t.watered = true;
      t.roadConnected = true;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.districtId = null;
      t.blockaded = false;
      t.hasTourBusStop = undefined;
      t.manualStopKind = undefined;
      t.roadStyle = undefined;
      t.elevatedDeck = undefined;
      t.vacantSince = undefined;
      t.stockout = false;
    }
  }

  world.units = [];
  world.transitLines = [];
  world.tradeRoutes = [];
  world.districts = [];

  return { world, ctx: world as unknown as WorldContext, civId: civ.id };
}

function placeStruct(
  world: WorldState,
  civId: number,
  ox: number,
  oy: number,
  st: StructureType,
  opts?: {
    level?: 1 | 2 | 3;
    powered?: boolean;
    roadConnected?: boolean;
    buildProgress?: number;
    districtId?: number | null;
    blockaded?: boolean;
    terrain?: Tile['terrain'];
  }
): Tile {
  const fixed = getFixedMultiTileDims(st);
  const is2x2 = st === 'stadium' || st === 'opera_house' || st === 'botanical_dome';
  const w = fixed ? fixed.w : is2x2 ? 2 : 1;
  const h = fixed ? fixed.h : is2x2 ? 2 : 1;
  const def = STRUCTURE_DEFS[st];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const t = world.tiles[oy + dy][ox + dx];
      t.ownerCivId = civId;
      t.structure = st;
      t.structureEra = 3;
      t.level = opts?.level ?? 1;
      t.maxHp = def.maxHp;
      t.hp = def.maxHp;
      t.buildProgress = opts?.buildProgress ?? 100;
      t.powered = opts?.powered ?? true;
      t.watered = true;
      t.roadConnected = opts?.roadConnected ?? true;
      t.blockaded = opts?.blockaded ?? false;
      if (opts?.terrain) t.terrain = opts.terrain;
      if (opts?.districtId !== undefined) t.districtId = opts.districtId;
      if (w > 1 || h > 1) {
        t.multiTileOrigin = { x: ox, y: oy };
        t.multiTileSize = { w, h };
      } else {
        t.multiTileOrigin = null;
        t.multiTileSize = null;
      }
    }
  }
  return world.tiles[oy][ox];
}

function collectOwned(world: WorldState, civId: number): Tile[] {
  const out: Tile[] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      if (t.ownerCivId === civId) out.push(t);
    }
  }
  return out;
}

describe('Tourism Economy & Sightseeing Sim Engine', () => {
  it('returns exact seasonal tourism modifiers for all seasons (TitleCase, lowercase & default)', () => {
    expect(getSeasonalTourismModifiers('Summer')).toEqual({
      beachAndWaterParkMult: 1.28,
      cruiseMult: 1.24,
      parksMult: 1.12,
      cultureMult: 1.0,
      nightlifeMult: 1.08,
      overallMult: 1.14,
    });
    expect(getSeasonalTourismModifiers('summer')).toEqual(getSeasonalTourismModifiers('Summer'));
    expect(getSeasonalTourismModifiers('Spring')).toEqual({
      beachAndWaterParkMult: 1.05,
      cruiseMult: 1.08,
      parksMult: 1.18,
      cultureMult: 1.05,
      nightlifeMult: 1.0,
      overallMult: 1.05,
    });
    expect(getSeasonalTourismModifiers('Autumn')).toEqual({
      beachAndWaterParkMult: 0.9,
      cruiseMult: 1.0,
      parksMult: 1.06,
      cultureMult: 1.16,
      nightlifeMult: 1.05,
      overallMult: 1.04,
    });
    expect(getSeasonalTourismModifiers('Winter')).toEqual({
      beachAndWaterParkMult: 0.78,
      cruiseMult: 0.9,
      parksMult: 0.88,
      cultureMult: 1.1,
      nightlifeMult: 1.18,
      overallMult: 0.96,
    });
    expect(getSeasonalTourismModifiers(undefined)).toEqual({
      beachAndWaterParkMult: 1.0,
      cruiseMult: 1.0,
      parksMult: 1.0,
      cultureMult: 1.0,
      nightlifeMult: 1.0,
      overallMult: 1.0,
    });
  });

  it('populates tourismGoldMult across all MacroCycleState phases, clones, and shifts', () => {
    expect(MACRO_CYCLE_DEFS.maritime_boom.tourismGoldMult).toBe(1.18);
    expect(MACRO_CYCLE_DEFS.balanced_growth.tourismGoldMult).toBe(1.05);
    expect(MACRO_CYCLE_DEFS.tech_renaissance.tourismGoldMult).toBe(1.1);
    expect(MACRO_CYCLE_DEFS.harvest_bounty.tourismGoldMult).toBe(1.04);
    expect(MACRO_CYCLE_DEFS.materials_shortage.tourismGoldMult).toBe(0.94);
    expect(MACRO_CYCLE_DEFS.credit_crunch.tourismGoldMult).toBe(0.86);

    const state = buildMacroCycleState('maritime_boom', 'credit_crunch', 1);
    expect(state.tourismGoldMult).toBe(1.18);
    expect(cloneMacroCycle(state)?.tourismGoldMult).toBe(1.18);

    const { ctx } = makeFlatWorld();
    ctx.macroCycle = state;
    stepMacroEconomyTick(ctx);
    expect(ctx.macroCycle.current).toBe('credit_crunch');
    expect(ctx.macroCycle.tourismGoldMult).toBe(0.86);
  });

  it('evaluates all 6 gateways, airport & cruise arrivals, anti-double-counting air routes, and spendQualityMult', () => {
    const { world, ctx, civId } = makeFlatWorld();
    const civ = world.getChosenCiv();

    // Water channel for ferry & cruise terminals
    for (let x = 20; x <= 40; x++) {
      world.tiles[29][x].elevation = 0;
      world.tiles[29][x].terrain = 'water';
      world.tiles[29][x].ownerCivId = civId;
    }

    placeStruct(world, civId, 24, 30, 'ferry_terminal');
    placeStruct(world, civId, 28, 30, 'cruise_terminal');
    placeStruct(world, civId, 34, 30, 'grand_central');
    placeStruct(world, civId, 38, 30, 'airdock');
    placeStruct(world, civId, 42, 30, 'regional_airport');
    placeStruct(world, civId, 48, 30, 'international_airport');
    placeStruct(world, civId, 22, 34, 'museum');
    placeStruct(world, civId, 26, 34, 'beach_resort', { terrain: 'sand' });

    for (let x = 20; x <= 26; x++) {
      const r = placeStruct(world, civId, x, 38, 'road');
      r.roadStyle = 'highway';
    }

    world.tradeRoutes = [
      {
        id: 'air-1',
        fromCivId: civId,
        toCivId: civId + 1,
        mode: 'air',
        active: true,
        goldPerTick: 12,
        from: { x: 48, y: 30 },
        to: { x: 100, y: 30 },
      } as never,
    ];

    const borders: BorderEdgeConnection[] = [
      { civId, kind: 'sea', edge: 'north', x: 28, y: 0 } as never,
    ];

    const rep = evaluateCivTourism(ctx, civ, {
      ownedTiles: collectOwned(world, civId),
      borderConnections: borders,
      transitLines: [],
      ferryLinesCount: 0,
      avgCrime: 0,
      activeCruiseShips: 2,
    });

    expect(rep.arrivalsByGateway.ferry).toBeGreaterThan(0);
    expect(rep.arrivalsByGateway.cruise).toBeGreaterThan(0);
    expect(rep.arrivalsByGateway.grandCentral).toBeGreaterThan(0);
    expect(rep.arrivalsByGateway.highway).toBeGreaterThan(0);
    expect(rep.arrivalsByGateway.airdock).toBeGreaterThan(0);
    expect(rep.arrivalsByGateway.airport).toBeGreaterThan(0);
    expect(rep.visitorsTotal).toBe(
      rep.arrivalsByGateway.ferry +
        (rep.arrivalsByGateway.cruise ?? 0) +
        rep.arrivalsByGateway.grandCentral +
        rep.arrivalsByGateway.highway +
        rep.arrivalsByGateway.airdock +
        (rep.arrivalsByGateway.airport ?? 0)
    );
    expect(rep.economy?.activeAirports).toBe(2);
    expect(rep.economy?.activeCruiseShips).toBe(2);

    // Anti-double-count: removing the air trade route drops airport arrivals, NOT airdock arrivals
    const airportWithRoute = rep.arrivalsByGateway.airport!;
    const airdockWithRoute = rep.arrivalsByGateway.airdock;
    world.tradeRoutes = [];
    const repNoAirRoute = evaluateCivTourism(ctx, civ, {
      ownedTiles: collectOwned(world, civId),
      borderConnections: borders,
      transitLines: [],
      ferryLinesCount: 0,
      avgCrime: 0,
      activeCruiseShips: 2,
    });
    expect(repNoAirRoute.arrivalsByGateway.airport!).toBeLessThan(airportWithRoute);
    expect(repNoAirRoute.arrivalsByGateway.airdock).toBe(airdockWithRoute);

    // Spend quality ordering: International Airport (1.55) > Cruise (1.40) > Regional Airport (1.25) > Highway (1.00)
    const spendFor = (setup: (w: WorldState, cid: number) => void) => {
      const env = makeFlatWorld();
      setup(env.world, env.civId);
      return evaluateCivTourism(env.ctx, env.world.getChosenCiv(), {
        ownedTiles: collectOwned(env.world, env.civId),
        borderConnections: [],
        transitLines: [],
        ferryLinesCount: 0,
        avgCrime: 0,
      }).economy!.spendQualityMult;
    };
    const qIntl = spendFor((w, id) => placeStruct(w, id, 40, 40, 'international_airport'));
    const qCruise = spendFor((w, id) => placeStruct(w, id, 40, 40, 'cruise_terminal'));
    const qRegional = spendFor((w, id) => placeStruct(w, id, 40, 40, 'regional_airport'));
    const qHighway = spendFor((w, id) => {
      const r = placeStruct(w, id, 40, 40, 'road');
      r.roadStyle = 'highway';
    });
    expect(qIntl).toBe(1.55);
    expect(qCruise).toBe(1.4);
    expect(qRegional).toBe(1.25);
    expect(qHighway).toBe(1.0);
  });

  it('lifts transitReachMult, visitors, sightseeing, retail & tourBusFareGold with Tour Bus loops and marks tourBusServed', () => {
    const { world, ctx, civId } = makeFlatWorld();
    const civ = world.getChosenCiv();

    const airport = placeStruct(world, civId, 30, 30, 'regional_airport');
    const museum = placeStruct(world, civId, 42, 30, 'art_museum');
    const shop = placeStruct(world, civId, 44, 30, 'boutique_arcade');
    const hub = placeStruct(world, civId, 35, 30, 'tour_bus_depot');

    const base = evaluateCivTourism(ctx, civ, {
      ownedTiles: collectOwned(world, civId),
      borderConnections: [],
      transitLines: [],
      ferryLinesCount: 0,
      avgCrime: 0,
    });
    expect(base.economy!.transitReachMult).toBeGreaterThanOrEqual(0.9);
    expect(base.economy!.tourBusFareGold).toBe(0);
    expect(civ.tourismTileMetrics!.get(museum.y * MAP_SIZE + museum.x)?.tourBusServed).toBe(false);

    // Add Tour Bus stop + active 'tour_bus' loop connecting airport -> museum -> shop
    world.tiles[31][31].ownerCivId = civId;
    world.tiles[31][31].hasTourBusStop = true;
    world.tiles[31][43].ownerCivId = civId;
    world.tiles[31][43].hasTourBusStop = true;

    const tourBusLine: TransitLine = {
      id: 'tb-1',
      civId,
      mode: 'tour_bus',
      from: { x: 31, y: 31 },
      to: { x: 43, y: 31 },
      stops: [{ x: 35, y: 31 }, { x: 43, y: 31 }],
      riders: 45,
      fareRevenue: 6.5,
      operatingCost: 2.2,
    };

    const withTourBus = evaluateCivTourism(ctx, civ, {
      ownedTiles: collectOwned(world, civId),
      borderConnections: [],
      transitLines: [tourBusLine],
      ferryLinesCount: 0,
      avgCrime: 0,
    });

    expect(withTourBus.economy!.transitReachMult).toBeGreaterThan(base.economy!.transitReachMult);
    expect(withTourBus.economy!.transitReachMult).toBeLessThanOrEqual(1.5);
    expect(withTourBus.visitorsTotal).toBeGreaterThan(base.visitorsTotal);
    expect(withTourBus.economy!.sightseeingGold).toBeGreaterThan(base.economy!.sightseeingGold);
    expect(withTourBus.economy!.retailTourismGold).toBeGreaterThan(base.economy!.retailTourismGold);
    expect(withTourBus.economy!.tourBusFareGold).toBeGreaterThan(6.5);
    expect(withTourBus.economy!.activeTourBusLines).toBe(1);

    // Verify per-tile metrics roles and tourBusServed flag
    expect(civ.tourismTileMetrics!.get(airport.y * MAP_SIZE + airport.x)?.role).toBe('gateway');
    expect(civ.tourismTileMetrics!.get(hub.y * MAP_SIZE + hub.x)?.role).toBe('tour_hub');
    expect(civ.tourismTileMetrics!.get(museum.y * MAP_SIZE + museum.x)?.role).toBe('sightseeing');
    expect(civ.tourismTileMetrics!.get(museum.y * MAP_SIZE + museum.x)?.tourBusServed).toBe(true);
    expect(civ.tourismTileMetrics!.get(shop.y * MAP_SIZE + shop.x)?.role).toBe('retail');
    expect(civ.tourismTileMetrics!.get(shop.y * MAP_SIZE + shop.x)?.tourBusServed).toBe(true);
  });

  it('tracks Grand Hotel lodging capacity, occupancy, overnight stays, and overnight nightlife boost', () => {
    const { world, ctx, civId } = makeFlatWorld();
    const civ = world.getChosenCiv();
    world.dayTime = 0.92; // Nightlife active

    placeStruct(world, civId, 30, 30, 'international_airport');
    placeStruct(world, civId, 38, 30, 'jazz_club');
    placeStruct(world, civId, 40, 30, 'nightclub');
    placeStruct(world, civId, 43, 30, 'art_museum');

    const noHotel = evaluateCivTourism(ctx, civ, {
      ownedTiles: collectOwned(world, civId),
      borderConnections: [],
      transitLines: [],
      ferryLinesCount: 0,
      avgCrime: 0,
    });
    expect(noHotel.economy!.lodgingCapacity).toBe(0);
    expect(noHotel.economy!.overnightVisitors).toBe(0);
    expect(noHotel.economy!.lodgingGold).toBe(0);
    expect(noHotel.economy!.hotelOccupancyPct).toBe(0);

    const hotel = placeStruct(world, civId, 36, 30, 'grand_hotel', { level: 2 });
    const withHotel = evaluateCivTourism(ctx, civ, {
      ownedTiles: collectOwned(world, civId),
      borderConnections: [],
      transitLines: [],
      ferryLinesCount: 0,
      avgCrime: 0,
    });

    expect(withHotel.economy!.lodgingCapacity).toBe(90); // 45 * level 2
    expect(withHotel.economy!.overnightVisitors).toBeGreaterThan(0);
    expect(withHotel.economy!.overnightVisitors + withHotel.economy!.dayTripVisitors).toBe(
      withHotel.visitorsTotal
    );
    expect(withHotel.economy!.hotelOccupancyPct).toBeGreaterThan(0);
    expect(withHotel.economy!.hotelOccupancyPct).toBeLessThanOrEqual(100);
    expect(withHotel.economy!.lodgingGold).toBeGreaterThan(0);
    expect(withHotel.nightlifeGold).toBeGreaterThan(noHotel.nightlifeGold);

    const hotelMetric = civ.tourismTileMetrics!.get(hotel.y * MAP_SIZE + hotel.x);
    expect(hotelMetric?.role).toBe('lodging');
    expect(hotelMetric?.visitors).toBeGreaterThan(0);
    expect(hotelMetric?.goldPerTick).toBeGreaterThan(0);
  });

  it('supports artifact curation across all 3 museum types (museum, art_museum, natural_history_museum) + cathedral and rewards 4-category sightseeing diversity', () => {
    expect(isCuratableMuseumOrCathedral('museum')).toBe(true);
    expect(isCuratableMuseumOrCathedral('art_museum')).toBe(true);
    expect(isCuratableMuseumOrCathedral('natural_history_museum')).toBe(true);
    expect(isCuratableMuseumOrCathedral('cathedral')).toBe(true);
    expect(isCuratableMuseumOrCathedral('opera_house')).toBe(false);

    expect(isSightseeingStructure('art_museum')).toBe(true);
    expect(isSightseeingStructure('natural_history_museum')).toBe(true);
    expect(isSightseeingStructure('arena')).toBe(true);
    expect(isSightseeingStructure('botanical_dome')).toBe(true);
    expect(isSightseeingStructure('lighthouse')).toBe(true);
    expect(isSightseeingStructure('grand_hotel')).toBe(false);

    const { world, ctx, civId } = makeFlatWorld();
    const civ = world.getChosenCiv();

    placeStruct(world, civId, 30, 30, 'art_museum');
    placeStruct(world, civId, 34, 30, 'natural_history_museum');
    placeStruct(world, civId, 38, 30, 'cathedral');

    const curatables = collectCuratableLandmarkTiles(world.tiles);
    expect(curatables.some((t) => t.structure === 'art_museum')).toBe(true);
    expect(curatables.some((t) => t.structure === 'natural_history_museum')).toBe(true);

    civ.archaeology = {
      artifacts: [
        { id: 'a1', name: 'Solar Disc', theme: 'ancient_solar', source: 'ruins', discoveredTick: 1 },
        { id: 'a2', name: 'Solar Astrolabe', theme: 'ancient_solar', source: 'ruins', discoveredTick: 2 },
        { id: 'a3', name: 'Astral Tablet', theme: 'arcane_astral', source: 'tunnel', discoveredTick: 3 },
        { id: 'a4', name: 'Obsidian Lens', theme: 'arcane_astral', source: 'tunnel', discoveredTick: 4 },
      ],
      slots: [],
      activeSetCount: 0,
      totalTourismBonus: 0,
      totalLoreBonus: 0,
      totalFaithBonus: 0,
    };

    expect(slotArtifactInWorld(ctx, civId, 'a1', 30, 30)).toBe(true);
    expect(slotArtifactInWorld(ctx, civId, 'a2', 30, 30)).toBe(true);
    expect(slotArtifactInWorld(ctx, civId, 'a3', 34, 30)).toBe(true);
    expect(autoCurateArtifactsInWorld(ctx, civId)).toBe(1);

    const arch = recomputeCurationState(ctx, civ);
    const artSlot = arch.slots.find((s) => s.structure === 'art_museum')!;
    const nhSlot = arch.slots.find((s) => s.structure === 'natural_history_museum')!;
    expect(artSlot.setBonusActive).toBe(true);
    expect(artSlot.loreBonus).toBeGreaterThan(0);
    expect(nhSlot.setBonusActive).toBe(true);
    expect(nhSlot.loreBonus).toBeGreaterThan(0);

    const lvGrid = new Float32Array(MAP_SIZE * MAP_SIZE);
    stampCurationLandValuePass(ctx, collectOwned(world, civId), lvGrid);
    expect(lvGrid[30 * MAP_SIZE + 30]).toBeGreaterThan(0);
    expect(lvGrid[30 * MAP_SIZE + 34]).toBeGreaterThan(0);

    // 4-category sightseeing diversity lift (Museums, Performing Arts/Sports, Nature/Dome, Monuments/Towers)
    placeStruct(world, civId, 50, 30, 'regional_airport');
    const oneCat = evaluateCivTourism(ctx, civ, {
      ownedTiles: collectOwned(world, civId),
      borderConnections: [],
      transitLines: [],
      ferryLinesCount: 0,
      avgCrime: 0,
    });
    placeStruct(world, civId, 42, 30, 'arena');
    placeStruct(world, civId, 46, 30, 'botanical_dome');
    placeStruct(world, civId, 49, 30, 'lighthouse');
    const fourCat = evaluateCivTourism(ctx, civ, {
      ownedTiles: collectOwned(world, civId),
      borderConnections: [],
      transitLines: [],
      ferryLinesCount: 0,
      avgCrime: 0,
    });
    expect(fourCat.culturalAppealScore).toBeGreaterThan(oneCat.culturalAppealScore);
    expect(fourCat.economy!.sightseeingGold).toBeGreaterThan(oneCat.economy!.sightseeingGold);
  });

  it('applies Summer water park & cruise boosts and Winter nightlife boost cleanly', () => {
    const { world, ctx, civId } = makeFlatWorld();
    const civ = world.getChosenCiv();
    world.dayTime = 0.92;

    for (let x = 20; x <= 32; x++) {
      world.tiles[29][x].elevation = 0;
      world.tiles[29][x].terrain = 'water';
      world.tiles[29][x].ownerCivId = civId;
    }
    placeStruct(world, civId, 24, 30, 'cruise_terminal');
    placeStruct(world, civId, 30, 30, 'water_park');
    placeStruct(world, civId, 35, 30, 'theme_park_gate');
    placeStruct(world, civId, 39, 30, 'beach_resort', { terrain: 'sand' });
    placeStruct(world, civId, 44, 30, 'neon_casino');
    placeStruct(world, civId, 48, 30, 'grand_hotel');

    const tpLots = collectThemeParkLots(world.tiles, civId);
    expect(getAttractionSeasonalMult('water_park', 'Summer')).toBe(1.28);
    expect(getAttractionSeasonalMult('beach_resort', 'Winter')).toBe(0.78);
    expect(getThemeParkSeasonalMult(tpLots, 'Summer')).toBeGreaterThan(
      getThemeParkSeasonalMult(tpLots, 'Winter')
    );
    const tpSummer = evaluateThemeParkSynergy(tpLots, undefined, 'Summer');
    const tpWinter = evaluateThemeParkSynergy(tpLots, undefined, 'Winter');
    expect(tpSummer.summary.tourismGoldBonus).toBeGreaterThan(tpWinter.summary.tourismGoldBonus);

    world.season = 'Summer';
    const summerRep = evaluateCivTourism(ctx, civ, {
      ownedTiles: collectOwned(world, civId),
      borderConnections: [],
      transitLines: [],
      ferryLinesCount: 0,
      avgCrime: 0,
      activeCruiseShips: 1,
    });

    world.season = 'Winter';
    const winterRep = evaluateCivTourism(ctx, civ, {
      ownedTiles: collectOwned(world, civId),
      borderConnections: [],
      transitLines: [],
      ferryLinesCount: 0,
      avgCrime: 0,
      activeCruiseShips: 1,
    });

    expect(summerRep.arrivalsByGateway.cruise!).toBeGreaterThan(winterRep.arrivalsByGateway.cruise!);
    expect(summerRep.economy!.themeParkGold).toBeGreaterThan(winterRep.economy!.themeParkGold);
    expect(summerRep.economy!.seasonalMult).toBe(1.14);
    expect(winterRep.economy!.seasonalMult).toBe(0.96);

    // Nightlife-focused city without seasonal cruise drop sees Winter nightlife boost over Spring
    const nl = makeFlatWorld();
    nl.world.dayTime = 0.92;
    placeStruct(nl.world, nl.civId, 30, 30, 'regional_airport');
    placeStruct(nl.world, nl.civId, 35, 30, 'grand_hotel');
    placeStruct(nl.world, nl.civId, 38, 30, 'jazz_club');
    placeStruct(nl.world, nl.civId, 40, 30, 'nightclub');
    nl.world.season = 'Spring';
    const springNl = evaluateCivTourism(nl.ctx, nl.world.getChosenCiv(), {
      ownedTiles: collectOwned(nl.world, nl.civId),
      borderConnections: [],
      transitLines: [],
      ferryLinesCount: 0,
      avgCrime: 0,
    });
    nl.world.season = 'Winter';
    const winterNl = evaluateCivTourism(nl.ctx, nl.world.getChosenCiv(), {
      ownedTiles: collectOwned(nl.world, nl.civId),
      borderConnections: [],
      transitLines: [],
      ferryLinesCount: 0,
      avgCrime: 0,
    });
    expect(winterNl.nightlifeGold).toBeGreaterThan(springNl.nightlifeGold);
  });

  it('connects businessEcosystem tourism magnets & weightedOutputMult directly into retailTourismGold', () => {
    const { world, ctx, civId } = makeFlatWorld();
    const civ = world.getChosenCiv();

    // Empty city -> weightedOutputMult === 1.0
    const emptyEco = evaluateBusinessEcosystem(world.tiles, civ);
    expect(emptyEco.report.weightedOutputMult).toBe(1.0);

    for (let x = 28; x <= 44; x++) placeStruct(world, civId, x, 31, 'road');
    placeStruct(world, civId, 30, 30, 'grand_hotel');
    placeStruct(world, civId, 38, 30, 'regional_airport');
    const bistro = placeStruct(world, civId, 32, 30, 'bistro');
    const boutique = placeStruct(world, civId, 33, 30, 'boutique_arcade');
    const market = placeStruct(world, civId, 34, 30, 'market');
    placeStruct(world, civId, 28, 30, 'farm');
    placeStruct(world, civId, 29, 30, 'textile_plant');

    const eco = evaluateBusinessEcosystem(world.tiles, civ);
    expect(eco.report.weightedOutputMult).toBeGreaterThan(1.0);
    expect(eco.report.weightedOutputMult).toBeLessThanOrEqual(1.45);
    expect(eco.tileBonuses.get(bistro)?.note).toContain('Parks/Attractions');
    expect(eco.tileBonuses.get(boutique)?.note).toContain('Tourist Stroll');
    expect(eco.tileBonuses.get(market)?.note).toContain('Tourist Stroll');

    const owned = collectOwned(world, civId);
    const repPlain = evaluateCivTourism(ctx, civ, {
      ownedTiles: owned,
      borderConnections: [],
      transitLines: [],
      ferryLinesCount: 0,
      avgCrime: 0,
    });
    const repEco = evaluateCivTourism(ctx, civ, {
      ownedTiles: owned,
      borderConnections: [],
      transitLines: [],
      ferryLinesCount: 0,
      avgCrime: 0,
      tileBonuses: eco.tileBonuses,
    });
    expect(repEco.economy!.retailTourismGold).toBeGreaterThan(repPlain.economy!.retailTourismGold);
    expect(repEco.economy!.retailBoostPct).toBeGreaterThan(0);
  });

  it('computes exact itemized Tourism P&L, infrastructure upkeep, macro scaling, and default/clone round-trips', () => {
    expect(getTourismInfrastructureUpkeep('regional_airport')).toBe(3.5);
    expect(getTourismInfrastructureUpkeep('international_airport')).toBe(8.0);
    expect(getTourismInfrastructureUpkeep('cruise_terminal')).toBe(4.5);
    expect(getTourismInfrastructureUpkeep('tour_bus_depot')).toBe(1.8);
    expect(getTourismInfrastructureUpkeep('grand_hotel')).toBe(0.8);
    expect(getTourismInfrastructureUpkeep('museum')).toBe(0);

    const { world, ctx, civId } = makeFlatWorld();
    const civ = world.getChosenCiv();

    placeStruct(world, civId, 30, 30, 'regional_airport'); // 3.5
    placeStruct(world, civId, 35, 30, 'tour_bus_depot'); // 1.8
    placeStruct(world, civId, 38, 30, 'grand_hotel'); // 0.8
    placeStruct(world, civId, 41, 30, 'museum');
    placeStruct(world, civId, 44, 30, 'bistro');

    const tourBus: TransitLine = {
      id: 'tb-upkeep',
      civId,
      mode: 'tour_bus',
      from: { x: 31, y: 31 },
      to: { x: 42, y: 31 },
      riders: 20,
      fareRevenue: 3.0,
      operatingCost: 1.4,
    };

    ctx.macroCycle = buildMacroCycleState('maritime_boom', 'balanced_growth');
    const boomRep = evaluateCivTourism(ctx, civ, {
      ownedTiles: collectOwned(world, civId),
      borderConnections: [],
      transitLines: [tourBus],
      ferryLinesCount: 0,
      avgCrime: 0,
    });
    const econ = boomRep.economy!;
    expect(econ.infrastructureUpkeepGold).toBeCloseTo(3.5 + 1.8 + 0.8 + 1.4, 2);
    expect(econ.grossTourismGold).toBe(boomRep.totalTourismGold);
    expect(econ.netTourismGold).toBeCloseTo(econ.grossTourismGold - econ.infrastructureUpkeepGold, 2);

    ctx.macroCycle = buildMacroCycleState('credit_crunch', 'balanced_growth');
    const crunchRep = evaluateCivTourism(ctx, civ, {
      ownedTiles: collectOwned(world, civId),
      borderConnections: [],
      transitLines: [tourBus],
      ferryLinesCount: 0,
      avgCrime: 0,
    });
    expect(boomRep.totalTourismGold).toBeGreaterThan(crunchRep.totalTourismGold);

    // Defaults & cloning preserve all new fields cleanly
    const defEcon = createDefaultTourismEconomyBreakdown();
    expect(defEcon.transitReachMult).toBe(1);
    expect(defEcon.spendQualityMult).toBe(1);
    const defRep = createDefaultTourismReport();
    expect(defRep.economy).toEqual(defEcon);
    const cloned = cloneTourismReport(boomRep);
    expect(cloned).toEqual(boomRep);
    expect(cloned?.economy).not.toBe(boomRep.economy);
    expect(cloned?.arrivalsByGateway.airport).toBe(boomRep.arrivalsByGateway.airport);
  });
});
