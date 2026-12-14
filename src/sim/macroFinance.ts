import {
  Civilization,
  MacroCycleKind,
  MacroCycleState,
  TaxPolicy,
  WorldContext,
} from '../types.ts';
import { computeCreditRating } from './finance.ts';
// [feat-budget-emergency]
import { taxRevenueFactor } from './budget.ts';
// [/feat-budget-emergency]

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export interface MacroCycleDef {
  kind: MacroCycleKind;
  label: string;
  icon: string;
  durationTicks: number;
  bondRateDeltaPct: number;
  seaportGoldMult: number;
  officeGoldMult: number;
  harvestMult: number;
  tourismGoldMult: number;
  /** Not applied to construction costs yet (kept at 1.0 so saves keep their shape); no summary advertises it. */
  buildMaterialCostMult: number;
  summary: string;
}

export const MACRO_CYCLE_ORDER: readonly MacroCycleKind[] = [
  'balanced_growth',
  'maritime_boom',
  'materials_shortage',
  'tech_renaissance',
  'harvest_bounty',
  'credit_crunch',
];

export const MACRO_CYCLE_DEFS: Record<MacroCycleKind, MacroCycleDef> = {
  balanced_growth: {
    kind: 'balanced_growth',
    label: 'Balanced Expansion',
    icon: '⚖️',
    durationTicks: 14,
    bondRateDeltaPct: 0,
    seaportGoldMult: 1.0,
    officeGoldMult: 1.0,
    harvestMult: 1.0,
    tourismGoldMult: 1.05,
    buildMaterialCostMult: 1.0,
    summary: 'Steady regional trade and baseline bond coupons.',
  },
  maritime_boom: {
    kind: 'maritime_boom',
    label: 'Maritime Boom',
    icon: '⚓',
    durationTicks: 14,
    bondRateDeltaPct: -1,
    seaportGoldMult: 1.25,
    officeGoldMult: 1.05,
    harvestMult: 1.0,
    tourismGoldMult: 1.18,
    buildMaterialCostMult: 1.0,
    summary: 'Surging ocean freight (+25% seaport gold, +5% office yield, -1% bond coupon).',
  },
  materials_shortage: {
    kind: 'materials_shortage',
    label: 'Materials Shortage',
    icon: '🧱',
    durationTicks: 12,
    bondRateDeltaPct: 1,
    seaportGoldMult: 1.0,
    officeGoldMult: 1.0,
    harvestMult: 1.0,
    tourismGoldMult: 0.94,
    buildMaterialCostMult: 1.0,
    summary: 'Tight timber and quarry supply tightens credit (+1% bond coupon).',
  },
  tech_renaissance: {
    kind: 'tech_renaissance',
    label: 'Tech Renaissance',
    icon: '💡',
    durationTicks: 14,
    bondRateDeltaPct: -1,
    seaportGoldMult: 1.05,
    officeGoldMult: 1.24,
    harvestMult: 1.0,
    tourismGoldMult: 1.1,
    buildMaterialCostMult: 1.0,
    summary: 'Commercial innovation boom (+24% office gold, +5% seaport gold, -1% bond coupon).',
  },
  harvest_bounty: {
    kind: 'harvest_bounty',
    label: 'Harvest Bounty',
    icon: '🌾',
    durationTicks: 14,
    bondRateDeltaPct: 0,
    seaportGoldMult: 1.0,
    officeGoldMult: 1.0,
    harvestMult: 1.25,
    tourismGoldMult: 1.04,
    buildMaterialCostMult: 1.0,
    summary: 'Abundant granaries and timber yards (+25% harvest yield).',
  },
  credit_crunch: {
    kind: 'credit_crunch',
    label: 'Credit Crunch',
    icon: '📉',
    durationTicks: 12,
    bondRateDeltaPct: 2,
    seaportGoldMult: 0.9,
    officeGoldMult: 0.92,
    harvestMult: 1.0,
    tourismGoldMult: 0.86,
    buildMaterialCostMult: 1.0,
    summary: 'Tightening regional liquidity (+2% bond coupon, -10% seaport gold, -8% office gold).',
  },
};

function formatMacroHeadline(current: MacroCycleKind, nextForecast: MacroCycleKind): string {
  const curDef = MACRO_CYCLE_DEFS[current];
  const nextDef = MACRO_CYCLE_DEFS[nextForecast];
  return `${curDef.icon} ${curDef.label}: ${curDef.summary} · Forecast: ${nextDef.icon} ${nextDef.label}`;
}

export function buildMacroCycleState(
  current: MacroCycleKind,
  nextForecast: MacroCycleKind = current === 'maritime_boom' ? 'balanced_growth' : 'maritime_boom',
  remainingTicks?: number
): MacroCycleState {
  const safeCurrent = MACRO_CYCLE_DEFS[current] ? current : 'balanced_growth';
  const safeNext =
    MACRO_CYCLE_DEFS[nextForecast] && nextForecast !== safeCurrent
      ? nextForecast
      : safeCurrent === 'maritime_boom'
        ? 'balanced_growth'
        : 'maritime_boom';
  const def = MACRO_CYCLE_DEFS[safeCurrent];
  const totalTicks = def.durationTicks;
  const rem =
    typeof remainingTicks === 'number' && Number.isFinite(remainingTicks)
      ? Math.max(1, Math.round(remainingTicks))
      : totalTicks;
  return {
    current: safeCurrent,
    nextForecast: safeNext,
    remainingTicks: rem,
    totalTicks,
    bondRateDeltaPct: def.bondRateDeltaPct,
    seaportGoldMult: def.seaportGoldMult,
    officeGoldMult: def.officeGoldMult,
    harvestMult: def.harvestMult,
    tourismGoldMult: def.tourismGoldMult,
    buildMaterialCostMult: def.buildMaterialCostMult,
    headline: formatMacroHeadline(safeCurrent, safeNext),
  };
}

export function createInitialMacroCycle(): MacroCycleState {
  return buildMacroCycleState('balanced_growth', 'maritime_boom', 14);
}

export function cloneMacroCycle(m?: MacroCycleState): MacroCycleState | undefined {
  if (!m) return undefined;
  const current = MACRO_CYCLE_DEFS[m.current] ? m.current : 'balanced_growth';
  const nextForecast =
    MACRO_CYCLE_DEFS[m.nextForecast] && m.nextForecast !== current
      ? m.nextForecast
      : current === 'maritime_boom'
        ? 'balanced_growth'
        : 'maritime_boom';
  const def = MACRO_CYCLE_DEFS[current];
  return {
    current,
    nextForecast,
    remainingTicks:
      typeof m.remainingTicks === 'number' && Number.isFinite(m.remainingTicks)
        ? Math.max(0, Math.round(m.remainingTicks))
        : def.durationTicks,
    totalTicks:
      typeof m.totalTicks === 'number' && Number.isFinite(m.totalTicks) && m.totalTicks > 0
        ? Math.round(m.totalTicks)
        : def.durationTicks,
    bondRateDeltaPct:
      typeof m.bondRateDeltaPct === 'number' && Number.isFinite(m.bondRateDeltaPct)
        ? m.bondRateDeltaPct
        : def.bondRateDeltaPct,
    seaportGoldMult:
      typeof m.seaportGoldMult === 'number' && Number.isFinite(m.seaportGoldMult)
        ? m.seaportGoldMult
        : def.seaportGoldMult,
    officeGoldMult:
      typeof m.officeGoldMult === 'number' && Number.isFinite(m.officeGoldMult)
        ? m.officeGoldMult
        : def.officeGoldMult,
    harvestMult:
      typeof m.harvestMult === 'number' && Number.isFinite(m.harvestMult)
        ? m.harvestMult
        : def.harvestMult,
    tourismGoldMult:
      typeof m.tourismGoldMult === 'number' && Number.isFinite(m.tourismGoldMult)
        ? m.tourismGoldMult
        : def.tourismGoldMult,
    buildMaterialCostMult:
      typeof m.buildMaterialCostMult === 'number' && Number.isFinite(m.buildMaterialCostMult)
        ? m.buildMaterialCostMult
        : def.buildMaterialCostMult,
    headline: m.headline || formatMacroHeadline(current, nextForecast),
  };
}

export function stepMacroEconomyTick(ctx: WorldContext): MacroCycleState {
  if (!ctx.macroCycle) {
    ctx.macroCycle = createInitialMacroCycle();
  }
  const state = ctx.macroCycle;
  const chosenCapital = ctx.getCiv(ctx.chosenCivId)?.capital ?? undefined;

  state.remainingTicks = Math.floor(state.remainingTicks) - 1;

  if (state.remainingTicks === 3) {
    const forecastKind = MACRO_CYCLE_DEFS[state.nextForecast] ? state.nextForecast : 'maritime_boom';
    const nextDef = MACRO_CYCLE_DEFS[forecastKind];
    const forecastSeverity = nextDef.bondRateDeltaPct > 0 ? 'warn' : 'info';
    ctx.addChronicle(
      `Macro Forecast (3 ticks): ${nextDef.icon} ${nextDef.label} approaching — ${nextDef.summary}`,
      forecastSeverity,
      chosenCapital
    );
  }

  if (state.remainingTicks <= 0) {
    const nextKind = MACRO_CYCLE_DEFS[state.nextForecast] ? state.nextForecast : 'maritime_boom';
    const candidates = MACRO_CYCLE_ORDER.filter((k) => k !== nextKind);
    const rawRng = typeof ctx.rng === 'function' ? ctx.rng() : 0;
    const pickIdx = clamp(Math.floor(rawRng * candidates.length), 0, candidates.length - 1);
    const upcomingForecast = candidates[pickIdx];

    const def = MACRO_CYCLE_DEFS[nextKind];
    state.current = nextKind;
    state.nextForecast = upcomingForecast;
    state.totalTicks = def.durationTicks;
    state.remainingTicks = def.durationTicks;
    state.bondRateDeltaPct = def.bondRateDeltaPct;
    state.seaportGoldMult = def.seaportGoldMult;
    state.officeGoldMult = def.officeGoldMult;
    state.harvestMult = def.harvestMult;
    state.tourismGoldMult = def.tourismGoldMult;
    state.buildMaterialCostMult = def.buildMaterialCostMult;
    state.headline = formatMacroHeadline(nextKind, upcomingForecast);

    const shiftSeverity =
      def.bondRateDeltaPct > 0
        ? 'warn'
        : def.seaportGoldMult > 1 || def.officeGoldMult > 1 || def.harvestMult > 1
          ? 'good'
          : 'info';
    ctx.addChronicle(
      `Macro Cycle Shift: ${def.icon} ${def.label} (${def.durationTicks}t) — ${def.summary}`,
      shiftSeverity,
      chosenCapital
    );
  }

  return state;
}

// --- Split Sector Taxes & Georgist Land-Value Tax ---

export function createDefaultTaxPolicy(baseRate = 9): TaxPolicy {
  const clamped = clamp(Math.round(Number.isFinite(baseRate) ? baseRate : 9), 4, 16);
  return {
    residentialTaxPct: clamped,
    commercialTaxPct: clamped,
    industrialTaxPct: clamped,
    landValueTaxPct: 0,
  };
}

export function normalizeTaxPolicy(
  policy: Partial<TaxPolicy> | undefined,
  fallbackTaxRate = 9
): TaxPolicy {
  const fb = clamp(Math.round(Number.isFinite(fallbackTaxRate) ? fallbackTaxRate : 9), 4, 16);
  if (!policy) {
    return createDefaultTaxPolicy(fb);
  }
  const r =
    typeof policy.residentialTaxPct === 'number' && Number.isFinite(policy.residentialTaxPct)
      ? clamp(Math.round(policy.residentialTaxPct), 4, 16)
      : fb;
  const c =
    typeof policy.commercialTaxPct === 'number' && Number.isFinite(policy.commercialTaxPct)
      ? clamp(Math.round(policy.commercialTaxPct), 4, 16)
      : fb;
  const i =
    typeof policy.industrialTaxPct === 'number' && Number.isFinite(policy.industrialTaxPct)
      ? clamp(Math.round(policy.industrialTaxPct), 4, 16)
      : fb;
  const lvt =
    typeof policy.landValueTaxPct === 'number' && Number.isFinite(policy.landValueTaxPct)
      ? clamp(Math.round(policy.landValueTaxPct), 0, 6)
      : 0;
  return {
    residentialTaxPct: r,
    commercialTaxPct: c,
    industrialTaxPct: i,
    landValueTaxPct: lvt,
  };
}

export function syncEffectiveTaxRate(civ: Civilization): TaxPolicy {
  const normalized = normalizeTaxPolicy(civ.taxPolicy, civ.taxRate ?? 9);
  civ.taxPolicy = normalized;
  civ.taxRate = clamp(
    Math.round(
      (normalized.residentialTaxPct +
        normalized.commercialTaxPct +
        normalized.industrialTaxPct) /
        3
    ),
    4,
    16
  );
  return normalized;
}

/**
 * Sets the civ's overall tax level. Without a split policy this is just `taxRate`. With one (income then comes from
 * `taxPolicy`, not `taxRate`), it shifts the residential, commercial and industrial rates together, keeping their
 * spread and the LVT, until their average matches, so the City Hall slider, dilemma tax cuts and AI tax moves still
 * change tax income. Returns the resulting effective rate.
 */
export function applyFlatTaxRate(civ: Civilization, rate: number): number {
  const target = clamp(Math.round(Number.isFinite(rate) ? rate : (civ.taxRate ?? 9)), 4, 16);
  if (!civ.taxPolicy) {
    civ.taxRate = target;
    return target;
  }
  syncEffectiveTaxRate(civ);
  for (let i = 0; i < 12 && civ.taxRate !== target; i++) {
    const p = civ.taxPolicy;
    const avg = (p.residentialTaxPct + p.commercialTaxPct + p.industrialTaxPct) / 3;
    const delta = Math.round(target - avg) || Math.sign(target - civ.taxRate);
    const before = `${p.residentialTaxPct}/${p.commercialTaxPct}/${p.industrialTaxPct}`;
    civ.taxPolicy = normalizeTaxPolicy(
      {
        ...p,
        residentialTaxPct: p.residentialTaxPct + delta,
        commercialTaxPct: p.commercialTaxPct + delta,
        industrialTaxPct: p.industrialTaxPct + delta,
      },
      civ.taxRate
    );
    syncEffectiveTaxRate(civ);
    const after = `${civ.taxPolicy.residentialTaxPct}/${civ.taxPolicy.commercialTaxPct}/${civ.taxPolicy.industrialTaxPct}`;
    if (after === before) break; // every sector is pinned at a bound
  }
  return civ.taxRate;
}

export interface SplitTaxInputs {
  population: number;
  comJobs: number;
  indJobs: number;
  goodsProduced: number;
  avgLandValue: number;
  highValueTileCount?: number;
  retailMult: number;
}

export interface SplitTaxBreakdown {
  totalTaxGold: number;
  resTaxGold: number;
  comTaxGold: number;
  indTaxGold: number;
  lvtGold: number;
}

// [review-fix] One income rule for both tax paths.
/** Gold actually collected from `base` at `rate` % (budget.ts taxRevenueFactor: all of it up to 12 %, less above). */
export function collectTaxGold(base: number, rate: number): number {
  const r = clamp(Number.isFinite(rate) ? rate : 9, 4, 16);
  return Math.max(0, base) * (r / 100) * taxRevenueFactor(r);
}

/** The city's taxable base per tick (before the rate): population x 0.28, lifted by retail activity. */
export function taxIncomeBase(population: number, retailMult: number): number {
  return Math.max(0, population) * 0.28 * (0.75 + Math.max(0, retailMult) * 0.25);
}

/**
 * How the taxable base splits between homes, shops and factories. Businesses carry 35 % of it once they employ anyone,
 * rising to 50 % as jobs approach 30 % of the population; shops and factories divide that by their job counts, pulled
 * toward an even split (so a sector with a few jobs still has a base worth taxing). A sector with no jobs has no base.
 * The three shares always add up to 1, so one rate on all three sliders earns exactly the flat rate.
 */
export function taxSectorShares(
  population: number,
  comJobs: number,
  indJobs: number
): { res: number; com: number; ind: number } {
  const pop = Math.max(0, population);
  const c = Math.max(0, comJobs);
  const i = Math.max(0, indJobs);
  const jobs = c + i;
  if (jobs <= 0 || pop <= 0) return { res: 1, com: 0, ind: 0 };
  const biz = 0.35 + 0.15 * Math.min(1, jobs / (pop * 0.3)); // [review-fix] E: was 0.3 (shops and factories carry more)
  let comFrac = 0.2 + 0.6 * (c / jobs);
  if (c === 0) comFrac = 0;
  if (i === 0) comFrac = 1;
  return { res: 1 - biz, com: biz * comFrac, ind: biz * (1 - comFrac) };
}

/** Tax gold per tick at one flat rate (a civ without a split schedule): the same rule as the split schedule. */
export function computeFlatTaxGoldPerTick(population: number, rate: number, retailMult: number): number {
  return Number(collectTaxGold(taxIncomeBase(population, retailMult), rate).toFixed(2));
}
// [/review-fix]

export function computeSplitTaxGoldPerTick(
  civ: Civilization,
  inputs: SplitTaxInputs
): SplitTaxBreakdown {
  const policy = normalizeTaxPolicy(civ.taxPolicy, civ.taxRate ?? 9);
  const pop = Math.max(0, inputs.population);
  const excessLv = Math.max(0, inputs.avgLandValue - 50);
  const hvTiles = Math.max(0, inputs.highValueTileCount ?? 0);

  // [review-fix] The flat path's base, split into sector shares (taxSectorShares), each sector taxed at its own rate on
  // the same collection curve (collectTaxGold). Shops and factories now have a base worth taxing, so their sliders move
  // income visibly, and equal rates earn exactly what the flat rate earns. (`goodsProduced` no longer adds to the base.)
  const base = taxIncomeBase(pop, inputs.retailMult);
  const shares = taxSectorShares(pop, inputs.comJobs, inputs.indJobs);
  const resTaxGold = Number(collectTaxGold(base * shares.res, policy.residentialTaxPct).toFixed(2));
  const comTaxGold = Number(collectTaxGold(base * shares.com, policy.commercialTaxPct).toFixed(2));
  const indTaxGold = Number(collectTaxGold(base * shares.ind, policy.industrialTaxPct).toFixed(2));
  // [/review-fix]

  const lvtBase = excessLv * (0.4 + pop * 0.012 + hvTiles * 0.035);
  const lvtGold =
    policy.landValueTaxPct > 0 && excessLv > 0
      ? Number((lvtBase * (policy.landValueTaxPct / 100)).toFixed(2))
      : 0;

  const totalTaxGold = Number((resTaxGold + comTaxGold + indTaxGold + lvtGold).toFixed(2));
  return {
    totalTaxGold,
    resTaxGold,
    comTaxGold,
    indTaxGold,
    lvtGold,
  };
}

export function getTaxFactionDeltas(policy: TaxPolicy): {
  merchants: number;
  commuters: number;
  ecologists: number;
} {
  const p = normalizeTaxPolicy(policy);

  const bizTaxAvg = p.commercialTaxPct * 0.65 + p.industrialTaxPct * 0.35;
  let merchants = 0;
  if (bizTaxAvg < 9) {
    merchants += Math.round((9 - bizTaxAvg) * 2.5);
  } else if (bizTaxAvg > 10) {
    merchants -= Math.round((bizTaxAvg - 10) * 3);
  }
  if (p.landValueTaxPct >= 5) {
    merchants -= 2;
  }

  let commuters = 0;
  if (p.residentialTaxPct < 9) {
    commuters += Math.round((9 - p.residentialTaxPct) * 2);
  } else if (p.residentialTaxPct > 10) {
    commuters -= Math.round((p.residentialTaxPct - 10) * 2.5);
  }
  commuters += Math.round(p.landValueTaxPct * 1.5);

  let ecologists = p.landValueTaxPct * 2;
  if (p.residentialTaxPct <= 8 && p.landValueTaxPct > 0) {
    ecologists += 9 - p.residentialTaxPct;
  }
  // Heavy industry tax pleases them; a cut costs nothing here. Smog from the extra factories already lowers their
  // approval (factions.ts), and a charge on the rate itself (-5 at 4 %) pushed a clean city just under the 83 that
  // gives +6 appeal, so homes filled slower and a factory tax cut shrank the city (tools/taxSweep.ts, 8 seeds: -6 %).
  if (p.industrialTaxPct >= 12) {
    ecologists += Math.round((p.industrialTaxPct - 11) * 1.2);
  }

  const clean = (n: number) => {
    const c = clamp(Math.round(n), -20, 20);
    return c === 0 ? 0 : c;
  };
  return {
    merchants: clean(merchants),
    commuters: clean(commuters),
    ecologists: clean(ecologists),
  };
}

// --- Sovereign Rainy-Day Reserve Fund ---

/**
 * The reserve is a rainy-day buffer, not an investment. It pays a small capped yield (0.2%/tick on at most
 * RESERVE_FUND_INTEREST_CAP_BALANCE, so never more than +2/tick), voluntary withdrawals pay a 10% early-withdrawal
 * fee (break-even only after ~50 ticks parked), and it pays out automatically, fee-free, whenever the treasury goes
 * negative. Parking gold here can never out-earn spending it on the city.
 */
export const RESERVE_FUND_INTEREST_RATE = 0.002;
export const RESERVE_FUND_INTEREST_CAP_BALANCE = 1000;
export const RESERVE_FUND_MAX_INTEREST_PER_TICK = Number(
  (RESERVE_FUND_INTEREST_CAP_BALANCE * RESERVE_FUND_INTEREST_RATE).toFixed(2)
);
export const RESERVE_FUND_WITHDRAWAL_FEE_PCT = 10;
/** Step the UI's Withdraw button takes: a fixed 100, or everything that is left when the reserve holds less. */
export const RESERVE_FUND_WITHDRAW_STEP = 100;

export function getReserveWithdrawStepAmount(balance: number | undefined): number {
  const bal = Math.max(0, Number((balance ?? 0).toFixed(2)));
  return Math.min(RESERVE_FUND_WITHDRAW_STEP, bal);
}

export function computeReserveWithdrawalFee(amount: number): number {
  return Number((Math.max(0, amount) * (RESERVE_FUND_WITHDRAWAL_FEE_PCT / 100)).toFixed(2));
}

export function depositReserveFund(
  ctx: WorldContext,
  amount: number,
  civId = ctx.chosenCivId
): { ok: boolean; balance: number; reason?: string } {
  const civ = ctx.getCiv(civId);
  if (!civ || !civ.isAlive) {
    return { ok: false, balance: 0, reason: 'No active civilization found.' };
  }
  const curBalance = Math.max(0, Number((civ.reserveFundGold ?? 0).toFixed(2)));
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, balance: curBalance, reason: 'Deposit amount must be positive.' };
  }
  const cleanAmount = Number(amount.toFixed(2));
  if (!ctx.infiniteMana && civ.gold < cleanAmount) {
    return {
      ok: false,
      balance: curBalance,
      reason: `Need ${cleanAmount}🪙 in treasury to deposit into the Sovereign Reserve.`,
    };
  }
  if (!ctx.infiniteMana) {
    civ.gold = Math.max(0, Number((civ.gold - cleanAmount).toFixed(2)));
  }
  const nextBalance = Number((curBalance + cleanAmount).toFixed(2));
  civ.reserveFundGold = nextBalance;
  civ.creditRating = computeCreditRating(civ);
  ctx.addChronicle(
    `Deposited ${cleanAmount}🪙 into Sovereign Reserve (balance ${nextBalance}🪙).`,
    'info',
    civ.capital ?? undefined
  );
  return { ok: true, balance: nextBalance };
}

export function withdrawReserveFund(
  ctx: WorldContext,
  amount: number,
  civId = ctx.chosenCivId
): { ok: boolean; balance: number; received?: number; feeGold?: number; reason?: string } {
  const civ = ctx.getCiv(civId);
  if (!civ || !civ.isAlive) {
    return { ok: false, balance: 0, reason: 'No active civilization found.' };
  }
  const curBalance = Math.max(0, Number((civ.reserveFundGold ?? 0).toFixed(2)));
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, balance: curBalance, reason: 'Withdrawal amount must be positive.' };
  }
  const cleanAmount = Number(amount.toFixed(2));
  if (curBalance < cleanAmount) {
    return {
      ok: false,
      balance: curBalance,
      reason: `Sovereign Reserve only holds ${curBalance}🪙.`,
    };
  }
  const feeGold = ctx.infiniteMana ? 0 : computeReserveWithdrawalFee(cleanAmount);
  const received = Number((cleanAmount - feeGold).toFixed(2));
  const nextBalance = Math.max(0, Number((curBalance - cleanAmount).toFixed(2)));
  civ.reserveFundGold = nextBalance;
  civ.gold = Number((civ.gold + received).toFixed(2));
  civ.creditRating = computeCreditRating(civ);
  ctx.addChronicle(
    `Withdrew ${cleanAmount}🪙 from Sovereign Reserve${feeGold > 0 ? ` (${feeGold}🪙 early-withdrawal fee)` : ''} (remaining ${nextBalance}🪙).`,
    'info',
    civ.capital ?? undefined
  );
  return { ok: true, balance: nextBalance, received, feeGold };
}

/**
 * Per-tick reserve step: first covers a negative treasury from the reserve, fee-free (what a rainy-day fund is
 * for), then adds the capped yield. Returns the interest earned this tick.
 */
export function stepReserveFundTick(civ: Civilization): number {
  let principal = Math.max(0, civ.reserveFundGold ?? 0);
  if (principal <= 0) return 0;
  if (civ.gold < 0) {
    const draw = Number(Math.min(principal, -civ.gold).toFixed(2));
    principal = Number((principal - draw).toFixed(2));
    civ.gold = Number((civ.gold + draw).toFixed(2));
    civ.reserveFundGold = principal;
    if (principal <= 0) return 0;
  }
  const interest = Number(
    Math.min(
      RESERVE_FUND_MAX_INTEREST_PER_TICK,
      Math.min(principal, RESERVE_FUND_INTEREST_CAP_BALANCE) * RESERVE_FUND_INTEREST_RATE
    ).toFixed(2)
  );
  if (interest <= 0) return 0;
  civ.reserveFundGold = Number((principal + interest).toFixed(2));
  return interest;
}
