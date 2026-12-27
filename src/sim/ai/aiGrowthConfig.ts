import { eraWeight } from '../constants.ts';
import type { StructureType, Tile } from '../../types.ts';

/**
 * AI growth tuning. Measured before this existed (headless sims): AI civs planned once per two ticks, only with
 * < 2 blueprints, one structure per plan, so the cadence (not resources) capped them; Gold piled up to 50-100k
 * unused, every service building stayed at one copy however big the city got, the town-hall cap was a flat 2 and the
 * rosters were identical for every civ all game. Everything here applies to computer civs only unless noted; the
 * player's own auto-build keeps its old pace and wishlist.
 */
export const AI_GROWTH_CFG = {
  /** Computer civs plan every tick (was every 2nd); the player's auto-build still plans every 2nd tick. */
  planEveryTicks: 1,
  playerPlanEveryTicks: 2,
  /** Concurrent blueprints: 2 + one per `popPerExtraBlueprint` pop, capped. The player stays at 2. */
  baseBlueprints: 2,
  popPerExtraBlueprint: 350,
  maxBlueprints: 5,
  playerBlueprints: 2,
  /** A treasury at or above this allows a second build in the same tick (a third at the higher mark). */
  doubleBuildGold: 1500,
  tripleBuildGold: 6000,
  /** Housing is wanted while pop + 4 + this fraction of pop reaches the cap... */
  housingMarginPopFrac: 0.04,
  /** ...but is skipped on 1 of every N plans, so services and economy are not starved by the housing branch. */
  housingSkipEvery: 3,
  /** Town halls: 2 + one per `popPerTownHall` pop, capped. A site scan is costly, so try every Nth tick. */
  townHallBase: 2,
  popPerTownHall: 900,
  maxTownHalls: 5,
  townHallTryEvery: 6,
  /**
   * Town charters, the Gold sink: past `maxTownHalls` free towns a computer civ may found `charterTowns` more, each
   * for a one-off fee of `charterGold` × (charters already bought + 1), keeping `charterReserveGold` in hand. Only
   * once its population would justify the town under the normal `popPerTownHall` rule.
   */
  charterTowns: 2,
  charterGold: 25000,
  charterReserveGold: 5000,
  /**
   * Grand charters, for very rich civs: past the `charterTowns` ordinary charters, up to `grandCharterTowns` more
   * towns at `grandCharterGold` × (grand charters already bought + 1), and only if the civ still holds its
   * comfortable treasury (see aiComfortableTreasury) after paying. The price stops rising after
   * `maxGrandCharterSteps`, so towns 8 to 12 cost 100k, 200k, 300k, 300k and 300k. Was 3 towns (a ceiling of 10):
   * by tick 900 every computer civ had 10 and sat on 80-290k Gold. At 400k and 500k no civ ever afforded town 11
   * (fee plus treasury), and saving for it (aiTownSavingGoal) only made the piles bigger.
   */
  grandCharterTowns: 5,
  grandCharterGold: 100000,
  maxGrandCharterSteps: 3,
  /** Mercenaries (see hireAiMercenaries): per-tick hires, Gold per era per hire, Gold kept, ticks between news lines. */
  mercPerTick: 2,
  mercGoldPerEra: 350,
  mercReserveGold: 8000,
  mercNewsEvery: 40,
  /**
   * Peacetime Gold sinks (see stepAiPeacetimeSpending). A computer civ's comfortable treasury is
   * `treasuryBaseGold` + `treasuryGoldPerPop` × pop. Every `budgetEvery` ticks the budget governor raises each
   * department budget by `budgetStep` (up to `budgetMax`) while the civ is at peace and holds over
   * `budgetRaiseMult` × that treasury, and lowers it back toward 100 at war or below the treasury. Upkeep for budgets
   * over 100 is billed by citySystems (about 2 × (1.4 + pop / 40) Gold a tick at 150 everywhere).
   */
  treasuryBaseGold: 20000,
  treasuryGoldPerPop: 2,
  budgetEvery: 10,
  budgetStep: 10,
  budgetMax: 150,
  budgetRaiseMult: 2,
  /**
   * Grand festivals: at peace, over `festivalTriggerMult` × the treasury and off cooldown, a computer civ pays
   * `festivalGoldBase` + `festivalGoldPerPop` × pop for a street festival (the player's costs Faith). Priced at about
   * three to four times what the festival's own Gold bonus pays back, so it is a net sink.
   */
  festivalTriggerMult: 2.5,
  festivalGoldBase: 8000,
  festivalGoldPerPop: 4,
  festivalCooldownTicks: 60,
  /**
   * Grain imports: a computer civ whose food covers fewer than `grainRunwayTicks` ticks of eating buys up to one
   * tick's eating of grain per tick at `grainGoldPerFood` Gold each, keeping `grainReserveGold`. One chronicle line
   * per `grainNewsEvery` ticks. Big cities eat far more than their farms grow, so this is a sink with a use.
   */
  grainRunwayTicks: 60,
  grainGoldPerFood: 3,
  grainReserveGold: 10000,
  grainNewsEvery: 60,
  /**
   * Saving for a town: a computer civ whose towns are full (an ordinary building found no lot within the last
   * `savingCrowdedTicks` ticks) and whose next town needs a charter holds the charter fee back from the budget
   * governor and grand festivals, as long as a town-hall site exists (rechecked every `savingSiteCheckTicks`).
   * Without this a frequent festival always spent the pile before it reached a grand charter's price, and the civ
   * stopped growing for good (seed 99 Azurea at 14,103 pop).
   */
  savingCrowdedTicks: 30,
  savingSiteCheckTicks: 20,
  /**
   * A site search that found nothing is trusted for this many ticks before that kind is searched again (any civ).
   * Planning runs every tick, and the coast / motorway / 2x2 landmark probes and a full town's wishes used to
   * rescan the whole territory every tick only to fail again: the AI site search cost 8x what it did before.
   */
  noSiteRetryTicks: 6,
  /** Farm cap for computer civs (2 + pop / 24, was capped at 7). */
  farmCap: 10,
  /**
   * Hungry farms: once a computer civ's food reserve covers fewer than `foodRunwayTicks` ticks of eating, its farm
   * cap becomes `farmCap + pop / popPerHungryFarm` (up to `maxHungryFarms`). People eat 0.045/tick each, so a 14k
   * city eats ~630/tick, far more than 10 farms grow; big civs used to run dry around tick 300.
   */
  foodRunwayTicks: 80,
  popPerHungryFarm: 250,
  maxHungryFarms: 70,
  /**
   * Agent cap: base + era step, plus pop and barracks bonuses, hard-capped per civ. `civUnitCap` replaces the old
   * `ctx.units.length >= 240` test for civ spawns: that total includes ~80 ambient wildlife and traffic vehicles, so
   * it was already full by tick ~30 and froze every roster. It now counts civ-owned, non-vehicle units only.
   */
  agentsBase: 34,
  agentsPerEra: 8,
  popPerExtraAgent: 80,
  maxExtraAgentsFromPop: 40,
  agentsPerBarracks: 2,
  maxAgentsPerCiv: 80,
  civUnitCap: 240,
  /**
   * Scaled wishlist for computer civs: target = 1 + floor(pop / popPer), capped at `max`. The old unlock gates
   * (era, minimum pop) still apply to the first copy.
   */
  scale: {
    school: { popPer: 250, max: 8 },
    highSchool: { popPer: 550, max: 5 },
    hospital: { popPer: 400, max: 6 },
    fireStation: { popPer: 350, max: 7 },
    policeStation: { popPer: 400, max: 6 },
    market: { popPer: 200, max: 10 },
    tavern: { popPer: 300, max: 5 },
    bank: { popPer: 450, max: 5 },
    emporium: { popPer: 600, max: 4 },
    factory: { popPer: 500, max: 6 },
    barracks: { popPer: 500, max: 6 },
    warehouse: { popPer: 600, max: 4 },
    workshop: { popPer: 700, max: 4 },
    forge: { popPer: 800, max: 3 },
    lumberCamp: { popPer: 600, max: 4 },
    mine: { popPer: 800, max: 3 },
    granary: { popPer: 500, max: 4 },
    academy: { popPer: 700, max: 4 },
    shrine: { popPer: 600, max: 4 },
    university: { popPer: 900, max: 4 },
    amphitheater: { popPer: 500, max: 4 },
    transitDepot: { popPer: 800, max: 4 },
    metroStation: { popPer: 700, max: 6 },
    postOffice: { popPer: 700, max: 4 },
    courthouse: { popPer: 900, max: 3 },
    recyclingCenter: { popPer: 6000, max: 2 },
    watchtower: { popPer: 700, max: 6 },
  },
} as const;

export type AiScaleKey = keyof typeof AI_GROWTH_CFG.scale;

/** Wishlist target for `key` at `pop` (computer civs). */
export function aiScaledTarget(key: AiScaleKey, pop: number): number {
  const s = AI_GROWTH_CFG.scale[key];
  return Math.min(s.max, 1 + Math.floor(Math.max(0, pop) / s.popPer));
}

/** How many blueprints a civ may have in flight at once. */
export function aiMaxBlueprints(pop: number, computer: boolean): number {
  if (!computer) return AI_GROWTH_CFG.playerBlueprints;
  return Math.min(
    AI_GROWTH_CFG.maxBlueprints,
    AI_GROWTH_CFG.baseBlueprints + Math.floor(Math.max(0, pop) / AI_GROWTH_CFG.popPerExtraBlueprint)
  );
}

/** Computer civs found more towns as they grow: 2 + floor(pop / 900), max 5. The player's auto-build stays at 2. */
export function aiTownHallCap(pop: number, computer = true): number {
  if (!computer) return 2;
  return Math.min(
    AI_GROWTH_CFG.maxTownHalls,
    AI_GROWTH_CFG.townHallBase + Math.floor(Math.max(0, pop) / AI_GROWTH_CFG.popPerTownHall)
  );
}

/**
 * Gold a computer civ must pay to found one more town when it already has `halls`: 0 under the free cap,
 * a charter fee past `maxTownHalls` (see AI_GROWTH_CFG.charter*), or Infinity when no town may be founded.
 */
export function aiTownCharterFee(halls: number, pop: number): number {
  const cfg = AI_GROWTH_CFG;
  if (halls < aiTownHallCap(pop, true)) return 0;
  const bought = halls - cfg.maxTownHalls;
  if (bought < 0 || bought >= cfg.charterTowns + cfg.grandCharterTowns) return Infinity;
  // The town must still be justified by population, as if the free cap went on growing
  if (cfg.townHallBase + Math.floor(Math.max(0, pop) / cfg.popPerTownHall) <= halls) return Infinity;
  if (bought >= cfg.charterTowns) {
    return cfg.grandCharterGold * Math.min(cfg.maxGrandCharterSteps, bought - cfg.charterTowns + 1);
  }
  return cfg.charterGold * (bought + 1);
}

/** Treasury a computer civ keeps before the peacetime sinks start spending (see AI_GROWTH_CFG). */
export function aiComfortableTreasury(pop: number): number {
  return AI_GROWTH_CFG.treasuryBaseGold + AI_GROWTH_CFG.treasuryGoldPerPop * Math.max(0, pop);
}

/** Gold a computer civ must still hold after paying for its next town: more for a grand charter. */
export function aiCharterReserve(halls: number, pop: number): number {
  const cfg = AI_GROWTH_CFG;
  return halls - cfg.maxTownHalls >= cfg.charterTowns
    ? aiComfortableTreasury(pop)
    : cfg.charterReserveGold;
}

/** Per-civ cap on people/army units. Computer civs scale with population and barracks; the player's is unchanged. */
export function aiMaxAgentsPerCiv(era: number, pop: number, barracks: number, computer = true): number {
  const base = AI_GROWTH_CFG.agentsBase + eraWeight(era) * AI_GROWTH_CFG.agentsPerEra;
  if (!computer) return base;
  const extra =
    Math.min(AI_GROWTH_CFG.maxExtraAgentsFromPop, Math.floor(Math.max(0, pop) / AI_GROWTH_CFG.popPerExtraAgent)) +
    Math.max(0, barracks) * AI_GROWTH_CFG.agentsPerBarracks;
  return Math.min(AI_GROWTH_CFG.maxAgentsPerCiv, base + extra);
}

export interface AiPlanOpts {
  /** True for a computer-run civ (scaled wishlist, wider housing margin, town-hall growth). */
  computer: boolean;
  /** Structures already placed this tick that `stat` does not know about yet. */
  pending?: Partial<Record<StructureType, number>>;
  /** Kinds to ignore (e.g. no site found or unaffordable this tick). */
  skip?: ReadonlySet<StructureType>;
  tick: number;
  /** Site lookup shared with the build loop, so one planning pass searches each kind at most once. */
  siteFor?: (kind: StructureType) => Tile | null;
  /**
   * Set by the build loop once an ordinary building found no site this tick: the town has no free lots left.
   * A computer civ that may still found towns then tries a new town hall first instead of waiting for its
   * every-Nth-tick attempt, which a full town's other (site-less) wishes could crowd out for good.
   */
  crowded?: boolean;
}
