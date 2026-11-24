import { describe, expect, it } from 'vitest';
import { SoundEngine } from '../audio.ts';
import {
  STRUCTURE_DEFS,
  TOOL_DEFS,
  canMergeMultiTileBuilding,
  createDefaultBudget,
  getFixedMultiTileDims,
  getMultiTileSize,
  getStructureServiceRadius,
  isMegaWonder,
  isMultiTile,
  isMultiTile2x2,
  isSizableDecreeTool,
} from '../sim/constants.ts';
import {
  computeSeaportExportReport,
  findCargoShipTargets,
  isNavigableWater,
  isRoadPassable,
} from '../sim/maritime.ts';
import {
  DEITY_ASPECT_DEFS,
  DEITY_ASPECT_ORDER,
  MEGA_WONDER_DEFS,
  STREET_FESTIVAL_FAITH_COST,
  canTriggerStreetFestival,
  computeStreetFestivalBonuses,
  getDeityModifiers,
  getMegaWonderUnlockStatus,
} from '../sim/pantheon.ts';
import {
  evaluateCrossCivLabor,
  evaluateMilestoneDilemma,
  evaluateNeighborContracts,
  isNonHostileRelation,
  scanBorderConnections,
} from '../sim/regional.ts';
import { getNightModifiers, getSeasonalModifiers } from '../sim/seasons.ts';
import { getRushHourPhase } from '../sim/citySystems.ts';
import {
  Civilization,
  MAP_SIZE,
  Season,
  StructureType,
  Tile,
  ToolId,
  UnitAgent,
  UtilityShortage,
} from '../types.ts';

function makeTile(x: number, y: number, overrides: Partial<Tile> = {}): Tile {
  return {
    x,
    y,
    terrain: 'grass',
    elevation: 1,
    moisture: 0.5,
    fertility: 0.5,
    resourceNode: 'none',
    resourceAmount: 0,
    ownerCivId: null,
    zone: 'none',
    zoneDensity: 1,
    structure: 'none',
    structureEra: 1,
    level: 1,
    hp: 0,
    maxHp: 0,
    buildProgress: 100,
    blessedTimer: 0,
    plagueTimer: 0,
    onFire: 0,
    lavaAge: 0,
    variant: 0,
    ...overrides,
  };
}

function makeGrid(size = MAP_SIZE, overrides: Partial<Tile> = {}): Tile[][] {
  const grid: Tile[][] = [];
  for (let y = 0; y < size; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < size; x++) {
      row.push(makeTile(x, y, overrides));
    }
    grid.push(row);
  }
  return grid;
}

function makeCiv(overrides: Partial<Civilization> = {}): Civilization {
  return {
    id: 1,
    name: 'Solaris',
    color: '#f59e0b',
    accentColor: '#fef08a',
    era: 3,
    isAlive: true,
    capital: { x: 10, y: 10 },
    cities: [{ x: 10, y: 10 }],
    food: 80,
    wood: 80,
    stone: 80,
    gold: 150,
    knowledge: 220,
    educationLevel: 50,
    health: 80,
    residents: 40,
    population: 40,
    housingCap: 60,
    doctrine: 'balanced',
    autoBuild: false,
    rallyPoint: null,
    avatarUnitId: null,
    wonderBuilt: false,
    taxRate: 10,
    ordinances: {
      transit_subsidy: false,
      clean_air: false,
      night_markets: false,
      free_clinics: false,
    },
    budget: createDefaultBudget(),
    relations: {},
    ...overrides,
  };
}

function makeUnit(overrides: Partial<UnitAgent> = {}): UnitAgent {
  return {
    id: 1,
    role: 'cargo_ship',
    civId: 1,
    x: 5,
    y: 5,
    tx: 5,
    ty: 5,
    state: 'idle',
    homeX: 5,
    homeY: 5,
    carryType: 'none',
    carryAmount: 0,
    hp: 100,
    maxHp: 100,
    attack: 0,
    cooldown: 0,
    era: 3,
    animPhase: 0,
    stateTimer: 0,
    ...overrides,
  };
}

describe('M1 Core Types & Constants', () => {
  it('defines STRUCTURE_DEFS and TOOL_DEFS for all 8 new structures and tools without shortcut collisions', () => {
    const newStructures: StructureType[] = [
      'ferry_terminal',
      'cargo_seaport',
      'canal',
      'drawbridge',
      'solar_colossus',
      'poseidon_harbor',
      'titan_foundry',
      'world_tree_sanctum',
    ];
    const newTools: ToolId[] = [
      'civ_ferry_terminal',
      'civ_cargo_seaport',
      'civ_canal',
      'civ_drawbridge',
      'civ_solar_colossus',
      'civ_poseidon_harbor',
      'civ_titan_foundry',
      'civ_world_tree_sanctum',
    ];

    for (const st of newStructures) {
      expect(STRUCTURE_DEFS[st]).toBeDefined();
      expect(STRUCTURE_DEFS[st].type).toBe(st);
      expect(STRUCTURE_DEFS[st].maxHp).toBeGreaterThan(0);
    }

    for (const tool of newTools) {
      expect(TOOL_DEFS[tool]).toBeDefined();
      expect(TOOL_DEFS[tool].id).toBe(tool);
      expect(TOOL_DEFS[tool].shortcut).toBe('');
      expect(isSizableDecreeTool(tool)).toBe(false);
    }

    const jobShortage: UtilityShortage = 'job';
    expect(jobShortage).toBe('job');
  });

  it('returns accurate service radii for all 12 service structures, budget scaling, and null otherwise', () => {
    const baseExpected: Array<[StructureType, number]> = [
      ['hospital', 5],
      ['fire_station', 12],
      ['police_station', 12],
      ['school', 10],
      ['academy', 13],
      ['university', 18],
      ['park', 3],
      ['metro_station', 6],
      ['train_station', 6],
      ['grand_central', 8],
      ['transit_depot', 4],
      ['watchtower', 6.5],
    ];

    for (const [st, expected] of baseExpected) {
      expect(getStructureServiceRadius(st)).toBe(expected);
    }

    expect(getStructureServiceRadius('house')).toBeNull();
    expect(getStructureServiceRadius('farm')).toBeNull();
    expect(getStructureServiceRadius('cargo_seaport')).toBeNull();
    expect(getStructureServiceRadius('none')).toBeNull();

    const lowBudgetCiv = {
      budget: { ...createDefaultBudget(), firePolice: 50, educationHealth: 50 },
    };
    const highBudgetCiv = {
      budget: { ...createDefaultBudget(), firePolice: 150, educationHealth: 150 },
    };

    expect(getStructureServiceRadius('fire_station', lowBudgetCiv)).toBe(6);
    expect(getStructureServiceRadius('fire_station', highBudgetCiv)).toBe(18);
    expect(getStructureServiceRadius('police_station', lowBudgetCiv)).toBe(6);
    expect(getStructureServiceRadius('police_station', highBudgetCiv)).toBe(18);
    expect(getStructureServiceRadius('university', lowBudgetCiv)).toBe(11);
    expect(getStructureServiceRadius('university', highBudgetCiv)).toBe(27);
    expect(getStructureServiceRadius('hospital', lowBudgetCiv)).toBe(3);
    expect(getStructureServiceRadius('hospital', highBudgetCiv)).toBe(8);
  });

  it('tracks fixed multi-tile footprints and keeps isMultiTile2x2 & canMergeMultiTileBuilding properly isolated', () => {
    expect(isMultiTile2x2('stadium')).toBe(true);
    expect(isMultiTile2x2('opera_house')).toBe(true);
    expect(isMultiTile2x2('botanical_dome')).toBe(true);
    expect(isMultiTile2x2('cargo_seaport')).toBe(false);
    expect(isMultiTile2x2('solar_colossus')).toBe(false);

    expect(getFixedMultiTileDims('cargo_seaport')).toEqual({ w: 2, h: 2 });
    expect(getFixedMultiTileDims('solar_colossus')).toEqual({ w: 3, h: 3 });
    expect(getFixedMultiTileDims('poseidon_harbor')).toEqual({ w: 3, h: 3 });
    expect(getFixedMultiTileDims('titan_foundry')).toEqual({ w: 3, h: 3 });
    expect(getFixedMultiTileDims('world_tree_sanctum')).toEqual({ w: 4, h: 4 });
    expect(getFixedMultiTileDims('house')).toBeNull();

    expect(isMegaWonder('solar_colossus')).toBe(true);
    expect(isMegaWonder('poseidon_harbor')).toBe(true);
    expect(isMegaWonder('titan_foundry')).toBe(true);
    expect(isMegaWonder('world_tree_sanctum')).toBe(true);
    expect(isMegaWonder('wonder')).toBe(false);
    expect(isMegaWonder('cargo_seaport')).toBe(false);

    const seaportTile = makeTile(4, 4, {
      structure: 'cargo_seaport',
      multiTileOrigin: { x: 4, y: 4 },
    });
    expect(isMultiTile(seaportTile)).toBe(true);
    expect(getMultiTileSize(seaportTile)).toEqual({ w: 2, h: 2 });

    const treeTile = makeTile(10, 10, {
      structure: 'world_tree_sanctum',
      multiTileOrigin: { x: 10, y: 10 },
    });
    expect(isMultiTile(treeTile)).toBe(true);
    expect(getMultiTileSize(treeTile)).toEqual({ w: 4, h: 4 });

    expect(canMergeMultiTileBuilding('canal')).toBe(false);
    expect(canMergeMultiTileBuilding('drawbridge')).toBe(false);
    expect(canMergeMultiTileBuilding('ferry_terminal')).toBe(false);
    expect(canMergeMultiTileBuilding('cargo_seaport')).toBe(false);
    expect(canMergeMultiTileBuilding('solar_colossus')).toBe(false);
    expect(canMergeMultiTileBuilding('house')).toBe(true);
  });

  it('guards NaN department budgets and aligns isMultiTile with getMultiTileSize for degenerate dimensions', () => {
    const nanBudgetCiv = {
      budget: {
        ...createDefaultBudget(),
        educationHealth: Number.NaN,
        firePolice: Number.POSITIVE_INFINITY,
      },
    };
    expect(getStructureServiceRadius('hospital', nanBudgetCiv)).toBe(5);
    expect(getStructureServiceRadius('university', nanBudgetCiv)).toBe(18);
    expect(getStructureServiceRadius('fire_station', nanBudgetCiv)).toBe(12);

    const degenerateSeaport = makeTile(2, 2, {
      structure: 'cargo_seaport',
      multiTileOrigin: { x: 2, y: 2 },
      multiTileSize: { w: 0, h: 0 },
    });
    expect(getMultiTileSize(degenerateSeaport)).toEqual({ w: 2, h: 2 });
    expect(isMultiTile(degenerateSeaport)).toBe(true);

    const degenerateWonder = makeTile(4, 4, {
      structure: 'world_tree_sanctum',
      multiTileOrigin: { x: 4, y: 4 },
      multiTileSize: { w: -1, h: 0 },
    });
    expect(getMultiTileSize(degenerateWonder)).toEqual({ w: 4, h: 4 });
    expect(isMultiTile(degenerateWonder)).toBe(true);

    const singleTileOverride = makeTile(6, 6, {
      structure: 'house',
      multiTileOrigin: { x: 6, y: 6 },
      multiTileSize: { w: 1, h: 1 },
    });
    expect(getMultiTileSize(singleTileOverride)).toEqual({ w: 1, h: 1 });
    expect(isMultiTile(singleTileOverride)).toBe(false);
  });
});

describe('M1 Seasons & Night Modifiers (seasons.ts)', () => {
  it('returns distinct seasonal modifiers meeting Winter power and Summer harvest thresholds', () => {
    const spring = getSeasonalModifiers('Spring');
    const summer = getSeasonalModifiers('Summer');
    const autumn = getSeasonalModifiers('Autumn');
    const winter = getSeasonalModifiers('Winter');

    expect(winter.powerDemandMult).toBeGreaterThanOrEqual(1.28);
    expect(winter.harvestMult).toBeLessThan(1.0);
    expect(winter.growthMult).toBeLessThan(1.0);

    expect(summer.harvestMult).toBeGreaterThanOrEqual(1.3);
    expect(summer.waterDemandMult).toBeGreaterThan(1.1);
    expect(summer.powerDemandMult).toBeGreaterThan(1.0);

    expect(spring.growthMult).toBeGreaterThanOrEqual(1.1);
    expect(autumn.harvestMult).toBeGreaterThan(1.1);
    expect(autumn.powerDemandMult).toBeGreaterThan(1.0);
  });

  it('computes night modifiers accurately across day, dusk, night, dawn, and wrapped values', () => {
    const day = getNightModifiers(0.35);
    expect(day.isNight).toBe(false);
    expect(day.nightFactor).toBe(0);
    expect(day.powerDemandMult).toBe(1);
    expect(day.commercialNightMult).toBe(1);
    expect(day.industrialDayMult).toBe(1);

    const dusk = getNightModifiers(0.77);
    expect(dusk.isNight).toBe(false);
    expect(dusk.nightFactor).toBeCloseTo(0.5, 3);

    const night = getNightModifiers(0.92);
    expect(night.isNight).toBe(true);
    expect(night.nightFactor).toBe(1);
    expect(night.powerDemandMult).toBeGreaterThan(1.2);
    expect(night.commercialNightMult).toBeGreaterThan(1.15);
    expect(night.industrialDayMult).toBeLessThan(0.9);

    const dawn = getNightModifiers(0.14);
    expect(dawn.isNight).toBe(true);
    expect(dawn.nightFactor).toBeCloseTo(0.5, 3);

    expect(getNightModifiers(-0.08)).toEqual(getNightModifiers(0.92));
    expect(getNightModifiers(1.35)).toEqual(day);
  });

  it('preserves exact 0.18, 0.68, and 0.805 IEEE-754 boundaries matching getRushHourPhase and falls back on invalid Season', () => {
    const at018 = getNightModifiers(0.18);
    expect(at018.isNight).toBe(false);
    expect(getRushHourPhase(0.18).id).toBe('morning_rush');

    const at0805 = getNightModifiers(0.805);
    expect(at0805.isNight).toBe(false);
    expect(getRushHourPhase(0.805).id).toBe('evening_rush');

    const at068 = getNightModifiers(0.68);
    expect(at068.isNight).toBe(false);
    expect(at068.nightFactor).toBe(0);
    expect(at068.label).toBe('☀️ Daylight Hours');

    const fallback = getSeasonalModifiers('Monsoon' as Season);
    expect(fallback).toEqual(getSeasonalModifiers('Spring'));
  });
});

describe('M1 Maritime Domain (maritime.ts)', () => {
  it('evaluates isNavigableWater and isRoadPassable accurately', () => {
    expect(isNavigableWater(null)).toBe(false);
    expect(isNavigableWater(undefined)).toBe(false);
    expect(isNavigableWater(makeTile(0, 0, { terrain: 'water', elevation: 0 }))).toBe(true);
    expect(isNavigableWater(makeTile(0, 0, { terrain: 'deep_water', elevation: 0 }))).toBe(true);
    expect(isNavigableWater(makeTile(0, 0, { terrain: 'grass', elevation: 1, structure: 'canal' }))).toBe(true);
    expect(isNavigableWater(makeTile(0, 0, { terrain: 'grass', elevation: 1, structure: 'drawbridge' }))).toBe(true);

    expect(isNavigableWater(makeTile(0, 0, { terrain: 'water', elevation: 0, structure: 'bridge' }))).toBe(false);
    expect(isNavigableWater(makeTile(0, 0, { terrain: 'water', elevation: 0, structure: 'sea_fort' }))).toBe(false);
    expect(isNavigableWater(makeTile(0, 0, { terrain: 'water', elevation: 0, structure: 'road' }))).toBe(false);
    expect(isNavigableWater(makeTile(0, 0, { terrain: 'water', elevation: 0, structure: 'ferry_terminal' }))).toBe(false);
    expect(isNavigableWater(makeTile(0, 0, { terrain: 'water', elevation: 0, structure: 'cargo_seaport' }))).toBe(false);
    expect(isNavigableWater(makeTile(0, 0, { terrain: 'water', elevation: 0, structure: 'rail_bridge' }))).toBe(true);
    expect(isNavigableWater(makeTile(0, 0, { terrain: 'water', elevation: 0, structure: 'aqueduct' }))).toBe(true);
    expect(isNavigableWater(makeTile(0, 0, { terrain: 'grass', elevation: 0 }))).toBe(false);
    expect(isNavigableWater(makeTile(0, 0, { terrain: 'sand', elevation: 0, structure: 'road' }))).toBe(false);
    expect(isNavigableWater(makeTile(0, 0, { terrain: 'lava', elevation: 0, structure: 'canal' }))).toBe(false);
    expect(isNavigableWater(makeTile(0, 0, { terrain: 'grass', elevation: 1 }))).toBe(false);

    expect(isRoadPassable('road')).toBe(true);
    expect(isRoadPassable('bridge')).toBe(true);
    expect(isRoadPassable('gate')).toBe(true);
    expect(isRoadPassable('drawbridge')).toBe(true);
    expect(isRoadPassable(makeTile(1, 1, { structure: 'drawbridge' }))).toBe(true);
    expect(isRoadPassable('canal')).toBe(false);
    expect(isRoadPassable('wall')).toBe(false);
    expect(isRoadPassable(null)).toBe(false);
  });

  it('computes Seaport export surplus, blockade blocking, and cargo ship capacity scaling', () => {
    const grid = makeGrid(16);
    const civ = makeCiv({ id: 1, era: 3 });

    const emptyReport = computeSeaportExportReport({ tiles: grid, units: [] }, civ, 100, 40);
    expect(emptyReport.seaportCount).toBe(0);
    expect(emptyReport.exportedGoods).toBe(0);
    expect(emptyReport.goldPerTick).toBe(0);

    // Place a 2x2 completed cargo_seaport
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        grid[5 + dy][5 + dx] = makeTile(5 + dx, 5 + dy, {
          ownerCivId: 1,
          structure: 'cargo_seaport',
          buildProgress: 100,
          multiTileOrigin: { x: 5, y: 5 },
          multiTileSize: { w: 2, h: 2 },
        });
      }
    }

    const baseReport = computeSeaportExportReport({ tiles: grid, units: [] }, civ, 110, 30);
    expect(baseReport.seaportCount).toBe(1);
    expect(baseReport.activeSeaports).toBe(1);
    expect(baseReport.surplusGoods).toBe(80);
    expect(baseReport.exportedGoods).toBe(46); // 28 + 3*6
    expect(baseReport.goldPerTick).toBeGreaterThan(0);

    // Adding cargo ships increases export capacity
    const withShips = computeSeaportExportReport(
      {
        tiles: grid,
        units: [makeUnit({ id: 1, civId: 1, role: 'cargo_ship' }), makeUnit({ id: 2, civId: 1, role: 'cargo_ship' })],
      },
      civ,
      110,
      30
    );
    expect(withShips.activeCargoShips).toBe(2);
    expect(withShips.exportedGoods).toBeGreaterThan(baseReport.exportedGoods);
    expect(withShips.goldPerTick).toBeGreaterThan(baseReport.goldPerTick);

    // Blockading primary seaport halts exports
    grid[5][5].blockaded = true;
    const blockadedReport = computeSeaportExportReport({ tiles: grid, units: [] }, civ, 110, 30);
    expect(blockadedReport.blockadedSeaports).toBe(1);
    expect(blockadedReport.activeSeaports).toBe(0);
    expect(blockadedReport.exportedGoods).toBe(0);
    expect(blockadedReport.goldPerTick).toBe(0);
  });

  it('finds navigable cargo ship targets via canals/water to foreign non-hostile ports and border lanes', () => {
    const grid = makeGrid(16, { terrain: 'water', elevation: 0 });
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        grid[7 + dy][7 + dx] = makeTile(7 + dx, 7 + dy, {
          terrain: 'grass',
          elevation: 1,
          ownerCivId: 1,
          structure: 'cargo_seaport',
          multiTileOrigin: { x: 7, y: 7 },
          multiTileSize: { w: 2, h: 2 },
        });
      }
    }
    grid[2][2] = makeTile(2, 2, {
      terrain: 'grass',
      elevation: 1,
      ownerCivId: 2,
      structure: 'dock',
    });
    grid[13][13] = makeTile(13, 13, {
      terrain: 'grass',
      elevation: 1,
      ownerCivId: 3,
      structure: 'dock',
    });

    const civ1 = makeCiv({ id: 1, relations: { 2: 'trade', 3: 'war' } });
    const civ2 = makeCiv({ id: 2 });
    const civ3 = makeCiv({ id: 3 });

    const targets = findCargoShipTargets({ tiles: grid, civs: [civ1, civ2, civ3] }, 1, { x: 7, y: 7 });
    expect(targets.length).toBeGreaterThan(0);
    // Should reach civ 2 dock neighborhood and border exits, NOT civ 3's war dock (unless border)
    const touchesCiv2 = targets.some((c) => Math.abs(c.x - 2) + Math.abs(c.y - 2) === 1);
    const touchesCiv3 = targets.some((c) => Math.abs(c.x - 13) + Math.abs(c.y - 13) === 1);
    expect(touchesCiv2).toBe(true);
    expect(touchesCiv3).toBe(false);

    // Asymmetric war (civ 1 sees 'trade', civ 2 declares 'war' on civ 1) must still exclude civ 2's port
    const civ2AsymWar = makeCiv({ id: 2, relations: { 1: 'war' } });
    const asymTargets = findCargoShipTargets(
      { tiles: grid, civs: [civ1, civ2AsymWar, civ3] },
      1,
      { x: 7, y: 7 }
    );
    expect(asymTargets.some((c) => Math.abs(c.x - 2) + Math.abs(c.y - 2) === 1)).toBe(false);
  });

  it('guards NaN and Infinity goods/goldMult inputs in computeSeaportExportReport', () => {
    const grid = makeGrid(8);
    const civ = makeCiv({ id: 1, era: 2 });
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        grid[2 + dy][2 + dx] = makeTile(2 + dx, 2 + dy, {
          ownerCivId: 1,
          structure: 'cargo_seaport',
          buildProgress: 100,
          multiTileOrigin: { x: 2, y: 2 },
          multiTileSize: { w: 2, h: 2 },
        });
      }
    }

    const nanGoods = computeSeaportExportReport({ tiles: grid, units: [] }, civ, Number.NaN, 10);
    expect(nanGoods.surplusGoods).toBe(0);
    expect(nanGoods.exportedGoods).toBe(0);
    expect(nanGoods.goldPerTick).toBe(0);

    const nanDemanded = computeSeaportExportReport({ tiles: grid, units: [] }, civ, 80, Number.NaN);
    expect(nanDemanded.surplusGoods).toBe(80);
    expect(Number.isFinite(nanDemanded.goldPerTick)).toBe(true);

    const nanGoldMult = computeSeaportExportReport({ tiles: grid, units: [] }, civ, 80, 20, Number.NaN);
    expect(nanGoldMult.exportedGoods).toBeGreaterThan(0);
    expect(nanGoldMult.goldPerTick).toBe(0);
  });
});

describe('M1 Regional Borders, Dilemmas & Cross-Civ Labor (regional.ts)', () => {
  it('scans border highways, rails, canals, and port-connected sea lanes while ignoring unowned ocean', () => {
    const grid = makeGrid(16);
    // Put unowned ocean along entire North edge — should NOT trigger sea connection
    for (let x = 0; x < 16; x++) {
      grid[0][x] = makeTile(x, 0, { terrain: 'water', elevation: 0, ownerCivId: null });
    }
    expect(scanBorderConnections(grid)).toEqual([]);

    // Connect a civ 1 port to the North ocean via canal/water
    grid[3][4] = makeTile(4, 3, {
      terrain: 'grass',
      elevation: 1,
      ownerCivId: 1,
      structure: 'ferry_terminal',
    });
    grid[2][4] = makeTile(4, 2, { terrain: 'grass', elevation: 1, ownerCivId: 1, structure: 'canal' });
    grid[1][4] = makeTile(4, 1, { terrain: 'grass', elevation: 1, ownerCivId: 1, structure: 'canal' });

    // Add a highway on West edge and rail on East edge, plus a non-highway cobble road on South edge (ignored)
    grid[8][0] = makeTile(0, 8, {
      ownerCivId: 1,
      structure: 'road',
      roadStyle: 'highway',
    });
    grid[8][15] = makeTile(15, 8, {
      ownerCivId: 1,
      structure: 'rail_track',
    });
    grid[15][8] = makeTile(8, 15, {
      ownerCivId: 1,
      structure: 'road',
      roadStyle: 'cobble',
    });

    const conns = scanBorderConnections(grid);
    expect(conns.some((c) => c.civId === 1 && c.kind === 'sea' && c.side === 'N')).toBe(true);
    expect(conns.some((c) => c.civId === 1 && c.kind === 'highway' && c.side === 'W')).toBe(true);
    expect(conns.some((c) => c.civId === 1 && c.kind === 'rail' && c.side === 'E')).toBe(true);
    expect(conns.some((c) => c.side === 'S')).toBe(false);
  });

  it('evaluates neighbor contracts and milestone-triggered civic dilemmas', () => {
    const grid = makeGrid(16);
    grid[4][4] = makeTile(4, 4, { ownerCivId: 1, structure: 'cargo_seaport', buildProgress: 100 });
    const civ = makeCiv({ id: 1, era: 3, population: 50, health: 75, food: 30, stone: 20, gold: 100 });
    const conns = [
      { id: 'w_hwy_1', side: 'W' as const, x: 0, y: 5, kind: 'highway' as const, civId: 1 },
      { id: 'n_sea_1', side: 'N' as const, x: 5, y: 0, kind: 'sea' as const, civId: 1 },
    ];

    const contracts = evaluateNeighborContracts(conns, civ, {
      goodsProduced: 90,
      goodsDemanded: 30,
      poweredPct: 95,
    });
    expect(contracts.find((c) => c.kind === 'export_power')?.active).toBe(true);
    expect(contracts.find((c) => c.kind === 'export_goods')?.active).toBe(true);
    expect(contracts.find((c) => c.kind === 'import_food')?.active).toBe(true);
    expect(contracts.find((c) => c.kind === 'import_stone')?.active).toBe(true);

    const d1 = evaluateMilestoneDilemma({ year: 12, tiles: grid }, civ, conns, new Set());
    expect(d1?.kind).toBe('worlds_fair');
    expect(d1?.choices.length).toBeGreaterThanOrEqual(2);

    const d2 = evaluateMilestoneDilemma({ year: 12, tiles: grid }, civ, conns, ['worlds_fair']);
    expect(d2?.kind).toBe('grand_festival');

    const d3 = evaluateMilestoneDilemma(
      { year: 12, tiles: grid },
      civ,
      conns,
      ['worlds_fair', 'grand_festival']
    );
    expect(d3?.kind).toBe('merchant_armada');

    const d4 = evaluateMilestoneDilemma(
      { year: 12, tiles: grid },
      civ,
      conns,
      ['worlds_fair', 'grand_festival', 'merchant_armada']
    );
    expect(d4).toBeNull();
  });

  it('supports cross-civ commuting across neutral/trade/alliance and blocks it on war', () => {
    expect(isNonHostileRelation('neutral')).toBe(true);
    expect(isNonHostileRelation('trade')).toBe(true);
    expect(isNonHostileRelation('alliance')).toBe(true);
    expect(isNonHostileRelation(undefined)).toBe(true);
    expect(isNonHostileRelation('war')).toBe(false);

    const grid = makeGrid(16);
    // Road corridor linking civ 1 (x=2..4) and civ 2 (x=5..7)
    for (let x = 2; x <= 7; x++) {
      grid[5][x] = makeTile(x, 5, {
        ownerCivId: x <= 4 ? 1 : 2,
        structure: 'road',
      });
    }
    // Rail corridor linking civ 1 and civ 2
    for (let x = 2; x <= 7; x++) {
      grid[7][x] = makeTile(x, 7, {
        ownerCivId: x <= 4 ? 1 : 2,
        structure: 'rail_track',
      });
    }
    // Ferry water link between civ 1 port and civ 2 port
    grid[10][3] = makeTile(3, 10, { ownerCivId: 1, structure: 'ferry_terminal' });
    grid[10][4] = makeTile(4, 10, { terrain: 'water', elevation: 0 });
    grid[10][5] = makeTile(5, 10, { terrain: 'water', elevation: 0 });
    grid[10][6] = makeTile(6, 10, { ownerCivId: 2, structure: 'ferry_terminal' });

    const civ1Neutral = makeCiv({ id: 1, relations: { 2: 'neutral' } });
    const civ2Neutral = makeCiv({ id: 2, relations: { 1: 'trade' } });

    const resNonHostile = evaluateCrossCivLabor({ tiles: grid }, [
      { civ: civ1Neutral, workforce: 40, jobsAvailable: 16 },
      { civ: civ2Neutral, workforce: 12, jobsAvailable: 36 },
    ]);

    expect(resNonHostile[1].residentsWorkingAbroad).toBe(24);
    expect(resNonHostile[2].foreignWorkersIn).toBe(24);
    expect(resNonHostile[1].roadCommuters).toBeGreaterThan(0);
    expect(resNonHostile[1].railCommuters).toBeGreaterThan(0);
    expect(resNonHostile[1].ferryCommuters).toBeGreaterThan(0);
    expect(resNonHostile[1].netWageTaxGold).toBeGreaterThan(0);
    expect(resNonHostile[2].netWageTaxGold).toBeGreaterThan(0);
    expect(resNonHostile[2].sharedLaborPool).toBe(12 + 24);

    // Block completely on war
    const civ1War = makeCiv({ id: 1, relations: { 2: 'war' } });
    const resWar = evaluateCrossCivLabor({ tiles: grid }, [
      { civ: civ1War, workforce: 40, jobsAvailable: 16 },
      { civ: civ2Neutral, workforce: 12, jobsAvailable: 36 },
    ]);
    expect(resWar[1].residentsWorkingAbroad).toBe(0);
    expect(resWar[2].foreignWorkersIn).toBe(0);
    expect(resWar[1].netWageTaxGold).toBe(0);
    expect(resWar[2].sharedLaborPool).toBe(12);
  });

  it('safely handles jagged/malformed grids and sanitizes negative/fractional/NaN workforce & jobs', () => {
    const jagged: Tile[][] = [
      [makeTile(0, 0, { ownerCivId: 1, structure: 'road', roadStyle: 'highway' }), makeTile(1, 0), makeTile(2, 0)],
      [makeTile(0, 1, { ownerCivId: 1, structure: 'ferry_terminal' })],
      [makeTile(0, 2), makeTile(1, 2, { ownerCivId: 2, structure: 'road' }), makeTile(2, 2)],
    ];

    expect(() => scanBorderConnections(jagged)).not.toThrow();
    const conns = scanBorderConnections(jagged);
    expect(conns.some((c) => c.side === 'N' && c.kind === 'highway')).toBe(true);

    const civ1 = makeCiv({ id: 1, relations: { 2: 'trade' } });
    const civ2 = makeCiv({ id: 2, relations: { 1: 'trade' } });

    expect(() =>
      evaluateCrossCivLabor({ tiles: jagged }, [
        { civ: civ1, workforce: 10.9, jobsAvailable: 5.7 },
        { civ: civ2, workforce: -4, jobsAvailable: Number.NaN },
      ])
    ).not.toThrow();

    const fullGrid = makeGrid(8);
    for (let x = 1; x <= 6; x++) {
      fullGrid[3][x] = makeTile(x, 3, { ownerCivId: x <= 3 ? 1 : 2, structure: 'road' });
    }
    const sanitized = evaluateCrossCivLabor({ tiles: fullGrid }, [
      { civ: civ1, workforce: 15.8, jobsAvailable: 5.9 }, // floored: 15, 5 -> surplus 10
      { civ: civ2, workforce: -3, jobsAvailable: 12.6 }, // floored/clamped: 0, 12 -> open 12
    ]);
    expect(sanitized[1].residentsWorkingAbroad).toBe(10);
    expect(sanitized[2].foreignWorkersIn).toBe(10);
    expect(sanitized[2].sharedLaborPool).toBe(10);

    const nanOnly = evaluateCrossCivLabor({ tiles: fullGrid }, [
      { civ: civ1, workforce: Number.NaN, jobsAvailable: Number.NaN },
      { civ: civ2, workforce: -10, jobsAvailable: -5 },
    ]);
    expect(nanOnly[1].sharedLaborPool).toBe(0);
    expect(nanOnly[2].sharedLaborPool).toBe(0);
  });
});

describe('M1 Pantheon Deity Domains, Festivals & Mega-Wonders (pantheon.ts)', () => {
  it('defines all 4 deity aspects and scales modifiers by tier and active street festival', () => {
    expect(DEITY_ASPECT_ORDER).toEqual([
      'sun_architect',
      'ocean_sovereign',
      'forge_titan',
      'verdant_shepherd',
    ]);
    for (const id of DEITY_ASPECT_ORDER) {
      expect(DEITY_ASPECT_DEFS[id]).toBeDefined();
      expect(MEGA_WONDER_DEFS[DEITY_ASPECT_DEFS[id].favoredWonder]).toBeDefined();
    }

    const neutral = getDeityModifiers(null, 1, false);
    expect(neutral.aspect).toBeNull();
    expect(neutral.faithRateMult).toBe(1);
    expect(neutral.seaportGoldMult).toBe(1);
    expect(neutral.goodsOutputMult).toBe(1);
    expect(neutral.harvestMult).toBe(1);

    const sunT1 = getDeityModifiers('sun_architect', 1, false);
    const sunT3 = getDeityModifiers('sun_architect', 3, false);
    const sunFest = getDeityModifiers('sun_architect', 3, true);
    expect(sunT1.faithRateMult).toBeGreaterThan(1);
    expect(sunT3.faithRateMult).toBeGreaterThan(sunT1.faithRateMult);
    expect(sunFest.faithRateMult).toBeGreaterThan(sunT3.faithRateMult);

    const ocean = getDeityModifiers('ocean_sovereign', 2, false);
    expect(ocean.seaportGoldMult).toBeGreaterThan(1.2);
    expect(ocean.ferrySpeedMult).toBeGreaterThan(1.2);

    const forge = getDeityModifiers('forge_titan', 2, false);
    expect(forge.goodsOutputMult).toBeGreaterThan(1.2);
    expect(forge.fortHpMult).toBeGreaterThan(1.15);
    expect(forge.combatAtkMult).toBeGreaterThan(1.1);

    const verdant = getDeityModifiers('verdant_shepherd', 2, true);
    expect(verdant.harvestMult).toBeGreaterThan(1.25);
    expect(verdant.smogScrubMult).toBeGreaterThan(1.3);
    expect(verdant.healthBonus).toBeGreaterThan(0);
  });

  it('validates street festival triggers and mega-wonder era gating + deity affinity discounts', () => {
    const civ = makeCiv({ era: 3, deityAspect: 'ocean_sovereign' });
    expect(canTriggerStreetFestival({ faith: STREET_FESTIVAL_FAITH_COST - 1, infiniteMana: false }, civ).ok).toBe(false);
    expect(canTriggerStreetFestival({ faith: STREET_FESTIVAL_FAITH_COST, infiniteMana: false }, civ).ok).toBe(true);
    expect(canTriggerStreetFestival({ faith: 0, infiniteMana: true }, civ).ok).toBe(true);
    expect(canTriggerStreetFestival({ faith: 100, infiniteMana: false }, { ...civ, festivalTimer: 5 }).ok).toBe(false);
    expect(canTriggerStreetFestival({ faith: 100, infiniteMana: false }, { ...civ, festivalCooldown: 5 }).ok).toBe(false);

    const bonuses = computeStreetFestivalBonuses('sun_architect', 40);
    expect(bonuses.goldBonus).toBeGreaterThan(0);
    expect(bonuses.faithBonus).toBeGreaterThan(0);
    expect(bonuses.paradeFloatCount).toBeGreaterThanOrEqual(1);

    const grid = makeGrid(12);
    // Era 3 civ with ocean_sovereign aspect
    const colossusStatus = getMegaWonderUnlockStatus(
      { tiles: grid, infiniteMana: false },
      civ,
      'solar_colossus'
    );
    expect(colossusStatus.unlocked).toBe(true);
    expect(colossusStatus.affinityDiscount).toBe(0);

    const poseidonStatus = getMegaWonderUnlockStatus(
      { tiles: grid, infiniteMana: false },
      civ,
      'poseidon_harbor'
    );
    expect(poseidonStatus.unlocked).toBe(true);
    expect(poseidonStatus.affinityDiscount).toBe(0.2);

    const foundryLocked = getMegaWonderUnlockStatus(
      { tiles: grid, infiniteMana: false },
      civ,
      'titan_foundry'
    );
    expect(foundryLocked.unlocked).toBe(false);
    expect(foundryLocked.eraRequired).toBe(4);

    const treeSandbox = getMegaWonderUnlockStatus(
      { tiles: grid, infiniteMana: true },
      civ,
      'world_tree_sanctum'
    );
    expect(treeSandbox.unlocked).toBe(true);

    // Uniqueness check
    grid[2][2] = makeTile(2, 2, {
      ownerCivId: 1,
      structure: 'solar_colossus',
      multiTileOrigin: { x: 2, y: 2 },
    });
    const duplicate = getMegaWonderUnlockStatus(
      { tiles: grid, infiniteMana: true },
      civ,
      'solar_colossus'
    );
    expect(duplicate.unlocked).toBe(false);
    expect(duplicate.alreadyBuilt).toBe(true);
  });

  it('clamps perkTier (0, 99, NaN) and guards NaN population in deity/festival calculations', () => {
    const t0 = getDeityModifiers('sun_architect', 0, false);
    const t1 = getDeityModifiers('sun_architect', 1, false);
    expect(t0.perkTier).toBe(1);
    expect(t0.faithRateMult).toBe(t1.faithRateMult);

    const t99 = getDeityModifiers('sun_architect', 99, false);
    const t3 = getDeityModifiers('sun_architect', 3, false);
    expect(t99.perkTier).toBe(3);
    expect(t99.faithRateMult).toBe(t3.faithRateMult);

    const tNan = getDeityModifiers('sun_architect', Number.NaN, false);
    expect(tNan.perkTier).toBe(1);
    expect(Number.isFinite(tNan.faithRateMult)).toBe(true);
    expect(Number.isFinite(tNan.knowledgeMult)).toBe(true);
    expect(Number.isFinite(tNan.buildSpeedMult)).toBe(true);
    expect(tNan.faithRateMult).toBe(t1.faithRateMult);

    const festNan = computeStreetFestivalBonuses('verdant_shepherd', Number.NaN);
    expect(Number.isFinite(festNan.goldBonus)).toBe(true);
    expect(Number.isFinite(festNan.faithBonus)).toBe(true);
    expect(Number.isFinite(festNan.healthBonus)).toBe(true);
    expect(festNan.paradeFloatCount).toBe(1);
  });
});

describe('M1 SoundEngine Headless Safety & Controls (audio.ts)', () => {
  it('supports volume clamping, mute toggles, updateMusic, updateAmbience, and all SFX safely in Node', () => {
    const sound = new SoundEngine();
    expect(sound.muted).toBe(false);
    expect(sound.musicMuted).toBe(false);
    expect(sound.sfxMuted).toBe(false);
    expect(sound.masterVolume).toBeGreaterThan(0);
    expect(sound.masterVolume).toBeLessThanOrEqual(1);

    sound.setMasterVolume(-0.5);
    expect(sound.masterVolume).toBe(0);
    sound.setMasterVolume(2.5);
    expect(sound.masterVolume).toBe(1);
    sound.setMasterVolume(Number.NaN);
    expect(sound.masterVolume).toBe(1);
    sound.setMasterVolume(0.45);
    expect(sound.masterVolume).toBe(0.45);

    sound.setMusicMuted(true);
    expect(sound.musicMuted).toBe(true);
    sound.setSfxMuted(true);
    expect(sound.sfxMuted).toBe(true);
    sound.muted = true;
    expect(sound.muted).toBe(true);

    expect(() => {
      sound.updateAmbience(1.1, 0.25, 0.5);
      sound.updateMusic(0.28, 'Spring');
      sound.updateMusic(0.55, 'Summer');
      sound.updateMusic(0.75, 'Autumn');
      sound.updateMusic(0.92, 'Winter');
      sound.updateMusic(0.14, 'Spring');
      sound.playClick();
      sound.playPlace(3);
      sound.playBulldoze();
      sound.playBlessing();
      sound.playThunder();
      sound.playEraAdvance();
      sound.playRoar();
      sound.playAlert();
    }).not.toThrow();
  });

  it('initializes AudioContext on user gesture even when sfxMuted is true and disconnects ephemeral nodes onended', () => {
    const createdOscs: Array<{
      onended: (() => void) | null;
      disconnectCalls: number;
      startCalls: number;
    }> = [];
    const createdBufSources: Array<{
      onended: (() => void) | null;
      disconnectCalls: number;
      startCalls: number;
    }> = [];
    const createdFilters: Array<{ disconnectCalls: number }> = [];
    const createdGains: Array<{ disconnectCalls: number }> = [];

    const makeParam = () => ({
      value: 0,
      setValueAtTime: () => {},
      linearRampToValueAtTime: () => {},
      exponentialRampToValueAtTime: () => {},
      setTargetAtTime: () => {},
    });

    class MockAudioContext {
      public state: AudioContextState = 'running';
      public currentTime = 1.0;
      public sampleRate = 44100;
      public destination = {} as AudioDestinationNode;

      public resume = async () => {};
      public createGain = () => {
        const g = {
          gain: makeParam(),
          connect: () => {},
          disconnectCalls: 0,
          disconnect: () => {
            g.disconnectCalls++;
          },
        };
        createdGains.push(g);
        return g;
      };
      public createBiquadFilter = () => {
        const f = {
          type: 'lowpass',
          frequency: makeParam(),
          Q: makeParam(),
          connect: () => {},
          disconnectCalls: 0,
          disconnect: () => {
            f.disconnectCalls++;
          },
        };
        createdFilters.push(f);
        return f;
      };
      public createOscillator = () => {
        const o = {
          type: 'sine',
          frequency: makeParam(),
          onended: null as (() => void) | null,
          connect: () => {},
          startCalls: 0,
          start: () => {
            o.startCalls++;
          },
          stop: () => {},
          disconnectCalls: 0,
          disconnect: () => {
            o.disconnectCalls++;
          },
        };
        createdOscs.push(o);
        return o;
      };
      public createBuffer = (_ch: number, len: number) => ({
        getChannelData: () => new Float32Array(len),
      });
      public createBufferSource = () => {
        const s = {
          buffer: null,
          loop: false,
          onended: null as (() => void) | null,
          connect: () => {},
          startCalls: 0,
          start: () => {
            s.startCalls++;
          },
          stop: () => {},
          disconnectCalls: 0,
          disconnect: () => {
            s.disconnectCalls++;
          },
        };
        createdBufSources.push(s);
        return s;
      };
    }

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      AudioContext: MockAudioContext,
    };

    try {
      const sound = new SoundEngine();
      // Muting SFX before the first click must NOT block music once a user gesture occurs
      sound.setSfxMuted(true);
      sound.setMusicMuted(false);
      sound.playClick();
      // No SFX oscillator should have been created while sfxMuted is true
      expect(createdOscs.length).toBe(0);

      // Music MUST still play because AudioContext was created & resumed on playClick()
      sound.updateMusic(0.35, 'Spring');
      expect(createdOscs.length).toBeGreaterThanOrEqual(3);
      const musicOscCount = createdOscs.length;
      const musicFilterCount = createdFilters.length;
      // masterGain, sfxGain, musicGain + 1 chord env gain = 4
      expect(createdGains.length).toBe(4);
      const chordEnv = createdGains[3];
      const chordFilter = createdFilters[musicFilterCount - 1];

      // Simulate chord oscillators ending -> every osc, filter, and env disconnects
      for (let i = 0; i < musicOscCount; i++) {
        createdOscs[i].onended?.();
        expect(createdOscs[i].disconnectCalls).toBe(1);
      }
      expect(chordFilter.disconnectCalls).toBe(1);
      expect(chordEnv.disconnectCalls).toBe(1);

      // Now unmute SFX and verify ephemeral SFX nodes disconnect onended
      sound.setSfxMuted(false);
      const beforeClickOsc = createdOscs.length;
      const beforeClickGain = createdGains.length;
      sound.playClick();
      expect(createdOscs.length).toBe(beforeClickOsc + 1);
      expect(createdGains.length).toBe(beforeClickGain + 1);
      createdOscs[beforeClickOsc].onended?.();
      expect(createdOscs[beforeClickOsc].disconnectCalls).toBe(1);
      expect(createdGains[beforeClickGain].disconnectCalls).toBe(1);

      const beforeBuf = createdBufSources.length;
      const beforeFilter = createdFilters.length;
      sound.playBulldoze();
      expect(createdBufSources.length).toBe(beforeBuf + 1);
      createdBufSources[beforeBuf].onended?.();
      expect(createdBufSources[beforeBuf].disconnectCalls).toBe(1);
      expect(createdFilters[beforeFilter].disconnectCalls).toBe(1);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });
});
