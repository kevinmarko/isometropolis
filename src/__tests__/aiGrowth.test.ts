/**
 * AI growth: faster planning, a wishlist that scales with population, paying wood/stone shortfalls with Gold,
 * population-driven expansion and army caps. Deterministic pieces (config functions, the wishlist in a controlled
 * arena, import payment) plus one coarse whole-world assertion. `cachedWorldFromKey('default', () => new WorldState())` is random per run, so the sim
 * assertions use wide margins.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import {
  AI_GROWTH_CFG,
  aiMaxAgentsPerCiv,
  aiMaxBlueprints,
  aiScaledTarget,
  aiTownHallCap,
  aiTownCharterFee,
  aiCharterReserve,
  aiTownSavingGoal,
  buyAiGrain,
  markAiTownsCrowded,
  chooseAiBuild,
  createEmptyCounts,
  aiComfortableTreasury,
  aiFestivalGold,
  hireAiMercenaries,
  stepAiPeacetimeSpending,
} from '../sim/civAi.ts';
import { eraWeight } from '../sim/constants.ts';
import { computeStreetFestivalBonuses } from '../sim/pantheon.ts';
import type { CitySystemsReport } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import type { Civilization, StructureType } from '../types.ts';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { SHOWCASE_SIM_TIMEOUT_MS } from './support/timeouts.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

const A0 = 30;
const A1 = 70;

/** A fresh world with a flat, empty arena owned by an AI civ whose only city (a finished town hall) is in the middle. */
function aiArena(): { w: WorldState; civ: Civilization } {
  const w = cachedWorldFromKey('default', () => new WorldState());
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
function wishlistAt(pop: number, computer: boolean, era = 3): Record<string, number> {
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
    expect(aiMaxAgentsPerCiv(3, 3000, 4, false)).toBe(34 + eraWeight(3) * 8);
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
    civ.era = 3;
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
    civ.era = 3;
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
    civ.era = 3;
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

describe('AI Gold sinks: town charters and mercenaries', () => {
  it('towns past the free cap need a charter, priced up, and only when population justifies them', () => {
    const max = AI_GROWTH_CFG.maxTownHalls;
    expect(aiTownCharterFee(2, 6000)).toBe(0); // under the free cap
    expect(aiTownCharterFee(max, 6000)).toBe(AI_GROWTH_CFG.charterGold);
    expect(aiTownCharterFee(max + 1, 6000)).toBe(AI_GROWTH_CFG.charterGold * 2);
    expect(aiTownCharterFee(max, 2000)).toBe(Infinity); // 2000 pop does not justify a 6th town
  });

  it('past the ordinary charters, grand charters cost far more, then the list ends', () => {
    const max = AI_GROWTH_CFG.maxTownHalls;
    const grand0 = max + AI_GROWTH_CFG.charterTowns;
    expect(aiTownCharterFee(grand0, 99999)).toBe(AI_GROWTH_CFG.grandCharterGold);
    expect(aiTownCharterFee(grand0 + 1, 99999)).toBe(AI_GROWTH_CFG.grandCharterGold * 2);
    // The price stops rising after maxGrandCharterSteps (towns 11 and 12 cost the same as town 10)
    const top = AI_GROWTH_CFG.grandCharterGold * AI_GROWTH_CFG.maxGrandCharterSteps;
    expect(aiTownCharterFee(grand0 + AI_GROWTH_CFG.maxGrandCharterSteps - 1, 99999)).toBe(top);
    expect(aiTownCharterFee(grand0 + AI_GROWTH_CFG.maxGrandCharterSteps, 99999)).toBe(top);
    expect(aiTownCharterFee(grand0 + AI_GROWTH_CFG.grandCharterTowns - 1, 99999)).toBe(top);
    expect(aiTownCharterFee(grand0 + AI_GROWTH_CFG.grandCharterTowns, 99999)).toBe(Infinity);
    // Population must still justify the extra town
    expect(aiTownCharterFee(grand0, 3000)).toBe(Infinity);
    // The most expensive ordinary charter is still cheaper than the first grand one
    expect(AI_GROWTH_CFG.charterGold * AI_GROWTH_CFG.charterTowns).toBeLessThan(AI_GROWTH_CFG.grandCharterGold);
  });

  it('a grand charter keeps the comfortable treasury in reserve, an ordinary one only the flat reserve', () => {
    const max = AI_GROWTH_CFG.maxTownHalls;
    expect(aiCharterReserve(max, 9000)).toBe(AI_GROWTH_CFG.charterReserveGold);
    expect(aiCharterReserve(max + AI_GROWTH_CFG.charterTowns - 1, 9000)).toBe(AI_GROWTH_CFG.charterReserveGold);
    expect(aiCharterReserve(max + AI_GROWTH_CFG.charterTowns, 9000)).toBe(aiComfortableTreasury(9000));
    // So the peacetime sinks cannot drain the money a grand charter is saving towards: the reserve is the
    // same treasury the governor and festivals keep
    expect(aiComfortableTreasury(9000)).toBeGreaterThan(AI_GROWTH_CFG.charterReserveGold);
  });

  it('a full, rich computer civ past the ordinary charters buys a grand one only with the treasury on top', () => {
    const { w, civ } = aiArena();
    civ.era = 3;
    civ.population = civ.housingCap = 12000;
    const stat = createEmptyCounts();
    stat.farms = 10;
    stat.halls = AI_GROWTH_CFG.maxTownHalls + AI_GROWTH_CFG.charterTowns;
    const opts = { computer: true, skip: new Set(PROBED), tick: 1, crowded: true };
    civ.gold = AI_GROWTH_CFG.grandCharterGold + aiComfortableTreasury(civ.population);
    expect(chooseAiBuild(w, civ, stat, QUIET_SYS, 120, opts)).toBe('town_hall');
    civ.gold = AI_GROWTH_CFG.grandCharterGold + AI_GROWTH_CFG.charterReserveGold; // fee + flat reserve: not enough
    expect(chooseAiBuild(w, civ, stat, QUIET_SYS, 120, opts)).not.toBe('town_hall');
  });

  it('a full, rich computer civ buys a charter town; a poorer one does not', () => {
    const { w, civ } = aiArena();
    civ.era = 3;
    civ.population = civ.housingCap = 6000;
    const stat = createEmptyCounts();
    stat.farms = 10;
    stat.halls = AI_GROWTH_CFG.maxTownHalls;
    const opts = { computer: true, skip: new Set(PROBED), tick: 1, crowded: true };
    civ.gold = AI_GROWTH_CFG.charterGold + AI_GROWTH_CFG.charterReserveGold;
    expect(chooseAiBuild(w, civ, stat, QUIET_SYS, 120, opts)).toBe('town_hall');
    civ.gold = AI_GROWTH_CFG.charterGold;
    expect(chooseAiBuild(w, civ, stat, QUIET_SYS, 120, opts)).not.toBe('town_hall');
  });

  it('a computer civ at war hires mercenaries for Gold, within its caps; never at peace or for the player', () => {
    const { w, civ } = aiArena();
    const enemy = w.civs.find((c) => c.id !== civ.id)!;
    civ.capital = { x: 50, y: 50 };
    civ.era = 2;
    civ.gold = 20000;
    const before = w.units.length;
    expect(hireAiMercenaries(w, civ, 10, 80, 50)).toBe(0); // at peace
    civ.relations[enemy.id] = enemy.relations[civ.id] = 'war';
    const price = AI_GROWTH_CFG.mercGoldPerEra * eraWeight(civ.era);
    expect(hireAiMercenaries(w, civ, 10, 80, 50)).toBe(AI_GROWTH_CFG.mercPerTick);
    expect(civ.gold).toBe(20000 - price * AI_GROWTH_CFG.mercPerTick);
    const hired = w.units.slice(before);
    expect(hired).toHaveLength(AI_GROWTH_CFG.mercPerTick);
    expect(hired.every((u) => u.civId === civ.id && u.role !== 'villager' && u.hp > 0)).toBe(true);
    expect(hireAiMercenaries(w, civ, 79, 80, 50)).toBe(1); // one slot left under the army cap
    expect(hireAiMercenaries(w, civ, 10, 80, AI_GROWTH_CFG.civUnitCap)).toBe(0); // world cap
    civ.gold = AI_GROWTH_CFG.mercReserveGold;
    expect(hireAiMercenaries(w, civ, 10, 80, 50)).toBe(0); // keeps its reserve
    const player = w.civs.find((c) => c.id === w.chosenCivId)!;
    player.gold = 20000;
    player.relations[civ.id] = 'war';
    expect(hireAiMercenaries(w, player, 10, 80, 50)).toBe(0);
  });
});

describe('AI peacetime Gold sinks: budget governor and grand festivals', () => {
  /** An arena civ at peace with everyone, on a budget-review tick, with no festival running. */
  function peacefulRich(pop: number, goldMult: number): { w: WorldState; civ: Civilization } {
    const { w, civ } = aiArena();
    for (const c of w.civs) {
      if (c.id === civ.id) continue;
      civ.relations[c.id] = c.relations[civ.id] = 'neutral';
    }
    civ.population = pop;
    civ.gold = aiComfortableTreasury(pop) * goldMult;
    civ.festivalTimer = 0;
    civ.festivalCooldown = 0;
    civ.budget = { roadsTransit: 100, firePolice: 100, educationHealth: 100, utilities: 100 };
    w.totalTicks = AI_GROWTH_CFG.budgetEvery * 30;
    return { w, civ };
  }

  it('a flush computer civ at peace raises every department budget step by step, capped', () => {
    const { w, civ } = peacefulRich(5000, AI_GROWTH_CFG.budgetRaiseMult + 0.5);
    civ.festivalCooldown = 999; // isolate the governor
    expect(stepAiPeacetimeSpending(w, civ).budget).toBe('raised');
    expect(civ.budget).toEqual({ roadsTransit: 110, firePolice: 110, educationHealth: 110, utilities: 110 });
    for (let i = 0; i < 20; i++) {
      w.totalTicks += AI_GROWTH_CFG.budgetEvery;
      stepAiPeacetimeSpending(w, civ);
    }
    expect(Object.values(civ.budget!).every((v) => v === AI_GROWTH_CFG.budgetMax)).toBe(true);
    // Off the review tick nothing changes
    w.totalTicks += 1;
    civ.gold = 0;
    expect(stepAiPeacetimeSpending(w, civ).budget).toBeNull();
  });

  it('war or a thin treasury winds the budget back to 100, never below', () => {
    const { w, civ } = peacefulRich(5000, 1.5); // between the treasury and the raise mark: hold
    civ.festivalCooldown = 999;
    civ.budget = { roadsTransit: 130, firePolice: 130, educationHealth: 130, utilities: 130 };
    expect(stepAiPeacetimeSpending(w, civ).budget).toBeNull();
    const enemy = w.civs.find((c) => c.id !== civ.id)!;
    civ.relations[enemy.id] = enemy.relations[civ.id] = 'war';
    civ.gold = aiComfortableTreasury(5000) * 10; // rich, but at war
    expect(stepAiPeacetimeSpending(w, civ).budget).toBe('lowered');
    expect(civ.budget.roadsTransit).toBe(120);
    civ.relations[enemy.id] = enemy.relations[civ.id] = 'neutral';
    civ.gold = 0; // poor
    for (let i = 0; i < 10; i++) {
      w.totalTicks += AI_GROWTH_CFG.budgetEvery;
      stepAiPeacetimeSpending(w, civ);
    }
    expect(civ.budget).toEqual({ roadsTransit: 100, firePolice: 100, educationHealth: 100, utilities: 100 });
  });

  it('a very rich computer civ at peace pays Gold for a festival that costs far more than it pays back', () => {
    const pop = 12000;
    const { w, civ } = peacefulRich(pop, AI_GROWTH_CFG.festivalTriggerMult + 1);
    const gold0 = civ.gold;
    const price = aiFestivalGold(pop);
    expect(stepAiPeacetimeSpending(w, civ).festivalGold).toBe(price);
    expect(civ.gold).toBe(gold0 - price);
    expect(civ.festivalTimer).toBeGreaterThan(0);
    expect(civ.festivalCooldown).toBe(AI_GROWTH_CFG.festivalCooldownTicks);
    // A net sink: the festival's own Gold bonus over its whole run pays back well under half the price
    const payback = computeStreetFestivalBonuses(civ.deityAspect, pop).goldBonus * civ.festivalTimer!;
    expect(payback).toBeLessThan(price / 2);
    // Not again while it runs or cools down
    expect(stepAiPeacetimeSpending(w, civ).festivalGold).toBe(0);
  });

  it('no festival below the trigger, at war, or for the player; the treasury is always kept', () => {
    const pop = 12000;
    const { w, civ } = peacefulRich(pop, AI_GROWTH_CFG.festivalTriggerMult - 0.2);
    expect(stepAiPeacetimeSpending(w, civ).festivalGold).toBe(0);
    civ.gold = aiComfortableTreasury(pop) * 10;
    const enemy = w.civs.find((c) => c.id !== civ.id)!;
    civ.relations[enemy.id] = enemy.relations[civ.id] = 'war';
    expect(stepAiPeacetimeSpending(w, civ).festivalGold).toBe(0);
    const player = w.civs.find((c) => c.id === w.chosenCivId)!;
    player.population = pop;
    player.gold = aiComfortableTreasury(pop) * 10;
    player.festivalTimer = player.festivalCooldown = 0;
    const playerBudget = JSON.stringify(player.budget ?? null);
    expect(stepAiPeacetimeSpending(w, player)).toEqual({ budget: null, festivalGold: 0 });
    expect(JSON.stringify(player.budget ?? null)).toBe(playerBudget);
    // Price is always covered with the comfortable treasury left over
    expect(aiFestivalGold(pop)).toBeLessThan(aiComfortableTreasury(pop) * (AI_GROWTH_CFG.festivalTriggerMult - 1));
  });
});

describe('AI saving for a town (seed 99 Azurea stall)', () => {
  /** Claim (or free) every land tile in a square around the arena's centre, so a town-hall site does (not) exist. */
  function setOwnership(w: WorldState, owner: number | null, r: number): void {
    for (let y = 50 - r; y <= 50 + r; y++) {
      for (let x = 50 - r; x <= 50 + r; x++) {
        const t = w.tiles[y][x];
        if (x >= A0 && x < A1 && y >= A0 && y < A1) continue; // the arena stays the civ's
        t.terrain = 'grass';
        t.elevation = 1;
        t.structure = 'none';
        t.elevatedDeck = undefined;
        t.ownerCivId = owner;
      }
    }
  }

  it('a full civ whose next town needs a charter saves the fee, only while crowded and with a town site', () => {
    const { w, civ } = aiArena();
    setOwnership(w, null, 24); // free land just outside the arena: a town-hall site exists
    civ.population = 12000;
    const grand = AI_GROWTH_CFG.maxTownHalls + AI_GROWTH_CFG.charterTowns;
    w.totalTicks = 1000;
    expect(aiTownSavingGoal(w, civ, grand)).toBe(0); // not crowded
    markAiTownsCrowded(w, civ);
    expect(aiTownSavingGoal(w, civ, grand)).toBe(AI_GROWTH_CFG.grandCharterGold);
    expect(aiTownSavingGoal(w, civ, AI_GROWTH_CFG.maxTownHalls)).toBe(AI_GROWTH_CFG.charterGold);
    expect(aiTownSavingGoal(w, civ, 2)).toBe(0); // the next town is free: nothing to save for
    expect(aiTownSavingGoal(w, civ, grand + AI_GROWTH_CFG.grandCharterTowns)).toBe(0); // no charter left
    w.totalTicks += AI_GROWTH_CFG.savingCrowdedTicks + 1;
    expect(aiTownSavingGoal(w, civ, grand)).toBe(0); // towns not full lately
    const player = w.civs.find((c) => c.id === w.chosenCivId)!;
    player.population = 12000;
    markAiTownsCrowded(w, player);
    expect(aiTownSavingGoal(w, player, grand)).toBe(0);
  });

  it('no saving when there is nowhere to found a town (the pile would just sit there)', () => {
    const { w, civ } = aiArena();
    setOwnership(w, civ.id, 26); // every tile in reach is already the civ's: no unowned land for a town hall
    civ.population = 12000;
    w.totalTicks = 1000;
    markAiTownsCrowded(w, civ);
    expect(aiTownSavingGoal(w, civ, AI_GROWTH_CFG.maxTownHalls + AI_GROWTH_CFG.charterTowns)).toBe(0);
  });

  it('saving holds back grand festivals and winds the budget down until the town is paid for', () => {
    const { w, civ } = aiArena();
    for (const c of w.civs) if (c.id !== civ.id) civ.relations[c.id] = c.relations[civ.id] = 'neutral';
    const pop = 14000;
    const treasury = aiComfortableTreasury(pop);
    civ.population = pop;
    civ.festivalTimer = civ.festivalCooldown = 0;
    civ.budget = { roadsTransit: 150, firePolice: 150, educationHealth: 150, utilities: 150 };
    w.totalTicks = AI_GROWTH_CFG.budgetEvery * 40;
    // Seed 99 Azurea at the stall: ~131k Gold, past the festival trigger, saving for a 100k grand charter
    civ.gold = treasury * AI_GROWTH_CFG.festivalTriggerMult + 10000;
    const saving = AI_GROWTH_CFG.grandCharterGold;
    const r = stepAiPeacetimeSpending(w, civ, saving);
    expect(r.festivalGold).toBe(0);
    expect(r.budget).toBe('lowered'); // spare Gold (pile minus savings) is under the treasury
    expect(civ.budget.roadsTransit).toBe(140);
    // Without the savings goal the same civ throws the festival that used to eat the charter money
    expect(stepAiPeacetimeSpending(w, civ).festivalGold).toBe(aiFestivalGold(pop));
  });
});

describe('AI grain imports', () => {
  it('a computer civ short of food buys up to one tick of eating with Gold, keeping its reserve', () => {
    const { w, civ } = aiArena();
    const eating = 40;
    civ.food = 100; // far below the runway
    civ.gold = 50000;
    const bought = buyAiGrain(w, civ, eating);
    expect(bought).toBe(eating);
    expect(civ.food).toBe(100 + eating);
    expect(civ.gold).toBe(50000 - eating * AI_GROWTH_CFG.grainGoldPerFood);
    // Close to the runway: only tops up to it
    civ.food = eating * AI_GROWTH_CFG.grainRunwayTicks - 5;
    expect(buyAiGrain(w, civ, eating)).toBe(5);
    // A full runway buys nothing
    expect(buyAiGrain(w, civ, eating)).toBe(0);
    // Near the reserve: spends only what is above it, then nothing
    civ.food = 0;
    civ.gold = AI_GROWTH_CFG.grainReserveGold + 10 * AI_GROWTH_CFG.grainGoldPerFood;
    expect(buyAiGrain(w, civ, eating)).toBe(10);
    expect(civ.gold).toBe(AI_GROWTH_CFG.grainReserveGold);
    expect(buyAiGrain(w, civ, eating)).toBe(0);
  });

  it('never for the player, nor with nothing to eat; one chronicle line per stretch', () => {
    const { w, civ } = aiArena();
    const player = w.civs.find((c) => c.id === w.chosenCivId)!;
    player.food = 0;
    player.gold = 50000;
    expect(buyAiGrain(w, player, 40)).toBe(0);
    expect(player.gold).toBe(50000);
    civ.food = 0;
    civ.gold = 50000;
    expect(buyAiGrain(w, civ, 0)).toBe(0);
    const news = () => w.chronicle.filter((e) => e.text.includes('importing grain')).length;
    const n0 = news();
    buyAiGrain(w, civ, 40);
    buyAiGrain(w, civ, 40);
    expect(news()).toBe(n0 + 1);
    w.totalTicks += AI_GROWTH_CFG.grainNewsEvery;
    buyAiGrain(w, civ, 40);
    expect(news()).toBe(n0 + 2);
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

  it("the player's own auto-build never buys wood/stone with Gold while market buying is switched off", () => {
    const w = new WorldState();
    const player = w.civs.find((c) => c.id === w.chosenCivId)!;
    player.autoBuild = true;
    // The city market tops up wood and stone for the player (cityMarket.test.ts); the building planner itself still must not.
    w.setMarketBuying(false);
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
      w.stepWorldTick();
      // ~30 s of whole-world ticks: yield so a contended worker cannot miss its 60 s RPC reply (support/eventLoop.ts).
      await yieldToEventLoop();
    }
    const oldMax = ticks / 2; // one structure per second tick
    for (const c of ais) {
      expect(structures(c.id) - (start.get(c.id) ?? 0), `civ ${c.id}`).toBeGreaterThan(oldMax * 1.3);
    }
    // Spreading to more towns is path-dependent (which site the AI picks second shifts everything after it). Oil fields are
    // kept clear of AI building [feat-resource-deposits-oil], which moved the default map's third town hall from tick ~100
    // to ~200, and the sanitation/recycling rebalance shifted it to tick ~251 (classic 12-tick calendar), so the town
    // count gets 120 more ticks; the build-pace check above still runs at tick 150.
    for (let i = 0; i < 120; i++) {
      w.stepWorldTick();
      await yieldToEventLoop();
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
    const w = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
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
  // src/test/vitestSetup.ts runs between tests, never inside a hook, and a hook's time is not in any test's duration.
  beforeAll(async () => {
    w = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    w.getChosenCiv().autoBuild = true;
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
  it("the player's auto-build places something on nearly every plan", () => {
    const player = w.getChosenCiv();
    expect(player.autoBuild).toBe(true);
    // 150 plans (every second tick); a plan that burns its tries on site-less or unaffordable picks places nothing
    expect(playerBuilds).toBeGreaterThanOrEqual(135);
  });

  // One 300-tick run of one seed is chaotic: any change to when the sim draws random numbers sends the whole world
  // down another path (seed 2026 alone ranged 2,602-3,400 across PR 54's RNG-order variations, and 2,933-3,385 on
  // main). So the growth bar is checked on the mean of three starting variations of seed 2026: the run above plus
  // two that draw 1 and 2 extra world random numbers before the first tick. Same bar as before.
  it("the player's city grows like the pre-#13 one, averaged over three starting variations of seed 2026", async () => {
    const pops = [w.getChosenCiv().population];
    for (const extraDraws of [1, 2]) {
      const v = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
      v.getChosenCiv().autoBuild = true;
      for (let k = 0; k < extraDraws; k++) v.rng();
      for (let i = 0; i < 300; i++) {
        await yieldToEventLoop();
        v.stepWorldTick();
      }
      pops.push(v.getChosenCiv().population);
    }
    const mean = pops.reduce((a, b) => a + b, 0) / pops.length;
    // Pre-#13 baseline for this seed (docs/reviews/pr13-review.md): 3,385 people; the stalled PR #13 city had 2,350
    expect(mean, `player population per variation: ${pops.join(', ')}`).toBeGreaterThanOrEqual(3385 * 0.85);
    // The mean alone would let one run sit at the stalled 2,350 level if the other two ran high, so every variation
    // also needs its own floor: 2,600 sits just under the lowest run seen on a healthy build (2,602, above) and
    // 250 people clear of the 2,350 stall.
    for (const [i, pop] of pops.entries()) {
      expect(pop, `player population of variation ${i} (all: ${pops.join(', ')})`).toBeGreaterThanOrEqual(2600);
    }
  }, SHOWCASE_SIM_TIMEOUT_MS);

  it('no civ ever holds more than one of each unique landmark', () => {
    for (const k of ONE_OF_EACH) {
      const v = worst[k];
      expect(v?.n ?? 0, `${k}${v ? ` (civ ${v.civ}, tick ${v.tick})` : ''}`).toBeLessThanOrEqual(1);
    }
    // The AIs still build landmarks
    expect(Object.keys(worst).filter((k) => LANDMARKS.includes(k as StructureType)).length).toBeGreaterThanOrEqual(1);
  });
});
