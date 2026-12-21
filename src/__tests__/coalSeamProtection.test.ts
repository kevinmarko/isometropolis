/**
 * Coal is the player's feature: the computer civs never erase a coal seam by building (zone growth, site picks), and a
 * Coal Mine one of them captures in war digs and sells nothing.
 */
import { describe, expect, it } from 'vitest';
import { computeEconomyBreakdown, processZonesForCiv, stepCivilizationsTick } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { COAL_MINE_YIELD_PER_TICK } from '../sim/constants.ts';
import { invalidateDesirabilityCache } from '../sim/desirability.ts';
import { WorldState } from '../sim/engine.ts';
import type { Civilization, StructureType, Tile } from '../types.ts';

const SEAM_TONS = 120;

function put(world: WorldState, civ: Civilization, x: number, y: number, st: StructureType, extra: Partial<Tile> = {}): Tile {
  const t = world.tiles[y][x];
  t.structure = st;
  t.buildProgress = 100;
  t.level = 2;
  t.ownerCivId = civ.id;
  t.builtYear = 5;
  Object.assign(t, extra);
  return t;
}

describe('zone growth keeps the coal seams', () => {
  it('builds the empty lots around a seam but never on it, alone or inside a merged lot', () => {
    const world = new WorldState('living_pantheon', 9201);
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
        Object.assign(t, {
          elevation: 1,
          terrain: 'grass',
          moisture: 75,
          fertility: 50,
          structure: 'none',
          zone: 'none',
          zoneDensity: 1,
          multiTileOrigin: null,
          multiTileSize: null,
          ownerCivId: civ.id,
          historic: false,
          buildProgress: 0,
          blightLevel: 0,
          vacantSince: undefined,
          resourceNode: 'none',
          resourceAmount: 0,
        });
      }
    }
    put(world, civ, 40, 38, 'town_hall');
    put(world, civ, 42, 38, 'power_plant');
    put(world, civ, 43, 38, 'market');
    put(world, civ, 44, 38, 'hospital');
    put(world, civ, 46, 38, 'police_station');
    put(world, civ, 48, 38, 'fire_station');
    put(world, civ, 50, 38, 'university');
    for (let dx = -1; dx <= 20; dx++) {
      put(world, civ, 40 + dx, 39, 'road', { roadStyle: 'street', waterPipe: true });
      put(world, civ, 40 + dx, 43, 'road', { roadStyle: 'street', waterPipe: true });
    }
    // Three rows of zoned lots between the two streets, with a seam in the middle of each stretch.
    const seams: Tile[] = [];
    for (let y = 40; y <= 42; y++) {
      for (let x = 40; x <= 59; x++) {
        const zone = y === 40 ? 'residential' : y === 41 ? 'commercial' : 'industrial';
        Object.assign(world.tiles[y][x], { zone, zoneDensity: 1 });
      }
    }
    for (const [x, y] of [[44, 40], [50, 41], [55, 42], [45, 42]] as const) {
      const t = world.tiles[y][x];
      t.resourceNode = 'coal';
      t.resourceAmount = SEAM_TONS;
      seams.push(t);
    }
    evaluateCitySystems(world);

    for (let tick = 0; tick < 120; tick++) {
      world.totalTicks = tick;
      invalidateDesirabilityCache();
      processZonesForCiv(world, civ, { residential: 90, commercial: 90, industrial: 90 });
    }

    // Not vacuous: the zoned ground that is not a seam did grow.
    let built = 0;
    for (let y = 40; y <= 42; y++) {
      for (let x = 40; x <= 59; x++) {
        if (world.tiles[y][x].resourceNode !== 'coal' && world.tiles[y][x].structure !== 'none') built++;
      }
    }
    expect(built).toBeGreaterThan(20);
    for (const t of seams) {
      expect(t.structure).toBe('none');
      expect(t.resourceNode).toBe('coal');
      expect(t.resourceAmount).toBe(SEAM_TONS);
    }
  });
});

describe('zone growth keeps coal seams out of merged lots', () => {
  it('a merged lot never swallows a coal seam: dense lots grow around seams without covering one', () => {
    const world = new WorldState('living_pantheon', 9203);
    world.infiniteMana = true;
    world.paceYear = 40;
    const civ = world.getChosenCiv();
    civ.autoBuild = false;
    civ.era = 3;
    civ.population = 6000;
    civ.residents = 6000;
    civ.gold = 200_000;
    civ.food = 100_000;
    for (let y = 30; y < 80; y++) {
      for (let x = 30; x < 80; x++) {
        Object.assign(world.tiles[y][x], {
          elevation: 1,
          terrain: 'grass',
          moisture: 75,
          fertility: 50,
          structure: 'none',
          zone: 'none',
          zoneDensity: 1,
          multiTileOrigin: null,
          multiTileSize: null,
          ownerCivId: civ.id,
          historic: false,
          buildProgress: 0,
          blightLevel: 0,
          vacantSince: undefined,
          resourceNode: 'none',
          resourceAmount: 0,
        });
      }
    }
    put(world, civ, 40, 36, 'town_hall');
    put(world, civ, 42, 36, 'power_plant');
    put(world, civ, 43, 36, 'market');
    put(world, civ, 44, 36, 'hospital');
    put(world, civ, 46, 36, 'police_station');
    put(world, civ, 48, 36, 'fire_station');
    put(world, civ, 50, 36, 'university');
    for (let dx = -1; dx <= 24; dx++) {
      put(world, civ, 40 + dx, 37, 'road', { roadStyle: 'street', waterPipe: true });
      put(world, civ, 40 + dx, 46, 'road', { roadStyle: 'street', waterPipe: true });
    }
    // Eight rows of high-density zoned lots between two streets: room for 2x1, 2x2 and slab parcels. A seam sits on
    // every fifth column of every other row, so a merged parcel has plenty of seams to swallow if nothing stops it.
    const seams: Tile[] = [];
    for (let y = 38; y <= 45; y++) {
      for (let x = 40; x <= 63; x++) {
        Object.assign(world.tiles[y][x], { zone: y < 42 ? 'residential' : 'commercial', zoneDensity: 3 });
        if (x % 5 === 2 && y % 2 === 0) {
          world.tiles[y][x].resourceNode = 'coal';
          world.tiles[y][x].resourceAmount = SEAM_TONS;
          seams.push(world.tiles[y][x]);
        }
      }
    }
    evaluateCitySystems(world);
    for (let tick = 0; tick < 200; tick++) {
      world.totalTicks = tick;
      invalidateDesirabilityCache();
      processZonesForCiv(world, civ, { residential: 95, commercial: 95, industrial: 95 });
    }

    // Not vacuous: parcels of more than one tile really were merged in this block.
    let merged = 0;
    for (let y = 38; y <= 45; y++) {
      for (let x = 40; x <= 63; x++) {
        const t = world.tiles[y][x];
        if (t.multiTileOrigin !== null && t.structure !== 'none') merged++;
      }
    }
    expect(merged).toBeGreaterThan(10);
    for (const t of seams) {
      expect(t.structure, `structure at ${t.x},${t.y}`).toBe('none');
      expect(t.multiTileOrigin, `lot over ${t.x},${t.y}`).toBeNull();
      expect(t.resourceNode).toBe('coal');
      expect(t.resourceAmount).toBe(SEAM_TONS);
    }
  });
});

describe('a seeded rival run keeps the seams', () => {
  it('a rival building out a city strewn with seams builds around them and erases none', () => {
    const world = new WorldState('living_pantheon', 4242);
    world.infiniteMana = true;
    const player = world.getChosenCiv();
    player.autoBuild = false; // only the rivals build; the player's own city is not what is under test
    const rival = world.civs.find((c) => c.id !== player.id && c.isAlive && c.capital)!;
    const cap = rival.capital!;
    // Seams on every second dry tile around the rival's capital: any site the AI picks has a seam next to it or under it.
    const seams: Tile[] = [];
    for (let y = cap.y - 10; y <= cap.y + 10; y++) {
      for (let x = cap.x - 10; x <= cap.x + 10; x++) {
        const t = world.tiles[y]?.[x];
        if (!t || (x + y) % 2 !== 0 || t.structure !== 'none' || t.resourceNode !== 'none') continue;
        if (t.elevation < 1 || t.elevation > 2 || t.terrain === 'lava') continue;
        t.resourceNode = 'coal';
        t.resourceAmount = SEAM_TONS;
        seams.push(t);
      }
    }
    expect(seams.length).toBeGreaterThan(30);
    for (let tick = 1; tick <= 150; tick++) {
      world.totalTicks = tick;
      stepCivilizationsTick(world);
    }
    // Not vacuous: the rival really did build in the seamed ground.
    let built = 0;
    for (let y = cap.y - 12; y <= cap.y + 12; y++) {
      for (let x = cap.x - 12; x <= cap.x + 12; x++) {
        const t = world.tiles[y]?.[x];
        if (t && t.ownerCivId === rival.id && t.structure !== 'none' && t.resourceNode !== 'coal') built++;
      }
    }
    expect(built).toBeGreaterThan(10);
    // Transport (a street, a highway ramp) may still cross a seam: that is not a building site. Everything else may not.
    const transport = new Set<StructureType>(['road', 'highway_ramp']);
    for (const t of seams) {
      if (transport.has(t.structure)) continue;
      expect(t.structure, `structure at ${t.x},${t.y}`).toBe('none');
      expect(t.resourceNode, `seam at ${t.x},${t.y}`).toBe('coal');
      expect(t.resourceAmount).toBe(SEAM_TONS);
    }
  }, 120_000);
});

describe('a Coal Mine captured by a computer civ', () => {
  it('digs and sells nothing: the seam, the stockpile and the preview stay as they were', () => {
    const world = new WorldState('living_pantheon', 9202);
    const player = world.getChosenCiv();
    const rival = world.civs.find((c) => c.id !== player.id && c.isAlive)!;
    expect(rival).toBeDefined();
    expect(rival.coal).toBe(0); // computer civs still carry the field: saves round-trip it
    expect(rival.capital).not.toBeNull();
    const cap = rival.capital!;

    // The rival's finished Coal Mine on a seam beside its capital (as if taken in war), and a player's mine as the control.
    const rivalSeam = put(world, rival, cap.x + 3, cap.y + 3, 'coal_mine', {
      terrain: 'hill',
      elevation: 2,
      resourceNode: 'coal',
      resourceAmount: SEAM_TONS,
    });
    const home = player.capital!;
    const ownSeam = put(world, player, home.x + 3, home.y + 3, 'coal_mine', {
      terrain: 'hill',
      elevation: 2,
      resourceNode: 'coal',
      resourceAmount: SEAM_TONS,
    });
    rival.coal = 40; // a stockpile that would otherwise start selling

    const econ = computeEconomyBreakdown(world, rival);
    expect(econ.coalPerTick).toBe(0);
    expect(econ.coalSalesGoldPerTick).toBe(0);

    stepCivilizationsTick(world);

    expect(rivalSeam.structure).toBe('coal_mine');
    expect(rivalSeam.resourceNode).toBe('coal');
    expect(rivalSeam.resourceAmount).toBe(SEAM_TONS);
    expect(rival.coal).toBe(40); // nothing dug, nothing sold: no coal gold reached the rival's treasury
    // Control: the same tick did dig the player's seam.
    expect(SEAM_TONS - ownSeam.resourceAmount).toBeCloseTo(COAL_MINE_YIELD_PER_TICK, 9);
  });
});
