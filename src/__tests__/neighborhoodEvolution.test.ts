import { describe, expect, it } from 'vitest';
import { createDefaultBudget, STRUCTURE_DEFS, getStructureDensityTier, getStructureZoneCategory } from '../sim/constants.ts';
import { createDefaultCrisisSettings } from '../sim/crisisSettings.ts';
import {
  DISTRICT_POLICY_DEFS,
  createDefaultDistrictPolicies,
} from '../sim/districts.ts';
import {
  DISTRICT_RENEWAL_GRANT_GOLD_COST,
  canRedevelopTile,
  cloneNeighborhoodReport,
  evaluateNeighborhoods,
  formatNeighborhoodStatusLabel,
  getInclusionaryTaxMult,
  triggerDistrictRenewalGrant,
} from '../sim/neighborhoods.ts';
import {
  ChronicleEntry,
  CityDistrict,
  Civilization,
  Coord,
  EraId,
  StructureType,
  Tile,
  WorldContext,
} from '../types.ts';

function makeTile(x: number, y: number, ownerCivId: number | null = 1): Tile {
  return {
    x,
    y,
    terrain: 'grass',
    elevation: 1,
    moisture: 60,
    fertility: 70,
    resourceNode: 'none',
    resourceAmount: 0,
    ownerCivId,
    zone: 'none',
    zoneDensity: 1,
    structure: 'none',
    structureEra: 2,
    level: 1,
    hp: 0,
    maxHp: 0,
    buildProgress: 100,
    blessedTimer: 0,
    plagueTimer: 0,
    onFire: 0,
    lavaAge: 0,
    variant: 0,
    landValue: 52,
    pollution: 8,
    transitCoverage: 20,
    wasteLoad: 10,
    crimeRisk: 10,
    districtId: null,
  };
}

function makeTestWorld(gridSize = 12) {
  const tiles: Tile[][] = [];
  const civOwnedTiles: Tile[] = [];
  for (let y = 0; y < gridSize; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < gridSize; x++) {
      const t = makeTile(x, y, 1);
      row.push(t);
      civOwnedTiles.push(t);
    }
    tiles.push(row);
  }

  const civ: Civilization = {
    id: 1,
    name: 'Solaris',
    color: '#f59e0b',
    accentColor: '#fef08a',
    era: 4,
    isAlive: true,
    capital: { x: 1, y: 1 },
    cities: [{ x: 1, y: 1 }],
    food: 200,
    wood: 200,
    stone: 200,
    gold: 200,
    knowledge: 400,
    educationLevel: 65,
    health: 82,
    residents: 320,
    population: 320,
    housingCap: 420,
    doctrine: 'balanced',
    autoBuild: false,
    rallyPoint: null,
    avatarUnitId: null,
    wonderBuilt: false,
    taxRate: 9,
    ordinances: {
      transit_subsidy: false,
      clean_air: false,
      night_markets: false,
      free_clinics: false,
    },
    budget: createDefaultBudget(),
    relations: {},
  };

  let idSeq = 1;
  const chronicle: ChronicleEntry[] = [];
  const districts: CityDistrict[] = [];

  const ctx = {
    worldName: 'Test Realm',
    year: 100,
    month: 1,
    // Building age runs on the pace clock (sim/calendar.ts); the visible calendar is irrelevant here.
    paceYear: 100,
    paceMonth: 1,
    yearLengthTicks: 3996,
    calendarTick: 0,
    totalTicks: 10,
    season: 'Spring',
    faith: 100,
    maxFaith: 200,
    infiniteMana: false,
    dayTime: 0.5,
    autoCycleDay: true,
    chosenCivId: 1,
    activeZoneDensity: 2,
    activeRoadStyle: 'street',
    activeMusterRole: 'auto',
    tiles,
    civs: [civ],
    units: [],
    weather: [],
    effects: [],
    chronicle,
    tradeRoutes: [],
    districts,
    transitLines: [],
    activeDistrictId: null,
    relics: [],
    invasions: [],
    victory: null,
    crisisSettings: createDefaultCrisisSettings(),
    history: [],
    nextId: () => idSeq++,
    rng: () => 0.5,
    getCiv: (id: number | null) => (id === civ.id ? civ : undefined),
    addChronicle: (
      text: string,
      severity: 'info' | 'good' | 'warn' | 'urgent',
      focusTile?: Coord
    ) => {
      chronicle.push({ id: idSeq++, text, severity, focusTile });
    },
    addFaith: () => {},
    spendFaith: () => true,
    spawnEffect: () => {},
    spawnUnit: () => {
      throw new Error('unused');
    },
    destroyStructureAt: () => {},
    recalculatePopAndCap: () => {},
  } as unknown as WorldContext;

  const addDistrict = (name: string): CityDistrict => {
    const d: CityDistrict = {
      id: ctx.nextId(),
      civId: civ.id,
      name,
      color: '#38bdf8',
      specialization: 'general',
      policies: createDefaultDistrictPolicies(),
      archTheme: 'auto_era',
    };
    ctx.districts.push(d);
    return d;
  };

  const placeBuilding = (
    x: number,
    y: number,
    st: StructureType,
    districtId: number | null,
    era: EraId = 2
  ): Tile => {
    const t = tiles[y][x];
    const def = STRUCTURE_DEFS[st];
    t.structure = st;
    t.structureEra = era;
    t.zone = getStructureZoneCategory(st);
    t.zoneDensity = getStructureDensityTier(st);
    t.hp = def.maxHp;
    t.maxHp = def.maxHp;
    t.buildProgress = 100;
    t.districtId = districtId;
    return t;
  };

  return { ctx, civ, tiles, civOwnedTiles, chronicle, addDistrict, placeBuilding };
}

describe('Neighborhood Evolution: Heritage Quarters, Gentrification & Urban Blight', () => {
  it('defines all 6 district policies in DISTRICT_POLICY_DEFS and createDefaultDistrictPolicies', () => {
    const defaults = createDefaultDistrictPolicies();
    expect(defaults).toEqual({
      highRiseBan: false,
      ecoDistrict: false,
      freeTransitPass: false,
      taxRelief: false,
      historicPreservation: false,
      inclusionaryZoning: false,
    });

    const keys = [
      'highRiseBan',
      'ecoDistrict',
      'freeTransitPass',
      'taxRelief',
      'historicPreservation',
      'inclusionaryZoning',
    ] as const;
    for (const k of keys) {
      expect(DISTRICT_POLICY_DEFS[k]).toBeDefined();
      expect(DISTRICT_POLICY_DEFS[k].label.length).toBeGreaterThan(3);
      expect(DISTRICT_POLICY_DEFS[k].summary.length).toBeGreaterThan(10);
    }
  });

  it('accrues building age & heritage over years, auto-marks aged buildings historic under historicPreservation, and boosts tourismHeritageMult', () => {
    const { ctx, civ, civOwnedTiles, addDistrict, placeBuilding } = makeTestWorld();
    const oldTown = addDistrict('Old Town Quarter');

    const t1 = placeBuilding(2, 2, 'shrine', oldTown.id, 2);
    const t2 = placeBuilding(3, 2, 'tavern', oldTown.id, 2);
    const t3 = placeBuilding(4, 2, 'market', oldTown.id, 2);
    const t4 = placeBuilding(5, 2, 'townhouse', oldTown.id, 2);
    // Roads/walls should not count as primary buildings
    placeBuilding(2, 3, 'road', oldTown.id, 2);
    placeBuilding(3, 3, 'wall', oldTown.id, 2);

    // Year 100: initialize builtYear on advanceTick
    const initial = evaluateNeighborhoods(ctx, civ, { civOwnedTiles, advanceTick: true });
    expect(t1.builtYear).toBe(100);
    expect(initial.avgBuildingAgeYears).toBe(0);
    expect(initial.heritageScore).toBe(0);
    expect(initial.tourismHeritageMult).toBe(1.0);
    expect(t1.historic).toBeFalsy();

    // Advance 18 years and enable Historic Preservation policy
    ctx.paceYear = 118;
    oldTown.policies.historicPreservation = true;
    const preserved = evaluateNeighborhoods(ctx, civ, { civOwnedTiles, advanceTick: true });
    const distReport = preserved.districtReports.find((d) => d.districtId === oldTown.id)!;

    expect(t1.historic).toBe(true);
    expect(t2.historic).toBe(true);
    expect(t3.historic).toBe(true);
    expect(t4.historic).toBe(true);
    expect(distReport.avgBuildingAgeYears).toBe(18);
    expect(distReport.historicLotCount).toBe(4);
    expect(distReport.heritageScore).toBeGreaterThanOrEqual(48);
    expect(distReport.status).toBe('heritage_quarter');
    expect(distReport.tourismHeritageMult).toBeGreaterThan(1.0);
    expect(distReport.tourismHeritageMult).toBeLessThanOrEqual(1.35);

    // Tourism & Leisure specialization boosts tourismHeritageMult even further
    const baseTourismMult = distReport.tourismHeritageMult;
    oldTown.specialization = 'tourism_leisure';
    const leisureEval = evaluateNeighborhoods(ctx, civ, { civOwnedTiles });
    const leisureDist = leisureEval.districtReports.find((d) => d.districtId === oldTown.id)!;
    expect(leisureDist.tourismHeritageMult).toBeGreaterThan(baseTourismMult);
    expect(leisureDist.tourismHeritageMult).toBeLessThanOrEqual(1.35);
  });

  it('blocks teardown redevelopment via canRedevelopTile on historic tiles and historicPreservation districts', () => {
    const { ctx, addDistrict, placeBuilding, tiles } = makeTestWorld();
    const preservedWard = addDistrict('Heritage Row');
    const regularWard = addDistrict('Modern Ward');
    preservedWard.policies.historicPreservation = true;

    const regularHouse = placeBuilding(1, 1, 'house', regularWard.id, 3);
    expect(canRedevelopTile(ctx, regularHouse)).toBe(true);

    // Individual historic landmark outside a preservation district is protected
    regularHouse.historic = true;
    expect(canRedevelopTile(ctx, regularHouse)).toBe(false);

    // Standing non-historic structure inside historicPreservation district is protected
    const youngVilla = placeBuilding(2, 2, 'villa', preservedWard.id, 3);
    expect(youngVilla.historic).toBeFalsy();
    expect(canRedevelopTile(ctx, youngVilla)).toBe(false);

    // Empty lots and ruins inside historicPreservation district remain buildable/clearable
    const emptyInPreserved = tiles[4][4];
    emptyInPreserved.districtId = preservedWard.id;
    emptyInPreserved.structure = 'none';
    expect(canRedevelopTile(ctx, emptyInPreserved)).toBe(true);

    const ruinsInPreserved = tiles[4][5];
    ruinsInPreserved.districtId = preservedWard.id;
    ruinsInPreserved.structure = 'ruins';
    expect(canRedevelopTile(ctx, ruinsInPreserved)).toBe(true);
  });

  it('triggers affordability_squeeze in high-LV low-transit enclaves and recovers via inclusionaryZoning or high transitCoverage', () => {
    const { ctx, civ, civOwnedTiles, addDistrict, placeBuilding } = makeTestWorld();
    const luxuryWard = addDistrict('Gilded Heights');

    const lots = [
      placeBuilding(1, 1, 'villa', luxuryWard.id, 4),
      placeBuilding(2, 1, 'villa', luxuryWard.id, 4),
      placeBuilding(3, 1, 'office_tower', luxuryWard.id, 4),
      placeBuilding(4, 1, 'emporium', luxuryWard.id, 4),
    ];
    for (const t of lots) {
      t.landValue = 86;
      t.transitCoverage = 8;
    }

    // 1) High LV + low transit + no multi-family + no inclusionary zoning -> affordability_squeeze
    const squeezed = evaluateNeighborhoods(ctx, civ, { civOwnedTiles });
    const sqDist = squeezed.districtReports[0];
    expect(sqDist.affordabilityPct).toBeLessThan(42);
    expect(sqDist.status).toBe('affordability_squeeze');
    expect(sqDist.laborStaffingMult).toBeGreaterThanOrEqual(0.84);
    expect(sqDist.laborStaffingMult).toBeLessThanOrEqual(0.95);
    expect(getInclusionaryTaxMult(luxuryWard)).toBe(1.0);

    // 2) Recover via Inclusionary Zoning (+28 affordability, 0.92x local property tax)
    luxuryWard.policies.inclusionaryZoning = true;
    const withInclusionary = evaluateNeighborhoods(ctx, civ, { civOwnedTiles });
    const incDist = withInclusionary.districtReports[0];
    expect(incDist.affordabilityPct).toBeGreaterThanOrEqual(42);
    expect(incDist.status).toBe('gentrifying');
    expect(incDist.laborStaffingMult).toBeGreaterThanOrEqual(1.02);
    expect(incDist.laborStaffingMult).toBeLessThanOrEqual(1.06);
    expect(getInclusionaryTaxMult(luxuryWard)).toBe(0.92);

    // 3) Disable Inclusionary Zoning, recover instead via strong Transit Coverage (avg >= 45)
    luxuryWard.policies.inclusionaryZoning = false;
    for (const t of lots) {
      t.transitCoverage = 65;
    }
    const withTransit = evaluateNeighborhoods(ctx, civ, { civOwnedTiles });
    const trDist = withTransit.districtReports[0];
    expect(trDist.affordabilityPct).toBeGreaterThanOrEqual(42);
    expect(trDist.status).toBe('gentrifying');
    expect(trDist.laborStaffingMult).toBeGreaterThanOrEqual(1.02);
  });

  it('accumulates blightLevel under heavy pollution/crime/waste into blighted status and decays when cleaned', () => {
    const { ctx, civ, civOwnedTiles, addDistrict, placeBuilding } = makeTestWorld();
    const indWard = addDistrict('Smokestack Flats');

    const b1 = placeBuilding(2, 2, 'factory', indWard.id, 4);
    const b2 = placeBuilding(3, 2, 'house', indWard.id, 4);
    const b3 = placeBuilding(4, 2, 'market', indWard.id, 4);

    b1.pollution = 72;
    b2.wasteLoad = 68;
    b3.crimeRisk = 65;
    for (const b of [b1, b2, b3]) {
      b.landValue = 38;
      b.sanitationCoverage = false;
      b.safetyCoverage = false;
    }

    // 3 advance ticks (+12 each -> 36 >= 35) pushes district into blighted status
    evaluateNeighborhoods(ctx, civ, { civOwnedTiles, advanceTick: true });
    evaluateNeighborhoods(ctx, civ, { civOwnedTiles, advanceTick: true });
    const blighted = evaluateNeighborhoods(ctx, civ, { civOwnedTiles, advanceTick: true });
    const blDist = blighted.districtReports[0];

    expect(b1.blightLevel).toBe(36);
    expect(blDist.blightPct).toBe(36);
    expect(blDist.status).toBe('blighted');
    expect(blDist.laborStaffingMult).toBe(0.86);
    expect(blDist.tourismHeritageMult).toBe(0.9);

    // Cleaning pollution/crime/waste and adding sanitation/ecoDistrict decays blight by 10 per tick
    for (const b of [b1, b2, b3]) {
      b.pollution = 10;
      b.wasteLoad = 10;
      b.crimeRisk = 10;
      b.sanitationCoverage = true;
    }
    indWard.policies.ecoDistrict = true;
    const recovering = evaluateNeighborhoods(ctx, civ, { civOwnedTiles, advanceTick: true });
    expect(b1.blightLevel).toBe(26);
    expect(recovering.districtReports[0].blightPct).toBe(26);
    expect(recovering.districtReports[0].status).not.toBe('blighted');
  });

  it('clears tile blight in relaxed mode when disasters crisis toggle is disabled', () => {
    const { ctx, civ, civOwnedTiles, addDistrict, placeBuilding } = makeTestWorld();
    const ward = addDistrict('Harbor Ward');
    const b1 = placeBuilding(3, 3, 'workshop', ward.id, 3);
    b1.pollution = 80;
    b1.blightLevel = 64;

    ctx.crisisSettings!.disasters = false;
    const relaxed = evaluateNeighborhoods(ctx, civ, { civOwnedTiles, advanceTick: true });

    expect(b1.blightLevel).toBe(0);
    expect(relaxed.blightPct).toBe(0);
    expect(relaxed.districtReports[0].status).toBe('balanced');
  });

  it('validates treasury & executes triggerDistrictRenewalGrant for 55 Gold, clearing blight and lifting landValue', () => {
    const { ctx, civ, chronicle, addDistrict, placeBuilding } = makeTestWorld();
    const ward = addDistrict('East Docks');
    const b1 = placeBuilding(2, 2, 'warehouse', ward.id, 3);
    const b2 = placeBuilding(3, 2, 'tavern', ward.id, 3);
    b1.blightLevel = 55;
    b1.wasteLoad = 60;
    b1.crimeRisk = 45;
    b1.landValue = 42;
    b2.blightLevel = 45;
    b2.wasteLoad = 20;
    b2.crimeRisk = 30;
    b2.landValue = 50;

    // Reject when civ cannot afford 55 Gold
    civ.gold = 30;
    const rejected = triggerDistrictRenewalGrant(ctx, ward.id, civ.id);
    expect(rejected.ok).toBe(false);
    expect(rejected.clearedTiles).toBe(0);
    expect(civ.gold).toBe(30);
    expect(b1.blightLevel).toBe(55);

    // Succeed when funded: deducts 55 Gold, clears blight, lowers waste/crime by 25, boosts LV +8, logs chronicle
    civ.gold = 100;
    const granted = triggerDistrictRenewalGrant(ctx, ward.id, civ.id);
    expect(granted.ok).toBe(true);
    expect(granted.goldCost).toBe(DISTRICT_RENEWAL_GRANT_GOLD_COST);
    expect(granted.clearedTiles).toBe(2);
    expect(civ.gold).toBe(45);
    expect(b1.blightLevel).toBe(0);
    expect(b2.blightLevel).toBe(0);
    expect(b1.wasteLoad).toBe(35);
    expect(b1.crimeRisk).toBe(20);
    expect(b2.wasteLoad).toBe(0);
    expect(b2.crimeRisk).toBe(5);
    expect(b1.landValue).toBe(50);
    expect(b2.landValue).toBe(58);
    expect(chronicle.length).toBe(1);
    expect(civ.neighborhoodReport?.blightPct).toBe(0);

    // Also check cloneNeighborhoodReport and formatNeighborhoodStatusLabel helpers
    const cloned = cloneNeighborhoodReport(civ.neighborhoodReport);
    expect(cloned).toEqual(civ.neighborhoodReport);
    expect(cloned).not.toBe(civ.neighborhoodReport);
    expect(cloned!.districtReports[0]).not.toBe(civ.neighborhoodReport!.districtReports[0]);
    expect(formatNeighborhoodStatusLabel('heritage_quarter')).toBe('Heritage Quarter');
    expect(formatNeighborhoodStatusLabel('affordability_squeeze')).toBe('Affordability Squeeze');

    // Free when infiniteMana is active even with 0 treasury gold
    civ.gold = 0;
    ctx.infiniteMana = true;
    b1.blightLevel = 40;
    const freeGrant = triggerDistrictRenewalGrant(ctx, ward.id, civ.id);
    expect(freeGrant.ok).toBe(true);
    expect(freeGrant.goldCost).toBe(0);
    expect(civ.gold).toBe(0);
    expect(b1.blightLevel).toBe(0);
  });

  it('deduplicates 2x2 multi-tile buildings and syncs historic/blight across footprints with fallback tile scan', () => {
    const { ctx, civ, tiles, addDistrict, placeBuilding } = makeTestWorld();
    const artsWard = addDistrict('Opera Square');
    artsWard.policies.historicPreservation = true;

    // Place a 2x2 museum at (4, 4)..(5, 5)
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const cell = placeBuilding(4 + dx, 4 + dy, 'museum', artsWard.id, 2);
        cell.multiTileOrigin = { x: 4, y: 4 };
        cell.multiTileSize = { w: 2, h: 2 };
      }
    }

    // Initialize builtYear via fallback scan (omitting civOwnedTiles)
    evaluateNeighborhoods(ctx, civ, { advanceTick: true });
    expect(tiles[4][4].builtYear).toBe(100);
    expect(tiles[5][5].builtYear).toBe(100);

    // Advance 15 years: counts as 1 historic lot (not 4) and syncs historic flag across 2x2 footprint
    ctx.paceYear = 115;
    const report = evaluateNeighborhoods(ctx, civ, { advanceTick: true });
    expect(report.historicLotCount).toBe(1);
    expect(tiles[4][4].historic).toBe(true);
    expect(tiles[5][5].historic).toBe(true);
  });
});
