/**
 * Industrial zoning builds what the city needs (src/sim/industrialNeeds.ts + the picker in civAi.ts).
 *
 *  - computeIndustrialNeeds turns food and goods numbers into a small per-tick budget (granaries capped at 2).
 *  - The picker tilts hard toward a needed building, but only beside a farm or cluster it would serve, and never
 *    over a forest or hill resource lot.
 *  - The tilt changes odds only: validity stays static (no churn once the shortage clears) and seeded worlds are
 *    reproducible.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { pickArchetypeForZone } from '../sim/civAi.ts';
import { computeIndustrialNeeds, FOOD_NET_MARGIN, scanLocalIndustrySupport } from '../sim/industrialNeeds.ts';
import { createDefaultCrisisSettings } from '../sim/crisisSettings.ts';
import { evaluateCitySystems, type CitySystemsReport } from '../sim/citySystems.ts';
import type { IndustrialNeeds, StructureType, Tile, ZoneDensity } from '../types.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

function flatWorld(seed: number): WorldState {
  const world = cachedWorldFromKey(`living_pantheon:${seed}`, () => new WorldState('living_pantheon', seed));
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  civ.autoBuild = false;
  civ.era = 2;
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

/** A stockpile that outlasts the strip city's drain by hundreds of ticks. */
const HIGH_FOOD = 100_000;
const OX = 40;
const OY = 40;
const COLS = 12;
const ROWS = 3;

/**
 * A road-fronted industrial strip with a row of finished farms just north of the road. `food` is the stockpile; a
 * big population on a few farms makes the net food negative, so the city is short of food.
 */
function farmStrip(seed: number, opts: { food: number; density?: ZoneDensity; forestRow?: boolean; noFarms?: boolean }) {
  const world = flatWorld(seed);
  const civ = world.getChosenCiv();
  civ.population = 3000;
  civ.residents = 3000;
  civ.food = opts.food;
  civ.wood = civ.stone = civ.gold = civ.knowledge = 5000;
  put(world, OX, OY - 4, 'town_hall');
  put(world, OX + 2, OY - 4, 'power_plant');
  for (let dx = -1; dx <= COLS; dx++) put(world, OX + dx, OY - 1, 'road', { roadStyle: 'street', waterPipe: true });
  if (!opts.noFarms) {
    for (const dx of [0, COLS - 2]) put(world, OX + dx, OY - 2, 'farm', { zone: 'none' });
  }
  for (let dy = 0; dy < ROWS; dy++) {
    for (let dx = 0; dx < COLS; dx++) {
      const t = world.tiles[OY + dy][OX + dx];
      t.zone = 'industrial';
      t.zoneDensity = opts.density ?? 2;
      t.landValue = 60;
      if (opts.forestRow && dy === ROWS - 1) t.terrain = 'forest';
    }
  }
  evaluateCitySystems(world);
  return world;
}

function stripStructures(world: WorldState): StructureType[] {
  const out: StructureType[] = [];
  for (let dy = 0; dy < ROWS; dy++) {
    for (let dx = 0; dx < COLS; dx++) out.push(world.tiles[OY + dy][OX + dx].structure);
  }
  return out;
}

const count = (list: StructureType[], st: StructureType): number => list.filter((s) => s === st).length;

function fakeSystems(goodsProduced: number, goodsDemanded: number): CitySystemsReport {
  return { goodsProduced, goodsDemanded } as CitySystemsReport;
}

describe('computeIndustrialNeeds', () => {
  it('asks for granaries only when food is short, capped at 2', () => {
    const world = flatWorld(8001);
    const civ = world.getChosenCiv();
    civ.population = 100;
    civ.food = 10;
    const sys = fakeSystems(50, 50);
    expect(computeIndustrialNeeds(world, civ, sys, FOOD_NET_MARGIN + 1).granaries).toBe(0);
    expect(computeIndustrialNeeds(world, civ, sys, FOOD_NET_MARGIN).granaries).toBe(0);
    expect(computeIndustrialNeeds(world, civ, sys, FOOD_NET_MARGIN - 2).granaries).toBe(1); // 2 short: one granary (+2.5)
    expect(computeIndustrialNeeds(world, civ, sys, FOOD_NET_MARGIN - 3).granaries).toBe(2); // 3 short: two granaries
    expect(computeIndustrialNeeds(world, civ, sys, -40).granaries).toBe(2); // never more than 2 per tick
    // A big, slowly draining stock is a cushion, not a shortage.
    civ.food = 5000;
    expect(computeIndustrialNeeds(world, civ, sys, -5).granaries).toBe(0);
    // ...but a stock that will run dry soon is.
    civ.food = 100;
    expect(computeIndustrialNeeds(world, civ, sys, -5).granaries).toBe(2);
  });

  it('asks for warehouses when freight is jammed and goods makers when goods run short', () => {
    const world = flatWorld(8002);
    const civ = world.getChosenCiv();
    civ.food = 5000;
    const base = computeIndustrialNeeds(world, civ, fakeSystems(50, 50), 5);
    expect(base).toEqual({ granaries: 0, warehouses: 0, goodsMakers: 0 });

    const short = computeIndustrialNeeds(world, civ, fakeSystems(20, 80), 5);
    expect(short.goodsMakers).toBeGreaterThanOrEqual(1);
    expect(short.goodsMakers).toBeLessThanOrEqual(3);
    // A trivial gap is noise.
    expect(computeIndustrialNeeds(world, civ, fakeSystems(48, 50), 5).goodsMakers).toBe(0);

    civ.supplyChainReport = {
      civId: civ.id,
      extractorCount: 0,
      processorCount: 0,
      warehouseAndDepotCount: 0,
      rawToFactoryReachPct: 100,
      factoryToRetailReachPct: 100,
      stockoutBuildingCount: 0,
      jammedFreightCorridors: 0,
      logisticsHubBonusPct: 0,
      spatialSupplyMult: 1,
      districtStatuses: [
        {
          districtId: 1,
          districtName: 'Docks',
          supplyAccessPct: 40,
          stockout: true,
          bottleneckBlocked: false,
          railOrPortBypassed: false,
          retailEfficiencyMult: 1,
          cause: 'jammed_road',
        },
      ],
    };
    expect(computeIndustrialNeeds(world, civ, fakeSystems(50, 50), 5).warehouses).toBe(1);
  });
});

describe('the zone picker follows the needs', () => {
  it('tilt is strong: with a need open, at least half of eligible lots take the needed building', () => {
    const world = farmStrip(8101, { food: 5 });
    const civ = world.getChosenCiv();
    const needs: IndustrialNeeds = { granaries: 1000, warehouses: 0, goodsMakers: 0 };
    // Eligible: an industrial lot with a farm that has no granary within the local scan.
    const eligible: Tile[] = [];
    for (let dy = 0; dy < ROWS; dy++) {
      for (let dx = 0; dx < COLS; dx++) {
        const t = world.tiles[OY + dy][OX + dx];
        if (scanLocalIndustrySupport(world, t.x, t.y, civ.id).unsuppliedFarms > 0) eligible.push(t);
      }
    }
    expect(eligible.length).toBeGreaterThanOrEqual(12);
    let granaries = 0;
    for (const t of eligible) {
      if (pickArchetypeForZone(world, t, 'industrial', 2, undefined, needs) === 'granary') granaries++;
    }
    expect(granaries / eligible.length).toBeGreaterThanOrEqual(0.5);
    // Every granary pick spent one from the budget.
    expect(needs.granaries).toBe(1000 - granaries);
  });

  it('stops tilting when the budget is spent', () => {
    const world = farmStrip(8102, { food: 5 });
    const needs: IndustrialNeeds = { granaries: 2, warehouses: 0, goodsMakers: 0 };
    let granaries = 0;
    for (let i = 0; i < 40; i++) {
      const t = world.tiles[OY + (i % ROWS)][OX + (i % COLS)];
      if (pickArchetypeForZone(world, t, 'industrial', 2, undefined, needs) === 'granary') granaries++;
    }
    expect(granaries).toBe(2);
    expect(needs.granaries).toBe(0);
  });

  it('does not tilt toward granaries where there is no farm to serve, or at tier 3', () => {
    const noFarms = farmStrip(8103, { food: 5, noFarms: true });
    const needs: IndustrialNeeds = { granaries: 1000, warehouses: 0, goodsMakers: 0 };
    for (let i = 0; i < 20; i++) {
      const t = noFarms.tiles[OY + (i % ROWS)][OX + (i % COLS)];
      expect(pickArchetypeForZone(noFarms, t, 'industrial', 2, undefined, needs)).not.toBe('granary');
    }
    const farms = farmStrip(8104, { food: 5 });
    for (let i = 0; i < 20; i++) {
      const t = farms.tiles[OY + (i % ROWS)][OX + (i % COLS)];
      expect(pickArchetypeForZone(farms, t, 'industrial', 3, undefined, needs)).not.toBe('granary');
    }
    expect(needs.granaries).toBe(1000);
  });

  it('a goods shortfall raises workshops and factories without touching validity', () => {
    const world = farmStrip(8105, { food: 5000, noFarms: true });
    const tally = (needs?: IndustrialNeeds): number => {
      let makers = 0;
      for (let i = 0; i < 60; i++) {
        const t = world.tiles[OY + (i % ROWS)][OX + (i % COLS)];
        const st = pickArchetypeForZone(world, t, 'industrial', 2, undefined, needs);
        if (st === 'workshop' || st === 'factory') makers++;
      }
      return makers;
    };
    const plain = tally();
    const gap = tally({ granaries: 0, warehouses: 0, goodsMakers: 1000 });
    expect(gap).toBeGreaterThan(plain);
  });

  it('a jammed-freight warehouse need lands a warehouse beside an unsupplied cluster', () => {
    const world = farmStrip(8106, { food: 5000, noFarms: true });
    for (let dx = 0; dx < COLS; dx += 2) put(world, OX + dx, OY - 2, 'factory', { zone: 'none' });
    const needs: IndustrialNeeds = { granaries: 0, warehouses: 1000, goodsMakers: 0 };
    let warehouses = 0;
    for (let i = 0; i < 20; i++) {
      const t = world.tiles[OY + (i % ROWS)][OX + (i % COLS)];
      if (pickArchetypeForZone(world, t, 'industrial', 2, undefined, needs) === 'warehouse') warehouses++;
    }
    expect(warehouses).toBeGreaterThanOrEqual(10);
  });
});

describe('a zoned strip in a live world', () => {
  it('a low-food city with a zoned strip beside farms builds at least 1 and at most 2 granaries in a pass, and no forest lot becomes a granary', () => {
    const world = farmStrip(8201, { food: 5, forestRow: true });
    expect(computeIndustrialNeeds(world, world.getChosenCiv(), fakeSystems(50, 50), -3).granaries).toBe(2);
    world.stepWorldTick();
    const built = stripStructures(world);
    expect(built.filter((s) => s !== 'none').length).toBeGreaterThanOrEqual(4);
    const granaries = count(built, 'granary');
    expect(granaries).toBeGreaterThanOrEqual(1);
    expect(granaries).toBeLessThanOrEqual(2);
    for (let dx = 0; dx < COLS; dx++) {
      expect(world.tiles[OY + ROWS - 1][OX + dx].structure).not.toBe('granary');
    }
  });

  it('with food high no extra granaries are built beyond the baseline', () => {
    const world = farmStrip(8202, { food: HIGH_FOOD });
    const civ = world.getChosenCiv();
    for (let i = 0; i < 6; i++) {
      civ.food = HIGH_FOOD;
      world.stepWorldTick();
    }
    expect(count(stripStructures(world), 'granary')).toBe(0);
  });

  it('granaries survive 20 ticks after food recovers (no redevelopment churn)', () => {
    for (const density of [2, 3] as ZoneDensity[]) {
      const world = farmStrip(8203 + density, { food: 5, density });
      const civ = world.getChosenCiv();
      world.stepWorldTick();
      const granaries: Tile[] = [];
      for (let dy = 0; dy < ROWS; dy++) {
        for (let dx = 0; dx < COLS; dx++) {
          const t = world.tiles[OY + dy][OX + dx];
          if (t.structure === 'granary') granaries.push(t);
        }
      }
      expect(granaries.length).toBeGreaterThanOrEqual(1);
      for (let i = 0; i < 20; i++) {
        civ.food = HIGH_FOOD; // food recovers
        world.stepWorldTick();
        for (const g of granaries) {
          expect(g.structure, `density ${density} tick ${i}`).toBe('granary');
        }
      }
    }
  });

  it('two seeded worlds produce identical structure grids', () => {
    const a = farmStrip(8301, { food: 5 });
    const b = farmStrip(8301, { food: 5 });
    for (let i = 0; i < 8; i++) {
      a.stepWorldTick();
      b.stepWorldTick();
    }
    const grid = (w: WorldState): string =>
      w.tiles
        .slice(30, 60)
        .map((row) => row.slice(30, 60).map((t) => t.structure).join(','))
        .join('\n');
    expect(grid(a)).toBe(grid(b));
    expect(count(stripStructures(a), 'granary')).toBeGreaterThanOrEqual(1);
  });

  it('works with supply crises off', () => {
    const world = farmStrip(8401, { food: 5 });
    world.crisisSettings = { ...createDefaultCrisisSettings(), supplyChain: false };
    world.stepWorldTick();
    const granaries = count(stripStructures(world), 'granary');
    expect(granaries).toBeGreaterThanOrEqual(1);
    expect(granaries).toBeLessThanOrEqual(2);
  });
});
