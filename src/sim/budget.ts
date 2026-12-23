/**
 * City budget rules (pure, no world access): separate residential / commercial / industrial tax rates and the
 * per-service funding sliders of the budget panel.
 *
 * Taxes. The three sector rates live in `Civilization.taxPolicy` (sim/macroFinance.ts, saved since the split-tax
 * schedule). A civ without a policy pays one flat `taxRate`; the first time the player moves a sector slider the
 * policy is created with all three rates at the old flat rate (`normalizeTaxPolicy`), which is the old-save
 * migration. Bounds are TAX_RATE_MIN..TAX_RATE_MAX (4..16 %, the bounds the rest of the game already clamps to).
 * [review-fix] Both tax paths share one income rule (macroFinance.ts computeFlatTaxGoldPerTick /
 * computeSplitTaxGoldPerTick: the same base, split into sector shares, and the same collection curve), so a flat rate
 * and the same rate on all three sliders earn the same. The Homes & rent and Jobs needs follow the rates on both paths.
 * Once a civ has a split policy three curves apply:
 *   - demand (`taxDemandPull`): 9 % is neutral; lower tax lifts zone demand with diminishing returns (at most +14),
 *     higher tax drains it, faster as it climbs (at most -18). Applied per sector in civAi computeDetailedRciDemand.
 *   - happiness (`taxHappinessDelta`): the "Homes & rent" need moves by +6 at most (cheap) to -12 at most (dear),
 *     on a household-weighted rate (residential 60 %, commercial 25 %, industrial 15 %).
 *   - revenue (`taxRevenueFactor`): up to 12 % every point is collected; above it some of each extra point goes
 *     unpaid, so revenue (rate x factor) keeps rising to the top of the slider but flattens (each point above 12 %
 *     earns a little less than the one before; 16 % earns about 19 % more than 13 %). [review-fix] E: it used to peak
 *     at 13 % and fall after, which made 14-16 % a trap (less income AND slower growth).
 *   - growth (`taxGrowthMult`, `taxHousingTurn`): [review-fix] E2. Exactly 1 at 9 % (the default pace is the old one). Away
 *     from 9 % the move-in speed moves 2 % per point of a growth-weighted rate (homes 40 %, shops 30 %, factories 30 %),
 *     and above 9 % the auto-builder also skips some housing turns (`TAX_HOUSING_CFG`). [review-fix] E3: below 9 % the
 *     player's auto-builder adds a mine before its next home while stone is short (`taxWantsStoneMine`) and on some
 *     plans a new home does not use up the plan (`taxExtraBuildTurn`); a low-tax city used to starve of stone (it sat
 *     at its housing cap, every plan went to homes, the stone makers never got a turn) and ended smaller than at 9 %.
 *     [review-fix] T: at EVERY rate the player's auto-builder holds a second mine while stone is short
 *     (`playerStoneMineCap`); a 9 % city's size used to hang on whether a duplicate mine wish happened early. A cut on
 *     shops or factories alone is a jobs and income lever, not a growth lever (`taxBusinessOnlyCut`, said in the
 *     budget panel): people only come when there are homes, and shop and factory demand is already at its ceiling in
 *     a city with far more workers than jobs. Measured numbers: HANDOVER_2026-12-12 gotcha "Tax curve".
 * At or below 12 % the revenue factor is exactly 1.
 *
 * Funding. `Civilization.serviceFunding` holds 0..150 % per service (undefined = all 100 %, identical to before).
 * Each service has an upkeep per building at 100 %; the player pays the whole line with the
 * city's other running costs (sim/runningCosts.ts). Rivals pay only for funding above 100 % (`fundingCostPerTick`). Funding scales effects through `fundingEffect` (0 % -> 0.4,
 * 50 % -> 0.7, 100 % -> 1, 150 % -> 1.3): station reach and strength through the department budget multiplier
 * (`serviceFundingDeptMult`, read by constants.ts getDepartmentBudgetMult; [review-fix] each slider drives its own
 * service when the caller names it, and Transit no longer changes road capacity), responder speed, dispatch delay and
 * fleet size (sim/emergencyResponse.ts), and the Safety / Health / Green space / Commute needs, scaled by how many of
 * that service's buildings the city has (`serviceNeedCoverage`: no buildings, no bonus and no penalty).
 */
import type {
  Civilization,
  DepartmentBudgetId,
  ServiceFunding,
  ServiceFundingId,
  StructureType,
  TaxPolicy,
  UnitRole,
} from '../types.ts';

export const SERVICE_FUNDING_IDS: readonly ServiceFundingId[] = [
  'education',
  'transit',
  'police',
  'fire',
  'health',
  'parks',
];

export const FUNDING_MIN_PCT = 0;
export const FUNDING_MAX_PCT = 150;
export const FUNDING_DEFAULT_PCT = 100;
export const FUNDING_STEP_PCT = 5;
/** Below this a service shows a visible problem (dry parks, slow responders, ...). */
export const FUNDING_LOW_PCT = 50;
/** At or above this bus and tram lines get an express vehicle. */
export const EXPRESS_TRANSIT_PCT = 120;

export const TAX_RATE_MIN = 4;
export const TAX_RATE_MAX = 16;
export const TAX_NEUTRAL_RATE = 9;
/** Largest lift and drain the tax curve gives a zone's demand (same bounds as the old linear term). */
export const TAX_DEMAND_MAX_LIFT = 14;
export const TAX_DEMAND_MAX_DRAIN = 18;
/** Largest lift and drop the tax curve gives the Homes & rent need. */
export const TAX_HAPPINESS_MAX_LIFT = 6;
export const TAX_HAPPINESS_MAX_DROP = 16; // [review-fix] was 12: high taxes now cost visible mood
/** Revenue is fully collected up to this rate; avoidance grows above it. */
export const TAX_FULL_COLLECTION_RATE = 12;

export interface ServiceFundingDef {
  id: ServiceFundingId;
  label: string;
  icon: string;
  /** Gold per tick per building (per line for transit) at 100 %; the slider scales it. */
  upkeepPerUnit: number;
  /** What the slider does, in plain words. */
  what: string;
}

// [review-fix] Upkeep raised about 1.7x so cutting a service saves real money and boosting it costs real money (the old
// scale made 0 % nearly free savings and 150 % a nearly free boost). Each `what` says exactly what the slider moves.
export const SERVICE_FUNDING_DEFS: Record<ServiceFundingId, ServiceFundingDef> = {
  education: {
    id: 'education',
    label: 'Schools',
    icon: '🎓',
    upkeepPerUnit: 2.0,
    what: 'Teachers and books: how far schools, libraries and universities reach, how many students they train, and how fast the city learns new things.',
  },
  transit: {
    id: 'transit',
    label: 'Transit',
    icon: '🚌',
    upkeepPerUnit: 1.6,
    what: 'Bus, tram and rail service: how happy commuters are with it (Commute need). At 120% or more every bus and tram line runs one extra express vehicle. Road capacity is not affected.',
  },
  police: {
    id: 'police',
    label: 'Police',
    icon: '🚓',
    upkeepPerUnit: 2.4,
    what: 'Patrols and squad cars: how far precincts reach, how fast police answer a crime, and how safe residents feel.',
  },
  fire: {
    id: 'fire',
    label: 'Fire',
    icon: '🚒',
    upkeepPerUnit: 2.4,
    what: 'Crews and engines: how far fire stations reach, how fast engines reach a fire, and how safe residents feel.',
  },
  health: {
    id: 'health',
    label: 'Health',
    icon: '🚑',
    upkeepPerUnit: 2.8,
    what: 'Hospitals and ambulances: hospital reach, how fast ambulances arrive, and below 50% more people fall ill (civic health drops).',
  },
  parks: {
    id: 'parks',
    label: 'Parks',
    icon: '🌳',
    upkeepPerUnit: 0.5,
    what: 'Gardeners and watering. Below 50% the lawns dry out and weeds grow, and residents enjoy them less.',
  },
};

export type ServiceBuildingCounts = Record<ServiceFundingId, number>;

export function emptyServiceCounts(): ServiceBuildingCounts {
  return { education: 0, transit: 0, police: 0, fire: 0, health: 0, parks: 0 };
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** A funding value as stored: a whole percent in FUNDING_MIN_PCT..FUNDING_MAX_PCT (non-numbers become 100). */
export function normalizeFundingPct(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return FUNDING_DEFAULT_PCT;
  return clamp(Math.round(v), FUNDING_MIN_PCT, FUNDING_MAX_PCT);
}

export function createDefaultServiceFunding(): ServiceFunding {
  return { education: 100, transit: 100, police: 100, fire: 100, health: 100, parks: 100 };
}

/** Validates a saved funding record. Anything that is not an object loads as undefined (all services at 100 %). */
export function normalizeServiceFunding(raw: unknown): ServiceFunding | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const src = raw as Partial<Record<ServiceFundingId, unknown>>;
  const out = createDefaultServiceFunding();
  for (const id of SERVICE_FUNDING_IDS) out[id] = normalizeFundingPct(src[id]);
  return out;
}

export function cloneServiceFunding(f: ServiceFunding | undefined): ServiceFunding | undefined {
  return f ? { ...f } : undefined;
}

/** Funding of one service for a civ, in percent (100 when the civ never touched the sliders). */
export function fundingPct(civ: Pick<Civilization, 'serviceFunding'> | undefined, id: ServiceFundingId): number {
  const f = civ?.serviceFunding;
  return f ? normalizeFundingPct(f[id]) : FUNDING_DEFAULT_PCT;
}

/** How strongly a service works at a funding level: 0 % -> 0.4, 50 % -> 0.7, 100 % -> 1, 150 % -> 1.3 (linear). */
export function fundingEffect(pct: number): number {
  return 0.4 + (0.6 * clamp(pct, FUNDING_MIN_PCT, FUNDING_MAX_PCT)) / 100;
}

/** [review-fix] How strongly one service works at this civ's funding (fundingEffect); exactly 1 for a civ without sliders. */
export function serviceFundingMult(civ: Pick<Civilization, 'serviceFunding'> | undefined, id: ServiceFundingId): number {
  return civ?.serviceFunding ? fundingEffect(fundingPct(civ, id)) : 1;
}

/**
 * Extra multiplier the service sliders put on a department budget (constants.ts getDepartmentBudgetMult). [review-fix]
 * Pass `service` to get that one slider (police vs fire, education vs health): every caller that knows which service it
 * is asking about should. Without it the shared departments fall back to the average of their two sliders (old
 * callers). Roads & Transit is 1: the Transit slider no longer changes road capacity (it moves the Commute need and
 * express service instead). Exactly 1 for a civ without sliders.
 */
export function serviceFundingDeptMult(
  civ: Pick<Civilization, 'serviceFunding'> | undefined,
  dept: DepartmentBudgetId,
  service?: ServiceFundingId
): number {
  if (!civ?.serviceFunding) return 1;
  switch (dept) {
    case 'firePolice':
      if (service === 'fire' || service === 'police') return serviceFundingMult(civ, service);
      return (fundingEffect(fundingPct(civ, 'fire')) + fundingEffect(fundingPct(civ, 'police'))) / 2;
    case 'educationHealth':
      if (service === 'education' || service === 'health') return serviceFundingMult(civ, service);
      return (fundingEffect(fundingPct(civ, 'education')) + fundingEffect(fundingPct(civ, 'health'))) / 2;
    default:
      return 1;
  }
}

// [review-fix] Building counts per civ for the needs (applyBudgetToNeeds). Written by budgetSystem.ts
// getServiceBuildingCounts (the budget tick refreshes them); keyed by the civ object, so worlds never mix. Not saved.
const KNOWN_COUNTS = new WeakMap<object, ServiceBuildingCounts>();

export function setKnownServiceCounts(civ: object, counts: ServiceBuildingCounts): void {
  KNOWN_COUNTS.set(civ, counts);
}

export function getKnownServiceCounts(civ: object): ServiceBuildingCounts | undefined {
  return KNOWN_COUNTS.get(civ);
}

/** Buildings (lines for transit) at which a service's need effect is full; fewer buildings scale it down. */
export const SERVICE_NEED_FULL_COUNT: Record<ServiceFundingId, number> = {
  education: 2,
  transit: 2,
  police: 2,
  fire: 2,
  health: 1,
  parks: 6,
};

/** 0..1: how much of a service's need effect applies for the buildings the city has (0 with none). */
export function serviceNeedCoverage(id: ServiceFundingId, count: number): number {
  const n = Math.max(0, Number.isFinite(count) ? count : 0);
  return Math.min(1, n / SERVICE_NEED_FULL_COUNT[id]);
}

/**
 * How far the funding sliders move the services' cost from its 100 % level, in gold per tick: for every service, its
 * buildings x upkeep per building x (funding - 100 %). Negative below 100 %. Zero for a civ without sliders.
 */
export function fundingCostPerTick(funding: ServiceFunding | undefined, counts: ServiceBuildingCounts): number {
  if (!funding) return 0;
  let cost = 0;
  for (const id of SERVICE_FUNDING_IDS) {
    const n = Math.max(0, counts[id] ?? 0);
    if (n === 0) continue;
    cost += n * SERVICE_FUNDING_DEFS[id].upkeepPerUnit * ((normalizeFundingPct(funding[id]) - 100) / 100);
  }
  return Number(cost.toFixed(2));
}

/** Gold per tick one service costs at a funding level (its full line, not the difference), for the panel. */
export function serviceLineCost(id: ServiceFundingId, pct: number, count: number): number {
  return Number((Math.max(0, count) * SERVICE_FUNDING_DEFS[id].upkeepPerUnit * (normalizeFundingPct(pct) / 100)).toFixed(2));
}

// ---- taxes ----------------------------------------------------------------------------------------------------

/** Demand points a sector tax rate gives its zone: + below 9 % (diminishing), - above it (growing), clamped. */
export function taxDemandPull(rate: number): number {
  const r = clamp(Number.isFinite(rate) ? rate : TAX_NEUTRAL_RATE, TAX_RATE_MIN, TAX_RATE_MAX);
  const d = TAX_NEUTRAL_RATE - r;
  const v =
    d >= 0
      ? TAX_DEMAND_MAX_LIFT * (1 - Math.exp(-d / 2.5))
      : -TAX_DEMAND_MAX_DRAIN * (1 - Math.exp(d / 3.5));
  return clamp(v, -TAX_DEMAND_MAX_DRAIN, TAX_DEMAND_MAX_LIFT);
}

/** Household-weighted tax rate (residential counts most: people feel their own rate first). */
export function householdTaxRate(policy: Pick<TaxPolicy, 'residentialTaxPct' | 'commercialTaxPct' | 'industrialTaxPct'>): number {
  return policy.residentialTaxPct * 0.6 + policy.commercialTaxPct * 0.25 + policy.industrialTaxPct * 0.15;
}

/** Points the "Homes & rent" need moves for a tax schedule: at most +6 when taxes are low, -12 when they are high. */
export function taxHappinessDelta(
  policy: Pick<TaxPolicy, 'residentialTaxPct' | 'commercialTaxPct' | 'industrialTaxPct'>
): number {
  const r = clamp(householdTaxRate(policy), TAX_RATE_MIN, TAX_RATE_MAX);
  const d = TAX_NEUTRAL_RATE - r;
  const v =
    d >= 0
      ? TAX_HAPPINESS_MAX_LIFT * (1 - Math.exp(-d / 3))
      : -TAX_HAPPINESS_MAX_DROP * (1 - Math.exp(d / 4));
  return clamp(v, -TAX_HAPPINESS_MAX_DROP, TAX_HAPPINESS_MAX_LIFT);
}

// [review-fix] E: revenue rises over the whole slider (no Laffer peak inside 4..16 %), flatter above 12 %.
/** Revenue points each rate point above TAX_FULL_COLLECTION_RATE earns at first (0.95), and how fast that slips. */
export const TAX_TOP_POINT_YIELD = 0.95;
export const TAX_TOP_POINT_SLIP = 0.025;

/** Relative revenue at a rate (rate x collected share): equal to the rate up to 12 %, then 12 + 0.95x - 0.025x^2. */
export function taxRevenueIndex(rate: number): number {
  const r = clamp(Number.isFinite(rate) ? rate : TAX_NEUTRAL_RATE, TAX_RATE_MIN, TAX_RATE_MAX);
  if (r <= TAX_FULL_COLLECTION_RATE) return r;
  const x = r - TAX_FULL_COLLECTION_RATE;
  return TAX_FULL_COLLECTION_RATE + TAX_TOP_POINT_YIELD * x - TAX_TOP_POINT_SLIP * x * x;
}

/** Share of the nominal tax actually collected at a rate: 1 up to 12 %, then a little less (0.96 at 16 %). */
export function taxRevenueFactor(rate: number): number {
  const r = clamp(Number.isFinite(rate) ? rate : TAX_NEUTRAL_RATE, TAX_RATE_MIN, TAX_RATE_MAX);
  if (r <= TAX_FULL_COLLECTION_RATE) return 1;
  return taxRevenueIndex(r) / r;
}
// [/review-fix]

// [review-fix] ---- one tax schedule for both paths ------------------------------------------------------------------

/** Business-weighted rate (shops 60 %, factories 40 %): what employers feel. */
export function businessTaxRate(policy: Pick<TaxPolicy, 'commercialTaxPct' | 'industrialTaxPct'>): number {
  return policy.commercialTaxPct * 0.6 + policy.industrialTaxPct * 0.4;
}

/**
 * The R/C/I rates a civ actually pays: its split policy, or its flat `taxRate` on all three sectors (AI civs and a
 * player who never opened the budget panel). Undefined when the civ has neither.
 */
export function effectiveTaxSchedule(
  civ: Pick<Civilization, 'taxPolicy'> & { taxRate?: number }
): Pick<TaxPolicy, 'residentialTaxPct' | 'commercialTaxPct' | 'industrialTaxPct'> | undefined {
  if (civ.taxPolicy) return civ.taxPolicy;
  if (typeof civ.taxRate !== 'number' || !Number.isFinite(civ.taxRate)) return undefined;
  const r = clamp(Math.round(civ.taxRate), TAX_RATE_MIN, TAX_RATE_MAX);
  return { residentialTaxPct: r, commercialTaxPct: r, industrialTaxPct: r };
}

/** Largest lift and drop business taxes give the Jobs need (employers hire less when taxed hard). */
export const TAX_JOBS_MAX_LIFT = 4;
export const TAX_JOBS_MAX_DROP = 10;

/** Points the Jobs need moves for the business rate: +1 a point below 8 % (at most +4), -2.5 a point above 12 % (at most -10). */
export function taxJobsDelta(policy: Pick<TaxPolicy, 'commercialTaxPct' | 'industrialTaxPct'>): number {
  const b = clamp(businessTaxRate(policy), TAX_RATE_MIN, TAX_RATE_MAX);
  if (b < 8) return Math.min(TAX_JOBS_MAX_LIFT, 8 - b);
  if (b > 12) return -Math.min(TAX_JOBS_MAX_DROP, (b - 12) * 2.5);
  return 0;
}

// [review-fix] E2: taxes act on how fast housing gets BUILT, not (much) on how fast people move in. A city's population
// sits on its housing cap, so the move-in speed barely matters; what sets growth is how early and how often the
// auto-builder adds homes (civAi.ts chooseAiBuild `nearCap` / `housingTurn`). Below the neutral rate it looks further
// ahead (builds homes before the city is full); above it, it skips some housing turns. At the neutral schedule
// (9 % on all three sliders) every effect here is exactly zero / one, so the default city plays exactly as before.
/** Weighted distance from the neutral rate (homes 40 %, shops 30 %, factories 30 %); exactly 0 when all three are 9 %. */
export function growthTaxOffset(policy: Pick<TaxPolicy, 'residentialTaxPct' | 'commercialTaxPct' | 'industrialTaxPct'>): number {
  const d = (v: number): number => clamp(Number.isFinite(v) ? v : TAX_NEUTRAL_RATE, TAX_RATE_MIN, TAX_RATE_MAX) - TAX_NEUTRAL_RATE;
  return d(policy.residentialTaxPct) * 0.4 + d(policy.commercialTaxPct) * 0.3 + d(policy.industrialTaxPct) * 0.3;
}

/** Growth-weighted rate: homes feel their own tax most; shops and factories hire (and so draw people) less when taxed. */
export function growthTaxRate(policy: Pick<TaxPolicy, 'residentialTaxPct' | 'commercialTaxPct' | 'industrialTaxPct'>): number {
  return TAX_NEUTRAL_RATE + growthTaxOffset(policy);
}

/**
 * Tax growth knobs (per point of growth-weighted rate away from 9 %):
 *   - lookaheadPerPoint: below 9 %, the auto-builder wants new homes once the population is within this share of
 *     itself per point of the housing cap. OFF (0): measured (captures/followups/e2, 8 seeds, 4 pace years, all three
 *     at 4 %) it makes low taxes WORSE: 0.006 -> -17 %, 0.002 -> -9 %, 0.0008 -> -10 % vs 9 % (0 -> -9 %). The player
 *     builds one thing per plan, so extra housing turns crowd out the other builds the city needs.
 *   - skipPerPoint: above 9 %, this share of housing turns per point is skipped (16 %: 7 points), floored at minTurnShare.
 *   - moveInSlope: the move-in speed changes by this much per point (gentle; 1 at 9 %).
 *   [review-fix] E3, the low-tax side (player only; computer civs already place up to 3 builds a plan). Measured
 *   (8 seeds, 4 pace years, all three at 4 %, before this fix): a low-tax city fills its homes faster, sits at its
 *   housing cap on more plans (about 60 % vs 48 % of ticks), so its one build a plan goes to homes; the stone makers
 *   further down the wishlist (a second mine, factories, a recycling centre) never get a turn, stone sits below the 22
 *   an apartment needs on 33-79 % of ticks (about 1 % at 9 %), the builder falls back to small townhouses and the city
 *   ends about 9 % smaller than at 9 %. Both rules count growth-weighted points below 9 % past `lowTaxDeadZone`:
 *   - lowTaxDeadZone: points below 9 % that change nothing here (1.5: a cut on shops or factories alone, which would
 *     otherwise earn about as much as 9 % AND grow bigger, i.e. free money).
 *   - extraBuildPerPoint: on this share of plans per point (capped at 1) a new home does not use up the plan; the
 *     builder then places one non-housing build in the same plan (homes 4 %: 30 % of plans; all three 4 %: all).
 *   - extraMinesPerPoint / stoneShortAt: while stone is below stoneShortAt (an apartment's stone gate), the builder
 *     adds a mine before its next home, up to 1 + ceil(points x extraMinesPerPoint) mines (homes 4 %: 2; all 4 %: 3).
 *   [review-fix] E4, a cut on shops or factories alone: the shop and factory demand lift is real but invisible, because
 *   an auto-built city has far more workers than jobs, so their demand already sits at the 98 cap at any tax. So the
 *   player's auto-builder also grows the cheap sector directly: for every `1 / sectorExtraPerPoint` points the sector's
 *   own rate is under 9 % it may hold one more copy of each shop kind (market, tavern, bank, emporium) or factory kind
 *   (workshop, forge, factory, lumber camp), after everything else on its wishlist and only while stone is not short
 *   (`taxSectorExtraCopies`). Income still drops (the extra jobs move more of the business tax base into the sector
 *   taxed at the lower rate). (The stone shortage such a cut used to cause is covered by `baseStoneMines`.)
 */
export const TAX_HOUSING_CFG = {
  lookaheadPerPoint: 0,
  skipPerPoint: 0.035,
  minTurnShare: 0.3,
  moveInSlope: 0.02,
  extraBuildPerPoint: 0.6, // [review-fix] E3
  stoneShortAt: 22, // [review-fix] E3
  extraMinesPerPoint: 0.4, // [review-fix] E3
  lowTaxDeadZone: 1.5, // [review-fix] E3
  sectorExtraPerPoint: 0.4, // [review-fix] E4
  // [review-fix] T: mines the player's auto-builder holds at ANY rate while stone is short (0 = the old rule: only the
  // low-tax extra mines). At 9 % the wishlist wanted one mine, and a city's size hung on whether a duplicate wish
  // placed a second one early (see taxWantsStoneMine).
  baseStoneMines: 2,
};

/** How fast people move in at a tax schedule (the population step's fill speed, civAi.ts): exactly 1 at 9 %. */
export function taxGrowthMult(policy: Pick<TaxPolicy, 'residentialTaxPct' | 'commercialTaxPct' | 'industrialTaxPct'>): number {
  const off = growthTaxOffset(policy);
  if (off === 0) return 1;
  return clamp(1 - off * TAX_HOUSING_CFG.moveInSlope, 0.75, 1.2);
}

/** Extra people of look-ahead before the auto-builder wants homes (civAi.ts nearCap): 0 at or above 9 %. */
export function taxHousingLookahead(
  policy: Pick<TaxPolicy, 'residentialTaxPct' | 'commercialTaxPct' | 'industrialTaxPct'>,
  population: number
): number {
  const off = growthTaxOffset(policy);
  if (off >= 0) return 0;
  return Math.max(0, population) * -off * TAX_HOUSING_CFG.lookaheadPerPoint;
}

/** Share of plans on which the auto-builder may add homes: 1 at or below 9 %, falling above it. */
export function taxHousingTurnShare(policy: Pick<TaxPolicy, 'residentialTaxPct' | 'commercialTaxPct' | 'industrialTaxPct'>): number {
  const off = growthTaxOffset(policy);
  if (off <= 0) return 1;
  return Math.max(TAX_HOUSING_CFG.minTurnShare, 1 - off * TAX_HOUSING_CFG.skipPerPoint);
}

/**
 * Whether plan number `planIndex` is a housing turn at this schedule: evenly spread, deterministic (no randomness),
 * always true at or below 9 %.
 */
export function taxHousingTurn(
  policy: Pick<TaxPolicy, 'residentialTaxPct' | 'commercialTaxPct' | 'industrialTaxPct'>,
  planIndex: number
): boolean {
  const share = taxHousingTurnShare(policy);
  if (share >= 1) return true;
  const k = Math.max(0, Math.floor(planIndex));
  return Math.floor((k + 1) * share) > Math.floor(k * share);
}
// [/review-fix]

// [review-fix] E3
/** Share of the player's plans on which a new home leaves room for one more (non-housing) build: 0 at or above 9 %. */
export function taxExtraBuildShare(policy: Pick<TaxPolicy, 'residentialTaxPct' | 'commercialTaxPct' | 'industrialTaxPct'>): number {
  const pts = lowTaxBuildPoints(policy);
  if (pts <= 0) return 0;
  return Math.min(1, pts * TAX_HOUSING_CFG.extraBuildPerPoint);
}

/** Growth-weighted points below 9 % past the dead zone (0 at or above 9 %, and for a cut on shops or factories alone). */
export function lowTaxBuildPoints(policy: Pick<TaxPolicy, 'residentialTaxPct' | 'commercialTaxPct' | 'industrialTaxPct'>): number {
  const off = growthTaxOffset(policy);
  if (off >= 0) return 0;
  const pts = -off - TAX_HOUSING_CFG.lowTaxDeadZone;
  return pts > 1e-9 ? pts : 0; // float noise at the edge of the dead zone counts as 0
}

/**
 * Whether plan number `planIndex` gets the low-tax extra build (a home placed on it does not end the plan): evenly
 * spread, deterministic, never at or above 9 %.
 */
export function taxExtraBuildTurn(
  policy: Pick<TaxPolicy, 'residentialTaxPct' | 'commercialTaxPct' | 'industrialTaxPct'>,
  planIndex: number
): boolean {
  const share = taxExtraBuildShare(policy);
  if (share <= 0) return false;
  if (share >= 1) return true;
  const k = Math.max(0, Math.floor(planIndex));
  return Math.floor((k + 1) * share) > Math.floor(k * share);
}
// [/review-fix]

// [review-fix] E3
/**
 * Below 9 %, mines the player's auto-builder may hold beyond its usual one while stone is short (0 at or above 9 %):
 * `extraMinesPerPoint` per point of growth-weighted rate, rounded up.
 */
export function taxExtraMines(policy: Pick<TaxPolicy, 'residentialTaxPct' | 'commercialTaxPct' | 'industrialTaxPct'>): number {
  const pts = lowTaxBuildPoints(policy);
  if (pts <= 0) return 0;
  return Math.ceil(pts * TAX_HOUSING_CFG.extraMinesPerPoint - 1e-9);
}

/**
 * [review-fix] T: how many mines (finished or under construction) the player's auto-builder holds while stone is short:
 * `baseStoneMines` (2) at every rate, more below 9 % (1 + taxExtraMines: homes 4 %: 2, all three 4 %: 3).
 */
export function playerStoneMineCap(
  policy: Pick<TaxPolicy, 'residentialTaxPct' | 'commercialTaxPct' | 'industrialTaxPct'>
): number {
  const extra = taxExtraMines(policy);
  return Math.max(TAX_HOUSING_CFG.baseStoneMines, extra > 0 ? 1 + extra : 0);
}

/**
 * Whether a player city that is short of stone (below an apartment's 22) should add a mine before its next home.
 * [review-fix] T: at every rate (up to `playerStoneMineCap`), not only below 9 %. Measured (8 seeds, 4 pace years, 9 %
 * on all three): with one mine wished the end population was a coin flip on whether a duplicate wish placed a second
 * mine early (3379-3709 people with one mine, 4147-4190 with two).
 */
export function taxWantsStoneMine(
  policy: Pick<TaxPolicy, 'residentialTaxPct' | 'commercialTaxPct' | 'industrialTaxPct'>,
  stone: number,
  mines: number
): boolean {
  return stone < TAX_HOUSING_CFG.stoneShortAt && mines < playerStoneMineCap(policy);
}
// [/review-fix]

// [review-fix] T
/**
 * Whether the schedule cuts shops or factories below 9 % while homes stay at 9 % or more and the cut is too small to
 * reach the low-tax build rules (inside `lowTaxDeadZone`). Such a cut is a jobs and income lever, not a growth lever:
 * people only arrive when there are homes, and the shop and factory demand it lifts is already at its ceiling in a
 * city with far more workers than jobs (measured: HANDOVER "Tax curve"). The budget panel says so.
 */
export function taxBusinessOnlyCut(
  policy: Pick<TaxPolicy, 'residentialTaxPct' | 'commercialTaxPct' | 'industrialTaxPct'>
): boolean {
  return (
    policy.residentialTaxPct >= TAX_NEUTRAL_RATE &&
    (policy.commercialTaxPct < TAX_NEUTRAL_RATE || policy.industrialTaxPct < TAX_NEUTRAL_RATE) &&
    lowTaxBuildPoints(policy) === 0
  );
}
// [/review-fix]

// [review-fix] E4
/** The structures the player's auto-builder adds more of when the tax on their sector is cut (both are zone-category matches). */
export const TAX_SECTOR_KINDS: Record<'commercial' | 'industrial', readonly StructureType[]> = {
  commercial: ['market', 'tavern', 'bank', 'emporium'],
  industrial: ['workshop', 'forge', 'factory', 'lumber_camp'],
};

/**
 * Extra copies of each shop kind (commercial) or factory kind (industrial) the player's auto-builder may hold when the
 * sector's own rate is under 9 %: floor(points x `sectorExtraPerPoint`), so 4 % gives 2, 6 % gives 1, 7 % and up
 * nothing. Zero at or above 9 %, so the default city is unchanged.
 */
export function taxSectorExtraCopies(
  policy: Pick<TaxPolicy, 'commercialTaxPct' | 'industrialTaxPct'>,
  sector: 'commercial' | 'industrial'
): number {
  const raw = sector === 'commercial' ? policy.commercialTaxPct : policy.industrialTaxPct;
  const rate = clamp(Number.isFinite(raw) ? raw : TAX_NEUTRAL_RATE, TAX_RATE_MIN, TAX_RATE_MAX);
  return Math.max(0, Math.floor((TAX_NEUTRAL_RATE - rate) * TAX_HOUSING_CFG.sectorExtraPerPoint + 1e-9));
}
// [/review-fix]

/** Plain-language line for a sector tax slider. */
export function taxSliderLine(sector: 'residential' | 'commercial' | 'industrial', rate: number): string {
  const zone = sector === 'residential' ? 'homes' : sector === 'commercial' ? 'shops and offices' : 'factories';
  const pull = Math.round(taxDemandPull(rate));
  const demand =
    pull > 0
      ? `more ${zone} want to move in (+${pull} demand)`
      : pull < 0
        ? `fewer ${zone} want to move in (${pull} demand)`
        : `demand for ${zone} is unchanged`;
  const collect =
    taxRevenueFactor(rate) < 0.999
      ? `; about ${Math.max(1, Math.round((1 - taxRevenueFactor(rate)) * 100))}% of it goes unpaid, so each point up here earns a little less (but still more)` // [review-fix] E
      : '';
  return `${rate}%: ${demand}${collect}.`;
}

// ---- service effects --------------------------------------------------------------------------------------------

/** 0 (green) .. 1 (brown and weedy): how dry the parks look at a Parks funding level (0 at 50 % or more). */
export function parkDryness(pct: number): number {
  const p = clamp(pct, FUNDING_MIN_PCT, FUNDING_MAX_PCT);
  return p >= FUNDING_LOW_PCT ? 0 : (FUNDING_LOW_PCT - p) / FUNDING_LOW_PCT;
}

/** Dryness rounded to the 0..4 steps the renderer redraws on (so a slider drag does not rebuild chunks every %). */
export function parkDrynessBucket(pct: number): number {
  const d = parkDryness(pct);
  return d <= 0 ? 0 : Math.max(1, Math.round(d * 4));
}

/** Extra express vehicles a bus or tram line runs at this civ's Transit funding (1 at 120 % or more). */
export function expressExtraVehicles(civ: Pick<Civilization, 'serviceFunding'> | undefined, mode: string): number {
  if (mode !== 'bus' && mode !== 'tram') return 0;
  return fundingPct(civ, 'transit') >= EXPRESS_TRANSIT_PCT ? 1 : 0;
}

/** Plain-language consequences of the current funding (one line per service that is visibly short or boosted). */
export function fundingNotes(
  civ: Pick<Civilization, 'serviceFunding'> | undefined,
  counts?: Partial<ServiceBuildingCounts>
): string[] {
  if (!civ?.serviceFunding) return [];
  const has = (id: ServiceFundingId): boolean => counts === undefined || (counts[id] ?? 0) > 0;
  const out: string[] = [];
  const p = (id: ServiceFundingId): number => fundingPct(civ, id);
  if (p('parks') < FUNDING_LOW_PCT && has('parks')) {
    out.push(`Parks are dry and weedy because funding is ${p('parks')}%. Raise Parks to 50% or more to green them again.`);
  }
  if (p('police') < FUNDING_LOW_PCT && has('police')) {
    out.push(`Police answer crimes slowly and patrol less because funding is ${p('police')}%.`);
  }
  if (p('fire') < FUNDING_LOW_PCT && has('fire')) {
    out.push(`Fire engines are slow and stations reach less far because funding is ${p('fire')}%.`);
  }
  if (p('health') < FUNDING_LOW_PCT && has('health')) {
    out.push(`Ambulances are slow and more people fall ill because Health funding is ${p('health')}%.`);
  }
  if (p('education') < FUNDING_LOW_PCT && has('education')) {
    out.push(`Schools reach fewer homes and the city learns slower because funding is ${p('education')}%.`);
  }
  if (p('transit') < FUNDING_LOW_PCT && has('transit')) {
    out.push(`Buses and trams run rarely and commuters are unhappy because Transit funding is ${p('transit')}%.`); // [review-fix]
  }
  if (p('transit') >= EXPRESS_TRANSIT_PCT && has('transit')) {
    out.push(`Transit runs express service (one extra vehicle on every bus and tram line) because funding is ${p('transit')}%.`);
  }
  return out;
}

/** One line under a funding slider: what the current setting does. */
export function fundingSliderLine(id: ServiceFundingId, pct: number): string {
  const eff = fundingEffect(pct);
  const pctEff = Math.round(eff * 100);
  switch (id) {
    case 'parks':
      return pct < FUNDING_LOW_PCT ? `${pct}%: lawns dry out and weeds grow.` : `${pct}%: lawns are green and tended.`;
    case 'transit': // [review-fix] transit funding moves the Commute need and express service, not stop reach
      return pct >= EXPRESS_TRANSIT_PCT
        ? `${pct}%: express service, one extra bus or tram per line; service at ${pctEff}%.`
        : `${pct}%: buses and trams run at ${pctEff}% of normal service.`;
    case 'police':
      return `${pct}%: precincts work at ${pctEff}%; squad cars drive at ${pctEff}% speed.`;
    case 'fire':
      return `${pct}%: stations work at ${pctEff}%; engines drive at ${pctEff}% speed.`;
    case 'health':
      return `${pct}%: hospitals work at ${pctEff}%; ambulances drive at ${pctEff}% speed${pct < FUNDING_LOW_PCT ? ', and more people fall ill (civic health drops)' : ''}.`;
    case 'education':
      return `${pct}%: schools work at ${pctEff}% (reach and learning).`;
    default:
      return `${pct}%.`;
  }
}

/** Minimal shape of a happiness need this module adjusts (happiness.ts HappinessNeed). */
export interface BudgetNeed {
  id: string;
  score: number;
  detail: string;
}

/**
 * Applies the tax curve and the funding sliders to the happiness needs (happiness.ts computeHappiness). [review-fix]
 *  - Homes & rent follows taxHappinessDelta and Jobs follows taxJobsDelta, for a split schedule or a flat `taxRate`
 *    alike (the same rates give the same mood on both paths).
 *  - Safety follows the police and fire sliders separately, Health the health slider, Green space the parks slider and
 *    Commute the transit slider, each scaled by `serviceNeedCoverage` for the buildings the city has: police you do not
 *    have cannot make anyone feel safer, and cutting a service you do not run costs no mood. `counts` defaults to the
 *    counts the budget tick last saw for this civ; with none known the sliders move no need.
 * Scores stay in 0..100. Does nothing for a civ with no tax rate and no sliders.
 */
export function applyBudgetToNeeds(
  civ: Pick<Civilization, 'serviceFunding' | 'taxPolicy'> & { taxRate?: number },
  needs: BudgetNeed[],
  counts?: Partial<ServiceBuildingCounts>
): void {
  const schedule = effectiveTaxSchedule(civ);
  if (!civ.serviceFunding && !schedule) return;
  const bump = (id: string, delta: number, why: string): void => {
    if (Math.abs(delta) < 0.5) return;
    const n = needs.find((x) => x.id === id);
    if (!n) return;
    n.score = Math.round(clamp(n.score + delta, 0, 100));
    n.detail = `${n.detail} ${why}`.trim();
  };
  if (schedule) {
    const d = taxHappinessDelta(schedule);
    bump('homes', d, d > 0 ? 'Low taxes help.' : 'High taxes hurt.');
    const j = taxJobsDelta(schedule);
    bump('jobs', j, j > 0 ? 'Low business taxes bring employers.' : 'High business taxes make employers hire less.');
  }
  if (civ.serviceFunding) {
    const known = counts ?? getKnownServiceCounts(civ);
    const cov = (id: ServiceFundingId): number => (known ? serviceNeedCoverage(id, known[id] ?? 0) : 0);
    const eff = (id: ServiceFundingId): number => fundingEffect(fundingPct(civ, id)) - 1;
    const safety = eff('police') * 10 * cov('police') + eff('fire') * 10 * cov('fire');
    bump('safety', safety, safety > 0 ? 'Well-funded police and fire crews.' : 'Police and fire are underfunded.');
    const health = eff('health') * 20 * cov('health');
    bump('health', health, health > 0 ? 'Hospitals are well funded.' : 'Hospitals are underfunded.');
    const green = eff('parks') * 25 * cov('parks');
    bump('green', green, green > 0 ? 'Parks are lovingly kept.' : 'Parks are dry and weedy.');
    const commute = eff('transit') * 15 * cov('transit');
    bump('commute', commute, commute > 0 ? 'Buses and trams run often.' : 'Buses and trams run rarely.');
  }
}

/** Funding slider that drives a responder role, or null when the role answers to the department budget instead. */
export function fundingIdForResponder(role: UnitRole): ServiceFundingId | null {
  switch (role) {
    case 'fire_engine':
      return 'fire';
    case 'police_car':
      return 'police';
    case 'medic_cart':
      return 'health';
    default:
      return null;
  }
}

// ---- renderer hand-off -------------------------------------------------------------------------------------------

/**
 * Park dryness step per civ for the terrain renderer (terrain3d.ts reads it for park lawns; renderer3d.ts tileSig adds
 * it to park tiles so a change redraws them). Written by the budget tick (sim/budgetSystem.ts); visual only, not saved.
 */
const PARK_DRY_BUCKET = new Map<number, number>();

/** Sets a civ's park dryness step; true when it changed (the caller then repaints the civ's parks). */
export function setParkDrynessBucket(civId: number, bucket: number): boolean {
  const prev = PARK_DRY_BUCKET.get(civId) ?? 0;
  const next = Math.max(0, Math.round(bucket));
  if (next === 0) PARK_DRY_BUCKET.delete(civId);
  else PARK_DRY_BUCKET.set(civId, next);
  return prev !== next;
}

export function getParkDrynessBucket(civId: number | null | undefined): number {
  if (civId === null || civId === undefined) return 0;
  return PARK_DRY_BUCKET.get(civId) ?? 0;
}
