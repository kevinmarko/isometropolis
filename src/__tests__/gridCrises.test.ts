import { describe, expect, it } from 'vitest';
import { createDefaultOrdinances, evaluateCitySystems } from '../sim/citySystems.ts';
import {
  computeCityAttractiveness,
  computeEconomyBreakdown,
  stepCivilizationsTick,
} from '../sim/civAi.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import {
  GRID_PRIORITY_DEFS,
  GRID_PRIORITY_ORDER,
  evaluateUtilityPeakCrises,
} from '../sim/gridCrises.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { ModalsController } from '../ui/modals.ts';
import type { GridPriorityMode, StructureType, Tile } from '../types.ts';
import { MAP_SIZE } from '../types.ts';

function clearTestMap(world: WorldState, civId: number): void {
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.moisture = 50;
      t.fertility = 65;
      t.ownerCivId = civId;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.structure = 'none';
      t.buildProgress = 100;
      t.roadCondition = 100;
      t.pollution = 0;
      t.wasteLoad = 0;
      t.crimeRisk = 0;
      t.plagueTimer = 0;
      t.powered = false;
      t.watered = false;
      t.roadConnected = false;
      t.waterPipe = false;
      t.subwayTunnel = false;
      t.hasSubwayStation = false;
      t.blockaded = false;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }
}

function placeStructure(
  world: WorldState,
  x: number,
  y: number,
  st: StructureType,
  civId: number,
  era: 1 | 2 | 3 = 2
): Tile {
  const t = world.tiles[y][x];
  t.ownerCivId = civId;
  t.structure = st;
  t.structureEra = era;
  t.level = 1;
  t.maxHp = STRUCTURE_DEFS[st].maxHp;
  t.hp = t.maxHp;
  t.buildProgress = 100;
  if (st === 'road' || st === 'bridge') {
    t.roadCondition = 100;
  }
  return t;
}

/**
 * Builds a connected Era 3 marginal grid around (60, 60) with 1 Power Plant (185 MW base cap at era 3,
 * see powerPlantCapacityMw) and ~135 raw power demand units (~73% load in Spring Daytime, ~120% in
 * Winter Night). Before the real-scale rebalance the plant was rated 81 MW and the fixture had 16 urban
 * lots (~60 units); it now has 41 lots so the same Spring/Winter margins hold at the new plant rating.
 */
function buildMarginalEra3Grid(world: WorldState) {
  const civ = world.getChosenCiv();
  for (const other of world.civs) {
    if (other.id !== civ.id) other.isAlive = false;
  }
  clearTestMap(world, civ.id);

  civ.era = 2;
  civ.population = 56;
  civ.residents = 56;
  civ.housingCap = 120;
  civ.food = 240;
  civ.gold = 350;
  civ.health = 84;
  civ.autoBuild = false;
  civ.capital = { x: 60, y: 60 };
  civ.cities = [{ x: 60, y: 60 }];

  // Spine roads along y = 60 and y = 63 from x = 55..72 connected by x = 60
  for (let x = 55; x <= 72; x++) {
    placeStructure(world, x, 60, x === 60 ? 'town_hall' : 'road', civ.id, 3);
    placeStructure(world, x, 63, 'road', civ.id, 3);
  }
  placeStructure(world, 60, 61, 'road', civ.id, 3);
  placeStructure(world, 60, 62, 'road', civ.id, 3);

  // 1 Power Plant + 2 Aqueducts so baseline water is healthy
  placeStructure(world, 56, 59, 'power_plant', civ.id, 3);
  placeStructure(world, 57, 59, 'aqueduct', civ.id, 3);
  placeStructure(world, 58, 59, 'aqueduct', civ.id, 3);

  // 6 Apartments + 5 Factories + 5 Emporiums (16 tier-3 urban lots => ~54 raw units)
  const lots: Array<[number, number, StructureType]> = [
    [61, 59, 'apartment'],
    [62, 59, 'apartment'],
    [63, 59, 'apartment'],
    [64, 59, 'apartment'],
    [65, 59, 'apartment'],
    [66, 59, 'apartment'],
    [61, 61, 'factory'],
    [62, 61, 'factory'],
    [63, 61, 'factory'],
    [64, 61, 'factory'],
    [65, 61, 'factory'],
    [61, 64, 'emporium'],
    [62, 64, 'emporium'],
    [63, 64, 'emporium'],
    [64, 64, 'emporium'],
    [65, 64, 'emporium'],
  ];
  // 25 more tier-3 lots (6 apartments, 12 mixed on y = 62, 7 emporiums), leaving (66..70, 61) free for substations
  for (let x = 67; x <= 72; x++) lots.push([x, 59, 'apartment']);
  for (let x = 61; x <= 72; x++) lots.push([x, 62, x % 2 === 0 ? 'factory' : 'apartment']);
  for (let x = 66; x <= 72; x++) lots.push([x, 64, 'emporium']);
  for (const [lx, ly, st] of lots) {
    placeStructure(world, lx, ly, st, civ.id, 3);
  }

  return civ;
}

class FakeModalDomElement {
  public id = '';
  public tagName = 'DIV';
  public textContent = '';
  public innerHTML = '';
  public className = '';
  public hidden = false;
  public disabled = false;
  public checked = false;
  public value = '';
  public min = '0';
  public max = '100';
  public open = false;
  public returnValue = '';
  public dataset: Record<string, string> = {};
  public parentElement: FakeModalDomElement | null = null;
  public nextSibling: FakeModalDomElement | null = null;
  public children: FakeModalDomElement[] = [];
  public style = {
    width: '',
    background: '',
    borderColor: '',
    marginTop: '',
    flexWrap: '',
    gap: '',
    setProperty: () => {},
  };
  public listeners = new Map<string, Array<(e: unknown) => void>>();

  constructor(id = '', tagName = 'DIV') {
    this.id = id;
    this.tagName = tagName;
  }

  public setAttribute() {}
  public getAttribute() {
    return null;
  }
  public removeAttribute() {}
  public closest(): FakeModalDomElement | null {
    return null;
  }
  public querySelector(): FakeModalDomElement | null {
    return null;
  }
  public querySelectorAll(): FakeModalDomElement[] {
    return [];
  }
  public addEventListener(type: string, fn: (e: unknown) => void) {
    const arr = this.listeners.get(type) ?? [];
    arr.push(fn);
    this.listeners.set(type, arr);
  }
  public dispatchEvent(type: string, event: Record<string, unknown> = {}) {
    for (const fn of this.listeners.get(type) ?? []) {
      fn({ target: this, ...event });
    }
  }
  public appendChild(child: FakeModalDomElement) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  public insertBefore(child: FakeModalDomElement, ref: FakeModalDomElement | null) {
    child.parentElement = this;
    const idx = ref ? this.children.indexOf(ref) : -1;
    if (idx >= 0) this.children.splice(idx, 0, child);
    else this.children.push(child);
    return child;
  }
  public showModal() {
    this.open = true;
  }
  public close(val = '') {
    this.open = false;
    this.returnValue = val;
  }
}

describe('Peak-Load Seasonal & Night Grid Crises, Substation Buffers, and Load-Shedding Policies', () => {
  it('defines all 4 GridPriorityMode policies and transitions marginal Era 3 grids from Spring Day nominal to Winter Night rolling_brownouts', () => {
    expect(GRID_PRIORITY_ORDER).toEqual([
      'balanced',
      'protect_homes',
      'protect_industry',
      'emergency_peaking',
    ]);
    for (const mode of GRID_PRIORITY_ORDER) {
      expect(GRID_PRIORITY_DEFS[mode].id).toBe(mode);
      expect(GRID_PRIORITY_DEFS[mode].label.length).toBeGreaterThan(4);
    }

    const world = new WorldState('living_pantheon', 101);
    const civ = buildMarginalEra3Grid(world);

    // Spring Daytime: 1.0x season, 1.0x day => <= 85% load => 'nominal'
    world.season = 'Spring';
    world.dayTime = 0.45;
    const springSys = evaluateCitySystems(world).get(civ.id)!;
    const springPeak = civ.utilityPeakReport!;

    expect(springSys.powerStageActive).toBe(true);
    expect(springPeak.gridStatus).toBe('nominal');
    expect(springPeak.powerLoadPct).toBeLessThanOrEqual(85);
    expect(springPeak.brownoutBuildingCount).toBe(0);
    expect(springPeak.industrialOutputMult).toBe(1.0);
    expect(springPeak.residentialHealthDelta).toBe(0);

    // Winter Midnight: 1.32x Winter * 1.25x Night = 1.65x surge => 106..135% => 'rolling_brownouts'
    world.season = 'Winter';
    world.dayTime = 0.92;
    const winterSys = evaluateCitySystems(world).get(civ.id)!;
    const winterPeak = civ.utilityPeakReport!;

    expect(winterSys.powerLoadPct).toBe(winterPeak.powerLoadPct);
    expect(winterPeak.powerLoadPct).toBeGreaterThanOrEqual(106);
    expect(winterPeak.powerLoadPct).toBeLessThanOrEqual(135);
    expect(winterPeak.gridStatus).toBe('rolling_brownouts');
    expect(winterPeak.brownoutBuildingCount).toBeGreaterThan(0);
    expect(winterPeak.industrialOutputMult).toBeLessThan(1.0);
    expect(winterPeak.residentialHealthDelta).toBeLessThan(0);

    // Severe overload / zero power plants in Era 3+ triggers 'grid_blackout'
    world.tiles[59][56].structure = 'none';
    evaluateCitySystems(world);
    expect(civ.utilityPeakReport!.gridStatus).toBe('grid_blackout');
    expect(civ.utilityPeakReport!.brownoutBuildingCount).toBeGreaterThan(0);
  });

  it('buffers peak Winter Night surges with completed Substations (+12% each up to +48% cap)', () => {
    const world = new WorldState('living_pantheon', 202);
    const civ = buildMarginalEra3Grid(world);
    world.season = 'Winter';
    world.dayTime = 0.92;

    evaluateCitySystems(world);
    const baseCap = civ.utilityPeakReport!.effectivePowerCap;
    const baseLoad = civ.utilityPeakReport!.powerLoadPct;
    expect(civ.utilityPeakReport!.substationCount).toBe(0);
    expect(civ.utilityPeakReport!.substationBufferBonusPct).toBe(0);
    expect(civ.utilityPeakReport!.gridStatus).toBe('rolling_brownouts');

    // Add 2 completed substations (+24% buffer) -> relieves rolling brownouts into peaking_strain
    placeStructure(world, 66, 61, 'substation', civ.id, 3);
    placeStructure(world, 67, 61, 'substation', civ.id, 3);
    evaluateCitySystems(world);
    expect(civ.utilityPeakReport!.substationCount).toBe(2);
    expect(civ.utilityPeakReport!.substationBufferBonusPct).toBe(24);
    expect(civ.utilityPeakReport!.effectivePowerCap).toBeGreaterThan(baseCap);
    expect(civ.utilityPeakReport!.powerLoadPct).toBeLessThan(baseLoad);
    expect(civ.utilityPeakReport!.gridStatus).toBe('peaking_strain');
    expect(civ.utilityPeakReport!.brownoutBuildingCount).toBe(0);

    // Add 3 more substations (5 total -> capped at +48%, bringing grid all the way to 'nominal')
    placeStructure(world, 68, 61, 'substation', civ.id, 3);
    placeStructure(world, 69, 61, 'substation', civ.id, 3);
    placeStructure(world, 70, 61, 'substation', civ.id, 3);
    const sys = evaluateCitySystems(world).get(civ.id)!;
    expect(civ.utilityPeakReport!.substationCount).toBe(5);
    expect(civ.utilityPeakReport!.substationBufferBonusPct).toBe(48);
    expect(civ.utilityPeakReport!.effectivePowerCap).toBeCloseTo(baseCap * 1.48, 1);
    expect(sys.powerCapacity).toBe(civ.utilityPeakReport!.effectivePowerCap);
    expect(civ.utilityPeakReport!.gridStatus).toBe('nominal');
  });

  it('applies distinct load-shedding trade-offs across protect_homes, protect_industry, and emergency_peaking', () => {
    const world = new WorldState('living_pantheon', 303);
    const civ = buildMarginalEra3Grid(world);
    world.season = 'Winter';
    world.dayTime = 0.92;
    evaluateCitySystems(world);

    const baseCap = civ.utilityPeakReport!.effectivePowerCap;
    const balancedEcon = computeEconomyBreakdown(world, civ);

    // 1. Residential Priority ('protect_homes'): 0 residentialHealthDelta, 0.68..0.82 industrialOutputMult
    expect(world.setGridPriorityMode('protect_homes', civ.id)).toBe(true);
    const homesPeak = civ.utilityPeakReport!;
    expect(homesPeak.priorityMode).toBe('protect_homes');
    expect(homesPeak.gridStatus).toBe('rolling_brownouts');
    expect(homesPeak.residentialHealthDelta).toBe(0);
    expect(homesPeak.industrialOutputMult).toBeGreaterThanOrEqual(0.68);
    expect(homesPeak.industrialOutputMult).toBeLessThanOrEqual(0.82);
    expect(homesPeak.peakingFuelCostGold).toBe(0);
    const homesEcon = computeEconomyBreakdown(world, civ);
    const homesAttract = computeCityAttractiveness(world, civ, homesEcon);

    // 2. Industrial Priority ('protect_industry'): 0.96 industrialOutputMult, -3..-6 residentialHealthDelta
    expect(world.setGridPriorityMode('protect_industry', civ.id)).toBe(true);
    const indPeak = civ.utilityPeakReport!;
    expect(indPeak.priorityMode).toBe('protect_industry');
    expect(indPeak.gridStatus).toBe('rolling_brownouts');
    expect(indPeak.industrialOutputMult).toBe(0.96);
    expect(indPeak.residentialHealthDelta).toBeLessThanOrEqual(-3);
    expect(indPeak.residentialHealthDelta).toBeGreaterThanOrEqual(-6);
    expect(indPeak.peakingFuelCostGold).toBe(0);
    const indEcon = computeEconomyBreakdown(world, civ);
    const indAttract = computeCityAttractiveness(world, civ, indEcon);

    // Industrial priority yields higher wood/stone than residential priority, but lower livability
    expect(indEcon.woodPerTick).toBeGreaterThan(homesEcon.woodPerTick);
    expect(indEcon.stonePerTick).toBeGreaterThan(homesEcon.stonePerTick);
    const homesLivability = homesAttract.pillars.find((p) => p.id === 'livability')!.score;
    const indLivability = indAttract.pillars.find((p) => p.id === 'livability')!.score;
    expect(homesLivability).toBeGreaterThan(indLivability);

    // Verify stepCivilizationsTick applies residentialHealthDelta to civ.health
    const worldHomesTick = WorldState.deserialize(world.serialize());
    worldHomesTick.season = 'Winter';
    worldHomesTick.dayTime = 0.92;
    worldHomesTick.getChosenCiv().health = 85;
    worldHomesTick.setGridPriorityMode('protect_homes');
    stepCivilizationsTick(worldHomesTick);

    const worldIndTick = WorldState.deserialize(world.serialize());
    worldIndTick.season = 'Winter';
    worldIndTick.dayTime = 0.92;
    worldIndTick.getChosenCiv().health = 85;
    worldIndTick.setGridPriorityMode('protect_industry');
    stepCivilizationsTick(worldIndTick);

    expect(worldIndTick.getChosenCiv().health).toBeLessThan(
      worldHomesTick.getChosenCiv().health
    );

    // 3. Emergency Peaking Turbines ('emergency_peaking'): +38% effectivePowerCap & burns treasury Gold/t
    expect(world.setGridPriorityMode('emergency_peaking', civ.id)).toBe(true);
    const peakModeReport = civ.utilityPeakReport!;
    expect(peakModeReport.priorityMode).toBe('emergency_peaking');
    expect(peakModeReport.effectivePowerCap).toBeCloseTo(baseCap * 1.38, 1);
    expect(peakModeReport.gridStatus).not.toBe('rolling_brownouts');
    expect(peakModeReport.brownoutBuildingCount).toBe(0);
    expect(peakModeReport.peakingFuelCostGold).toBeGreaterThanOrEqual(4);

    const peakingEcon = computeEconomyBreakdown(world, civ);
    expect(peakingEcon.goldPerTick).toBeLessThan(balancedEcon.goldPerTick);
  });

  it('triggers summer_drawdown / low_pressure during Summer droughts and relieves pressure with Aqueducts or Utilities budget', () => {
    const world = new WorldState('living_pantheon', 404);
    const civ = buildMarginalEra3Grid(world);

    // Remove aqueducts so water infrastructure is tight. Water is now counted in residents on both sides
    // (it used to compare population against ~22 + 26/aqueduct "facility units", so these toy-scale numbers
    // were 32 residents vs a 31-unit supply); this keeps the same margins at a real town size.
    world.tiles[59][57].structure = 'none';
    world.tiles[59][58].structure = 'none';
    civ.population = 1400;
    civ.residents = 1400;
    // 1 town's wells (1,200) + 1 granary cistern (300) = 1,500 residents: Spring is pressurized
    // (1,330 demand) while Summer (1,708 demand, 1.14x, no aqueduct) triggers drawdown/low_pressure
    placeStructure(world, 57, 59, 'granary', civ.id, 3);

    world.season = 'Spring';
    world.dayTime = 0.45;
    evaluateCitySystems(world);
    expect(civ.utilityPeakReport!.waterStatus).toBe('pressurized');
    expect(civ.utilityPeakReport!.lowPressureBuildingCount).toBe(0);

    // Summer surge (1.22x waterDemandMult) pushes underbuilt water system into low_pressure / summer_drawdown
    world.season = 'Summer';
    evaluateCitySystems(world);
    expect(['summer_drawdown', 'low_pressure']).toContain(civ.utilityPeakReport!.waterStatus);
    expect(civ.utilityPeakReport!.lowPressureBuildingCount).toBeGreaterThan(0);

    // Raising utilities department budget relieves Summer water pressure
    world.setDepartmentBudget(civ.id, 'utilities', 145);
    evaluateCitySystems(world);
    expect(civ.utilityPeakReport!.waterStatus).toBe('pressurized');
    expect(civ.utilityPeakReport!.lowPressureBuildingCount).toBe(0);

    // Reset budget to 100%, confirm Summer drawdown returns, then relieve via Aqueduct construction
    world.setDepartmentBudget(civ.id, 'utilities', 100);
    evaluateCitySystems(world);
    expect(['summer_drawdown', 'low_pressure']).toContain(civ.utilityPeakReport!.waterStatus);

    placeStructure(world, 58, 59, 'aqueduct', civ.id, 3);
    evaluateCitySystems(world);
    expect(civ.utilityPeakReport!.waterStatus).toBe('pressurized');
    expect(civ.utilityPeakReport!.lowPressureBuildingCount).toBe(0);

    // Also test summer_drawdown tier directly with moderate aqueduct coverage
    // (1 town + 1 aqueduct = 2,700 residents: 1,400 people are pressurized, 2,400 are in Summer drawdown;
    // previously 32 vs 44 residents against a ~48-unit supply)
    const drawdownDirect = evaluateUtilityPeakCrises(world, civ, {
      basePowerCapacity: 90,
      powerDemand: 60,
      powerPlants: 1,
      powerStageActive: true,
      buildingsTotal: 18,
      aqueductCount: 1,
      domeCount: 0,
      granaryCount: 0,
      waterPipeCount: 1,
      utilBudgetMult: 1.0,
    });
    civ.population = 2400;
    const modDrawdown = evaluateUtilityPeakCrises(world, civ, {
      basePowerCapacity: 90,
      powerDemand: 60,
      powerPlants: 1,
      powerStageActive: true,
      buildingsTotal: 18,
      aqueductCount: 1,
      domeCount: 0,
      granaryCount: 0,
      waterPipeCount: 1,
      utilBudgetMult: 1.0,
    });
    expect(drawdownDirect.waterStatus).toBe('pressurized');
    expect(modDrawdown.waterStatus).toBe('summer_drawdown');
    expect(modDrawdown.lowPressureBuildingCount).toBeGreaterThan(0);
  });

  it('charges Emergency Peaking fuel against the treasury, only on real overload, and gives no boost when the treasury is empty', () => {
    const world = new WorldState('living_pantheon', 313);
    const civ = buildMarginalEra3Grid(world);

    // No overload (Spring Day ~73% load): peaking burns no fuel and adds no capacity
    world.season = 'Spring';
    world.dayTime = 0.45;
    evaluateCitySystems(world);
    const springBalancedCap = civ.utilityPeakReport!.effectivePowerCap;
    world.setGridPriorityMode('emergency_peaking', civ.id);
    expect(civ.utilityPeakReport!.peakingFuelCostGold).toBe(0);
    expect(civ.utilityPeakReport!.effectivePowerCap).toBe(springBalancedCap);

    // Winter Night overload with an empty treasury: no +38% boost, no fuel bill, same brownouts as balanced
    world.season = 'Winter';
    world.dayTime = 0.92;
    world.setGridPriorityMode('balanced', civ.id);
    const balancedCap = civ.utilityPeakReport!.effectivePowerCap;
    const balancedStatus = civ.utilityPeakReport!.gridStatus;
    expect(balancedStatus).toBe('rolling_brownouts');
    civ.gold = 0;
    world.setGridPriorityMode('emergency_peaking', civ.id);
    const brokePeak = civ.utilityPeakReport!;
    expect(brokePeak.priorityMode).toBe('emergency_peaking');
    expect(brokePeak.peakingFuelCostGold).toBe(0);
    expect(brokePeak.effectivePowerCap).toBe(balancedCap);
    expect(brokePeak.gridStatus).toBe(balancedStatus);

    // With gold in the bank the turbines spin up
    civ.gold = 5000;
    evaluateCitySystems(world);
    const fuel = civ.utilityPeakReport!.peakingFuelCostGold;
    expect(fuel).toBeGreaterThanOrEqual(4);
    expect(civ.utilityPeakReport!.effectivePowerCap).toBeCloseTo(balancedCap * 1.38, 1);

    // Costs above income (every ordinance on, huge per-capita upkeep). Past its first year the player's city has
    // no income floor (sim/runningCosts.ts), so it runs a real deficit, and peaking fuel is billed on top of it.
    const allOrdinances = createDefaultOrdinances();
    for (const k of Object.keys(allOrdinances) as Array<keyof typeof allOrdinances>) {
      allOrdinances[k] = true;
    }
    civ.ordinances = allOrdinances;
    civ.taxRate = 4;
    civ.population = 60000;
    world.setGridPriorityMode('balanced', civ.id);
    civ.cityBills = { startTick: world.totalTicks - 96, strain: 0, income: 0, buildings: 0, roads: 0 };
    const deficitEcon = computeEconomyBreakdown(world, civ);
    expect(deficitEcon.goldPerTick).toBeLessThan(0);
    world.setGridPriorityMode('emergency_peaking', civ.id);
    const peakFuel = civ.utilityPeakReport!.peakingFuelCostGold;
    expect(peakFuel).toBeGreaterThan(0);
    const peakEcon = computeEconomyBreakdown(world, civ);
    // The extra power earns a little back, but never the whole fuel bill: peaking is not free in a deficit.
    expect(peakEcon.goldPerTick).toBeLessThan(deficitEcon.goldPerTick - 1);
    expect(peakEcon.goldPerTick).toBeGreaterThanOrEqual(deficitEcon.goldPerTick - peakFuel - 0.1);
  });

  it('renders #city-grid-priority-section in City Hall and switches priority modes interactively', () => {
    const world = new WorldState('living_pantheon', 505);
    const civ = buildMarginalEra3Grid(world);
    world.season = 'Winter';
    world.dayTime = 0.92;
    evaluateCitySystems(world);

    const elements = new Map<string, FakeModalDomElement>();
    const getEl = (id: string) => {
      let el = elements.get(id);
      if (!el) {
        el = new FakeModalDomElement(id);
        elements.set(id, el);
      }
      return el;
    };
    const prevDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document: unknown }).document = {
      getElementById: (id: string) => getEl(id),
      createElement: (tag: string) => new FakeModalDomElement('', tag.toUpperCase()),
      querySelectorAll: () => [],
      querySelector: () => null,
    };

    try {
      let lastMutatedMsg = '';
      const modals = new ModalsController({
        getState: () => world,
        replaceState: () => {},
        focusTile: () => {},
        onStateMutated: (msg) => {
          if (msg) lastMutatedMsg = msg;
        },
        saveToLocalStorage: () => {},
        loadFromLocalStorage: () => false,
      });

      modals.renderCityHall();
      const gridHtml = getEl('city-grid-priority-section').innerHTML;
      expect(gridHtml).toContain('Peak-Load Grid &amp; Seasonal Pressure');
      expect(gridHtml).toContain('Rolling Brownouts');
      expect(gridHtml).toContain('Winter ×1.32 · Night ×1.25');
      expect(gridHtml).toContain('data-grid-priority="balanced"');
      expect(gridHtml).toContain('data-grid-priority="protect_homes"');
      expect(gridHtml).toContain('data-grid-priority="protect_industry"');
      expect(gridHtml).toContain('data-grid-priority="emergency_peaking"');

      // Simulate clicking a [data-grid-priority="emergency_peaking"] button in City Hall
      const fakeBtn = {
        dataset: { gridPriority: 'emergency_peaking' as GridPriorityMode },
      };
      getEl('city-dialog').dispatchEvent('click', {
        target: {
          closest: (sel: string) =>
            sel.includes('data-grid-priority') ? fakeBtn : null,
        },
      });

      expect(civ.gridPriorityMode).toBe('emergency_peaking');
      expect(lastMutatedMsg).toContain('Emergency Peaking Turbines');
      expect(getEl('city-grid-priority-section').innerHTML).toContain('Peaking Fuel:');
    } finally {
      if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document: unknown }).document = prevDoc;
    }
  });

  it('persists gridPriorityMode & utilityPeakReport across snapshots/serialization and preserves Showcase Metropolis powered tiles', () => {
    const world = new WorldState('living_pantheon', 606);
    const civ = buildMarginalEra3Grid(world);
    world.month = 12;
    world.season = 'Winter';
    world.dayTime = 0.92;
    placeStructure(world, 66, 61, 'substation', civ.id, 3);
    world.setGridPriorityMode('protect_industry', civ.id);

    // Snapshot round-trip
    const snap = world.toSnapshot();
    const snapCiv = snap.civs.find((c) => c.id === civ.id)!;
    expect(snapCiv.gridPriorityMode).toBe('protect_industry');
    expect(snapCiv.utilityPeakReport?.substationBufferBonusPct).toBe(12);

    const restoredSnapWorld = new WorldState('archipelago_realms', 1, true);
    restoredSnapWorld.restoreFromSnapshot(snap, true);
    expect(restoredSnapWorld.getChosenCiv().gridPriorityMode).toBe('protect_industry');
    expect(restoredSnapWorld.getChosenCiv().utilityPeakReport?.priorityMode).toBe(
      'protect_industry'
    );

    // Full serialize() / deserialize() round-trip
    const serialized = world.serialize();
    const deserialized = WorldState.deserialize(serialized);
    const dCiv = deserialized.getChosenCiv();
    expect(dCiv.gridPriorityMode).toBe('protect_industry');
    expect(dCiv.utilityPeakReport).toBeDefined();
    expect(dCiv.utilityPeakReport!.priorityMode).toBe('protect_industry');
    expect(dCiv.utilityPeakReport!.substationCount).toBe(1);
    expect(dCiv.utilityPeakReport!.substationBufferBonusPct).toBe(12);

    // Showcase Metropolis compatibility: all non-road urban structures keep t.powered === true
    const showcase = createShowcaseMetropolis();
    const showCiv = showcase.getChosenCiv();
    let urbanChecked = 0;
    for (const row of showcase.tiles) {
      for (const t of row) {
        if (t.ownerCivId === showCiv.id && t.structure !== 'none' && t.structure !== 'road') {
          urbanChecked++;
          expect(t.powered).toBe(true);
          expect(t.watered).toBe(true);
        }
      }
    }
    expect(urbanChecked).toBeGreaterThan(50);

    evaluateCitySystems(showcase);
    expect(showCiv.utilityPeakReport).toBeDefined();
    expect(showCiv.utilityPeakReport!.substationCount).toBeGreaterThanOrEqual(2);
    expect(showCiv.utilityPeakReport!.substationBufferBonusPct).toBeGreaterThanOrEqual(24);
  });
});
