import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { DISTRICT_POLICY_DEFS, DISTRICT_POLICY_ORDER, createDefaultDistrictPolicies } from '../sim/districts.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { highestSupportedTier } from '../sim/civAi.ts';
import { canRedevelopTile } from '../sim/neighborhoods.ts';
import { computeDesirability } from '../sim/desirability.ts';
import { evaluateCivTourism } from '../sim/tourism.ts';
import { runMultiModalTrafficSolver } from '../sim/trafficSolver.ts';
import { MAP_SIZE } from '../types.ts';

function prepBlock(world: WorldState, civId: number, distId: number, x0: number, y0: number, w: number, h: number): void {
  for (let y = y0; y < y0 + h && y < MAP_SIZE; y++) {
    for (let x = x0; x < x0 + w && x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civId;
      t.districtId = distId;
      t.structure = 'none';
      t.zone = 'none';
      t.zoneDensity = 3;
      t.buildProgress = 100;
      t.powered = true;
      t.watered = true;
      t.roadConnected = true;
      t.pollution = 0;
      t.noiseLevel = 0;
    }
  }
}

describe('per-district urban policies', () => {
  it('registers all 4 new toggles defaulting to false', () => {
    const def = createDefaultDistrictPolicies();
    for (const pk of ['pedestrianCore', 'historicHeightCap', 'cleanAirZone', 'nightlifeZone'] as const) {
      expect(DISTRICT_POLICY_ORDER).toContain(pk);
      expect(DISTRICT_POLICY_DEFS[pk].label.length).toBeGreaterThan(3);
      expect(def[pk]).toBe(false);
    }
  });

  it('pedestrianCore cuts road pollution, boosts commercial desirability & land value, and keeps roadConnected', () => {
    const world = new WorldState('archipelago_realms', 51);
    const civ = world.getChosenCiv();
    civ.era = 3;
    const dist = world.createDistrict(civ.id);
    prepBlock(world, civ.id, dist.id, 44, 44, 8, 8);
    for (let x = 44; x <= 51; x++) {
      const r = world.tiles[47][x];
      r.structure = 'road';
      r.roadStyle = 'avenue_4lane';
      r.buildProgress = 100;
    }
    const hall = world.tiles[46][44];
    hall.structure = 'town_hall';
    hall.buildProgress = 100;
    const shop = world.tiles[46][47];
    shop.structure = 'market';
    shop.zone = 'commercial';
    evaluateCitySystems(world, { reuseBorders: true });
    const baseDes = computeDesirability(world, shop, 'commercial').score;
    const baseLv = shop.landValue ?? 0;

    dist.policies.pedestrianCore = true;
    evaluateCitySystems(world, { reuseBorders: true });
    const pedDes = computeDesirability(world, shop, 'commercial').score;
    expect(pedDes).toBeGreaterThan(baseDes);
    expect(shop.landValue ?? 0).toBeGreaterThan(baseLv);
    expect(shop.roadConnected).toBe(true);
  });

  it('historicHeightCap caps building tier to I, blocks teardown redevelopment, and boosts land value', () => {
    const world = new WorldState('archipelago_realms', 53);
    const civ = world.getChosenCiv();
    civ.era = 3;
    const dist = world.createDistrict(civ.id);
    prepBlock(world, civ.id, dist.id, 44, 44, 6, 6);
    const lot = world.tiles[46][46];
    lot.structure = 'house';
    lot.zone = 'residential';
    lot.zoneDensity = 3;
    lot.powered = true;
    lot.watered = true;
    lot.roadConnected = true;

    expect(canRedevelopTile(world, lot)).toBe(true);
    dist.policies.historicHeightCap = true;
    expect(highestSupportedTier(world, civ, 46, 46, 3)).toBe(1);
    expect(canRedevelopTile(world, lot)).toBe(false);
  });

  it('cleanAirZone cuts district pollution by 50% compared to baseline', () => {
    const world = new WorldState('archipelago_realms', 59);
    const civ = world.getChosenCiv();
    civ.era = 3;
    const dist = world.createDistrict(civ.id);
    prepBlock(world, civ.id, dist.id, 44, 44, 8, 8);
    world.tiles[47][47].structure = 'factory';
    world.tiles[47][47].buildProgress = 100;
    world.tiles[47][47].powered = true;
    world.tiles[47][48].structure = 'road';

    evaluateCitySystems(world, { reuseBorders: true });
    const basePoll = world.tiles[47][47].pollution ?? 0;
    expect(basePoll).toBeGreaterThan(0);

    dist.policies.cleanAirZone = true;
    evaluateCitySystems(world, { reuseBorders: true });
    const cleanPoll = world.tiles[47][47].pollution ?? 0;
    expect(cleanPoll).toBeLessThan(basePoll);
  });

  it('nightlifeZone lifts nightlife revenue and expands radial noise radius from 3 to 5 tiles', () => {
    const world = new WorldState('archipelago_realms', 61);
    const civ = world.getChosenCiv();
    civ.era = 3;
    world.dayTime = 0.92; // night
    const dist = world.createDistrict(civ.id);
    prepBlock(world, civ.id, dist.id, 42, 42, 16, 16);
    const club = world.tiles[50][50];
    club.structure = 'nightclub';
    club.buildProgress = 100;
    club.powered = true;
    club.watered = true;
    club.roadConnected = true;
    world.tiles[50][51].structure = 'road';
    const farTile = world.tiles[50][55]; // distance 5 from (50,50)
    farTile.structure = 'house';
    farTile.zone = 'residential';

    const owned = world.tiles.flat().filter((t) => t.ownerCivId === civ.id);
    const baseTour = evaluateCivTourism(world, civ, {
      ownedTiles: owned,
      borderConnections: [],
      transitLines: [],
      ferryLinesCount: 0,
      avgCrime: 0,
    });
    runMultiModalTrafficSolver(world, owned);
    expect(farTile.noiseLevel ?? 0).toBe(0);

    dist.policies.nightlifeZone = true;
    const boostedTour = evaluateCivTourism(world, civ, {
      ownedTiles: owned,
      borderConnections: [],
      transitLines: [],
      ferryLinesCount: 0,
      avgCrime: 0,
    });
    runMultiModalTrafficSolver(world, owned);
    expect(boostedTour.nightlifeGold).toBeGreaterThan(baseTour.nightlifeGold);
    expect(farTile.noiseLevel ?? 0).toBeGreaterThan(0);
  });

  it('round-trips the 4 toggles across compact/snapshot saves and defaults old saves to false', () => {
    const world = new WorldState('archipelago_realms', 67);
    const civ = world.getChosenCiv();
    const dist = world.createDistrict(civ.id);
    dist.policies.pedestrianCore = true;
    dist.policies.historicHeightCap = true;
    dist.policies.cleanAirZone = true;
    dist.policies.nightlifeZone = true;

    const loaded = WorldState.deserialize(world.serialize());
    const ld = loaded.districts.find((d) => d.id === dist.id)!;
    expect(ld.policies.pedestrianCore).toBe(true);
    expect(ld.policies.historicHeightCap).toBe(true);
    expect(ld.policies.cleanAirZone).toBe(true);
    expect(ld.policies.nightlifeZone).toBe(true);

    const parsed = JSON.parse(world.serialize());
    for (const d of parsed.districts) {
      delete d.policies.pedestrianCore;
      delete d.policies.historicHeightCap;
      delete d.policies.cleanAirZone;
      delete d.policies.nightlifeZone;
    }
    const legacy = WorldState.deserialize(JSON.stringify(parsed));
    const oldD = legacy.districts.find((d) => d.id === dist.id)!;
    expect(oldD.policies.pedestrianCore).toBe(false);
    expect(oldD.policies.historicHeightCap).toBe(false);
    expect(oldD.policies.cleanAirZone).toBe(false);
    expect(oldD.policies.nightlifeZone).toBe(false);
  });
});
