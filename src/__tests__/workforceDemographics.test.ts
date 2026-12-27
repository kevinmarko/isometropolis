import { describe, expect, it } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import {
  chooseAiBuild,
  computeCityAttractiveness,
  computeEconomyBreakdown,
  createEmptyCounts,
} from '../sim/civAi.ts';
import { STRUCTURE_DEFS, getFixedMultiTileDims } from '../sim/constants.ts';
import { computeRegionalCompetition } from '../sim/diplomacy.ts';
import { WorldState } from '../sim/engine.ts';
import { applyFlatTaxRate } from '../sim/macroFinance.ts';
import {
  createDefaultDemographics,
  stepWorkforceAndMigrationTick,
  syncCivCohortsToPopulation,
} from '../sim/workforce.ts';
import { EraId, MAP_SIZE, StructureType, Tile, WorldSnapshot } from '../types.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

function clearArena(
  world: WorldState,
  civId: number | null = null,
  elev: 0 | 1 | 2 = 1
): void {
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      t.elevation = elev;
      t.terrain = elev === 0 ? 'water' : 'grass';
      t.moisture = 40;
      t.fertility = 65;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.ownerCivId = civId;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.structure = 'none';
      t.structureEra = 1;
      t.level = 1;
      t.hp = 0;
      t.maxHp = 0;
      t.buildProgress = 100;
      t.waterPipe = false;
      t.subwayTunnel = false;
      t.hasSubwayStation = false;
      t.hasRailCrossing = false;
      t.historic = false;
      t.blockaded = false;
      t.drawbridgeOpen = false;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.districtId = null;
      t.pollution = 0;
      t.crimeRisk = 0;
      t.wasteLoad = 0;
      t.plagueTimer = 0;
      t.transitCoverage = 0;
      t.landValue = 45;
      t.builtYear = world.paceYear;
    }
  }
  world.units = [];
  world.transitLines = [];
  world.tradeRoutes = [];
  world.districts = [];
}

function setStruct(
  world: WorldState,
  ox: number,
  oy: number,
  st: StructureType,
  civId: number,
  era: EraId = 3,
  opts?: { builtYear?: number; districtId?: number | null; transitCoverage?: number }
): Tile {
  const fixed = getFixedMultiTileDims(st);
  const w = fixed ? fixed.w : 1;
  const h = fixed ? fixed.h : 1;
  const def = STRUCTURE_DEFS[st];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const t = world.tiles[oy + dy][ox + dx];
      t.ownerCivId = civId;
      t.structure = st;
      t.structureEra = era;
      t.level = 1;
      t.maxHp = def.maxHp;
      t.hp = def.maxHp;
      t.buildProgress = 100;
      t.powered = true;
      t.watered = true;
      t.waterPipe = st === 'aqueduct' ? true : t.waterPipe;
      t.missingUtility = 'none';
      t.builtYear = opts?.builtYear ?? world.paceYear;
      if (opts?.districtId !== undefined) t.districtId = opts.districtId;
      if (opts?.transitCoverage !== undefined) t.transitCoverage = opts.transitCoverage;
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

function buildBasicHub(
  world: WorldState,
  cx: number,
  cy: number,
  civId: number,
  era: EraId = 3,
  builtYear?: number
): void {
  const civ = world.getCiv(civId)!;
  civ.isAlive = true;
  civ.era = era;
  civ.capital = { x: cx, y: cy };
  civ.cities = [{ x: cx, y: cy }];
  civ.autoBuild = false;
  civ.food = 400;
  civ.wood = 400;
  civ.stone = 400;
  civ.gold = 500;
  for (let y = cy - 4; y <= cy + 4; y++) {
    for (let x = cx - 4; x <= cx + 4; x++) {
      const t = world.tiles[y]?.[x];
      if (t) {
        t.ownerCivId = civId;
        t.builtYear = builtYear ?? world.paceYear;
      }
    }
  }
  setStruct(world, cx, cy, 'town_hall', civId, era, { builtYear });
  for (let x = cx - 3; x <= cx + 3; x++) {
    if (x !== cx) setStruct(world, x, cy, 'road', civId, era, { builtYear });
  }
  setStruct(world, cx - 2, cy - 1, 'aqueduct', civId, era, { builtYear });
  setStruct(world, cx + 2, cy - 1, 'power_plant', civId, era, { builtYear });
  setStruct(world, cx - 1, cy - 1, 'farm', civId, era, { builtYear });
  setStruct(world, cx + 1, cy - 1, 'house', civId, era, { builtYear });
}

describe('R1: Citizen Lifepaths, Skilled Labor & Demographics', () => {
  it('F1: keeps cohorts and workforce tiers synchronized, round-trips snapshots, and migrates legacy saves', () => {
    const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const chosen = world.getChosenCiv();
    const reports = evaluateCitySystems(world);
    const rep = reports.get(chosen.id)!;

    expect(typeof rep.workforce).toBe('number');
    expect(chosen.demographics).toBeDefined();
    expect(chosen.workforce).toBeDefined();
    expect(chosen.migration).toBeDefined();
    expect(rep.demographics).toBeDefined();
    expect(rep.workforceTiers).toBeDefined();
    expect(rep.migration).toBeDefined();

    const d = chosen.demographics!;
    const w = chosen.workforce!;
    expect(d.youth + d.workingAge + d.seniors).toBe(chosen.population);
    expect(w.laborers + w.artisans + w.scholarsEngineers).toBe(d.workingAge);

    // Mutate persistent migration offset and verify snapshot + JSON serialize round-trip
    w.migratedScholars = 3;
    w.migratedArtisans = 2;
    const snap = world.toSnapshot();
    const restoredSnap = new WorldState('living_pantheon', 2026, true);
    restoredSnap.restoreFromSnapshot(snap);
    expect(restoredSnap.getChosenCiv().workforce?.migratedScholars).toBe(3);
    expect(restoredSnap.getChosenCiv().demographics?.youth).toBe(d.youth);

    const serialized = world.serialize();
    const restoredJson = WorldState.deserialize(serialized);
    expect(restoredJson.getChosenCiv().workforce?.migratedArtisans).toBe(2);
    const jd = restoredJson.getChosenCiv().demographics!;
    expect(jd.youth + jd.workingAge + jd.seniors).toBe(restoredJson.getChosenCiv().population);

    // Legacy snapshot migration (missing workforce / demographics / migration)
    const legacy = world.toSnapshot() as WorldSnapshot;
    for (const c of legacy.civs) {
      delete c.workforce;
      delete c.demographics;
      delete c.migration;
    }
    const migrated = WorldState.deserialize(JSON.stringify(legacy));
    const mc = migrated.getChosenCiv();
    expect(mc.demographics).toBeDefined();
    expect(mc.workforce).toBeDefined();
    expect(mc.migration).toBeDefined();
    expect(mc.demographics!.youth + mc.demographics!.workingAge + mc.demographics!.seniors).toBe(
      mc.population
    );
    expect(mc.workforce!.laborers + mc.workforce!.artisans + mc.workforce!.scholarsEngineers).toBe(
      mc.demographics!.workingAge
    );
  });

  it('F2: models the 3-tier workforce pipeline (Laborers -> Artisans -> Scholars & Engineers) and syncs educationLevel', () => {
    const world = cachedWorldFromKey('living_pantheon:2026:norivals', () => new WorldState('living_pantheon', 2026, false, { rivals: false }));
    clearArena(world, null, 1);
    const civ = world.getChosenCiv();
    buildBasicHub(world, 30, 30, civ.id, 3);
    civ.residents = 45;
    civ.population = 45;
    world.recalculatePopAndCap();

    // Baseline: 0 education buildings -> all workingAge remain laborers
    evaluateCitySystems(world);
    const baseWf = civ.workforce!;
    expect(baseWf.laborers).toBe(civ.demographics!.workingAge);
    expect(baseWf.artisans).toBe(0);
    expect(baseWf.scholarsEngineers).toBe(0);

    // Step 1: Add school + workshop -> promotes Laborers to Artisans
    setStruct(world, 28, 31, 'school', civ.id, 3);
    setStruct(world, 29, 31, 'workshop', civ.id, 3);
    evaluateCitySystems(world);
    const artWf = civ.workforce!;
    expect(artWf.artisans).toBeGreaterThan(0);
    expect(artWf.artisanSharePct).toBeGreaterThan(0);
    expect(artWf.scholarsEngineers).toBe(0);

    // Step 2: Add academy + university -> promotes Artisans into Scholars & Engineers, educationLevel >= 58
    setStruct(world, 30, 31, 'academy', civ.id, 3);
    setStruct(world, 31, 31, 'university', civ.id, 3);
    evaluateCitySystems(world);
    const schWf = civ.workforce!;
    expect(schWf.scholarsEngineers).toBeGreaterThan(0);
    expect(schWf.scholarSharePct).toBeGreaterThan(0);
    expect(schWf.laborers + schWf.artisans + schWf.scholarsEngineers).toBe(civ.demographics!.workingAge);
    expect(civ.educationLevel).toBeGreaterThanOrEqual(58);

    // Step 3: Pipeline check — university without school/workshop produces fewer scholars than with school/workshop
    const noFeedWorld = cachedWorldFromKey('living_pantheon:2026:norivals', () => new WorldState('living_pantheon', 2026, false, { rivals: false }));
    clearArena(noFeedWorld, null, 1);
    const nfCiv = noFeedWorld.getChosenCiv();
    buildBasicHub(noFeedWorld, 30, 30, nfCiv.id, 3);
    nfCiv.residents = 45;
    nfCiv.population = 45;
    noFeedWorld.recalculatePopAndCap();
    setStruct(noFeedWorld, 31, 31, 'university', nfCiv.id, 3);
    evaluateCitySystems(noFeedWorld);
    expect(schWf.scholarsEngineers).toBeGreaterThan(nfCiv.workforce!.scholarsEngineers);
  });

  it('F3: high-era buildings suffer staffing bottlenecks and lose gold/lore output when skilled graduates are scarce', () => {
    const setupHighEra = (withEducation: boolean) => {
      const world = cachedWorldFromKey('living_pantheon:2026:norivals', () => new WorldState('living_pantheon', 2026, false, { rivals: false }));
      clearArena(world, null, 1);
      const civ = world.getChosenCiv();
      buildBasicHub(world, 40, 40, civ.id, 3);
      for (let y = 33; y <= 47; y++) {
        for (let x = 33; x <= 47; x++) {
          world.tiles[y][x].ownerCivId = civ.id;
        }
      }
      civ.residents = 140;
      civ.population = 140;
      // Place all 4 high-era bottlenecked structures
      setStruct(world, 37, 41, 'office_tower', civ.id, 3);
      setStruct(world, 38, 41, 'mage_tower', civ.id, 3);
      setStruct(world, 39, 41, 'botanical_dome', civ.id, 3);
      setStruct(world, 42, 41, 'spaceport', civ.id, 3);
      setStruct(world, 38, 42, 'house', civ.id, 3);
      setStruct(world, 39, 42, 'apartment', civ.id, 3);

      if (withEducation) {
        setStruct(world, 36, 38, 'school', civ.id, 3);
        setStruct(world, 37, 38, 'school', civ.id, 3);
        setStruct(world, 38, 38, 'academy', civ.id, 3);
        setStruct(world, 39, 38, 'academy', civ.id, 3);
        setStruct(world, 42, 37, 'university', civ.id, 3);
        setStruct(world, 44, 37, 'university', civ.id, 3);
      }
      const sys = evaluateCitySystems(world).get(civ.id)!;
      const econ = computeEconomyBreakdown(world, civ, sys);
      return { civ, sys, econ };
    };

    const starved = setupHighEra(false);
    const staffed = setupHighEra(true);

    const starvedEntries = starved.civ.workforce!.staffingBottlenecks;
    for (const kind of ['office_tower', 'mage_tower', 'botanical_dome', 'spaceport'] as const) {
      const entry = starvedEntries.find((e) => e.structure === kind)!;
      expect(entry.buildingCount).toBe(1);
      expect(entry.bottlenecked).toBe(true);
      expect(entry.staffingRatio).toBeLessThan(1);
    }
    expect(starved.civ.workforce!.highEraStaffingMult).toBeLessThan(1);
    expect(staffed.civ.workforce!.highEraStaffingMult).toBeGreaterThan(
      starved.civ.workforce!.highEraStaffingMult
    );
    expect(staffed.econ.goldPerTick).toBeGreaterThan(starved.econ.goldPerTick);
    expect(staffed.econ.lorePerTick).toBeGreaterThan(starved.econ.lorePerTick);
  });

  it('F4: high taxes, smog, and housing squeeze cause brain drain while livability & universities poach skilled workers (blocked by war)', () => {
    const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    clearArena(world, null, 1);
    const source = world.civs[0];
    const magnet = world.civs[1];
    world.civs[2].isAlive = false;

    source.relations[magnet.id] = 'neutral';
    magnet.relations[source.id] = 'neutral';

    // Source civ: high tax (16%), factory smog, housing squeeze (pop >= housingCap)
    buildBasicHub(world, 22, 22, source.id, 3);
    for (let y = 16; y <= 28; y++) {
      for (let x = 16; x <= 28; x++) {
        world.tiles[y][x].ownerCivId = source.id;
      }
    }
    setStruct(world, 20, 23, 'school', source.id, 3);
    setStruct(world, 21, 23, 'academy', source.id, 3);
    setStruct(world, 24, 23, 'university', source.id, 3);
    for (let i = 0; i < 6; i++) {
      setStruct(world, 18 + i, 25, 'factory', source.id, 3);
    }
    applyFlatTaxRate(source, 16);
    source.residents = 80;
    source.population = 80;

    // Magnet civ: low tax (5%), parks, hospital, high transit, universities
    buildBasicHub(world, 62, 62, magnet.id, 3);
    for (let y = 56; y <= 68; y++) {
      for (let x = 56; x <= 68; x++) {
        world.tiles[y][x].ownerCivId = magnet.id;
        world.tiles[y][x].transitCoverage = 90;
        world.tiles[y][x].landValue = 82;
      }
    }
    setStruct(world, 60, 63, 'hospital', magnet.id, 3);
    setStruct(world, 61, 63, 'park', magnet.id, 3);
    setStruct(world, 62, 63, 'park', magnet.id, 3);
    setStruct(world, 63, 63, 'school', magnet.id, 3);
    setStruct(world, 64, 63, 'university', magnet.id, 3);
    setStruct(world, 60, 65, 'university', magnet.id, 3);
    for (let i = 0; i < 5; i++) {
      setStruct(world, 58 + i, 66, 'apartment', magnet.id, 3);
    }
    applyFlatTaxRate(magnet, 5);
    magnet.health = 96;
    magnet.residents = 60;
    magnet.population = 60;

    world.recalculatePopAndCap();
    // Ensure housing squeeze on source (population >= housingCap)
    source.residents = Math.max(source.housingCap + 6, 80);
    source.population = source.residents;

    evaluateCitySystems(world);
    expect(source.migration!.pushScore).toBeGreaterThan(30);
    expect(source.migration!.drivers).toContain('high_tax');
    expect(source.migration!.drivers).toContain('smog');
    expect(source.migration!.drivers).toContain('housing_squeeze');
    expect(magnet.migration!.pullScore).toBeGreaterThan(source.migration!.pullScore);
    expect(magnet.migration!.drivers).toContain('university_magnet');

    const srcResBefore = source.residents;
    const magResBefore = magnet.residents;
    const magSkilledBefore = magnet.workforce!.scholarsEngineers + magnet.workforce!.artisans;

    world.stepWorldTick();
    world.stepWorldTick();

    expect(source.migration!.brainDrainOut).toBeGreaterThan(0);
    expect(source.migration!.netSkilledDelta).toBeLessThan(0);
    expect(magnet.migration!.talentInflow).toBeGreaterThan(0);
    expect(magnet.migration!.netSkilledDelta).toBeGreaterThan(0);
    expect(source.residents).toBeLessThan(srcResBefore);
    expect(magnet.residents).toBeGreaterThan(magResBefore);
    const magSkilledAfter = magnet.workforce!.scholarsEngineers + magnet.workforce!.artisans;
    expect(magSkilledAfter).toBeGreaterThan(magSkilledBefore);

    // Skilled migration offsets persist across subsequent evaluateCitySystems calls
    evaluateCitySystems(world);
    expect(magnet.workforce!.scholarsEngineers + magnet.workforce!.artisans).toBeGreaterThanOrEqual(
      magSkilledAfter
    );

    // Diplomacy regionalCompetition reflects poachedWorkersDelta
    const comp = computeRegionalCompetition(world);
    expect(comp.get(magnet.id)!.poachedWorkersDelta).toBeGreaterThan(
      comp.get(source.id)!.poachedWorkersDelta
    );

    // War blocks peaceful poaching between source and magnet
    source.relations[magnet.id] = 'war';
    magnet.relations[source.id] = 'war';
    const preWarMigScholars = magnet.workforce!.migratedScholars ?? 0;
    const preWarMigArtisans = magnet.workforce!.migratedArtisans ?? 0;
    world.stepWorldTick();
    expect(magnet.migration!.talentInflow).toBe(0);
    expect(magnet.workforce!.migratedScholars ?? 0).toBe(preWarMigScholars);
    expect(magnet.workforce!.migratedArtisans ?? 0).toBe(preWarMigArtisans);
  });

  it('F5: ages cohorts via paceYearTicks, shifts aging districts toward senior care, deducts pensions, and preserves !cpu AI build', () => {
    // 1a) End-to-end stepWorldTick aging over 1 pace year (12 ticks at paceYearTicks = 12)
    const agedWorld = cachedWorldFromKey('living_pantheon:2026:norivals', () => new WorldState('living_pantheon', 2026, false, { rivals: false }));
    clearArena(agedWorld, null, 1);
    agedWorld.paceYearTicks = 12;
    agedWorld.paceYear = 40;
    const agedCiv = agedWorld.getChosenCiv();
    buildBasicHub(agedWorld, 30, 30, agedCiv.id, 3, 10);
    for (let i = 0; i < 4; i++) {
      setStruct(agedWorld, 28 + i, 31, 'apartment', agedCiv.id, 3, { builtYear: 10 });
    }
    agedWorld.recalculatePopAndCap();
    agedCiv.residents = agedCiv.housingCap;
    agedCiv.population = agedCiv.housingCap;
    agedWorld.recalculatePopAndCap();
    evaluateCitySystems(agedWorld);
    const startSeniors = agedCiv.demographics!.seniors;
    const startAge = agedCiv.demographics!.avgCohortAgeYears;
    for (let i = 0; i < 12; i++) {
      agedWorld.stepWorldTick();
    }
    expect(agedCiv.demographics!.avgCohortAgeYears - startAge).toBeGreaterThan(0.5);
    expect(agedCiv.demographics!.seniors - startSeniors).toBeGreaterThanOrEqual(1);

    // 1b) Exact paceYearTicks scaling parity (12 ticks at paceYearTicks=12 vs 96 ticks at paceYearTicks=96)
    const runAgingStepParity = (paceYearTicks: number) => {
      const w = cachedWorldFromKey('living_pantheon:2026:norivals', () => new WorldState('living_pantheon', 2026, false, { rivals: false }));
      clearArena(w, null, 1);
      w.paceYearTicks = paceYearTicks;
      w.paceYear = 40;
      const civ = w.getChosenCiv();
      buildBasicHub(w, 30, 30, civ.id, 3, 10);
      for (let i = 0; i < 4; i++) {
        setStruct(w, 28 + i, 31, 'apartment', civ.id, 3, { builtYear: 10 });
      }
      w.recalculatePopAndCap();
      civ.residents = civ.housingCap;
      civ.population = civ.housingCap;
      w.recalculatePopAndCap();
      const sysMap = evaluateCitySystems(w);
      const s0 = civ.demographics!.seniors;
      const a0 = civ.demographics!.avgCohortAgeYears;
      for (let i = 0; i < paceYearTicks; i++) {
        stepWorkforceAndMigrationTick(w, sysMap);
      }
      return {
        seniorsGain: civ.demographics!.seniors - s0,
        ageGain: civ.demographics!.avgCohortAgeYears - a0,
      };
    };

    const fastPace = runAgingStepParity(12);
    const prodPace = runAgingStepParity(96);
    expect(fastPace.seniorsGain).toBeGreaterThanOrEqual(1);
    expect(prodPace.seniorsGain).toBe(fastPace.seniorsGain);
    expect(Math.abs(fastPace.ageGain - prodPace.ageGain)).toBeLessThan(0.05);

    // 2) Aging district demand shift (school -> hospital/park/transit) & senior care impact on livability/health
    const setupDistrictCare = (oldDistrict: boolean, withSeniorCare: boolean) => {
      const w = cachedWorldFromKey('living_pantheon:2026:norivals', () => new WorldState('living_pantheon', 2026, false, { rivals: false }));
      clearArena(w, null, 1);
      w.paceYear = 50;
      const civ = w.getChosenCiv();
      const d = w.createDistrict(civ.id, oldDistrict ? 'Old Quarter' : 'New Suburb');
      const builtYear = oldDistrict ? 15 : 50;
      buildBasicHub(w, 40, 40, civ.id, 3, builtYear);
      for (let y = 36; y <= 44; y++) {
        for (let x = 36; x <= 44; x++) {
          w.tiles[y][x].ownerCivId = civ.id;
          w.tiles[y][x].districtId = d.id;
          w.tiles[y][x].builtYear = builtYear;
        }
      }
      setStruct(w, 40, 41, 'house', civ.id, 3, { builtYear, districtId: d.id });
      setStruct(w, 41, 41, 'house', civ.id, 3, { builtYear, districtId: d.id });
      setStruct(w, 42, 41, 'townhouse', civ.id, 3, { builtYear, districtId: d.id });

      if (withSeniorCare) {
        setStruct(w, 39, 41, 'hospital', civ.id, 3, { builtYear, districtId: d.id });
        setStruct(w, 39, 42, 'park', civ.id, 3, { builtYear, districtId: d.id });
        setStruct(w, 41, 42, 'metro_station', civ.id, 3, { builtYear, districtId: d.id });
        // A lone station is not a service: connect it to a second station by tunnel so it sits on an operating line.
        setStruct(w, 43, 42, 'metro_station', civ.id, 3, { builtYear, districtId: d.id });
        w.tiles[42][42].subwayTunnel = true;
      }
      civ.residents = 100;
      civ.population = 100;
      if (oldDistrict) {
        civ.demographics = {
          ...createDefaultDemographics(100, 4),
          youth: 12,
          workingAge: 43,
          seniors: 45,
        };
      }
      w.recalculatePopAndCap();
      const sys = evaluateCitySystems(w).get(civ.id)!;
      const attract = computeCityAttractiveness(w, civ);
      return { w, civ, sys, attract };
    };

    const young = setupDistrictCare(false, false);
    const oldUnserved = setupDistrictCare(true, false);
    const oldServed = setupDistrictCare(true, true);

    const oldDc = oldUnserved.sys.demographics!.districtCohorts![0];
    const youngDc = young.sys.demographics!.districtCohorts![0];
    expect(oldDc.schoolDemandFactor).toBeLessThan(1);
    expect(oldDc.schoolDemandFactor).toBeLessThan(youngDc.schoolDemandFactor);
    expect(oldDc.seniorCareDemandFactor).toBeGreaterThan(1);
    expect(oldDc.seniorCareDemandFactor).toBeGreaterThan(youngDc.seniorCareDemandFactor);

    expect(oldServed.sys.demographics!.hospitalAccessPct).toBeGreaterThan(
      oldUnserved.sys.demographics!.hospitalAccessPct
    );
    expect(oldServed.sys.demographics!.parkAccessPct).toBeGreaterThan(
      oldUnserved.sys.demographics!.parkAccessPct
    );
    expect(oldServed.sys.demographics!.transitAccessPct).toBeGreaterThan(
      oldUnserved.sys.demographics!.transitAccessPct
    );
    expect(oldServed.attract.score).toBeGreaterThan(oldUnserved.attract.score);
    oldUnserved.w.stepWorldTick();
    oldServed.w.stepWorldTick();
    expect(oldServed.civ.health).toBeGreaterThan(oldUnserved.civ.health);

    // 3) Pension fiscal impact: high-seniors city pays higher pensionCostGold & earns less goldPerTick
    const youngEcon = computeEconomyBreakdown(young.w, young.civ, young.sys);
    const oldEcon = computeEconomyBreakdown(oldUnserved.w, oldUnserved.civ, oldUnserved.sys);
    expect(oldUnserved.sys.demographics!.pensionCostGold).toBeGreaterThan(
      young.sys.demographics!.pensionCostGold
    );
    expect(oldUnserved.sys.demographics!.netPensionBalanceGold).toBeLessThan(0);
    expect(young.sys.demographics!.netPensionBalanceGold).toBeGreaterThan(0);
    expect(oldEcon.goldPerTick).toBeLessThan(youngEcon.goldPerTick);

    // 4) Player auto-build (!cpu) is completely unaffected by demographic aging
    const stat = createEmptyCounts();
    stat.farms = 6;
    stat.schools = 1;
    stat.hospitals = 1;
    stat.barracks = 1;
    const playerYoungPick = chooseAiBuild(young.w, young.civ, stat, young.sys, 10, {
      computer: false,
      tick: 1,
    });
    const playerOldPick = chooseAiBuild(oldUnserved.w, oldUnserved.civ, stat, oldUnserved.sys, 10, {
      computer: false,
      tick: 1,
    });
    expect(playerOldPick).toBe(playerYoungPick);
  });

  it('F2/F3 regression: unfinished blueprints (buildProgress < 80) do not promote tiers or bottleneck completed high-era structures', () => {
    const world = cachedWorldFromKey('living_pantheon:2026:norivals', () => new WorldState('living_pantheon', 2026, false, { rivals: false }));
    clearArena(world, null, 1);
    const civ = world.getChosenCiv();
    buildBasicHub(world, 30, 30, civ.id, 3);
    for (let y = 24; y <= 38; y++) {
      for (let x = 24; x <= 38; x++) {
        world.tiles[y][x].ownerCivId = civ.id;
      }
    }
    civ.residents = 60;
    civ.population = 60;
    world.recalculatePopAndCap();

    // Unbuilt school/academy/university/botanical_dome blueprints (buildProgress = 10) must not mint skilled workers
    const unbuiltSchool = setStruct(world, 28, 31, 'school', civ.id, 3);
    unbuiltSchool.buildProgress = 10;
    const unbuiltAcademy = setStruct(world, 29, 31, 'academy', civ.id, 3);
    unbuiltAcademy.buildProgress = 10;
    const unbuiltUni = setStruct(world, 32, 31, 'university', civ.id, 3);
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        world.tiles[31 + dy][32 + dx].buildProgress = 10;
      }
    }
    expect(unbuiltUni.buildProgress).toBe(10);
    const unbuiltDome = setStruct(world, 26, 33, 'botanical_dome', civ.id, 3);
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        world.tiles[33 + dy][26 + dx].buildProgress = 10;
      }
    }
    expect(unbuiltDome.buildProgress).toBe(10);

    evaluateCitySystems(world);
    expect(civ.workforce!.artisanCapacity).toBe(0);
    expect(civ.workforce!.scholarCapacity).toBe(0);
    expect(civ.workforce!.artisans).toBe(0);
    expect(civ.workforce!.scholarsEngineers).toBe(0);

    // Complete school + university, plus a completed spaceport -> spaceport is 100% staffed
    unbuiltSchool.buildProgress = 100;
    unbuiltAcademy.buildProgress = 100;
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        world.tiles[31 + dy][32 + dx].buildProgress = 100;
      }
    }
    setStruct(world, 34, 34, 'spaceport', civ.id, 3);
    evaluateCitySystems(world);
    expect(civ.workforce!.artisans).toBeGreaterThan(0);
    expect(civ.workforce!.scholarsEngineers).toBeGreaterThan(0);
    const spaceBefore = civ.workforce!.staffingBottlenecks.find((b) => b.structure === 'spaceport')!;
    expect(spaceBefore.staffingRatio).toBe(1);

    // Adding unbuilt office_tower blueprints (buildProgress = 10) must NOT drag down the completed spaceport
    for (let i = 0; i < 5; i++) {
      const bp = setStruct(world, 25 + i, 36, 'office_tower', civ.id, 3);
      bp.buildProgress = 10;
    }
    evaluateCitySystems(world);
    const spaceAfterBp = civ.workforce!.staffingBottlenecks.find((b) => b.structure === 'spaceport')!;
    const officeBp = civ.workforce!.staffingBottlenecks.find((b) => b.structure === 'office_tower')!;
    expect(officeBp.buildingCount).toBe(0);
    expect(spaceAfterBp.staffingRatio).toBe(1);
    expect(civ.workforce!.highEraStaffingMult).toBe(1);

    // Completing those 5 office_towers DOES trigger staffing bottlenecks
    for (let i = 0; i < 5; i++) {
      world.tiles[36][25 + i].buildProgress = 100;
    }
    evaluateCitySystems(world);
    const officeDone = civ.workforce!.staffingBottlenecks.find((b) => b.structure === 'office_tower')!;
    expect(officeDone.buildingCount).toBe(5);
    expect(officeDone.bottlenecked).toBe(true);
    expect(civ.workforce!.highEraStaffingMult).toBeLessThan(1);
  });

  it('F1/F4 regression: syncCivCohortsToPopulation sanitizes NaN/Infinity workforce fields and keeps avgCohortAgeYears smooth during brain drain', () => {
    const world = cachedWorldFromKey('living_pantheon:2026:norivals', () => new WorldState('living_pantheon', 2026, false, { rivals: false }));
    clearArena(world, null, 1);
    const civ = world.getChosenCiv();
    buildBasicHub(world, 30, 30, civ.id, 3);
    civ.residents = 40;
    civ.population = 40;
    world.recalculatePopAndCap();
    evaluateCitySystems(world);

    // Corrupt workforce tiers with NaN / Infinity and verify syncCivCohortsToPopulation sanitizes cleanly
    civ.workforce!.scholarsEngineers = Number.NaN;
    civ.workforce!.artisans = Number.POSITIVE_INFINITY;
    civ.workforce!.laborers = Number.NaN;
    syncCivCohortsToPopulation(civ);
    expect(Number.isFinite(civ.workforce!.scholarsEngineers)).toBe(true);
    expect(Number.isFinite(civ.workforce!.artisans)).toBe(true);
    expect(Number.isFinite(civ.workforce!.laborers)).toBe(true);
    expect(Number.isFinite(civ.workforce!.scholarSharePct)).toBe(true);
    expect(Number.isFinite(civ.workforce!.artisanSharePct)).toBe(true);
    expect(
      civ.workforce!.laborers + civ.workforce!.artisans + civ.workforce!.scholarsEngineers
    ).toBe(civ.demographics!.workingAge);

    // Active brain drain over 15 ticks must not cause a multi-year single-tick avgCohortAgeYears snapback
    world.paceYearTicks = 12;
    civ.residents = 40;
    civ.population = 40;
    world.recalculatePopAndCap();
    civ.housingCap = 18;
    applyFlatTaxRate(civ, 16);
    const sysMap = evaluateCitySystems(world);
    let prevAge = civ.demographics!.avgCohortAgeYears;
    let totalDrain = 0;
    for (let t = 0; t < 15; t++) {
      stepWorkforceAndMigrationTick(world, sysMap);
      totalDrain += civ.migration!.brainDrainOut;
      const nextAge = civ.demographics!.avgCohortAgeYears;
      expect(Number.isFinite(nextAge)).toBe(true);
      expect(Math.abs(nextAge - prevAge)).toBeLessThan(1.5);
      prevAge = nextAge;
    }
    expect(totalDrain).toBeGreaterThan(0);
  });
});
