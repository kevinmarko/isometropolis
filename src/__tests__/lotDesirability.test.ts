/**
 * Lot desirability (src/sim/desirability.ts): buildings follow the economy and the neighbourhood, not the road type.
 *
 *  - The score responds to jobs, customers, freight, services, pollution and demand, each reported as a factor.
 *  - Painted density is a ceiling: a tier-III zone on an undesirable lot builds small.
 *  - Building type odds follow the lot (villas on clean prime land, warehouses at freight hubs).
 *  - A building far below what its lot sustains declines one tier; historic buildings never do.
 *  - The 3D old-town look keys off historic buildings, not cobbled streets.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { getStructureDensityTier } from '../sim/constants.ts';
import {
  DESIRABILITY_DECLINE_DEMAND_CEILING,
  DESIRABILITY_DECLINE_GRACE_YEARS,
  DESIRABILITY_DECLINE_MARGIN,
  DESIRABILITY_SKYSCRAPER_DECLINE_DEMAND_CEILING,
  DESIRABILITY_SKYSCRAPER_DECLINE_MARGIN,
  DESIRABILITY_SKYSCRAPER_GRACE_YEARS,
  DESIRABILITY_TIER_2,
  DESIRABILITY_TIER_3,
  computeDesirability,
  declineScoreThreshold,
  getVenueSites,
  invalidateDesirabilityCache,
  isInDeclineGrace,
  scoreDesirability,
  shouldDecline,
  tierMixAround,
  type DesirabilityInputs,
} from '../sim/desirability.ts';
import { lotDistrict } from '../render3d/buildings/districtStyle.ts';
import type { StructureType, Tile, ZoneCategory, ZoneDensity } from '../types.ts';
import { SIM_TEST_TIMEOUT_MS } from './support/timeouts.ts';

const NEUTRAL: DesirabilityInputs = {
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

function flatWorld(seed: number): WorldState {
  const world = new WorldState('living_pantheon', seed);
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  civ.autoBuild = false;
  civ.era = 3;
  civ.educationLevel = 68;
  for (let y = 20; y < 90; y++) {
    for (let x = 20; x < 90; x++) {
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
    }
  }
  return world;
}

function put(world: WorldState, x: number, y: number, st: StructureType, extra: Partial<Tile> = {}): Tile {
  const t = world.tiles[y][x];
  t.structure = st;
  t.buildProgress = 100;
  t.level = 1;
  t.ownerCivId = world.getChosenCiv().id;
  Object.assign(t, extra);
  return t;
}

describe('desirability scoring', () => {
  it('a neutral lot sits in the tier-I band and every zone reports its factors', () => {
    for (const zone of ['residential', 'commercial', 'industrial'] as const) {
      const d = scoreDesirability(zone, NEUTRAL);
      expect(d.score).toBeGreaterThan(20);
      expect(d.score).toBeLessThan(DESIRABILITY_TIER_3);
      expect(d.inputs).toBe(NEUTRAL);
    }
  });

  it('residential rewards jobs, services and clean air; pollution drags it down', () => {
    const base = scoreDesirability('residential', NEUTRAL).score;
    const thriving = scoreDesirability('residential', {
      ...NEUTRAL,
      landValue: 65,
      jobAccess: 95,
      health: 100,
      police: 100,
      fire: 100,
      education: 80,
      transit: 70,
      demand: 75,
    });
    const smoggy = scoreDesirability('residential', { ...NEUTRAL, pollution: 70, noise: 60 });
    expect(thriving.score).toBeGreaterThanOrEqual(DESIRABILITY_TIER_3);
    expect(thriving.tier).toBe(3);
    expect(smoggy.score).toBeLessThan(base);
    expect(smoggy.tier).toBe(1);
    const keys = thriving.factors.map((f) => f.key);
    for (const k of ['jobs', 'health', 'police', 'schools', 'transit', 'landValue', 'demand']) expect(keys).toContain(k);
    expect(smoggy.factors.find((f) => f.key === 'pollution')!.points).toBeLessThan(0);
  });

  it('industry wants freight and workers, shrugs off pollution, and avoids pricey land', () => {
    const hub = scoreDesirability('industrial', { ...NEUTRAL, freightAccess: 95, workerAccess: 90, pollution: 80 });
    const pricey = scoreDesirability('industrial', { ...NEUTRAL, landValue: 90 });
    expect(hub.tier).toBe(3);
    expect(hub.factors.some((f) => f.key === 'pollution')).toBe(false);
    expect(pricey.score).toBeLessThan(scoreDesirability('industrial', NEUTRAL).score);
  });

  it('commerce follows customers; city-wide demand moves every zone', () => {
    const busy = scoreDesirability('commercial', { ...NEUTRAL, customerAccess: 95, transit: 60 });
    const empty = scoreDesirability('commercial', { ...NEUTRAL, customerAccess: 0 });
    expect(busy.score).toBeGreaterThan(empty.score + 20);
    for (const zone of ['residential', 'commercial', 'industrial'] as const) {
      const boom = scoreDesirability(zone, { ...NEUTRAL, demand: 95 }).score;
      const bust = scoreDesirability(zone, { ...NEUTRAL, demand: 5 }).score;
      expect(boom - bust).toBeGreaterThanOrEqual(15);
    }
  });

  it('decline has hysteresis: tier II needs a margin below its floor, tier III skyscrapers require severe collapse, never below tier I', () => {
    // Tier II: 12-point hysteresis below DESIRABILITY_TIER_2 (40 -> 28)
    expect(shouldDecline(DESIRABILITY_TIER_2 - DESIRABILITY_DECLINE_MARGIN, 2)).toBe(false);
    expect(shouldDecline(DESIRABILITY_TIER_2 - DESIRABILITY_DECLINE_MARGIN - 1, 2)).toBe(true);
    // Tier III skyscrapers: built-in protection ignores mild dips and only declines on severe collapse (< 24)
    expect(shouldDecline(DESIRABILITY_TIER_3 - 1, 3)).toBe(false);
    expect(shouldDecline(DESIRABILITY_TIER_3 - DESIRABILITY_DECLINE_MARGIN - 1, 3)).toBe(false);
    expect(shouldDecline(DESIRABILITY_TIER_3 - DESIRABILITY_SKYSCRAPER_DECLINE_MARGIN, 3)).toBe(false);
    expect(shouldDecline(DESIRABILITY_TIER_3 - DESIRABILITY_SKYSCRAPER_DECLINE_MARGIN - 1, 3)).toBe(true);
    expect(shouldDecline(0, 1)).toBe(false);
  });

  it('a just-built building is in its grace period (longer for tier III skyscrapers); old ones and ones with no build year are not', () => {
    const t = { builtYear: 10 } as Tile;
    expect(isInDeclineGrace(t, 10)).toBe(true);
    expect(isInDeclineGrace(t, 10 + DESIRABILITY_DECLINE_GRACE_YEARS)).toBe(false);
    expect(isInDeclineGrace(t, 10 + DESIRABILITY_DECLINE_GRACE_YEARS, 3)).toBe(true);
    expect(isInDeclineGrace(t, 10 + DESIRABILITY_SKYSCRAPER_GRACE_YEARS, 3)).toBe(false);
    expect(isInDeclineGrace({} as Tile, 10)).toBe(false);
  });

  it('a strong market holds even a poor lot: decline needs a bad location and soft demand', () => {
    const poorT2 = DESIRABILITY_TIER_2 - DESIRABILITY_DECLINE_MARGIN - 8;
    expect(shouldDecline(poorT2, 2, 30)).toBe(true);
    expect(shouldDecline(poorT2, 2, DESIRABILITY_DECLINE_DEMAND_CEILING)).toBe(false);
    expect(shouldDecline(poorT2, 2, 85)).toBe(false);

    const collapsedT3 = declineScoreThreshold(3) - 4; // 20: severe collapse, above catastrophic floor (15)
    expect(shouldDecline(collapsedT3, 3, 25)).toBe(true);
    expect(shouldDecline(collapsedT3, 3, DESIRABILITY_SKYSCRAPER_DECLINE_DEMAND_CEILING)).toBe(false);
    expect(shouldDecline(collapsedT3, 3, 85)).toBe(false);
  });
});

describe('desirability on a live map', () => {
  it('jobs nearby raise residential desirability; freight raises industrial; road style alone does not matter', () => {
    const world = flatWorld(9101);
    const lot = world.tiles[50][50];
    lot.zone = 'residential';
    lot.landValue = 50;
    invalidateDesirabilityCache();
    const before = computeDesirability(world, lot, 'residential');
    for (let i = 0; i < 6; i++) put(world, 54 + i, 46, 'factory');
    invalidateDesirabilityCache();
    const after = computeDesirability(world, lot, 'residential');
    expect(after.inputs.jobAccess).toBeGreaterThan(before.inputs.jobAccess + 30);
    expect(after.score).toBeGreaterThan(before.score);

    const ind = world.tiles[70][70];
    ind.zone = 'industrial';
    invalidateDesirabilityCache();
    const noFreight = computeDesirability(world, ind, 'industrial').inputs.freightAccess;
    put(world, 72, 70, 'freight_depot');
    put(world, 70, 72, 'train_station');
    invalidateDesirabilityCache();
    expect(computeDesirability(world, ind, 'industrial').inputs.freightAccess).toBeGreaterThan(noFreight + 50);

    // Swapping the street style next to a lot changes nothing by itself (its effect arrives only through the
    // land value / pollution the sim derives from it, which this test holds fixed).
    const road = put(world, 51, 50, 'road', { roadStyle: 'street' });
    invalidateDesirabilityCache();
    const street = computeDesirability(world, lot, 'residential').score;
    road.roadStyle = 'tree_avenue';
    invalidateDesirabilityCache();
    expect(computeDesirability(world, lot, 'residential').score).toBe(street);
  });
});

describe('parks, biodomes and hospitals make nearby homes more attractive', () => {
  it('a home lot beside a park, a biodome or a hospital scores higher than the same lot far from them', () => {
    const world = flatWorld(9601);
    const lot = world.tiles[50][50];
    lot.zone = 'residential';
    lot.landValue = 50;
    invalidateDesirabilityCache();
    const bare = computeDesirability(world, lot, 'residential');
    expect(bare.inputs.amenity).toBe(0);
    for (const st of ['park', 'botanical_dome', 'hospital'] as const) {
      const w = flatWorld(9601);
      const l = w.tiles[50][50];
      l.zone = 'residential';
      l.landValue = 50;
      put(w, 53, 50, st);
      invalidateDesirabilityCache();
      const near = computeDesirability(w, l, 'residential');
      expect(near.inputs.amenity, st).toBeGreaterThan(20);
      expect(near.score, st).toBeGreaterThan(bare.score);
      expect(near.factors.some((f) => f.key === 'amenity' && f.points > 0), st).toBe(true);
      // Out of walking distance it does nothing.
      const far = w.tiles[50][75];
      far.zone = 'residential';
      far.landValue = 50;
      expect(computeDesirability(w, far, 'residential').inputs.amenity, st).toBe(0);
    }
  });
});

describe('tier mix and venue grids', () => {
  it('count finished zoned buildings by density tier near a lot, and list owned venues', () => {
    const world = flatWorld(9501);
    put(world, 50, 50, 'house');
    put(world, 51, 50, 'townhouse');
    put(world, 52, 50, 'apartment');
    put(world, 53, 50, 'apartment');
    put(world, 54, 50, 'house', { buildProgress: 40 });
    put(world, 52, 52, 'museum');
    put(world, 80, 80, 'house');
    invalidateDesirabilityCache();
    expect(tierMixAround(world, 51, 51, 4)).toEqual([1, 1, 2]);
    expect(tierMixAround(world, 51, 51, 40)[0]).toBeGreaterThan(1);
    const venues = getVenueSites(world);
    expect(venues.some((v) => v.structure === 'museum' && v.x === 52 && v.y === 52)).toBe(true);
    expect(venues.some((v) => v.structure === 'house' || v.structure === 'apartment')).toBe(false);
  });

  it('an unhappy city lowers residential desirability by a few points only', () => {
    const base = scoreDesirability('residential', NEUTRAL).score;
    const gloomy = scoreDesirability('residential', { ...NEUTRAL, mood: 0 });
    expect(gloomy.score).toBeLessThan(base);
    expect(base - gloomy.score).toBeLessThanOrEqual(5);
    expect(gloomy.factors.some((f) => f.key === 'mood' && f.points < 0)).toBe(true);
  });
});

/** A serviced, road-fronted strip; `rich` adds jobs, housing, freight and services around it. */
function servicedStrip(seed: number, zone: Exclude<ZoneCategory, 'none'>, density: ZoneDensity, rich: boolean) {
  const world = flatWorld(seed);
  const civ = world.getChosenCiv();
  civ.population = 400;
  civ.residents = 400;
  civ.food = civ.wood = civ.stone = civ.gold = civ.knowledge = 5000;
  const ox = 40;
  const oy = 40;
  put(world, ox, oy - 2, 'town_hall');
  put(world, ox + 2, oy - 2, 'power_plant');
  for (let dx = -1; dx <= 8; dx++) put(world, ox + dx, oy - 1, 'road', { roadStyle: 'street', waterPipe: true });
  for (let dy = 0; dy < 3; dy++) {
    for (let dx = 0; dx < 8; dx++) {
      const t = world.tiles[oy + dy][ox + dx];
      t.zone = zone;
      t.zoneDensity = density;
      t.landValue = 60;
    }
  }
  if (rich) {
    put(world, ox + 4, oy - 2, 'university');
    put(world, ox + 6, oy - 2, 'hospital');
    put(world, ox + 8, oy - 2, 'police_station');
    put(world, ox + 10, oy - 2, 'fire_station');
    for (let dx = 0; dx < 10; dx++) {
      put(world, ox + dx, oy + 5, 'apartment');
      put(world, ox + dx, oy + 7, 'office_tower');
      put(world, ox + dx, oy + 9, 'road', { roadStyle: 'highway' });
    }
    put(world, ox + 9, oy + 1, 'freight_depot');
  }
  evaluateCitySystems(world);
  invalidateDesirabilityCache();
  return { world, ox, oy };
}

function stripTiers(world: WorldState, ox: number, oy: number): number[] {
  const tiers: number[] = [];
  for (let dy = 0; dy < 3; dy++) {
    for (let dx = 0; dx < 8; dx++) {
      const t = world.tiles[oy + dy][ox + dx];
      if (t.structure !== 'none') tiers.push(getStructureDensityTier(t.structure));
    }
  }
  return tiers;
}

describe('zoning is a ceiling, the market decides', () => {
  it('a tier-III industrial zone with no freight or workforce builds small; the same zone at a hub builds big', () => {
    const poor = servicedStrip(9201, 'industrial', 3, false);
    for (let i = 0; i < 8; i++) poor.world.stepWorldTick();
    const poorTiers = stripTiers(poor.world, poor.ox, poor.oy);
    expect(poorTiers.length).toBeGreaterThan(0);
    expect(Math.max(...poorTiers)).toBeLessThan(3);

    const rich = servicedStrip(9201, 'industrial', 3, true);
    for (let i = 0; i < 8; i++) rich.world.stepWorldTick();
    const richTiers = stripTiers(rich.world, rich.ox, rich.oy);
    expect(richTiers.filter((x) => x === 3).length).toBeGreaterThan(0);
  }, SIM_TEST_TIMEOUT_MS);

  it('a tower on a lot the market abandoned declines; historic and just-built ones are preserved', () => {
    const { world, ox, oy } = servicedStrip(9305, 'industrial', 3, false);
    const doomed = put(world, ox, oy, 'factory', { builtYear: world.paceYear - 5 });
    const kept = put(world, ox + 3, oy, 'factory', { historic: true, builtYear: world.paceYear - 5 });
    // Just built: inside the grace period, so the owners hold on to it for now.
    const fresh = put(world, ox + 6, oy, 'factory', { builtYear: world.paceYear });
    // Crush demand for industry so the score sits far below the tier-III minimum.
    world.getChosenCiv().taxPolicy = { residentialTaxPct: 9, commercialTaxPct: 9, industrialTaxPct: 40, landValueTaxPct: 0 };
    let declined = false;
    for (let i = 0; i < 60 && !declined; i++) {
      world.stepWorldTick();
      declined = getStructureDensityTier(doomed.structure) < 3;
    }
    expect(declined).toBe(true);
    expect(kept.structure).toBe('factory');
    expect(fresh.structure).toBe('factory');
  }, SIM_TEST_TIMEOUT_MS);
});

describe('3D old-town look', () => {
  it('keys off historic buildings nearby, not a cobbled street', () => {
    const world = flatWorld(9401);
    const lot = { tiles: world.tiles, tx: 50, ty: 50, w: 1, h: 1 };
    put(world, 50, 50, 'house');
    put(world, 51, 50, 'road', { roadStyle: 'cobble' });
    expect(lotDistrict(lot)).not.toBe('oldtown');
    put(world, 50, 51, 'townhouse', { historic: true });
    expect(lotDistrict(lot)).toBe('oldtown');
  });
});
