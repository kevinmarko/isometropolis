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
  const totalDebt = bonds.reduce((s, b) => s + b.principal + (b.arrears ?? 0) * 2, 0);
  const missedTotal = bonds.reduce((s, b) => s + (b.missedPayments ?? 0), 0);
  const taxIncome = sys?.taxGoldPerTick ?? civ.population * 0.1;
  const health = civ.health;
  let score = 70 + Math.min(25, taxIncome * 0.9) + (health - 65) * 0.4;
  if (civ.gold < 15) score -= 25;
  score -= totalDebt * 0.015;
  score -= bonds.length * 6;
  score -= missedTotal * 14;
  if (score >= 92) return 'AAA';
  if (score >= 76) return 'AA';
  if (score >= 60) return 'A';
  if (score >= 42) return 'BBB';
  return 'Junk';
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
  const rateBump = rating === 'AAA' ? -1 : rating === 'AA' ? 0 : rating === 'A' ? 2 : 4;
  const effRate = Math.max(4, def.interestRatePct + rateBump);
  const totalRepay = def.principal * (1 + effRate / 100);
  const paymentPerTick = Number((totalRepay / def.totalTicks).toFixed(2));

  const bond: MunicipalBond = {
    id: `bond-${tier}-${ctx.year}-${ctx.nextId()}`,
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

export function tickBondsForCiv(civ: Civilization, sys?: CitySystemsReport): number {
  if (!civ.bonds || civ.bonds.length === 0) return 0;
  let paid = 0;
  let hadMissedPayment = false;
  const remaining: MunicipalBond[] = [];
  for (const bond of civ.bonds) {
    const due = bond.paymentPerTick;
    if (civ.gold + 1e-6 >= due) {
      civ.gold = Math.max(0, Number((civ.gold - due).toFixed(2)));
      paid += due;
      bond.remainingTicks = Math.max(0, bond.remainingTicks - 1);
      if ((bond.arrears ?? 0) > 0 && civ.gold > 0) {
        const catchup = Math.min(civ.gold, bond.arrears ?? 0, Number((due * 0.5).toFixed(2)));
        civ.gold = Math.max(0, Number((civ.gold - catchup).toFixed(2)));
        bond.arrears = Math.max(0, Number(((bond.arrears ?? 0) - catchup).toFixed(2)));
        paid += catchup;
        if (bond.arrears <= 0.05) {
          bond.arrears = 0;
          bond.missedPayments = Math.max(0, (bond.missedPayments ?? 0) - 1);
        }
      }
    } else {
      const actualPaid = Math.max(0, Number(civ.gold.toFixed(2)));
      const shortfall = Math.max(0, due - actualPaid);
      civ.gold = 0;
      paid += actualPaid;
      bond.arrears = Number(((bond.arrears ?? 0) + shortfall * 1.05).toFixed(2));
      bond.missedPayments = (bond.missedPayments ?? 0) + 1;
      hadMissedPayment = true;
    }
    if (bond.remainingTicks > 0 || (bond.arrears ?? 0) > 0.05) {
      if (bond.remainingTicks === 0 && (bond.arrears ?? 0) > 0.05) {
        bond.remainingTicks = 1;
      }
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
