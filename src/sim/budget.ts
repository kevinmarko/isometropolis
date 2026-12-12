/**
 * City budget rules (pure, no world access): separate residential / commercial / industrial tax rates and the
 * per-service funding sliders of the budget panel.
 *
 * Taxes. The three sector rates live in `Civilization.taxPolicy` (sim/macroFinance.ts, saved since the split-tax
 * schedule). A civ without a policy pays one flat `taxRate`; the first time the player moves a sector slider the
 * policy is created with all three rates at the old flat rate (`normalizeTaxPolicy`), which is the old-save
 * migration. Bounds are TAX_RATE_MIN..TAX_RATE_MAX (4..16 %, the bounds the rest of the game already clamps to).
 * Once a civ has a split policy three curves apply:
 *   - demand (`taxDemandPull`): 9 % is neutral; lower tax lifts zone demand with diminishing returns (at most +14),
 *     higher tax drains it, faster as it climbs (at most -18). Applied per sector in civAi computeDetailedRciDemand.
 *   - happiness (`taxHappinessDelta`): the "Homes & rent" need moves by +6 at most (cheap) to -12 at most (dear),
 *     on a household-weighted rate (residential 60 %, commercial 25 %, industrial 15 %).
 *   - revenue (`taxRevenueFactor`): up to 12 % every point is collected; above it avoidance grows, so revenue
 *     (rate x factor) peaks at 13 % and falls after (a Laffer-style curve: 16 % yields only as much as 8 %).
 * At or below 12 % the factor is exactly 1, and civs without a split policy (all AI civs) are untouched.
 *
 * Funding. `Civilization.serviceFunding` holds 0..150 % per service (undefined = all 100 %, identical to before).
 * Each service has an upkeep per building at 100 %; the budget line charges the difference from 100 % every tick
 * (`fundingCostPerTick`, negative = savings). Funding scales effects through `fundingEffect` (0 % -> 0.4,
 * 50 % -> 0.7, 100 % -> 1, 150 % -> 1.3): station reach and strength through the department budget multiplier
 * (`serviceFundingDeptMult`, read by constants.ts getDepartmentBudgetMult), responder speed, dispatch delay and
 * fleet size (sim/emergencyResponse.ts), and the Safety / Health / Green space needs.
 */
import type {
  Civilization,
  DepartmentBudgetId,
  ServiceFunding,
  ServiceFundingId,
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
export const TAX_HAPPINESS_MAX_DROP = 12;
/** Revenue is fully collected up to this rate; avoidance grows above it. */
export const TAX_FULL_COLLECTION_RATE = 12;

export interface ServiceFundingDef {
  id: ServiceFundingId;
  label: string;
  icon: string;
  /** Gold per tick per building (per line for transit) at 100 %. The slider charges the difference from 100 %. */
  upkeepPerUnit: number;
  /** What the slider does, in plain words. */
  what: string;
}

export const SERVICE_FUNDING_DEFS: Record<ServiceFundingId, ServiceFundingDef> = {
  education: {
    id: 'education',
    label: 'Schools',
    icon: '🎓',
    upkeepPerUnit: 1.2,
    what: 'Teachers and books: how far schools and libraries reach, and how fast the city learns new things.',
  },
  transit: {
    id: 'transit',
    label: 'Transit',
    icon: '🚌',
    upkeepPerUnit: 1.0,
    what: 'Bus and tram service. At 120% or more every bus and tram line runs one extra express vehicle.',
  },
  police: {
    id: 'police',
    label: 'Police',
    icon: '🚓',
    upkeepPerUnit: 1.4,
    what: 'Patrols and squad cars: how far precincts reach and how fast police answer a crime.',
  },
  fire: {
    id: 'fire',
    label: 'Fire',
    icon: '🚒',
    upkeepPerUnit: 1.4,
    what: 'Crews and engines: how far fire stations reach and how fast engines reach a fire.',
  },
  health: {
    id: 'health',
    label: 'Health',
    icon: '🚑',
    upkeepPerUnit: 1.6,
    what: 'Hospitals and ambulances: clinic reach, how fast ambulances arrive, and how often people fall ill.',
  },
  parks: {
    id: 'parks',
    label: 'Parks',
    icon: '🌳',
    upkeepPerUnit: 0.3,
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

/**
 * Extra multiplier the service sliders put on a department budget (constants.ts getDepartmentBudgetMult): Fire &
 * Safety follows the average of the fire and police sliders, Schools & Health the education and health sliders, Roads &
 * Transit the transit slider. Exactly 1 for a civ without sliders.
 */
export function serviceFundingDeptMult(
  civ: Pick<Civilization, 'serviceFunding'> | undefined,
  dept: DepartmentBudgetId
): number {
  if (!civ?.serviceFunding) return 1;
  switch (dept) {
    case 'firePolice':
      return (fundingEffect(fundingPct(civ, 'fire')) + fundingEffect(fundingPct(civ, 'police'))) / 2;
    case 'educationHealth':
      return (fundingEffect(fundingPct(civ, 'education')) + fundingEffect(fundingPct(civ, 'health'))) / 2;
    case 'roadsTransit':
      return fundingEffect(fundingPct(civ, 'transit'));
    default:
      return 1;
  }
}

/**
 * Gold per tick the funding sliders add to (positive) or save from (negative) the budget: for every service, its
 * buildings x upkeep per building x (funding - 100 %). Zero for a civ without sliders.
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

/** Share of the nominal tax actually collected at a rate: 1 up to 12 %, then falling as avoidance grows. */
export function taxRevenueFactor(rate: number): number {
  const r = clamp(Number.isFinite(rate) ? rate : TAX_NEUTRAL_RATE, TAX_RATE_MIN, TAX_RATE_MAX);
  if (r <= TAX_FULL_COLLECTION_RATE) return 1;
  const over = (r - TAX_FULL_COLLECTION_RATE) / 4;
  return 1 / (1 + over * over);
}

/** Relative revenue at a rate (rate x collected share): rises to a peak at 13 % and falls after. */
export function taxRevenueIndex(rate: number): number {
  const r = clamp(Number.isFinite(rate) ? rate : TAX_NEUTRAL_RATE, TAX_RATE_MIN, TAX_RATE_MAX);
  return r * taxRevenueFactor(r);
}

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
      ? `; at this rate ${Math.round((1 - taxRevenueFactor(rate)) * 100)}% of it goes unpaid, so raising it further earns less`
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
    out.push(`Buses and trams reach fewer homes because Transit funding is ${p('transit')}%.`);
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
    case 'transit':
      return pct >= EXPRESS_TRANSIT_PCT
        ? `${pct}%: express service, one extra bus or tram per line; stops reach ${pctEff}% as far.`
        : `${pct}%: stops reach ${pctEff}% as far as normal.`;
    case 'police':
      return `${pct}%: precincts work at ${pctEff}%; squad cars drive at ${pctEff}% speed.`;
    case 'fire':
      return `${pct}%: stations work at ${pctEff}%; engines drive at ${pctEff}% speed.`;
    case 'health':
      return `${pct}%: hospitals work at ${pctEff}%; ambulances drive at ${pctEff}% speed${pct < FUNDING_LOW_PCT ? ', and more people fall ill' : ''}.`;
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
 * Applies the tax curve and the funding sliders to the happiness needs (happiness.ts computeHappiness): Homes & rent
 * follows taxHappinessDelta (split tax schedules only), Safety the police / fire sliders, Health the health slider and
 * Green space the parks slider. Scores stay in 0..100. Does nothing for a civ with neither.
 */
export function applyBudgetToNeeds(civ: Pick<Civilization, 'serviceFunding' | 'taxPolicy'>, needs: BudgetNeed[]): void {
  if (!civ.serviceFunding && !civ.taxPolicy) return;
  const bump = (id: string, delta: number, why: string): void => {
    if (Math.abs(delta) < 0.5) return;
    const n = needs.find((x) => x.id === id);
    if (!n) return;
    n.score = Math.round(clamp(n.score + delta, 0, 100));
    n.detail = `${n.detail} ${why}`.trim();
  };
  if (civ.taxPolicy) {
    const d = taxHappinessDelta(civ.taxPolicy);
    bump('homes', d, d > 0 ? 'Low taxes help.' : 'High taxes hurt.');
  }
  if (civ.serviceFunding) {
    const safety = ((fundingEffect(fundingPct(civ, 'police')) + fundingEffect(fundingPct(civ, 'fire'))) / 2 - 1) * 20;
    bump('safety', safety, safety > 0 ? 'Well-funded police and fire crews.' : 'Police and fire are underfunded.');
    const health = (fundingEffect(fundingPct(civ, 'health')) - 1) * 20;
    bump('health', health, health > 0 ? 'Hospitals are well funded.' : 'Hospitals are underfunded.');
    const green = (fundingEffect(fundingPct(civ, 'parks')) - 1) * 25;
    bump('green', green, green > 0 ? 'Parks are lovingly kept.' : 'Parks are dry and weedy.');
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
