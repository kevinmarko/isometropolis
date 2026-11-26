import { describe, expect, it } from 'vitest';
import { createDefaultOrdinances, evaluateCitySystems } from '../sim/citySystems.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { CRISIS_DEFS, createDefaultCrisisSettings } from '../sim/crisisSettings.ts';
import {
  EMERGENCY_MODE_DEFS,
  EMERGENCY_MODE_ORDER,
  cloneHazardReport,
  CONTAGION_HOSPITAL_RADIUS,
  CONTAGION_MAX_SPREADS_PER_OUTBREAK,
  NATURAL_STORM_GRACE_TICKS,
  NATURAL_STORM_TICKS,
  evaluateHazardResilience,
  getEmergencyModeUpkeepGold,
  isValidEmergencyResponseMode,
  stepCascadingDisastersTick,
  stepNaturalStormsTick,
} from '../sim/disasters.ts';
import { plagueHealthPenalty } from '../sim/civAi.ts';
import { stepElementsTick } from '../sim/elements.ts';
import { WorldState } from '../sim/engine.ts';
import { evaluateUtilityPeakCrises } from '../sim/gridCrises.ts';
import type { StructureType, Tile, TransitLine } from '../types.ts';
import { MAP_SIZE } from '../types.ts';

function clearTestMap(world: WorldState, civId: number): void {
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.moisture = 50;
      t.fertility = 65;
      t.ownerCivId = null;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.structure = 'none';
      t.buildProgress = 100;
      t.blessedTimer = 0;
      t.plagueTimer = 0;
      t.floodTimer = 0;
      t.onFire = 0;
      t.fireCoverage = false;
      t.powered = false;
      t.watered = false;
      t.roadConnected = false;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      if (x >= 40 && x <= 90 && y >= 40 && y <= 90) {
        t.ownerCivId = civId;
      }
    }
  }
}

function placeStructure(
  world: WorldState,
  x: number,
  y: number,
  st: StructureType,
  civId: number,
  era: 1 | 2 | 3 | 4 | 5 = 3
): Tile {
  const t = world.tiles[y][x];
  t.ownerCivId = civId;
  t.structure = st;
  t.structureEra = era;
  t.level = 1;
  t.maxHp = STRUCTURE_DEFS[st].maxHp;
  t.hp = t.maxHp;
  t.buildProgress = 100;
  return t;
}

describe('Cascading Disasters, Flood Engineering & Emergency Response', () => {
  it('exports all EmergencyResponseMode definitions, upkeep, and hazard report cloning', () => {
    expect(EMERGENCY_MODE_ORDER).toEqual([
      'standby',
      'flood_mobilization',
      'quarantine_protocol',
      'fire_brigade_surge',
    ]);
    expect(EMERGENCY_MODE_DEFS.standby.baseUpkeepGold).toBe(0);
    expect(EMERGENCY_MODE_DEFS.flood_mobilization.baseUpkeepGold).toBe(8);
    expect(EMERGENCY_MODE_DEFS.quarantine_protocol.baseUpkeepGold).toBe(10);
    expect(EMERGENCY_MODE_DEFS.fire_brigade_surge.baseUpkeepGold).toBe(9);

    for (const mode of EMERGENCY_MODE_ORDER) {
      expect(isValidEmergencyResponseMode(mode)).toBe(true);
      expect(EMERGENCY_MODE_DEFS[mode].id).toBe(mode);
      expect(EMERGENCY_MODE_DEFS[mode].label.length).toBeGreaterThan(4);
    }
    expect(isValidEmergencyResponseMode('martial_law')).toBe(false);
    expect(isValidEmergencyResponseMode(null)).toBe(false);

    expect(getEmergencyModeUpkeepGold({ population: 500 }, 'standby')).toBe(0);
    expect(getEmergencyModeUpkeepGold({ population: 500 }, undefined)).toBe(0);
    expect(getEmergencyModeUpkeepGold({ population: 500 }, 'quarantine_protocol')).toBe(10 + 10);
    // PR #29 review #6: no summary advertises an effect the sim never applies
    expect(EMERGENCY_MODE_DEFS.quarantine_protocol.summary).not.toMatch(/ridership/i);

    // PR #29 review #9: the 'disasters' switch says what it covers (the internal key is unchanged)
    expect(CRISIS_DEFS.disasters.id).toBe('disasters');
    expect(CRISIS_DEFS.disasters.label).toMatch(/Disasters.*Plague.*Blight/);
    for (const hazard of [/plague/i, /contagion/i, /Council Crisis/, /flood/i, /blight/i, /substation/i, /upkeep/i]) {
      expect(CRISIS_DEFS.disasters.summary).toMatch(hazard);
    }

    expect(cloneHazardReport(undefined)).toBeUndefined();
    const original = {
      civId: 1,
      emergencyMode: 'flood_mobilization' as const,
      floodResiliencePct: 75,
      seawallProtectedTiles: 6,
      vulnerableLowlandTiles: 8,
      activeFloodedTiles: 2,
      epidemicRiskPct: 30,
      activePlagueTiles: 1,
      substationOutageTicks: 2,
      mobilizationUpkeepGold: 12,
    };
    const cloned = cloneHazardReport(original);
    expect(cloned).toEqual(original);
    expect(cloned).not.toBe(original);
  });

  it('inundates unprotected coastal lowlands under storms/tornadoes and decays floodTimer across element ticks', () => {
    const world = new WorldState('living_pantheon', 42);
    const civ = world.getChosenCiv();
    clearTestMap(world, civ.id);
    world.weather = [];

    // Carve a shoreline along y = 50 (water), leaving y = 51..52 as vulnerable elevation=1 coastal lowland
    const coastalTiles: Tile[] = [];
    for (let x = 55; x <= 60; x++) {
      const waterTile = world.tiles[50][x];
      waterTile.elevation = 0;
      waterTile.terrain = 'water';
      waterTile.ownerCivId = null;

      const houseTile = placeStructure(world, x, 51, 'house', civ.id, 3);
      coastalTiles.push(houseTile);
    }

    const beforeRep = evaluateHazardResilience(world, civ, { civOwnedTiles: coastalTiles });
    expect(beforeRep.vulnerableLowlandTiles).toBe(6);
    expect(beforeRep.seawallProtectedTiles).toBe(0);
    expect(beforeRep.floodResiliencePct).toBe(0);
    expect(beforeRep.activeFloodedTiles).toBe(0);

    // Spawn an active storm centered over the unprotected shore
    world.weather.push({
      id: world.nextId(),
      type: 'storm',
      x: 57.5,
      y: 51.5,
      vx: 0,
      vy: 0,
      radius: 4,
      duration: 10,
      maxDuration: 10,
    });

    stepElementsTick(world);

    const floodedAfterStorm = coastalTiles.filter((t) => (t.floodTimer ?? 0) > 0);
    expect(floodedAfterStorm.length).toBeGreaterThan(0);
    for (const ft of floodedAfterStorm) {
      expect(ft.floodTimer).toBe(3);
      expect(ft.hp).toBe(ft.maxHp - 6);
    }

    const duringRep = evaluateHazardResilience(world, civ, { civOwnedTiles: coastalTiles });
    expect(duringRep.activeFloodedTiles).toBe(floodedAfterStorm.length);

    // Clear weather and verify floodTimer counts down 3 -> 2 -> 1 -> 0 over 3 ticks
    world.weather = [];
    stepElementsTick(world);
    expect(floodedAfterStorm[0].floodTimer).toBe(2);
    stepElementsTick(world);
    expect(floodedAfterStorm[0].floodTimer).toBe(1);
    stepElementsTick(world);
    expect(floodedAfterStorm[0].floodTimer).toBe(0);
  });

  it('shields coastal lowlands with Quays, Canals, Poseidon Harbor, upland forest watersheds, and flood_mobilization', () => {
    const world = new WorldState('living_pantheon', 77);
    const civ = world.getChosenCiv();
    clearTestMap(world, civ.id);
    world.weather = [];
    civ.population = 200;

    // Shoreline at y = 60, single coastal lowland strip at y = 61..62 across three test sectors:
    // Sector A (x = 45..46): Quay / Canal protection (r <= 3)
    // Sector B (x = 60..61): Upland forest watershed protection (>= 2 forest tiles at elevation >= 2 within r <= 4)
    // Sector C (x = 75..76): Poseidon Harbor protection (r <= 6)
    const sectorA: Tile[] = [];
    const sectorB: Tile[] = [];
    const sectorC: Tile[] = [];

    for (const x of [45, 46, 60, 61, 75, 76]) {
      world.tiles[60][x].elevation = 0;
      world.tiles[60][x].terrain = 'water';
      world.tiles[60][x].ownerCivId = null;
    }

    sectorA.push(placeStructure(world, 45, 61, 'house', civ.id, 3));
    sectorA.push(placeStructure(world, 46, 62, 'house', civ.id, 3));

    sectorB.push(placeStructure(world, 60, 61, 'house', civ.id, 3));
    sectorB.push(placeStructure(world, 61, 61, 'house', civ.id, 3));

    sectorC.push(placeStructure(world, 75, 61, 'house', civ.id, 3));
    sectorC.push(placeStructure(world, 76, 61, 'house', civ.id, 3));

    const allTestTiles = [...sectorA, ...sectorB, ...sectorC];

    // Before defenses: 0% resilience; flood_mobilization shields half of exposed tiles (+25% bonus -> 50%)
    expect(evaluateHazardResilience(world, civ, { civOwnedTiles: allTestTiles }).floodResiliencePct).toBe(0);
    civ.emergencyMode = 'flood_mobilization';
    const mobRep = evaluateHazardResilience(world, civ, { civOwnedTiles: allTestTiles });
    expect(mobRep.seawallProtectedTiles).toBe(3);
    expect(mobRep.floodResiliencePct).toBeGreaterThanOrEqual(50);
    expect(mobRep.mobilizationUpkeepGold).toBe(8 + Math.round(200 * 0.02));
    civ.emergencyMode = 'standby';

    // Add Quay + Canal to Sector A, 2 upland forest hill tiles behind Sector B, and Poseidon Harbor near Sector C
    const quayTile = placeStructure(world, 44, 61, 'quay', civ.id, 3);
    const canalTile = placeStructure(world, 47, 61, 'canal', civ.id, 3);
    allTestTiles.push(quayTile, canalTile);

    world.tiles[64][60].elevation = 2;
    world.tiles[64][60].terrain = 'forest';
    world.tiles[64][61].elevation = 2;
    world.tiles[64][61].terrain = 'forest';

    placeStructure(world, 80, 63, 'poseidon_harbor', civ.id, 3);

    // Pre-seed floodTimer on Sector A to verify Quay/Canal absorbs surge to 0 even under direct tornado core
    sectorA[0].floodTimer = 2;
    for (const cx of [45.5, 60.5, 75.5]) {
      world.weather.push({
        id: world.nextId(),
        type: 'tornado',
        x: cx,
        y: 61.5,
        vx: 0,
        vy: 0,
        radius: 3.5,
        duration: 8,
        maxDuration: 8,
      });
    }

    stepCascadingDisastersTick(world);

    for (const t of [...sectorA, ...sectorB, ...sectorC]) {
      expect(t.floodTimer ?? 0).toBe(0);
      expect(t.hp).toBe(t.maxHp);
    }

    const shieldedRep = evaluateHazardResilience(world, civ, { civOwnedTiles: allTestTiles });
    expect(shieldedRep.seawallProtectedTiles).toBe(shieldedRep.vulnerableLowlandTiles);
    expect(shieldedRep.floodResiliencePct).toBe(100);
    expect(shieldedRep.activeFloodedTiles).toBe(0);
  });

  it('spreads plague along overcrowded passenger transit lines unless contained by Quarantine Protocol or a Hospital', () => {
    const world = new WorldState('living_pantheon', 123);
    const civ = world.getChosenCiv();
    clearTestMap(world, civ.id);
    civ.ordinances = createDefaultOrdinances();

    const originStation = placeStructure(world, 50, 50, 'metro_station', civ.id, 3);
    const infectedOriginHome = placeStructure(world, 51, 50, 'apartment', civ.id, 3);
    infectedOriginHome.plagueTimer = 5;

    const destStation = placeStructure(world, 75, 50, 'metro_station', civ.id, 3);
    const destVictim = placeStructure(world, 76, 50, 'apartment', civ.id, 3);

    const crowdedLine: TransitLine = {
      id: 'line-red',
      civId: civ.id,
      name: 'Red Metro',
      from: { x: originStation.x, y: originStation.y },
      to: { x: destStation.x, y: destStation.y },
      mode: 'metro',
      serviceKind: 'passenger',
      overcrowded: true,
      peakLoadPct: 94,
      riders: 180,
    };
    world.transitLines = [crowdedLine];

    // Force deterministic low rng roll so contagion triggers whenever uncontained
    world.rng = () => 0.05;

    // 1. Quarantine Protocol blocks transit contagion and cuts epidemicRiskPct by 65%
    const ownedTiles = [originStation, infectedOriginHome, destStation, destVictim];
    const standbyRisk = evaluateHazardResilience(world, civ, { civOwnedTiles: ownedTiles }).epidemicRiskPct;
    expect(standbyRisk).toBeGreaterThanOrEqual(40);

    civ.emergencyMode = 'quarantine_protocol';
    const quarantineRep = evaluateHazardResilience(world, civ, { civOwnedTiles: ownedTiles });
    expect(quarantineRep.epidemicRiskPct).toBe(Math.round(standbyRisk * 0.35));

    stepCascadingDisastersTick(world);
    expect(destVictim.plagueTimer).toBe(0);

    // 2. Hospital within r <= 5, free_clinics ordinance, and educationHealth budget reduce epidemicRiskPct & block contagion
    civ.emergencyMode = 'standby';
    civ.ordinances.free_clinics = true;
    const clinicsRisk = evaluateHazardResilience(world, civ, { civOwnedTiles: ownedTiles }).epidemicRiskPct;
    expect(clinicsRisk).toBeLessThan(standbyRisk);
    civ.ordinances.free_clinics = false;

    civ.budget = { roadsTransit: 100, firePolice: 100, educationHealth: 145, utilities: 100 };
    const highBudgetRisk = evaluateHazardResilience(world, civ, { civOwnedTiles: ownedTiles }).epidemicRiskPct;
    expect(highBudgetRisk).toBeLessThan(standbyRisk);
    civ.budget = { roadsTransit: 100, firePolice: 100, educationHealth: 100, utilities: 100 };

    const hospitalTile = placeStructure(world, 78, 52, 'hospital', civ.id, 3);
    ownedTiles.push(hospitalTile);
    const withHospRep = evaluateHazardResilience(world, civ, { civOwnedTiles: ownedTiles });
    expect(withHospRep.epidemicRiskPct).toBeLessThan(standbyRisk);

    stepCascadingDisastersTick(world);
    expect(destVictim.plagueTimer).toBe(0);

    // 3. Remove hospital: overcrowded passenger line spreads plagueTimer = 4 to destination & logs chronicle warning
    hospitalTile.structure = 'none';
    world.chronicle = [];
    stepCascadingDisastersTick(world);
    expect(destVictim.plagueTimer).toBe(4);
    expect(world.chronicle.length).toBeGreaterThan(0);
    expect(world.chronicle[0].severity).toBe('warn');
    expect(world.chronicle[0].text).toContain('Red Metro');
  });

  it('caps a transit-contagion outbreak, posts one headline, burns it out and cools down before the next', () => {
    const world = new WorldState('living_pantheon', 321);
    const civ = world.getChosenCiv();
    clearTestMap(world, civ.id);
    world.weather = [];
    civ.ordinances = createDefaultOrdinances();
    civ.emergencyMode = 'standby';

    // An overcrowded line with no hospital anywhere: plague at the origin, a block of homes at the destination
    placeStructure(world, 45, 45, 'metro_station', civ.id, 3);
    const origin = placeStructure(world, 46, 45, 'apartment', civ.id, 3);
    placeStructure(world, 80, 80, 'metro_station', civ.id, 3);
    const homes: Tile[] = [];
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (dx === 0 && dy === 0) continue;
        homes.push(placeStructure(world, 80 + dx, 80 + dy, 'apartment', civ.id, 3));
      }
    }
    world.transitLines = [
      {
        id: 'line-blue',
        civId: civ.id,
        name: 'Blue Metro',
        from: { x: 45, y: 45 },
        to: { x: 80, y: 80 },
        mode: 'metro',
        serviceKind: 'passenger',
        overcrowded: true,
        peakLoadPct: 100,
        riders: 300,
      },
    ];
    world.rng = () => 0.01; // every roll succeeds: the worst case
    world.chronicle = [];
    const sick = () => homes.filter((t) => t.plagueTimer > 0).length;
    const keepSourceSick = () => {
      origin.plagueTimer = 5;
      civ.hazardReport = { ...(civ.hazardReport ?? cloneHazardReport({})!), activePlagueTiles: 1 + sick() };
    };

    // Still spreads with no hospital: one victim per tick, never more than the per-outbreak cap
    for (let i = 0; i < 10; i++) {
      keepSourceSick();
      stepCascadingDisastersTick(world);
    }
    expect(sick()).toBe(CONTAGION_MAX_SPREADS_PER_OUTBREAK);
    // One headline for the whole outbreak, not one per spread
    expect(world.chronicle.filter((c) => c.text.startsWith('Plague outbreak')).length).toBe(1);
    expect(world.chronicle.filter((c) => c.text.includes('Blue Metro')).length).toBe(1);

    // The outbreak burned out: no new spreads for the cooldown, even with the source still sick
    expect(civ.contagionOutbreakSpreads).toBe(0);
    expect(civ.contagionCooldownTicks).toBeGreaterThan(0);
    for (const t of homes) t.plagueTimer = 0;
    const cooldownLeft = civ.contagionCooldownTicks!;
    for (let i = 0; i < cooldownLeft; i++) {
      keepSourceSick();
      stepCascadingDisastersTick(world);
    }
    expect(sick()).toBe(0);
    expect(civ.contagionCooldownTicks).toBe(0);

    // After the cooldown a new outbreak can start (one more headline)
    keepSourceSick();
    stepCascadingDisastersTick(world);
    expect(sick()).toBe(1);
    expect(world.chronicle.filter((c) => c.text.startsWith('Plague outbreak')).length).toBe(2);

    // A hospital within CONTAGION_HOSPITAL_RADIUS of the ORIGIN station contains it too
    for (const t of homes) t.plagueTimer = 0;
    civ.contagionOutbreakSpreads = 0;
    civ.contagionCooldownTicks = 0;
    placeStructure(world, 45 + CONTAGION_HOSPITAL_RADIUS, 45, 'hospital', civ.id, 3);
    for (let i = 0; i < 5; i++) {
      keepSourceSick();
      stepCascadingDisastersTick(world);
    }
    expect(sick()).toBe(0);

    // Gated by the disasters switch: relaxed mode also clears the outbreak state
    civ.contagionOutbreakSpreads = 2;
    civ.contagionCooldownTicks = 9;
    world.crisisSettings = { ...createDefaultCrisisSettings(), disasters: false };
    stepCascadingDisastersTick(world);
    expect(civ.contagionOutbreakSpreads).toBe(0);
    expect(civ.contagionCooldownTicks).toBe(0);
  });

  it('scales the plague health penalty by city size (a few sick lots no longer crash a metropolis)', () => {
    expect(plagueHealthPenalty(0, 500)).toBe(0);
    expect(plagueHealthPenalty(3, 20)).toBe(24); // small town: unchanged 8 per tile
    expect(plagueHealthPenalty(5, 40)).toBe(40);
    expect(plagueHealthPenalty(24, 400)).toBe(19); // was 24 * 8 = 192
    expect(plagueHealthPenalty(500, 400)).toBe(40); // capped
  });

  it('triggers substationOutageTicks on uncovered industrial/utility fires and reduces effectivePowerCap by 18% unless covered or in fire_brigade_surge', () => {
    const world = new WorldState('living_pantheon', 309);
    const civ = world.getChosenCiv();
    clearTestMap(world, civ.id);
    civ.era = 3;
    world.season = 'Spring';
    world.dayTime = 0.45;

    const plant = placeStructure(world, 55, 55, 'power_plant', civ.id, 3);
    const factory = placeStructure(world, 60, 55, 'factory', civ.id, 3);

    // Baseline grid evaluation with no outage: 180 MW base cap, 158 MW demand -> 88% load ('peaking_strain')
    const basePeak = evaluateUtilityPeakCrises(world, civ, {
      basePowerCapacity: 180,
      powerDemand: 158,
      powerPlants: 1,
      powerStageActive: true,
      buildingsTotal: 25,
      substationCount: 0,
      aqueductCount: 2,
      domeCount: 0,
      granaryCount: 0,
      waterPipeCount: 2,
    });
    expect(basePeak.effectivePowerCap).toBe(180);
    expect(basePeak.gridStatus).toBe('peaking_strain');

    // Protected by fireCoverage: burning factory does NOT trip substation outage
    factory.onFire = 4;
    factory.fireCoverage = true;
    stepCascadingDisastersTick(world);
    expect(civ.substationOutageTicks ?? 0).toBe(0);

    // Protected by fire_brigade_surge: uncovered burning factory does NOT trip substation outage
    factory.fireCoverage = false;
    civ.emergencyMode = 'fire_brigade_surge';
    stepCascadingDisastersTick(world);
    expect(civ.substationOutageTicks ?? 0).toBe(0);

    // Uncovered burning factory in standby mode: trips substationOutageTicks = 3 and logs urgent chronicle
    civ.emergencyMode = 'standby';
    world.chronicle = [];
    stepCascadingDisastersTick(world);
    expect(civ.substationOutageTicks).toBe(3);
    expect(world.chronicle.length).toBeGreaterThan(0);
    expect(world.chronicle[0].severity).toBe('urgent');
    expect(world.chronicle[0].text).toContain('substation');

    // 0.82x multiplier reduces effectivePowerCap from 180 -> 147.6 MW, pushing 158 MW demand (107%) into rolling_brownouts!
    const outagePeak = evaluateUtilityPeakCrises(world, civ, {
      basePowerCapacity: 180,
      powerDemand: 158,
      powerPlants: 1,
      powerStageActive: true,
      buildingsTotal: 25,
      substationCount: 0,
      aqueductCount: 2,
      domeCount: 0,
      granaryCount: 0,
      waterPipeCount: 2,
    });
    expect(outagePeak.effectivePowerCap).toBeCloseTo(180 * 0.82, 1);
    expect(outagePeak.gridStatus).toBe('rolling_brownouts');

    // Once fire is doused, substationOutageTicks counts down 3 -> 2 -> 1 -> 0
    factory.onFire = 0;
    plant.onFire = 0;
    stepCascadingDisastersTick(world);
    expect(civ.substationOutageTicks).toBe(2);
    stepCascadingDisastersTick(world);
    expect(civ.substationOutageTicks).toBe(1);
    stepCascadingDisastersTick(world);
    expect(civ.substationOutageTicks).toBe(0);
  });

  it('clears floodTimer, substationOutageTicks, mobilizationUpkeepGold, and outage power penalty in Relaxed Mode and avoids 256x256 scans when civOwnedTiles is passed', () => {
    const world = new WorldState('living_pantheon', 888);
    const civ = world.getChosenCiv();
    clearTestMap(world, civ.id);
    civ.era = 3;
    civ.population = 300;
    civ.emergencyMode = 'quarantine_protocol';
    civ.substationOutageTicks = 3;

    const floodedHouse = placeStructure(world, 52, 52, 'house', civ.id, 3);
    floodedHouse.floodTimer = 3;
    floodedHouse.plagueTimer = 4;

    // Verify opts.civOwnedTiles avoids scanning unrelated map tiles
    const unrelatedTile = placeStructure(world, 88, 88, 'house', civ.id, 3);
    unrelatedTile.floodTimer = 3;
    const scopedRep = evaluateHazardResilience(world, civ, { civOwnedTiles: [floodedHouse] });
    expect(scopedRep.activeFloodedTiles).toBe(1);

    // Disable disasters crisis specifically
    world.crisisSettings = {
      ...createDefaultCrisisSettings(),
      disasters: false,
    };

    const relaxedPeak = evaluateUtilityPeakCrises(world, civ, {
      basePowerCapacity: 200,
      powerDemand: 150,
      powerPlants: 1,
      powerStageActive: true,
      buildingsTotal: 20,
      substationCount: 0,
      aqueductCount: 2,
      domeCount: 0,
      granaryCount: 0,
      waterPipeCount: 2,
    });
    expect(relaxedPeak.effectivePowerCap).toBe(200);

    stepElementsTick(world);
    expect(floodedHouse.floodTimer).toBe(0);
    expect(unrelatedTile.floodTimer).toBe(0);
    expect(civ.substationOutageTicks).toBe(0);

    const relaxedRep = evaluateHazardResilience(world, civ, { civOwnedTiles: [floodedHouse] });
    expect(relaxedRep.activeFloodedTiles).toBe(0);
    expect(relaxedRep.epidemicRiskPct).toBe(0);
    expect(relaxedRep.substationOutageTicks).toBe(0);
    expect(relaxedRep.mobilizationUpkeepGold).toBe(0);

    // Master crisisSettings.enabled = false also suppresses everything
    floodedHouse.floodTimer = 2;
    civ.substationOutageTicks = 2;
    world.crisisSettings = {
      ...createDefaultCrisisSettings(),
      enabled: false,
    };
    stepCascadingDisastersTick(world);
    expect(floodedHouse.floodTimer).toBe(0);
    expect(civ.substationOutageTicks).toBe(0);
    expect(evaluateCitySystems(world).get(civ.id)).toBeDefined();
  });
  it('forms natural coastal storms (gated by the disasters switch) that flood unprotected shore and expire by tick', () => {
    const world = new WorldState('living_pantheon', 4242);
    const civ = world.getChosenCiv();
    clearTestMap(world, civ.id);
    world.weather = [];
    for (const other of world.civs) other.cities = [];
    civ.cities = [{ x: 57, y: 56 }];
    const shore: Tile[] = [];
    for (let x = 48; x <= 66; x++) {
      world.tiles[50][x].elevation = 0;
      world.tiles[50][x].terrain = 'water';
      world.tiles[50][x].ownerCivId = null;
      shore.push(placeStructure(world, x, 51, 'house', civ.id, 3));
    }

    // Storms never consume the main RNG stream, so seeded runs keep their other rolls
    let rngCalls = 0;
    const realRng = world.rng.bind(world);
    world.rng = () => {
      rngCalls++;
      return realRng();
    };

    // Nothing during the grace period
    for (world.totalTicks = 0; world.totalTicks < NATURAL_STORM_GRACE_TICKS; world.totalTicks++) {
      stepNaturalStormsTick(world);
    }
    expect(world.weather.length).toBe(0);

    // A storm forms within a few hundred ticks, over this town's vulnerable shore
    let formedAt = -1;
    for (let i = 0; i < 2000 && formedAt < 0; i++) {
      stepNaturalStormsTick(world);
      if (world.weather.length > 0) formedAt = world.totalTicks;
      else world.totalTicks++;
    }
    expect(formedAt).toBeGreaterThanOrEqual(NATURAL_STORM_GRACE_TICKS);
    const storm = { ...world.weather[0] };
    expect(storm.type).toBe('storm');
    expect(storm.expiresAtTick).toBe(formedAt + NATURAL_STORM_TICKS);
    expect(Math.abs(storm.y - 51.5)).toBeLessThanOrEqual(3);

    // It floods the unprotected shore while it lasts, then expires on its own in a tick-only run
    let flooded = 0;
    for (let i = 0; i < NATURAL_STORM_TICKS; i++) {
      stepCascadingDisastersTick(world);
      flooded = Math.max(flooded, shore.filter((t) => (t.floodTimer ?? 0) > 0).length);
      world.totalTicks++;
    }
    expect(flooded).toBeGreaterThan(0);
    stepNaturalStormsTick(world);
    expect(world.weather.some((w) => w.id === storm.id)).toBe(false);
    expect(rngCalls).toBe(0);

    // Switching disasters off removes natural storms and stops new ones
    world.weather = [{ ...storm, expiresAtTick: world.totalTicks + 5 }];
    world.crisisSettings = { ...createDefaultCrisisSettings(), disasters: false };
    for (let i = 0; i < 300; i++, world.totalTicks++) stepNaturalStormsTick(world);
    expect(world.weather.length).toBe(0);
  });

  it('stands an unpaid emergency mode down to Standby before hazards roll (upkeep checked with peaking fuel)', () => {
    const world = new WorldState('living_pantheon', 515);
    const civ = world.getChosenCiv();
    clearTestMap(world, civ.id);
    world.weather = [];
    world.chronicle = [];
    civ.population = 200; // upkeep 8 + 4 = 12 for flood crews

    civ.emergencyMode = 'flood_mobilization';
    civ.gold = 40;
    stepCascadingDisastersTick(world);
    expect(civ.emergencyMode).toBe('flood_mobilization'); // affordable: stays on

    // 20 gold covers the 12 upkeep alone, but not together with a 15 gold peaking-fuel bill
    civ.gold = 20;
    civ.utilityPeakReport = {
      ...(civ.utilityPeakReport ?? {}),
      peakingFuelCostGold: 15,
    } as typeof civ.utilityPeakReport;
    stepCascadingDisastersTick(world);
    expect(civ.emergencyMode).toBe('standby');
    expect(world.chronicle.some((c) => c.text.includes('stood down'))).toBe(true);

    // A broke civ gets no free quarantine either
    civ.utilityPeakReport = {
      ...(civ.utilityPeakReport ?? {}),
      peakingFuelCostGold: 0,
    } as typeof civ.utilityPeakReport;
    civ.emergencyMode = 'quarantine_protocol';
    civ.gold = 3;
    stepCascadingDisastersTick(world);
    expect(civ.emergencyMode).toBe('standby');
    expect(evaluateHazardResilience(world, civ, { civOwnedTiles: [] }).mobilizationUpkeepGold).toBe(0);
  });
});
