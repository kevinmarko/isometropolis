import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { getSeasonalTourismWave } from '../sim/seasons.ts';
import { evaluateCivTourism } from '../sim/tourism.ts';
import { evaluateAerialTransitNetwork } from '../sim/aerialTransit.ts';
import { computeSeasonalLineRidershipLift, evaluateTransitLineEconomics } from '../sim/transitEconomics.ts';
import { recommendAerialCabinCount, stepSeasonalTransitAutoBalance } from '../sim/transitAutoBalance.ts';
import type { AerialTransitLine, Season, Tile, TransitLine } from '../types.ts';

function seedOwned(world: WorldState, civId: number, x0: number, y0: number, x1: number, y1: number): Tile[] {
  const out: Tile[] = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = world.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civId;
      t.structure = 'none';
      t.buildProgress = 100;
      t.powered = true;
      t.watered = true;
      t.roadConnected = true;
      out.push(t);
    }
  }
  return out;
}

describe('seasonal tourism & demand waves', () => {
  it('defines distinct peak sectors for each season', () => {
    expect(getSeasonalTourismWave('Summer').peakSector).toBe('beach');
    expect(getSeasonalTourismWave('Summer').beachBoardwalkMult).toBeGreaterThan(1.3);
    expect(getSeasonalTourismWave('Winter').peakSector).toBe('alpine');
    expect(getSeasonalTourismWave('Winter').skiAlpineMult).toBeGreaterThan(1.5);
    expect(getSeasonalTourismWave('Autumn').peakSector).toBe('nature');
    expect(getSeasonalTourismWave('Autumn').natureReserveMult).toBeGreaterThan(1.3);
    expect(getSeasonalTourismWave('Spring').peakSector).toBe('gardens');
  });

  it('swings hotel occupancy and arrivalsByGateway sums cleanly across all 4 seasons', () => {
    const world = new WorldState('archipelago_realms', 31);
    const civ = world.getChosenCiv();
    civ.era = 3;
    const owned = seedOwned(world, civ.id, 40, 40, 62, 62);
    world.tiles[45][45].structure = 'grand_hotel';
    world.tiles[45][45].level = 3;
    world.tiles[47][47].structure = 'regional_airport';
    world.tiles[49][49].structure = 'ski_resort';
    world.tiles[49][49].elevation = 2;
    civ.natureReserve = { complexes: 1, bestTier: 2, arrivalWeight: 60, wellbeing: 4 };

    const bySeason = {} as Record<Season, ReturnType<typeof evaluateCivTourism>>;
    for (const season of ['Spring', 'Summer', 'Autumn', 'Winter'] as const) {
      world.season = season;
      const rep = evaluateCivTourism(world, civ, {
        ownedTiles: owned,
        borderConnections: [],
        transitLines: [],
        ferryLinesCount: 0,
        avgCrime: 0,
      });
      bySeason[season] = rep;
      const gw = rep.arrivalsByGateway;
      const sum =
        gw.ferry + gw.grandCentral + gw.highway + gw.airdock + (gw.airport ?? 0) + (gw.cruise ?? 0) + (gw.nature ?? 0);
      expect(sum).toBe(rep.visitorsTotal);
      expect(rep.seasonalWave?.season).toBe(season);
    }

    // Nature arrivals peak in Autumn, ski overnight demand peaks in Winter.
    expect(bySeason.Autumn.arrivalsByGateway.nature ?? 0).toBeGreaterThan(bySeason.Winter.arrivalsByGateway.nature ?? 0);
    expect(bySeason.Winter.seasonalWave!.seasonalOvernightDelta).toBeGreaterThan(
      bySeason.Summer.seasonalWave!.seasonalOvernightDelta
    );
  });

  it('surges beach/boardwalk tourism in Summer and aerial alpine gondolas in Winter', () => {
    const world = new WorldState('archipelago_realms', 37);
    const civ = world.getChosenCiv();
    civ.era = 3;
    seedOwned(world, civ.id, 40, 40, 62, 62);
    const stA = world.tiles[50][44];
    const stB = world.tiles[50][52];
    stA.structure = 'gondola_station';
    stB.structure = 'gondola_station';
    stB.elevation = 3;
    world.tiles[51][52].structure = 'ski_resort';
    world.tiles[51][52].elevation = 3;

    const line: AerialTransitLine = {
      id: 'aerial-test-1',
      ownerCivId: civ.id,
      kind: 'gondola',
      name: 'Alpine Express',
      from: { x: 44, y: 50 },
      to: { x: 52, y: 50 },
      pylons: [],
      cabins: 4,
    };
    world.aerialLines = [line];

    world.season = 'Winter';
    evaluateAerialTransitNetwork(world);
    const winterTourists = line.dailyTourists ?? 0;
    const winterMult = line.seasonalDemandMult ?? 1;

    world.season = 'Summer';
    evaluateAerialTransitNetwork(world);
    const summerTourists = line.dailyTourists ?? 0;
    expect(winterMult).toBeGreaterThan(1.4);
    expect(winterTourists).toBeGreaterThan(summerTourists);

    // Recommend adding cabins when overcrowded, trimming when underused.
    line.peakLoadPct = 95;
    line.overcrowded = true;
    expect(recommendAerialCabinCount(line).delta).toBeGreaterThan(0);
  });

  it('lifts transit ridership near seasonal attractions and auto-rebalances on season change', () => {
    const world = new WorldState('archipelago_realms', 41);
    const civ = world.getChosenCiv();
    civ.era = 3;
    seedOwned(world, civ.id, 40, 40, 60, 60);
    world.tiles[50][46].structure = 'beach_resort';
    world.tiles[50][47].structure = 'arcade_pier';
    world.tiles[50][48].structure = 'shore_boardwalk';

    const busLine: TransitLine = {
      id: 'bus-coast-1',
      civId: civ.id,
      name: 'Boardwalk Shuttle',
      from: { x: 45, y: 50 },
      to: { x: 50, y: 50 },
      mode: 'bus',
      fleetSize: 2,
      riders: 40,
      peakLoadPct: 92,
      overcrowded: true,
    };
    world.transitLines = [busLine];

    expect(computeSeasonalLineRidershipLift(busLine, world.tiles, 'Summer')).toBeGreaterThan(
      computeSeasonalLineRidershipLift(busLine, world.tiles, 'Winter')
    );
    const summerEcon = evaluateTransitLineEconomics(busLine, {
      tiles: world.tiles,
      dayTime: 0.4,
      season: 'Summer',
    });
    expect(busLine.seasonalTouristRiders ?? 0).toBeGreaterThan(0);
    expect(summerEcon.effectiveRiders).toBeGreaterThan(40);

    civ.autoBalanceTransitSeasonal = true;
    civ.lastSeasonalAutoBalanceSeason = 'Spring';
    world.season = 'Summer';
    const adjusted = stepSeasonalTransitAutoBalance(world, civ);
    expect(adjusted).toBe(1);
    expect(busLine.fleetSize!).toBeGreaterThan(2);
    expect(civ.lastSeasonalAutoBalanceSeason).toBe('Summer');
    // Calling again in the same season is a no-op.
    expect(stepSeasonalTransitAutoBalance(world, civ)).toBe(0);
  });
});
