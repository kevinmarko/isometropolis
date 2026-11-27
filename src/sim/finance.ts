import {
  Civilization,
  CreditRating,
  MunicipalBond,
  WorldContext,
} from '../types.ts';
import { CitySystemsReport } from './citySystems.ts';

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
};

export function computeCreditRating(
  civ: Civilization,
  sys?: CitySystemsReport
): CreditRating {
  const bonds = civ.bonds ?? [];
  const totalDebt = bonds.reduce((s, b) => {
    const remRatio = b.totalTicks > 0 ? Math.max(0, Math.min(1, b.remainingTicks / b.totalTicks)) : 0;
    return s + b.principal * remRatio + (b.arrears ?? 0) * 2;
  }, 0);
  const missedTotal = bonds.reduce((s, b) => s + (b.missedPayments ?? 0), 0);
  const taxIncome = sys?.taxGoldPerTick ?? civ.population * 0.1;
  const health = civ.health;
  let score = 70 + Math.min(25, taxIncome * 0.9) + (health - 65) * 0.4;
  if (civ.gold < 15) score -= 25;
  score += Math.min(12, Math.floor(Math.max(0, civ.reserveFundGold ?? 0) / 80));
  score -= totalDebt * 0.015;
  score -= bonds.length * 6;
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
  const civ = ctx.getCiv(ctx.chosenCivId);
  const def = BOND_TIERS[tier];
  if (!civ || !civ.isAlive || !def) {
    return { ok: false, reason: 'No active civilization found.' };
  }
  if (!civ.bonds) civ.bonds = [];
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
  const newRatePct = getEffectiveBondInterestPct(ctx, civ, bond.tier, sys);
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
