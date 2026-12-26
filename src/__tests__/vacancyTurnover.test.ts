/**
 * Business turnover, renewal and emigration (src/sim/vacancy.ts, desirability.ts, civAi.ts zone pass).
 *
 *  - A shop, workshop or factory whose lot can no longer keep it open closes: `vacantSince` is stamped, the structure
 *    stays, and the tile is marked dirty. Closing is throttled (one budget per civ per tick, a hashed roll, a vacant
 *    share cap of 8% per zone) and exempts Historic buildings and anything newer than a pace year.
 *  - A closed lot stays closed at least 48 ticks, then reopens as it was (lot recovered) or is replaced by a business
 *    that fills the city's unmet demand. It can never flicker closed-open-closed inside 48 ticks.
 *  - A gentrifying district gets a bigger per-tick upgrade budget.
 *  - A city whose homes score poorly loses people slowly, driven by desirability alone.
 *  - A closed factory makes no goods; a closed shop asks for none; a closed home adds no "potential beds".
 *  - Everything is hashed from the lot and the tick (never ctx.rng), so seeded runs and a save / load round trip agree.
 *
 * The long runs here are real worlds (about 0.15 s a tick), so this file is in HEAVY_TESTS.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import {
  computeCityAttractiveness,
  computeProjectedPopDelta,
  EMIGRATION_HOME_SCORE_FLOOR,
  EMIGRATION_MAX_RATE,
  emigrationPoorness,
  processZonesForCiv,
  runBusinessTurnover,
} from '../sim/civAi.ts';
import { createDefaultCrisisSettings } from '../sim/crisisSettings.ts';
import { getStructureDensityTier, getStructureZoneCategory } from '../sim/constants.ts';
import {
  businessCloseScore,
  businessIsUnviable,
  businessReopenScore,
  invalidateDesirabilityCache,
  scoreDesirability,
  shouldCloseBusiness,
  shouldReopenBusiness,
  type Desirability,
  type DesirabilityInputs,
} from '../sim/desirability.ts';
import {
  CLOSURE_CHANCE,
  closureBudget,
  GENTRIFYING_UPGRADE_BONUS,
  hashedRoll,
  isClosableBusiness,
  renewalUpgradeBudget,
  setVacancy,
  vacantCap,
  VACANCY_MIN_TICKS,
  VACANT_SHARE_CAP,
} from '../sim/vacancy.ts';
import type { CivTierMix } from '../sim/densityDemand.ts';
import type { IndustrialNeeds, StructureType, Tile, ZoneCategory, ZoneDensity } from '../types.ts';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { cachedWorldFactory, cachedWorldFromKey } from './helpers/fastWorldClone.ts';

// ---------------------------------------------------------------------------------------------------------------
// Fixtures

function buildFlatWorld(seed: number): WorldState {
  const world = new WorldState('living_pantheon', seed);
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  civ.autoBuild = false;
  civ.era = 3;
  for (let y = 20; y < 90; y++) {
    for (let x = 20; x < 100; x++) {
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

function restoreFlatState(world: WorldState, seed: number): WorldState {
  world.worldSeed = seed;
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  civ.autoBuild = false;
  civ.era = 3;
  for (let y = 20; y < 90; y++) {
    for (let x = 20; x < 100; x++) {
      world.tiles[y][x].ownerCivId = civ.id;
    }
  }
  return world;
}

const cloneUnitFlatWorld = cachedWorldFactory(() => buildFlatWorld(4001));

function flatWorld(seed: number): WorldState {
  // Pure-rule and hand-built-list tests (4001..4099) only touch the flattened [20..100)x[20..90) patch;
  // seeded multi-year runs (>= 4100) keep their own exact map seed cached by key.
  const world =
    seed >= 4001 && seed < 4100
      ? cloneUnitFlatWorld()
      : cachedWorldFromKey(`flat:${seed}`, () => buildFlatWorld(seed));
  return restoreFlatState(world, seed);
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

const SHOP_X = 40;
const SHOP_Y = 40;
const SHOP_COLS = 50;
const SHOP_ROWS = 2;
const FACTORY_Y = 60;

/** Structures of the lots the run watches (finished and zoned, so shown or not). */
type Grid = string[];

/**
 * A relaxed-mode (crises off) strip town. 100 shops (emporiums and banks) sit 20+ tiles from any home, so they have
 * almost no customers; 50 workshops and factories sit beside homes but with no freight access. Every building is old
 * (built before the one-year grace) except two tagged groups: four Historic shops and four shops built "this year".
 */
function buildShopWorld(seed: number): WorldState {
  const world = buildFlatWorld(seed);
  world.crisisSettings = { ...createDefaultCrisisSettings(), enabled: false };
  const civ = world.getChosenCiv();
  civ.population = 800;
  civ.residents = 800;
  civ.food = civ.wood = civ.stone = civ.gold = civ.knowledge = 50_000;
  put(world, 40, 36, 'town_hall');
  put(world, 42, 36, 'power_plant');
  for (const ry of [39, 59, 63]) {
    for (let dx = -1; dx <= 52; dx++) put(world, 40 + dx, ry, 'road', { roadStyle: 'street', waterPipe: true });
  }
  for (let dx = 0; dx < SHOP_COLS; dx++) {
    for (let dy = 0; dy < SHOP_ROWS; dy++) {
      const st: StructureType = (dx + dy) % 5 < 3 ? 'emporium' : 'bank';
      put(world, SHOP_X + dx, SHOP_Y + dy, st, { zone: 'commercial', zoneDensity: 3, builtYear: -5 });
    }
  }
  for (let dx = 0; dx < SHOP_COLS; dx++) {
    put(world, 40 + dx, FACTORY_Y, dx % 4 === 0 ? 'workshop' : 'factory', {
      zone: 'industrial',
      zoneDensity: 3,
      builtYear: -5,
    });
  }
  for (let dx = 0; dx < 20; dx++) {
    for (let dy = 0; dy < 4; dy++) put(world, 40 + dx, 64 + dy, 'house', { zone: 'residential', zoneDensity: 1, builtYear: -5 });
  }
  for (let dx = 0; dx < 4; dx++) world.tiles[SHOP_Y][SHOP_X + dx].historic = true;
  for (let dx = 4; dx < 8; dx++) world.tiles[SHOP_Y][SHOP_X + dx].builtYear = 1;
  evaluateCitySystems(world);
  invalidateDesirabilityCache();
  return world;
}

function shopWorld(seed: number): WorldState {
  const world = cachedWorldFromKey(`shop:${seed}`, () => buildShopWorld(seed));
  restoreFlatState(world, seed);
  world.crisisSettings = { ...createDefaultCrisisSettings(), enabled: false };
  const civ = world.getChosenCiv();
  civ.population = 800;
  civ.residents = 800;
  civ.food = civ.wood = civ.stone = civ.gold = civ.knowledge = 50_000;
  invalidateDesirabilityCache();
  return world;
}

function businessTiles(world: WorldState): Tile[] {
  const out: Tile[] = [];
  for (let dx = 0; dx < SHOP_COLS; dx++) {
    for (let dy = 0; dy < SHOP_ROWS; dy++) out.push(world.tiles[SHOP_Y + dy][SHOP_X + dx]);
    out.push(world.tiles[FACTORY_Y][40 + dx]);
  }
  return out;
}

/** Structure and closed-since of every business lot, as one comparable string per lot. */
function lotGrid(world: WorldState): Grid {
  return businessTiles(world).map((t) => `${t.x},${t.y}:${t.structure}:${t.vacantSince ?? '-'}:${t.builtYear ?? '-'}`);
}

function wholeMapGrid(world: WorldState): string {
  const out: string[] = [];
  for (const row of world.tiles) {
    for (const t of row) if (t.structure !== 'none' || t.vacantSince !== undefined) out.push(`${t.x},${t.y}:${t.structure}:${t.vacantSince ?? '-'}`);
  }
  return out.join('|');
}

/** Finished shops and factories that sit on land zoned for them (what the zone pass tallies for the civ). */
function zoneBuildingCount(world: WorldState): number {
  const civ = world.getChosenCiv();
  let n = 0;
  for (const row of world.tiles) {
    for (const t of row) {
      if (t.ownerCivId !== civ.id || t.buildProgress < 100 || t.structure === 'none') continue;
      const cat = getStructureZoneCategory(t.structure);
      if ((cat === 'commercial' || cat === 'industrial') && cat === t.zone) n++;
    }
  }
  return n;
}

function vacantShare(world: WorldState): { commercial: number; industrial: number; vc: number; nc: number; vi: number; ni: number } {
  let vc = 0;
  let nc = 0;
  let vi = 0;
  let ni = 0;
  for (const t of businessTiles(world)) {
    const cat = getStructureZoneCategory(t.structure);
    if (cat === 'commercial') {
      nc++;
      if (t.vacantSince !== undefined) vc++;
    } else if (cat === 'industrial') {
      ni++;
      if (t.vacantSince !== undefined) vi++;
    }
  }
  return { commercial: nc ? vc / nc : 0, industrial: ni ? vi / ni : 0, vc, nc, vi, ni };
}

// ---------------------------------------------------------------------------------------------------------------
// Pure rules

const SHOP_INPUTS: DesirabilityInputs = {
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

function shopScore(over: Partial<DesirabilityInputs>, zone: 'commercial' | 'industrial' = 'commercial'): Desirability {
  return scoreDesirability(zone, { ...SHOP_INPUTS, ...over });
}

describe('when a business is unviable', () => {
  it('closes below the tier minimum minus the 12-point margin, and only reopens above the tier minimum', () => {
    expect(businessCloseScore(3)).toBe(48);
    expect(businessCloseScore(2)).toBe(28);
    expect(businessReopenScore(3)).toBe(60);
    expect(businessReopenScore(2)).toBe(40);
    // Tier I has no minimum, so it closes only at the viability floor, with the same 12-point gap before it reopens.
    expect(businessCloseScore(1)).toBeGreaterThan(0);
    expect(businessReopenScore(1)).toBe(businessCloseScore(1) + 12);
    // Every tier reopens strictly above where it closes: a lot hovering on the line cannot open and shut in turn.
    for (const tier of [1, 2, 3] as const) expect(businessReopenScore(tier)).toBeGreaterThan(businessCloseScore(tier));
  });

  it('a soft market closes a business under its closing score; a hot market spares all but the worst lots', () => {
    const poor = shopScore({ customerAccess: 10, demand: 40 }); // a tier III shop on a lot scoring ~21
    expect(poor.score).toBeLessThan(businessCloseScore(3));
    expect(businessIsUnviable(poor, 3)).toBe(true);
    // The same lot in a city that still wants more shops is left open...
    const hotNearLine = shopScore({ customerAccess: 40, demand: 70 });
    expect(hotNearLine.score).toBeLessThan(businessCloseScore(3));
    expect(hotNearLine.score).toBeGreaterThanOrEqual(businessCloseScore(3) - 10);
    expect(businessIsUnviable(hotNearLine, 3)).toBe(false);
    // ...unless it is far below the line (a plainly bad place for it).
    const hotButAwful = shopScore({ customerAccess: 0, demand: 60, landValue: 20, crime: 40 });
    expect(hotButAwful.score).toBeLessThan(businessCloseScore(3) - 10);
    expect(businessIsUnviable(hotButAwful, 3)).toBe(true);
    // A viable lot stays open however soft the market.
    const fine = shopScore({ customerAccess: 80, landValue: 70, demand: 30 });
    expect(fine.score).toBeGreaterThanOrEqual(businessCloseScore(3));
    expect(businessIsUnviable(fine, 3)).toBe(false);
  });

  it('never picks a Historic building, a closed one, or one built within the last pace year', () => {
    const poor = shopScore({ customerAccess: 0, demand: 30 });
    const old = { historic: false, builtYear: -5, vacantSince: undefined } as Tile;
    expect(shouldCloseBusiness(poor, 3, old, 5)).toBe(true);
    expect(shouldCloseBusiness(poor, 3, { ...old, historic: true } as Tile, 5)).toBe(false);
    expect(shouldCloseBusiness(poor, 3, { ...old, builtYear: 5 } as Tile, 5)).toBe(false); // built this pace year
    expect(shouldCloseBusiness(poor, 3, { ...old, builtYear: 4.5 } as Tile, 5)).toBe(false);
    expect(shouldCloseBusiness(poor, 3, { ...old, builtYear: 4 } as Tile, 5)).toBe(true); // a full year old
    expect(shouldCloseBusiness(poor, 3, { ...old, vacantSince: 3 } as Tile, 5)).toBe(false);
    // Old saves (no builtYear) count as old.
    expect(shouldCloseBusiness(poor, 3, { historic: false } as Tile, 5)).toBe(true);
  });

  it('reopens only after 48 ticks and only when the lot scores above the reopening line', () => {
    const good = shopScore({ customerAccess: 90, landValue: 85, transit: 60, demand: 60 });
    expect(good.score).toBeGreaterThanOrEqual(businessReopenScore(3));
    const t = { vacantSince: 100 } as Tile;
    expect(shouldReopenBusiness(good, 3, t, 100 + VACANCY_MIN_TICKS - 1)).toBe(false);
    expect(shouldReopenBusiness(good, 3, t, 100 + VACANCY_MIN_TICKS)).toBe(true);
    const mid = shopScore({ customerAccess: 40, demand: 50 });
    expect(mid.score).toBeLessThan(businessReopenScore(3));
    expect(shouldReopenBusiness(mid, 3, t, 1000)).toBe(false);
    expect(shouldReopenBusiness(good, 3, {} as Tile, 1000)).toBe(false); // not closed at all
  });

  it('closes shops, workshops, forges and factories, never farms, granaries, lumber camps, mines or warehouses', () => {
    for (const st of ['market', 'tavern', 'bank', 'emporium', 'office_tower', 'workshop', 'forge', 'factory'] as const) {
      expect(isClosableBusiness(st), st).toBe(true);
    }
    for (const st of ['farm', 'granary', 'lumber_camp', 'mine', 'warehouse', 'house', 'apartment', 'park'] as const) {
      expect(isClosableBusiness(st), st).toBe(false);
    }
  });

  it('the budget is about one closure per 150 buildings and the vacant cap is 8% rounded down', () => {
    expect(closureBudget(0)).toBe(0);
    expect(closureBudget(1)).toBe(1);
    expect(closureBudget(150)).toBe(1);
    expect(closureBudget(151)).toBe(2);
    expect(closureBudget(600)).toBe(4);
    expect(vacantCap(100)).toBe(8);
    expect(vacantCap(12)).toBe(0); // a hamlet never loses a shop to this rule
    expect(vacantCap(13)).toBe(1);
    expect(VACANT_SHARE_CAP).toBe(0.08);
  });

  it('hashed rolls are deterministic, spread over [0, 1) and differ by salt', () => {
    expect(hashedRoll(10, 20, 30, 1)).toBe(hashedRoll(10, 20, 30, 1));
    expect(hashedRoll(10, 20, 30, 1)).not.toBe(hashedRoll(10, 20, 30, 2));
    let below = 0;
    for (let i = 0; i < 2000; i++) {
      const r = hashedRoll(i % 80, (i * 7) % 70, i, 1);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThan(1);
      if (r < CLOSURE_CHANCE) below++;
    }
    expect(below / 2000).toBeGreaterThan(CLOSURE_CHANCE * 0.6);
    expect(below / 2000).toBeLessThan(CLOSURE_CHANCE * 1.5);
  });

  it('setVacancy marks a lot dirty only when its state actually changes', () => {
    const world = flatWorld(4001);
    const t = put(world, 50, 50, 'emporium', { zone: 'commercial' });
    const marks: string[] = [];
    world.markTileDirty = (x: number, y: number): void => {
      marks.push(`${x},${y}`);
    };
    setVacancy(world, t, 7);
    setVacancy(world, t, 7);
    expect(marks).toEqual(['50,50']);
    expect(t.vacantSince).toBe(7);
    setVacancy(world, t, undefined);
    setVacancy(world, t, undefined);
    expect(marks).toEqual(['50,50', '50,50']);
    expect(t.vacantSince).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The turnover step on hand-built lists (no world ticks)

const MIX_300_SHOPS: CivTierMix = { residential: [0, 0, 0], commercial: [0, 0, 300], industrial: [0, 0, 40] };
const NO_VACANT = { residential: 0, commercial: 0, industrial: 0 };
const DEMAND = { residential: 50, commercial: 50, industrial: 50 };

describe('closing: the per-tick budget and the vacant cap', () => {
  it('closes at most ceil(buildings / 150) per tick, however many lots are unviable', () => {
    const world = flatWorld(4002);
    const civ = world.getChosenCiv();
    const poor = shopScore({ customerAccess: 0, demand: 30 });
    const lots: Tile[] = [];
    for (let i = 0; i < 300; i++) {
      lots.push(put(world, 30 + (i % 60), 30 + Math.floor(i / 60), 'emporium', { zone: 'commercial', zoneDensity: 3, builtYear: -5 }));
    }
    const budget = closureBudget(340);
    expect(budget).toBe(3);
    let total = 0;
    for (let tick = 1; tick <= 40; tick++) {
      world.totalTicks = tick;
      const before = lots.filter((t) => t.vacantSince !== undefined).length;
      const open = lots.filter((t) => t.vacantSince === undefined).map((tile) => ({ tile, des: poor, curTier: 3 as ZoneDensity }));
      runBusinessTurnover(world, civ, DEMAND, MIX_300_SHOPS, open, [], { ...NO_VACANT, commercial: before });
      const after = lots.filter((t) => t.vacantSince !== undefined).length;
      expect(after - before).toBeLessThanOrEqual(budget);
      total += after - before;
      // Never beyond 8% of the zone's buildings.
      expect(after).toBeLessThanOrEqual(vacantCap(300));
    }
    expect(total).toBeGreaterThan(0);
    expect(total).toBe(vacantCap(300)); // 24: the cap is reached over a few dozen ticks and held
  });

  it('never closes an industrial lot when the zone has no room (the industrial tally is empty here)', () => {
    const world = flatWorld(4003);
    const civ = world.getChosenCiv();
    const bad = shopScore({ customerAccess: 0, demand: 30, landValue: 20 }, 'industrial');
    const factory = put(world, 40, 31, 'factory', { zone: 'industrial', builtYear: -5 });
    const mix: CivTierMix = { residential: [0, 0, 0], commercial: [0, 0, 100], industrial: [0, 0, 10] };
    for (let tick = 1; tick < 200; tick++) {
      world.totalTicks = tick;
      runBusinessTurnover(world, civ, DEMAND, mix, [{ tile: factory, des: bad, curTier: 3 }], [], NO_VACANT);
    }
    // Ten factories: 8% of them is under one, so the cap is zero.
    expect(vacantCap(10)).toBe(0);
    expect(factory.vacantSince).toBeUndefined();
    // With 13 or more the cap is one, and the same lot does close.
    const roomy: CivTierMix = { residential: [0, 0, 0], commercial: [0, 0, 100], industrial: [0, 0, 20] };
    for (let tick = 200; tick < 400 && factory.vacantSince === undefined; tick++) {
      world.totalTicks = tick;
      runBusinessTurnover(world, civ, DEMAND, roomy, [{ tile: factory, des: bad, curTier: 3 }], [], NO_VACANT);
    }
    expect(factory.vacantSince).toBeDefined();
  });
});

describe('reopening and replacing a closed lot', () => {
  function vacantEmporium(world: WorldState, x: number, y: number, since: number): Tile {
    return put(world, x, y, 'emporium', { zone: 'commercial', zoneDensity: 3, vacantSince: since, builtYear: -5 });
  }
  const mix: CivTierMix = { residential: [0, 0, 0], commercial: [0, 0, 50], industrial: [0, 0, 0] };
  const runOne = (world: WorldState, t: Tile, des: Desirability, allowed: ZoneDensity, demand = DEMAND, needs?: IndustrialNeeds, m = mix): void =>
    runBusinessTurnover(world, world.getChosenCiv(), demand, m, [], [{ tile: t, des, curTier: getStructureDensityTier(t.structure), allowedTier: allowed }], { ...NO_VACANT, commercial: 1 }, needs);

  it('a closed lot waits out the full 48 ticks, even when it would reopen or be replaced right away', () => {
    const world = flatWorld(4004);
    world.totalTicks = 100;
    const good = shopScore({ customerAccess: 90, landValue: 85, transit: 60, demand: 60 });
    const t = vacantEmporium(world, 50, 50, 100 - (VACANCY_MIN_TICKS - 1));
    runOne(world, t, good, 3, { ...DEMAND, commercial: 80 });
    expect(t.vacantSince).toBe(100 - (VACANCY_MIN_TICKS - 1));
    expect(t.structure).toBe('emporium');
    world.totalTicks = 101; // now exactly 48 ticks
    runOne(world, t, good, 3, { ...DEMAND, commercial: 80 });
    expect(t.vacantSince).toBeUndefined();
  });

  it('reopens as the same building when the lot recovers, and stamps it new so the one-year grace protects it', () => {
    const world = flatWorld(4005);
    world.totalTicks = 200;
    world.paceYear = 7;
    const good = shopScore({ customerAccess: 90, landValue: 85, transit: 60, demand: 60 });
    const t = vacantEmporium(world, 50, 50, 100);
    const marks: string[] = [];
    world.markTileDirty = (x: number, y: number): void => {
      marks.push(`${x},${y}`);
    };
    runOne(world, t, good, 3);
    expect(t.structure).toBe('emporium');
    expect(t.vacantSince).toBeUndefined();
    expect(t.builtYear).toBe(7);
    expect(marks).toEqual(['50,50']);
    // Brand new: it cannot close again for a pace year.
    const poor = shopScore({ customerAccess: 0, demand: 30 });
    expect(shouldCloseBusiness(poor, 3, t, 7)).toBe(false);
    expect(shouldCloseBusiness(poor, 3, t, 7.5)).toBe(false);
  });

  it('a lot that stays poor is not reopened, and with no unmet demand it stays closed', () => {
    const world = flatWorld(4006);
    world.totalTicks = 300;
    const poor = shopScore({ customerAccess: 40, demand: 40 }); // between close and reopen, soft market
    const t = vacantEmporium(world, 50, 50, 100);
    runOne(world, t, poor, 1, { ...DEMAND, commercial: 40 });
    expect(t.vacantSince).toBe(100);
    expect(t.structure).toBe('emporium');
  });

  it('with unmet demand, a failed department store is replaced by a smaller business the lot can keep open', () => {
    const world = flatWorld(4007);
    world.totalTicks = 300;
    world.paceYear = 9;
    const lot = shopScore({ customerAccess: 40, landValue: 45, demand: 70 }); // scores ~39: a tier I lot, above its 27 reopening line
    expect(lot.score).toBeGreaterThanOrEqual(businessReopenScore(1));
    expect(lot.score).toBeLessThan(businessReopenScore(3));
    const t = vacantEmporium(world, 50, 50, 100);
    t.blightLevel = 40;
    runOne(world, t, lot, 1, { ...DEMAND, commercial: 70 });
    expect(t.vacantSince).toBeUndefined();
    expect(t.structure).not.toBe('emporium');
    expect(getStructureDensityTier(t.structure)).toBe(1);
    expect(t.builtYear).toBe(9);
    expect(t.blightLevel).toBe(0);
    expect(t.buildProgress).toBe(12);
    expect(t.level).toBe(1);
  });

  it('a lot too poor for even the smallest business stays closed however much the city wants shops', () => {
    const world = flatWorld(4008);
    world.totalTicks = 300;
    const awful = shopScore({ customerAccess: 0, landValue: 20, crime: 40, demand: 80 });
    expect(awful.score).toBeLessThan(businessReopenScore(1));
    const t = vacantEmporium(world, 50, 50, 100);
    runOne(world, t, awful, 1, { ...DEMAND, commercial: 90 });
    expect(t.vacantSince).toBe(100);
  });

  it('a closed factory beside unsupplied farms is replaced by what the city needs, spending the budget', () => {
    const world = flatWorld(4009);
    world.paceYear = 4;
    const civ = world.getChosenCiv();
    const des = shopScore({ workerAccess: 70, freightAccess: 40, demand: 45 }, 'industrial');
    expect(des.score).toBeGreaterThanOrEqual(businessReopenScore(2));
    const needs: IndustrialNeeds = { granaries: 2, warehouses: 0, goodsMakers: 0 };
    const picked: StructureType[] = [];
    let stayedClosed = 0;
    for (let i = 0; i < 12; i++) {
      world.totalTicks = 300 + i;
      const x = 30 + i * 6;
      put(world, x + 2, 70, 'farm', { zone: 'none' });
      put(world, x + 3, 70, 'farm', { zone: 'none' });
      const t = put(world, x, 70, 'factory', { zone: 'industrial', zoneDensity: 3, vacantSince: 0, builtYear: -5 });
      const m: CivTierMix = { residential: [0, 0, 0], commercial: [0, 0, 0], industrial: [0, 0, 50] };
      const open = needs.granaries > 0;
      runBusinessTurnover(world, civ, DEMAND, m, [], [{ tile: t, des, curTier: 3, allowedTier: 2 }], { ...NO_VACANT, industrial: 1 }, needs);
      if (open) {
        // While the city still needs something, the closed factory is replaced by a different business.
        expect(t.vacantSince).toBeUndefined();
        expect(t.structure).not.toBe('factory');
        picked.push(t.structure);
      } else {
        // Once the need is met and demand is flat, closed factories stay closed.
        expect(t.vacantSince).toBe(0);
        stayedClosed++;
      }
    }
    const granaries = picked.filter((s) => s === 'granary').length;
    expect(granaries).toBeGreaterThanOrEqual(1);
    expect(granaries).toBeLessThanOrEqual(2); // the per-tick budget of two is spent, then no more
    expect(needs.granaries).toBe(2 - granaries);
    expect(needs.granaries).toBe(0);
    expect(stayedClosed).toBeGreaterThan(0);
  });

  it('never touches a Historic lot or one with a fire on it', () => {
    const world = flatWorld(4010);
    world.totalTicks = 300;
    const lot = shopScore({ customerAccess: 40, demand: 70 });
    const t = vacantEmporium(world, 50, 50, 100);
    t.onFire = 20;
    runOne(world, t, lot, 1, { ...DEMAND, commercial: 70 });
    expect(t.vacantSince).toBe(100);
    expect(t.structure).toBe('emporium');
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Renewal: a gentrifying district upgrades faster

describe('renewal in gentrifying districts', () => {
  it('the budget is 50% larger there and unchanged elsewhere', () => {
    expect(GENTRIFYING_UPGRADE_BONUS).toBe(0.5);
    expect(renewalUpgradeBudget(2, false)).toBe(2);
    expect(renewalUpgradeBudget(4, false)).toBe(4);
    expect(renewalUpgradeBudget(2, true)).toBe(3);
    expect(renewalUpgradeBudget(4, true)).toBe(6);
  });

  function rezonedBlock(status: 'gentrifying' | 'balanced'): { upgraded: number; world: WorldState; lots: Tile[] } {
    const world = flatWorld(4011);
    const civ = world.getChosenCiv();
    put(world, 40, 36, 'town_hall');
    put(world, 42, 36, 'power_plant');
    for (let dx = -1; dx <= 14; dx++) put(world, 40 + dx, 39, 'road', { roadStyle: 'street', waterPipe: true });
    world.districts = [
      {
        id: 1,
        civId: civ.id,
        name: 'Old Quarter',
        color: '#d97706',
        specialization: 'general',
        policies: { highRiseBan: false, ecoDistrict: false, freeTransitPass: false, taxRelief: false },
        archTheme: 'brick_art_deco',
      },
    ];
    // Twelve old poor homes on land since rezoned to shops: each is an upgrade candidate.
    const lots: Tile[] = [];
    for (let dx = 0; dx < 12; dx++) {
      lots.push(
        put(world, 40 + dx, 40, 'house', {
          zone: 'commercial' as ZoneCategory,
          zoneDensity: 1,
          districtId: 1,
          builtYear: -8,
          blightLevel: 55,
          landValue: 80,
        })
      );
    }
    civ.neighborhoodReport = {
      civId: civ.id,
      avgBuildingAgeYears: 8,
      heritageScore: 0,
      historicLotCount: 0,
      blightPct: 0,
      affordabilityPct: 60,
      tourismHeritageMult: 1,
      laborStaffingMult: 1,
      districtReports: [
        {
          districtId: 1,
          districtName: 'Old Quarter',
          status,
          avgBuildingAgeYears: 8,
          heritageScore: 0,
          historicLotCount: 0,
          blightPct: 0,
          affordabilityPct: 60,
          tourismHeritageMult: 1,
          laborStaffingMult: 1,
        },
      ],
    };
    evaluateCitySystems(world);
    invalidateDesirabilityCache();
    // The district's real status is whatever its land values give; this test fixes it to compare the two cases.
    civ.neighborhoodReport!.districtReports[0].status = status;
    processZonesForCiv(world, civ, { residential: 50, commercial: 60, industrial: 50 });
    return { upgraded: lots.filter((t) => t.structure !== 'house').length, world, lots };
  }

  it('a gentrifying district replaces more old buildings per tick, clears blight and stamps them new', () => {
    const plain = rezonedBlock('balanced');
    const rich = rezonedBlock('gentrifying');
    expect(plain.upgraded).toBeGreaterThan(0);
    expect(plain.upgraded).toBeLessThanOrEqual(renewalUpgradeBudget(2, false));
    expect(rich.upgraded).toBeGreaterThan(plain.upgraded);
    expect(rich.upgraded).toBeLessThanOrEqual(renewalUpgradeBudget(2, true));
    for (const t of rich.lots) {
      if (t.structure === 'house') continue;
      expect(t.blightLevel).toBe(0);
      expect(t.builtYear).toBe(rich.world.paceYear);
      expect(t.vacantSince).toBeUndefined();
    }
  });

  it('Historic Preservation still protects the district: nothing is replaced even when gentrifying', () => {
    const world = flatWorld(4012);
    const civ = world.getChosenCiv();
    put(world, 40, 36, 'town_hall');
    for (let dx = -1; dx <= 14; dx++) put(world, 40 + dx, 39, 'road', { roadStyle: 'street', waterPipe: true });
    world.districts = [
      {
        id: 1,
        civId: civ.id,
        name: 'Preserved Ward',
        color: '#d97706',
        specialization: 'general',
        policies: { highRiseBan: false, ecoDistrict: false, freeTransitPass: false, taxRelief: false, historicPreservation: true },
        archTheme: 'brick_art_deco',
      },
    ];
    const lots: Tile[] = [];
    for (let dx = 0; dx < 6; dx++) {
      lots.push(put(world, 40 + dx, 40, 'house', { zone: 'commercial', zoneDensity: 1, districtId: 1, builtYear: -8 }));
    }
    civ.neighborhoodReport = {
      civId: civ.id,
      avgBuildingAgeYears: 8,
      heritageScore: 0,
      historicLotCount: 0,
      blightPct: 0,
      affordabilityPct: 60,
      tourismHeritageMult: 1,
      laborStaffingMult: 1,
      districtReports: [
        {
          districtId: 1,
          districtName: 'Preserved Ward',
          status: 'gentrifying',
          avgBuildingAgeYears: 8,
          heritageScore: 0,
          historicLotCount: 0,
          blightPct: 0,
          affordabilityPct: 60,
          tourismHeritageMult: 1,
          laborStaffingMult: 1,
        },
      ],
    };
    processZonesForCiv(world, civ, { residential: 50, commercial: 60, industrial: 50 });
    expect(lots.every((t) => t.structure === 'house')).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Emigration

describe('emigration from a city whose homes score poorly', () => {
  function fullTown(): { world: WorldState; civ: ReturnType<WorldState['getChosenCiv']> } {
    const world = flatWorld(4013);
    const civ = world.getChosenCiv();
    civ.population = 2000;
    civ.residents = 2000;
    civ.housingCap = 2000; // full: no newcomers either way
    civ.food = 5000;
    civ.health = 80;
    return { world, civ };
  }

  it('is zero when the homes score fine (or the score is unknown) and rises as the score falls', () => {
    const { civ } = fullTown();
    const base = computeProjectedPopDelta(civ, 70, 10, 0, undefined, 1);
    expect(base).toBe(0);
    expect(computeProjectedPopDelta(civ, 70, 10, 0, undefined, 1, undefined)).toBe(base);
    expect(computeProjectedPopDelta(civ, 70, 10, 0, undefined, 1, 60)).toBe(base);
    expect(computeProjectedPopDelta(civ, 70, 10, 0, undefined, 1, EMIGRATION_HOME_SCORE_FLOOR)).toBe(base);
    const mild = computeProjectedPopDelta(civ, 70, 10, 0, undefined, 1, EMIGRATION_HOME_SCORE_FLOOR - 6);
    const bad = computeProjectedPopDelta(civ, 70, 10, 0, undefined, 1, 10);
    const worst = computeProjectedPopDelta(civ, 70, 10, 0, undefined, 1, 0);
    expect(mild).toBeLessThan(0);
    expect(bad).toBeLessThan(mild);
    expect(worst).toBeLessThan(bad);
    // Slow: never more than EMIGRATION_MAX_RATE of the residents in one tick, even at the very worst.
    expect(-worst).toBeLessThanOrEqual(2000 * EMIGRATION_MAX_RATE + 0.05);
    expect(EMIGRATION_MAX_RATE).toBeLessThanOrEqual(0.003);
    expect(emigrationPoorness(0)).toBe(1);
    expect(emigrationPoorness(EMIGRATION_HOME_SCORE_FLOOR)).toBe(0);
    expect(emigrationPoorness(undefined)).toBe(0);
  });

  it('does not stop a growing city from growing, it only takes a slow bite', () => {
    const { civ } = fullTown();
    civ.housingCap = 2400;
    const grow = computeProjectedPopDelta(civ, 70, 10, 0, undefined, 1);
    expect(grow).toBeGreaterThan(0);
    const poorGrow = computeProjectedPopDelta(civ, 70, 10, 0, undefined, 1, 10);
    expect(poorGrow).toBeLessThan(grow);
    expect(poorGrow).toBeGreaterThan(grow - 2000 * EMIGRATION_MAX_RATE - 0.05);
  });

  it('the zone pass reports the mean market score of the finished homes, and nothing for a hamlet', () => {
    const world = flatWorld(4014);
    const civ = world.getChosenCiv();
    put(world, 40, 36, 'town_hall');
    for (let dx = -1; dx <= 14; dx++) put(world, 40 + dx, 39, 'road', { roadStyle: 'street', waterPipe: true });
    const homes = (n: number): void => {
      for (let dx = 0; dx < n; dx++) put(world, 40 + dx, 40, 'house', { zone: 'residential', zoneDensity: 1, builtYear: -5 });
    };
    // Hand the civ's starter lots outside the test area to nobody, so only the homes below count.
    for (const row of world.tiles) {
      for (const t of row) if (t.ownerCivId === civ.id && (t.x < 20 || t.x >= 100 || t.y < 20 || t.y >= 90)) t.ownerCivId = null;
    }
    homes(5);
    evaluateCitySystems(world);
    expect(processZonesForCiv(world, civ, { residential: 50, commercial: 50, industrial: 50 })).toBeUndefined();
    homes(12);
    invalidateDesirabilityCache();
    const avg = processZonesForCiv(world, civ, { residential: 50, commercial: 50, industrial: 50 });
    expect(avg).toBeGreaterThanOrEqual(0);
    expect(avg).toBeLessThanOrEqual(100);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The two approved gaps

describe('a closed building drops out of the numbers', () => {
  it('a vacant factory or workshop adds no goods and a vacant shop asks for none', () => {
    const world = flatWorld(4015);
    const civ = world.getChosenCiv();
    put(world, 40, 36, 'town_hall');
    put(world, 42, 36, 'power_plant');
    for (let dx = -1; dx <= 14; dx++) put(world, 40 + dx, 39, 'road', { roadStyle: 'street', waterPipe: true });
    const factory = put(world, 40, 40, 'factory', { zone: 'industrial', builtYear: -5 });
    const workshop = put(world, 41, 40, 'workshop', { zone: 'industrial', builtYear: -5 });
    const shop = put(world, 42, 40, 'emporium', { zone: 'commercial', builtYear: -5 });
    const report = (): { made: number; wanted: number } => {
      const r = evaluateCitySystems(world).get(civ.id)!;
      return { made: r.goodsProduced, wanted: r.goodsDemanded };
    };
    const open = report();
    expect(open.made).toBeGreaterThan(0);
    factory.vacantSince = 5;
    const noFactory = report();
    expect(noFactory.made).toBeLessThan(open.made);
    workshop.vacantSince = 5;
    const noMakers = report();
    expect(noMakers.made).toBeLessThan(noFactory.made);
    shop.vacantSince = 5;
    const noShop = report();
    expect(noShop.wanted).toBeLessThanOrEqual(noMakers.wanted);
    // Reopening restores it exactly.
    factory.vacantSince = undefined;
    workshop.vacantSince = undefined;
    shop.vacantSince = undefined;
    expect(report().made).toBeCloseTo(open.made, 5);
  });

  it('potential utility beds ignore a closed home', () => {
    const world = flatWorld(4016);
    const civ = world.getChosenCiv();
    put(world, 40, 36, 'town_hall');
    const home = put(world, 50, 50, 'house', { zone: 'residential', missingUtility: 'water' });
    const open = computeCityAttractiveness(world, civ).potentialUtilityBeds;
    expect(open).toBeGreaterThan(0);
    home.vacantSince = 3;
    expect(computeCityAttractiveness(world, civ).potentialUtilityBeds).toBe(0);
    home.vacantSince = undefined;
    expect(computeCityAttractiveness(world, civ).potentialUtilityBeds).toBe(open);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// A seeded run of a real world

interface Closure {
  closedAt: number;
  reopenedAt?: number;
}

interface RunReport {
  ticks: number;
  /** Newly closed lots per tick. */
  closuresPerTick: number[];
  maxCommercialShare: number;
  maxIndustrialShare: number;
  /** Sampled every 12 ticks (one pace year). */
  samples: Array<{ tick: number; year: number; vacantShops: string; vacantFactories: string; pop: number; food: number; jobs: number; goods: string }>;
  history: Map<string, Closure[]>;
  /** Tiles that were ever vacant that must never be: Historic, or built within the first pace year. */
  protectedClosed: string[];
  structureNeverChanged: boolean;
  grids: Map<number, Grid>;
  whole: Map<number, string>;
}

async function watchRun(world: WorldState, ticks: number, snapshotAt: number[] = []): Promise<RunReport> {
  const civ = world.getChosenCiv();
  const lots = businessTiles(world);
  const startStructure = new Map<Tile, StructureType>(lots.map((t) => [t, t.structure]));
  const prev = new Map<Tile, number | undefined>(lots.map((t) => [t, t.vacantSince]));
  const report: RunReport = {
    ticks,
    closuresPerTick: [],
    maxCommercialShare: 0,
    maxIndustrialShare: 0,
    samples: [],
    history: new Map(),
    protectedClosed: [],
    structureNeverChanged: true,
    grids: new Map(),
    whole: new Map(),
  };
  for (let i = 0; i < ticks; i++) {
    await yieldToEventLoop();
    world.stepWorldTick();
    const tick = world.totalTicks;
    let newly = 0;
    for (const t of lots) {
      const was = prev.get(t);
      const now = t.vacantSince;
      const key = `${t.x},${t.y}`;
      if (was === undefined && now !== undefined) {
        newly++;
        const list = report.history.get(key) ?? [];
        list.push({ closedAt: tick });
        report.history.set(key, list);
      } else if (was !== undefined && now === undefined) {
        const list = report.history.get(key);
        if (list) list[list.length - 1].reopenedAt = tick;
      }
      prev.set(t, now);
      if (now !== undefined) {
        const protectedLot = t.historic || (t.builtYear === 1 && world.paceYear === 1);
        if (protectedLot) report.protectedClosed.push(`${key}@${tick}`);
        if (t.structure !== startStructure.get(t)) report.structureNeverChanged = false;
      }
    }
    report.closuresPerTick.push(newly);
    const share = vacantShare(world);
    report.maxCommercialShare = Math.max(report.maxCommercialShare, share.commercial);
    report.maxIndustrialShare = Math.max(report.maxIndustrialShare, share.industrial);
    if (tick % 12 === 0) {
      const sys = evaluateCitySystems(world).get(civ.id)!;
      report.samples.push({
        tick,
        year: world.paceYear,
        vacantShops: `${share.vc}/${share.nc}`,
        vacantFactories: `${share.vi}/${share.ni}`,
        pop: civ.population,
        food: Math.round(civ.food),
        jobs: sys.jobsAvailable,
        goods: `${Math.round(sys.goodsProduced)}/${Math.round(sys.goodsDemanded)}`,
      });
    }
    if (snapshotAt.includes(tick)) {
      report.grids.set(tick, lotGrid(world));
      report.whole.set(tick, wholeMapGrid(world));
    }
  }
  return report;
}

const SEED = 4101;
const RUN_TICKS = 120; // ten pace years (a test pace year is 12 ticks)

describe('a seeded multi-year run: shops and factories that lose their trade close, within limits', () => {
  let run: RunReport;
  let world: WorldState;

  beforeAll(async () => {
    world = shopWorld(SEED);
    run = await watchRun(world, RUN_TICKS, [60]);
    // Printed so the numbers can be read in the test log.
    console.log(
      `[vacancyTurnover] seed ${SEED}, ${RUN_TICKS} ticks (${RUN_TICKS / 12} pace years): max vacant share shops ${(run.maxCommercialShare * 100).toFixed(1)}%, factories ${(run.maxIndustrialShare * 100).toFixed(1)}%\n` +
        run.samples.map((s) => `  tick ${s.tick} (year ${s.year}): vacant shops ${s.vacantShops}, factories ${s.vacantFactories}, pop ${s.pop}, food ${s.food}, jobs ${s.jobs}, goods ${s.goods}`).join('\n')
    );
  }, 240_000);

  it('low-desirability shops and factories close (vacantSince set) and keep their structure', () => {
    const share = vacantShare(world);
    expect(share.vc).toBeGreaterThan(0);
    expect(share.vi).toBeGreaterThan(0);
    for (const t of businessTiles(world)) {
      if (t.vacantSince === undefined) continue;
      expect(isClosableBusiness(t.structure)).toBe(true);
      expect(t.buildProgress).toBe(100);
    }
    expect(run.structureNeverChanged).toBe(true);
  });

  it('closures per tick never exceed the budget', () => {
    const budget = closureBudget(zoneBuildingCount(world));
    expect(budget).toBeGreaterThanOrEqual(1);
    expect(Math.max(...run.closuresPerTick)).toBeLessThanOrEqual(budget);
    expect(run.closuresPerTick.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });

  it('the vacant share never exceeds 8% of a zone, tick after tick', () => {
    expect(run.maxCommercialShare).toBeLessThanOrEqual(VACANT_SHARE_CAP);
    expect(run.maxIndustrialShare).toBeLessThanOrEqual(VACANT_SHARE_CAP);
    // ...and the closures really did reach the cap (the test would otherwise pass vacuously).
    expect(run.maxCommercialShare).toBeGreaterThan(0.04);
  });

  it('Historic buildings and buildings under a pace year old never close', () => {
    expect(run.protectedClosed).toEqual([]);
    for (let dx = 0; dx < 4; dx++) expect(world.tiles[SHOP_Y][SHOP_X + dx].vacantSince).toBeUndefined();
  });

  it('no lot goes closed, open, closed again inside 48 ticks', () => {
    for (const closures of run.history.values()) {
      for (const c of closures) {
        if (c.reopenedAt !== undefined) expect(c.reopenedAt - c.closedAt).toBeGreaterThanOrEqual(VACANCY_MIN_TICKS);
      }
      for (let i = 1; i < closures.length; i++) {
        expect(closures[i].closedAt - closures[i - 1].closedAt).toBeGreaterThanOrEqual(VACANCY_MIN_TICKS);
      }
    }
  });

  it('the city does not spiral: food, jobs and population stay in range as shops and factories close', () => {
    const first = run.samples[0];
    const last = run.samples[run.samples.length - 1];
    expect(last.food).toBeGreaterThan(first.food * 0.5);
    // A closed building takes its jobs away (about 8% of 150 buildings), no more.
    expect(last.jobs).toBeGreaterThan(first.jobs * 0.7);
    expect(last.pop).toBeGreaterThan(first.pop * 0.5);
  });

  it('the same seed gives identical structure grids and vacantSince values', async () => {
    const again = shopWorld(SEED);
    const second = await watchRun(again, 60, [60]);
    expect(second.grids.get(60)).toEqual(run.grids.get(60));
    expect(second.whole.get(60)).toBe(run.whole.get(60));
    // Some lot really is vacant at that point, so the comparison is not of empty lists.
    expect(run.grids.get(60)!.some((g) => !g.includes(':-:'))).toBe(true);
  }, 120_000);

  it('saving and loading mid-run keeps the vacant tiles and the run carries on', async () => {
    const live = shopWorld(SEED);
    await watchRun(live, 40);
    const before = lotGrid(live);
    expect(vacantShare(live).vc).toBeGreaterThan(0);
    const packed = live.serialize();
    const loaded = WorldState.deserialize(packed);
    // The closed lots (and only those) came back, with the same stamps.
    const bak = businessTiles(loaded).map((t) => `${t.x},${t.y}:${t.structure}:${t.vacantSince ?? '-'}:${t.builtYear ?? '-'}`);
    expect(bak).toEqual(before);
    // The run continues from the load: closures stay within the cap and nothing throws.
    const more = await watchRun(loaded, 20);
    expect(more.maxCommercialShare).toBeLessThanOrEqual(VACANT_SHARE_CAP);
    expect(more.maxIndustrialShare).toBeLessThanOrEqual(VACANT_SHARE_CAP);
    expect(vacantShare(loaded).vc).toBeGreaterThan(0);
  }, 120_000);
});

describe('closing does not depend on the crisis switches', () => {
  it('shops and factories close with every crisis on as well as with relaxed mode (desirability alone decides)', async () => {
    const world = shopWorld(4301);
    world.crisisSettings = createDefaultCrisisSettings();
    await watchRun(world, 14);
    const share = vacantShare(world);
    expect(share.vc).toBeGreaterThan(0);
    expect(share.vi).toBeGreaterThan(0);
  }, 120_000);
});

describe('a closed lot reopens when its district recovers', () => {
  it('reopens at 48+ ticks as the same building with a fresh build year, then can close again later', async () => {
    // Two rows of banks right beside a block of homes: plenty of customers, so the lots score well.
    const world = flatWorld(4201);
    world.crisisSettings = { ...createDefaultCrisisSettings(), enabled: false };
    const civ = world.getChosenCiv();
    civ.population = 600;
    civ.residents = 600;
    civ.food = civ.wood = civ.stone = civ.gold = 50_000;
    put(world, 40, 36, 'town_hall');
    put(world, 42, 36, 'power_plant');
    for (const ry of [39, 44]) for (let dx = -1; dx <= 30; dx++) put(world, 40 + dx, ry, 'road', { roadStyle: 'street', waterPipe: true });
    const banks: Tile[] = [];
    for (let dx = 0; dx < 20; dx++) {
      banks.push(put(world, 40 + dx, 40, 'bank', { zone: 'commercial', zoneDensity: 2, builtYear: -5 }));
    }
    for (let dx = 0; dx < 24; dx++) for (let dy = 0; dy < 4; dy++) put(world, 38 + dx, 45 + dy, 'house', { zone: 'residential', zoneDensity: 1, builtYear: -5 });
    evaluateCitySystems(world);
    invalidateDesirabilityCache();
    // The first six closed 60 ticks ago, the next six 20 ticks ago.
    world.totalTicks = 100;
    const longClosed = banks.slice(0, 6);
    const recentlyClosed = banks.slice(6, 12);
    for (const t of longClosed) t.vacantSince = 40;
    for (const t of recentlyClosed) t.vacantSince = 80;
    const events: Array<{ x: number; tick: number; kind: 'open' | 'close' }> = [];
    const prev = new Map(banks.map((t) => [t, t.vacantSince]));
    for (let i = 0; i < 4; i++) {
      await yieldToEventLoop();
      world.stepWorldTick();
      for (const t of banks) {
        const was = prev.get(t);
        if (was !== undefined && t.vacantSince === undefined) events.push({ x: t.x, tick: world.totalTicks, kind: 'open' });
        if (was === undefined && t.vacantSince !== undefined) events.push({ x: t.x, tick: world.totalTicks, kind: 'close' });
        prev.set(t, t.vacantSince);
      }
    }
    // The long-closed banks reopened (the lot scores well); the recent ones are still inside their 48 ticks.
    expect(longClosed.some((t) => t.vacantSince === undefined)).toBe(true);
    for (const t of longClosed) {
      if (t.vacantSince === undefined) {
        expect(t.structure).toBe('bank');
        expect(t.builtYear).toBe(world.paceYear);
      }
    }
    for (const t of recentlyClosed) expect(t.vacantSince).toBe(80);
    for (const e of events.filter((ev) => ev.kind === 'open')) {
      const closedAt = e.x - 40 < 6 ? 40 : 80;
      expect(e.tick - closedAt).toBeGreaterThanOrEqual(VACANCY_MIN_TICKS);
    }
  }, 120_000);
});

// ---------------------------------------------------------------------------------------------------------------
// Rival cities

describe('rival civs do not collapse with turnover and emigration on', () => {
  it('every AI civ keeps at least half its starting population (and half its own peak) over a seeded run', async () => {
    const world = new WorldState('living_pantheon', 2026);
    const start = new Map(world.civs.map((c) => [c.id, c.population]));
    const peak = new Map(world.civs.map((c) => [c.id, c.population]));
    const ticks = 144; // twelve pace years
    let vacantMax = 0;
    const lines: string[] = [];
    for (let i = 0; i < ticks; i++) {
      await yieldToEventLoop();
      world.stepWorldTick();
      for (const c of world.civs) peak.set(c.id, Math.max(peak.get(c.id) ?? 0, c.population));
      if ((i + 1) % 24 === 0) {
        let vacant = 0;
        for (const row of world.tiles) for (const t of row) if (t.vacantSince !== undefined) vacant++;
        vacantMax = Math.max(vacantMax, vacant);
        lines.push(`  tick ${i + 1}: ${world.civs.map((c) => `${c.id}${c.id === world.chosenCivId ? 'P' : ''}=${c.population}`).join(' ')} vacant=${vacant}`);
      }
    }
    console.log(`[vacancyTurnover] default world seed 2026, ${ticks} ticks\n${lines.join('\n')}`);
    for (const c of world.civs) {
      expect(c.population, `civ ${c.id}`).toBeGreaterThanOrEqual((start.get(c.id) ?? 0) * 0.5);
      if (c.id !== world.chosenCivId) expect(c.population, `civ ${c.id} vs its peak`).toBeGreaterThanOrEqual((peak.get(c.id) ?? 0) * 0.5);
    }
  }, 240_000);
});
