/**
 * Sea invasions by computer civs (src/sim/aiNaval.ts, driven from src/sim/aiRivalry.ts).
 *
 * Same controlled arena as aiRivalry.test.ts: a flat 256x256 grass map on a bare WorldState, a town hall per civ and
 * hand-placed troops. A strait (x 100..130) splits the map; civ 3 (AI) lives east of it with a dock on the shore,
 * civs 1 (the player) and 2 live west of it. Each "tick" is the rivalry step plus 1.35 s of real-time simulation.
 */
import { describe, expect, it } from 'vitest';
import {
  AI_NAVAL_CFG,
  cloneAiNavalVoyage,
  findSeaRoute,
  getAiNavalInfo,
  isSeaSearchPending,
  planSeaInvasion,
} from '../sim/aiNaval.ts';
import {
  AI_RIVALRY_CFG,
  cloneAiRivalryState,
  declareAiWar,
  ensureAiRivalryState,
  makeAiPeace,
  stepAiRivalryForCiv,
} from '../sim/aiRivalry.ts';
import { createDefaultBudget } from '../sim/constants.ts';
import { createDefaultCrisisSettings } from '../sim/crisisSettings.ts';
import { WorldState } from '../sim/engine.ts';
import { isNavigableWater } from '../sim/maritime.ts';
import { AiNavalPhase, Civilization, MAP_SIZE, Tile, UnitAgent, UnitRole } from '../types.ts';

function makeTile(x: number, y: number): Tile {
  return {
    x,
    y,
    terrain: 'grass',
    elevation: 1,
    moisture: 0.5,
    fertility: 0.5,
    resourceNode: 'none',
    resourceAmount: 0,
    ownerCivId: null,
    zone: 'none',
    zoneDensity: 1,
    structure: 'none',
    structureEra: 1,
    level: 1,
    hp: 0,
    maxHp: 0,
    buildProgress: 100,
    blessedTimer: 0,
    plagueTimer: 0,
    onFire: 0,
    lavaAge: 0,
    variant: 0,
  };
}

function makeCiv(id: number, x: number, y: number): Civilization {
  return {
    id,
    name: ['', 'Solaris', 'Azurea', 'Sylvan'][id] ?? `Civ${id}`,
    color: '#f59e0b',
    accentColor: '#fef08a',
    era: 2,
    isAlive: true,
    capital: { x, y },
    cities: [{ x, y }],
    food: 200,
    wood: 200,
    stone: 200,
    gold: 200,
    knowledge: 300,
    educationLevel: 50,
    health: 80,
    residents: 400,
    population: 400,
    housingCap: 600,
    doctrine: 'balanced',
    autoBuild: true,
    rallyPoint: null,
    avatarUnitId: null,
    wonderBuilt: false,
    taxRate: 9,
    ordinances: { transit_subsidy: false, clean_air: false, night_markets: false, free_clinics: false, zero_waste: false,
 congestion_pricing: false,
 green_roof_mandate: false,
 nightlife_24h: false,
 historic_zone: false, seismic_code: false, },
    budget: createDefaultBudget(),
    relations: {},
  };
}

const STRAIT = { x0: 100, x1: 130 };
const DOCK = { x: 131, y: 128 };
const PLAYER_HALL = { x: 80, y: 128 };
const AI2_HALL = { x: 80, y: 40 };
const AI3_HALL = { x: 150, y: 128 };

interface Arena {
  w: WorldState;
  civ: (id: number) => Civilization;
}

/** Strait world: civs 1 (player) and 2 west of the water, civ 3 east of it with a finished dock and 2000 Gold. */
function makeStraitArena(opts: { dock?: boolean } = {}): Arena {
  const w = new WorldState('living_pantheon', 7, true);
  const tiles: Tile[][] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < MAP_SIZE; x++) row.push(makeTile(x, y));
    tiles.push(row);
  }
  w.tiles = tiles;
  w.units = [];
  w.chosenCivId = 1;
  w.totalTicks = 100;
  const halls: Record<number, { x: number; y: number }> = { 1: PLAYER_HALL, 2: AI2_HALL, 3: AI3_HALL };
  w.civs = [1, 2, 3].map((id) => makeCiv(id, halls[id].x, halls[id].y));
  for (const c of w.civs) {
    for (const o of w.civs) if (o.id !== c.id) c.relations[o.id] = 'neutral';
    const h = halls[c.id];
    for (let dy = -8; dy <= 8; dy++) {
      for (let dx = -8; dx <= 8; dx++) {
        const t = tiles[h.y + dy]?.[h.x + dx];
        if (t && Math.hypot(dx, dy) <= 8) t.ownerCivId = c.id;
      }
    }
    const hall = tiles[h.y][h.x];
    hall.structure = 'town_hall';
    hall.hp = 1500;
    hall.maxHp = 1500;
    hall.structureEra = 2;
  }
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = STRAIT.x0; x <= STRAIT.x1; x++) {
      tiles[y][x].elevation = 0;
      tiles[y][x].terrain = 'water';
    }
  }
  if (opts.dock !== false) {
    const d = tiles[DOCK.y][DOCK.x];
    d.structure = 'dock';
    d.ownerCivId = 3;
    d.hp = 400;
    d.maxHp = 400;
  }
  w.getCiv(3)!.gold = 2000;
  return { w, civ: (id) => w.getCiv(id)! };
}

function addTroops(w: WorldState, civId: number, n: number, at: { x: number; y: number }, role: UnitRole = 'soldier'): UnitAgent[] {
  const out: UnitAgent[] = [];
  for (let i = 0; i < n; i++) {
    const x = at.x + 0.5 + (i % 4) - 1.5;
    const y = at.y + 0.5 + Math.floor(i / 4) - 1;
    out.push(
      w.spawnUnit({
        role,
        civId,
        x,
        y,
        tx: x,
        ty: y,
        state: 'idle',
        homeX: at.x,
        homeY: at.y,
        carryType: 'none',
        carryAmount: 0,
        hp: role === 'warship' ? 260 : 155,
        maxHp: role === 'warship' ? 260 : 155,
        attack: 26,
        cooldown: 0,
        era: 2,
        animPhase: 0,
        stateTimer: 0.2,
      })
    );
  }
  return out;
}

function tick(w: WorldState, realtime = true): void {
  w.totalTicks++;
  for (const c of w.civs) stepAiRivalryForCiv(w, c);
  if (realtime) w.stepRealtime(1.35);
}

function forceRng(w: WorldState, value: number): void {
  (w as unknown as { rng: () => number }).rng = () => value;
}

const phaseOf = (w: WorldState): AiNavalPhase | null => getAiNavalInfo(w, 3)?.phase ?? null;

/** Tick until civ 3's voyage reaches `phase` (or `max` ticks pass); returns whether it did. */
function tickUntilPhase(w: WorldState, phase: AiNavalPhase, max: number): boolean {
  for (let i = 0; i < max; i++) {
    tick(w);
    if (phaseOf(w) === phase) return true;
  }
  return false;
}

function onWater(w: WorldState, u: UnitAgent): boolean {
  return isNavigableWater(w.tiles[Math.floor(u.y)]?.[Math.floor(u.x)]);
}

/** No living land unit of `civId` is aboard a ship or standing on water. */
function expectNobodyAdrift(w: WorldState, civId: number): void {
  for (const u of w.units) {
    if (u.hp <= 0 || u.civId !== civId || u.role === 'warship') continue;
    expect(u.embarkedOn).toBeUndefined();
    expect(onWater(w, u)).toBe(false);
    expect(Number.isFinite(u.x) && Number.isFinite(u.y)).toBe(true);
  }
}

/** Civ 3 at war with the player, 10 soldiers at home and one warship at the dock. */
function invasionSetup(): Arena & { army: UnitAgent[]; navy: UnitAgent[] } {
  const a = makeStraitArena();
  const army = addTroops(a.w, 3, 10, AI3_HALL);
  const navy = addTroops(a.w, 3, 1, { x: DOCK.x - 2, y: DOCK.y }, 'warship');
  declareAiWar(a.w, a.civ(3), a.civ(1), 'an old rivalry');
  return { ...a, army, navy };
}

describe('AI naval: sea routes', () => {
  it('finds a route from a dock across the strait to a free landing near the enemy town', () => {
    const { w, civ } = makeStraitArena();
    addTroops(w, 3, 6, AI3_HALL);
    const route = findSeaRoute(w, civ(3), civ(1))!;
    expect(route).not.toBeNull();
    expect(route.port).toEqual(DOCK);
    expect(isNavigableWater(w.tiles[route.homeWater.y][route.homeWater.x])).toBe(true);
    expect(isNavigableWater(w.tiles[route.landingWater.y][route.landingWater.x])).toBe(true);
    const landing = w.tiles[route.landing.y][route.landing.x];
    expect(landing.elevation).toBeGreaterThan(0);
    expect(landing.structure).toBe('none');
    expect(route.landing.x).toBeLessThan(STRAIT.x0); // on the enemy's side
    expect(Math.hypot(route.landing.x - PLAYER_HALL.x, route.landing.y - PLAYER_HALL.y)).toBeLessThanOrEqual(
      AI_NAVAL_CFG.maxLandingRouteDist
    );
    expect(route.target).toEqual(PLAYER_HALL);
    expect(route.seaTiles).toBeGreaterThan(20);
    expect(route.chronicleNote).toBe('launching a fleet across the strait');
  });

  it('needs a port, Gold and strength; a land neighbour is no sea target', () => {
    const noDock = makeStraitArena({ dock: false });
    addTroops(noDock.w, 3, 6, AI3_HALL);
    expect(findSeaRoute(noDock.w, noDock.civ(3), noDock.civ(1))).toBeNull();

    const poor = makeStraitArena();
    addTroops(poor.w, 3, 6, AI3_HALL);
    poor.civ(3).gold = AI_NAVAL_CFG.minGoldToDeclare - 1;
    expect(planSeaInvasion(poor.w, poor.civ(3), poor.civ(1), 0)).toBeNull();
    poor.civ(3).gold = AI_NAVAL_CFG.minGoldToDeclare;
    expect(planSeaInvasion(poor.w, poor.civ(3), poor.civ(1), 0)).not.toBeNull();
    expect(planSeaInvasion(poor.w, poor.civ(3), poor.civ(1), 1e6)).toBeNull(); // far too strong to attack

    // Civ 1 and civ 2 share a landmass: civ 2's dock would launch nothing at civ 1.
    const same = makeStraitArena();
    const d = same.w.tiles[128][STRAIT.x0 - 1];
    d.structure = 'dock';
    d.ownerCivId = 2;
    same.civ(2).gold = 2000;
    addTroops(same.w, 2, 6, AI2_HALL);
    expect(findSeaRoute(same.w, same.civ(2), same.civ(1))).toBeNull();
    // ...but it can sail for civ 3 across the water.
    expect(findSeaRoute(same.w, same.civ(2), same.civ(3))).not.toBeNull();
  });

  it('sets out from its own coast when its only dock is on a lake', () => {
    const { w, civ } = makeStraitArena({ dock: false });
    addTroops(w, 3, 6, AI3_HALL);
    for (let y = 150; y <= 156; y++) for (let x = 160; x <= 166; x++) {
      w.tiles[y][x].elevation = 0;
      w.tiles[y][x].terrain = 'water';
    }
    const dock = w.tiles[153][159];
    dock.structure = 'dock';
    dock.ownerCivId = 3;
    for (let y = 118; y <= 138; y++) for (let x = STRAIT.x1 + 1; x <= 142; x++) w.tiles[y][x].ownerCivId = 3;
    const route = findSeaRoute(w, civ(3), civ(1))!;
    expect(route).not.toBeNull();
    expect(route.fromCoast).toBe(true);
    expect(route.port.x).toBe(STRAIT.x1 + 1);
    expect(w.tiles[route.port.y][route.port.x].ownerCivId).toBe(3);
    expect(route.landing.x).toBeLessThan(STRAIT.x0);
    // Without any port at all there is no fleet, coast or not.
    dock.structure = 'none';
    expect(findSeaRoute(w, civ(3), civ(1))).toBeNull();
  });

  it('declares a war by sea when there is no land route, naming the fleet in the chronicle', () => {
    const { w, civ } = makeStraitArena();
    addTroops(w, 3, 8, AI3_HALL);
    forceRng(w, 0);
    for (let i = 0; i < 20 && civ(3).relations[2] !== 'war'; i++) {
      ensureAiRivalryState(civ(3)).tension[2] = 100;
      tick(w, false);
    }
    expect(civ(3).relations[2]).toBe('war');
    expect(civ(2).relations[3]).toBe('war');
    expect(w.chronicle.some((e) => /Sylvan declared war on Azurea, citing .*, and is launching a fleet across the (strait|sea)!/.test(e.text))).toBe(true);
    expect(phaseOf(w)).toBe('muster');
    expect(getAiNavalInfo(w, 3)!.enemyId).toBe(2);
    // Never for the player's civ.
    expect(civ(1).aiRivalry).toBeUndefined();
  });
});

describe('AI naval: voyage', () => {
  it('musters at the dock, sails across, lands and marches on the enemy town', () => {
    const { w, civ, army } = invasionSetup();
    const goldBefore = civ(3).gold;
    expect(tickUntilPhase(w, 'muster', 3)).toBe(true);
    expect(tickUntilPhase(w, 'sailing', 60)).toBe(true);
    const info = getAiNavalInfo(w, 3)!;
    expect(info.aboard).toBeGreaterThanOrEqual(3);
    expect(info.aboard).toBeLessThanOrEqual(10 - 2); // a home guard stays behind
    // One warship at the dock + transports bought with Gold for the rest (income may trickle in meanwhile).
    const transports = Math.max(0, Math.ceil(info.aboard / AI_NAVAL_CFG.troopsPerShip) - 1);
    expect(w.units.filter((u) => u.civId === 3 && u.role === 'warship').length).toBe(1 + transports);
    expect(civ(3).gold).toBeLessThanOrEqual(goldBefore - transports * AI_NAVAL_CFG.transportGoldCost + 100);
    expect(w.chronicle.some((e) => /Sylvan's invasion fleet \(\d+ ships?, \d+ troops\) set sail for Solaris/.test(e.text))).toBe(true);
    // Riders move with their ship and are never on land while aboard.
    const riders = army.filter((u) => u.embarkedOn !== undefined);
    expect(riders.length).toBe(info.aboard);

    expect(tickUntilPhase(w, 'ashore', 40)).toBe(true);
    const warn = w.chronicle.filter((e) => /invasion fleet is nearing your coast/.test(e.text));
    expect(warn.length).toBe(1);
    expect(warn[0].severity).toBe('urgent');
    expect(w.chronicle.some((e) => /Sylvan's army \(\d+ troops\) landed on Solaris's shores/.test(e.text))).toBe(true);
    for (const u of riders) {
      if (u.hp <= 0) continue;
      expect(u.embarkedOn).toBeUndefined();
      expect(u.x).toBeLessThan(STRAIT.x0); // ashore on the far side
    }
    expectNobodyAdrift(w, 3);

    // The land campaign takes over and the landing force assaults the town hall.
    const hall = w.tiles[PLAYER_HALL.y][PLAYER_HALL.x];
    let hit = false;
    for (let i = 0; i < 40 && !hit; i++) {
      tick(w);
      hit = hall.hp < hall.maxHp || hall.ownerCivId !== 1;
    }
    expect(hit).toBe(true);
    expectNobodyAdrift(w, 3);
    // The home guard never left the east bank.
    for (const u of army) if (!riders.includes(u) && u.hp > 0) expect(u.x).toBeGreaterThan(STRAIT.x1);
  });

  it('escorts fight enemy warships on the way', () => {
    const { w } = invasionSetup();
    addTroops(w, 3, 2, { x: DOCK.x - 3, y: DOCK.y + 2 }, 'warship'); // 3 ships: carriers and at least one escort
    expect(tickUntilPhase(w, 'sailing', 60)).toBe(true);
    const info = getAiNavalInfo(w, 3)!;
    const carriers = new Set(w.units.filter((u) => u.embarkedOn !== undefined).map((u) => u.embarkedOn));
    expect(info.shipIds.some((id) => !carriers.has(id))).toBe(true);
    const [defender] = addTroops(w, 1, 1, { x: 116, y: 128 }, 'warship');
    let hit = false;
    for (let i = 0; i < 30 && !hit; i++) {
      tick(w);
      hit = defender.hp < defender.maxHp;
    }
    expect(hit).toBe(true);
  });

  it('turns back on peace mid-voyage and puts everyone ashore at home', () => {
    const { w, civ, army } = invasionSetup();
    expect(tickUntilPhase(w, 'sailing', 60)).toBe(true);
    tick(w);
    makeAiPeace(w, civ(3), civ(1), null);
    let ended = false;
    for (let i = 0; i < AI_NAVAL_CFG.maxVoyageTicks + 10 && !ended; i++) {
      tick(w);
      ended = getAiNavalInfo(w, 3) === null;
    }
    expect(ended).toBe(true);
    expectNobodyAdrift(w, 3);
    for (const u of army) if (u.hp > 0) expect(u.x).toBeGreaterThan(STRAIT.x1); // all back on the home bank
    // Ships are released (no order) and stay afloat.
    for (const s of w.units.filter((u) => u.civId === 3 && u.role === 'warship' && u.hp > 0)) {
      expect(s.orderType).toBeUndefined();
      expect(onWater(w, s)).toBe(true);
    }
    expect(civ(3).aiRivalry!.navalCooldownUntil).toBeGreaterThan(w.totalTicks - 20);
  });

  it('ships a landed expedition home when peace is signed', () => {
    const { w, civ, army } = invasionSetup();
    expect(tickUntilPhase(w, 'ashore', 100)).toBe(true);
    tick(w);
    makeAiPeace(w, civ(3), civ(1), null);
    for (let i = 0; i < AI_NAVAL_CFG.maxVoyageTicks + 10 && getAiNavalInfo(w, 3); i++) tick(w);
    expect(getAiNavalInfo(w, 3)).toBeNull();
    expectNobodyAdrift(w, 3);
    for (const u of army) if (u.hp > 0) expect(u.x).toBeGreaterThan(STRAIT.x1);
    expect(w.chronicle.some((e) => /expedition sailed home/.test(e.text))).toBe(true);
  });

  it('loses the troops aboard when the fleet is sunk, then sails the survivors home', () => {
    const { w, civ, army } = invasionSetup();
    expect(tickUntilPhase(w, 'sailing', 60)).toBe(true);
    const riders = army.filter((u) => u.embarkedOn !== undefined);
    for (const u of w.units) if (u.civId === 3 && u.role === 'warship') u.hp = 0; // a storm takes every ship
    tick(w);
    for (const u of riders) expect(u.hp).toBeLessThanOrEqual(0);
    expect(w.units.some((u) => riders.includes(u))).toBe(false); // removed as dead
    expect(w.chronicle.some((e) => /Sylvan's invasion fleet was sunk on its way to Solaris/.test(e.text))).toBe(true);
    for (let i = 0; i < 3; i++) tick(w);
    expect(getAiNavalInfo(w, 3)).toBeNull();
    expectNobodyAdrift(w, 3);
    // Still at war; no new fleet until the cooldown is over.
    expect(civ(3).relations[1]).toBe('war');
    expect(civ(3).aiRivalry!.navalCooldownUntil).toBeGreaterThan(w.totalTicks);
  });

  it('cancels the muster cleanly when the dock is destroyed', () => {
    const { w, army } = invasionSetup();
    tick(w);
    tick(w);
    expect(phaseOf(w)).toBe('muster');
    expect(army.some((u) => u.orderType === 'move')).toBe(true);
    w.tiles[DOCK.y][DOCK.x].structure = 'none'; // razed
    tick(w);
    expect(getAiNavalInfo(w, 3)).toBeNull();
    expect(army.every((u) => u.orderType === undefined)).toBe(true);
    for (let i = 0; i < 30; i++) tick(w);
    expect(getAiNavalInfo(w, 3)).toBeNull(); // no port, no new voyage
    expectNobodyAdrift(w, 3);
  });

  it('a fallen civ puts its riders ashore and drops the voyage', () => {
    const { w, civ } = invasionSetup();
    expect(tickUntilPhase(w, 'sailing', 60)).toBe(true);
    civ(3).isAlive = false;
    // civAi stops stepping a fallen civ, so another civ's step must clean up after it.
    w.totalTicks++;
    stepAiRivalryForCiv(w, civ(2));
    expect(civ(3).aiRivalry!.naval).toBeUndefined();
    expectNobodyAdrift(w, 3);
    w.stepRealtime(1.35);
    expectNobodyAdrift(w, 3);
  });

  it('drops the voyage when the player takes the civ over', () => {
    const { w, civ } = invasionSetup();
    expect(tickUntilPhase(w, 'sailing', 60)).toBe(true);
    w.chosenCivId = 3;
    tick(w);
    expect(civ(3).aiRivalry!.naval).toBeUndefined();
    expectNobodyAdrift(w, 3);
  });
});

describe('AI naval: cached, time-sliced route search', () => {
  it('spreads a search over several calls, then answers from the cache', () => {
    const { w, civ } = makeStraitArena();
    addTroops(w, 3, 6, AI3_HALL);
    // The arena search needs 3 distance fields; the AI path builds `fieldsPerSlice` (2) per call.
    expect(AI_NAVAL_CFG.fieldsPerSlice).toBeLessThan(3);
    expect(planSeaInvasion(w, civ(3), civ(1), 0, true)).toBeNull();
    expect(isSeaSearchPending(w, civ(3), civ(1))).toBe(true);
    const route = planSeaInvasion(w, civ(3), civ(1), 0, true)!;
    expect(route).not.toBeNull();
    expect(isSeaSearchPending(w, civ(3), civ(1))).toBe(false);
    // Same answer as the one-shot search, and repeated calls reuse it.
    expect(route).toEqual(findSeaRoute(w, civ(3), civ(1)));
    expect(planSeaInvasion(w, civ(3), civ(1), 0, true)).toBe(route);
    // The unsliced call (tests, tools) is unchanged: the whole search at once.
    expect(planSeaInvasion(w, civ(3), civ(1), 0)).toEqual(route);
    // A cached answer expires after `routeCacheTicks`.
    w.totalTicks += AI_NAVAL_CFG.routeCacheTicks;
    expect(planSeaInvasion(w, civ(3), civ(1), 0, true)).toBeNull();
    expect(isSeaSearchPending(w, civ(3), civ(1))).toBe(true);
  });

  it('drops a cached route when the dock is lost, the landing is built over or the target town changes', () => {
    const make = () => {
      const a = makeStraitArena();
      addTroops(a.w, 3, 6, AI3_HALL);
      planSeaInvasion(a.w, a.civ(3), a.civ(1), 0, true);
      const route = planSeaInvasion(a.w, a.civ(3), a.civ(1), 0, true)!;
      expect(route).not.toBeNull();
      return { ...a, route };
    };
    const lostDock = make();
    lostDock.w.tiles[DOCK.y][DOCK.x].structure = 'none';
    expect(planSeaInvasion(lostDock.w, lostDock.civ(3), lostDock.civ(1), 0, true)).toBeNull(); // no stale route
    expect(isSeaSearchPending(lostDock.w, lostDock.civ(3), lostDock.civ(1))).toBe(false); // no port, so no search

    const built = make();
    built.w.tiles[built.route.landing.y][built.route.landing.x].structure = 'house';
    const again = planSeaInvasion(built.w, built.civ(3), built.civ(1), 0, true);
    expect(again === null || again.landing.x !== built.route.landing.x || again.landing.y !== built.route.landing.y).toBe(true);

    const moved = make();
    moved.civ(1).cities = [{ x: PLAYER_HALL.x, y: PLAYER_HALL.y + 6 }]; // the target's towns changed
    expect(planSeaInvasion(moved.w, moved.civ(3), moved.civ(1), 0, true)).toBeNull();
    expect(isSeaSearchPending(moved.w, moved.civ(3), moved.civ(1))).toBe(true);
  });

  it('keeps the "AI wars on you" crisis switch: no sea war on the player when it is off', () => {
    const run = (aiWars: boolean): { war: boolean; voyage: boolean } => {
      const { w, civ } = makeStraitArena();
      w.totalTicks = AI_RIVALRY_CFG.newGamePlayerGraceTick + 1;
      w.crisisSettings = { ...createDefaultCrisisSettings(), aiWars };
      addTroops(w, 3, 8, AI3_HALL);
      forceRng(w, 0);
      for (let i = 0; i < 30 && civ(3).relations[1] !== 'war'; i++) {
        ensureAiRivalryState(civ(3)).tension[1] = 100;
        tick(w, false);
      }
      return { war: civ(3).relations[1] === 'war', voyage: getAiNavalInfo(w, 3) !== null };
    };
    expect(run(true)).toEqual({ war: true, voyage: true }); // control: the war happens by sea
    expect(run(false)).toEqual({ war: false, voyage: false });
  });
});

describe('AI naval: a landing force worth the name', () => {
  it('never sails short-handed: too few troops and no Gold for marines means no voyage', () => {
    const { w, civ } = makeStraitArena();
    civ(3).gold = 900; // can pay a transport or two, but not marines (they keep a Gold reserve)
    addTroops(w, 3, 5, AI3_HALL);
    declareAiWar(w, civ(3), civ(1), 'an old rivalry');
    let sailed = false;
    for (let i = 0; i < AI_NAVAL_CFG.musterTimeoutTicks + 20; i++) {
      tick(w);
      if (phaseOf(w) === 'sailing' || w.units.some((u) => u.civId === 3 && u.embarkedOn !== undefined)) sailed = true;
    }
    expect(sailed).toBe(false);
    expect(w.units.filter((u) => u.civId === 3 && u.role === 'soldier').length).toBe(5); // no marines hired
    expectNobodyAdrift(w, 3);
  });

  it('hires marines at the port, buys enough transports and sails with at least the minimum force', () => {
    const { w, civ } = makeStraitArena();
    civ(3).gold = 20000;
    addTroops(w, 3, 5, AI3_HALL);
    const before = w.units.filter((u) => u.civId === 3 && u.role === 'soldier').length;
    declareAiWar(w, civ(3), civ(1), 'an old rivalry');
    expect(tickUntilPhase(w, 'sailing', 70)).toBe(true);
    const info = getAiNavalInfo(w, 3)!;
    const voyage = civ(3).aiRivalry!.naval!;
    expect(voyage.marinesHired).toBeGreaterThan(0);
    expect(w.units.filter((u) => u.civId === 3 && u.role === 'soldier').length).toBe(before + voyage.marinesHired!);
    expect(info.aboard).toBeGreaterThanOrEqual(AI_NAVAL_CFG.minLandingForce);
    expect(info.aboard).toBeGreaterThan(5); // more than the old handful
    // Enough ships for everybody: carriers hold at most troopsPerShip each.
    const perShip = new Map<number, number>();
    for (const u of w.units) if (u.embarkedOn !== undefined) perShip.set(u.embarkedOn, (perShip.get(u.embarkedOn) ?? 0) + 1);
    expect(perShip.size).toBe(Math.ceil(info.aboard / AI_NAVAL_CFG.troopsPerShip));
    for (const n of perShip.values()) expect(n).toBeLessThanOrEqual(AI_NAVAL_CFG.troopsPerShip);
    expect(voyage.boughtShipIds!.length).toBe(perShip.size); // there was no navy: every carrier was bought
    expect(w.chronicle.some((e) => /Sylvan is hiring marines for its invasion of Solaris/.test(e.text))).toBe(true);
  });

  it('waits offshore for every carrier and lands the whole force at once', () => {
    const { w } = invasionSetup();
    addTroops(w, 3, 2, { x: DOCK.x - 3, y: DOCK.y + 2 }, 'warship');
    expect(tickUntilPhase(w, 'sailing', 70)).toBe(true);
    const total = getAiNavalInfo(w, 3)!.aboard;
    expect(total).toBeGreaterThan(AI_NAVAL_CFG.troopsPerShip); // at least two carriers
    let landedAtOnce = false;
    for (let i = 0; i < 80 && !landedAtOnce; i++) {
      tick(w);
      const aboard = getAiNavalInfo(w, 3)?.aboard ?? 0;
      if (aboard !== total && aboard !== 0) throw new Error(`troops straggled ashore: ${aboard} of ${total} still aboard`);
      landedAtOnce = aboard === 0 && getAiNavalInfo(w, 3) !== null;
    }
    expect(landedAtOnce).toBe(true);
    expectNobodyAdrift(w, 3);
  });
});

describe('AI naval: bought transports are scrapped', () => {
  it("removes the transports bought for a voyage once it is over, and keeps the civ's own navy", () => {
    const { w, civ, navy } = invasionSetup();
    expect(tickUntilPhase(w, 'sailing', 70)).toBe(true);
    const bought = civ(3).aiRivalry!.naval!.boughtShipIds!;
    expect(bought.length).toBeGreaterThanOrEqual(1);
    expect(bought).not.toContain(navy[0].id);
    expect(w.units.filter((u) => u.civId === 3 && u.role === 'warship' && u.hp > 0).length).toBe(1 + bought.length);
    makeAiPeace(w, civ(3), civ(1), null);
    for (let i = 0; i < AI_NAVAL_CFG.maxVoyageTicks + 10 && getAiNavalInfo(w, 3); i++) tick(w);
    expect(getAiNavalInfo(w, 3)).toBeNull();
    const ships = w.units.filter((u) => u.civId === 3 && u.role === 'warship' && u.hp > 0);
    expect(ships.map((s) => s.id)).toEqual([navy[0].id]); // only the original ship is left
    expectNobodyAdrift(w, 3);
  });

  it('never scraps a ship with troops aboard: a landed expedition is shipped home first', () => {
    const { w, civ, navy } = invasionSetup();
    expect(tickUntilPhase(w, 'ashore', 100)).toBe(true);
    for (let i = 0; i < 6; i++) tick(w);
    makeAiPeace(w, civ(3), civ(1), null);
    for (let i = 0; i < AI_NAVAL_CFG.maxVoyageTicks + 10 && getAiNavalInfo(w, 3); i++) tick(w);
    expect(getAiNavalInfo(w, 3)).toBeNull();
    expect(w.units.filter((u) => u.civId === 3 && u.role === 'warship' && u.hp > 0).map((s) => s.id)).toEqual([navy[0].id]);
    expectNobodyAdrift(w, 3);
  });

  it('remembers the bought ships through a save, so they are still scrapped after loading', () => {
    const { w, civ } = invasionSetup();
    expect(tickUntilPhase(w, 'sailing', 70)).toBe(true);
    const bought = [...civ(3).aiRivalry!.naval!.boughtShipIds!];
    const snap = JSON.parse(JSON.stringify(w.toSnapshot()));
    const restored = new WorldState('living_pantheon', 7, true);
    restored.restoreFromSnapshot(snap, true);
    expect(restored.getCiv(3)!.aiRivalry!.naval!.boughtShipIds).toEqual(bought);
    expect(restored.getCiv(3)!.aiRivalry!.naval!.marinesHired).toEqual(civ(3).aiRivalry!.naval!.marinesHired);
    makeAiPeace(restored, restored.getCiv(3)!, restored.getCiv(1)!, null);
    for (let i = 0; i < AI_NAVAL_CFG.maxVoyageTicks + 10 && getAiNavalInfo(restored, 3); i++) tick(restored);
    expect(getAiNavalInfo(restored, 3)).toBeNull();
    for (const id of bought) expect(restored.units.some((u) => u.id === id && u.hp > 0)).toBe(false);
    expectNobodyAdrift(restored, 3);
  });

  it('sanitises the new voyage fields and loads old saves that lack them', () => {
    const base = {
      enemyId: 2,
      phase: 'sailing',
      startTick: 1,
      phaseTick: 2,
      port: { x: 131, y: 128 },
      homeWater: { x: 130, y: 128 },
      landing: { x: 99, y: 128 },
      landingWater: { x: 100, y: 128 },
      target: { x: 80, y: 128 },
      seaTiles: 30,
      shipIds: [1],
      troopIds: [2],
      boardedCount: 1,
      warned: false,
    };
    const old = cloneAiNavalVoyage(base)!;
    expect(old.boughtShipIds).toBeUndefined();
    expect(old.marinesHired).toBeUndefined();
    expect(old.stagedTick).toBeUndefined();
    const v = cloneAiNavalVoyage({ ...base, boughtShipIds: [7, 'x', 8.5, 9], marinesHired: 4.7, stagedTick: 55 })!;
    expect(v.boughtShipIds).toEqual([7, 9]);
    expect(v.marinesHired).toBe(4);
    expect(v.stagedTick).toBe(55);
    const junk = cloneAiNavalVoyage({ ...base, boughtShipIds: 'no', marinesHired: -3, stagedTick: NaN })!;
    expect(junk.boughtShipIds).toBeUndefined();
    expect(junk.marinesHired).toBeUndefined();
    expect(junk.stagedTick).toBeUndefined();
  });
});

describe('AI naval: persistence', () => {
  it('round-trips a voyage at sea through a snapshot, riders included, and carries on to the landing', () => {
    const { w, civ } = invasionSetup();
    expect(tickUntilPhase(w, 'sailing', 60)).toBe(true);
    const snap = JSON.parse(JSON.stringify(w.toSnapshot()));
    const saved = snap.civs.find((c: Civilization) => c.id === 3).aiRivalry;
    expect(saved.naval).toEqual(civ(3).aiRivalry!.naval);
    expect(saved.naval.phase).toBe('sailing');

    const restored = new WorldState('living_pantheon', 7, true);
    restored.restoreFromSnapshot(snap, true);
    const r3 = restored.getCiv(3)!;
    expect(r3.aiRivalry!.naval).toEqual(saved.naval);
    expect(r3.aiRivalry!.naval).not.toBe(saved.naval);
    const aboard = restored.units.filter((u) => u.civId === 3 && u.embarkedOn !== undefined);
    expect(aboard.length).toBe(getAiNavalInfo(w, 3)!.aboard);
    expect(tickUntilPhase(restored, 'ashore', 40)).toBe(true);
    expectNobodyAdrift(restored, 3);
  });

  it('loads old saves without naval state and drops a malformed voyage', () => {
    const old = cloneAiRivalryState({ tension: { 2: 10 }, wars: {}, truceUntil: {} })!;
    expect(old.naval).toBeUndefined();
    expect(old.navalCooldownUntil).toBeUndefined();
    const bad = cloneAiRivalryState({
      tension: {},
      wars: {},
      truceUntil: {},
      naval: { enemyId: 2, phase: 'sailing', port: { x: 'a' } },
      navalCooldownUntil: NaN,
    })!;
    expect(bad.naval).toBeUndefined();
    expect(bad.navalCooldownUntil).toBeUndefined();
    const fixed = cloneAiNavalVoyage({
      enemyId: 2,
      phase: 'warping',
      startTick: 'x',
      phaseTick: 5,
      port: { x: 131.7, y: 9999 },
      homeWater: { x: 130, y: 128 },
      landing: { x: 99, y: 128 },
      landingWater: { x: 100, y: 128 },
      target: { x: 80, y: 128 },
      seaTiles: -3,
      shipIds: [4, 'x', 5.5, 6],
      troopIds: null,
      boardedCount: 3,
      warned: 1,
    })!;
    expect(fixed.phase).toBe('returning');
    expect(fixed.startTick).toBe(0);
    expect(fixed.port).toEqual({ x: 131, y: MAP_SIZE - 1 });
    expect(fixed.seaTiles).toBe(0);
    expect(fixed.shipIds).toEqual([4, 6]);
    expect(fixed.troopIds).toEqual([]);
    expect(fixed.warned).toBe(true);

    // A world restored from a save with a stale voyage (ships gone) winds it down without errors.
    const { w, civ } = makeStraitArena();
    addTroops(w, 3, 6, AI3_HALL);
    ensureAiRivalryState(civ(3)).naval = fixed;
    for (let i = 0; i < 3; i++) tick(w);
    expect(civ(3).aiRivalry!.naval).toBeUndefined();
    expectNobodyAdrift(w, 3);
  });
});
