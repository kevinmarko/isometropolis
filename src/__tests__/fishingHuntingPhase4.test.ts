/**
 * [feat-resource-deposits-fish-game-phase4] Fishing & Hunting Phase 4:
 *  1. Dedicated Fishing Wharf (`fishing_wharf`) -> Cannery (`cannery`) production chain & businessEcosystem linkage.
 *  2. Deterministic Seasonal Fish Migrations (`seasonalFishYieldMultiplier`, `stepSeasonalFishMigration`).
 *  3. Hunter deterministic memory for unreachable rivers / water (`markHunterTargetUnreachable`,
 *     `isHunterTargetRememberedUnreachable`, `clearHunterMemory`, riverbank switch without oscillation).
 *  4. Rival AI fishing & hunting parity (`hunting_lodge`, `fishing_wharf`, `cannery`) + late-game `HERD_UNIT_LIMIT` (600)
 *     keeping herds thriving in 350–450+ non-wildlife unit cities.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { stepUnitsRealtime } from '../sim/units.ts';
import { evaluateBusinessEcosystem } from '../sim/businessEcosystem.ts';
import {
  chooseAiBuild,
  computeEconomyBreakdown,
  createEmptyCounts,
  findBuildSiteForCiv,
  placeAiStructure,
} from '../sim/civAi.ts';
import { invalidateRealtimeStructureCensus } from '../sim/structureCensus.ts';
import { foldFoodRates } from '../sim/foodSources.ts';
import { foodNetWithSources } from '../ui/fishGameDisplay.ts';
import {
  CANNERY_EXPORT_GOLD_PER_FOOD,
  CANNERY_FOOD_MULTIPLIER,
  CANNERY_STRUCTURE,
  FISHING_WHARF_BOAT_CAP,
  FISHING_WHARF_CATCH_MULT,
  FISHING_WHARF_REACH,
  FISHING_WHARF_STRUCTURE,
  FISH_TILE_FULL,
  boatOriginDock,
  docksNearShoals,
  evaluateFishingChain,
  fishCatchFor,
  fishingHubBoatCapacity,
  nearestShoalDistance,
  pickBoatDockWater,
  resetShoalRegistry,
  seasonalFishYieldMultiplier,
  stepFishingWharfAndCanneryTick,
  stepSeasonalFishMigration,
} from '../sim/fishing.ts';
import {
  AMBIENT_NON_WILDLIFE_CAP,
  HERD_MAX,
  HERD_UNIT_LIMIT,
  HUNTER_UNREACHABLE_MEMORY_S,
  HUNT_RANGE,
  advanceHunterMemoryClock,
  clearHunterMemory,
  countNonWildlifeUnits,
  deerNear,
  isHunterTargetRememberedUnreachable,
  markHunterTargetUnreachable,
  stepHerds,
} from '../sim/hunting.ts';
import type { Civilization, Season, Tile, UnitAgent } from '../types.ts';

const SEED = 2026;
const BOX = { x0: 60, x1: 112, y0: 18, y1: 72 };
const BASIN = { x0: 66, x1: 106, y0: 26, y1: 45 };
const SHORE_Y = 46;
const DT = 0.1;

function clearBoxToLand(w: WorldState, ownerCivId: number | null = null): void {
  for (let y = BOX.y0; y <= BOX.y1; y++) {
    for (let x = BOX.x0; x <= BOX.x1; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.ownerCivId = ownerCivId;
      t.buildProgress = 100;
      t.level = 1;
      t.hp = 100;
      t.maxHp = 100;
      t.roadConnected = false;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
      t.blockaded = false;
      t.onFire = 0;
      t.plagueTimer = 0;
    }
  }
}

function carveCoastalArena(w: WorldState, ownerCivId: number): void {
  for (const row of w.tiles) {
    for (const t of row) {
      if (t.resourceNode === 'fish') {
        t.resourceNode = 'none';
        t.resourceAmount = 0;
      }
    }
  }
  clearBoxToLand(w, ownerCivId);
  for (let y = BASIN.y0; y <= BASIN.y1; y++) {
    for (let x = BASIN.x0; x <= BASIN.x1; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'water';
      t.elevation = 0;
      t.ownerCivId = null;
    }
  }
  w.units.length = 0;
  invalidateRealtimeStructureCensus(w);
  resetShoalRegistry(w);
}

function stampShoal(w: WorldState, coords: Array<[number, number]>, stock = FISH_TILE_FULL): Tile[] {
  const out = coords.map(([x, y]) => {
    const t = w.tiles[y][x];
    t.terrain = 'water';
    t.elevation = 0;
    t.structure = 'none';
    t.resourceNode = 'fish';
    t.resourceAmount = stock;
    return t;
  });
  resetShoalRegistry(w);
  invalidateRealtimeStructureCensus(w);
  return out;
}

function stampBuilding(
  w: WorldState,
  x: number,
  y: number,
  structure: Tile['structure'],
  ownerCivId: number,
  opts: { progress?: number; roadConnected?: boolean } = {}
): Tile {
  const t = w.tiles[y][x];
  t.terrain = 'grass';
  t.elevation = 1;
  t.structure = structure;
  t.ownerCivId = ownerCivId;
  t.buildProgress = opts.progress ?? 100;
  t.level = 1;
  t.hp = 160;
  t.maxHp = 160;
  t.roadConnected = opts.roadConnected ?? false;
  w.markTileDirty(x, y);
  invalidateRealtimeStructureCensus(w);
  return t;
}

function addDeer(w: WorldState, x: number, y: number, stillFor = 60): UnitAgent {
  return w.spawnUnit({
    role: 'wildlife',
    civId: null,
    x: x + 0.5,
    y: y + 0.5,
    tx: x + 0.5,
    ty: y + 0.5,
    state: 'idle',
    homeX: x,
    homeY: y,
    carryType: 'none',
    carryAmount: 0,
    hp: 30,
    maxHp: 30,
    attack: 0,
    cooldown: 0,
    era: 1,
    animPhase: 0,
    stateTimer: stillFor,
  });
}

function spawnHunter(w: WorldState, civ: Civilization, lodge: Tile): UnitAgent {
  return w.spawnUnit({
    role: 'hunter',
    civId: civ.id,
    x: lodge.x + 0.5,
    y: lodge.y + 0.5,
    tx: lodge.x + 0.5,
    ty: lodge.y + 0.5,
    state: 'idle',
    homeX: lodge.x,
    homeY: lodge.y,
    carryType: 'none',
    carryAmount: 0,
    hp: 75,
    maxHp: 75,
    attack: 6,
    cooldown: 0,
    era: civ.era,
    animPhase: 0,
    stateTimer: 0,
  });
}

describe('Phase 4: Fishing Wharf -> Cannery production chain & businessEcosystem linkage', () => {
  it('fishing_wharf has higher boat cap, stronger catch rate, and longer reach than generic dock while dock stays unchanged', () => {
    const w = new WorldState('living_pantheon', SEED, false, { rivals: false });
    const civ = w.getChosenCiv();
    civ.era = 2;
    carveCoastalArena(w, civ.id);

    // Generic dock catch is unchanged; wharf catch scales by FISHING_WHARF_CATCH_MULT.
    expect(fishCatchFor(1)).toBe(7);
    expect(fishCatchFor(2)).toBe(11);
    expect(fishCatchFor(3)).toBe(13);
    expect(fishCatchFor(2, FISHING_WHARF_STRUCTURE)).toBe(Math.round(11 * FISHING_WHARF_CATCH_MULT));
    expect(fishCatchFor(2, FISHING_WHARF_STRUCTURE)).toBeGreaterThan(fishCatchFor(2, 'dock'));

    // Place a shoal 18 tiles out from shore water (80, 45): beyond dock's 16-tile FISH_REACH, within wharf's 20-tile reach!
    stampShoal(w, [[80, 27]], FISH_TILE_FULL);
    stampBuilding(w, 80, SHORE_Y, 'dock', civ.id);
    expect(docksNearShoals(w, civ)).toBe(0);

    // Upgrade tile to fishing_wharf: now the shoal 18 tiles out is in reach, and boat capacity is FISHING_WHARF_BOAT_CAP (2).
    stampBuilding(w, 80, SHORE_Y, FISHING_WHARF_STRUCTURE, civ.id);
    expect(FISHING_WHARF_REACH).toBe(20);
    expect(docksNearShoals(w, civ)).toBe(1);
    expect(fishingHubBoatCapacity(w, civ)).toBe(FISHING_WHARF_BOAT_CAP);

    const boat = w.spawnUnit({
      role: 'boat',
      civId: civ.id,
      x: 80.5,
      y: 45.5,
      tx: 80.5,
      ty: 45.5,
      state: 'idle',
      homeX: 80,
      homeY: SHORE_Y,
      carryType: 'none',
      carryAmount: 0,
      hp: 60,
      maxHp: 60,
      attack: 0,
      cooldown: 0,
      era: civ.era,
      animPhase: 0,
      stateTimer: 0.2,
    });
    expect(boatOriginDock(w, civ, boat)).toEqual({ x: 80, y: 45 });
    expect(pickBoatDockWater(w, civ, true)).toBe(w.tiles[45][80]);
  });

  it('fishing_wharf feeds a nearby cannery to multiply food and generate export gold, while an out-of-range cannery stays idle', () => {
    const w = new WorldState('living_pantheon', SEED, false, { rivals: false });
    const civ = w.getChosenCiv();
    civ.era = 2;
    w.season = 'Summer';
    carveCoastalArena(w, civ.id);
    // Capture baseline city systems before placing Phase 4 structures (B4 adds them to STRUCTURE_DEFS on merge).
    const baselineSys = computeEconomyBreakdown(w, civ).systems;

    const [shoal] = stampShoal(w, [[80, 38]], 50);
    stampBuilding(w, 80, SHORE_Y, FISHING_WHARF_STRUCTURE, civ.id, { roadConnected: true });
    // Road connecting wharf -> cannery
    w.tiles[SHORE_Y + 1][80].structure = 'road';
    w.tiles[SHORE_Y + 1][81].structure = 'road';
    w.tiles[SHORE_Y + 1][82].structure = 'road';
    stampBuilding(w, 82, SHORE_Y, CANNERY_STRUCTURE, civ.id, { roadConnected: true });

    const chain = evaluateFishingChain(w, civ);
    expect(chain.wharfCount).toBe(1);
    expect(chain.activeWharves).toBe(1);
    expect(chain.canneryCount).toBe(1);
    expect(chain.suppliedCanneries).toBe(1);
    expect(chain.rawCatchPerTick).toBeGreaterThan(2.5);
    expect(chain.preservedFoodBonusPerTick).toBeCloseTo(
      chain.rawCatchPerTick * (CANNERY_FOOD_MULTIPLIER - 1),
      1
    );
    expect(chain.canneryExportGoldPerTick).toBeCloseTo(
      chain.rawCatchPerTick * CANNERY_EXPORT_GOLD_PER_FOOD,
      1
    );

    // Stepping drains the shoal (keeping the fish node intact), credits food & gold, and updates fishLandedFood.
    const food0 = civ.food;
    const gold0 = civ.gold;
    civ.fishLandedFood = 0;
    const stepped = stepFishingWharfAndCanneryTick(w, civ);
    expect(shoal.resourceNode).toBe('fish');
    expect(shoal.resourceAmount).toBeCloseTo(50 - stepped.rawCatchPerTick, 2);
    expect(civ.food - food0).toBeCloseTo(stepped.rawCatchPerTick + stepped.preservedFoodBonusPerTick, 2);
    expect(civ.gold - gold0).toBeCloseTo(stepped.canneryExportGoldPerTick, 2);
    expect(civ.fishLandedFood).toBeCloseTo(stepped.rawCatchPerTick + stepped.preservedFoodBonusPerTick, 2);

    // Economy breakdown preview includes the wharf+cannery food & gold.
    const econWith = computeEconomyBreakdown(w, civ, baselineSys);
    // Remove cannery and move it far inland (>24 tiles away): bonus & export gold drop to 0.
    w.tiles[SHORE_Y][82].structure = 'none';
    stampBuilding(w, 110, 70, CANNERY_STRUCTURE, civ.id, { roadConnected: true });
    const outOfRange = evaluateFishingChain(w, civ);
    expect(outOfRange.canneryCount).toBe(1);
    expect(outOfRange.suppliedCanneries).toBe(0);
    expect(outOfRange.preservedFoodBonusPerTick).toBe(0);
    expect(outOfRange.canneryExportGoldPerTick).toBe(0);
    const econWithoutCannery = computeEconomyBreakdown(w, civ, baselineSys);
    expect(econWith.foodPerTick).toBeGreaterThan(econWithoutCannery.foodPerTick);
    expect(econWith.goldPerTick).toBeGreaterThan(econWithoutCannery.goldPerTick);
  });

  it('businessEcosystem links fishing_wharf -> cannery -> fresh_seafood_game & processed_food commercial storefronts', () => {
    const w = new WorldState('living_pantheon', SEED, false, { rivals: false });
    const civ = w.getChosenCiv();
    civ.era = 2;
    carveCoastalArena(w, civ.id);

    stampShoal(w, [[80, 38]], FISH_TILE_FULL);
    for (let x = 79; x <= 86; x++) {
      w.tiles[SHORE_Y + 1][x].structure = 'road';
      w.tiles[SHORE_Y + 1][x].ownerCivId = civ.id;
    }
    const wharf = stampBuilding(w, 80, SHORE_Y, FISHING_WHARF_STRUCTURE, civ.id, { roadConnected: true });
    const cannery = stampBuilding(w, 82, SHORE_Y, CANNERY_STRUCTURE, civ.id, { roadConnected: true });
    const bistro = stampBuilding(w, 84, SHORE_Y, 'bistro', civ.id, { roadConnected: true });
    const grocer = stampBuilding(w, 85, SHORE_Y, 'grocer', civ.id, { roadConnected: true });

    const { report, tileBonuses } = evaluateBusinessEcosystem(w.tiles, civ, [wharf, cannery, bistro, grocer]);
    const seafoodFlow = report.commodityFlows.find((f) => f.commodity === 'fresh_seafood_game');
    const processedFlow = report.commodityFlows.find((f) => f.commodity === 'processed_food');
    expect(seafoodFlow).toBeDefined();
    expect(seafoodFlow!.supplierCount).toBeGreaterThanOrEqual(2); // wharf + linked cannery
    expect(seafoodFlow!.linkedBuyers).toBeGreaterThanOrEqual(2); // cannery + bistro/grocer
    expect(seafoodFlow!.b2bSynergyActive).toBe(true);
    expect(processedFlow!.supplierCount).toBeGreaterThanOrEqual(1); // linked cannery
    expect(processedFlow!.linkedBuyers).toBeGreaterThanOrEqual(2); // bistro + grocer

    const canneryBonus = tileBonuses.get(cannery);
    expect(canneryBonus).toBeDefined();
    expect(canneryBonus!.outputMult).toBeGreaterThanOrEqual(1.22);
    expect(canneryBonus!.note).toContain('B2B Linked');

    const bistroBonus = tileBonuses.get(bistro);
    expect(bistroBonus).toBeDefined();
    expect(bistroBonus!.outputMult).toBeGreaterThan(1.0);
    expect(bistroBonus!.note).toContain('Fish & Game');
  });

  it('deduplicates a 2x2 cannery (canneryCount === 1), checks its 2x2 perimeter for roads, and never double-counts food in foodNetWithSources', () => {
    const w = new WorldState('living_pantheon', SEED, false, { rivals: false });
    const civ = w.getChosenCiv();
    civ.era = 2;
    w.season = 'Summer';
    carveCoastalArena(w, civ.id);
    const baselineSys = computeEconomyBreakdown(w, civ).systems;

    stampShoal(w, [[80, 38]], 50);
    stampBuilding(w, 80, SHORE_Y, FISHING_WHARF_STRUCTURE, civ.id, { roadConnected: true });

    // Stamp a 2x2 cannery at (85, SHORE_Y)..(86, SHORE_Y + 1); place a road ONLY beside its bottom-right cell (87, SHORE_Y + 1).
    const ox = 85;
    const oy = SHORE_Y;
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const cell = stampBuilding(w, ox + dx, oy + dy, CANNERY_STRUCTURE, civ.id, { roadConnected: false });
        cell.multiTileOrigin = { x: ox, y: oy };
        cell.multiTileSize = { w: 2, h: 2 };
      }
    }
    w.tiles[oy + 1][ox + 2].structure = 'road'; // touches bottom-right non-primary cell only

    const chain = evaluateFishingChain(w, civ);
    expect(chain.canneryCount).toBe(1);
    expect(chain.suppliedCanneries).toBe(1);
    // Road on the 2x2 perimeter gives full 100% cannery efficiency (not 70% unroaded penalty).
    expect(chain.preservedFoodBonusPerTick).toBeCloseTo(
      chain.rawCatchPerTick * (CANNERY_FOOD_MULTIPLIER - 1),
      1
    );

    // Civ-tick path (`creditResources: false`): wharf+cannery food is ALREADY inside computeRawYields/netFoodPerTick,
    // so civ.fishLandedFood / civ.fishingRate stays 0 and foodNetWithSources never double-counts it!
    civ.fishLandedFood = 0;
    civ.fishingRate = 0;
    civ.gameTakenFood = 0;
    civ.huntingRate = 0;
    stepFishingWharfAndCanneryTick(w, civ, { creditResources: false });
    foldFoodRates(civ);
    expect(civ.fishLandedFood).toBe(0);
    expect(civ.fishingRate).toBe(0);

    const econ = computeEconomyBreakdown(w, civ, baselineSys);
    expect(econ.fishingPerTick).toBe(0);
    expect(foodNetWithSources(econ)).toBe(econ.netFoodPerTick);

    // Also verify resetShoalRegistry immediately invalidates cached nearestShoalDistance after a shoal moves.
    expect(nearestShoalDistance(w, 80, 45)).toBe(7);
    w.tiles[38][80].resourceNode = 'none';
    w.tiles[38][80].resourceAmount = 0;
    w.tiles[35][80].resourceNode = 'fish';
    w.tiles[35][80].resourceAmount = 50;
    resetShoalRegistry(w);
    expect(nearestShoalDistance(w, 80, 45)).toBe(10);
  });
});

describe('Phase 4: Deterministic Seasonal Fish Migrations', () => {
  it('seasonalFishYieldMultiplier is deterministic and shifts smoothly across all 4 seasons and latitudes', () => {
    const seasons: Season[] = ['Spring', 'Summer', 'Autumn', 'Winter'];
    const sampleAvg = (season: Season, ys: number[]): number => {
      let sum = 0;
      let count = 0;
      for (const y of ys) {
        for (let x = 20; x <= 220; x += 20) {
          const m1 = seasonalFishYieldMultiplier(season, x, y, SEED);
          const m2 = seasonalFishYieldMultiplier(season, x, y, SEED);
          expect(m1).toBe(m2); // 100% deterministic
          expect(m1).toBeGreaterThanOrEqual(0.55);
          expect(m1).toBeLessThanOrEqual(1.5);
          sum += m1;
          count++;
        }
      }
      return sum / count;
    };

    const allYs = [20, 60, 120, 180, 230];
    const avgBySeason = Object.fromEntries(seasons.map((s) => [s, sampleAvg(s, allYs)])) as Record<Season, number>;
    // Warm-season runs beat Autumn, and Autumn beats Winter cold retreat.
    expect(avgBySeason.Summer).toBeGreaterThan(avgBySeason.Autumn);
    expect(avgBySeason.Spring).toBeGreaterThan(avgBySeason.Autumn);
    expect(avgBySeason.Autumn).toBeGreaterThan(avgBySeason.Winter);

    // Latitude shift: Spring favors northern/temperate coastal runs while Winter retains higher yield in warmer south.
    const springNorth = sampleAvg('Spring', [20, 40]);
    const springSouth = sampleAvg('Spring', [200, 220]);
    const winterNorth = sampleAvg('Winter', [20, 40]);
    const winterSouth = sampleAvg('Winter', [200, 220]);
    expect(springNorth).toBeGreaterThan(springSouth);
    expect(winterSouth).toBeGreaterThan(winterNorth);
  });

  it('stepSeasonalFishMigration is deterministic, uses zero rng draws, and conserves total map fish stock', () => {
    const runTwin = (season: Season): { snapshot: string[]; totalStock: number; shoalCount: number; shifted: number; pairs: number } => {
      const w = new WorldState('living_pantheon', SEED, false, { rivals: false });
      const civ = w.getChosenCiv();
      carveCoastalArena(w, civ.id);
      // Create a coastal-to-deep-water gradient inside the basin.
      for (let x = 70; x <= 90; x++) {
        w.tiles[26][x].terrain = 'deep_water';
        w.tiles[26][x].elevation = 0;
      }
      const patch: Array<[number, number]> = [];
      for (let y = 32; y <= 40; y++) {
        for (let x = 74; x <= 84; x++) {
          patch.push([x, y]);
        }
      }
      stampShoal(w, patch, 35);
      w.season = season;
      w.totalTicks = 24;

      let rngCalls = 0;
      const origRng = w.rng.bind(w);
      w.rng = () => {
        rngCalls++;
        return origRng();
      };

      const stockBefore = patch.length * 35;
      let shifted = 0;
      let pairs = 0;
      for (let step = 0; step < 6; step++) {
        w.totalTicks += 12;
        const res = stepSeasonalFishMigration(w);
        expect(res.conservedStockDelta).toBe(0);
        shifted += res.shiftedTiles;
        pairs += res.redistributedPairs;
      }
      expect(rngCalls).toBe(0);

      const fishTiles: Tile[] = [];
      for (let y = BASIN.y0; y <= BASIN.y1; y++) {
        for (let x = BASIN.x0; x <= BASIN.x1; x++) {
          const t = w.tiles[y][x];
          if (t.resourceNode === 'fish') fishTiles.push(t);
        }
      }
      const totalStock = fishTiles.reduce((acc, t) => acc + t.resourceAmount, 0);
      expect(totalStock).toBe(stockBefore);
      expect(fishTiles.length).toBe(patch.length);
      return {
        snapshot: fishTiles.map((t) => `${t.x},${t.y}:${t.resourceAmount}`),
        totalStock,
        shoalCount: fishTiles.length,
        shifted,
        pairs,
      };
    };

    const a = runTwin('Winter');
    const b = runTwin('Winter');
    expect(a.snapshot).toEqual(b.snapshot); // exact determinism
    expect(a.shifted + a.pairs).toBeGreaterThan(0); // migration actually occurred

    const springRun = runTwin('Spring');
    expect(springRun.snapshot).not.toEqual(a.snapshot); // different season produces different migration pattern
  });
});

describe('Phase 4: Hunter unreachable-river memory prevents riverbank oscillation', () => {
  it('memory helpers record, query, expire after HUNTER_UNREACHABLE_MEMORY_S, and clear cleanly', () => {
    const w = new WorldState('living_pantheon', SEED, false, { rivals: false });
    clearHunterMemory(w);

    expect(isHunterTargetRememberedUnreachable(w, 10, 99, 80, 40)).toBe(false);
    markHunterTargetUnreachable(w, 10, 99, 80, 40);
    expect(isHunterTargetRememberedUnreachable(w, 10, 99)).toBe(true);
    expect(isHunterTargetRememberedUnreachable(w, 10, undefined, 80, 40)).toBe(true);
    // Isolated per hunter id
    expect(isHunterTargetRememberedUnreachable(w, 11, 99, 80, 40)).toBe(false);

    // Still active just before expiry
    advanceHunterMemoryClock(w, HUNTER_UNREACHABLE_MEMORY_S - 1);
    expect(isHunterTargetRememberedUnreachable(w, 10, 99, 80, 40)).toBe(true);

    // Expires deterministically once cooldown passes
    advanceHunterMemoryClock(w, 2);
    expect(isHunterTargetRememberedUnreachable(w, 10, 99, 80, 40)).toBe(false);

    // Explicit clear removes immediately
    markHunterTargetUnreachable(w, 10, 101, 82, 42);
    expect(isHunterTargetRememberedUnreachable(w, 10, 101)).toBe(true);
    clearHunterMemory(w, 10);
    expect(isHunterTargetRememberedUnreachable(w, 10, 101, 82, 42)).toBe(false);
  });

  it('when a river blocks a deer mid-trip, hunter remembers it as unreachable and immediately switches to a reachable deer on the same bank', () => {
    const w = new WorldState('living_pantheon', SEED, false, { rivals: false });
    const me = w.getChosenCiv();
    clearBoxToLand(w, me.id);
    for (let y = BOX.y0; y <= BOX.y1; y++) {
      for (let x = BOX.x0; x <= BOX.x1; x++) {
        w.tiles[y][x].terrain = 'forest';
      }
    }
    w.units.length = 0;
    clearHunterMemory(w);

    const LX = 82;
    const LY = 40;
    const lodge = stampBuilding(w, LX, LY, 'hunting_lodge', me.id);
    // Closer deer east of lodge, farther deer west of lodge on the same bank.
    const acrossDeer = addDeer(w, LX + 7, LY, 120);
    const sameBankDeer = addDeer(w, LX - 8, LY, 120);
    const hunter = spawnHunter(w, me, lodge);

    // Start heading east toward closer deer before river appears.
    for (let i = 0; i < 6; i++) stepUnitsRealtime(w, DT);
    expect(hunter.state).toBe('move');
    expect(hunter.huntTargetId).toBe(acrossDeer.id);

    // Carve a river channel right in front of the hunter (blocking the east deer).
    for (let y = LY - 6; y <= LY + 6; y++) {
      for (let x = LX + 3; x <= LX + 5; x++) {
        w.tiles[y][x].terrain = 'water';
        w.tiles[y][x].elevation = 0;
      }
    }

    const food0 = me.food;
    let switchedToSameBank = false;
    let retriedAcross = false;
    for (let i = 0; i < 220; i++) {
      stepUnitsRealtime(w, DT);
      if (hunter.huntTargetId === sameBankDeer.id) switchedToSameBank = true;
      if (switchedToSameBank && hunter.huntTargetId === acrossDeer.id) retriedAcross = true;
      if (me.food > food0) break;
    }

    expect(switchedToSameBank).toBe(true);
    expect(retriedAcross).toBe(false); // never oscillated back to the across-river deer
    expect(isHunterTargetRememberedUnreachable(w, hunter.id, acrossDeer.id, Math.floor(acrossDeer.x), Math.floor(acrossDeer.y))).toBe(true);
    expect(me.food).toBeGreaterThan(food0);
    expect(w.units.includes(sameBankDeer) && sameBankDeer.hp > 0).toBe(false);
    expect(w.units.includes(acrossDeer) && acrossDeer.hp > 0).toBe(true);
  });

  it('5 hunters stepping together use per-hunter clocks so blocked deer remain remembered at 44s without 5x expiry', () => {
    const w = new WorldState('living_pantheon', SEED, false, { rivals: false });
    const me = w.getChosenCiv();
    clearBoxToLand(w, me.id);
    for (let y = BOX.y0; y <= BOX.y1; y++) {
      for (let x = BOX.x0; x <= BOX.x1; x++) {
        w.tiles[y][x].terrain = 'forest';
      }
    }
    w.units.length = 0;
    clearHunterMemory(w);

    const huntersList: UnitAgent[] = [];
    for (let i = 0; i < 5; i++) {
      const lodge = stampBuilding(w, 66 + i * 8, 40, 'hunting_lodge', me.id);
      const h = spawnHunter(w, me, lodge);
      h.stateTimer = 100; // keep idle so we isolate pure clock progression across all 5 hunters
      huntersList.push(h);
    }

    const tracked = huntersList[0];
    markHunterTargetUnreachable(w, tracked.id, 777, 90, 40, HUNTER_UNREACHABLE_MEMORY_S);
    expect(isHunterTargetRememberedUnreachable(w, tracked.id, 777, 90, 40)).toBe(true);

    // Step all 5 hunters together for 44.0s of sim time (440 frames at 0.1s).
    // With a shared world clock incremented per hunter, 5 * 44s = 220s would have expired at 9s!
    for (let step = 0; step < 440; step++) {
      stepUnitsRealtime(w, DT);
    }
    expect(isHunterTargetRememberedUnreachable(w, tracked.id, 777, 90, 40)).toBe(true);

    // After 2.0 more seconds (46.0s > HUNTER_UNREACHABLE_MEMORY_S = 45s), memory expires cleanly.
    for (let step = 0; step < 20; step++) {
      stepUnitsRealtime(w, DT);
    }
    expect(isHunterTargetRememberedUnreachable(w, tracked.id, 777, 90, 40)).toBe(false);
  });
});

describe('Phase 4: Rival AI fishing & hunting parity + late-game HERD_UNIT_LIMIT', () => {
  it('rival AI chooses hunting_lodge near woodland and fishing_wharf near coastal shoals when needing food', () => {
    const w = new WorldState('living_pantheon', SEED, false, { rivals: true });
    const rival = w.civs.find((c) => c.id !== w.chosenCivId)!;
    rival.isAlive = true;
    rival.era = 2;
    rival.wood = 400;
    rival.stone = 400;
    rival.gold = 800;
    rival.food = 10; // hungry!
    rival.housingCap = 200;
    rival.population = 40;

    // 1. Coastal arena with shoals -> rival AI sites & chooses fishing_wharf!
    carveCoastalArena(w, rival.id);
    stampBuilding(w, 80, SHORE_Y + 4, 'town_hall', rival.id);
    rival.capital = { x: 80, y: SHORE_Y + 4 };
    rival.cities = [{ x: 80, y: SHORE_Y + 4 }];
    stampShoal(w, [[80, 38], [81, 38], [80, 37]], FISH_TILE_FULL);

    const wharfSite = findBuildSiteForCiv(w, rival, FISHING_WHARF_STRUCTURE);
    expect(wharfSite).not.toBeNull();

    const stat = createEmptyCounts();
    stat.halls = 1;
    stat.farms = 6; // already has enough farms for baseline, still hungry -> should pick fishing_wharf
    const sys = {
      foodConsumedPerTick: 25,
      poweredPct: 100,
    } as Parameters<typeof chooseAiBuild>[3];

    const pick1 = chooseAiBuild(w, rival, stat, sys, 10, { computer: true, tick: 12 });
    expect(pick1).toBe(FISHING_WHARF_STRUCTURE);

    // Place the fishing wharf and mark finished; now with woodland cleared/no shoal wharf left, check cannery & lodge!
    placeAiStructure(w, rival, wharfSite!, FISHING_WHARF_STRUCTURE, { link: false });
    wharfSite!.buildProgress = 100;
    stat.fishingWharves = 1;
    stat.fishingWharfTiles = [wharfSite!];

    // Add lush forest east of town for hunting lodge parity
    for (let y = SHORE_Y + 2; y <= SHORE_Y + 22; y++) {
      for (let x = 86; x <= 108; x++) {
        w.tiles[y][x].terrain = 'forest';
        w.tiles[y][x].elevation = 1;
        w.tiles[y][x].structure = 'none';
        w.tiles[y][x].ownerCivId = rival.id;
      }
    }
    const lodgeSite = findBuildSiteForCiv(w, rival, 'hunting_lodge');
    expect(lodgeSite).not.toBeNull();

    // With wharf cap reached (1 hall -> cap 1) and still hungry, rival picks hunting_lodge!
    const pick2 = chooseAiBuild(w, rival, stat, sys, 10, { computer: true, tick: 13 });
    expect(pick2).toBe('hunting_lodge');

    // Cannery site is also valid near the rival's finished fishing wharf.
    const cannerySite = findBuildSiteForCiv(w, rival, CANNERY_STRUCTURE);
    expect(cannerySite).not.toBeNull();
  });

  it('HERD_UNIT_LIMIT (600) and countNonWildlifeUnits keep deer herds thriving in a 400-unit late-game city', () => {
    const w = new WorldState('living_pantheon', SEED, false, { rivals: false });
    const me = w.getChosenCiv();
    clearBoxToLand(w, me.id);
    for (let y = BOX.y0; y <= BOX.y1; y++) {
      for (let x = BOX.x0; x <= BOX.x1; x++) {
        w.tiles[y][x].terrain = 'forest';
      }
    }
    w.units.length = 0;
    w.totalTicks = 0;

    const lodge = stampBuilding(w, 82, 40, 'hunting_lodge', me.id);

    // Simulate a busy late-game metropolis with 400 non-wildlife units (well over 260 ambient cap & old 240 limit).
    for (let i = 0; i < 400; i++) {
      w.spawnUnit({
        role: i % 2 === 0 ? 'villager' : 'freight_truck',
        civId: i % 2 === 0 ? me.id : null,
        x: 10.5,
        y: 10.5,
        tx: 10.5,
        ty: 10.5,
        state: 'idle',
        homeX: 10,
        homeY: 10,
        carryType: 'none',
        carryAmount: 0,
        hp: 40,
        maxHp: 40,
        attack: 0,
        cooldown: 0,
        era: 3,
        animPhase: 0,
        stateTimer: 5,
      });
    }

    expect(HERD_UNIT_LIMIT).toBe(600);
    expect(AMBIENT_NON_WILDLIFE_CAP).toBe(260);
    expect(countNonWildlifeUnits(w)).toBe(400);

    for (let i = 0; i < 120; i++) {
      w.totalTicks++;
      stepHerds(w, me, [lodge]);
    }

    // Full 5-deer herd thrives despite 400 non-wildlife units, and countNonWildlifeUnits stays exactly 400!
    expect(deerNear(w, 82, 40, HUNT_RANGE).length).toBe(HERD_MAX);
    expect(countNonWildlifeUnits(w)).toBe(400);
  });
});
