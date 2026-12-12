/**
 * City milestones: one-time goals for the player's city that pay a reward.
 *
 * Every goal reads values the sim already keeps (civ fields, the last city-systems report, the last happiness report,
 * the transit line list), so checking them each world tick costs next to nothing. The one exception is fire and police
 * cover, which walks the map and is checked every few ticks.
 */
import type { Civilization, MilestoneNotice, WorldContext } from '../types.ts';
import { getLatestCitySystemsReport, type CitySystemsReport } from './citySystems.ts';
import { getCachedHappiness } from './happiness.ts';
import { getServiceCoverage } from './serviceCapacity.ts';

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
    reward: { gold: 2000 },
    measure: (_ctx, civ) => ({ have: civ.population, need: 5000 }),
  },
  {
    id: 'great_metropolis',
    title: 'Ten Thousand Strong',
    goal: 'Grow to 10,000 residents. Claim more land and build upward.',
    reward: { gold: 5000, faith: 150 },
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

function payReward(ctx: WorldContext, civ: Civilization, reward: MilestoneDef['reward']): void {
  civ.gold += reward.gold ?? 0;
  civ.knowledge += reward.lore ?? 0;
  // Faith is one pool, the player's. addFaith keeps it within its cap.
  if (reward.faith && civ.id === ctx.chosenCivId) ctx.addFaith(reward.faith);
}

/** Records newly met goals on the civ and pays their rewards. Returns what to announce, or null. */
export function stepMilestonesTick(ctx: WorldContext, civ: Civilization): MilestoneNotice | null {
  // Never checked: an old save or a new city. Credit what it already has, without rewards.
  const backfill = civ.milestones === undefined;
  const earned = (civ.milestones ??= {});
  const costlyDue = backfill || ctx.totalTicks % COSTLY_CHECK_EVERY_TICKS === 0;
  const sys = getLatestCitySystemsReport(ctx, civ.id);
  const ids: string[] = [];

  for (const rule of RULES) {
    if (earned[rule.id] !== undefined) continue;
    if (rule.costly && (!costlyDue || civ.population < (rule.minResidents ?? 0))) continue;
    const { have, need } = read(ctx, civ, rule, sys);
    if (have < need) continue;
    earned[rule.id] = ctx.paceYear;
    ids.push(rule.id);
    if (!backfill) payReward(ctx, civ, rule.reward);
  }

  return ids.length > 0 ? { civId: civ.id, ids, backfill } : null;
}
