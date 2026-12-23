/**
 * Milestone M3 (R3-Sim: F10–F11) regression & 50k-population balance tests.
 * Fast-tier (< 5 s): verifies coal-free grid blackout fix, power plant MW rebalance,
 * power_plant ledger inclusion without double-counting, 50k waste/landfill/plague
 * stability, corridor/park waste exclusions, and M1 R7 non-residential plague immunity.
 */
import { describe, expect, it } from 'vitest';
import { stepCivilizationsTick } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { STRUCTURE_DEFS, getFixedMultiTileDims } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { powerPlantCapacityMw } from '../sim/gridCrises.ts';
import { emptyUtilityLedger } from '../sim/utilities/ledger.ts';
import { aiWasteBuildWanted } from '../sim/utilities/waste.ts';
import type { StructureType, Tile } from '../types.ts';
import { MAP_SIZE } from '../types.ts';
import { SIM_TEST_TIMEOUT_MS } from './support/timeouts.ts';

function setupCleanWorld(seed = 777): WorldState {
  const w = new WorldState('living_pantheon', seed);
  w.infiniteMana = true;
  for (const c of w.civs) {
    c.autoBuild = false;
    if (c.id !== w.chosenCivId) c.isAlive = false;
  }
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.gold = 500_000;
  civ.wood = 500_000;
  civ.stone = 500_000;
  civ.food = 500_000;
  civ.health = 90;
  civ.autoBuild = false;
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = w.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.moisture = 50;
      t.fertility = 65;
      t.resourceNode = 'none';
      t.structure = 'none';
      t.zone = 'none';
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.buildingRot = undefined;
      t.powered = false;
      t.watered = false;
      t.roadConnected = false;
      t.waterPipe = false;
      t.wasteLoad = 0;
      t.pollution = 0;
      t.crimeRisk = 0;
      t.plagueTimer = 0;
      t.landfillFill = undefined;
      t.ownerCivId = null;
    }
  }
  return w;
}

function claimBlock(w: WorldState, x0: number, y0: number, x1: number, y1: number, civId: number): void {
  for (let y = y0; y <= y1; y++) {
    const row = w.tiles[y];
    for (let x = x0; x <= x1; x++) {
      row[x].ownerCivId = civId;
    }
  }
}

function stampStructure(
  w: WorldState,
  x: number,
  y: number,
  st: StructureType,
  civId: number,
  level: 1 | 2 | 3 = 3
): Tile {
  const dims = getFixedMultiTileDims(st) ?? { w: 1, h: 1 };
  const origin = w.tiles[y][x];
  for (let dy = 0; dy < dims.h; dy++) {
    for (let dx = 0; dx < dims.w; dx++) {
      const c = w.tiles[y + dy][x + dx];
      c.ownerCivId = civId;
      c.structure = st;
      c.structureEra = 3;
      c.level = level;
      c.maxHp = STRUCTURE_DEFS[st].maxHp;
      c.hp = c.maxHp;
      c.buildProgress = 100;
      c.waterPipe = true;
      c.multiTileOrigin = dims.w > 1 || dims.h > 1 ? { x, y } : null;
      c.multiTileSize = dims.w > 1 || dims.h > 1 ? { w: dims.w, h: dims.h } : null;
    }
  }
  return origin;
}

interface MetropolisFixture {
  world: WorldState;
  resTiles: Tile[];
  railTiles: Tile[];
  parkTiles: Tile[];
  landfills: Tile[];
  powerSites: Tile[];
}

function buildFiftyKMetropolis(): MetropolisFixture {
  const w = setupCleanWorld(3030);
  const civ = w.getChosenCiv();
  // Own a 65x65 urban block at (45..109, 45..109) -> 13x13 blocks of 5x5 (real ~50k housingCap)
  const X0 = 45;
  const Y0 = 45;
  const X1 = 109;
  const Y1 = 109;
  claimBlock(w, X0, Y0, X1, Y1, civ.id);
  civ.capital = { x: 75, y: 75 };
  civ.cities = [{ x: 75, y: 75 }];

  for (let y = Y0; y <= Y1; y++) {
    for (let x = X0; x <= X1; x++) {
      if ((x - X0) % 5 === 0 || (y - Y0) % 5 === 0) {
        const t = stampStructure(w, x, y, 'road', civ.id, 1);
        t.roadConnected = true;
      }
    }
  }
  stampStructure(w, 75, 75, 'town_hall', civ.id, 3);

  // Reserve perimeter & interior utility blocks so power/waste/services sit cleanly without collisions
  const reserved = (bx: number, by: number): boolean =>
    by === 0 ||
    (by === 1 && bx < 4) ||
    (bx === 3 && by === 2) ||
    (bx === 9 && by === 3) ||
    (bx === 4 && by === 5) ||
    (bx === 10 && by === 6) ||
    (bx === 8 && by === 8) ||
    (bx === 3 && by === 10) ||
    (bx === 10 && by === 10);

  const resTiles: Tile[] = [];
  const railTiles: Tile[] = [];
  const parkTiles: Tile[] = [];

  for (let by = 0; by < 13; by++) {
    for (let bx = 0; bx < 13; bx++) {
      if (reserved(bx, by)) continue;
      const gx = X0 + bx * 5 + 1;
      const gy = Y0 + by * 5 + 1;
      for (let dy = 0; dy < 4; dy++) {
        for (let dx = 0; dx < 4; dx++) {
          const x = gx + dx;
          const y = gy + dy;
          const idx = (by * 13 + bx) * 16 + dy * 4 + dx;
          if (by === 7 && dy === 0 && bx >= 1 && bx <= 10) {
            railTiles.push(stampStructure(w, x, y, 'rail_track', civ.id, 1));
          } else if (idx % 19 === 0) {
            parkTiles.push(stampStructure(w, x, y, 'park', civ.id, 1));
          } else if (idx % 23 === 0) {
            stampStructure(w, x, y, 'emporium', civ.id, 3);
          } else if (idx % 17 === 0) {
            stampStructure(w, x, y, 'factory', civ.id, 3);
          } else if (idx % 15 === 0) {
            stampStructure(w, x, y, 'market', civ.id, 3);
          } else if (idx % 29 === 0) {
            stampStructure(w, x, y, 'farm', civ.id, 3);
          } else if (idx % 7 === 0) {
            const t = stampStructure(w, x, y, 'townhouse', civ.id, 3);
            t.zone = 'residential';
            resTiles.push(t);
          } else if (idx % 13 === 0) {
            const t = stampStructure(w, x, y, 'house', civ.id, 3);
            t.zone = 'residential';
            resTiles.push(t);
          } else {
            const t = stampStructure(w, x, y, 'apartment', civ.id, 3);
            t.zone = 'residential';
            resTiles.push(t);
          }
        }
      }
    }
  }

  // Substations (+48%) + water & sewage
  stampStructure(w, X0 + 1, Y0 + 6, 'substation', civ.id, 3);
  stampStructure(w, X0 + 2, Y0 + 6, 'substation', civ.id, 3);
  stampStructure(w, X0 + 3, Y0 + 6, 'substation', civ.id, 3);
  stampStructure(w, X0 + 4, Y0 + 6, 'substation', civ.id, 3);
  stampStructure(w, X0 + 6, Y0 + 6, 'sewage_plant', civ.id, 3);
  stampStructure(w, X0 + 8, Y0 + 6, 'sewage_plant', civ.id, 3);
  stampStructure(w, X0 + 11, Y0 + 6, 'water_tower', civ.id, 3);
  stampStructure(w, X0 + 12, Y0 + 6, 'water_tower', civ.id, 3);

  // <= 7 power plants (0 coal power_plants): 2 nuclear + 2 gas + 2 solar = 6 plants
  const powerSites: Tile[] = [
    stampStructure(w, X0 + 1, Y0 + 1, 'nuclear_plant', civ.id, 3),
    stampStructure(w, X0 + 6, Y0 + 1, 'nuclear_plant', civ.id, 3),
    stampStructure(w, X0 + 11, Y0 + 1, 'gas_plant', civ.id, 3),
    stampStructure(w, X0 + 16, Y0 + 1, 'gas_plant', civ.id, 3),
    stampStructure(w, X0 + 21, Y0 + 1, 'solar_farm', civ.id, 3),
    stampStructure(w, X0 + 26, Y0 + 1, 'solar_farm', civ.id, 3),
  ];

  // <= 8 waste facilities spaced across the 65x65 city: 3 landfills + 3 incinerators + 2 recycling centers
  const landfills: Tile[] = [
    stampStructure(w, X0 + 16, Y0 + 11, 'landfill', civ.id, 3),
    stampStructure(w, X0 + 46, Y0 + 16, 'landfill', civ.id, 3),
    stampStructure(w, X0 + 16, Y0 + 51, 'landfill', civ.id, 3),
  ];
  stampStructure(w, X0 + 36, Y0 + 1, 'incinerator', civ.id, 3);
  stampStructure(w, X0 + 51, Y0 + 31, 'incinerator', civ.id, 3);
  stampStructure(w, X0 + 52, Y0 + 52, 'incinerator', civ.id, 3);
  // A hospital keeps the random overcrowding blight outbreak (a 3.5% roll per tick without one) out of this test, which
  // is about plague that waste causes; without it, any change to the shared random stream can trip the plague check.
  stampStructure(w, X0 + 31, Y0 + 1, 'hospital', civ.id, 3);
  stampStructure(w, X0 + 21, Y0 + 26, 'recycling_center', civ.id, 3);
  stampStructure(w, X0 + 41, Y0 + 41, 'recycling_center', civ.id, 3);

  civ.population = 50_000;
  civ.residents = 50_000;
  civ.housingCap = 55_000;

  return {
    world: w,
    resTiles,
    railTiles,
    parkTiles,
    landfills,
    powerSites,
  };
}

describe('M3 R3 Power & Waste Rebalance (50k Metropolis)', () => {
  it('sustains a ~50k coal-free Age III city across Spring Day, Spring Night, and Winter Night with <= 7 plants and working emergency_peaking, and handles waste over 25 ticks', () => {
    const { world, resTiles, railTiles, parkTiles, landfills, powerSites } = buildFiftyKMetropolis();
    const civ = world.getChosenCiv();
    expect(railTiles.length).toBeGreaterThan(0);
    expect(parkTiles.length).toBeGreaterThan(0);

    // 1. Power checks across Spring Day, Spring Night, and Winter Night
    for (const [season, dayTime] of [
      ['Spring', 0.45],
      ['Spring', 0.95],
      ['Winter', 0.95],
    ] as const) {
      world.season = season;
      world.dayTime = dayTime;
      const sys = evaluateCitySystems(world).get(civ.id)!;
      const peak = civ.utilityPeakReport!;
      expect(peak.gridStatus, `${season} dayTime=${dayTime}`).not.toBe('grid_blackout');
      expect(peak.powerLoadPct, `${season} dayTime=${dayTime}`).toBeLessThanOrEqual(105);
      expect(sys.poweredPct, `${season} dayTime=${dayTime}`).toBeGreaterThanOrEqual(95);
    }

    // 2. Waste & plague checks over 25 ticks with <= 8 waste facilities
    world.season = 'Spring';
    world.dayTime = 0.45;
    for (let i = 0; i < resTiles.length; i++) {
      resTiles[i].wasteLoad = 20;
    }

    for (let tick = 1; tick <= 25; tick++) {
      civ.population = 50_000;
      civ.residents = 50_000;
      civ.housingCap = 55_000;
      stepCivilizationsTick(world);
    }

    expect(civ.wasteDisposalRatio).toBeGreaterThanOrEqual(0.98);
    expect(civ.utilityLedger!.waste.disposalCapPerTick).toBeGreaterThanOrEqual(
      civ.wasteGeneratedPerTick ?? 0
    );

    let maxWaste = 0;
    let sumWaste = 0;
    let plaguedTiles = 0;
    for (const t of resTiles) {
      const wl = t.wasteLoad ?? 0;
      if (wl > maxWaste) maxWaste = wl;
      sumWaste += wl;
      if (t.plagueTimer > 0) plaguedTiles++;
    }
    expect(sumWaste / resTiles.length).toBeLessThanOrEqual(2);
    expect(maxWaste).toBeLessThanOrEqual(2);
    expect(plaguedTiles).toBe(0);

    for (const lf of landfills) {
      expect(lf.landfillFill ?? 0).toBeLessThan(2.5);
    }
    for (const rt of railTiles) {
      expect(rt.wasteLoad ?? 0).toBe(0);
    }
    for (const pk of parkTiles) {
      expect(pk.wasteLoad ?? 0).toBe(0);
    }

    // 3. Remove 1 nuclear plant and 1 gas plant so Winter Night enters rolling_brownouts (not false blackout),
    // then verify emergency_peaking spins up for this coal-free grid.
    const stripSite = (site: Tile) => {
      const dims = getFixedMultiTileDims(site.structure) ?? { w: 1, h: 1 };
      for (let dy = 0; dy < dims.h; dy++) {
        for (let dx = 0; dx < dims.w; dx++) {
          const c = world.tiles[site.y + dy][site.x + dx];
          c.structure = 'none';
          c.multiTileOrigin = null;
          c.multiTileSize = null;
        }
      }
    };
    stripSite(powerSites[1]); // remove 2nd nuclear_plant
    stripSite(powerSites[3]); // remove 2nd gas_plant
    world.season = 'Winter';
    world.dayTime = 0.95;
    evaluateCitySystems(world);
    const overloaded = civ.utilityPeakReport!;
    expect(overloaded.gridStatus).toBe('rolling_brownouts');
    const baseCap = overloaded.effectivePowerCap;

    expect(world.setGridPriorityMode('emergency_peaking', civ.id)).toBe(true);
    const peaking = civ.utilityPeakReport!;
    expect(peaking.effectivePowerCap).toBeCloseTo(baseCap * 1.38, 0);
    expect(peaking.peakingFuelCostGold).toBeGreaterThan(0);
    expect(peaking.gridStatus).not.toBe('grid_blackout');
  }, SIM_TEST_TIMEOUT_MS);

  it('includes legacy coal power_plant in utilityLedger.power.sources without double-counting MW', () => {
    const w = setupCleanWorld(4040);
    const civ = w.getChosenCiv();
    claimBlock(w, 40, 40, 59, 59, civ.id);
    stampStructure(w, 45, 45, 'power_plant', civ.id, 3);
    w.season = 'Spring';
    w.dayTime = 0.45;
    evaluateCitySystems(w);

    const expectedMw = powerPlantCapacityMw(3);
    const coalLine = civ.utilityLedger!.power.sources.find((s) => s.structure === 'power_plant');
    expect(coalLine).toBeDefined();
    expect(coalLine!.count).toBe(1);
    expect(coalLine!.output).toBeCloseTo(expectedMw, 1);
    expect(civ.utilityLedger!.power.supplyMw).toBeCloseTo(expectedMw, 1);
    expect(civ.utilityPeakReport!.effectivePowerCap).toBeCloseTo(expectedMw, 1);
  });

  it('preserves M1 R7 non-residential plague immunity and bounds aiWasteBuildWanted at pop 50,000', () => {
    const w = setupCleanWorld(5050);
    const civ = w.getChosenCiv();
    claimBlock(w, 40, 40, 60, 60, civ.id);
    civ.population = 500;
    civ.residents = 500;

    const factory = stampStructure(w, 45, 45, 'factory', civ.id, 3);
    const market = stampStructure(w, 48, 45, 'market', civ.id, 3);
    const farm = stampStructure(w, 51, 45, 'farm', civ.id, 3);
    const coal = stampStructure(w, 54, 45, 'power_plant', civ.id, 3);
    for (const t of [factory, market, farm, coal]) {
      t.wasteLoad = 95;
      t.sanitationCoverage = false;
    }

    const origRng = w.rng;
    w.rng = () => 0;
    try {
      stepCivilizationsTick(w);
    } finally {
      w.rng = origRng;
    }

    expect(factory.plagueTimer).toBe(0);
    expect(market.plagueTimer).toBe(0);
    expect(farm.plagueTimer).toBe(0);
    expect(coal.plagueTimer).toBe(0);

    // Bounded aiWasteBuildWanted at pop = 50_000
    civ.population = 50_000;
    civ.era = 3;
    const L = (civ.utilityLedger = emptyUtilityLedger());
    L.waste.backlog = 5000;
    civ.wasteDemandPerTick = 50_000;
    L.waste.disposalCapPerTick = 0;

    let wantedLandfills = 0;
    let wantedIncinerators = 0;
    for (let i = 0; i < 40; i++) {
      L.waste.sources = [
        { structure: 'landfill', count: wantedLandfills, output: wantedLandfills * 800 },
        { structure: 'incinerator', count: wantedIncinerators, output: wantedIncinerators * 1200 },
      ];
      L.waste.landfills = Array.from({ length: wantedLandfills }, (_, idx) => ({
        x: 40 + idx,
        y: 40,
        fillPct: 10,
      }));
      L.waste.disposalCapPerTick = wantedLandfills * 800 + wantedIncinerators * 1200;
      const next = aiWasteBuildWanted(civ, () => 0);
      if (!next) break;
      if (next === 'landfill') wantedLandfills++;
      else if (next === 'incinerator') wantedIncinerators++;
    }
    expect(wantedLandfills).toBeGreaterThanOrEqual(2);
    expect(wantedLandfills).toBeLessThanOrEqual(16);
    expect(wantedIncinerators).toBeGreaterThanOrEqual(2);
    expect(wantedIncinerators).toBeLessThanOrEqual(18);
  });

  it('keeps Pass 1, ledger sources, and Pass 2 consistent under Nuclear + Gas partial-gold billing', () => {
    // Case 1: 1 nuclear (4.0 G/t) + 1 gas (1.2 G/t) with gold = 2.0
    const w = setupCleanWorld(6060);
    const civ = w.getChosenCiv();
    claimBlock(w, 40, 40, 60, 60, civ.id);
    civ.population = 100;
    civ.residents = 100;
    civ.gold = 2.0;
    w.totalTicks = 5;
    w.season = 'Spring';
    w.dayTime = 0.45;
    stampStructure(w, 42, 42, 'house', civ.id, 3);
    stampStructure(w, 42, 44, 'nuclear_plant', civ.id, 3);
    stampStructure(w, 42, 48, 'gas_plant', civ.id, 3);

    evaluateCitySystems(w);
    const pass1Cap = civ.utilityPeakReport!.effectivePowerCap;
    const pass1Supply = civ.utilityLedger!.power.supplyMw;
    const pass1SourcesSum = civ.utilityLedger!.power.sources.reduce((s, l) => s + l.output, 0);
    expect(pass1Cap).toBe(4200);
    expect(pass1Supply).toBe(4200);
    expect(pass1SourcesSum).toBe(4200);
    expect(civ.gasPlantsFueled).toBe(1);
    expect(civ.gold).toBe(0);

    evaluateCitySystems(w);
    const pass2Cap = civ.utilityPeakReport!.effectivePowerCap;
    const pass2Supply = civ.utilityLedger!.power.supplyMw;
    const pass2SourcesSum = civ.utilityLedger!.power.sources.reduce((s, l) => s + l.output, 0);
    expect(pass2Cap).toBe(4200);
    expect(pass2Supply).toBe(4200);
    expect(pass2SourcesSum).toBe(4200);
    expect(civ.gasPlantsFueled).toBe(1);
    expect(civ.gold).toBe(0);

    // Case 2: 1 nuclear + 2 gas plants with gold = 2.0 -> 1 gas fueled consistently across Pass 1, ledger, Pass 2
    const w2 = setupCleanWorld(6061);
    const civ2 = w2.getChosenCiv();
    claimBlock(w2, 40, 40, 60, 60, civ2.id);
    civ2.population = 100;
    civ2.residents = 100;
    civ2.gold = 2.0;
    w2.totalTicks = 6;
    w2.season = 'Spring';
    w2.dayTime = 0.45;
    stampStructure(w2, 42, 42, 'house', civ2.id, 3);
    stampStructure(w2, 42, 44, 'nuclear_plant', civ2.id, 3);
    stampStructure(w2, 42, 48, 'gas_plant', civ2.id, 3);
    stampStructure(w2, 42, 52, 'gas_plant', civ2.id, 3);

    evaluateCitySystems(w2);
    expect(civ2.utilityPeakReport!.effectivePowerCap).toBe(4200);
    expect(civ2.utilityLedger!.power.supplyMw).toBe(4200);
    expect(civ2.utilityLedger!.power.sources.reduce((s, l) => s + l.output, 0)).toBe(4200);
    expect(civ2.gasPlantsFueled).toBe(1);
    expect(civ2.gold).toBe(0);

    evaluateCitySystems(w2);
    expect(civ2.utilityPeakReport!.effectivePowerCap).toBe(4200);
    expect(civ2.utilityLedger!.power.supplyMw).toBe(4200);
    expect(civ2.utilityLedger!.power.sources.reduce((s, l) => s + l.output, 0)).toBe(4200);
    expect(civ2.gasPlantsFueled).toBe(1);
  });

  it('prevents row-major orthogonal plague chain cascades in 1 tick and respects plagueCap under rng = () => 0', () => {
    const w = setupCleanWorld(7070);
    const civ = w.getChosenCiv();
    claimBlock(w, 40, 40, 60, 60, civ.id);
    civ.population = 50_000;
    civ.residents = 50_000;
    civ.housingCap = 55_000;
    const plagueCap = Math.max(2, Math.min(8, Math.round(civ.population / 8000))); // 6

    const rowHouses: Tile[] = [];
    for (let x = 45; x <= 54; x++) {
      const h = stampStructure(w, x, 45, 'house', civ.id, 3);
      h.zone = 'residential';
      h.wasteLoad = 100;
      h.sanitationCoverage = false;
      rowHouses.push(h);
    }

    const origRng = w.rng;
    w.rng = () => 0;
    try {
      // Single tick must not cascade across the entire 10-house row
      stepCivilizationsTick(w);
      const tick1Plagued = rowHouses.filter((t) => t.plagueTimer > 0).length;
      expect(tick1Plagued).toBeLessThanOrEqual(2);
      expect(tick1Plagued).toBeGreaterThanOrEqual(1);

      // Multi-tick worst-case rng = () => 0 must still stay bounded by plagueCap
      for (let tick = 2; tick <= 12; tick++) {
        civ.population = 50_000;
        civ.residents = 50_000;
        for (const h of rowHouses) h.wasteLoad = 100;
        stepCivilizationsTick(w);
        const active = rowHouses.filter((t) => t.plagueTimer > 0).length;
        expect(active, `tick ${tick}`).toBeLessThanOrEqual(plagueCap);
      }
    } finally {
      w.rng = origRng;
    }
  });
});
