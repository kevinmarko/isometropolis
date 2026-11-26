/**
 * AI growth: faster planning, a wishlist that scales with population, paying wood/stone shortfalls with Gold,
 * population-driven expansion and army caps. Deterministic pieces (config functions, the wishlist in a controlled
 * arena, import payment) plus one coarse whole-world assertion. `new WorldState()` is random per run, so the sim
 * assertions use wide margins.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { yieldToEventLoop } from './support/eventLoop.ts';
import {
  AI_GROWTH_CFG,
  aiMaxAgentsPerCiv,
  aiMaxBlueprints,
  aiScaledTarget,
  aiTownHallCap,
  chooseAiBuild,
  createEmptyCounts,
} from '../sim/civAi.ts';
import type { CitySystemsReport } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import type { Civilization, StructureType } from '../types.ts';

const A0 = 30;
const A1 = 70;

/** A fresh world with a flat, empty arena owned by an AI civ whose only city (a finished town hall) is in the middle. */
function aiArena(): { w: WorldState; civ: Civilization } {
  const w = new WorldState();
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.civs.find((c) => c.id !== w.chosenCivId)!;
  civ.autoBuild = true;
  civ.era = 2;
  civ.population = 20;
  civ.wood = civ.stone = 0;
  civ.gold = 5000;
  civ.capital = { x: 50, y: 50 };
  civ.cities = [{ x: 50, y: 50 }];
  for (let y = A0; y < A1; y++) {
    for (let x = A0; x < A1; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.resourceNode = 'none';
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
    }
  }
  const hall = w.tiles[50][50];
  hall.structure = 'town_hall';
  hall.structureEra = civ.era;
  hall.hp = hall.maxHp = 500;
  return { w, civ };
}

const QUIET_SYS = { waterStageActive: false, wateredPct: 100, avgPollution: 0, poweredPct: 100 } as CitySystemsReport;
/** Kinds whose wish needs a site probe; skipped so the wishlist can be walked on a bare ctx. */
const PROBED: StructureType[] = ['dock', 'mine', 'lighthouse', 'service_plaza'];

/** Keep asking the wishlist (as if every pick were built) and count what it wants, with housing and utilities settled. */
function wishlistAt(pop: number, computer: boolean, era = 4): Record<string, number> {
  const { w, civ } = aiArena();
  civ.population = pop;
  civ.era = era as Civilization['era'];
  civ.housingCap = pop * 10;
  civ.wonderBuilt = true;
  const stat = createEmptyCounts();
  stat.farms = 10;
  stat.aqueducts = 2;
  stat.powerPlants = 1;
  stat.halls = 2;
  stat.parks = 99;
  stat.cathedrals = stat.museums = stat.sanctums = stat.airports = stat.skyNeedles = 1;
  const pending: Partial<Record<StructureType, number>> = {};
  const skip = new Set<StructureType>(PROBED);
  for (let i = 0; i < 600; i++) {
    // tick 1: not a town-hall attempt tick; housing is satisfied by the huge cap
    const d = chooseAiBuild(w, civ, stat, QUIET_SYS, 120, { computer, pending, skip, tick: 1 });
    if (!d) break;
    pending[d] = (pending[d] ?? 0) + 1;
  }
  return pending as Record<string, number>;
}

describe('AI growth config functions', () => {
  it('town-hall cap grows with population, from 2 to 5; the player stays at 2', () => {
    expect(aiTownHallCap(0)).toBe(2);
    expect(aiTownHallCap(899)).toBe(2);
    expect(aiTownHallCap(900)).toBe(3);
    expect(aiTownHallCap(1800)).toBe(4);
    expect(aiTownHallCap(2700)).toBe(5);
    expect(aiTownHallCap(1e6)).toBe(AI_GROWTH_CFG.maxTownHalls);
    expect(aiTownHallCap(5000, false)).toBe(2);
  });

  it('blueprint allowance grows with population and is capped; the player stays at 2', () => {
    expect(aiMaxBlueprints(0, true)).toBe(2);
    expect(aiMaxBlueprints(350, true)).toBe(3);
    expect(aiMaxBlueprints(1e6, true)).toBe(AI_GROWTH_CFG.maxBlueprints);
    expect(aiMaxBlueprints(1e6, false)).toBe(2);
  });

  it('army cap grows with population and barracks, stays bounded, and the player keeps the old formula', () => {
    const small = aiMaxAgentsPerCiv(3, 100, 1);
    expect(aiMaxAgentsPerCiv(3, 3000, 1)).toBeGreaterThan(small);
    expect(aiMaxAgentsPerCiv(3, 100, 5)).toBeGreaterThan(small);
    expect(aiMaxAgentsPerCiv(5, 1e6, 99)).toBe(AI_GROWTH_CFG.maxAgentsPerCiv);
    expect(aiMaxAgentsPerCiv(3, 3000, 4, false)).toBe(34 + 3 * 8);
    // three civs at the per-civ ceiling still fit under the civ-unit cap
    expect(3 * AI_GROWTH_CFG.maxAgentsPerCiv).toBeLessThanOrEqual(AI_GROWTH_CFG.civUnitCap);
  });

  it('scaled targets start at 1, grow with pop and respect their caps', () => {
    expect(aiScaledTarget('school', 0)).toBe(1);
    expect(aiScaledTarget('school', 1000)).toBeGreaterThan(aiScaledTarget('school', 200));
    expect(aiScaledTarget('school', 1e6)).toBe(AI_GROWTH_CFG.scale.school.max);
  });
});

describe('AI wishlist scaling (controlled arena)', () => {
  it('a big computer city wants many more services than a small one', () => {
    const small = wishlistAt(60, true);
    const big = wishlistAt(2500, true);
    for (const k of ['school', 'hospital', 'fire_station', 'police_station', 'market', 'bank', 'factory', 'barracks']) {
      expect(big[k] ?? 0, k).toBeGreaterThan(small[k] ?? 0);
    }
    expect(big.school).toBeGreaterThanOrEqual(5);
    expect(big.market).toBeGreaterThanOrEqual(8);
    expect(big.barracks).toBeGreaterThanOrEqual(3);
    const total = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);
    expect(total(big)).toBeGreaterThan(total(small) + 30);
  });

  it("the player's own auto-build keeps one of each service however big the city is", () => {
    const player = wishlistAt(2500, false);
    expect(player.school).toBe(1);
    expect(player.hospital).toBe(1);
    expect(player.barracks).toBe(1);
  });

  it('housing alone does not monopolise a city that is at its cap', () => {
    const { w, civ } = aiArena();
    civ.era = 4;
    civ.population = 500;
    civ.housingCap = 500; // at the cap
    const stat = createEmptyCounts();
    stat.farms = 10;
    const picks: (StructureType | null)[] = [];
    for (let tick = 0; tick < 12; tick++) {
      picks.push(chooseAiBuild(w, civ, stat, QUIET_SYS, 120, { computer: true, skip: new Set(PROBED), tick }));
    }
    const housing = picks.filter((p) => p === 'apartment' || p === 'townhouse' || p === 'house');
    expect(housing.length).toBeGreaterThan(0);
    expect(housing.length).toBeLessThan(picks.length);
    expect(picks.every((p) => p !== null)).toBe(true);
  });
});

describe('AI dead ends: full towns and running out of food', () => {
  it('a full town (an ordinary building found no site) founds a new town first, on any tick', () => {
    const { w, civ } = aiArena();
    civ.era = 4;
    civ.population = 2000; // town-hall cap 4
    civ.housingCap = 2000;
    const stat = createEmptyCounts();
    stat.farms = 10;
    stat.halls = 1;
    const skip = new Set<StructureType>([...PROBED, 'apartment', 'market']);
    // tick 1 is not a scheduled town-hall attempt tick
    const opts = { computer: true, skip, tick: 1 };
    expect(chooseAiBuild(w, civ, stat, QUIET_SYS, 120, opts)).not.toBe('town_hall');
    expect(chooseAiBuild(w, civ, stat, QUIET_SYS, 120, { ...opts, crowded: true })).toBe('town_hall');
    // ...but not once the civ is at its town cap, and never for the player
    stat.halls = aiTownHallCap(civ.population, true);
    expect(chooseAiBuild(w, civ, stat, QUIET_SYS, 120, { ...opts, crowded: true })).not.toBe('town_hall');
    stat.halls = 1;
    expect(chooseAiBuild(w, civ, stat, QUIET_SYS, 120, { ...opts, computer: false, crowded: true })).not.toBe(
      'town_hall'
    );
  });

  it('a big computer civ low on food keeps building farms past the normal cap', () => {
    const { w, civ } = aiArena();
    civ.era = 4;
    civ.population = 5000;
    civ.housingCap = 50000;
    const stat = createEmptyCounts();
    stat.farms = AI_GROWTH_CFG.farmCap;
    const eating = (civ.population - 24) * 0.045;
    const sys = { ...QUIET_SYS, foodConsumedPerTick: eating } as CitySystemsReport;
    const opts = { computer: true, skip: new Set(PROBED), tick: 1 };
    civ.food = eating * AI_GROWTH_CFG.foodRunwayTicks * 3; // plenty: normal cap applies
    expect(chooseAiBuild(w, civ, stat, sys, 120, opts)).not.toBe('farm');
    civ.food = eating * 10; // ten ticks left
    expect(chooseAiBuild(w, civ, stat, sys, 120, opts)).toBe('farm');
    // capped, and the player's auto-build keeps its own rule
    stat.farms = AI_GROWTH_CFG.maxHungryFarms;
    expect(chooseAiBuild(w, civ, stat, sys, 120, opts)).not.toBe('farm');
    stat.farms = 7;
    expect(chooseAiBuild(w, civ, stat, sys, 120, { ...opts, computer: false })).not.toBe('farm');
  });
});

describe('AI pays wood/stone shortfalls with Gold', () => {
  it('a computer civ with no wood or stone still builds, spending Gold', () => {
    const w = new WorldState();
    for (const c of w.civs) c.autoBuild = false;
    const civ = w.civs.find((c) => c.id !== w.chosenCivId)!;
    civ.autoBuild = true;
    const owned = (): number => {
      let n = 0;
      for (const row of w.tiles) {
        for (const t of row) if (t.ownerCivId === civ.id && t.structure !== 'none' && t.structure !== 'road') n++;
      }
      return n;
    };
    const before = owned();
    let goldSpentOnTop = 0;
    for (let i = 0; i < 4; i++) {
      // Production aside, every shortfall must be bought: the old in-kind rule could not build at all here
      civ.wood = civ.stone = 0;
      civ.gold = 5000;
      w.stepWorldTick();
      goldSpentOnTop += Math.max(0, 5000 - civ.gold);
    }
    expect(owned() - before).toBeGreaterThanOrEqual(3);
    expect(goldSpentOnTop).toBeGreaterThan(0);
  });

  it("the player's own auto-build never buys wood/stone with Gold", () => {
    const w = new WorldState();
    const player = w.civs.find((c) => c.id === w.chosenCivId)!;
    player.autoBuild = true;
    const owned = (): number => {
      let n = 0;
      for (const row of w.tiles) {
        for (const t of row) if (t.ownerCivId === player.id && t.structure !== 'none' && t.structure !== 'road') n++;
      }
      return n;
    };
    const before = owned();
    for (let i = 0; i < 4; i++) {
      player.wood = player.stone = 0;
      player.gold = 5000;
      w.stepWorldTick();
    }
    // 4 ticks at the player's pace is 2 plans; with nothing in stock and no imports it builds almost nothing
    expect(owned() - before).toBeLessThanOrEqual(2);
  });
});

describe('AI growth in a whole world', () => {
  it('computer civs build far more than the old one-per-two-ticks pace and spread to more towns', async () => {
    const w = new WorldState();
    const ticks = 150;
    const structures = (id: number): number => {
      let n = 0;
      for (const row of w.tiles) {
        for (const t of row) if (t.ownerCivId === id && t.structure !== 'none' && t.structure !== 'road') n++;
      }
      return n;
    };
    const ais = w.civs.filter((c) => c.id !== w.chosenCivId);
    const start = new Map(ais.map((c) => [c.id, structures(c.id)]));
    for (let i = 0; i < ticks; i++) {
      await yieldToEventLoop(); // one event-loop turn per tick: see support/eventLoop.ts
      w.stepWorldTick();
    }
    const oldMax = ticks / 2; // one structure per second tick
    for (const c of ais) {
      expect(structures(c.id) - (start.get(c.id) ?? 0), `civ ${c.id}`).toBeGreaterThan(oldMax * 1.3);
    }
    expect(Math.max(...ais.map((c) => c.cities.length))).toBeGreaterThanOrEqual(3);
    const civUnits = w.units.filter((u) => u.civId !== null).length;
    expect(civUnits).toBeLessThan(AI_GROWTH_CFG.civUnitCap + 120); // vehicles etc. on top, but bounded
  }, 240000);
});

// PR #13 review F1 / F2 (docs/reviews/pr13-review.md): the review's seed, which used to stall the player's
// auto-build at one town and gave AI civs two or three copies of "one of each" landmarks
const LANDMARKS: StructureType[] = ['lighthouse', 'cathedral', 'museum', 'service_plaza', 'observation_tower'];
const ONE_OF_EACH: StructureType[] = [...LANDMARKS, 'dock', 'mage_tower', 'airdock'];

/** A player structure placed this tick: blueprints start at 15% after the tally, parks are placed finished. */
function playerPlacements(w: WorldState, parksBefore: number): { placed: number; parks: number } {
  const id = w.chosenCivId;
  let placed = 0;
  let parks = 0;
  for (const row of w.tiles) {
    for (const t of row) {
      if (t.ownerCivId !== id) continue;
      if (t.structure === 'park') parks++;
      else if (t.structure !== 'none' && t.structure !== 'road' && t.buildProgress === 15) placed++;
    }
  }
  return { placed: placed + Math.max(0, parks - parksBefore), parks };
}

describe("The player's auto-build in a full town (F1)", () => {
  it('walks past site-less wishes to its town-hall wish in the same plan', () => {
    const w = new WorldState('living_pantheon', 2026);
    const player = w.getChosenCiv();
    for (const c of w.civs) c.autoBuild = c.id === player.id;
    Object.assign(player, { era: 2, wood: 5000, stone: 5000, gold: 5000, wonderBuilt: true });
    const halls: { x: number; y: number }[] = [];
    for (const row of w.tiles) for (const t of row) if (t.ownerCivId === player.id && t.structure === 'town_hall') halls.push(t);
    expect(halls.length).toBe(1);
    // Fill every free lot the build-site search can reach (17 tiles round the town) with finished houses: every
    // ordinary wish then has no site. Unclaimed land 18-22 tiles out is still open for a new town hall.
    const R = 17;
    for (let y = halls[0].y - R; y <= halls[0].y + R; y++) {
      for (let x = halls[0].x - R; x <= halls[0].x + R; x++) {
        const t = w.tiles[y]?.[x];
        if (!t || t.structure !== 'none' || t.elevatedDeck || t.elevation === 0 || t.elevation >= 3) continue;
        if (t.ownerCivId !== null && t.ownerCivId !== player.id) continue;
        Object.assign(t, { structure: 'house', ownerCivId: player.id, buildProgress: 100, structureEra: 2, level: 1 });
        t.hp = t.maxHp = 100;
      }
    }
    const before = halls.length;
    for (let i = 0; i < 2; i++) w.stepWorldTick(); // the player plans every second tick
    let after = 0;
    for (const row of w.tiles) for (const t of row) if (t.ownerCivId === player.id && t.structure === 'town_hall') after++;
    // The old 3-try plan spent every try on farm / lumber camp / workshop wishes with no site and never got here
    expect(after).toBe(before + 1);
  });
});

describe('Seed 2026 over 300 ticks (living_pantheon, auto-build on)', () => {
  let w: WorldState;
  /** Most copies (finished or under construction) of each one-of-each kind any civ held at any sampled tick. */
  const worst: Record<string, { n: number; civ: number; tick: number }> = {};
  let playerBuilds = 0;

  const sample = (): void => {
    const counts = new Map<number, Record<string, number>>();
    for (const row of w.tiles) {
      for (const t of row) {
        if (t.ownerCivId === null || !ONE_OF_EACH.includes(t.structure)) continue;
        if (t.multiTileOrigin && (t.multiTileOrigin.x !== t.x || t.multiTileOrigin.y !== t.y)) continue;
        const c = counts.get(t.ownerCivId) ?? {};
        c[t.structure] = (c[t.structure] ?? 0) + 1;
        counts.set(t.ownerCivId, c);
      }
    }
    for (const [civ, c] of counts) {
      for (const [k, n] of Object.entries(c)) {
        if (n > (worst[k]?.n ?? 0)) worst[k] = { n, civ, tick: w.totalTicks };
      }
    }
  };

  // async with a yield per tick: 300 synchronous ticks blocked the worker's event loop for ~86 s on a 2-core machine,
  // past vitest's fixed 60 s worker RPC timeout ("Timeout calling onTaskUpdate"). The afterEach yield in
  // src/test/vitestSetup.ts runs between tests, never inside a hook.
  beforeAll(async () => {
    w = new WorldState('living_pantheon', 2026);
    let parks = playerPlacements(w, 0).parks;
    for (let i = 0; i < 300; i++) {
      await yieldToEventLoop();
      w.stepWorldTick();
      const p = playerPlacements(w, parks);
      playerBuilds += p.placed;
      parks = p.parks;
      if (i % 5 === 4) sample();
    }
  }, 240000);

  // Whether it founds a second town by tick 300 depends on the trajectory (on this seed the player sits at its
  // housing cap on every plan, so housing always comes first); what must hold is that its plans do not stall
  it("the player's auto-build places something on nearly every plan, and its city grows like the pre-#13 one", () => {
    const player = w.getChosenCiv();
    expect(player.autoBuild).toBe(true);
    // 150 plans (every second tick); a plan that burns its tries on site-less or unaffordable picks places nothing
    expect(playerBuilds).toBeGreaterThanOrEqual(135);
    // Pre-#13 baseline for this seed (docs/reviews/pr13-review.md): 3,385 people; the stalled PR #13 city had 2,350
    expect(player.population).toBeGreaterThanOrEqual(3385 * 0.85);
  });

  it('no civ ever holds more than one of each unique landmark', () => {
    for (const k of ONE_OF_EACH) {
      const v = worst[k];
      expect(v?.n ?? 0, `${k}${v ? ` (civ ${v.civ}, tick ${v.tick})` : ''}`).toBeLessThanOrEqual(1);
    }
    // The AIs still build landmarks
    expect(Object.keys(worst).filter((k) => LANDMARKS.includes(k as StructureType)).length).toBeGreaterThanOrEqual(1);
  });
});
