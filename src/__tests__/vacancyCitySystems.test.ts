import { describe, expect, it } from 'vitest';
import { evaluateCitySystems, worstOffLandValueCutoff } from '../sim/citySystems.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { tileHousingCapacity } from '../sim/serviceCapacity.ts';
import { MAP_SIZE, type Tile } from '../types.ts';

function clearAll(world: WorldState): void {
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.moisture = 25;
      t.fertility = 60;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.ownerCivId = null;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.structure = 'none';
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
      t.vacantSince = undefined;
    }
  }
}

function setStruct(world: WorldState, x: number, y: number, st: Tile['structure'], civId: number): Tile {
  const t = world.tiles[y][x];
  const def = STRUCTURE_DEFS[st];
  t.ownerCivId = civId;
  t.structure = st;
  t.structureEra = 3;
  t.level = 1;
  t.maxHp = def.maxHp;
  t.hp = def.maxHp;
  t.buildProgress = 100;
  t.zone = 'none';
  t.multiTileOrigin = null;
  t.multiTileSize = null;
  if (st === 'aqueduct') t.waterPipe = true;
  return t;
}

/** Capital + power + water, a road row at y=20 and `homes` houses along y=19. Single civ alive. */
function cityWithHomes(homes: number, residents: number): { world: WorldState; civId: number; houses: Tile[] } {
  const world = new WorldState('living_pantheon', 2026);
  const civ = world.civs[0];
  for (const other of world.civs) if (other !== civ) other.isAlive = false;
  clearAll(world);
  civ.isAlive = true;
  civ.era = 2;
  setStruct(world, 20, 20, 'town_hall', civ.id);
  for (let x = 21; x < 21 + homes + 2; x++) setStruct(world, x, 20, 'road', civ.id);
  setStruct(world, 20, 21, 'aqueduct', civ.id);
  setStruct(world, 20, 22, 'power_plant', civ.id);
  const houses: Tile[] = [];
  for (let i = 0; i < homes; i++) {
    const h = setStruct(world, 21 + i, 19, 'house', civ.id);
    // Base land value is 34 + fertility * 0.14, so fertility spreads the homes over a land-value range.
    h.fertility = Math.min(100, i * 5);
    houses.push(h);
  }
  civ.residents = residents;
  civ.population = residents;
  return { world, civId: civ.id, houses };
}

describe('vacancy in city systems', () => {
  it('a vacant home contributes zero housing capacity', () => {
    const { houses } = cityWithHomes(1, 10);
    const house = houses[0];
    expect(tileHousingCapacity(house, 'none')).toBeGreaterThan(0);
    house.vacantSince = 12;
    expect(tileHousingCapacity(house, 'none')).toBe(0);
    house.vacantSince = undefined;
    expect(tileHousingCapacity(house, 'none')).toBeGreaterThan(0);
  });

  it('a vacant shop contributes zero jobs', () => {
    const { world, civId } = cityWithHomes(1, 10);
    const shop = setStruct(world, 22, 21, 'market', civId);
    const open = evaluateCitySystems(world).get(civId)!;
    shop.vacantSince = 5;
    const closed = evaluateCitySystems(world).get(civId)!;
    expect(open.jobsAvailable - closed.jobsAvailable).toBeGreaterThan(0);
    expect(closed.comJobs).toBe(open.comJobs - (open.jobsAvailable - closed.jobsAvailable));
    shop.vacantSince = undefined;
    expect(evaluateCitySystems(world).get(civId)!.jobsAvailable).toBe(open.jobsAvailable);
  });

  it('with high unemployment only the worst-off share of homes get the job flag, not all', () => {
    const { world, civId, houses } = cityWithHomes(20, 90);
    const report = evaluateCitySystems(world).get(civId)!;
    const workforce = report.workforce;
    const unemployed = Math.max(0, workforce - report.jobsAvailable);
    // The scenario must really be one of high unemployment.
    expect(workforce).toBeGreaterThan(report.jobsAvailable * 1.25);
    expect(unemployed).toBeGreaterThanOrEqual(6);
    const flagged = houses.filter((h) => h.missingUtility === 'job');
    const ok = houses.filter((h) => h.missingUtility === 'none');
    expect(flagged.length + ok.length).toBe(houses.length);
    expect(flagged.length).toBeGreaterThan(0);
    expect(ok.length).toBeGreaterThan(0);
    const share = Math.min(1, unemployed / workforce);
    expect(flagged.length).toBeGreaterThanOrEqual(Math.floor(share * houses.length) - 1);
    expect(flagged.length).toBeLessThanOrEqual(Math.ceil(share * houses.length) + 1);
    // Flagged homes are the worst off: none is better off than an unflagged home.
    const maxFlaggedLv = Math.max(...flagged.map((h) => h.landValue ?? 0));
    const minOkLv = Math.min(...ok.map((h) => h.landValue ?? 0));
    expect(maxFlaggedLv).toBeLessThanOrEqual(minOkLv);
    // Employment numbers are unchanged by which homes are flagged.
    expect(report.joblessBuildings).toBe(flagged.length);
  });

  it('flags every home when the city has no jobs at all', () => {
    const { world, houses } = cityWithHomes(6, 40);
    world.tiles[20][20].structure = 'none';
    world.tiles[22][20].structure = 'none';
    evaluateCitySystems(world);
    for (const h of houses) expect(h.missingUtility === 'job' || h.missingUtility === 'road').toBe(true);
  });
});

describe('worstOffLandValueCutoff', () => {
  function rng(seed: number): () => number {
    let s = seed >>> 0;
    return () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  it('matches a sorted reference on random data', () => {
    const rand = rng(12345);
    for (let trial = 0; trial < 60; trial++) {
      const n = 1 + Math.floor(rand() * 400);
      const values = Array.from({ length: n }, () => 5 + Math.floor(rand() * 96));
      const share = rand();
      const sorted = [...values].sort((a, b) => a - b);
      const target = Math.max(1, Math.ceil(share * n));
      const expected = sorted[Math.min(n, target) - 1];
      const cutoff = worstOffLandValueCutoff(values, share);
      expect(cutoff).toBe(expected);
      const flagged = values.filter((v) => v <= cutoff).length;
      expect(flagged).toBeGreaterThanOrEqual(target);
    }
  });

  it('flags nothing for a zero share or no homes, and everything for a full share', () => {
    expect(worstOffLandValueCutoff([10, 20, 30], 0)).toBeLessThan(0);
    expect(worstOffLandValueCutoff([], 0.5)).toBeLessThan(0);
    const all = worstOffLandValueCutoff([10, 20, 100], 1);
    expect([10, 20, 100].every((v) => v <= all)).toBe(true);
  });
});
