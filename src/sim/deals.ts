import { BusinessDealId, Civilization, AdvisorPetition, WorldContext } from '../types.ts';
import { formatTicksAsRealTime, ticksUntilPaceYear } from './calendar.ts';

/**
 * Re-charter cooldown after a repeal, in pace-clock years (12 ticks each; sim/calendar.ts). `acceptedYear` and
 * `cancelledYear` are pace-clock years too: saves from before calendar pacing stored the old calendar year, which
 * ran on the same clock, so they still compare correctly.
 */
const DEAL_RECHARTER_COOLDOWN_YEARS = 2;

export interface BusinessDealDef {
  id: BusinessDealId;
  advisorName: string;
  advisorRole: string;
  title: string;
  description: string;
  upsideSummary: string;
  downsideSummary: string;
  upfrontGold: number;
  goldPerTick: number;
  pollDelta: number;
  crimeDelta: number;
  transitBoost: number;
  minEra: 1 | 2 | 3 | 4 | 5;
}

export const BUSINESS_DEAL_DEFS: Record<BusinessDealId, BusinessDealDef> = {
  regional_highway_grant: {
    id: 'regional_highway_grant',
    advisorName: 'Consul Aurelia',
    advisorRole: 'Infrastructure Envoy',
    title: 'Federal Highway & Viaduct Grant',
    description: 'Regional ministries offer upfront roadwork bonds in exchange for heavy regional truck corridors.',
    upsideSummary: '+180🪙 upfront · +2.5🪙/t commerce · +12% transit mobility',
    downsideSummary: '+6 corridor smog near highways',
    upfrontGold: 180,
    goldPerTick: 2.5,
    pollDelta: 6,
    crimeDelta: 0,
    transitBoost: 12,
    minEra: 2,
  },
  freight_logistics_hub: {
    id: 'freight_logistics_hub',
    advisorName: 'Guildmaster Torin',
    advisorRole: 'Freight Syndicate',
    title: 'Continental Freight Rail Charter',
    description: 'Private rail barons co-fund switching yards & container sidings for steady freight tariffs.',
    upsideSummary: '+140🪙 upfront · +4.2🪙/t rail tariff · +15% freight rail shift',
    downsideSummary: '+8 industrial rail noise/smog',
    upfrontGold: 140,
    goldPerTick: 4.2,
    pollDelta: 8,
    crimeDelta: 2,
    transitBoost: 15,
    minEra: 2,
  },
  eco_transit_initiative: {
    id: 'eco_transit_initiative',
    advisorName: 'Architect Lyra',
    advisorRole: 'Civic Ecology Chair',
    title: 'Green Streetcar & Electrification Pact',
    description: 'Invest municipal funds into low-noise trams and particulate scrubbers across every ward.',
    upsideSummary: '-12 smog · +18% mass transit share',
    downsideSummary: '-1.8🪙/t clean transit operating grant',
    upfrontGold: 40,
    goldPerTick: -1.8,
    pollDelta: -12,
    crimeDelta: 0,
    transitBoost: 18,
    minEra: 2,
  },
  grand_casino_strip: {
    id: 'grand_casino_strip',
    advisorName: 'Magnate Vex',
    advisorRole: 'Tourism Consortium',
    title: 'Grand Pavilion & Gaming Charter',
    description: 'License glittering gaming pavilions that flood city coffers while testing precinct patrols.',
    upsideSummary: '+320🪙 upfront · +7.5🪙/t tourism tax',
    downsideSummary: '+14 street crime pressure',
    upfrontGold: 320,
    goldPerTick: 7.5,
    pollDelta: 3,
    crimeDelta: 14,
    transitBoost: 0,
    minEra: 2,
  },
  waste_to_energy: {
    id: 'waste_to_energy',
    advisorName: 'Engineer Soren',
    advisorRole: 'Power & Utilities',
    title: 'Waste-to-Energy Thermal Plant',
    description: 'Convert municipal refuse into grid megawatts and sell surplus peak power.',
    upsideSummary: '+160🪙 upfront · +3.4🪙/t energy sales',
    downsideSummary: '+10 industrial smog plume',
    upfrontGold: 160,
    goldPerTick: 3.4,
    pollDelta: 10,
    crimeDelta: 0,
    transitBoost: 0,
    minEra: 2,
  },
  toll_bridge_charter: {
    id: 'toll_bridge_charter',
    advisorName: 'Treasurer Helena',
    advisorRole: 'Port & Bridge Authority',
    title: 'Harbor Bridge Authority Bond',
    description: 'Charter private span maintenance with commuter pass rebates on ferries & bridges.',
    upsideSummary: '+210🪙 upfront · +3.8🪙/t crossing royalties · +8% transit',
    downsideSummary: '+3 commuter delay tolerance pressure',
    upfrontGold: 210,
    goldPerTick: 3.8,
    pollDelta: 2,
    crimeDelta: 0,
    transitBoost: 8,
    minEra: 1,
  },
};

export const BUSINESS_DEAL_ORDER: readonly BusinessDealId[] = [
  'toll_bridge_charter',
  'regional_highway_grant',
  'freight_logistics_hub',
  'eco_transit_initiative',
  'grand_casino_strip',
  'waste_to_energy',
];

export const WASTE_TO_ENERGY_IMPORT_MULT = 1.12;

export function hasActiveDeal(
  civ: Pick<Civilization, 'activeDeals'> | null | undefined,
  dealId: BusinessDealId
): boolean {
  if (!civ?.activeDeals) return false;
  for (let i = 0; i < civ.activeDeals.length; i++) {
    const deal = civ.activeDeals[i];
    if (deal.id === dealId && deal.active) return true;
  }
  return false;
}

export function computeActiveDealsEffects(civ: Civilization): {
  goldPerTick: number;
  pollDelta: number;
  crimeDelta: number;
  transitBoost: number;
  activeIds: BusinessDealId[];
} {
  let goldPerTick = 0;
  let pollDelta = 0;
  let crimeDelta = 0;
  let transitBoost = 0;
  const activeIds: BusinessDealId[] = [];
  for (const deal of civ.activeDeals ?? []) {
    if (!deal.active) continue;
    const def = BUSINESS_DEAL_DEFS[deal.id];
    if (!def) continue;
    goldPerTick += def.goldPerTick;
    pollDelta += def.pollDelta;
    crimeDelta += def.crimeDelta;
    transitBoost += def.transitBoost;
    activeIds.push(deal.id);
  }
  return { goldPerTick, pollDelta, crimeDelta, transitBoost, activeIds };
}

export function generateAdvisorPetition(ctx: WorldContext): AdvisorPetition | null {
  const chosen = ctx.getCiv(ctx.chosenCivId);
  if (!chosen || !chosen.isAlive) return null;
  const blockedSet = new Set(
    (chosen.activeDeals ?? [])
      .filter(
        (d) =>
          d.active ||
          (d.cancelledYear !== undefined &&
            ctx.paceYear - d.cancelledYear < DEAL_RECHARTER_COOLDOWN_YEARS &&
            !ctx.infiniteMana)
      )
      .map((d) => d.id)
  );
  const candidates = BUSINESS_DEAL_ORDER.filter(
    (id) => !blockedSet.has(id) && BUSINESS_DEAL_DEFS[id].minEra <= chosen.era
  );
  if (candidates.length === 0) return null;
  const chosenId = candidates[Math.abs(ctx.totalTicks + chosen.population) % candidates.length];
  const def = BUSINESS_DEAL_DEFS[chosenId];
  return {
    id: `pet-${chosenId}-${ctx.paceYear}-${ctx.totalTicks}`,
    dealId: def.id,
    advisorName: def.advisorName,
    advisorRole: def.advisorRole,
    title: def.title,
    description: def.description,
    upsideSummary: def.upsideSummary,
    downsideSummary: def.downsideSummary,
    upfrontGold: def.upfrontGold,
    goldPerTick: def.goldPerTick,
  };
}

export function acceptBusinessDeal(ctx: WorldContext, dealId: BusinessDealId): boolean {
  const chosen = ctx.getCiv(ctx.chosenCivId);
  const def = BUSINESS_DEAL_DEFS[dealId];
  if (!chosen || !def) return false;
  if (!ctx.infiniteMana && chosen.era < def.minEra) return false;
  if (!chosen.activeDeals) chosen.activeDeals = [];
  const existing = chosen.activeDeals.find((d) => d.id === dealId);
  if (existing?.active) return false;
  if (
    existing &&
    existing.cancelledYear !== undefined &&
    ctx.paceYear - existing.cancelledYear < DEAL_RECHARTER_COOLDOWN_YEARS &&
    !ctx.infiniteMana
  ) {
    const waitTicks = ticksUntilPaceYear(ctx, existing.cancelledYear + DEAL_RECHARTER_COOLDOWN_YEARS);
    ctx.addChronicle(
      `"${def.title}" cannot be re-chartered for another ${formatTicksAsRealTime(waitTicks)}.`,
      'warn',
      chosen.capital ?? undefined
    );
    return false;
  }

  let upfrontGranted = 0;
  if (existing) {
    existing.active = true;
    existing.acceptedYear = ctx.paceYear;
    if (!existing.claimedUpfront) {
      existing.claimedUpfront = true;
      upfrontGranted = def.upfrontGold;
      chosen.gold += upfrontGranted;
    }
  } else {
    upfrontGranted = def.upfrontGold;
    chosen.activeDeals.push({
      id: dealId,
      acceptedYear: ctx.paceYear,
      active: true,
      claimedUpfront: true,
    });
    chosen.gold += upfrontGranted;
  }
  if (ctx.pendingPetition?.dealId === dealId) {
    ctx.pendingPetition = null;
  }
  ctx.addChronicle(
    `Charter signed: "${def.title}" (${upfrontGranted > 0 ? `+${upfrontGranted}🪙 upfront, ` : 're-activated, '}${def.goldPerTick >= 0 ? '+' : ''}${def.goldPerTick}🪙/t).`,
    'good',
    chosen.capital ?? undefined
  );
  return true;
}

export function cancelBusinessDeal(ctx: WorldContext, dealId: BusinessDealId): boolean {
  const chosen = ctx.getCiv(ctx.chosenCivId);
  if (!chosen?.activeDeals) return false;
  const target = chosen.activeDeals.find((d) => d.id === dealId && d.active);
  if (!target) return false;
  const def = BUSINESS_DEAL_DEFS[dealId];
  const buyoutFee = Math.round((def?.upfrontGold ?? 100) * 0.25);
  if (!ctx.infiniteMana && chosen.gold < buyoutFee) {
    ctx.addChronicle(
      `Need ${buyoutFee}🪙 in treasury to buy out "${def?.title ?? dealId}".`,
      'warn',
      chosen.capital ?? undefined
    );
    return false;
  }
  if (!ctx.infiniteMana) {
    chosen.gold = Math.max(0, chosen.gold - buyoutFee);
  }
  target.active = false;
  target.cancelledYear = ctx.paceYear;
  ctx.addChronicle(
    `Repealed "${def?.title ?? dealId}" (buyout fee -${buyoutFee}🪙).`,
    'warn',
    chosen.capital ?? undefined
  );
  return true;
}
