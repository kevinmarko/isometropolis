import {
  Civilization,
  CreditRating,
  MunicipalBond,
  WorldContext,
  // [feat-budget-emergency]
  MegaprojectBondProjectId,
  // [/feat-budget-emergency]
} from '../types.ts';
import { CitySystemsReport } from './citySystems.ts';
import { getRestorableDisasterLosses } from './disasterRecovery.ts';
import { isCollapsedRuin } from './constants.ts';

export interface BondTierDef {
  tier: MunicipalBond['tier'];
  label: string;
  principal: number;
  totalTicks: number;
  interestRatePct: number;
  paymentPerTick: number;
}

export const BOND_TIERS: Record<MunicipalBond['tier'], BondTierDef> = {
  civic: {
    tier: 'civic',
    label: 'Civic Treasury Bond',
    principal: 300,
    totalTicks: 40,
    interestRatePct: 6,
    paymentPerTick: 8,
  },
  infrastructure: {
    tier: 'infrastructure',
    label: 'Infrastructure Corridor Bond',
    principal: 800,
    totalTicks: 60,
    interestRatePct: 8,
    paymentPerTick: 14.4,
  },
  megaproject: {
    tier: 'megaproject',
    label: 'Metropolitan Megaproject Bond',
    principal: 2000,
    totalTicks: 90,
    interestRatePct: 10,
    paymentPerTick: 24.5,
  },
  // [feat-budget-emergency]
  // Base terms of the named Megaproject Bonds (MEGAPROJECT_BOND_PROJECTS sets the principal and term per project).
  grand_megaproject: {
    tier: 'grand_megaproject',
    label: 'Grand Works Megaproject Bond',
    principal: 2500,
    totalTicks: 150,
    interestRatePct: 9,
    paymentPerTick: 18.5,
  },
  // [/feat-budget-emergency]
  disaster_relief: {
    tier: 'disaster_relief',
    label: 'Emergency Relief Bond',
    principal: 600,
    totalTicks: 80,
    interestRatePct: 2,
    paymentPerTick: 7.65,
  },
};

export const DISASTER_RELIEF_GRACE_TICKS = 12;

export function canIssueDisasterReliefBond(ctx: WorldContext, civ: Civilization): boolean {
  if ((civ.bonds ?? []).some((b) => b.tier === 'disaster_relief')) return false;
  if (ctx.activeDisaster && ctx.activeDisaster.targetCivId === civ.id) return true;
  if (ctx.lastDisasterEndTick !== undefined && ctx.lastDisasterEndTick !== null && ctx.totalTicks - ctx.lastDisasterEndTick <= 45) {
    return true;
  }
  if (getRestorableDisasterLosses(ctx, civ.id).length > 0) return true;
  const rows = ctx.tiles;
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      if (t && t.ownerCivId === civ.id && isCollapsedRuin(t)) return true;
    }
  }
  return false;
}

/**
 * Credit rating from the city's means and its debt. [review-fix] Debt is judged against what the city can carry, not
 * in absolute gold: `leverage` = debt still owed / (1500 + 60 ticks of tax income + a quarter of its cash and reserve,
 * the cash part capped at 20,000), and `service` = bond installments per tick / tax income per tick. A rich, high-income
 * city can take two or three megaprojects and stay at A or better (so the debt cap and the 3-bond limit are reachable);
 * a small city with little income or cash drops below A after its first big bond. Missed payments still weigh heavily,
 * and the rating recovers as bonds are paid down.
 */
export const CREDIT_LEVERAGE_BASE = 1500;
export const CREDIT_LEVERAGE_TAX_TICKS = 60;
export const CREDIT_LEVERAGE_CASH_SHARE = 0.25;
export const CREDIT_LEVERAGE_CASH_CAP = 20000;

export function computeCreditRating(
  civ: Civilization,
  sys?: CitySystemsReport
): CreditRating {
  const bonds = civ.bonds ?? [];
  const totalDebt = bonds.reduce((s, b) => {
    const remRatio = b.totalTicks > 0 ? Math.max(0, Math.min(1, b.remainingTicks / b.totalTicks)) : 0;
    return s + b.principal * remRatio + (b.arrears ?? 0) * 2;
  }, 0);
  const installments = bonds.reduce((s, b) => s + (b.remainingTicks > 0 ? b.paymentPerTick : 0), 0);
  const missedTotal = bonds.reduce((s, b) => s + (b.missedPayments ?? 0), 0);
  const taxIncome = Math.max(0, sys?.taxGoldPerTick ?? civ.population * 0.1);
  const health = civ.health;
  const gold = Number.isFinite(civ.gold) ? Math.max(0, civ.gold) : 0;
  const reserve = Math.max(0, civ.reserveFundGold ?? 0);
  let score = 70 + Math.min(25, taxIncome * 0.9) + (health - 65) * 0.4;
  if (civ.gold < 15) score -= 25;
  score += Math.min(12, Math.floor(reserve / 80));
  score += Math.min(8, gold / 4000);
  if (bonds.length > 0) {
    const capacity =
      CREDIT_LEVERAGE_BASE +
      CREDIT_LEVERAGE_TAX_TICKS * taxIncome +
      CREDIT_LEVERAGE_CASH_SHARE * Math.min(CREDIT_LEVERAGE_CASH_CAP, gold + reserve);
    const leverage = totalDebt / Math.max(1, capacity);
    const service = installments / Math.max(1, taxIncome);
    score -= Math.min(30, leverage * 30);
    score -= Math.min(30, service * 25);
    score -= bonds.length * 3;
  }
  score -= missedTotal * 14;
  if (score >= 92) return 'AAA';
  if (score >= 76) return 'AA';
  if (score >= 60) return 'A';
  if (score >= 42) return 'BBB';
  return 'Junk';
}

export function getEffectiveBondInterestPct(
  ctx: Pick<WorldContext, 'macroCycle'> | undefined,
  civ: Civilization,
  tier: MunicipalBond['tier'],
  sys?: CitySystemsReport
): number {
  const def = BOND_TIERS[tier];
  const rating = computeCreditRating(civ, sys);
  const rateBump =
    rating === 'AAA' ? -1 : rating === 'AA' ? 0 : rating === 'A' ? 2 : rating === 'BBB' ? 4 : 6;
  const macroDelta = ctx?.macroCycle?.bondRateDeltaPct ?? 0;
  return Math.max(3, def.interestRatePct + rateBump + macroDelta);
}

export function getTotalBondDebt(civ: Civilization): number {
  return (civ.bonds ?? []).reduce(
    (s, b) => s + Math.round(b.paymentPerTick * b.remainingTicks + (b.arrears ?? 0)),
    0
  );
}

export function issueBond(
  ctx: WorldContext,
  tier: MunicipalBond['tier'],
  sys?: CitySystemsReport
): { ok: boolean; bond?: MunicipalBond; reason?: string } {
  // [feat-budget-emergency]
  if (tier === 'grand_megaproject') return issueMegaprojectBond(ctx, 'grand_works', sys);
  // [/feat-budget-emergency]
  const civ = ctx.getCiv(ctx.chosenCivId);
  const def = BOND_TIERS[tier];
  if (!civ || !civ.isAlive || !def) {
    return { ok: false, reason: 'No active civilization found.' };
  }
  if (!civ.bonds) civ.bonds = [];
  if (tier === 'disaster_relief') {
    if (!canIssueDisasterReliefBond(ctx, civ)) {
      return { ok: false, reason: 'Emergency Relief Bonds are only available during or after a disaster (max 1 active).' };
    }
    if (civ.bonds.length >= 4) {
      return { ok: false, reason: 'Maximum of 4 active bonds (including 1 Emergency Relief Bond) reached.' };
    }
    const effRate = def.interestRatePct;
    const totalRepay = def.principal * (1 + effRate / 100);
    const paymentPerTick = Number((totalRepay / def.totalTicks).toFixed(2));
    const bond: MunicipalBond = {
      id: `bond-${tier}-${ctx.paceYear}-${ctx.nextId()}`,
      tier,
      label: def.label,
      principal: def.principal,
      remainingTicks: def.totalTicks,
      totalTicks: def.totalTicks,
      paymentPerTick,
      interestRatePct: effRate,
      graceTicks: DISASTER_RELIEF_GRACE_TICKS,
    };
    civ.bonds.push(bond);
    civ.gold += def.principal;
    civ.creditRating = computeCreditRating(civ, sys);
    ctx.addChronicle(
      `Issued ${def.label} (+${def.principal}🪙 at ${effRate}% · ${DISASTER_RELIEF_GRACE_TICKS}t grace · -${paymentPerTick}🪙/t for ${def.totalTicks}t).`,
      'good',
      civ.capital ?? undefined
    );
    return { ok: true, bond };
  }
  if (civ.bonds.length >= 3) {
    return { ok: false, reason: 'Maximum of 3 active Municipal Bonds reached.' };
  }
  const rating = computeCreditRating(civ, sys);
  civ.creditRating = rating;
  if (rating === 'Junk') {
    return { ok: false, reason: 'Credit rating is Junk — raise treasury reserves or health before issuing debt.' };
  }
  const effRate = getEffectiveBondInterestPct(ctx, civ, tier, sys);
  const totalRepay = def.principal * (1 + effRate / 100);
  const paymentPerTick = Number((totalRepay / def.totalTicks).toFixed(2));

  const bond: MunicipalBond = {
    id: `bond-${tier}-${ctx.paceYear}-${ctx.nextId()}`,
    tier,
    label: def.label,
    principal: def.principal,
    remainingTicks: def.totalTicks,
    totalTicks: def.totalTicks,
    paymentPerTick,
    interestRatePct: effRate,
  };
  civ.bonds.push(bond);
  civ.gold += def.principal;
  civ.creditRating = computeCreditRating(civ, sys);
  ctx.addChronicle(
    `Issued ${def.label} (+${def.principal}🪙 at ${effRate}% · -${paymentPerTick}🪙/t for ${def.totalTicks}t).`,
    'info',
    civ.capital ?? undefined
  );
  return { ok: true, bond };
}

export function canRefinanceBond(
  ctx: WorldContext,
  bond: MunicipalBond,
  civ: Civilization,
  sys?: CitySystemsReport
): {
  ok: boolean;
  newRatePct: number;
  closingFeeGold: number;
  newPaymentPerTick: number;
  savingsPerTick: number;
  reason?: string;
} {
  const rating = computeCreditRating(civ, sys);
  // [review-fix] megaproject bonds are re-priced on the same rating x term rule they were issued on
  const newRatePct =
    bond.tier === 'grand_megaproject'
      ? megaprojectInterestPct(ctx, rating, bond.totalTicks)
      : getEffectiveBondInterestPct(ctx, civ, bond.tier, sys);
  const remainingRatio = bond.remainingTicks / Math.max(1, bond.totalTicks);
  const remainingPrincipal = bond.principal * remainingRatio;
  const closingFeeGold = Math.max(5, Math.round(remainingPrincipal * 0.03));
  const newPaymentPerTick =
    bond.remainingTicks > 0
      ? Number(((remainingPrincipal * (1 + newRatePct / 100)) / bond.remainingTicks).toFixed(2))
      : 0;
  const savingsPerTick = Number(Math.max(0, bond.paymentPerTick - newPaymentPerTick).toFixed(2));

  if (!civ || !civ.isAlive) {
    return {
      ok: false,
      newRatePct,
      closingFeeGold,
      newPaymentPerTick,
      savingsPerTick,
      reason: 'No active civilization found.',
    };
  }
  if ((bond.arrears ?? 0) > 0) {
    return {
      ok: false,
      newRatePct,
      closingFeeGold,
      newPaymentPerTick,
      savingsPerTick,
      reason: 'Clear bond arrears before refinancing.',
    };
  }
  if (bond.remainingTicks < 8) {
    return {
      ok: false,
      newRatePct,
      closingFeeGold,
      newPaymentPerTick,
      savingsPerTick,
      reason: 'Bond must have at least 8 remaining ticks to refinance.',
    };
  }
  if (rating === 'Junk') {
    return {
      ok: false,
      newRatePct,
      closingFeeGold,
      newPaymentPerTick,
      savingsPerTick,
      reason: 'Credit rating is Junk — raise treasury reserves or health before refinancing.',
    };
  }
  if (newRatePct > bond.interestRatePct - 2) {
    return {
      ok: false,
      newRatePct,
      closingFeeGold,
      newPaymentPerTick,
      savingsPerTick,
      reason: `Refinancing requires at least a 2% rate reduction (current ${bond.interestRatePct}%, offered ${newRatePct}%).`,
    };
  }
  const grossSavings = Number((savingsPerTick * bond.remainingTicks).toFixed(2));
  if (grossSavings <= closingFeeGold) {
    return {
      ok: false,
      newRatePct,
      closingFeeGold,
      newPaymentPerTick,
      savingsPerTick,
      reason: `Closing fee (${closingFeeGold}🪙) exceeds remaining interest savings (${grossSavings}🪙).`,
    };
  }
  if (!ctx.infiniteMana && civ.gold < closingFeeGold) {
    return {
      ok: false,
      newRatePct,
      closingFeeGold,
      newPaymentPerTick,
      savingsPerTick,
      reason: `Need ${closingFeeGold}🪙 closing fee to refinance ${bond.label}.`,
    };
  }
  return {
    ok: true,
    newRatePct,
    closingFeeGold,
    newPaymentPerTick,
    savingsPerTick,
  };
}

export function refinanceBond(
  ctx: WorldContext,
  bondId: string,
  sys?: CitySystemsReport
): {
  ok: boolean;
  newRatePct?: number;
  closingFeeGold?: number;
  savingsPerTick?: number;
  reason?: string;
} {
  const civ = ctx.getCiv(ctx.chosenCivId);
  if (!civ || !civ.bonds) {
    return { ok: false, reason: 'Bond not found.' };
  }
  const bond = civ.bonds.find((b) => b.id === bondId);
  if (!bond) {
    return { ok: false, reason: 'Bond not found.' };
  }
  const check = canRefinanceBond(ctx, bond, civ, sys);
  if (!check.ok) {
    return {
      ok: false,
      newRatePct: check.newRatePct,
      closingFeeGold: check.closingFeeGold,
      savingsPerTick: check.savingsPerTick,
      reason: check.reason,
    };
  }
  if (!ctx.infiniteMana) {
    civ.gold = Math.max(0, Number((civ.gold - check.closingFeeGold).toFixed(2)));
  }
  const prevRate = bond.interestRatePct;
  bond.interestRatePct = check.newRatePct;
  bond.paymentPerTick = check.newPaymentPerTick;
  civ.creditRating = computeCreditRating(civ, sys);
  ctx.addChronicle(
    `Refinanced ${bond.label} from ${prevRate}% to ${check.newRatePct}% (-${check.savingsPerTick}🪙/t · ${check.closingFeeGold}🪙 fee).`,
    'good',
    civ.capital ?? undefined
  );
  return {
    ok: true,
    newRatePct: check.newRatePct,
    closingFeeGold: check.closingFeeGold,
    savingsPerTick: check.savingsPerTick,
  };
}

export function payoffBond(ctx: WorldContext, bondId: string): { ok: boolean; reason?: string } {
  const civ = ctx.getCiv(ctx.chosenCivId);
  if (!civ || !civ.bonds) return { ok: false, reason: 'Bond not found.' };
  const idx = civ.bonds.findIndex((b) => b.id === bondId);
  if (idx === -1) return { ok: false, reason: 'Bond not found.' };
  const bond = civ.bonds[idx];
  const payoffCost = Math.round(
    bond.principal * (bond.remainingTicks / Math.max(1, bond.totalTicks)) + (bond.arrears ?? 0)
  );
  if (!ctx.infiniteMana && civ.gold < payoffCost) {
    return { ok: false, reason: `Need ${payoffCost}🪙 to retire ${bond.label}.` };
  }
  if (!ctx.infiniteMana) {
    civ.gold -= payoffCost;
  }
  civ.bonds.splice(idx, 1);
  civ.creditRating = computeCreditRating(civ);
  ctx.addChronicle(`Retired ${bond.label} early for ${payoffCost}🪙.`, 'good', civ.capital ?? undefined);
  return { ok: true };
}

/**
 * Bond servicing, per bond per tick:
 *  - While the term runs (`remainingTicks > 0`) one installment (`paymentPerTick`) falls due and the term
 *    advances by one tick. Whatever gold is available (up to the installment) is paid; any shortfall moves
 *    into `arrears` with a 5% late penalty. The installment is never charged twice.
 *  - After a fully paid installment, spare gold retires arrears at up to half an installment per tick.
 *  - After the term (`remainingTicks === 0`) no installment is due; only arrears are paid down, at up to a
 *    full installment per tick. The bond leaves the list once arrears are cleared.
 * Total repaid = principal + interest + 5% of every shortfall.
 */
export function tickBondsForCiv(civ: Civilization, sys?: CitySystemsReport): number {
  if (!civ.bonds || civ.bonds.length === 0) return 0;
  let paid = 0;
  let hadMissedPayment = false;
  const remaining: MunicipalBond[] = [];
  for (const bond of civ.bonds) {
    if ((bond.graceTicks ?? 0) > 0) {
      bond.graceTicks = Math.max(0, (bond.graceTicks ?? 0) - 1);
      remaining.push(bond);
      continue;
    }
    const scheduled = bond.remainingTicks > 0;
    let fullyPaid = true;
    if (scheduled) {
      const due = bond.paymentPerTick;
      if (civ.gold < due && (civ.reserveFundGold ?? 0) > 0) {
        const reserveBal = Math.max(0, Number((civ.reserveFundGold ?? 0).toFixed(2)));
        const need = Number(Math.max(0, due - civ.gold).toFixed(2));
        const draw = Number(Math.min(reserveBal, need).toFixed(2));
        if (draw > 0) {
          civ.reserveFundGold = Math.max(0, Number((reserveBal - draw).toFixed(2)));
          civ.gold = Number((civ.gold + draw).toFixed(2));
        }
      }
      const actualPaid = Math.min(due, Math.max(0, Number(civ.gold.toFixed(2))));
      const shortfall = Number(Math.max(0, due - actualPaid).toFixed(2));
      civ.gold = Math.max(0, Number((civ.gold - actualPaid).toFixed(2)));
      paid += actualPaid;
      bond.remainingTicks = Math.max(0, bond.remainingTicks - 1);
      if (shortfall > 0.005) {
        fullyPaid = false;
        bond.arrears = Number(((bond.arrears ?? 0) + shortfall * 1.05).toFixed(2));
        bond.missedPayments = (bond.missedPayments ?? 0) + 1;
        hadMissedPayment = true;
      }
    }
    if (fullyPaid && (bond.arrears ?? 0) > 0 && civ.gold > 0) {
      const rate = scheduled ? bond.paymentPerTick * 0.5 : bond.paymentPerTick;
      const catchup = Math.min(civ.gold, bond.arrears ?? 0, Number(rate.toFixed(2)));
      civ.gold = Math.max(0, Number((civ.gold - catchup).toFixed(2)));
      bond.arrears = Math.max(0, Number(((bond.arrears ?? 0) - catchup).toFixed(2)));
      paid += catchup;
      if (bond.arrears <= 0.05) {
        bond.arrears = 0;
        bond.missedPayments = 0;
      }
    }
    if (bond.remainingTicks > 0 || (bond.arrears ?? 0) > 0.05) {
      remaining.push(bond);
    }
  }
  if (hadMissedPayment) {
    civ.health = Math.max(15, civ.health - 2);
  }
  civ.bonds = remaining;
  civ.creditRating = computeCreditRating(civ, sys);
  return paid;
}

// [feat-budget-emergency]
/**
 * Megaproject Bonds: large, long-term debt raised for one of the city's big named projects. Unlike the three
 * ordinary tiers (unchanged above) they have a credit floor and a debt cap:
 *  - the city's credit rating must be at least MEGAPROJECT_CREDIT_FLOOR ('A'): AAA, AA and A may borrow, BBB and Junk
 *    may not;
 *  - all bond debt still owed (installments left plus arrears) plus the new bond's full repayment must stay under
 *    `megaprojectDebtCap` (a base plus 80 ticks of tax income).
 * They count toward the usual limit of 3 active bonds, pay down like every other bond (tickBondsForCiv), and remember
 * their project (`MunicipalBond.project`, saved).
 */
export interface MegaprojectBondProject {
  id: MegaprojectBondProjectId;
  label: string;
  /** What the money builds, in plain words. */
  builds: string;
  principal: number;
  totalTicks: number;
}

export const MEGAPROJECT_BOND_PROJECTS: Record<MegaprojectBondProjectId, MegaprojectBondProject> = {
  grand_works: {
    id: 'grand_works',
    label: 'Grand Works Megaproject Bond',
    builds: 'any large civic works: bridges, highways, rail',
    principal: 2500,
    totalTicks: 150,
  },
  stadium: {
    id: 'stadium',
    label: 'Stadium Megaproject Bond',
    builds: 'a Stadium or Arena',
    principal: 3500,
    totalTicks: 180,
  },
  theme_park: {
    id: 'theme_park',
    label: 'Theme Park Megaproject Bond',
    builds: 'a Theme Park and its rides',
    principal: 4000,
    totalTicks: 200,
  },
  airport: {
    id: 'airport',
    label: 'Airport Megaproject Bond',
    builds: 'an Airport and its runways',
    principal: 5000,
    totalTicks: 240,
  },
};

export const MEGAPROJECT_BOND_PROJECT_IDS: readonly MegaprojectBondProjectId[] = [
  'grand_works',
  'stadium',
  'theme_park',
  'airport',
];

// [review-fix] Megaproject pricing: interest per year of term by rating (plus the macro cycle's bump), so a longer
// bond costs more in total, and a one-off origination fee kept from the proceeds, so borrowing and repaying at once is
// not free. Per year these stay below the old tiers (8.5-12 %/yr), which are short; in total a long megaproject at A
// costs about what the old Megaproject tier does.
export const MEGAPROJECT_APR_BY_RATING: Record<CreditRating, number> = { AAA: 4, AA: 5, A: 6.5, BBB: 8, Junk: 10 };
export const MEGAPROJECT_ORIGINATION_FEE_PCT = 1.5;
/** Ticks in a year for bond pricing (one game year at the default pace). */
export const BOND_PRICING_YEAR_TICKS = 96;

/** Total interest (in % of principal, over the whole term) a megaproject bond of `totalTicks` gets at `rating`. */
export function megaprojectInterestPct(
  ctx: Pick<WorldContext, 'macroCycle'> | undefined,
  rating: CreditRating,
  totalTicks: number
): number {
  const apr = Math.max(2, MEGAPROJECT_APR_BY_RATING[rating] + (ctx?.macroCycle?.bondRateDeltaPct ?? 0));
  return Number(((apr * Math.max(1, totalTicks)) / BOND_PRICING_YEAR_TICKS).toFixed(2));
}

/** Gold kept from a megaproject bond's proceeds as the origination fee. */
export function megaprojectOriginationFee(principal: number): number {
  return Math.round((Math.max(0, principal) * MEGAPROJECT_ORIGINATION_FEE_PCT) / 100);
}
// [/review-fix]

/** Lowest credit rating that may issue a Megaproject Bond. */
export const MEGAPROJECT_CREDIT_FLOOR: CreditRating = 'A';
/** Debt cap = this base + MEGAPROJECT_DEBT_CAP_TAX_TICKS ticks of tax income. */
export const MEGAPROJECT_DEBT_CAP_BASE = 3000;
export const MEGAPROJECT_DEBT_CAP_TAX_TICKS = 80;

const CREDIT_RANK: Record<CreditRating, number> = { Junk: 0, BBB: 1, A: 2, AA: 3, AAA: 4 };

/** True when `rating` is at or above `floor`. */
export function meetsCreditFloor(rating: CreditRating, floor: CreditRating = MEGAPROJECT_CREDIT_FLOOR): boolean {
  return CREDIT_RANK[rating] >= CREDIT_RANK[floor];
}

/** Most bond debt (gold still owed, including the new bond) a city may carry when it raises a Megaproject Bond. */
export function megaprojectDebtCap(civ: Civilization, sys?: CitySystemsReport): number {
  const taxIncome = Math.max(0, sys?.taxGoldPerTick ?? civ.population * 0.1);
  return Math.round(MEGAPROJECT_DEBT_CAP_BASE + MEGAPROJECT_DEBT_CAP_TAX_TICKS * taxIncome);
}

/** Terms a Megaproject Bond would get today, and whether it may be issued (with the reason in plain words if not). */
export function quoteMegaprojectBond(
  ctx: Pick<WorldContext, 'macroCycle'> | undefined,
  civ: Civilization,
  projectId: MegaprojectBondProjectId,
  sys?: CitySystemsReport
): {
  ok: boolean;
  reason?: string;
  rating: CreditRating;
  ratePct: number;
  paymentPerTick: number;
  totalRepay: number;
  debtAfter: number;
  debtCap: number;
  /** [review-fix] Origination fee kept from the proceeds (the city receives principal - feeGold). */
  feeGold: number;
} {
  const project = MEGAPROJECT_BOND_PROJECTS[projectId] ?? MEGAPROJECT_BOND_PROJECTS.grand_works;
  const rating = computeCreditRating(civ, sys);
  const ratePct = megaprojectInterestPct(ctx, rating, project.totalTicks); // [review-fix] rating x term
  const feeGold = megaprojectOriginationFee(project.principal);
  const totalRepay = project.principal * (1 + ratePct / 100);
  const paymentPerTick = Number((totalRepay / project.totalTicks).toFixed(2));
  const debtAfter = getTotalBondDebt(civ) + Math.round(totalRepay);
  const debtCap = megaprojectDebtCap(civ, sys);
  const base = { rating, ratePct, paymentPerTick, totalRepay: Math.round(totalRepay), debtAfter, debtCap, feeGold };
  if (!civ.isAlive) return { ok: false, reason: 'No active civilization found.', ...base };
  if ((civ.bonds ?? []).length >= 3) {
    return { ok: false, reason: 'Maximum of 3 active Municipal Bonds reached. Pay one off first.', ...base };
  }
  if (!meetsCreditFloor(rating)) {
    return {
      ok: false,
      reason: `Credit rating ${rating} is below the ${MEGAPROJECT_CREDIT_FLOOR} needed for a Megaproject Bond. Build up the reserve fund, keep citizens healthy and pay down existing debt.`,
      ...base,
    };
  }
  if (debtAfter > debtCap) {
    return {
      ok: false,
      reason: `The city would owe ${debtAfter} gold, over its debt limit of ${debtCap}. Pay down bonds or raise tax income first.`,
      ...base,
    };
  }
  return { ok: true, ...base };
}

/** Issues a Megaproject Bond for the chosen civ (checks the credit floor and the debt cap). */
export function issueMegaprojectBond(
  ctx: WorldContext,
  projectId: MegaprojectBondProjectId,
  sys?: CitySystemsReport
): { ok: boolean; bond?: MunicipalBond; reason?: string } {
  const civ = ctx.getCiv(ctx.chosenCivId);
  if (!civ || !civ.isAlive) return { ok: false, reason: 'No active civilization found.' };
  const project = MEGAPROJECT_BOND_PROJECTS[projectId];
  if (!project) return { ok: false, reason: 'Unknown megaproject.' };
  const q = quoteMegaprojectBond(ctx, civ, projectId, sys);
  civ.creditRating = q.rating;
  if (!q.ok) return { ok: false, reason: q.reason };
  if (!civ.bonds) civ.bonds = [];
  const bond: MunicipalBond = {
    id: `bond-grand_megaproject-${projectId}-${ctx.paceYear}-${ctx.nextId()}`,
    tier: 'grand_megaproject',
    label: project.label,
    principal: project.principal,
    remainingTicks: project.totalTicks,
    totalTicks: project.totalTicks,
    paymentPerTick: q.paymentPerTick,
    interestRatePct: q.ratePct,
    project: projectId,
  };
  civ.bonds.push(bond);
  civ.gold += project.principal - q.feeGold; // [review-fix] origination fee
  civ.creditRating = computeCreditRating(civ, sys);
  ctx.addChronicle(
    `Issued ${project.label} for ${project.builds}: +${project.principal - q.feeGold} gold (${project.principal} less a ${q.feeGold} gold fee) at ${q.ratePct}% over the term, repaid at ${q.paymentPerTick} gold a tick for ${project.totalTicks} ticks.`,
    'info',
    civ.capital ?? undefined
  );
  return { ok: true, bond };
}
// [/feat-budget-emergency]
