/**
 * City milestones: one-time goals for the player's city that pay a reward.
 *
 * Every goal reads values the sim already keeps (civ fields, the last city-systems report, the last happiness report,
 * the transit line list), so checking them each world tick costs next to nothing. The one exception is fire and police
 * cover, which walks the map and is checked every few ticks.
 */
import type { Civilization, MilestoneNotice, StructureType, WorldContext } from '../types.ts';
import { getLatestCitySystemsReport, type CitySystemsReport } from './citySystems.ts';
import { isMegaWonder, isMultiTilePrimary } from './constants.ts';
import { getCachedHappiness } from './happiness.ts';
import { getServiceCoverage } from './serviceCapacity.ts';

export const FAITH_CAP_BASE = 500;
export const FAITH_CAP_MAX = 1500;
export const FAITH_OVERFLOW_MAX = 500;
export const FAITH_ERA_BONUS_PER_STEP = 250;
export const FAITH_ERA_BONUS_MAX = 500;
export const FAITH_MILESTONE_BONUS_PER_EARNED = 25;
export const FAITH_MILESTONE_BONUS_MAX = 350;
export const FAITH_LANDMARK_BONUS_MAX = 150;

export interface MaxFaithBreakdown {
  base: number;
  eraBonus: number;
  milestoneBonus: number;
  landmarkBonus: number;
  total: number;
}

export interface FaithGrantResult {
  addedToPool: number;
  overflowGranted: number;
  totalGranted: number;
}

export interface MilestoneFaithSummary {
  addedToPool: number;
  overflowGranted: number;
  totalGranted: number;
  maxFaithDelta: number;
  newMaxFaith: number;
}

const SACRED_LANDMARK_FAITH_CAP_BONUS: Partial<Record<StructureType, number>> = {
  shrine: 15,
  campus_chapel: 20,
  war_memorial: 15,
  mayors_manor: 15,
  cathedral: 35,
  wonder: 50,
};
const MEGA_WONDER_FAITH_CAP_BONUS = 50;

/** Side-channel metadata for UI banners without adding enumerable properties to MilestoneNotice. */
const NOTICE_FAITH_INFO = new WeakMap<MilestoneNotice, MilestoneFaithSummary>();

export function getMilestoneNoticeFaithInfo(notice: MilestoneNotice): MilestoneFaithSummary | undefined {
  return NOTICE_FAITH_INFO.get(notice);
}

/**
 * Deterministic Faith cap breakdown for the player's chosen civilization:
 *   - Base: 500
 *   - Era bonus: +250 per Age beyond Age I (Age I: +0, Age II: +250, Age III: +500; capped at +500)
 *   - Milestone bonus: +25 per earned city milestone (up to +350 across 14 milestones)
 *   - Sacred & civic landmarks: completed shrines (+15), campus chapels (+20), war memorials (+15),
 *     mayor's manors (+15), cathedrals (+35), Grand Wonder (+50), Mega-Wonders (+50), capped at +150
 * Total clamps cleanly to [500, 1500].
 */
export function computeMaxFaithBreakdown(ctx: WorldContext): MaxFaithBreakdown {
  const chosen = ctx.civs.find((c) => c.id === ctx.chosenCivId);
  if (!chosen || !chosen.isAlive) {
    return { base: FAITH_CAP_BASE, eraBonus: 0, milestoneBonus: 0, landmarkBonus: 0, total: FAITH_CAP_BASE };
  }

  const eraSteps = Math.max(0, Math.floor(chosen.era) - 1);
  const eraBonus = Math.min(FAITH_ERA_BONUS_MAX, eraSteps * FAITH_ERA_BONUS_PER_STEP);

  let earnedCount = 0;
  if (chosen.milestones) {
    for (const year of Object.values(chosen.milestones)) {
      if (Number.isFinite(year)) earnedCount++;
    }
  }
  const milestoneBonus = Math.min(FAITH_MILESTONE_BONUS_MAX, earnedCount * FAITH_MILESTONE_BONUS_PER_EARNED);

  let rawLandmark = 0;
  const tiles = ctx.tiles;
  if (Array.isArray(tiles)) {
    outer: for (let y = 0; y < tiles.length; y++) {
      const row = tiles[y];
      if (!row) continue;
      for (let x = 0; x < row.length; x++) {
        const t = row[x];
        if (!t || t.ownerCivId !== chosen.id || t.structure === 'none' || t.buildProgress < 80) continue;
        if (!isMultiTilePrimary(t)) continue;
        const bonus = isMegaWonder(t.structure)
          ? MEGA_WONDER_FAITH_CAP_BONUS
          : (SACRED_LANDMARK_FAITH_CAP_BONUS[t.structure] ?? 0);
        if (bonus <= 0) continue;
        rawLandmark += bonus;
        if (rawLandmark >= FAITH_LANDMARK_BONUS_MAX) {
          rawLandmark = FAITH_LANDMARK_BONUS_MAX;
          break outer;
        }
      }
    }
  }
  const landmarkBonus = Math.min(FAITH_LANDMARK_BONUS_MAX, rawLandmark);
  const total = Math.max(
    FAITH_CAP_BASE,
    Math.min(FAITH_CAP_MAX, FAITH_CAP_BASE + eraBonus + milestoneBonus + landmarkBonus)
  );
  return { base: FAITH_CAP_BASE, eraBonus, milestoneBonus, landmarkBonus, total };
}

export function computeMaxFaith(ctx: WorldContext): number {
  return computeMaxFaithBreakdown(ctx).total;
}

/**
 * Grants Faith into the regular pool up to `maxFaith`, then preserves any excess in a soft-overflow
 * reservoir up to `maxFaith + FAITH_OVERFLOW_MAX` (+500). Never truncates existing overflow.
 */
export function grantFaithWithOverflowOnContext(ctx: WorldContext, amount: number): FaithGrantResult {
  if (!Number.isFinite(amount) || amount <= 0) {
    return { addedToPool: 0, overflowGranted: 0, totalGranted: 0 };
  }
  const cap = Math.max(0, Number.isFinite(ctx.maxFaith) ? ctx.maxFaith : FAITH_CAP_BASE);
  const hardCeiling = cap + FAITH_OVERFLOW_MAX;
  const current = Math.max(0, Number.isFinite(ctx.faith) ? ctx.faith : 0);
  const roomInPool = Math.max(0, cap - current);
  const addedToPool = Math.min(amount, roomInPool);
  const remaining = amount - addedToPool;
  const roomInOverflow = Math.max(0, hardCeiling - Math.max(current, cap));
  const overflowGranted = Math.min(remaining, roomInOverflow);
  const totalGranted = addedToPool + overflowGranted;
  ctx.faith = current + totalGranted;
  return { addedToPool, overflowGranted, totalGranted };
}

export interface MilestoneDef {
  id: string;
  /** Short name shown in the banner and in City Hall. */
  title: string;
  /** Plain-language instruction: what to do to earn it. */
  goal: string;
  reward: { gold?: number; faith?: number; lore?: number };
}

export interface MilestoneProgress {
  def: MilestoneDef;
  have: number;
  need: number;
  /** Pace year it was earned; undefined while still open. */
  earnedYear?: number;
}

/** Ticks between checks of the goals that have to walk the map. */
const COSTLY_CHECK_EVERY_TICKS = 5;

interface Rule extends MilestoneDef {
  /** The goal only counts in a town at least this big (an empty city has full coverage of nothing). */
  minResidents?: number;
  costly?: boolean;
  /** `sys` is undefined until the city has been evaluated (right after a load). */
  measure(ctx: WorldContext, civ: Civilization, sys: CitySystemsReport | undefined): { have: number; need: number };
}

const RULES: readonly Rule[] = [
  {
    id: 'busy_town',
    title: 'Busy Town',
    goal: 'Grow to 400 residents. Zone more Residential land beside your roads.',
    reward: { gold: 150 },
    measure: (_ctx, civ) => ({ have: civ.population, need: 400 }),
  },
  {
    id: 'third_age',
    title: 'Metropolis Age',
    goal: 'Reach Age III. Gather Lore and grow your town.',
    reward: { gold: 100 },
    measure: (_ctx, civ) => ({ have: civ.era, need: 3 }),
  },
  {
    id: 'open_for_business',
    title: 'Open for Business',
    goal: 'Offer 150 jobs. Zone Commercial and Industrial land.',
    reward: { gold: 200 },
    measure: (_ctx, _civ, sys) => ({ have: sys?.jobsAvailable ?? 0, need: 150 }),
  },
  {
    id: 'lights_and_taps',
    title: 'Lights and Taps',
    goal: 'In a town of 500, bring power and water to 95% of buildings. Build power plants and water towers.',
    reward: { gold: 250 },
    minResidents: 500,
    measure: (_ctx, _civ, sys) => ({
      have: sys?.powerStageActive && sys.waterStageActive ? Math.min(sys.poweredPct, sys.wateredPct) : 0,
      need: 95,
    }),
  },
  {
    id: 'full_granaries',
    title: 'Full Granaries',
    goal: 'Store 5,000 Food. Build farms so you grow more than your people eat.',
    reward: { gold: 250 },
    measure: (_ctx, civ) => ({ have: civ.food, need: 5000 }),
  },
  {
    id: 'green_streets',
    title: 'Green Streets',
    goal: 'In a town of 500, put a park near 75% of homes. Build parks among your houses.',
    reward: { gold: 300, faith: 50 },
    minResidents: 500,
    measure: (_ctx, _civ, sys) => ({ have: sys?.demographics?.parkAccessPct ?? 0, need: 75 }),
  },
  {
    id: 'all_aboard',
    title: 'All Aboard',
    goal: 'Run 2 transit lines. Build stops or stations, then draw lines between them.',
    reward: { gold: 500 },
    measure: (ctx, civ) => ({ have: ctx.transitLines.filter((l) => l.civId === civ.id).length, need: 2 }),
  },
  {
    id: 'safe_streets',
    title: 'Safe Streets',
    goal: 'In a city of 1,000, give 80% of residents fire and police cover. Add Fire and Police Stations.',
    reward: { gold: 600, lore: 200 },
    minResidents: 1000,
    costly: true,
    measure: (ctx, civ, sys) => ({
      // Coverage reads as complete before the city has been evaluated, so wait for a report.
      have: sys
        ? Math.floor(100 * Math.min(getServiceCoverage(ctx, civ.id, 'fire'), getServiceCoverage(ctx, civ.id, 'police')))
        : 0,
      need: 80,
    }),
  },
  {
    id: 'happy_city',
    title: 'Happy City',
    goal: 'With 1,000 residents, reach a mood of 75. Build what the mood report says people want.',
    reward: { gold: 750, faith: 100 },
    minResidents: 1000,
    measure: (ctx, civ) => ({ have: getCachedHappiness(ctx, civ.id)?.score ?? 0, need: 75 }),
  },
  {
    id: 'job_for_everyone',
    title: 'A Job for Everyone',
    goal: 'With 1,000 residents, have jobs for 100% of your workers. Zone Commercial and Industrial land.',
    reward: { gold: 1000 },
    minResidents: 1000,
    measure: (_ctx, _civ, sys) => ({
      have: sys && sys.workforce > 0 ? (100 * Math.min(sys.jobsAvailable, sys.workforce)) / sys.workforce : 0,
      need: 100,
    }),
  },
  {
    id: 'grand_wonder',
    title: 'Grand Wonder',
    goal: 'Build the Grand Wonder. It can be built from Age II.',
    reward: { lore: 500, faith: 100 },
    measure: (_ctx, civ) => ({ have: civ.wonderBuilt ? 1 : 0, need: 1 }),
  },
  {
    id: 'deep_coffers',
    title: 'Deep Coffers',
    goal: 'Hold 100,000 Gold in the treasury.',
    reward: { lore: 1000, faith: 100 },
    measure: (_ctx, civ) => ({ have: civ.gold, need: 100_000 }),
  },
  {
    id: 'big_city',
    title: 'Big City',
    goal: 'Grow to 5,000 residents. Zone densely and keep services ahead of your growth.',
    reward: { gold: 2000, faith: 100 },
    measure: (_ctx, civ) => ({ have: civ.population, need: 5000 }),
  },
  {
    id: 'great_metropolis',
    title: 'Ten Thousand Strong',
    goal: 'Grow to 10,000 residents. Build high-density apartments or Eco-Arcologies backed by farms and utilities.',
    reward: { gold: 5000, faith: 250, lore: 500 },
    measure: (_ctx, civ) => ({ have: civ.population, need: 10_000 }),
  },
];

export const MILESTONES: readonly MilestoneDef[] = RULES.map(({ id, title, goal, reward }) => ({
  id,
  title,
  goal,
  reward,
}));

/** Whole numbers for the progress bar. The goal is met exactly when `have` reaches `need`. */
function read(
  ctx: WorldContext,
  civ: Civilization,
  rule: Rule,
  sys: CitySystemsReport | undefined
): { have: number; need: number } {
  const { have: raw, need } = rule.measure(ctx, civ, sys);
  let have = Math.max(0, Math.min(need, Math.floor(raw)));
  const min = rule.minResidents;
  // A town still too small never shows a full bar: it fills with the population too.
  if (min !== undefined && civ.population < min) {
    have = Math.min(have, need - 1, Math.floor((need * civ.population) / min));
  }
  return { have, need };
}

export function getMilestoneProgress(ctx: WorldContext, civ: Civilization): MilestoneProgress[] {
  const sys = getLatestCitySystemsReport(ctx, civ.id);
  return RULES.map((rule, i) => {
    const def = MILESTONES[i];
    const earnedYear = civ.milestones?.[rule.id];
    const now = read(ctx, civ, rule, sys);
    return earnedYear === undefined ? { def, ...now } : { def, have: now.need, need: now.need, earnedYear };
  });
}

interface FaithOverflowHost {
  grantFaithWithOverflow?: (amount: number, reason?: string) => FaithGrantResult;
}

function payReward(
  ctx: WorldContext,
  civ: Civilization,
  reward: MilestoneDef['reward'],
  reason: string
): FaithGrantResult {
  civ.gold += reward.gold ?? 0;
  civ.knowledge += reward.lore ?? 0;
  // Faith is one pool, the player's. Update dynamic maxFaith before awarding, then preserve excess via soft overflow.
  if (reward.faith && civ.id === ctx.chosenCivId) {
    ctx.maxFaith = computeMaxFaith(ctx);
    const host = ctx as FaithOverflowHost;
    if (typeof host.grantFaithWithOverflow === 'function') {
      return host.grantFaithWithOverflow(reward.faith, reason);
    }
    return grantFaithWithOverflowOnContext(ctx, reward.faith);
  }
  return { addedToPool: 0, overflowGranted: 0, totalGranted: 0 };
}

/** Records newly met goals on the civ and pays their rewards. Returns what to announce, or null. */
export function stepMilestonesTick(ctx: WorldContext, civ: Civilization): MilestoneNotice | null {
  // Never checked: an old save or a new city. Credit what it already has, without rewards.
  const backfill = civ.milestones === undefined;
  const earned = (civ.milestones ??= {});
  const costlyDue = backfill || ctx.totalTicks % COSTLY_CHECK_EVERY_TICKS === 0;
  const sys = getLatestCitySystemsReport(ctx, civ.id);
  const ids: string[] = [];
  const prevMaxFaith = ctx.maxFaith;
  let addedToPool = 0;
  let overflowGranted = 0;
  let totalGranted = 0;

  for (const rule of RULES) {
    if (earned[rule.id] !== undefined) continue;
    if (rule.costly && (!costlyDue || civ.population < (rule.minResidents ?? 0))) continue;
    const { have, need } = read(ctx, civ, rule, sys);
    if (have < need) continue;
    earned[rule.id] = ctx.paceYear;
    ids.push(rule.id);
    if (!backfill) {
      if (civ.id === ctx.chosenCivId) ctx.maxFaith = computeMaxFaith(ctx);
      const grant = payReward(ctx, civ, rule.reward, `Milestone: ${rule.title}`);
      addedToPool += grant.addedToPool;
      overflowGranted += grant.overflowGranted;
      totalGranted += grant.totalGranted;
    }
  }

  if (ids.length === 0) return null;

  if (civ.id === ctx.chosenCivId) {
    ctx.maxFaith = computeMaxFaith(ctx);
  }
  const notice: MilestoneNotice = { civId: civ.id, ids, backfill };
  if (!backfill && civ.id === ctx.chosenCivId) {
    const maxFaithDelta = Math.max(0, ctx.maxFaith - prevMaxFaith);
    if (totalGranted > 0 || maxFaithDelta > 0) {
      NOTICE_FAITH_INFO.set(notice, {
        addedToPool,
        overflowGranted,
        totalGranted,
        maxFaithDelta,
        newMaxFaith: ctx.maxFaith,
      });
    }
  }
  return notice;
}
