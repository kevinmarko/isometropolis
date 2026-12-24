/**
 * Interior ruins of a burned building get resolved (not stuck forever), and the per-tick upgrade cap counts rezone and
 * organic upgrades together.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { hasDirectRoadFrontage, processZonesForCiv } from '../sim/civAi.ts';
import { isMultiTilePrimary } from '../sim/constants.ts';
import { invalidateDesirabilityCache } from '../sim/desirability.ts';
import type { StructureType, Tile } from '../types.ts';

function makeWorld(seed: number): WorldState {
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
  for (let y = 30; y < 80; y++) {
    for (let x = 30; x < 80; x++) {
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

describe('zoned ruins without road frontage', () => {
  it('clears a connected interior ruin into a yard, leaves a disconnected one alone', () => {
    const world = makeWorld(9101);
    const civ = world.getChosenCiv();
    seedServicedBlock(world);
    // Row 41 sits between the streets at y=39 and y=43 (rows 40 and 42 front them), so it has no frontage.
    const burned = { zone: 'residential', zoneDensity: 1, excavated: true, ruinKind: 'collapsed' } as const;
    const interior = put(world, 45, 41, 'ruins', burned);
    // Far from any road (more than 4 tiles): not connected to the block.
    const remote = put(world, 70, 70, 'ruins', burned);
    evaluateCitySystems(world);
    expect(hasDirectRoadFrontage(world, 45, 41)).toBe(false);
    expect(hasDirectRoadFrontage(world, 70, 70)).toBe(false);

    for (let tick = 0; tick < 80; tick++) {
      world.totalTicks = tick;
      invalidateDesirabilityCache();
      processZonesForCiv(world, civ, { residential: 60, commercial: 50, industrial: 50 });
    }

    expect(interior.structure).not.toBe('ruins');
    expect(remote.structure).toBe('ruins');
  });
});

describe('per-tick upgrade cap', () => {
  it('rezone and organic upgrades together never exceed the cap in one tick', () => {
    const world = makeWorld(9102);
    const civ = world.getChosenCiv();
    seedServicedBlock(world);
    // 8 houses rezoned to commercial (rezone upgrades) and 8 aged residential houses (organic upgrades).
    for (let dx = 0; dx < 8; dx++) {
      put(world, 40 + dx, 40, 'house', { zone: 'commercial', zoneDensity: 2, landValue: 85 });
      put(world, 40 + dx, 42, 'house', { zone: 'residential', zoneDensity: 3, landValue: 85 });
    }
    evaluateCitySystems(world);

    world.totalTicks = 4; // an organic-redevelopment interval tick
    invalidateDesirabilityCache();
    processZonesForCiv(world, civ, { residential: 85, commercial: 85, industrial: 50 });

    let changed = 0;
    for (let dx = 0; dx < 8; dx++) {
      for (const y of [40, 42]) {
        const c = world.tiles[y][40 + dx];
        if (c.structure !== 'house' && (!c.multiTileOrigin || isMultiTilePrimary(c))) changed++;
      }
    }
    // peakDemand >= 72 -> cap of 4 upgrades per tick for the civ (a merged building counts once, at its origin).
    expect(changed).toBeGreaterThan(0);
    expect(changed).toBeLessThanOrEqual(4);
  });
});
