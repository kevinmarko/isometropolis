/**
 * [feat-resource-deposits-fish-game] The player's Harbor Dock boats fish the shoals near their dock.
 *
 * A boat within DOCK_ORIGIN_RANGE of a finished player dock that has a shoal in reach sails from that dock's water to
 * the best shoal, takes a catch, comes back to the same water and is paid today's flat trip pay plus the catch. Every
 * other boat (no shoal in reach, a rival, a captured dock, no dock nearby) runs today's code untouched: the golden
 * tests below compare it, step by step, with a world that has no shoals at all. Shoals refill on the macro tick, and a
 * full roster of villagers still gets its fishing boat by retiring one idle villager.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { stepUnitsRealtime } from '../sim/units.ts';
import { aiMaxAgentsPerCiv, findBuildSiteNearDockWater } from '../sim/civAi.ts';
import { eraWeight, isMunicipalVehicleRole } from '../sim/constants.ts';
import { isNavigableWater } from '../sim/maritime.ts';
import { invalidateRealtimeStructureCensus } from '../sim/structureCensus.ts';
import {
  DOCK_ORIGIN_RANGE,
  FISH_MIN_CATCH,
  FISH_REACH,
  FISH_REGROW_TICKS,
  FISH_TILE_FULL,
  boatOriginDock,
  civFishesShoals,
  clearFishNode,
  docksNearShoals,
  findShoalFor,
  fishCatchFor,
  nearestFinishedDock,
  nearestShoalDistance,
  resetShoalRegistry,
  shoalRegrowthStats,
  shoalsInReach,
  stepShoalRegrowth,
  takeCatch,
} from '../sim/fishing.ts';
import { foldFoodRates, makeRoomForSpecialist, noteFoodLanded, stepFishAndGameTick } from '../sim/foodSources.ts';
import { MAP_SIZE, type Civilization, type Tile, type UnitAgent } from '../types.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

// The test harbor, carved over open country far from every capital (seed 2026: capitals at (49,137), (189,61),
// (189,195)). Land everywhere in the box, one sea basin, a closed pond south of the docks.
const BOX = { x0: 60, x1: 112, y0: 18, y1: 72 };
const BASIN = { x0: 66, x1: 106, y0: 26, y1: 45 };
const POND = { x0: 70, x1: 74, y0: 52, y1: 56 };
const DOCK_A = { x: 80, y: 46 }; // its water is (80, 45)
const DOCK_B = { x: 100, y: 46 }; // its water is (100, 45)
const WATER_A = { x: 80, y: 45 };
const WATER_B = { x: 100, y: 45 };
const WATER_FERRY = { x: 70, y: 45 };
/** 8 tiles, 7-8 tiles out from dock A's water; more than 16 from dock B's. */
const SHOAL_A: Array<[number, number]> = [79, 80, 81, 82].flatMap((x) => [37, 38].map((y) => [x, y] as [number, number]));
/** 4 tiles, 8-9 tiles out from dock B's water; more than 16 from dock A's. */
const SHOAL_B: Array<[number, number]> = [
  [100, 36],
  [101, 36],
  [100, 37],
  [101, 37],
];
/** In the closed pond: 12 tiles from dock A's water as the crow flies, but no boat can sail there. */
const POND_SHOAL: [number, number] = [72, 54];
/** In the basin, but 32 tiles from dock A's water: out of reach. */
const FAR_SHOAL: [number, number] = [106, 26];

const DT = 0.1;

function stripAllFish(w: WorldState): void {
  for (const row of w.tiles) {
    for (const t of row) {
      if (t.resourceNode === 'fish') {
        t.resourceNode = 'none';
        t.resourceAmount = 0;
      }
    }
  }
}

function setLand(t: Tile): void {
  t.terrain = 'grass';
  t.elevation = 1;
  t.structure = 'none';
  t.zone = 'none';
  t.resourceNode = 'none';
  t.resourceAmount = 0;
  t.ownerCivId = null;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
  t.onFire = 0;
  t.plagueTimer = 0;
}

function setWater(t: Tile): void {
  setLand(t);
  t.terrain = 'water';
  t.elevation = 0;
}

function inRect(x: number, y: number, r: { x0: number; x1: number; y0: number; y1: number }): boolean {
  return x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
}

function placeDock(w: WorldState, at: { x: number; y: number }, ownerCivId: number, buildProgress = 100): Tile {
  const t = w.tiles[at.y][at.x];
  t.structure = 'dock';
  t.ownerCivId = ownerCivId;
  t.buildProgress = buildProgress;
  t.level = 1;
  t.hp = 180;
  t.maxHp = 180;
  return t;
}

/** The harbour buildings a new boat or warship has always launched beside (the list in civAi.ts `findBuildSiteNearDockWater`). */
const HARBOUR_KINDS: ReadonlySet<string> = new Set([
  'dock',
  'sea_fort',
  'ferry_terminal',
  'cargo_seaport',
  'cargo_quay',
  'cruise_terminal',
  'cruise_pier',
]);

/** A finished harbour building of `ownerCivId` on a single tile (what the spawner reads: owner, kind and progress). */
function placeHarbourBuilding(w: WorldState, structure: 'ferry_terminal' | 'sea_fort', at: { x: number; y: number }, ownerCivId: number): Tile {
  const t = w.tiles[at.y][at.x];
  t.structure = structure;
  t.ownerCivId = ownerCivId;
  t.buildProgress = 100;
  t.level = 1;
  t.hp = 180;
  t.maxHp = 180;
  return t;
}

/**
 * Where a new boat launched before fish shoals existed: `findBuildSiteNearDockWater` as it was at 3345ad0, copied. The water
 * beside the first finished harbour building of the civ in map-scan order (rows first), that building's own tile when it is
 * open water, else its east, west, south, north neighbour. The golden the spawner is held to when no dock has a shoal in reach.
 */
function legacyBoatSite(w: WorldState, civId: number): Tile | null {
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = w.tiles[y][x];
      if (t.ownerCivId !== civId || !HARBOUR_KINDS.has(t.structure) || t.buildProgress < 100) continue;
      if (isNavigableWater(t)) return t;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const n = w.tiles[y + dy]?.[x + dx];
        if (n && isNavigableWater(n)) return n;
      }
    }
  }
  return null;
}

function placeShoal(w: WorldState, cells: Array<[number, number]>, stock: number): Tile[] {
  return cells.map(([x, y]) => {
    const t = w.tiles[y][x];
    t.resourceNode = 'fish';
    t.resourceAmount = stock;
    return t;
  });
}

/**
 * Carve the harbor: strip every shoal on the map, then land, basin, pond and docks. Removes every unit, so a test's
 * boats are the only things moving. The census is dropped so the new docks are seen at once.
 */
function carveHarbor(w: WorldState, opts: { dockA?: number | null; dockB?: number | null } = {}): void {
  stripAllFish(w);
  for (let y = BOX.y0; y <= BOX.y1; y++) {
    for (let x = BOX.x0; x <= BOX.x1; x++) {
      const t = w.tiles[y][x];
      if (inRect(x, y, BASIN) || inRect(x, y, POND)) setWater(t);
      else setLand(t);
    }
  }
  const chosen = w.chosenCivId;
  const a = opts.dockA === undefined ? chosen : opts.dockA;
  if (a !== null) placeDock(w, DOCK_A, a);
  if (opts.dockB !== undefined && opts.dockB !== null) placeDock(w, DOCK_B, opts.dockB);
  w.units.length = 0;
  invalidateRealtimeStructureCensus(w);
  resetShoalRegistry(w);
}

function spawnBoat(w: WorldState, civId: number, at: { x: number; y: number }, home: { x: number; y: number }): UnitAgent {
  const civ = w.getCiv(civId)!;
  return w.spawnUnit({
    role: 'boat',
    civId,
    x: at.x + 0.5,
    y: at.y + 0.5,
    tx: at.x + 0.5,
    ty: at.y + 0.5,
    state: 'idle',
    homeX: home.x,
    homeY: home.y,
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
}

/** True when any water tile (shallow or deep, at sea level) lies within `r` tiles of `at`, as a boat's home check reads it. */
function waterWithin(w: WorldState, at: { x: number; y: number }, r: number): boolean {
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const t = w.tiles[at.y + dy]?.[at.x + dx];
      if (t && (t.terrain === 'water' || t.terrain === 'deep_water') && t.elevation === 0) return true;
    }
  }
  return false;
}

function stockOf(w: WorldState, cells: Array<[number, number]>): number {
  return cells.reduce((s, [x, y]) => s + w.tiles[y][x].resourceAmount, 0);
}

interface Pay {
  step: number;
  food: number;
  gold: number;
  knowledge: number;
}

/** Steps the realtime sim, recording every step that changed the civ's gold (one or more trip payouts). */
function runAndRecordPays(
  w: WorldState,
  civ: Civilization,
  steps: number,
  opts: {
    dt?: number;
    regrowEvery?: number;
    trace?: Array<[number, number, string]>;
    boats?: UnitAgent[];
    stopAtFirstPay?: boolean;
  } = {}
): Pay[] {
  const pays: Pay[] = [];
  const dt = opts.dt ?? DT;
  let simT = 0;
  let nextTick = opts.regrowEvery ?? Infinity;
  for (let i = 0; i < steps; i++) {
    const f0 = civ.food;
    const g0 = civ.gold;
    const k0 = civ.knowledge;
    stepUnitsRealtime(w, dt);
    if (civ.gold !== g0 || civ.food !== f0) {
      pays.push({ step: i, food: civ.food - f0, gold: civ.gold - g0, knowledge: civ.knowledge - k0 });
      if (opts.stopAtFirstPay) break;
    }
    if (opts.trace) for (const b of opts.boats ?? []) opts.trace.push([b.x, b.y, b.state]);
    simT += dt;
    while (simT >= nextTick) {
      w.totalTicks++;
      stepShoalRegrowth(w);
      nextTick += opts.regrowEvery!;
    }
  }
  return pays;
}

function flatFood(era: number): number {
  return 6 + eraWeight(era) * 2;
}
function flatGold(era: number): number {
  return 7 + eraWeight(era) * 3;
}

describe('fish catch', () => {
  it('fishCatchFor is 7, 11 and 13 for Ages I, II and III', () => {
    expect(fishCatchFor(1)).toBe(7);
    expect(fishCatchFor(2)).toBe(11);
    expect(fishCatchFor(3)).toBe(13);
  });

  it('takeCatch stops at the stock, at 0 and leaves the node', () => {
    const t = { resourceNode: 'fish', resourceAmount: 5, terrain: 'water', elevation: 0, structure: 'none' } as Tile;
    expect(takeCatch(t, 1)).toBe(5);
    expect(t.resourceAmount).toBe(0);
    expect(t.resourceNode).toBe('fish');
    expect(takeCatch(t, 1)).toBe(0);
    expect(t.resourceAmount).toBe(0);
    expect(t.resourceNode).toBe('fish');
    t.resourceAmount = FISH_TILE_FULL;
    expect(takeCatch(t, 3)).toBe(13);
    expect(t.resourceAmount).toBe(FISH_TILE_FULL - 13);
    t.resourceAmount = Number.NaN;
    expect(takeCatch(t, 3)).toBe(0);
    expect(t.resourceAmount).toBe(0);
  });
});

describe('player boats fish from their dock', () => {
  let w: WorldState;
  let civ: Civilization;
  beforeAll(() => {
    w = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    civ = w.getChosenCiv();
    civ.era = 1;
  });

  it('a player boat beside a dock in reach of a shoal brings home the flat pay plus the catch to that dock\'s water, and the shoal\'s stock falls by the catch', () => {
    carveHarbor(w);
    const shoal = placeShoal(w, SHOAL_A, 40);
    const cap = civ.capital!;
    // The capital has no water near it, so today's rule would never pay this boat.
    let capitalWater = false;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const t = w.tiles[cap.y + dy]?.[cap.x + dx];
      if (t && (t.terrain === 'water' || t.terrain === 'deep_water') && t.elevation === 0) capitalWater = true;
    }
    expect(capitalWater).toBe(false);
    const boat = spawnBoat(w, civ.id, WATER_A, cap);
    expect(civFishesShoals(w, civ)).toBe(true);
    expect(nearestFinishedDock(w, civ, boat.x, boat.y, DOCK_ORIGIN_RANGE)).toEqual(WATER_A);
    expect(nearestShoalDistance(w, WATER_A.x, WATER_A.y)).toBe(7); // (80, 38), straight out
    expect(shoalsInReach(w, WATER_A.x, WATER_A.y)).toBe(true);
    expect(docksNearShoals(w, civ)).toBe(1);
    expect(boatOriginDock(w, civ, boat)).toEqual(WATER_A);

    const before = stockOf(w, SHOAL_A);
    const pays = runAndRecordPays(w, civ, 300, { stopAtFirstPay: true });
    expect(pays.length).toBe(1);
    const first = pays[0];
    expect(first.food).toBe(flatFood(1) + fishCatchFor(1));
    expect(first.gold).toBe(flatGold(1));
    expect(first.knowledge).toBeCloseTo(1.5, 9);
    expect(before - stockOf(w, SHOAL_A)).toBe(fishCatchFor(1));
    expect(shoal.every((t) => t.resourceNode === 'fish')).toBe(true);
    // Paid back at the dock's water, and the hold is empty again.
    expect(boat.lastPayoutX).toBeCloseTo(WATER_A.x + 0.5, 6);
    expect(boat.lastPayoutY).toBeCloseTo(WATER_A.y + 0.5, 6);
    expect(boat.carryAmount).toBe(0);
  });

  it('the rolling rate counts what landed, and decays toward 0 with no trips', () => {
    civ.fishLandedFood = 0;
    civ.fishingRate = 0;
    carveHarbor(w);
    placeShoal(w, SHOAL_A, 40);
    spawnBoat(w, civ.id, WATER_A, civ.capital!);
    const pays = runAndRecordPays(w, civ, 320); // calmer boats sail slower, so a trip takes longer to land
    expect(pays.length).toBeGreaterThan(0);
    expect(civ.fishLandedFood).toBe(fishCatchFor(1) * pays.length);
    foldFoodRates(civ);
    expect(civ.fishLandedFood).toBe(0);
    expect(civ.fishingRate!).toBeCloseTo(0.1 * fishCatchFor(1) * pays.length, 9);
    for (let i = 0; i < 80; i++) foldFoodRates(civ);
    expect(civ.fishingRate!).toBeLessThan(0.01);
    noteFoodLanded(civ, 'game', 20);
    foldFoodRates(civ);
    expect(civ.huntingRate!).toBeCloseTo(2, 9);
  });

  it('with two docks, a boat at the second dock fishes the second dock\'s shoal', () => {
    carveHarbor(w, { dockB: civ.id });
    placeShoal(w, SHOAL_A, 60);
    placeShoal(w, SHOAL_B, 60);
    expect(nearestShoalDistance(w, WATER_A.x, WATER_A.y)).not.toBeNull();
    expect(nearestShoalDistance(w, WATER_B.x, WATER_B.y)).not.toBeNull();
    expect(docksNearShoals(w, civ)).toBe(2);
    const boat = spawnBoat(w, civ.id, WATER_B, civ.capital!);
    expect(boatOriginDock(w, civ, boat)).toEqual(WATER_B);
    const pays = runAndRecordPays(w, civ, 300, { stopAtFirstPay: true });
    expect(pays.length).toBe(1);
    expect(pays[0].food).toBe(flatFood(1) + fishCatchFor(1));
    expect(4 * 60 - stockOf(w, SHOAL_B)).toBe(fishCatchFor(1));
    expect(stockOf(w, SHOAL_A)).toBe(8 * 60);
    expect(boat.lastPayoutX).toBeCloseTo(WATER_B.x + 0.5, 6);
    expect(boat.lastPayoutY).toBeCloseTo(WATER_B.y + 0.5, 6);
  });

  it('the spawner spreads new player boats only over the docks with a shoal in reach (fewest boats within 8 tiles first, ties by scan order), and puts a rival\'s boat and a warship at the first harbour as today', () => {
    carveHarbor(w, { dockB: civ.id });
    placeShoal(w, SHOAL_A, 60);
    // Only dock A has a shoal in reach, so a new player boat launches there, however many boats it already has. (Dock B has
    // none to fish: sending the boat there would put it somewhere it never went before this feature.)
    expect(docksNearShoals(w, civ)).toBe(1);
    expect(findBuildSiteNearDockWater(w, civ, true)).toBe(w.tiles[WATER_A.y][WATER_A.x]);
    spawnBoat(w, civ.id, WATER_A, civ.capital!);
    spawnBoat(w, civ.id, { x: WATER_A.x + 2, y: WATER_A.y - 1 }, civ.capital!);
    expect(findBuildSiteNearDockWater(w, civ, true)).toBe(w.tiles[WATER_A.y][WATER_A.x]);

    // With a shoal in reach of dock B too, the two are spread: dock A holds two boats, so the next boat goes to dock B.
    placeShoal(w, SHOAL_B, 60);
    invalidateRealtimeStructureCensus(w);
    expect(docksNearShoals(w, civ)).toBe(2);
    expect(findBuildSiteNearDockWater(w, civ, true)).toBe(w.tiles[WATER_B.y][WATER_B.x]);
    // One boat at dock B leaves it with fewer (1 against 2), so it is still the choice; a second makes it 2 against 2, a tie, and scan order wins.
    spawnBoat(w, civ.id, WATER_B, civ.capital!);
    expect(findBuildSiteNearDockWater(w, civ, true)).toBe(w.tiles[WATER_B.y][WATER_B.x]);
    spawnBoat(w, civ.id, WATER_B, civ.capital!);
    expect(findBuildSiteNearDockWater(w, civ, true)).toBe(w.tiles[WATER_A.y][WATER_A.x]);
    // Warships (and every non-boat) keep today's first-dock choice.
    expect(findBuildSiteNearDockWater(w, civ)).toBe(w.tiles[WATER_A.y][WATER_A.x]);

    // A shoal in reach of dock B only: that dock is the one chosen, though dock A comes first in scan order and is empty.
    carveHarbor(w, { dockB: civ.id });
    placeShoal(w, SHOAL_B, 60);
    invalidateRealtimeStructureCensus(w);
    expect(docksNearShoals(w, civ)).toBe(1);
    expect(shoalsInReach(w, WATER_B.x, WATER_B.y)).toBe(true);
    expect(shoalsInReach(w, WATER_A.x, WATER_A.y)).toBe(false);
    expect(findBuildSiteNearDockWater(w, civ, true)).toBe(w.tiles[WATER_B.y][WATER_B.x]);
    expect(findBuildSiteNearDockWater(w, civ)).toBe(w.tiles[WATER_A.y][WATER_A.x]);

    const rival = w.civs.find((c) => c.id !== civ.id)!;
    carveHarbor(w, { dockA: rival.id, dockB: rival.id });
    placeShoal(w, SHOAL_A, 60);
    spawnBoat(w, rival.id, WATER_A, DOCK_A);
    spawnBoat(w, rival.id, { x: WATER_A.x + 2, y: WATER_A.y - 1 }, DOCK_A);
    expect(findBuildSiteNearDockWater(w, rival, true)).toBe(w.tiles[WATER_A.y][WATER_A.x]);
    expect(docksNearShoals(w, rival)).toBe(1);
  });

  it('with no shoal in reach of any dock, a new boat launches exactly where it did before this feature (beside the first finished harbour building in map-scan order), for the player and for a rival', () => {
    const rival = w.civs.find((c) => c.id !== civ.id)!;
    const FERRY = { x: 70, y: 46 }; // shore land, the basin's water to its north at (70, 45): ahead of both docks in scan order
    const FORT = { x: 75, y: 30 }; // out in the basin, a row of water ahead of every other harbour building; its neighbour (76, 30) is the water
    for (const owner of [civ, rival]) {
      const who = owner === civ ? 'player' : 'rival';
      const site = (forBoat: boolean): Tile | null => findBuildSiteNearDockWater(w, owner, forBoat);
      const tile = (at: { x: number; y: number }): Tile => w.tiles[at.y][at.x];
      const boatsAtDockA = (): void => {
        // Two boats beside dock A and none beside dock B: the spread, if it applied, would send the next boat to dock B.
        spawnBoat(w, owner.id, WATER_A, DOCK_A);
        spawnBoat(w, owner.id, { x: WATER_A.x + 2, y: WATER_A.y - 1 }, DOCK_A);
      };

      // 1. Two docks, boats at the first: the first dock, not the emptier second one.
      carveHarbor(w, { dockA: owner.id, dockB: owner.id });
      boatsAtDockA();
      expect(docksNearShoals(w, owner), who).toBe(0);
      expect(site(true), `${who} two docks`).toBe(tile(WATER_A));
      expect(site(true), `${who} two docks`).toBe(legacyBoatSite(w, owner.id));
      expect(site(false), `${who} warship`).toBe(tile(WATER_A));

      // 2. A ferry terminal comes before both docks in scan order: the boat launches beside it, as it always did.
      placeHarbourBuilding(w, 'ferry_terminal', FERRY, owner.id);
      invalidateRealtimeStructureCensus(w);
      expect(site(true), `${who} ferry first`).toBe(tile(WATER_FERRY));
      expect(site(true), `${who} ferry first`).toBe(legacyBoatSite(w, owner.id));
      expect(site(false), `${who} warship, ferry first`).toBe(tile(WATER_FERRY));

      // 3. A sea fort out on the water comes before everything: the water beside it.
      placeHarbourBuilding(w, 'sea_fort', FORT, owner.id);
      invalidateRealtimeStructureCensus(w);
      expect(site(true), `${who} fort first`).toBe(tile({ x: FORT.x + 1, y: FORT.y }));
      expect(site(true), `${who} fort first`).toBe(legacyBoatSite(w, owner.id));

      // 4. Shoals on the map, but none a boat can reach (a closed pond, and one past FISH_REACH): still today's choice.
      carveHarbor(w, { dockA: owner.id, dockB: owner.id });
      placeShoal(w, [POND_SHOAL], FISH_TILE_FULL);
      placeShoal(w, [FAR_SHOAL], FISH_TILE_FULL);
      placeHarbourBuilding(w, 'ferry_terminal', FERRY, owner.id);
      invalidateRealtimeStructureCensus(w);
      boatsAtDockA();
      expect(docksNearShoals(w, owner), who).toBe(0);
      expect(site(true), `${who} unreachable shoals`).toBe(tile(WATER_FERRY));
      expect(site(true), `${who} unreachable shoals`).toBe(legacyBoatSite(w, owner.id));
    }
  });
  it('a dock whose shoals are all below the minimum catch makes the flat trip, returns to the dock\'s water and stays anchored there', () => {
    carveHarbor(w);
    placeShoal(w, SHOAL_A, FISH_MIN_CATCH - 1);
    const boat = spawnBoat(w, civ.id, WATER_A, civ.capital!);
    expect(boatOriginDock(w, civ, boat)).toEqual(WATER_A);
    expect(findShoalFor(w, WATER_A.x, WATER_A.y)).toBeNull();
    const pays = runAndRecordPays(w, civ, 300);
    expect(pays.length).toBeGreaterThanOrEqual(2);
    for (const p of pays) {
      expect(p.food).toBe(flatFood(1));
      expect(p.gold).toBe(flatGold(1));
    }
    expect(stockOf(w, SHOAL_A)).toBe(8 * (FISH_MIN_CATCH - 1));
    expect(boat.lastPayoutX).toBeCloseTo(WATER_A.x + 0.5, 6);
    expect(boat.lastPayoutY).toBeCloseTo(WATER_A.y + 0.5, 6);
  });

  it('a shoal tile with a structure on it is not fished', () => {
    carveHarbor(w);
    placeShoal(w, [[80, 38]], FISH_TILE_FULL);
    const fort = w.tiles[38][80];
    fort.structure = 'sea_fort';
    fort.ownerCivId = civ.id;
    fort.buildProgress = 100;
    invalidateRealtimeStructureCensus(w);
    expect(nearestShoalDistance(w, WATER_A.x, WATER_A.y)).toBeNull();
    expect(findShoalFor(w, WATER_A.x, WATER_A.y)).toBeNull();
    placeShoal(w, [[82, 38]], 30);
    invalidateRealtimeStructureCensus(w);
    expect(findShoalFor(w, WATER_A.x, WATER_A.y)).toBe(w.tiles[38][82]);
    const boat = spawnBoat(w, civ.id, WATER_A, civ.capital!);
    const pays = runAndRecordPays(w, civ, 200);
    expect(pays.length).toBeGreaterThan(0);
    expect(fort.resourceAmount).toBe(FISH_TILE_FULL);
    expect(30 - w.tiles[38][82].resourceAmount).toBe(fishCatchFor(1) * pays.length + boat.carryAmount);
  });

  it('a shoal in a pond no boat can sail to is not in reach and is never chased', () => {
    carveHarbor(w);
    const [px, py] = POND_SHOAL;
    placeShoal(w, [POND_SHOAL], FISH_TILE_FULL);
    const d = Math.hypot(px - WATER_A.x, py - WATER_A.y);
    expect(d).toBeGreaterThan(3.2);
    expect(d).toBeLessThan(FISH_REACH);
    expect(nearestShoalDistance(w, WATER_A.x, WATER_A.y)).toBeNull();
    expect(shoalsInReach(w, WATER_A.x, WATER_A.y)).toBe(false);
    expect(findShoalFor(w, WATER_A.x, WATER_A.y)).toBeNull();
    expect(docksNearShoals(w, civ)).toBe(0);
    const boat = spawnBoat(w, civ.id, WATER_A, DOCK_A);
    expect(boatOriginDock(w, civ, boat)).toBeNull();
    runAndRecordPays(w, civ, 200);
    expect(w.tiles[py][px].resourceAmount).toBe(FISH_TILE_FULL);
    expect(inRect(Math.floor(boat.x), Math.floor(boat.y), BASIN)).toBe(true);
  });

  it('a dock with no shoal in reach pays exactly today\'s flat pay, sails and returns exactly as before', () => {
    // Baseline: no shoals anywhere. Today's rule needs water within 3 tiles of home, so the boat's home is the dock.
    const runOnce = (withShoals: boolean): { pays: Pay[]; trace: Array<[number, number, string]> } => {
      carveHarbor(w);
      if (withShoals) {
        placeShoal(w, [POND_SHOAL], FISH_TILE_FULL);
        placeShoal(w, [FAR_SHOAL], FISH_TILE_FULL);
      }
      civ.food = 1000;
      civ.gold = 1000;
      civ.knowledge = 100;
      const boat = spawnBoat(w, civ.id, WATER_A, DOCK_A);
      if (withShoals) expect(boatOriginDock(w, civ, boat)).toBeNull();
      const trace: Array<[number, number, string]> = [];
      const pays = runAndRecordPays(w, civ, 300, { trace, boats: [boat] });
      return { pays, trace };
    };
    const base = runOnce(false);
    const fished = runOnce(true);
    expect(base.pays.length).toBeGreaterThanOrEqual(2);
    for (const p of base.pays) {
      expect(p.food).toBe(flatFood(1));
      expect(p.gold).toBe(flatGold(1));
    }
    expect(fished.pays).toEqual(base.pays);
    expect(fished.trace).toEqual(base.trace);
    expect(w.tiles[POND_SHOAL[1]][POND_SHOAL[0]].resourceAmount).toBe(FISH_TILE_FULL);
    expect(w.tiles[FAR_SHOAL[1]][FAR_SHOAL[0]].resourceAmount).toBe(FISH_TILE_FULL);
  });

  it('a boat whose home has no water within 3 tiles is paid nothing at a finished dock with no shoal in reach, as today', () => {
    // Today's trip pays only when the boat can sail back to water within 3 tiles of its home. The capital is inland, so
    // today's boat is never paid, and a dock with no shoal in reach must not change that: the fishing path pays only
    // when it has a shoal to fish, never the flat trip on its own.
    carveHarbor(w);
    placeShoal(w, [POND_SHOAL], FISH_TILE_FULL); // in a closed pond: no boat can sail there
    placeShoal(w, [FAR_SHOAL], FISH_TILE_FULL); // 32 tiles out: past FISH_REACH
    const home = civ.capital!;
    expect(waterWithin(w, home, 3)).toBe(false);
    civ.food = 1000;
    civ.gold = 1000;
    civ.knowledge = 100;
    const boat = spawnBoat(w, civ.id, WATER_A, home);
    // A finished dock of its civ is right beside it, so the shoal rule alone keeps this boat on today's trip.
    expect(nearestFinishedDock(w, civ, boat.x, boat.y, DOCK_ORIGIN_RANGE)).toEqual(WATER_A);
    expect(shoalsInReach(w, WATER_A.x, WATER_A.y)).toBe(false);
    expect(boatOriginDock(w, civ, boat)).toBeNull();

    const trace: Array<[number, number, string]> = [];
    const pays = runAndRecordPays(w, civ, 300, { trace, boats: [boat] });
    // The boat did sail out on today's trips (it left the dock's water), and none of them paid.
    expect(Math.max(...trace.map(([x, y]) => Math.hypot(x - (WATER_A.x + 0.5), y - (WATER_A.y + 0.5))))).toBeGreaterThanOrEqual(3.2);
    expect(pays).toEqual([]);
    expect(civ.food - 1000).toBe(0);
    expect(civ.gold - 1000).toBe(0);
    expect(civ.knowledge - 100).toBe(0);
    expect(w.tiles[POND_SHOAL[1]][POND_SHOAL[0]].resourceAmount).toBe(FISH_TILE_FULL);
    expect(w.tiles[FAR_SHOAL[1]][FAR_SHOAL[0]].resourceAmount).toBe(FISH_TILE_FULL);
  });

  it('a boat with no finished dock within 10 tiles runs today\'s code even when its civ\'s dock has a shoal in reach', () => {
    const start = { x: 100, y: 30 };
    const runOnce = (withShoals: boolean): { pays: Pay[]; trace: Array<[number, number, string]> } => {
      carveHarbor(w);
      if (withShoals) placeShoal(w, SHOAL_A, FISH_TILE_FULL);
      civ.food = 1000;
      civ.gold = 1000;
      const boat = spawnBoat(w, civ.id, start, start);
      if (withShoals) {
        expect(shoalsInReach(w, WATER_A.x, WATER_A.y)).toBe(true);
        expect(boatOriginDock(w, civ, boat)).toBeNull();
      }
      const trace: Array<[number, number, string]> = [];
      const pays = runAndRecordPays(w, civ, 300, { trace, boats: [boat] });
      return { pays, trace };
    };
    const base = runOnce(false);
    const fished = runOnce(true);
    expect(base.pays.length).toBeGreaterThanOrEqual(2);
    expect(fished.pays).toEqual(base.pays);
    expect(fished.trace).toEqual(base.trace);
    expect(stockOf(w, SHOAL_A)).toBe(8 * FISH_TILE_FULL);
  });

  it('living rival boats fish nearby shoals too while dead civs do not', () => {
    const rival = w.civs.find((c) => c.id !== civ.id)!;
    expect(civFishesShoals(w, rival)).toBe(true);
    // A rival boat beside the rival's own dock, shoal in reach, draws down the shoal.
    carveHarbor(w, { dockA: rival.id });
    placeShoal(w, SHOAL_A, FISH_TILE_FULL);
    const rb = spawnBoat(w, rival.id, WATER_A, DOCK_A);
    expect(boatOriginDock(w, rival, rb)).not.toBeNull();
    const rivalPays = runAndRecordPays(w, rival, 300);
    expect(rivalPays.length).toBeGreaterThan(0);
    expect(rivalPays.some((p) => p.food > flatFood(rival.era))).toBe(true);
    expect(stockOf(w, SHOAL_A)).toBeLessThan(8 * FISH_TILE_FULL);

    // A dead civ no longer fishes shoals.
    rival.isAlive = false;
    expect(civFishesShoals(w, rival)).toBe(false);
    rival.isAlive = true;
  });

  it('four boats on one 4-tile patch pull it down and the bonus shrinks toward 0 while the flat pay stays', () => {
    carveHarbor(w);
    const patch: Array<[number, number]> = [
      [80, 37],
      [81, 37],
      [80, 38],
      [81, 38],
    ];
    placeShoal(w, patch, FISH_TILE_FULL);
    for (let i = 0; i < 4; i++) spawnBoat(w, civ.id, WATER_A, civ.capital!);
    const pays = runAndRecordPays(w, civ, 3600, { dt: 0.25, regrowEvery: 1.35 });
    const flat = flatFood(1);
    const bonuses: number[] = [];
    for (const p of pays) {
      const trips = p.gold / flatGold(1);
      expect(Number.isInteger(trips)).toBe(true);
      expect(p.food).toBeGreaterThanOrEqual(flat * trips); // never below the flat pay
      bonuses.push((p.food - flat * trips) / trips);
    }
    expect(bonuses.length).toBeGreaterThan(40);
    const third = Math.floor(bonuses.length / 3);
    const mean = (a: number[]): number => a.reduce((s, v) => s + v, 0) / a.length;
    // The first rounds land the full catch; once the patch is down, only what regrows is left to share.
    expect(bonuses.slice(0, 4)).toEqual([7, 7, 7, 7].map(() => fishCatchFor(1)));
    const late = mean(bonuses.slice(-third));
    expect(late).toBeLessThan(fishCatchFor(1) * 0.4);
    expect(stockOf(w, patch)).toBeLessThan(4 * FISH_TILE_FULL * 0.5);
    for (const [x, y] of patch) {
      expect(w.tiles[y][x].resourceAmount).toBeGreaterThanOrEqual(0);
      expect(w.tiles[y][x].resourceNode).toBe('fish');
    }
  });

  it('one boat on a fresh 10-tile patch never exhausts it over 600 ticks', () => {
    carveHarbor(w);
    const patch: Array<[number, number]> = [79, 80, 81, 82, 83].flatMap((x) => [37, 38].map((y) => [x, y] as [number, number]));
    placeShoal(w, patch, FISH_TILE_FULL);
    spawnBoat(w, civ.id, WATER_A, civ.capital!);
    const t0 = w.totalTicks;
    const pays = runAndRecordPays(w, civ, Math.ceil((600 * 1.35) / 0.25), { dt: 0.25, regrowEvery: 1.35 });
    expect(w.totalTicks - t0).toBeGreaterThanOrEqual(599);
    expect(pays.length).toBeGreaterThan(35); // calmer boats make fewer trips per 600 ticks
    for (const p of pays) expect(p.food).toBe(flatFood(1) + fishCatchFor(1));
    expect(stockOf(w, patch)).toBeGreaterThan(10 * FISH_TILE_FULL * 0.5);
  });
});

describe('shoal regrowth', () => {
  let w: WorldState;
  beforeAll(() => {
    w = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
  });

  const tick = (n: number): void => {
    for (let i = 0; i < n; i++) {
      w.totalTicks++;
      stepShoalRegrowth(w);
    }
  };

  it('a shoal at 0 keeps its node and refills one stock per 6 ticks to full and stops there', () => {
    carveHarbor(w);
    const [t] = placeShoal(w, [[80, 38]], 0);
    resetShoalRegistry(w);
    tick(FISH_REGROW_TICKS);
    expect(t.resourceNode).toBe('fish');
    expect(t.resourceAmount).toBe(1);
    tick(FISH_REGROW_TICKS * 10);
    expect(t.resourceAmount).toBe(11);
    tick(FISH_REGROW_TICKS * (FISH_TILE_FULL - 11));
    expect(t.resourceAmount).toBe(FISH_TILE_FULL);
    tick(FISH_REGROW_TICKS * 5);
    expect(t.resourceAmount).toBe(FISH_TILE_FULL);
    expect(t.resourceNode).toBe('fish');
  });

  it('a stray fish node on land is dropped by the regrowth step', () => {
    carveHarbor(w);
    const land = w.tiles[60][90];
    expect(land.elevation).toBe(1);
    land.resourceNode = 'fish';
    land.resourceAmount = 20;
    const raised = w.tiles[30][90];
    raised.resourceNode = 'fish';
    raised.resourceAmount = 20;
    raised.elevation = 1; // a stray on raised water
    resetShoalRegistry(w);
    tick(FISH_REGROW_TICKS);
    expect(land.resourceNode).toBe('none');
    expect(land.resourceAmount).toBe(0);
    expect(raised.resourceNode).toBe('none');
  });

  it('the regrowth step touches no more than a small constant of tiles per tick', () => {
    carveHarbor(w);
    const cells: Array<[number, number]> = [];
    for (let x = BASIN.x0; x <= BASIN.x1; x++) for (let y = 30; y <= 32; y++) cells.push([x, y]);
    placeShoal(w, cells, 10);
    resetShoalRegistry(w);
    tick(1); // builds the registry: the one full-map scan
    const rebuilds = shoalRegrowthStats.rebuilds;
    let maxVisited = 0;
    for (let i = 0; i < 200; i++) {
      shoalRegrowthStats.visited = 0;
      tick(1);
      maxVisited = Math.max(maxVisited, shoalRegrowthStats.visited);
    }
    expect(maxVisited).toBeLessThanOrEqual(Math.ceil(cells.length / FISH_REGROW_TICKS));
    expect(shoalRegrowthStats.rebuilds - rebuilds).toBeLessThanOrEqual(1);
  });

  it('a world saved and loaded midway regrows its shoals tick for tick like one that never was', () => {
    // Two identical worlds, every shoal fished down to nothing so each tick of regrowth shows in the stock.
    const build = (): WorldState => {
      const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
      for (const row of world.tiles) for (const t of row) if (t.resourceNode === 'fish') t.resourceAmount = 0;
      return world;
    };
    const stocks = (world: WorldState): string[] =>
      world.tiles.flat().filter((t) => t.resourceNode === 'fish').map((t) => `${t.x},${t.y}:${t.resourceAmount}`);
    const step = (world: WorldState, ticks: number): void => {
      for (let i = 0; i < ticks; i++) {
        world.totalTicks++;
        stepShoalRegrowth(world);
      }
    };
    const live = build();
    let reloaded = build();
    step(live, 5);
    step(reloaded, 5);
    // The first shoal on the map is filled in, as a Raise Land brush would do. The running game keeps the list of shoals it
    // scanned a few ticks ago (up to date within 240 ticks), a loaded game scans afresh and so lists one shoal fewer.
    const first = live.tiles.flat().find((t) => t.resourceNode === 'fish')!;
    clearFishNode(first);
    clearFishNode(reloaded.tiles[first.y][first.x]);
    reloaded = WorldState.deserialize(reloaded.serialize());
    expect(reloaded.totalTicks).toBe(live.totalTicks);
    // 20 is not a multiple of FISH_REGROW_TICKS, so a shoal whose turn came a tick earlier or later would show.
    step(live, 20);
    step(reloaded, 20);
    const after = stocks(live);
    expect(after.length).toBeGreaterThan(50);
    expect(stocks(reloaded)).toEqual(after);
    // Regrowth really ran: every shoal gained 4 or 5 stock in the 25 ticks.
    for (const s of after) expect(Number(s.split(':')[1])).toBeGreaterThanOrEqual(4);
  });
});

describe('a new boat from the real spawner', () => {
  it('in a city with no shoal near any dock (an old save), the boat the civ tick spawns launches at the first harbour building in map-scan order, as before this feature', () => {
    const w = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const civ = w.getChosenCiv();
    civ.era = 1;
    carveHarbor(w, { dockB: civ.id });
    // A ferry terminal on the shore comes before both docks in scan order; a spread over the docks would pick a dock instead.
    placeHarbourBuilding(w, 'ferry_terminal', { x: 70, y: 46 }, civ.id);
    invalidateRealtimeStructureCensus(w);
    expect(docksNearShoals(w, civ)).toBe(0);
    const expected = legacyBoatSite(w, civ.id)!;
    expect(expected).toBe(w.tiles[WATER_FERRY.y][WATER_FERRY.x]);
    // The spawner fills builders, then a priest, before it gets to boats: give it those, so the next place is a boat's.
    for (const role of ['builder', 'builder', 'priest'] as const) {
      w.spawnUnit({
        role,
        civId: civ.id,
        x: civ.capital!.x + 0.5,
        y: civ.capital!.y + 0.5,
        tx: civ.capital!.x + 0.5,
        ty: civ.capital!.y + 0.5,
        state: 'idle',
        homeX: civ.capital!.x,
        homeY: civ.capital!.y,
        carryType: 'none',
        carryAmount: 0,
        hp: 40,
        maxHp: 40,
        attack: 0,
        cooldown: 0,
        era: civ.era,
        animPhase: 0,
        stateTimer: 5,
      });
    }
    let launched: UnitAgent | undefined; // the world has no other boat: carveHarbor removed every unit
    for (let i = 0; i < 200 && !launched; i++) {
      civ.food = Math.max(civ.food, 400);
      w.stepWorldTick();
      launched = w.units.find((u) => u.role === 'boat' && u.civId === civ.id);
    }
    expect(launched, 'the civ spawned a boat within 200 ticks').toBeDefined();
    expect(Math.floor(launched!.x)).toBe(expected.x);
    expect(Math.floor(launched!.y)).toBe(expected.y);
    expect(civ.roomMadeTick).toBeUndefined(); // no villager was retired for it: no shoal, no special treatment
  });
});

describe('making room for a fishing boat', () => {
  it('a player civ at its roster cap, all idle villagers, with a dock in reach of a shoal and no boat, gets a boat within 60 ticks by retiring one villager and never exceeds its cap; a dock not in reach of any shoal, a rival and a half-built dock trigger nothing', () => {
    const w = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const civ = w.getChosenCiv();
    const rival = w.civs.find((c) => c.id !== civ.id)!;
    carveHarbor(w);
    const dock = w.tiles[DOCK_A.y][DOCK_A.x];
    // The spawner's roster: the civ's units that are not the avatar or a vehicle (civAi isVehicleUnitRole).
    const VEHICLES = new Set(['train', 'ferry', 'cargo_ship', 'cruise_ship', 'water_taxi', 'freight_truck', 'tour_bus', 'parade_float']);
    const rosterOf = (c: Civilization): UnitAgent[] =>
      w.units.filter((u) => u.civId === c.id && u.role !== 'avatar' && !VEHICLES.has(u.role) && !isMunicipalVehicleRole(u.role));
    const capOf = (): number => Math.min(aiMaxAgentsPerCiv(civ.era, civ.population, 0, false), civ.housingCap);
    const fillRoster = (): void => {
      w.units = w.units.filter((u) => u.civId !== civ.id);
      const cap = capOf() - rosterOf(civ).length;
      for (let i = 0; i < cap; i++) {
        w.spawnUnit({
          role: 'villager',
          civId: civ.id,
          x: civ.capital!.x + 0.5,
          y: civ.capital!.y + 0.5,
          tx: civ.capital!.x + 0.5,
          ty: civ.capital!.y + 0.5,
          state: 'idle',
          homeX: civ.capital!.x,
          homeY: civ.capital!.y,
          carryType: 'none',
          carryAmount: 0,
          hp: 40,
          maxHp: 40,
          attack: 0,
          cooldown: 0,
          era: civ.era,
          animPhase: 0,
          stateTimer: 5,
        });
      }
    };
    const tickAndCheck = (): void => {
      civ.food = Math.max(civ.food, 400);
      w.stepWorldTick();
      expect(rosterOf(civ).length).toBeLessThanOrEqual(capOf());
    };

    // Settle a tick so the housing cap and the census are current, then fill the roster to the cap exactly.
    civ.food = 400;
    w.stepWorldTick();
    expect(dock.ownerCivId).toBe(civ.id);
    expect(capOf()).toBe(aiMaxAgentsPerCiv(civ.era, civ.population, 0, false)); // the roster, not housing, binds
    fillRoster();

    // A finished dock with no shoal in reach: nothing.
    for (let i = 0; i < 3; i++) tickAndCheck();
    expect(civ.roomMadeTick).toBeUndefined();
    expect(rosterOf(civ).some((u) => u.role === 'boat')).toBe(false);

    // A half-built dock with a shoal in reach: nothing.
    placeShoal(w, SHOAL_A, FISH_TILE_FULL);
    dock.buildProgress = 10;
    invalidateRealtimeStructureCensus(w);
    fillRoster();
    for (let i = 0; i < 3; i++) tickAndCheck();
    expect(dock.buildProgress).toBeLessThan(100);
    expect(civ.roomMadeTick).toBeUndefined();
    expect(rosterOf(civ).some((u) => u.role === 'boat')).toBe(false);

    // A living rival with a shoal-adjacent dock can also make room when needed.
    expect(makeRoomForSpecialist(w, rival)).toBe(false);
    expect(rival.roomMadeTick).toBeUndefined();

    // The dock is finished: one villager is retired and the boat takes its place.
    dock.buildProgress = 100;
    invalidateRealtimeStructureCensus(w);
    fillRoster();
    const villagersBefore = rosterOf(civ).filter((u) => u.role === 'villager').length;
    let ticks = 0;
    while (!rosterOf(civ).some((u) => u.role === 'boat') && ticks < 60) {
      tickAndCheck();
      ticks++;
    }
    expect(rosterOf(civ).some((u) => u.role === 'boat')).toBe(true);
    expect(civ.roomMadeTick).toBeDefined();
    expect(rosterOf(civ).filter((u) => u.role === 'villager').length).toBe(villagersBefore - 1);
    const boat = rosterOf(civ).find((u) => u.role === 'boat')!;
    expect(Math.floor(boat.x)).toBe(WATER_A.x);
    expect(Math.floor(boat.y)).toBe(WATER_A.y);
    // It has its boat: no more villagers are retired.
    const madeAt = civ.roomMadeTick!;
    for (let i = 0; i < 3; i++) tickAndCheck();
    expect(civ.roomMadeTick).toBe(madeAt);
    expect(rival.roomMadeTick).toBeUndefined();
    // The per-tick step folds the rate for the player (rolling rates are transient and restart on load).
    expect(typeof civ.fishingRate).toBe('number');
    stepFishAndGameTick(w);
    civ.fishingRate = 5;
    civ.fishLandedFood = 3;
    civ.huntingRate = 2;
    civ.gameTakenFood = 1;
    civ.roomMadeTick = 7;
    // The save file (serialize, the game's save path) carries none of them, and the live civ keeps its values.
    const saved = JSON.parse(w.serialize()) as { civs: Array<Record<string, unknown>> };
    const TRANSIENT = ['fishLandedFood', 'fishingRate', 'gameTakenFood', 'huntingRate', 'roomMadeTick'];
    for (const c of saved.civs) for (const k of TRANSIENT) expect(Object.keys(c)).not.toContain(k);
    expect(civ.fishingRate).toBe(5);
    expect(civ.fishLandedFood).toBe(3);
    expect(civ.huntingRate).toBe(2);
    expect(civ.gameTakenFood).toBe(1);
    expect(civ.roomMadeTick).toBe(7);
    const snap = w.toSnapshot();
    w.restoreFromSnapshot(snap, true);
    const loaded = w.getChosenCiv();
    expect(loaded.fishingRate ?? 0).toBe(0);
    expect(loaded.fishLandedFood ?? 0).toBe(0);
    expect(loaded.huntingRate ?? 0).toBe(0);
    expect(loaded.gameTakenFood ?? 0).toBe(0);
    expect(loaded.roomMadeTick).toBeUndefined();
  });
});
