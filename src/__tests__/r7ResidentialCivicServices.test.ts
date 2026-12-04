import { describe, expect, it } from 'vitest';
import { serviceOverlayTint } from '../render/serviceOverlay.ts';
import { generateOracleReports } from '../sim/advisors.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import {
  computeCityAttractiveness,
  computeDetailedRciDemand,
  computeEconomyBreakdown,
  diagnoseTileUpgrade,
  stepCivilizationsTick,
} from '../sim/civAi.ts';
import { createDefaultDistrictPolicies } from '../sim/districts.ts';
import {
  computeDesirability,
  invalidateDesirabilityCache,
  scoreDesirability,
  type DesirabilityInputs,
} from '../sim/desirability.ts';
import { WorldState } from '../sim/engine.ts';
import {
  SERVICE_LV_DEBT_PER_KIND,
  addFarEducation,
  findServiceGap,
  forecastServiceStation,
  getHealthCoverage,
  getServiceCoverage,
  getServiceLandValueDebtGrid,
  getServiceReach,
  getServiceStrength,
  getStationLoad,
  isResidentialServiceTarget,
} from '../sim/serviceCapacity.ts';
import { evaluateCivWorkforceAndDemographics } from '../sim/workforce.ts';
import { HudView } from '../ui/hud.ts';
import { MAP_SIZE, type CityDistrict, type StructureType, type Tile } from '../types.ts';

const idx = (x: number, y: number): number => y * MAP_SIZE + x;

const NEUTRAL_DESIRABILITY: DesirabilityInputs = {
  landValue: 45,
  pollution: 0,
  noise: 0,
  crime: 0,
  blight: 0,
  transit: 0,
  education: 0,
  health: 0,
  police: 0,
  fire: 0,
  jobAccess: 40,
  customerAccess: 40,
  workerAccess: 40,
  freightAccess: 30,
  demand: 50,
};

function makeCleanWorld(): WorldState {
  const world = new WorldState('living_pantheon', 77);
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  civ.autoBuild = false;
  civ.era = 3;
  world.districts = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = world.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (t.ownerCivId !== null || t.structure !== 'none' || t.zone !== 'none') {
        t.ownerCivId = null;
        t.structure = 'none';
        t.zone = 'none';
        t.zoneDensity = 1;
        t.level = 1;
        t.buildProgress = 0;
        t.hp = 0;
        t.maxHp = 0;
        t.multiTileOrigin = null;
        t.multiTileSize = null;
        t.plagueTimer = 0;
        t.blessedTimer = 0;
        t.wasteLoad = 0;
        t.educationAccess = 0;
        t.safetyCoverage = false;
        t.fireCoverage = false;
        t.districtId = null;
      }
      if (x >= 20 && x <= 140 && y >= 20 && y <= 140) {
        t.elevation = 1;
        t.terrain = 'grass';
        t.moisture = 70;
        t.fertility = 65;
      }
    }
  }
  civ.capital = { x: 40, y: 40 };
  civ.cities = [{ x: 40, y: 40 }];
  return world;
}

function claimRect(world: WorldState, x0: number, y0: number, x1: number, y1: number, civId = world.chosenCivId): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      world.tiles[y][x].ownerCivId = civId;
    }
  }
}

function place(world: WorldState, x: number, y: number, structure: StructureType, extra: Partial<Tile> = {}): Tile {
  const t = world.tiles[y][x];
  t.ownerCivId = world.chosenCivId;
  if (t.elevation <= 0) t.elevation = 1;
  t.terrain = 'grass';
  t.structure = structure;
  t.buildProgress = 100;
  t.level = 1;
  t.hp = 100;
  t.maxHp = 100;
  t.builtYear = 1;
  t.roadConnected = true;
  t.watered = true;
  t.powered = true;
  Object.assign(t, extra);
  return t;
}

describe('R7: Non-Residential Civic Service Exclusion (F2–F6)', () => {
  it('isResidentialServiceTarget accurately separates residential targets from all non-residential tiles', () => {
    for (const st of ['house', 'townhouse', 'villa', 'apartment'] as const) {
      expect(isResidentialServiceTarget({ structure: st, zone: 'none' }), st).toBe(true);
      expect(isResidentialServiceTarget({ structure: st, zone: 'residential' }), st).toBe(true);
    }
    expect(isResidentialServiceTarget({ structure: 'none', zone: 'residential' })).toBe(true);

    const nonResStructures: StructureType[] = [
      'farm',
      'power_plant',
      'gas_plant',
      'wind_turbine',
      'solar_farm',
      'nuclear_plant',
      'market',
      'tavern',
      'bank',
      'emporium',
      'office_tower',
      'lumber_camp',
      'mine',
      'forge',
      'workshop',
      'warehouse',
      'factory',
      'transit_portal',
      'road',
      'town_hall',
      'mayors_manor',
      'barracks',
      'school',
      'academy',
      'university',
      'hospital',
      'landfill',
    ];
    for (const st of nonResStructures) {
      expect(isResidentialServiceTarget({ structure: st, zone: 'none' }), st).toBe(false);
    }
    expect(isResidentialServiceTarget({ structure: 'none', zone: 'commercial' })).toBe(false);
    expect(isResidentialServiceTarget({ structure: 'none', zone: 'industrial' })).toBe(false);
    expect(isResidentialServiceTarget({ structure: 'none', zone: 'none' })).toBe(false);
  });

  it('F3: non-residential housing structures preserve housingCap but incur zero school/hospital load, debt, or gap', () => {
    const world = makeCleanWorld();
    const civ = world.getChosenCiv();
    claimRect(world, 30, 30, 120, 120);

    place(world, 40, 40, 'town_hall');
    const tavern = place(world, 42, 40, 'tavern', { zone: 'commercial' });
    const emporium = place(world, 44, 40, 'emporium', { zone: 'commercial' });
    place(world, 46, 40, 'barracks');
    const farm = place(world, 48, 40, 'farm');
    const power = place(world, 50, 40, 'power_plant');
    const portal = place(world, 52, 40, 'transit_portal');
    const factory = place(world, 54, 40, 'factory', { zone: 'industrial' });
    const comEmpty = world.tiles[40][56];
    comEmpty.zone = 'commercial';
    const indEmpty = world.tiles[40][58];
    indEmpty.zone = 'industrial';

    civ.residents = 40;
    world.recalculatePopAndCap();
    expect(civ.housingCap).toBeGreaterThan(0); // town_hall (8) + tavern (3) + emporium (2) + barracks (3)

    evaluateCitySystems(world);

    // Zero school/hospital gaps or coverage deficits when no residential buildings exist
    expect(findServiceGap(world, civ.id, 'education')).toBeNull();
    expect(findServiceGap(world, civ.id, 'health')).toBeNull();
    expect(getHealthCoverage(world, civ.id)).toBe(1);
    expect(getServiceCoverage(world, civ.id, 'education')).toBe(1);
    expect(getServiceCoverage(world, civ.id, 'health')).toBe(1);

    // Zero education/health strength & reach on non-residential structures and empty C/I zones
    for (const t of [tavern, emporium, farm, power, portal, factory, comEmpty, indEmpty]) {
      expect(getServiceStrength(world, 'education', t.x, t.y)).toBe(0);
      expect(getServiceStrength(world, 'health', t.x, t.y)).toBe(0);
      expect(getServiceReach(world, 'education', t.x, t.y)).toBe('none');
      expect(getServiceReach(world, 'health', t.x, t.y)).toBe('none');
    }

    // LvDebt on tavern (which has housing > 0) charges ONLY police + fire (max 2 * SERVICE_LV_DEBT_PER_KIND)
    const debt = getServiceLandValueDebtGrid(world)!;
    expect(debt[idx(tavern.x, tavern.y)]).toBe(2 * SERVICE_LV_DEBT_PER_KIND);

    // Forecast for hospital/school over non-res-only block sees 0 residents in range
    const hospForecast = forecastServiceStation(world, civ, 'hospital', 43, 40)!;
    expect(hospForecast.residentsInRange).toBe(0);
    expect(hospForecast.load).toBe(0);

    // Now add residential houses far away and a school+hospital near the non-res hub
    place(world, 41, 41, 'school');
    place(world, 43, 41, 'hospital');
    const house1 = place(world, 42, 42, 'house', { zone: 'residential' });
    const farHouse = place(world, 110, 110, 'house', { zone: 'residential' });
    const farResZone = world.tiles[110][112];
    farResZone.zone = 'residential';
    civ.residents = 10;
    evaluateCitySystems(world);

    // Station load for school/hospital counts ONLY residential house1 (cap 6), NOT town_hall/tavern/emporium
    expect(getStationLoad(world, 41, 41)?.load).toBeCloseTo(6);
    expect(getStationLoad(world, 43, 41)?.load).toBeCloseTo(6);
    expect(getServiceStrength(world, 'education', house1.x, house1.y)).toBe(100);
    expect(getServiceStrength(world, 'health', house1.x, house1.y)).toBe(100);
    expect(getServiceStrength(world, 'education', tavern.x, tavern.y)).toBe(0);
    expect(getServiceStrength(world, 'health', tavern.x, tavern.y)).toBe(0);
    expect(getServiceReach(world, 'education', farHouse.x, farHouse.y)).toBe('far');
    expect(getServiceReach(world, 'education', farResZone.x, farResZone.y)).toBe('far');
    expect(getServiceReach(world, 'education', farm.x, farm.y)).toBe('none');

    // addFarEducation skips non-residential tiles and writes > 0 to far residential house/zone
    const eduGrid = new Float32Array(MAP_SIZE * MAP_SIZE);
    addFarEducation(world, eduGrid);
    expect(eduGrid[idx(farm.x, farm.y)]).toBe(0);
    expect(eduGrid[idx(portal.x, portal.y)]).toBe(0);
    expect(eduGrid[idx(farHouse.x, farHouse.y)]).toBeGreaterThan(0);
    expect(eduGrid[idx(farResZone.x, farResZone.y)]).toBeGreaterThan(0);
  });

  it('F4: commercial and industrial desirability exclude schools and hospital factors and inputs', () => {
    const baseCom = scoreDesirability('commercial', NEUTRAL_DESIRABILITY);
    const boostedCom = scoreDesirability('commercial', {
      ...NEUTRAL_DESIRABILITY,
      education: 100,
      health: 100,
    });
    expect(boostedCom.score).toBe(baseCom.score);
    expect(boostedCom.factors.some((f) => f.key === 'schools' || f.key === 'health')).toBe(false);

    const boostedInd = scoreDesirability('industrial', {
      ...NEUTRAL_DESIRABILITY,
      education: 100,
      health: 100,
    });
    expect(boostedInd.factors.some((f) => f.key === 'schools' || f.key === 'health')).toBe(false);

    const baseRes = scoreDesirability('residential', NEUTRAL_DESIRABILITY);
    const boostedRes = scoreDesirability('residential', {
      ...NEUTRAL_DESIRABILITY,
      education: 100,
      health: 100,
    });
    expect(boostedRes.score).toBeGreaterThan(baseRes.score);
    expect(boostedRes.factors.some((f) => f.key === 'schools')).toBe(true);
    expect(boostedRes.factors.some((f) => f.key === 'health')).toBe(true);

    const world = makeCleanWorld();
    claimRect(world, 35, 35, 55, 55);
    place(world, 40, 40, 'town_hall');
    place(world, 42, 40, 'school');
    place(world, 43, 40, 'hospital');
    const comLot = world.tiles[41][42];
    comLot.zone = 'commercial';
    comLot.educationAccess = 95;
    const indLot = world.tiles[41][44];
    indLot.zone = 'industrial';
    indLot.educationAccess = 95;
    const resLot = world.tiles[41][41];
    resLot.zone = 'residential';
    resLot.educationAccess = 95;

    evaluateCitySystems(world);
    invalidateDesirabilityCache();

    const comDes = computeDesirability(world, comLot, 'commercial');
    expect(comDes.inputs.education).toBe(0);
    expect(comDes.inputs.health).toBe(0);
    expect(comDes.factors.some((f) => f.key === 'schools' || f.key === 'health')).toBe(false);

    const indDes = computeDesirability(world, indLot, 'industrial');
    expect(indDes.inputs.education).toBe(0);
    expect(indDes.inputs.health).toBe(0);

    const resDes = computeDesirability(world, resLot, 'residential');
    expect(resDes.inputs.education).toBeGreaterThan(0);
    expect(resDes.inputs.health).toBe(100);
  });

  it('F5: non-residential tiles ignore hospital/school civic aura, hospital care access, waste-plague, and Dean Corvus hospital warnings', () => {
    const world = makeCleanWorld();
    const civ = world.getChosenCiv();
    claimRect(world, 30, 30, 80, 80);

    place(world, 40, 40, 'town_hall');
    place(world, 42, 40, 'hospital');
    place(world, 43, 40, 'school');
    place(world, 41, 41, 'road');
    place(world, 42, 41, 'road');
    place(world, 43, 41, 'road');

    const farm = place(world, 42, 42, 'farm', { level: 2, moisture: 80, fertility: 80 });
    const market = place(world, 43, 42, 'market', { level: 2, moisture: 80, zone: 'commercial' });
    const factory = place(world, 44, 42, 'factory', { level: 2, moisture: 80, zone: 'industrial' });
    place(world, 45, 42, 'granary'); // satisfies supply for Lv.2->Lv.3 check

    // 1. Upgrade aura & diagnostic hints: farm/market/factory next to hospital+school ONLY have hasCivicAura === false
    const farmDiag = diagnoseTileUpgrade(world, farm)!;
    expect(farmDiag.hasCivicAura).toBe(false);
    expect(farmDiag.nextHint).not.toContain('Hospital');
    expect(farmDiag.nextHint).toContain('Lv.3');
    expect(diagnoseTileUpgrade(world, market)!.hasCivicAura).toBe(false);
    expect(diagnoseTileUpgrade(world, factory)!.hasCivicAura).toBe(false);

    // Residential house next to hospital/school DOES get hasCivicAura
    const house = place(world, 41, 42, 'house', { level: 2, moisture: 80, zone: 'residential' });
    expect(diagnoseTileUpgrade(world, house)!.hasCivicAura).toBe(true);

    // 2. Non-residential district care access & Dean Corvus
    const nonResDist: CityDistrict = {
      id: 101,
      civId: civ.id,
      name: 'Agri Belt',
      specialization: 'agri_food',
      color: '#f59e0b',
      policies: createDefaultDistrictPolicies(),
      archTheme: 'auto_era',
    };
    world.districts.push(nonResDist);
    farm.districtId = nonResDist.id;
    market.districtId = nonResDist.id;
    factory.districtId = nonResDist.id;
    // Remove house temporarily to test a purely non-residential city + district
    house.structure = 'none';
    house.zone = 'none';
    house.ownerCivId = null;

    civ.population = 40;
    civ.residents = 40;
    civ.health = 50;
    civ.demographics = {
      youth: 8,
      workingAge: 20,
      seniors: 12,
      youthSharePct: 20,
      workingSharePct: 50,
      seniorSharePct: 30,
      avgCohortAgeYears: 46,
      schoolDemandFactor: 0.72,
      seniorCareDemandFactor: 1.5,
      hospitalAccessPct: 0,
      parkAccessPct: 80,
      transitAccessPct: 80,
      pensionCostGold: 2,
      netPensionBalanceGold: 1,
      districtCohorts: [],
    };
    const ownedTiles: Tile[] = [world.tiles[40][40], world.tiles[40][42], world.tiles[40][43], farm, market, factory];
    const wfRes = evaluateCivWorkforceAndDemographics(
      world,
      civ,
      {
        schools: 1,
        workshops: 0,
        academies: 0,
        universities: 0,
        domes: 0,
        spaceports: 0,
        officeCount: 0,
        mageTowers: 0,
        avgLandValue: 50,
        avgPollution: 0,
        avgCrime: 0,
        transitPct: 80,
        effHealth: 50,
      },
      ownedTiles
    );
    expect(wfRes.demographics.hospitalAccessPct).toBe(0);
    const agriCohort = wfRes.demographics.districtCohorts?.find((d) => d.districtId === nonResDist.id);
    expect(agriCohort).toBeDefined();
    expect(agriCohort!.hospitalAccessPct).toBe(0);

    // No residential tiles -> computeCityAttractiveness emits NO health / service-health / service-education recs
    const econ = computeEconomyBreakdown(world, civ);
    const rci = computeDetailedRciDemand(world, civ, econ.systems);
    const attract = computeCityAttractiveness(world, civ, econ, rci, { plaguedTiles: 0, potentialUtilityBeds: 0 }, { serviceGaps: true });
    expect(attract.recommendations.some((r) => r.id === 'health' || r.id === 'service-health' || r.id === 'service-education')).toBe(false);

    // Dean Corvus does not recommend Hospitals for a non-residential city/district
    const corvus = generateOracleReports(world).find((r) => r.id === 'demographics')!;
    expect(corvus.summary).not.toContain('Hospitals');
    expect(corvus.details.join('\n')).not.toContain('Hospital ');

    // 3. Waste-plague & orthogonal plague spread ignore non-residential structures, affect residential house
    const plagueHouse = place(world, 60, 60, 'house', { zone: 'residential', wasteLoad: 95 });
    const adjFactory = place(world, 61, 60, 'factory', { zone: 'industrial', wasteLoad: 95 });
    const adjMarket = place(world, 60, 61, 'market', { zone: 'commercial', wasteLoad: 95 });
    const adjFarm = place(world, 59, 60, 'farm', { wasteLoad: 95 });
    const adjPower = place(world, 60, 59, 'power_plant', { wasteLoad: 95 });
    // Remove hospitals so plague isn't cured/blocked
    world.tiles[40][42].structure = 'none';
    const origRng = world.rng;
    world.rng = () => 0; // force waste plague + orthogonal spread roll to succeed
    try {
      stepCivilizationsTick(world);
    } finally {
      world.rng = origRng;
    }
    expect(plagueHouse.plagueTimer).toBeGreaterThan(0);
    expect(adjFactory.plagueTimer).toBe(0);
    expect(adjMarket.plagueTimer).toBe(0);
    expect(adjFarm.plagueTimer).toBe(0);
    expect(adjPower.plagueTimer).toBe(0);
    // Reset and verify orthogonal spread from plagueHouse hits adjHouse (when placed adjacent) but never adjFactory
    const spreadHouse = place(world, 60, 62, 'house', { zone: 'residential' });
    plagueHouse.plagueTimer = 5;
    plagueHouse.wasteLoad = 0;
    adjMarket.plagueTimer = 0;
    adjMarket.wasteLoad = 0;
    const origRng2 = world.rng;
    // rng = 0.7 -> dir index 2 ([0, 1] -> (60, 61) adjMarket) if < spreadChance; use 0.05 -> dir [1,0] (adjFactory)
    world.rng = () => 0.05;
    try {
      stepCivilizationsTick(world);
    } finally {
      world.rng = origRng2;
    }
    expect(adjFactory.plagueTimer).toBe(0);
    // Now spread downward [0, 1] into a residential tile at (60, 61)
    place(world, 60, 61, 'house', { zone: 'residential' });
    plagueHouse.plagueTimer = 5;
    const origRng3 = world.rng;
    world.rng = () => 0.05;
    try {
      // Wait: dirs[floor(0.05 * 4)] = dirs[0] = [1, 0], so put a house at (61, 60) to verify residential spread works
      place(world, 61, 60, 'house', { zone: 'residential' });
      stepCivilizationsTick(world);
    } finally {
      world.rng = origRng3;
    }
    expect(world.tiles[60][61].plagueTimer).toBeGreaterThan(0);
    expect(spreadHouse.plagueTimer).toBe(0);
  });

  it('F2 & F6: Living Inspector and 2D Service Overlay exclude school/hospital display on non-residential tiles', () => {
    const world = makeCleanWorld();
    const civ = world.getChosenCiv();
    claimRect(world, 30, 30, 120, 120);

    place(world, 40, 40, 'town_hall');
    place(world, 41, 40, 'fire_station');
    place(world, 42, 40, 'police_station');
    // Distant school and hospital so near tiles have 'far' school/hospital reach
    const school = place(world, 115, 115, 'school');
    const hospital = place(world, 116, 115, 'hospital');

    const dist: CityDistrict = {
      id: 202,
      civId: civ.id,
      name: 'Central Ward',
      specialization: 'general',
      color: '#38bdf8',
      policies: createDefaultDistrictPolicies(),
      archTheme: 'auto_era',
    };
    world.districts.push(dist);

    const house = place(world, 43, 41, 'house', { zone: 'residential', districtId: dist.id, educationAccess: 35 });
    const portal = place(world, 44, 41, 'transit_portal', { districtId: dist.id, educationAccess: 35 });
    const farm = place(world, 45, 41, 'farm', { districtId: dist.id, educationAccess: 35 });
    const power = place(world, 46, 41, 'power_plant', { districtId: dist.id, educationAccess: 35 });
    const market = place(world, 47, 41, 'market', { zone: 'commercial', districtId: dist.id, educationAccess: 35 });
    const factory = place(world, 48, 41, 'factory', { zone: 'industrial', districtId: dist.id, educationAccess: 35 });
    const road = place(world, 49, 41, 'road', { districtId: dist.id, educationAccess: 35 });
    const resZoneOnly = world.tiles[41][50];
    resZoneOnly.zone = 'residential';
    const comZoneOnly = world.tiles[41][51];
    comZoneOnly.zone = 'commercial';
    const indZoneOnly = world.tiles[41][52];
    indZoneOnly.zone = 'industrial';
    const unzonedGrass = world.tiles[41][53];

    civ.residents = 12;
    evaluateCitySystems(world);
    // Ensure districtCohorts exists for inspector Cohort / Care row
    civ.demographics = {
      ...(civ.demographics ?? {
        youth: 3,
        workingAge: 7,
        seniors: 2,
        youthSharePct: 25,
        workingSharePct: 58,
        seniorSharePct: 17,
        avgCohortAgeYears: 36,
        schoolDemandFactor: 0.9,
        seniorCareDemandFactor: 1.05,
        hospitalAccessPct: 10,
        parkAccessPct: 20,
        transitAccessPct: 50,
        pensionCostGold: 0.5,
        netPensionBalanceGold: 0.5,
        districtCohorts: [],
      }),
      districtCohorts: [
        {
          districtId: dist.id,
          districtName: dist.name,
          population: 12,
          cohorts: { youth: 3, workingAge: 7, seniors: 2 },
          seniorSharePct: 17,
          avgCohortAgeYears: 36,
          schoolDemandFactor: 0.9,
          seniorCareDemandFactor: 1.05,
          hospitalAccessPct: 10,
          parkAccessPct: 20,
          transitAccessPct: 50,
        },
      ],
    };

    // F2: HudView Living Inspector
    const partialInspectorEl = { innerHTML: '', textContent: '' };
    const partialHud = Object.assign(Object.create(HudView.prototype), {
      inspectorEl: partialInspectorEl,
    }) as HudView;

    partialHud.updateInspector(house, world, false);
    expect(partialInspectorEl.innerHTML).toContain('🎓');
    expect(partialInspectorEl.innerHTML).toContain('🏥');
    expect(partialInspectorEl.innerHTML).toContain('Cohort / Care');

    for (const nonRes of [portal, farm, power, market, factory, road]) {
      partialHud.updateInspector(nonRes, world, false);
      expect(partialInspectorEl.innerHTML, nonRes.structure).not.toContain('🎓');
      expect(partialInspectorEl.innerHTML, nonRes.structure).not.toContain('🏥');
      expect(partialInspectorEl.innerHTML, nonRes.structure).not.toContain('Cohort / Care');
      expect(partialInspectorEl.innerHTML, nonRes.structure).toContain('🚒Fire');
      expect(partialInspectorEl.innerHTML, nonRes.structure).toContain('🚓Safe');
    }

    // F6: 2D & minimap serviceOverlayTint
    expect(serviceOverlayTint(world, school, 'education')?.level).toBe('station');
    expect(serviceOverlayTint(world, hospital, 'health')?.level).toBe('station');
    expect(serviceOverlayTint(world, house, 'education')).not.toBeNull();
    expect(serviceOverlayTint(world, house, 'health')).not.toBeNull();
    expect(serviceOverlayTint(world, resZoneOnly, 'education')).not.toBeNull();
    expect(serviceOverlayTint(world, resZoneOnly, 'health')).not.toBeNull();

    for (const excluded of [portal, farm, power, market, factory, road, comZoneOnly, indZoneOnly, unzonedGrass]) {
      expect(serviceOverlayTint(world, excluded, 'education'), excluded.structure).toBeNull();
      expect(serviceOverlayTint(world, excluded, 'health'), excluded.structure).toBeNull();
      const allTint = serviceOverlayTint(world, excluded, 'all');
      if (allTint) {
        expect(allTint.kind).not.toBe('education');
        expect(allTint.kind).not.toBe('health');
      }
    }
    expect(serviceOverlayTint(world, market, 'police')?.level).toBe('full');
    expect(serviceOverlayTint(world, market, 'fire')?.level).toBe('full');
  });
});
