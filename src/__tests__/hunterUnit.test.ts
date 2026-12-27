/**
 * [feat-resource-deposits-fish-game] The hunter: one worker for each finished Hunting Lodge of the player.
 *
 * The civ spawner makes a hunter for every finished lodge of the player's civ (a rival, a captured lodge and a half-built
 * lodge get none), by retiring one idle villager when the roster is full. A hunter idles at its lodge, looks for the
 * nearest deer it can walk to within HUNT_RANGE every few seconds, walks out, works about 1.5 s, takes the deer and
 * carries the meat home. It pays once, on arrival at the lodge, and pays food only. A deer that goes missing, one that
 * cannot be reached, a trip past 25 s or a lodge pulled down mid-trip all end the trip with no payout and no stuck unit.
 *
 * Most tests step `stepUnitsRealtime` on a carved woodland (cheap); the spawner and roster tests run real world ticks.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { stepUnitsRealtime } from '../sim/units.ts';
import { aiMaxAgentsPerCiv, computeEconomyBreakdown } from '../sim/civAi.ts';
import { isCombatUnitRole, isMunicipalVehicleRole } from '../sim/constants.ts';
import { invalidateRealtimeStructureCensus } from '../sim/structureCensus.ts';
import {
  HABITAT_RADIUS,
  HERD_MAX,
  HERD_MIN_FROM_LODGE,
  HUNT_RANGE,
  HUNT_TRIP_LIMIT_S,
  HUNT_WORK_S,
  habitatCount,
  herdCap,
  huntFoodFor,
  stepHerds,
} from '../sim/hunting.ts';
import { foldFoodRates, makeRoomForSpecialist } from '../sim/foodSources.ts';
import { resolveUnitArchForStyle } from '../render3d/dynamic/pedestrians.ts';
import type { Civilization, Tile, UnitAgent } from '../types.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

const SEED = 2026;
// Open country far from every capital on seed 2026 (the herd and fishing tests carve the same ground).
const BOX = { x0: 50, x1: 112, y0: 10, y1: 72 };
const LX = 82;
const LY = 40;
// A second lodge's place, 20+ tiles from the first.
const RX = 62;
const RY = 30;
const DT = 0.1;

function setWoods(t: Tile): void {
  t.terrain = 'forest';
  t.elevation = 1;
  t.structure = 'none';
  t.zone = 'none';
  t.resourceNode = 'none';
  t.resourceAmount = 0;
  t.ownerCivId = null;
  t.buildProgress = 100;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
  t.roadStyle = undefined;
  t.onFire = 0;
  t.plagueTimer = 0;
}

/** A world with the box carved to open woodland and no units at all, so a test's deer and hunters are all there is. */
function woodsWorld(rivals = false): { w: WorldState; me: Civilization } {
  const w = cachedWorldFromKey(`lp:${SEED}:r=${rivals}`, () => new WorldState('living_pantheon', SEED, false, { rivals }));
  for (let y = BOX.y0; y <= BOX.y1; y++) for (let x = BOX.x0; x <= BOX.x1; x++) setWoods(w.tiles[y][x]);
  // The generated start has a dock for the player; with no dock there is no fishing boat to take the spawner's place
  // (this file is about the hunter, and a boat would make room and spawn first).
  for (const row of w.tiles) for (const t of row) if (t.structure === 'dock') t.structure = 'none';
  invalidateRealtimeStructureCensus(w);
  w.units.length = 0;
  w.totalTicks = 0;
  const me = w.getChosenCiv();
  me.era = 1;
  return { w, me };
}

/** A lodge (finished by default). Placing a lodge on forest turns the tile to grass, so the helper does too. */
function lodgeAt(w: WorldState, x: number, y: number, owner: number | null, progress = 100): Tile {
  const t = w.tiles[y][x];
  t.terrain = 'grass';
  t.structure = 'hunting_lodge';
  t.ownerCivId = owner;
  t.buildProgress = progress;
  t.level = 1;
  t.hp = 120;
  t.maxHp = 120;
  invalidateRealtimeStructureCensus(w);
  return t;
}

/** A deer that stands still for `stillFor` seconds, then wanders as an ambient deer does. */
function addDeer(w: WorldState, x: number, y: number, stillFor = 2): UnitAgent {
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

/** The hunter the spawner makes (same stats), idle at the lodge and ready to look at once. */
function spawnHunter(w: WorldState, civ: Civilization, lodge: Tile, patch: Partial<UnitAgent> = {}): UnitAgent {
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
    ...patch,
  });
}

const hunters = (w: WorldState): UnitAgent[] => w.units.filter((u) => u.role === 'hunter' && u.hp > 0);
const alive = (w: WorldState, u: UnitAgent): boolean => w.units.includes(u) && u.hp > 0;

/** Steps the realtime sim for `seconds`; `each` sees every step (seconds so far). */
function run(w: WorldState, seconds: number, each?: (t: number) => void): void {
  const steps = Math.round(seconds / DT);
  for (let i = 1; i <= steps; i++) {
    stepUnitsRealtime(w, DT);
    each?.(i * DT);
  }
}

/** Steps until `done()` is true; returns the seconds it took, or -1 when `maxSeconds` ran out first. */
function runUntil(w: WorldState, done: () => boolean, maxSeconds: number): number {
  const steps = Math.round(maxSeconds / DT);
  for (let i = 1; i <= steps; i++) {
    stepUnitsRealtime(w, DT);
    if (done()) return i * DT;
  }
  return -1;
}

function expectFinite(u: UnitAgent): void {
  for (const k of ['x', 'y', 'tx', 'ty', 'carryAmount', 'stateTimer', 'animPhase', 'hp'] as const) {
    expect(Number.isFinite(u[k]), `${k} of ${u.role} is ${u[k]}`).toBe(true);
  }
}

/** Run the world ticks the spawner lives in, keeping the civ fed. */
function tickWorld(w: WorldState, me: Civilization, n: number, each?: () => void): void {
  for (let i = 0; i < n; i++) {
    me.food = Math.max(me.food, 400);
    w.stepWorldTick();
    each?.();
  }
}

describe('what a hunter pays', () => {
  it('huntFoodFor is 11, 17 and 20 for Ages I, II and III', () => {
    expect(huntFoodFor(1)).toBe(11);
    expect(huntFoodFor(2)).toBe(17);
    expect(huntFoodFor(3)).toBe(20);
  });
});

describe('the spawner makes one hunter for each finished lodge of any living civ', () => {
  it('each finished lodge gets one hunter for its own civ (both player and rival)', () => {
    const { w, me } = woodsWorld(true);
    const rival = w.civs.find((c) => c.id !== me.id)!;
    lodgeAt(w, LX, LY, me.id);
    const theirs = lodgeAt(w, RX, RY, rival.id);
    expect(theirs.buildProgress).toBe(100);
    tickWorld(w, me, 14);
    const playerHunters = hunters(w).filter((u) => u.civId === me.id);
    const rivalHunters = hunters(w).filter((u) => u.civId === rival.id);
    expect(playerHunters.length).toBe(1);
    expect(rivalHunters.length).toBe(1);
    const [h] = playerHunters;
    expect(h.civId).toBe(me.id);
    expect([h.homeX, h.homeY]).toEqual([LX, LY]);
    expect([Math.floor(h.x), Math.floor(h.y)]).toEqual([LX, LY]);
    expect(h.carryAmount).toBe(0);
    expect(isFinite(h.hp) && h.hp > 0).toBe(true);
    tickWorld(w, me, 10);
    expect(hunters(w).length).toBe(2);
  }, 60000);

  it('a lodge owned by a living rival spawns hunters for that rival, never the player', () => {
    const { w, me } = woodsWorld(true);
    const rival = w.civs.find((c) => c.id !== me.id)!;
    lodgeAt(w, RX, RY, rival.id);
    const captured = lodgeAt(w, LX, LY, me.id);
    captured.ownerCivId = rival.id;
    invalidateRealtimeStructureCensus(w);
    tickWorld(w, me, 14);
    expect(hunters(w).filter((u) => u.civId === me.id).length).toBe(0);
    expect(hunters(w).filter((u) => u.civId === rival.id).length).toBe(2);
  }, 60000);

  it('two finished lodges get two hunters, one at each, never a third', () => {
    const { w, me } = woodsWorld();
    lodgeAt(w, LX, LY, me.id);
    lodgeAt(w, RX, RY, me.id);
    tickWorld(w, me, 24);
    const hs = hunters(w);
    expect(hs.length).toBe(2);
    expect(hs.map((h) => `${h.homeX},${h.homeY}`).sort()).toEqual([`${LX},${LY}`, `${RX},${RY}`].sort());
  }, 60000);

  it('no hunter spawns for a half-built lodge, and one comes once it is finished', () => {
    const { w, me } = woodsWorld();
    const lodge = lodgeAt(w, LX, LY, me.id, 40);
    for (let i = 0; i < 12; i++) {
      lodge.buildProgress = 40; // hold it half built whatever the builders do
      invalidateRealtimeStructureCensus(w);
      tickWorld(w, me, 1);
      expect(hunters(w).length, `tick ${i}`).toBe(0);
    }
    lodge.buildProgress = 100;
    invalidateRealtimeStructureCensus(w);
    tickWorld(w, me, 14);
    expect(hunters(w).length).toBe(1);
  }, 60000);
});

describe('making room for a hunter', () => {
  it('a full roster of villagers still gets its hunter: with a finished lodge and the civ at its roster cap, within 60 ticks one idle villager is retired and a hunter spawns, the civ\'s unit count never exceeds its cap, and a half-built lodge or a rival triggers nothing', () => {
    const { w, me } = woodsWorld(true);
    const civ = me;
    const rival = w.civs.find((c) => c.id !== civ.id)!;
    // The spawner's roster: the civ's units that are not the avatar or a vehicle (civAi isVehicleUnitRole).
    const VEHICLES = new Set(['train', 'ferry', 'cargo_ship', 'cruise_ship', 'water_taxi', 'freight_truck', 'tour_bus', 'parade_float']);
    const rosterOf = (c: Civilization): UnitAgent[] =>
      w.units.filter((u) => u.civId === c.id && u.role !== 'avatar' && !VEHICLES.has(u.role) && !isMunicipalVehicleRole(u.role));
    const capOf = (): number => Math.min(aiMaxAgentsPerCiv(civ.era, civ.population, 0, false), civ.housingCap);
    const fillRoster = (): void => {
      w.units = w.units.filter((u) => u.civId !== civ.id);
      const room = capOf() - rosterOf(civ).length;
      for (let i = 0; i < room; i++) {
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
    expect(capOf()).toBe(aiMaxAgentsPerCiv(civ.era, civ.population, 0, false)); // the roster, not housing, binds
    fillRoster();

    // No lodge at all, and a lodge that is a rival's: nothing.
    lodgeAt(w, RX, RY, rival.id);
    for (let i = 0; i < 3; i++) tickAndCheck();
    expect(civ.roomMadeTick).toBeUndefined();
    expect(rosterOf(civ).some((u) => u.role === 'hunter')).toBe(false);

    // A half-built lodge of the player's: nothing.
    const lodge = lodgeAt(w, LX, LY, civ.id, 30);
    fillRoster();
    for (let i = 0; i < 3; i++) {
      lodge.buildProgress = 30;
      invalidateRealtimeStructureCensus(w);
      tickAndCheck();
    }
    expect(civ.roomMadeTick).toBeUndefined();
    expect(rosterOf(civ).some((u) => u.role === 'hunter')).toBe(false);
    expect(makeRoomForSpecialist(w, rival)).toBe(false); // a rival never makes room
    expect(rival.roomMadeTick).toBeUndefined();

    // The lodge is finished: one villager is retired and the hunter takes its place.
    lodge.buildProgress = 100;
    invalidateRealtimeStructureCensus(w);
    fillRoster();
    const villagersBefore = rosterOf(civ).filter((u) => u.role === 'villager').length;
    let ticks = 0;
    while (!rosterOf(civ).some((u) => u.role === 'hunter') && ticks < 60) {
      tickAndCheck();
      ticks++;
    }
    const got = rosterOf(civ).filter((u) => u.role === 'hunter');
    expect(got.length).toBe(1);
    expect(civ.roomMadeTick).toBeDefined();
    expect(rosterOf(civ).filter((u) => u.role === 'villager').length).toBe(villagersBefore - 1);
    expect([got[0].homeX, got[0].homeY]).toEqual([LX, LY]);
    expect([Math.floor(got[0].x), Math.floor(got[0].y)]).toEqual([LX, LY]);
    // It has its hunter: no more villagers are retired, and still just the one hunter.
    const madeAt = civ.roomMadeTick!;
    for (let i = 0; i < 3; i++) tickAndCheck();
    expect(civ.roomMadeTick).toBe(madeAt);
    expect(rival.roomMadeTick).toBeUndefined();
    expect(rosterOf(civ).filter((u) => u.role === 'hunter').length).toBe(1);
  }, 120000);
});

describe('the hunting trip', () => {
  it('a hunter walks to the nearest deer in range, takes it and pays HUNT_FOOD once at the lodge', () => {
    const { w, me } = woodsWorld();
    const lodge = lodgeAt(w, LX, LY, me.id);
    const near = addDeer(w, LX + 6, LY, 40); // the nearest, 6 tiles out
    const far = addDeer(w, LX, LY + 10, 40); // 10 tiles out
    const h = spawnHunter(w, me, lodge);
    const food0 = me.food;
    const gold0 = me.gold;
    const knowledge0 = me.knowledge;
    let sawCarry = 0;
    let sawMove = false;
    const took = runUntil(
      w,
      () => {
        if (h.state === 'move') sawMove = true;
        if (h.carryAmount > 0) sawCarry = h.carryAmount;
        return me.food > food0;
      },
      30
    );
    expect(took).toBeGreaterThan(0);
    expect(sawMove).toBe(true);
    expect(sawCarry).toBe(huntFoodFor(1)); // it carried the meat home, then paid it
    expect(me.food - food0).toBe(huntFoodFor(1));
    expect(alive(w, near)).toBe(false); // the deer it took is gone
    expect(alive(w, far)).toBe(true); // the farther one was left alone
    expect(h.carryAmount).toBe(0);
    expect(h.carryType).toBe('none');
    expect(h.state).toBe('idle');
    expect(Math.hypot(h.x - (LX + 0.5), h.y - (LY + 0.5))).toBeLessThan(0.6); // home at the lodge
    // food only: no gold, no knowledge
    expect(me.gold).toBe(gold0);
    expect(me.knowledge).toBe(knowledge0);
    // the rolling rate
    expect(me.gameTakenFood).toBe(huntFoodFor(1));
    foldFoodRates(me);
    expect(me.huntingRate!).toBeGreaterThan(0);
    // and it paid ONCE: while it rests at the lodge nothing more lands
    run(w, 1.5);
    expect(me.food - food0).toBe(huntFoodFor(1));
    expect(me.gameTakenFood ?? 0).toBe(0); // folded above, nothing since
  });

  it('a hunter pays by the age: 17 in Age II, 20 in Age III', () => {
    for (const [era, pay] of [[2, 17], [3, 20]] as const) {
      const { w, me } = woodsWorld();
      me.era = era;
      const lodge = lodgeAt(w, LX, LY, me.id);
      addDeer(w, LX + 5, LY, 40);
      spawnHunter(w, me, lodge);
      const food0 = me.food;
      expect(runUntil(w, () => me.food > food0, 30)).toBeGreaterThan(0);
      expect(me.food - food0, `age ${era}`).toBe(pay);
    }
  });

  it('a hunter leaves a deer it cannot walk to (water between) for one it can reach', () => {
    const { w, me } = woodsWorld();
    const lodge = lodgeAt(w, LX, LY, me.id);
    // a river between the lodge and the nearer deer, three tiles wide, the whole height of the country
    for (let y = BOX.y0; y <= BOX.y1; y++) {
      for (let x = LX + 3; x <= LX + 5; x++) {
        const t = w.tiles[y][x];
        t.terrain = 'water';
        t.elevation = 0;
      }
    }
    const across = addDeer(w, LX + 7, LY, 40); // 7 tiles out, beyond the river
    const reachable = addDeer(w, LX - 9, LY + 3, 40); // 9.5 tiles out, on the lodge's own bank
    spawnHunter(w, me, lodge);
    const food0 = me.food;
    expect(runUntil(w, () => me.food > food0, 30)).toBeGreaterThan(0);
    expect(alive(w, reachable)).toBe(false);
    expect(alive(w, across)).toBe(true);
  });

  it('a deer killed or removed while the hunter walks ends the trip with no payout and the hunter picks a new deer or goes idle', () => {
    // 1. killed (by anything), with a second deer in range: the hunter moves on to it and pays once, for that one
    {
      const { w, me } = woodsWorld();
      const lodge = lodgeAt(w, LX, LY, me.id);
      const first = addDeer(w, LX + 8, LY, 40);
      const second = addDeer(w, LX, LY + 10, 40);
      const h = spawnHunter(w, me, lodge);
      const food0 = me.food;
      run(w, 1.0);
      expect(h.state).toBe('move');
      expect(h.huntTargetId).toBe(first.id);
      first.hp = 0; // killed while the hunter walks
      run(w, 0.3);
      expect(me.food).toBe(food0); // no payout
      expect(h.carryAmount).toBe(0);
      expect(h.state).toBe('move');
      expect(h.huntTargetId).toBe(second.id); // it picked the other one
      expect(runUntil(w, () => me.food > food0, 30)).toBeGreaterThan(0);
      expect(me.food - food0).toBe(huntFoodFor(1)); // paid once, for the second deer
      expect(alive(w, second)).toBe(false);
      run(w, 2);
      expect(me.food - food0).toBe(huntFoodFor(1));
    }
    // 2. removed from the world (as a retired unit is), and no other deer: it goes home empty and idles
    {
      const { w, me } = woodsWorld();
      const lodge = lodgeAt(w, LX, LY, me.id);
      const only = addDeer(w, LX + 9, LY, 40);
      const h = spawnHunter(w, me, lodge);
      const food0 = me.food;
      run(w, 1.0);
      expect(h.state).toBe('move');
      w.units.splice(w.units.indexOf(only), 1);
      run(w, 0.3);
      expect(h.carryAmount).toBe(0);
      expect(h.huntTargetId).toBeUndefined();
      expect(['return', 'idle']).toContain(h.state);
      run(w, 12);
      expect(me.food).toBe(food0); // never paid
      expect(h.state).toBe('idle');
      expect(Math.hypot(h.x - (LX + 0.5), h.y - (LY + 0.5))).toBeLessThan(0.6);
      expect(h.huntClock).toBeUndefined();
      expectFinite(h);
    }
    // 3. taken by someone else while the hunter works over it: no payout either
    {
      const { w, me } = woodsWorld();
      const lodge = lodgeAt(w, LX, LY, me.id);
      const deer = addDeer(w, LX + 4, LY, 40);
      const h = spawnHunter(w, me, lodge);
      const food0 = me.food;
      expect(runUntil(w, () => h.state === 'work', 10)).toBeGreaterThan(0);
      deer.hp = 0;
      run(w, HUNT_WORK_S + 0.5);
      expect(h.carryAmount).toBe(0);
      expect(me.food).toBe(food0);
      run(w, 10);
      expect(me.food).toBe(food0);
      expect(h.state).toBe('idle');
    }
  });

  it('a deer that cannot be reached ends the trip with no payout: the hunter gives up as soon as it is blocked, and in any case within the 25 s limit', () => {
    expect(HUNT_TRIP_LIMIT_S).toBe(25);
    // Water closes round the deer once the hunter is under way: it is blocked at the shore and cannot get there.
    const { w, me } = woodsWorld();
    const lodge = lodgeAt(w, LX, LY, me.id);
    const deer = addDeer(w, LX + 8, LY, 100);
    const h = spawnHunter(w, me, lodge);
    const food0 = me.food;
    run(w, 1.0);
    expect(h.state).toBe('move');
    expect(h.huntTargetId).toBe(deer.id);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const t = w.tiles[LY + dy][LX + 8 + dx];
        t.terrain = 'water';
        t.elevation = 0;
      }
    }
    let tripEnd = -1;
    run(w, 40, (t) => {
      if (tripEnd < 0 && h.huntTargetId === undefined) tripEnd = t + 1.0;
      expectFinite(h);
    });
    expect(tripEnd).toBeGreaterThan(0);
    expect(tripEnd).toBeLessThanOrEqual(HUNT_TRIP_LIMIT_S + 1.5);
    expect(me.food).toBe(food0); // no payout, ever
    expect(alive(w, deer)).toBe(true);
    expect(h.carryAmount).toBe(0);
    expect(h.state).toBe('idle'); // home again and not stuck out there
    expect(Math.hypot(h.x - (LX + 0.5), h.y - (LY + 0.5))).toBeLessThan(0.6);
  });

  it('a trip is dropped at 25 s: the clock decides, with the meat in hand or not', () => {
    // out on the way to a deer
    {
      const { w, me } = woodsWorld();
      const lodge = lodgeAt(w, LX, LY, me.id);
      const deer = addDeer(w, LX + 11, LY, 100);
      const h = spawnHunter(w, me, lodge);
      const food0 = me.food;
      run(w, 0.5);
      expect(h.state).toBe('move');
      h.huntClock = HUNT_TRIP_LIMIT_S - 0.3;
      run(w, 0.2);
      expect(h.state).toBe('move'); // still inside the limit
      run(w, 0.3);
      expect(h.huntTargetId).toBeUndefined(); // dropped
      expect(h.state).toBe('return');
      expect(me.food).toBe(food0);
      expect(alive(w, deer)).toBe(true);
    }
    // on the way home with the meat: the meat is dropped, not paid
    {
      const { w, me } = woodsWorld();
      const lodge = lodgeAt(w, LX, LY, me.id);
      const h = spawnHunter(w, me, lodge, {
        state: 'return',
        carryType: 'food',
        carryAmount: huntFoodFor(1),
        x: LX + 9.5,
        y: LY + 0.5,
        huntClock: HUNT_TRIP_LIMIT_S - 0.2,
      });
      const food0 = me.food;
      run(w, 0.5);
      expect(h.carryAmount).toBe(0);
      expect(h.carryType).toBe('none');
      expect(me.food).toBe(food0);
      expect(me.gameTakenFood ?? 0).toBe(0);
      run(w, 12);
      expect(me.food).toBe(food0); // and it never pays later for what it dropped
      expect(h.state).toBe('idle');
      expectFinite(h);
    }
  });

  it('a lodge bulldozed mid-trip drops the carried meat and the hunter ends cleanly', () => {
    const { w, me } = woodsWorld(true);
    const rival = w.civs.find((c) => c.id !== me.id)!;
    for (const how of ['bulldozed', 'captured', 'half rebuilt'] as const) {
      const lodge = lodgeAt(w, LX, LY, me.id);
      w.units.length = 0;
      addDeer(w, LX + 7, LY, 40);
      const h = spawnHunter(w, me, lodge);
      const food0 = me.food;
      expect(runUntil(w, () => h.carryAmount > 0, 20), how).toBeGreaterThan(0); // out and back with the meat in hand
      if (how === 'bulldozed') lodge.structure = 'none';
      else if (how === 'captured') lodge.ownerCivId = rival.id;
      else lodge.buildProgress = 40;
      run(w, 0.2);
      expect(h.carryAmount, how).toBe(0);
      expect(h.carryType, how).toBe('none');
      expect(me.food, how).toBe(food0); // no payout
      expect(me.gameTakenFood ?? 0, how).toBe(0);
      expect(h.huntTargetId, how).toBeUndefined();
      expect(h.role, how).not.toBe('hunter'); // it has no lodge: it is one of the villagers now
      run(w, 8, () => expectFinite(h));
      expect(me.food, how).toBe(food0);
      expect(alive(w, h), how).toBe(true);
      // put the lodge back for the next round
      lodge.structure = 'hunting_lodge';
      lodge.ownerCivId = me.id;
      lodge.buildProgress = 100;
    }
  });

  it('a rival hunter actively hunts deer for its own civ and credits gameTakenFood', () => {
    const { w, me } = woodsWorld(true);
    const rival = w.civs.find((c) => c.id !== me.id)!;
    const lodge = lodgeAt(w, LX, LY, rival.id);
    const deer = addDeer(w, LX + 5, LY, 40);
    const h = spawnHunter(w, rival, lodge);
    const food0 = rival.food;
    run(w, 25);
    expect(h.role).toBe('hunter');
    expect(alive(w, deer)).toBe(false);
    expect(rival.food).toBeGreaterThan(food0);
    expect(rival.gameTakenFood ?? 0).toBeGreaterThan(0);
    expect(me.gameTakenFood ?? 0).toBe(0);
  });

  it('a hunter with no deer in range idles at the lodge', () => {
    const { w, me } = woodsWorld();
    const lodge = lodgeAt(w, LX, LY, me.id);
    addDeer(w, LX + 14, LY, 100); // beyond HUNT_RANGE (12)
    addDeer(w, LX, LY - 13, 100);
    const h = spawnHunter(w, me, lodge);
    const food0 = me.food;
    run(w, 20, () => {
      expect(h.state).toBe('idle');
      expect([h.x, h.y]).toEqual([LX + 0.5, LY + 0.5]);
    });
    expect(me.food).toBe(food0);
    expect(h.huntTargetId).toBeUndefined();
    expect(HUNT_RANGE).toBe(12);
    // and when a deer walks into range, it goes
    const near = addDeer(w, LX - 6, LY, 100);
    expect(runUntil(w, () => h.state !== 'idle', 8)).toBeGreaterThan(0);
    expect(h.huntTargetId).toBe(near.id);
  });

  it('a hunter whose country is empty looks again every few seconds, not every frame', () => {
    const { w, me } = woodsWorld();
    const lodge = lodgeAt(w, LX, LY, me.id);
    const h = spawnHunter(w, me, lodge);
    run(w, 0.2);
    expect(h.state).toBe('idle');
    expect(h.stateTimer).toBeGreaterThan(3); // it looked, found nothing, and waits to look again
  });
});

describe('a hunter is a worker of the civ', () => {
  it('a hunter is not a combat unit, a vehicle or a municipal vehicle, and is drawn with the existing hunter model in every age', () => {
    expect(isCombatUnitRole('hunter')).toBe(false);
    expect(isMunicipalVehicleRole('hunter')).toBe(false);
    for (const style of [1, 2, 3, 4, 5] as const) {
      expect(resolveUnitArchForStyle('hunter', style), `look ${style}`).toBe('hunter');
    }
    // not a raider look either
    expect(resolveUnitArchForStyle('hunter', 3, true)).toBe('hunter');
  });

  it('counts as an agent for the civ roster, and a raid that kills it is followed by a respawn', () => {
    const { w, me } = woodsWorld();
    const lodge = lodgeAt(w, LX, LY, me.id);
    const h = spawnHunter(w, me, lodge);
    // the people count of the civ includes it (vehicles, wildlife and the avatar are not counted)
    me.residents = 0;
    w.recalculatePopulation();
    expect(me.residents).toBe(1);
    addDeer(w, LX + 30, LY, 100);
    me.residents = 0;
    w.recalculatePopulation();
    expect(me.residents).toBe(1);
    // a raid cuts it down: the sweep takes it off the list...
    h.hp = 0;
    stepUnitsRealtime(w, DT);
    expect(hunters(w).length).toBe(0);
    // ...and the spawner makes the lodge a new one
    tickWorld(w, me, 14);
    const again = hunters(w);
    expect(again.length).toBe(1);
    expect([again[0].homeX, again[0].homeY]).toEqual([LX, LY]);
  }, 60000);
});

describe('what a lodge is worth', () => {
  /** What one finished level-1 farm adds to the civ's food per tick in this world and age. */
  function farmFoodPerTick(era: 1 | 2 | 3): number {
    const { w, me } = woodsWorld();
    me.era = era;
    const before = computeEconomyBreakdown(w, me).foodPerTick;
    const farm = w.tiles[LY][LX + 20];
    farm.structure = 'farm';
    farm.ownerCivId = me.id;
    farm.buildProgress = 100;
    farm.level = 1;
    invalidateRealtimeStructureCensus(w);
    return computeEconomyBreakdown(w, me).foodPerTick - before;
  }

  /**
   * Food a tick one hunter earns for the player over 400 ticks from a lodge in this age. `open` is how many bare
   * habitat tiles the lodge's radius-10 country keeps, each at least 5 tiles from the lodge and the nearest ones first
   * (everything else in the radius is built over); null leaves the whole woodland alone.
   */
  function lodgeRate(era: 1 | 2 | 3, open: number | null): { perTick: number; cap: number; landed: number } {
    const { w, me } = woodsWorld();
    me.era = era;
    const lodge = lodgeAt(w, LX, LY, me.id);
    if (open !== null) {
      const disc: Array<{ dx: number; dy: number; d: number }> = [];
      for (let dy = -HABITAT_RADIUS; dy <= HABITAT_RADIUS; dy++) {
        for (let dx = -HABITAT_RADIUS; dx <= HABITAT_RADIUS; dx++) {
          if ((dx === 0 && dy === 0) || dx * dx + dy * dy > HABITAT_RADIUS * HABITAT_RADIUS) continue;
          disc.push({ dx, dy, d: Math.hypot(dx, dy) });
        }
      }
      disc.sort((a, b) => a.d - b.d || a.dy - b.dy || a.dx - b.dx);
      let left = open;
      for (const { dx, dy, d } of disc) {
        if (left > 0 && d >= HERD_MIN_FROM_LODGE) {
          left--;
          continue;
        }
        const t = w.tiles[LY + dy][LX + dx];
        t.structure = 'house';
        t.terrain = 'grass';
        t.ownerCivId = me.id;
      }
      expect(left).toBe(0);
    }
    invalidateRealtimeStructureCensus(w);
    const habitat = habitatCount(w, LX, LY);
    if (open !== null) expect(habitat).toBe(open);
    spawnHunter(w, me, lodge);
    const food0 = me.food;
    let landed = 0;
    for (let tick = 0; tick < 400; tick++) {
      w.totalTicks++;
      stepHerds(w, me, [lodge]); // the herd grows on the macro tick
      for (let k = 0; k < 6; k++) stepUnitsRealtime(w, 1.35 / 6); // one tick is 1.35 s at 1x
      landed += me.gameTakenFood ?? 0;
      foldFoodRates(me);
    }
    return { perTick: (me.food - food0) / 400, cap: herdCap(habitat), landed: landed };
  }

  it('hunting rate: a lodge in good country earns between 25% and 75% of a level-1 farm\'s food per tick over 400 ticks, in Ages I, II and III', () => {
    for (const era of [1, 2, 3] as const) {
      const farm = farmFoodPerTick(era);
      expect(farm, `Age ${era}`).toBeGreaterThan(2.5); // 1 x (2.6 + 0.5 x eraWeight) food a tick: the farm is the yardstick
      const { perTick, cap, landed } = lodgeRate(era, null);
      expect(cap).toBe(HERD_MAX);
      expect(perTick, `Age ${era}: ${perTick} of farm ${farm}`).toBeGreaterThanOrEqual(0.25 * farm);
      expect(perTick, `Age ${era}: ${perTick} of farm ${farm}`).toBeLessThanOrEqual(0.75 * farm);
      expect(landed, `Age ${era}`).toBeCloseTo(perTick * 400, 6); // every bit of it was counted as game
    }
  }, 120000);

  it('a lodge earns by its country: built over it earns nothing, poor country (room for 1 deer) under 15% of a farm, and 3 deer of room falls strictly between that and good country', () => {
    const farm = farmFoodPerTick(1);
    const none = lodgeRate(1, 0); // the whole radius built over: no habitat, no herd
    const poor = lodgeRate(1, 50); // 50 bare tiles: room for 1 deer
    const middling = lodgeRate(1, 130); // 130 bare tiles: room for 3 deer
    const good = lodgeRate(1, null); // all woodland: room for 5
    expect([none.cap, poor.cap, middling.cap, good.cap]).toEqual([0, 1, 3, 5]);
    expect(none.perTick).toBe(0);
    expect(poor.perTick, `cap 1: ${poor.perTick} of farm ${farm}`).toBeGreaterThan(0); // it does hunt what it has
    expect(poor.perTick, `cap 1: ${poor.perTick} of farm ${farm}`).toBeLessThan(0.15 * farm);
    expect(middling.perTick, `cap 3: ${middling.perTick}`).toBeGreaterThan(poor.perTick);
    expect(middling.perTick, `cap 3: ${middling.perTick}`).toBeLessThan(good.perTick);
    expect(good.perTick, `cap 5: ${good.perTick} of farm ${farm}`).toBeGreaterThanOrEqual(0.25 * farm);
  }, 120000);
});

describe('the hunter in a saved game', () => {
  it('save round trip keeps a hunter carrying meat and its deer', () => {
    const { w, me } = woodsWorld();
    const lodgeA = lodgeAt(w, LX, LY, me.id);
    const lodgeB = lodgeAt(w, RX, RY, me.id);
    const deer = addDeer(w, LX + 7, LY, 100);
    const walking = spawnHunter(w, me, lodgeA, {
      state: 'move',
      x: LX + 3.5,
      y: LY + 0.5,
      tx: deer.x,
      ty: deer.y,
      huntTargetId: deer.id,
      huntClock: 3.5,
    });
    const carrying = spawnHunter(w, me, lodgeB, {
      state: 'return',
      x: RX + 4.5,
      y: RY + 0.5,
      tx: RX + 0.5,
      ty: RY + 0.5,
      carryType: 'food',
      carryAmount: huntFoodFor(1),
      huntClock: 6,
    });
    const loaded = WorldState.deserialize(w.serialize());
    const me2 = loaded.getChosenCiv();
    const walking2 = loaded.units.find((u) => u.id === walking.id)!;
    const carrying2 = loaded.units.find((u) => u.id === carrying.id)!;
    const deer2 = loaded.units.find((u) => u.id === deer.id)!;
    expect(walking2.role).toBe('hunter');
    expect(walking2.huntTargetId).toBe(deer.id);
    expect(walking2.huntClock).toBe(3.5);
    expect(deer2.role).toBe('wildlife');
    expect(carrying2.role).toBe('hunter');
    expect(carrying2.carryType).toBe('food');
    expect(carrying2.carryAmount).toBe(huntFoodFor(1));
    expect(carrying2.state).toBe('return');
    expect([carrying2.homeX, carrying2.homeY]).toEqual([RX, RY]);
    // Both carry on after the load and pay once each.
    const food0 = me2.food;
    expect(
      runUntil(loaded, () => me2.food - food0 >= 2 * huntFoodFor(1), 30)
    ).toBeGreaterThan(0);
    expect(me2.food - food0).toBe(2 * huntFoodFor(1));
    expect(loaded.units.some((u) => u.id === deer.id && u.hp > 0)).toBe(false);
    run(loaded, 2);
    expect(me2.food - food0).toBe(2 * huntFoodFor(1));
    // the rolling rates are not saved (a loaded game starts them at 0 and builds them as food lands)
    const saved = JSON.parse(w.serialize()) as { civs: Array<Record<string, unknown>> };
    for (const c of saved.civs) expect(Object.keys(c)).not.toContain('huntingRate');
  }, 60000);
});
