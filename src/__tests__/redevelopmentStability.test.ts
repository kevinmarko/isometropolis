/**
 * Built-in protection, demand-gated redevelopment, skyscraper permanence, and slowed organic churn.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { getStructureDensityTier, isMultiTilePrimary } from '../sim/constants.ts';
import {
  ORGANIC_REDEV_INTERVAL_TICKS,
  SKYSCRAPER_BLIGHT_COLLAPSE_THRESHOLD,
  SKYSCRAPER_UPGRADE_MIN_DEMAND,
  ZONE_UPGRADE_MIN_DEMAND,
  checkAndAdvanceEra,
  isProtectedSkyscraper,
  processZonesForCiv,
  runBusinessTurnover,
} from '../sim/civAi.ts';
import {
  DESIRABILITY_SKYSCRAPER_CATASTROPHIC_FLOOR,
  DESIRABILITY_SKYSCRAPER_DECLINE_DEMAND_CEILING,
  DESIRABILITY_SKYSCRAPER_GRACE_YEARS,
  REDEV_UPGRADE_GRACE_YEARS,
  declineScoreThreshold,
  invalidateDesirabilityCache,
  isInDeclineGrace,
  isInUpgradeGrace,
  scoreDesirability,
  shouldDecline,
  type DesirabilityInputs,
} from '../sim/desirability.ts';
import { shouldDensityDecline, type CivTierMix } from '../sim/densityDemand.ts';
import type { StructureType, Tile, ZoneCategory } from '../types.ts';

const BASE_INPUTS: DesirabilityInputs = {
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

function makeNeighborhoodWorld(seed: number): WorldState {
  const world = new WorldState('living_pantheon', seed);
  world.infiniteMana = true;
  world.paceYear = 20;
  const civ = world.getChosenCiv();
  civ.autoBuild = false;
  civ.era = 3;
  civ.population = 1200;
  civ.residents = 1200;
  civ.gold = 20_000;
  civ.food = 10_000;
  for (let y = 30; y < 70; y++) {
    for (let x = 30; x < 70; x++) {
      const t = world.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.moisture = 75;
      t.fertility = 50;
      t.structure = 'none';
      t.zone = 'none';
      t.zoneDensity = 1;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.ownerCivId = civ.id;
      t.historic = false;
      t.buildProgress = 0;
      t.blightLevel = 0;
      t.vacantSince = undefined;
    }
  }
  return world;
}

function put(world: WorldState, x: number, y: number, st: StructureType, extra: Partial<Tile> = {}): Tile {
  const t = world.tiles[y][x];
  t.structure = st;
  t.buildProgress = 100;
  t.level = 2;
  t.ownerCivId = world.getChosenCiv().id;
  t.builtYear = 5;
  Object.assign(t, extra);
  return t;
}

function seedServicedBlock(world: WorldState): void {
  put(world, 40, 38, 'town_hall');
  put(world, 42, 38, 'power_plant');
  put(world, 43, 38, 'market');
  put(world, 44, 38, 'hospital');
  put(world, 46, 38, 'police_station');
  put(world, 48, 38, 'fire_station');
  put(world, 50, 38, 'university');
  for (let dx = -1; dx <= 20; dx++) {
    put(world, 40 + dx, 39, 'road', { roadStyle: 'street', waterPipe: true });
    put(world, 40 + dx, 43, 'road', { roadStyle: 'street', waterPipe: true });
  }
}

describe('demand-gated redevelopment & slowed organic churn', () => {
  it('standing normal buildings never upgrade when zone demand is flat or below threshold', () => {
    const world = makeNeighborhoodWorld(8101);
    const civ = world.getChosenCiv();
    seedServicedBlock(world);
    for (let dx = 0; dx < 16; dx++) {
      put(world, 40 + dx, 40, 'house', { zone: 'residential', zoneDensity: 3, landValue: 80 });
      put(world, 40 + dx, 41, 'townhouse', { zone: 'residential', zoneDensity: 3, landValue: 80 });
    }
    evaluateCitySystems(world);

    for (let tick = 0; tick < 30; tick++) {
      world.totalTicks = tick;
      invalidateDesirabilityCache();
      processZonesForCiv(world, civ, {
        residential: ZONE_UPGRADE_MIN_DEMAND - 1,
        commercial: 50,
        industrial: 50,
      });
    }

    for (let dx = 0; dx < 16; dx++) {
      expect(world.tiles[40][40 + dx].structure).toBe('house');
      expect(world.tiles[41][40 + dx].structure).toBe('townhouse');
    }
  });

  it('mid-rise buildings require stronger demand (SKYSCRAPER_UPGRADE_MIN_DEMAND) to redevelop into towers', () => {
    const world = makeNeighborhoodWorld(8102);
    const civ = world.getChosenCiv();
    seedServicedBlock(world);
    for (let dx = 0; dx < 12; dx++) {
      put(world, 40 + dx, 40, 'townhouse', { zone: 'residential', zoneDensity: 3, landValue: 88 });
    }
    // Add office towers nearby so jobs & desirability strongly support tier III
    for (let dx = 0; dx < 12; dx++) {
      put(world, 40 + dx, 45, 'office_tower', { zone: 'commercial', zoneDensity: 3, landValue: 85 });
    }
    evaluateCitySystems(world);

    // Demand above tier-II gate (58) but below skyscraper upgrade gate (66) keeps mid-rise townhouses intact
    for (let tick = 0; tick < 24; tick++) {
      world.totalTicks = tick;
      invalidateDesirabilityCache();
      processZonesForCiv(world, civ, {
        residential: SKYSCRAPER_UPGRADE_MIN_DEMAND - 1,
        commercial: 50,
        industrial: 50,
      });
    }
    for (let dx = 0; dx < 12; dx++) {
      expect(world.tiles[40][40 + dx].structure).toBe('townhouse');
    }
  });

  it('newly built lots hold built-in upgrade grace and organic upgrades are throttled by interval & cap', () => {
    const world = makeNeighborhoodWorld(8103);
    const civ = world.getChosenCiv();
    seedServicedBlock(world);
    // 10 aged houses + 6 newly built houses (built this paceYear -> protected by upgrade grace)
    for (let dx = 0; dx < 10; dx++) {
      put(world, 40 + dx, 40, 'house', { zone: 'residential', zoneDensity: 3, landValue: 85, builtYear: 5 });
    }
    for (let dx = 10; dx < 16; dx++) {
      put(world, 40 + dx, 40, 'house', {
        zone: 'residential',
        zoneDensity: 3,
        landValue: 85,
        builtYear: world.paceYear,
      });
    }
    evaluateCitySystems(world);

    expect(isInUpgradeGrace(world.tiles[40][50], world.paceYear)).toBe(true);
    expect(isInUpgradeGrace(world.tiles[40][50], world.paceYear + REDEV_UPGRADE_GRACE_YEARS)).toBe(false);

    // On an off-interval tick (totalTicks = 1), zero organic upgrades happen even at high demand
    world.totalTicks = 1;
    invalidateDesirabilityCache();
    processZonesForCiv(world, civ, { residential: 85, commercial: 50, industrial: 50 });
    for (let dx = 0; dx < 16; dx++) {
      expect(world.tiles[40][40 + dx].structure).toBe('house');
    }

    // On an interval tick (totalTicks = ORGANIC_REDEV_INTERVAL_TICKS), at most 1 aged house upgrades at strong
    // normal demand (72), and zero newly built houses are touched thanks to built-in post-construction grace
    world.totalTicks = ORGANIC_REDEV_INTERVAL_TICKS;
    invalidateDesirabilityCache();
    processZonesForCiv(world, civ, { residential: 72, commercial: 50, industrial: 50 });
    let agedUpgraded = 0;
    for (let dx = 0; dx < 10; dx++) {
      const cell = world.tiles[40][40 + dx];
      if (cell.structure !== 'house' && isMultiTilePrimary(cell)) agedUpgraded++;
    }
    expect(agedUpgraded).toBe(1);
    for (let dx = 10; dx < 16; dx++) {
      expect(world.tiles[40][40 + dx].structure).toBe('house');
    }
  });
});

describe('built-in skyscraper permanence & historic protection', () => {
  it('tier-III skyscrapers never shrink from density-mix balancing and ignore moderate desirability dips', () => {
    // Immune to density-mix shrink at any demand or net gap
    expect(shouldDensityDecline([60, 50, -40], 3, 10)).toBe(false);
    expect(shouldDensityDecline([60, 50, -40], 3, 40)).toBe(false);

    // Desirability dips to 35 or 25 do NOT cause skyscrapers to disappear
    expect(shouldDecline(45, 3, 20)).toBe(false);
    expect(shouldDecline(30, 3, 20)).toBe(false);
    expect(shouldDecline(declineScoreThreshold(3), 3, 10)).toBe(false);

    // Only severe collapse (< 24) with weak demand (< 35), or catastrophic collapse (< 15), triggers decline
    expect(shouldDecline(declineScoreThreshold(3) - 1, 3, DESIRABILITY_SKYSCRAPER_DECLINE_DEMAND_CEILING - 1)).toBe(true);
    expect(shouldDecline(declineScoreThreshold(3) - 1, 3, DESIRABILITY_SKYSCRAPER_DECLINE_DEMAND_CEILING)).toBe(false);
    expect(shouldDecline(DESIRABILITY_SKYSCRAPER_CATASTROPHIC_FLOOR - 1, 3, 80)).toBe(true);

    // Built-in 3-year grace for tier-III towers
    const tower = { builtYear: 10 } as Tile;
    expect(isInDeclineGrace(tower, 12, 3)).toBe(true);
    expect(isInDeclineGrace(tower, 10 + DESIRABILITY_SKYSCRAPER_GRACE_YEARS, 3)).toBe(false);
  });

  it('closed large skyscrapers stay standing rather than being torn down into 1x1 shops unless desirability collapses or severe blight hits', () => {
    const world = makeNeighborhoodWorld(8104);
    world.totalTicks = 400;
    const civ = world.getChosenCiv();
    const tower = put(world, 50, 50, 'office_tower', {
      zone: 'commercial',
      zoneDensity: 3,
      vacantSince: 100,
      builtYear: 1,
      blightLevel: 15,
      multiTileOrigin: { x: 50, y: 50 },
      multiTileSize: { w: 2, h: 2 },
    });
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        if (dx === 0 && dy === 0) continue;
        put(world, 50 + dx, 50 + dy, 'office_tower', {
          zone: 'commercial',
          zoneDensity: 3,
          vacantSince: 100,
          builtYear: 1,
          blightLevel: 15,
          multiTileOrigin: { x: 50, y: 50 },
          multiTileSize: { w: 2, h: 2 },
        });
      }
    }
    expect(isProtectedSkyscraper(tower)).toBe(true);

    const mix: CivTierMix = { residential: [0, 0, 0], commercial: [0, 0, 50], industrial: [0, 0, 0] };
    // Moderate dip (score ~38): below reopen (60), above collapse (24) -> skyscraper remains standing
    const moderate = scoreDesirability('commercial', { ...BASE_INPUTS, customerAccess: 35, demand: 70 });
    expect(moderate.score).toBeGreaterThanOrEqual(declineScoreThreshold(3));
    expect(moderate.score).toBeLessThan(60);

    runBusinessTurnover(
      world,
      civ,
      { residential: 50, commercial: 75, industrial: 50 },
      mix,
      [],
      [{ tile: tower, des: moderate, curTier: 3, allowedTier: 1 }],
      { residential: 0, commercial: 1, industrial: 0 }
    );
    expect(tower.structure).toBe('office_tower');
    expect(tower.multiTileSize).toEqual({ w: 2, h: 2 });

    // Severe blight (>= 65) allows replacement of a long-vacant tower when unmet demand exists
    tower.blightLevel = SKYSCRAPER_BLIGHT_COLLAPSE_THRESHOLD;
    runBusinessTurnover(
      world,
      civ,
      { residential: 50, commercial: 75, industrial: 50 },
      mix,
      [],
      [{ tile: tower, des: moderate, curTier: 3, allowedTier: 1 }],
      { residential: 0, commercial: 1, industrial: 0 }
    );
    expect(tower.structure).not.toBe('office_tower');
  });

  it('historic landmarks and Historic Preservation districts preserve both building level and era facade', () => {
    const world = makeNeighborhoodWorld(8105);
    const civ = world.getChosenCiv();
    civ.era = 2;
    civ.knowledge = 5000;
    civ.population = 5000;
    world.districts = [
      {
        id: 1,
        civId: civ.id,
        name: 'Old Quarter',
        color: '#d97706',
        specialization: 'general',
        policies: {
          highRiseBan: false,
          ecoDistrict: false,
          freeTransitPass: false,
          taxRelief: false,
          historicPreservation: true,
        },
        archTheme: 'classical_mediterranean',
      },
    ];
    seedServicedBlock(world);
    const preserved = put(world, 42, 40, 'townhouse', {
      zone: 'residential' as ZoneCategory,
      zoneDensity: 3,
      districtId: 1,
      structureEra: 2,
      level: 1,
    });
    const historic = put(world, 43, 40, 'house', {
      zone: 'residential' as ZoneCategory,
      zoneDensity: 3,
      historic: true,
      structureEra: 2,
      level: 1,
    });
    const regular = put(world, 44, 40, 'townhouse', {
      zone: 'residential' as ZoneCategory,
      zoneDensity: 2,
      structureEra: 2,
      level: 1,
    });

    evaluateCitySystems(world);
    const advanced = checkAndAdvanceEra(world, civ);
    expect(advanced).toBe(true);
    expect(preserved.structureEra).toBe(2);
    expect(historic.structureEra).toBe(2);

    // Step ticks: regular lot levels up, preserved & historic lots keep their exact level and structure
    for (let i = 0; i < 4; i++) world.stepWorldTick();
    expect(regular.level).toBeGreaterThanOrEqual(2);
    expect(preserved.level).toBe(1);
    expect(historic.level).toBe(1);
    expect(preserved.structure).toBe('townhouse');
    expect(historic.structure).toBe('house');
  });

  it('large 2x2 skyscrapers stay standing across 30 ticks of normal city play without disappearing', () => {
    const world = makeNeighborhoodWorld(8106);
    const civ = world.getChosenCiv();
    seedServicedBlock(world);
    const origins: Array<[number, number, StructureType]> = [];
    for (let k = 0; k < 6; k++) {
      const ox = 40 + k * 2;
      const oy = 44;
      const st: StructureType = k % 2 === 0 ? 'office_tower' : 'apartment';
      const zone: ZoneCategory = st === 'apartment' ? 'residential' : 'commercial';
      origins.push([ox, oy, st]);
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          put(world, ox + dx, oy + dy, st, {
            zone,
            zoneDensity: 3,
            landValue: 62,
            builtYear: 1,
            multiTileOrigin: { x: ox, y: oy },
            multiTileSize: { w: 2, h: 2 },
          });
        }
      }
    }
    evaluateCitySystems(world);
    for (let tick = 0; tick < 30; tick++) {
      world.totalTicks = tick;
      invalidateDesirabilityCache();
      processZonesForCiv(world, civ, { residential: 42, commercial: 42, industrial: 42 });
    }
    for (const [ox, oy, st] of origins) {
      const t = world.tiles[oy][ox];
      expect(t.structure).toBe(st);
      expect(getStructureDensityTier(t.structure)).toBe(3);
      expect(t.multiTileSize).toEqual({ w: 2, h: 2 });
    }
  });
});
