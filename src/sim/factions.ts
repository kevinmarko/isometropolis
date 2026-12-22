import {
  CitySystemsReport,
  CivFactionTileScan,
  accumulateFactionTileScan,
  createDefaultOrdinances,
  createFactionTileScan,
  evaluateCitySystems,
  finalizeFactionTileScan,
} from './citySystems.ts';
import { createDefaultBudget } from './constants.ts';
import { computeActiveDealsEffects } from './deals.ts';
import { isRoadPassable } from './maritime.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
import { applyFlatTaxRate, getTaxFactionDeltas } from './macroFinance.ts';
import {
  ActiveCharterBuff,
  CivicDilemma,
  CivicDilemmaChoice,
  Civilization,
  CouncilCrisisKind,
  FactionId,
  FactionStanding,
  MAP_SIZE,
  WorldContext,
} from '../types.ts';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export const FACTION_ORDER: readonly FactionId[] = [
  'merchants',
  'commuters',
  'ecologists',
  'clergy',
];

export interface FactionDef {
  id: FactionId;
  name: string;
  shortName: string;
  icon: string;
  color: string;
  lobbyCostGold: number;
  lobbyCostFaith: number;
  lobbyLabel: string;
  exaltedPerkSummary: string;
  revoltPenaltySummary: string;
  domainSummary: string;
}

export const FACTION_DEFS: Record<FactionId, FactionDef> = {
  merchants: {
    id: 'merchants',
    name: 'Merchants Guild',
    shortName: 'Merchants',
    icon: '💰',
    color: '#fbbf24',
    lobbyCostGold: 35,
    lobbyCostFaith: 0,
    lobbyLabel: 'Guild Banquet (35🪙)',
    exaltedPerkSummary: '+12% Commercial & Tax Gold',
    revoltPenaltySummary: '-16% Commercial & Tax Gold',
    domainSummary: 'Favors low taxes, full retail supply chains, active trade routes, seaports & Night Markets.',
  },
  commuters: {
    id: 'commuters',
    name: 'Commuter Union',
    shortName: 'Commuters',
    icon: '🚆',
    color: '#38bdf8',
    lobbyCostGold: 35,
    lobbyCostFaith: 0,
    lobbyLabel: 'Fare Rebates (35🪙)',
    exaltedPerkSummary: '+6% Worker & Industrial Staffing',
    revoltPenaltySummary: '-10% Staffing Slowdown',
    domainSummary: 'Favors mass transit share, smooth roads, funded Roads & Transit budgets & free passes.',
  },
  ecologists: {
    id: 'ecologists',
    name: 'Eco Wardens',
    shortName: 'Eco Wardens',
    icon: '🌿',
    color: '#4ade80',
    lobbyCostGold: 35,
    lobbyCostFaith: 0,
    lobbyLabel: 'Canopy Grant (35🪙)',
    exaltedPerkSummary: '+6 City Appeal & +1 Health/t',
    revoltPenaltySummary: '-8 City Appeal',
    domainSummary: 'Favors clean air, parks, biodomes, Clean Air scrubbers, Eco-Transit & Verdant Shepherd.',
  },
  clergy: {
    id: 'clergy',
    name: 'Pantheon Clergy',
    shortName: 'Clergy',
    icon: '✨',
    color: '#c084fc',
    lobbyCostGold: 0,
    lobbyCostFaith: 18,
    lobbyLabel: 'Sacred Tithe (18⚡)',
    exaltedPerkSummary: '+20% Faith & +10% Lore',
    revoltPenaltySummary: '-18% Faith & -8% Lore',
    domainSummary: 'Favors temples, shrines, wonders, consecrated Patron Aspects, festivals & public health.',
  },
};

export function approvalToFactionStatus(approval: number): FactionStanding['status'] {
  if (approval < 25) return 'revolt';
  if (approval <= 44) return 'angry';
  if (approval <= 64) return 'neutral';
  if (approval <= 82) return 'pleased';
  return 'exalted';
}

export function formatFactionStatusLabel(status: FactionStanding['status']): string {
  switch (status) {
    case 'exalted':
      return 'Exalted';
    case 'pleased':
      return 'Pleased';
    case 'neutral':
      return 'Neutral';
    case 'angry':
      return 'Angry';
    case 'revolt':
      return 'Revolt';
  }
}

/** Starting approval for every faction: new worlds, legacy saves without factions and missing values alike. */
export const DEFAULT_FACTION_APPROVAL = 62;

/** Per-faction lobbying cooldown (ticks). Stops one treasury dump from buying Exalted standing instantly. */
export const LOBBY_COOLDOWN_TICKS = 10;

export function createInitialFactions(initialApproval = DEFAULT_FACTION_APPROVAL): Record<FactionId, FactionStanding> {
  const base = clamp(Math.round(initialApproval), 0, 100);
  const status = approvalToFactionStatus(base);
  return {
    merchants: {
      id: 'merchants',
      approval: base,
      trend: 0,
      status,
      driverSummary: 'Balanced commerce & tariffs',
    },
    commuters: {
      id: 'commuters',
      approval: base,
      trend: 0,
      status,
      driverSummary: 'Steady street & transit flow',
    },
    ecologists: {
      id: 'ecologists',
      approval: base,
      trend: 0,
      status,
      driverSummary: 'Clean air & green canopy',
    },
    clergy: {
      id: 'clergy',
      approval: base,
      trend: 0,
      status,
      driverSummary: 'Harmonious civic shrines',
    },
  };
}

export function cloneFactionsRecord(
  factions?: Record<FactionId, FactionStanding>
): Record<FactionId, FactionStanding> {
  const defaults = createInitialFactions();
  if (!factions) return defaults;
  const out = { ...defaults };
  for (const id of FACTION_ORDER) {
    const src = factions[id];
    if (src) {
      const approval = clamp(
        typeof src.approval === 'number' && Number.isFinite(src.approval)
          ? Math.round(src.approval)
          : DEFAULT_FACTION_APPROVAL,
        0,
        100
      );
      out[id] = {
        id,
        approval,
        trend: typeof src.trend === 'number' && Number.isFinite(src.trend) ? Math.round(src.trend) : 0,
        status: src.status ?? approvalToFactionStatus(approval),
        driverSummary: src.driverSummary || defaults[id].driverSummary,
      };
    }
  }
  return out;
}

export interface FactionYieldModifiers {
  comTaxGoldMult: number;
  staffingMult: number;
  appealDelta: number;
  healthRecoveryBonus: number;
  faithMult: number;
  loreMult: number;
}

export function getFactionYieldModifiers(civ: Pick<Civilization, 'factions'>): FactionYieldModifiers {
  const factions = civ.factions;
  if (!factions) {
    return {
      comTaxGoldMult: 1,
      staffingMult: 1,
      appealDelta: 0,
      healthRecoveryBonus: 0,
      faithMult: 1,
      loreMult: 1,
    };
  }

  const mApp = factions.merchants?.approval ?? DEFAULT_FACTION_APPROVAL;
  const cApp = factions.commuters?.approval ?? DEFAULT_FACTION_APPROVAL;
  const eApp = factions.ecologists?.approval ?? DEFAULT_FACTION_APPROVAL;
  const pApp = factions.clergy?.approval ?? DEFAULT_FACTION_APPROVAL;

  const comTaxGoldMult = mApp >= 83 ? 1.12 : mApp < 25 ? 0.84 : 1;
  const staffingMult = cApp >= 83 ? 1.06 : cApp < 25 ? 0.9 : 1;
  const appealDelta = eApp >= 83 ? 6 : eApp < 25 ? -8 : 0;
  const healthRecoveryBonus = eApp >= 83 ? 1 : 0;
  const faithMult = pApp >= 83 ? 1.2 : pApp < 25 ? 0.82 : 1;
  const loreMult = pApp >= 83 ? 1.1 : pApp < 25 ? 0.92 : 1;

  return {
    comTaxGoldMult,
    staffingMult,
    appealDelta,
    healthRecoveryBonus,
    faithMult,
    loreMult,
  };
}

export interface CharterBuffModifiers {
  goldMult: number;
  transitBoost: number;
  pollDelta: number;
  faithMult: number;
  healthBonus: number;
}

export function getCharterBuffModifiers(
  civ: Pick<Civilization, 'activeCharterBuffs'>
): CharterBuffModifiers {
  let goldMult = 1;
  let transitBoost = 0;
  let pollDelta = 0;
  let faithMult = 1;
  let healthBonus = 0;

  for (const b of civ.activeCharterBuffs ?? []) {
    if (!b || b.remainingTicks <= 0) continue;
    if (typeof b.goldMult === 'number' && Number.isFinite(b.goldMult)) {
      goldMult *= b.goldMult;
    }
    if (typeof b.transitBoost === 'number' && Number.isFinite(b.transitBoost)) {
      transitBoost += b.transitBoost;
    }
    if (typeof b.pollDelta === 'number' && Number.isFinite(b.pollDelta)) {
      pollDelta += b.pollDelta;
    }
    if (typeof b.faithMult === 'number' && Number.isFinite(b.faithMult)) {
      faithMult *= b.faithMult;
    }
    if (typeof b.healthBonus === 'number' && Number.isFinite(b.healthBonus)) {
      healthBonus += b.healthBonus;
    }
  }

  return {
    goldMult: clamp(goldMult, 0.5, 2.0),
    transitBoost: clamp(transitBoost, -30, 50),
    pollDelta: clamp(pollDelta, -40, 40),
    faithMult: clamp(faithMult, 0.5, 2.0),
    healthBonus: clamp(healthBonus, -20, 30),
  };
}

export function upsertCharterBuff(civ: Civilization, buff: ActiveCharterBuff): void {
  if (!civ.activeCharterBuffs) {
    civ.activeCharterBuffs = [];
  }
  const idx = civ.activeCharterBuffs.findIndex((b) => b.id === buff.id);
  const cloned: ActiveCharterBuff = { ...buff };
  if (idx >= 0) {
    civ.activeCharterBuffs[idx] = cloned;
  } else {
    civ.activeCharterBuffs.push(cloned);
  }
}

export function tickActiveCharterBuffs(civ: Civilization): void {
  if (!civ.activeCharterBuffs || civ.activeCharterBuffs.length === 0) return;
  const next: ActiveCharterBuff[] = [];
  for (const b of civ.activeCharterBuffs) {
    const rem = Math.floor(b.remainingTicks) - 1;
    if (rem > 0) {
      next.push({ ...b, remainingTicks: rem });
    }
  }
  civ.activeCharterBuffs = next;
}

export function applyFactionDeltas(
  civ: Civilization,
  deltas?: Partial<Record<FactionId, number>>,
  positiveScale = 1,
  reasonNote?: string
): void {
  if (!civ.factions) {
    civ.factions = createInitialFactions();
  }
  if (!deltas) return;
  for (const fid of FACTION_ORDER) {
    const rawDelta = deltas[fid];
    if (typeof rawDelta !== 'number' || rawDelta === 0) continue;
    const effDelta =
      rawDelta > 0
        ? Math.max(1, Math.round(rawDelta * clamp(positiveScale, 0.25, 1)))
        : Math.round(rawDelta);
    const cur = civ.factions[fid] ?? createInitialFactions()[fid];
    const nextApproval = clamp(cur.approval + effDelta, 0, 100);
    civ.factions[fid] = {
      id: fid,
      approval: nextApproval,
      trend: nextApproval - cur.approval,
      status: approvalToFactionStatus(nextApproval),
      driverSummary: reasonNote ? `${reasonNote} (${effDelta > 0 ? '+' : ''}${effDelta})` : cur.driverSummary,
    };
  }
}

export function createLobbyCharterBuff(factionId: FactionId): ActiveCharterBuff {
  switch (factionId) {
    case 'merchants':
      return {
        id: 'lobby_merchants',
        label: 'Guild Trade Stipend',
        remainingTicks: 12,
        goldMult: 1.06,
      };
    case 'commuters':
      return {
        id: 'lobby_commuters',
        label: 'Commuter Fare Pass',
        remainingTicks: 12,
        transitBoost: 8,
      };
    case 'ecologists':
      return {
        id: 'lobby_ecologists',
        label: 'Canopy Planting Drive',
        remainingTicks: 12,
        pollDelta: -6,
        healthBonus: 2,
      };
    case 'clergy':
      return {
        id: 'lobby_clergy',
        label: 'Sacred Temple Offering',
        remainingTicks: 12,
        faithMult: 1.1,
      };
  }
}

/**
 * Faction tile census. Normally supplied by `evaluateCitySystems` (`sys.factionScan`, accumulated in its
 * existing owned-tile pass). The full-map fallback below only runs when no report is available (tests, tools).
 */
function getFactionTileScan(ctx: WorldContext, civId: number, sys?: CitySystemsReport): CivFactionTileScan {
  if (sys?.factionScan) return sys.factionScan;
  const scan = createFactionTileScan();
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = ctx.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (t.ownerCivId === civId) accumulateFactionTileScan(scan, t);
    }
  }
  return finalizeFactionTileScan(scan);
}

export function evaluateCivilizationFactions(
  ctx: WorldContext,
  civ: Civilization,
  sysOpt?: CitySystemsReport
): Record<FactionId, FactionStanding> {
  const prev = cloneFactionsRecord(civ.factions);
  if (!civ.isAlive) return prev;

  const sys = sysOpt ?? evaluateCitySystems(ctx, { reuseBorders: true }).get(civ.id);
  const scan = getFactionTileScan(ctx, civ.id, sys);
  const charterMods = getCharterBuffModifiers(civ);
  const deals = computeActiveDealsEffects(civ);
  const activeDealSet = new Set(deals.activeIds);
  const ordinances = civ.ordinances ?? createDefaultOrdinances();
  const budget = { ...createDefaultBudget(), ...(civ.budget ?? {}) };

  const civDistricts = ctx.districts.filter((d) => d.civId === civ.id);
  const freeTransitDistricts = civDistricts.filter((d) => d.policies?.freeTransitPass).length;
  const ecoDistricts = civDistricts.filter((d) => d.policies?.ecoDistrict).length;
  const taxReliefDistricts = civDistricts.filter((d) => d.policies?.taxRelief).length;

  // --- 1. Merchants Guild ---
  const taxRate = clamp(Math.round(civ.taxRate ?? 9), 4, 16);
  const supplyChainPct = sys?.supplyChainPct ?? 100;
  const avgCrime = sys?.avgCrime ?? 10;
  const activeRoutes = ctx.tradeRoutes.filter(
    (r) => r.active && (r.fromCivId === civ.id || r.toCivId === civ.id)
  ).length;
  const activeSeaports = Math.max(scan.activePorts, sys?.seaportExport?.activeSeaports ?? 0);
  const blockadedSeaports = Math.max(scan.blockadedPorts, sys?.seaportExport?.blockadedSeaports ?? 0);
  const missedBondPayments = (civ.bonds ?? []).reduce((s, b) => s + (b.missedPayments ?? 0), 0);
  const comDealsCount = [
    'toll_bridge_charter',
    'regional_highway_grant',
    'freight_logistics_hub',
    'grand_casino_strip',
  ].filter((id) => activeDealSet.has(id as never)).length;

  let merchantsEq = 58;
  const merchantPos: string[] = [];
  const merchantNeg: string[] = [];

  if (taxRate <= 8) {
    merchantsEq += (9 - taxRate) * 5;
    merchantPos.push(`low ${taxRate}% tax`);
  } else if (taxRate >= 13) {
    merchantsEq -= (taxRate - 11) * 7;
    merchantNeg.push(`high ${taxRate}% tax`);
  }

  if (supplyChainPct >= 95) {
    merchantsEq += supplyChainPct >= 110 ? 13 : 9;
    merchantPos.push(`${supplyChainPct}% supply chain`);
  } else if (supplyChainPct < 65 && (sys?.goodsDemanded ?? 0) > 0) {
    merchantsEq -= 10;
    merchantNeg.push(`low retail stock (${supplyChainPct}%)`);
  }

  if (activeRoutes > 0 || activeSeaports > 0) {
    merchantsEq += Math.min(16, activeRoutes * 5 + activeSeaports * 5);
    merchantPos.push(`${activeRoutes + activeSeaports} trade/port link(s)`);
  }
  if (ordinances.night_markets) {
    merchantsEq += 10;
    merchantPos.push('Night Markets');
  }
  const tourismGold = sys?.tourism?.totalTourismGold ?? civ.tourism?.totalTourismGold ?? 0;
  if (tourismGold >= 8) {
    merchantsEq += Math.min(10, 4 + Math.floor((tourismGold - 8) / 6));
    merchantPos.push(`tourism & nightlife (+${tourismGold.toFixed(0)}🪙/t)`);
  }
  if (comDealsCount > 0) {
    merchantsEq += Math.min(16, comDealsCount * 7);
    merchantPos.push(`${comDealsCount} business charter(s)`);
  }
  if (taxReliefDistricts > 0) {
    merchantsEq += Math.min(8, taxReliefDistricts * 4);
  }
  if (charterMods.goldMult > 1.02) {
    merchantsEq += 6;
  } else if (charterMods.goldMult < 0.96) {
    merchantsEq -= 8;
  }

  if (missedBondPayments > 0) {
    merchantsEq -= Math.min(26, missedBondPayments * 11);
    merchantNeg.push(`${missedBondPayments} missed bond payment(s)`);
  }
  if (civ.creditRating === 'Junk') {
    merchantsEq -= 16;
    merchantNeg.push('Junk credit rating');
  }
  if (avgCrime >= 55) {
    merchantsEq -= Math.min(22, 12 + Math.round((avgCrime - 55) * 0.45));
    merchantNeg.push(`high crime (${avgCrime})`);
  }
  if (blockadedSeaports > 0) {
    merchantsEq -= 18;
    merchantNeg.push('naval blockade');
  }

  // --- 2. Commuter Union ---
  const cStats = civ.commuteStats ?? ctx.commuteStatsByCiv?.get(civ.id);
  const modeSplit = cStats?.modeSplitPct;
  const massTransitShare = modeSplit
    ? (modeSplit.bus ?? 0) +
      (modeSplit.tram ?? 0) +
      (modeSplit.subway ?? 0) +
      (modeSplit.rail ?? 0) +
      (modeSplit.ferry ?? 0) +
      (modeSplit.park_and_ride ?? 0)
    : 0;
  const effectiveTransitPct = clamp((sys?.transitPct ?? 0) + charterMods.transitBoost, 0, 100);
  const potholedCount = Math.max(cStats?.potholedRoadCount ?? 0, scan.potholedRoadCount);
  const bottleneckCount = cStats?.topBottlenecks.length ?? 0;
  const roadsBudget = budget.roadsTransit;
  const avgTraffic = sys?.avgTraffic ?? 0;

  let commutersEq = 58;
  const commuterPos: string[] = [];
  const commuterNeg: string[] = [];

  if (massTransitShare >= 25 || effectiveTransitPct >= 40) {
    const shareBonus = Math.min(
      18,
      8 + Math.round(Math.max(0, Math.max(massTransitShare, effectiveTransitPct * 0.65) - 25) * 0.4)
    );
    commutersEq += shareBonus;
    commuterPos.push(
      massTransitShare >= 25
        ? `${Math.round(massTransitShare)}% transit mode share`
        : `${Math.round(effectiveTransitPct)}% transit coverage`
    );
  }
  if (
    (cStats && cStats.totalDailyTrips > 0 && cStats.avgCommuteMin <= 12) ||
    (!cStats && scan.roadCount >= 4 && avgTraffic <= 20)
  ) {
    commutersEq += 9;
    commuterPos.push(cStats ? `fast ${cStats.avgCommuteMin}m commutes` : 'smooth street flow');
  }
  if (roadsBudget >= 105) {
    commutersEq += Math.min(15, Math.max(5, Math.round((roadsBudget - 100) * 0.32)));
    commuterPos.push(`${roadsBudget}% Roads & Transit budget`);
  }
  if (ordinances.transit_subsidy) {
    commutersEq += 10;
    commuterPos.push('Transit Subsidy');
  }
  if (freeTransitDistricts > 0) {
    commutersEq += Math.min(10, freeTransitDistricts * 5);
    commuterPos.push(`${freeTransitDistricts} Free-Transit ward(s)`);
  }

  if (potholedCount >= 3) {
    commutersEq -= Math.min(30, 12 + (potholedCount - 3) * 4);
    commuterNeg.push(`${potholedCount} potholed roads`);
  }
  if (bottleneckCount >= 2 || (sys?.congestedRoads ?? 0) >= 4) {
    commutersEq -= Math.min(20, 9 + bottleneckCount * 3);
    commuterNeg.push(`${Math.max(bottleneckCount, 2)} traffic bottlenecks`);
  }
  if (roadsBudget < 80) {
    commutersEq -= Math.min(24, Math.max(8, Math.round((85 - roadsBudget) * 0.65)));
    commuterNeg.push(`austerity ${roadsBudget}% road funding`);
  }
  if (
    effectiveTransitPct < 20 &&
    (avgTraffic >= 50 || (cStats?.totalTollGold ?? 0) >= 6 || Boolean(civ.rushHourSurgeTolls))
  ) {
    commutersEq -= 15;
    commuterNeg.push('heavy traffic/tolls without transit');
  }

  // --- 3. Eco Wardens ---
  const effectivePollution = Math.max(0, (sys?.avgPollution ?? 0) + charterMods.pollDelta);
  const avgWaste = sys?.avgWaste ?? 0;

  let ecologistsEq = 58;
  const ecoPos: string[] = [];
  const ecoNeg: string[] = [];

  if (effectivePollution <= 18) {
    ecologistsEq += Math.min(14, 6 + Math.round((18 - effectivePollution) * 0.45));
    ecoPos.push(`clean air (${Math.round(effectivePollution)} smog)`);
  } else if (effectivePollution >= 38) {
    ecologistsEq -= Math.min(36, 16 + Math.round((effectivePollution - 38) * 0.7));
    ecoNeg.push(`heavy smog (${Math.round(effectivePollution)})`);
  } else if (effectivePollution >= 28) {
    ecologistsEq -= 6;
    ecoNeg.push(`hazy air (${Math.round(effectivePollution)} smog)`);
  }

  if (scan.parksAndBiodomes > 0) {
    ecologistsEq += Math.min(16, scan.parksAndBiodomes * 3);
    ecoPos.push('parks & biodomes');
  }
  if (ordinances.congestion_pricing) {
    commutersEq -= 9;
    commuterNeg.push('Congestion Pricing charges');
    ecologistsEq += 5;
    ecoPos.push('Congestion Pricing traffic drop');
  }
  if (ordinances.green_roof_mandate) {
    ecologistsEq += 8;
    ecoPos.push('Green Roof Mandate');
    merchantsEq -= 3;
    merchantNeg.push('green-roof compliance costs');
  }
  if (ordinances.nightlife_24h) {
    merchantsEq += 8;
    merchantPos.push('24-Hour Nightlife');
  }
  if (ordinances.historic_zone) {
    merchantsEq -= 3;
    merchantNeg.push('Historic Preservation limits');
  }
  if (ordinances.clean_air) {
    ecologistsEq += 11;
    ecoPos.push('Clean Air ordinance');
  }
  if (ordinances.zero_waste) {
    ecologistsEq += 10;
    ecoPos.push('Zero-Waste mandate');
  }
  if (activeDealSet.has('eco_transit_initiative')) {
    ecologistsEq += 11;
    ecoPos.push('Eco-Transit Pact');
  }
  if (ecoDistricts > 0) {
    ecologistsEq += Math.min(10, ecoDistricts * 5);
    ecoPos.push('Eco-Scrubber wards');
  }
  if (civ.deityAspect === 'verdant_shepherd') {
    ecologistsEq += 11;
    ecoPos.push('Verdant Shepherd patron');
  }
  const climateBonus = Object.entries(civ.diplomacyStandings ?? {}).reduce((sum, [cidStr, st]) => {
    const other = ctx.getCiv(Number(cidStr));
    if (!other || !other.isAlive) return sum;
    let b = 0;
    if (st?.climateAccordActive) b += 4;
    const targetNet = ctx.seaLevelReport?.byCiv?.[other.id]?.netCarbonPerTick ?? 0;
    if (st?.carbonTariffActive && targetNet > 0) b += 5;
    return sum + b;
  }, 0);
  if (climateBonus > 0) {
    ecologistsEq += Math.min(12, climateBonus);
    ecoPos.push('Climate Diplomacy');
  }

  const dirtyDeals =
    (activeDealSet.has('waste_to_energy') ? 1 : 0) +
    (activeDealSet.has('freight_logistics_hub') ? 1 : 0);
  if (dirtyDeals > 0) {
    ecologistsEq -=
      (activeDealSet.has('waste_to_energy') ? 13 : 0) +
      (activeDealSet.has('freight_logistics_hub') ? 10 : 0);
    ecoNeg.push('dirty industrial deal(s)');
  }
  if (avgWaste >= 50) {
    ecologistsEq -= Math.min(22, 11 + Math.round((avgWaste - 50) * 0.4));
    ecoNeg.push(`uncollected waste (${avgWaste})`);
  }

  // --- 4. Pantheon Clergy ---
  const effectiveHealth = clamp(civ.health + charterMods.healthBonus, 0, 100);
  const festivalActive = (civ.festivalTimer ?? 0) > 0;

  let clergyEq = 58;
  const clergyPos: string[] = [];
  const clergyNeg: string[] = [];

  if (scan.shrinesAndWonders > 0 || scan.culturalTemples > 0) {
    clergyEq += Math.min(18, scan.shrinesAndWonders * 6 + scan.culturalTemples * 2);
    clergyPos.push('temples & wonders');
  }
  if (civ.deityAspect) {
    clergyEq += 10 + Math.max(0, (civ.deityPerkTier ?? 1) - 1) * 3;
    clergyPos.push('consecrated Patron Deity');
  }
  if (festivalActive) {
    clergyEq += 12;
    clergyPos.push('Street Festival');
  }
  const archSets = sys?.archaeology?.activeSetCount ?? civ.archaeology?.activeSetCount ?? 0;
  const archFaith = sys?.archaeology?.totalFaithBonus ?? civ.archaeology?.totalFaithBonus ?? 0;
  if (archSets > 0 || archFaith >= 2) {
    clergyEq += Math.min(12, archSets * 5 + Math.round(archFaith));
    clergyPos.push('curated sacred relics');
  }
  if (ordinances.free_clinics) {
    clergyEq += 9;
    clergyPos.push('Free Public Clinics');
  }
  if (ordinances.nightlife_24h) {
    clergyEq -= 5;
    clergyNeg.push('24-Hour Nightlife');
  }
  if (ordinances.historic_zone) {
    clergyEq += 4;
    clergyPos.push('Historic Preservation Zone');
  }
  if (effectiveHealth >= 80) {
    clergyEq += 8;
    clergyPos.push(`high citizen health (${Math.round(effectiveHealth)}%)`);
  }
  if (charterMods.faithMult > 1.03) {
    clergyEq += 6;
  } else if (charterMods.faithMult < 0.95) {
    clergyEq -= 8;
  }

  if (civ.era >= 2 && scan.shrinesAndWonders === 0) {
    clergyEq -= 18;
    clergyNeg.push(`0 temples in Age ${civ.era}`);
  }
  if ((civ.deitySwitchCooldown ?? 0) > 12) {
    clergyEq -= 14;
    clergyNeg.push(`doctrine switch unrest (${civ.deitySwitchCooldown}t)`);
  }
  if (effectiveHealth < 50) {
    clergyEq -= Math.min(24, 12 + Math.round((50 - effectiveHealth) * 0.45));
    clergyNeg.push(`low health (${Math.round(effectiveHealth)}%)`);
  }
  if (scan.plaguedTiles > 0) {
    clergyEq -= Math.min(26, 12 + scan.plaguedTiles * 4);
    clergyNeg.push(`active plague (${scan.plaguedTiles} tile${scan.plaguedTiles > 1 ? 's' : ''})`);
  }

  const buildStanding = (
    id: FactionId,
    rawEq: number,
    posList: string[],
    negList: string[],
    fallback: string
  ): FactionStanding => {
    const targetEq = clamp(Math.round(rawEq), 0, 100);
    const prevApp = prev[id]?.approval ?? DEFAULT_FACTION_APPROVAL;
    const nextApproval = clamp(Math.round(prevApp * 0.65 + targetEq * 0.35), 0, 100);
    const summaryParts: string[] = [];
    if (negList.length > 0 && nextApproval <= 58) {
      summaryParts.push(`− ${negList.slice(0, 2).join(', ')}`);
      if (posList.length > 0) summaryParts.push(`+ ${posList[0]}`);
    } else {
      if (posList.length > 0) summaryParts.push(`+ ${posList.slice(0, 2).join(', ')}`);
      if (negList.length > 0) summaryParts.push(`− ${negList[0]}`);
    }
    return {
      id,
      approval: nextApproval,
      trend: nextApproval - prevApp,
      status: approvalToFactionStatus(nextApproval),
      driverSummary: summaryParts.length > 0 ? summaryParts.join(' · ') : fallback,
    };
  };

  // Split-sector & Land-Value Tax reactions (on top of the flat-rate merchant reaction above), once the realm
  // uses a split tax schedule: high business tax or LVT irks merchants, LVT pleases commuters and ecologists.
  if (civ.taxPolicy) {
    const td = getTaxFactionDeltas(civ.taxPolicy);
    const tag = (lvt: number) => (lvt > 0 ? `${lvt}% LVT schedule` : 'split tax schedule');
    if (td.merchants !== 0) {
      merchantsEq += td.merchants;
      (td.merchants > 0 ? merchantPos : merchantNeg).push(tag(civ.taxPolicy.landValueTaxPct));
    }
    if (td.commuters !== 0) {
      commutersEq += td.commuters;
      (td.commuters > 0 ? commuterPos : commuterNeg).push(tag(civ.taxPolicy.landValueTaxPct));
    }
    if (td.ecologists !== 0) {
      ecologistsEq += td.ecologists;
      (td.ecologists > 0 ? ecoPos : ecoNeg).push(tag(civ.taxPolicy.landValueTaxPct));
    }
  }

  return {
    merchants: buildStanding(
      'merchants',
      merchantsEq,
      merchantPos,
      merchantNeg,
      'Balanced commerce & tariffs'
    ),
    commuters: buildStanding(
      'commuters',
      commutersEq,
      commuterPos,
      commuterNeg,
      'Steady street & transit flow'
    ),
    ecologists: buildStanding(
      'ecologists',
      ecologistsEq,
      ecoPos,
      ecoNeg,
      'Clean air & green canopy'
    ),
    clergy: buildStanding(
      'clergy',
      clergyEq,
      clergyPos,
      clergyNeg,
      'Harmonious civic shrines'
    ),
  };
}

export const COUNCIL_CRISIS_ORDER: readonly CouncilCrisisKind[] = [
  'pothole_protest',
  'bond_austerity',
  'transit_strike',
  'smog_walkout',
  'guild_tax_revolt',
  'sacred_schism',
];

export function buildCouncilCrisisDilemma(
  kind: CouncilCrisisKind,
  ctx: Pick<WorldContext, 'paceYear' | 'totalTicks'>,
  civ: Civilization
): CivicDilemma {
  const id = `crisis-${kind}-${ctx.paceYear}-${ctx.totalTicks}`; // pace-clock year: ids read as before
  const factions = civ.factions ?? createInitialFactions();

  switch (kind) {
    case 'transit_strike':
      return {
        id,
        kind: 'transit_strike',
        title: 'Commuter Union Transit Strike',
        description: `Gridlocked corridors and transit grievances in ${civ.name} have sparked a walkout across depots and stations. How will the City Council respond?`,
        factionId: 'commuters',
        isCrisis: true,
        severity: (factions.commuters?.approval ?? DEFAULT_FACTION_APPROVAL) < 25 ? 'urgent' : 'warn',
        choices: [
          {
            id: 'emergency_fare_grant',
            label: 'Emergency Road & Fare Grant',
            summary: 'Spend 40🪙 to enact Transit Subsidy, patch potholes & grant +16% transit charter (20t).',
            goldCost: 40,
            factionDeltas: { commuters: 18, merchants: 6 },
          },
          {
            id: 'binding_arbitration',
            label: 'Binding Union Arbitration',
            summary: 'Spend 20🪙 to raise Roads & Transit funding to 110% & sign +10% timetable pact (18t).',
            goldCost: 20,
            factionDeltas: { commuters: 12, merchants: -6 },
          },
          {
            id: 'anti_strike_decree',
            label: 'Enforce Anti-Strike Decree',
            summary: 'Order depots open at 0🪙 cost, angering Commuters (-8% transit charter, +4% gold for 16t).',
            goldCost: 0,
            factionDeltas: { commuters: -14, merchants: 8, clergy: -4 },
          },
        ],
      };

    case 'smog_walkout':
      return {
        id,
        kind: 'smog_walkout',
        title: 'Eco Wardens Smog Walkout',
        description: `Choking industrial haze over ${civ.name} has brought Eco Wardens and families into the streets demanding immediate smokestack scrubbers.`,
        factionId: 'ecologists',
        isCrisis: true,
        severity: (factions.ecologists?.approval ?? DEFAULT_FACTION_APPROVAL) < 25 ? 'urgent' : 'warn',
        choices: [
          {
            id: 'green_scrubber_charter',
            label: 'Green Scrubber Emergency Charter',
            summary: 'Spend 45🪙 to enact Clean Air, scrub city smog (-14 smog, +5 health charter for 22t).',
            goldCost: 45,
            factionDeltas: { ecologists: 20, commuters: 6, merchants: -4 },
          },
          {
            id: 'clean_air_compromise',
            label: 'Enact Clean Air Compromises',
            summary: 'Spend 20🪙 on low-sulfur mandates (-8 smog & +3 health charter for 18t).',
            goldCost: 20,
            factionDeltas: { ecologists: 12, merchants: 2 },
          },
          {
            id: 'subsidize_factories',
            label: 'Subsidize Factory Output Anyway',
            summary: 'Collect +30🪙 industrial rebate (+10% gold, +8 smog charter for 18t) while angering Eco Wardens.',
            goldCost: 0,
            factionDeltas: { ecologists: -15, merchants: 12, commuters: -4 },
          },
        ],
      };

    case 'guild_tax_revolt':
      return {
        id,
        kind: 'guild_tax_revolt',
        title: 'Merchants Guild Tax Revolt',
        description: `Counting-houses and harbor factors in ${civ.name} threaten to shutter markets unless punitive municipal levies are rolled back.`,
        factionId: 'merchants',
        isCrisis: true,
        severity: (factions.merchants?.approval ?? DEFAULT_FACTION_APPROVAL) < 25 ? 'urgent' : 'warn',
        choices: [
          {
            id: 'cut_tax_free_trade',
            label: 'Cut Tax Rate & Sign Free-Trade Charter',
            summary: 'Spend 25🪙 to cut tax rate by 3% & boost commercial/tax revenue (+14% gold charter for 20t).',
            goldCost: 25,
            factionDeltas: { merchants: 20, commuters: 6 },
          },
          {
            id: 'merchant_rebates',
            label: 'Issue Targeted Merchant Rebates',
            summary: 'Spend 35🪙 to trim tax rate by 1% & stabilize guild trade (+8% gold charter for 18t).',
            goldCost: 35,
            factionDeltas: { merchants: 13, ecologists: -3 },
          },
          {
            id: 'crackdown_tax_evasion',
            label: 'Crack Down on Tax Evasion',
            summary: 'Seize +35🪙 back-taxes immediately, triggering a 16t guild slowdown (-10% gold charter).',
            goldCost: 0,
            factionDeltas: { merchants: -14, commuters: 4, clergy: 3 },
          },
        ],
      };

    case 'bond_austerity':
      return {
        id,
        kind: 'bond_austerity',
        title: 'Municipal Bond Austerity Crisis',
        description: `Bondholders and civic auditors warn ${civ.name} is on the brink of sovereign default after missed debt service.`,
        factionId: 'merchants',
        isCrisis: true,
        severity: 'urgent',
        choices: [
          {
            id: 'emergency_restructuring',
            label: 'Emergency Austerity Restructuring',
            summary: 'Spend 40🪙 to clear bond arrears, trim principal by 15% & restore creditor confidence (+8% gold, 20t).',
            goldCost: 40,
            factionDeltas: { merchants: 14, commuters: -8, ecologists: -4 },
          },
          {
            id: 'divine_treasury_bailout',
            label: 'Divine Treasury Bailout',
            summary: 'Channel 30⚡ Faith into +90🪙 liquidity, clear bond arrears & bless trade (+10% Faith, +6% gold, 18t).',
            faithCost: 30,
            factionDeltas: { clergy: 14, merchants: 12 },
          },
          {
            id: 'debt_moratorium',
            label: 'Moratorium on Debt Service',
            summary: 'Halve bond arrears & cut coupon payments at 0🪙 cost, risking capital flight (-12% gold, 20t).',
            goldCost: 0,
            factionDeltas: { merchants: -16, commuters: 6, clergy: -4 },
          },
        ],
      };

    case 'sacred_schism':
      return {
        id,
        kind: 'sacred_schism',
        title: 'Sacred Pantheon Schism',
        description: `Neglected shrines and doctrinal disputes in ${civ.name} have fractured the Pantheon Clergy, threatening civic devotion.`,
        factionId: 'clergy',
        isCrisis: true,
        severity: (factions.clergy?.approval ?? DEFAULT_FACTION_APPROVAL) < 25 ? 'urgent' : 'warn',
        choices: [
          {
            id: 'consecrate_jubilee',
            label: 'Consecrate Grand Jubilee',
            summary: 'Spend 20🪙 & 22⚡ Faith to heal schism, spark festivities & grant +22% Faith / +5 health charter (22t).',
            goldCost: 20,
            faithCost: 22,
            factionDeltas: { clergy: 22, ecologists: 5, commuters: 4 },
          },
          {
            id: 'scholastic_syncretism',
            label: 'Endow Scholastic Syncretism',
            summary: 'Spend 25🪙 for +35 Lore, reconcile priesthoods & grant +10% Faith / +4% gold charter (18t).',
            goldCost: 25,
            factionDeltas: { clergy: 12, merchants: 5 },
          },
          {
            id: 'secularize_council',
            label: 'Secularize Municipal Council',
            summary: 'Gain +25 Lore & +6% gold charter (18t) at 0🪙 cost, reducing Faith output (-12%) & angering Clergy.',
            goldCost: 0,
            factionDeltas: { clergy: -14, merchants: 8, commuters: 5 },
          },
        ],
      };

    case 'pothole_protest':
      return {
        id,
        kind: 'pothole_protest',
        title: 'Pothole & Broken-Axle Protest',
        description: `Cratered streets and neglected asphalt across ${civ.name} have united drivers and transit riders in a City Hall blockade.`,
        factionId: 'commuters',
        isCrisis: true,
        severity: 'warn',
        choices: [
          {
            id: 'repaving_blitz',
            label: 'Emergency Repaving Blitz',
            summary: 'Spend 45🪙 to repave all owned roads back to 100% condition & grant +10% transit charter (18t).',
            goldCost: 45,
            factionDeltas: { commuters: 18, merchants: 8 },
          },
          {
            id: 'boost_roads_budget',
            label: 'Boost Roads & Transit Budget to 115%',
            summary: 'Spend 15🪙 to patch worst potholes, set Roads & Transit to 115% & grant +6% transit charter (18t).',
            goldCost: 15,
            factionDeltas: { commuters: 12, merchants: -4 },
          },
          {
            id: 'deflect_protesters',
            label: 'Deflect Protesters',
            summary: 'Spend 0🪙 and defer roadwork, hurting Commuter morale & slowing commerce (-5% gold charter, 16t).',
            goldCost: 0,
            factionDeltas: { commuters: -12, merchants: -5 },
          },
        ],
      };
  }
}

export function evaluateReactiveCouncilCrisis(
  ctx: WorldContext,
  civ: Civilization,
  sysOpt?: CitySystemsReport
): CivicDilemma | null {
  if (!civ.isAlive) return null;
  // Reactive Council Crises are switched off with the "Disasters, Plague & Blight" crisis setting.
  if (!isCrisisEnabled(ctx, 'disasters')) return null;
  if (ctx.totalTicks < 8) return null;
  if ((civ.crisisCooldown ?? 0) > 0) return null;
  if (ctx.activeDilemma) return null;

  const sys = sysOpt ?? evaluateCitySystems(ctx, { reuseBorders: true }).get(civ.id);
  const scan = getFactionTileScan(ctx, civ.id, sys);
  const factions = civ.factions ?? createInitialFactions();
  const charterMods = getCharterBuffModifiers(civ);
  const cStats = civ.commuteStats ?? ctx.commuteStatsByCiv?.get(civ.id);

  const avgRoadCondition =
    cStats && scan.roadCount > 0
      ? Math.min(cStats.avgRoadCondition, scan.avgRoadCondition)
      : scan.avgRoadCondition;
  const potholedRoadCount = Math.max(cStats?.potholedRoadCount ?? 0, scan.potholedRoadCount);
  const effectivePollution = Math.max(0, (sys?.avgPollution ?? 0) + charterMods.pollDelta);

  const merchantsApp = factions.merchants?.approval ?? DEFAULT_FACTION_APPROVAL;
  const commutersApp = factions.commuters?.approval ?? DEFAULT_FACTION_APPROVAL;
  const ecologistsApp = factions.ecologists?.approval ?? DEFAULT_FACTION_APPROVAL;
  const clergyApp = factions.clergy?.approval ?? DEFAULT_FACTION_APPROVAL;
  const taxRate = clamp(Math.round(civ.taxRate ?? 9), 4, 16);

  const bonds = civ.bonds ?? [];
  const hasBondCrisis =
    bonds.length > 0 &&
    (bonds.some((b) => (b.missedPayments ?? 0) >= 2) || civ.creditRating === 'Junk');
  if (hasBondCrisis) {
    return buildCouncilCrisisDilemma('bond_austerity', ctx, civ);
  }

  if (avgRoadCondition <= 68 && potholedRoadCount >= 3 && commutersApp >= 34) {
    return buildCouncilCrisisDilemma('pothole_protest', ctx, civ);
  }

  if (commutersApp < 34 || potholedRoadCount >= 5) {
    return buildCouncilCrisisDilemma('transit_strike', ctx, civ);
  }

  if (avgRoadCondition <= 68 && potholedRoadCount >= 3) {
    return buildCouncilCrisisDilemma('pothole_protest', ctx, civ);
  }

  if (ecologistsApp < 34 || effectivePollution >= 44) {
    return buildCouncilCrisisDilemma('smog_walkout', ctx, civ);
  }

  if (merchantsApp < 34 || (taxRate >= 14 && merchantsApp < 48)) {
    return buildCouncilCrisisDilemma('guild_tax_revolt', ctx, civ);
  }

  if (civ.era >= 2 && clergyApp < 34) {
    return buildCouncilCrisisDilemma('sacred_schism', ctx, civ);
  }

  return null;
}

/**
 * Whether a dilemma/crisis choice's listed cost can be paid right now. Unaffordable choices are blocked
 * outright (UI disables them, `resolveCivicDilemma` rejects them) so a bankrupt city can never take a
 * funded option's benefits for free. Every dilemma/crisis carries at least one 0-cost option.
 */
export function isDilemmaChoiceAffordable(
  choice: Pick<CivicDilemmaChoice, 'goldCost' | 'faithCost'>,
  gold: number,
  faith: number,
  infinite = false
): boolean {
  if (infinite) return true;
  return gold + 1e-9 >= (choice.goldCost ?? 0) && faith + 1e-9 >= (choice.faithCost ?? 0);
}

export function applyCouncilCrisisResolution(
  ctx: WorldContext,
  civ: Civilization,
  dilemma: CivicDilemma,
  choice: CivicDilemmaChoice,
  fundingScale: number
): void {
  const scale = clamp(fundingScale, 0.35, 1);
  applyFactionDeltas(civ, choice.factionDeltas, scale, dilemma.title);
  civ.crisisCooldown = 18;

  const scaleMult = (m: number): number =>
    m > 1 ? Number((1 + (m - 1) * scale).toFixed(3)) : m;
  const scalePosInt = (v: number): number =>
    v > 0 ? Math.max(1, Math.round(v * scale)) : Math.round(v);
  const scaleNegPoll = (v: number): number =>
    v < 0 ? Math.min(-1, Math.round(v * scale)) : Math.round(v);

  if (!civ.ordinances) civ.ordinances = createDefaultOrdinances();
  if (!civ.budget) civ.budget = createDefaultBudget();

  switch (choice.id) {
    // --- transit_strike ---
    case 'emergency_fare_grant': {
      civ.ordinances.transit_subsidy = true;
      for (let y = 0; y < MAP_SIZE; y++) {
        for (let x = 0; x < MAP_SIZE; x++) {
          const t = ctx.tiles[y][x];
          if (t.ownerCivId === civ.id && isRoadPassable(t)) {
            t.roadCondition = Math.min(100, (t.roadCondition ?? 100) + Math.round(20 * scale));
            ctx.markTileDirty?.(x, y);
          }
        }
      }
      upsertCharterBuff(civ, {
        id: 'charter_transit_grant',
        label: 'Union Transit Accord',
        remainingTicks: 20,
        transitBoost: scalePosInt(16),
      });
      break;
    }
    case 'binding_arbitration': {
      civ.budget.roadsTransit = Math.max(civ.budget.roadsTransit, 110);
      upsertCharterBuff(civ, {
        id: 'charter_transit_arbitration',
        label: 'Arbitrated Timetable Pact',
        remainingTicks: 18,
        transitBoost: scalePosInt(10),
        goldMult: 0.97,
      });
      break;
    }
    case 'anti_strike_decree': {
      upsertCharterBuff(civ, {
        id: 'charter_anti_strike',
        label: 'Work-to-Rule Slowdown',
        remainingTicks: 16,
        transitBoost: -8,
        goldMult: 1.04,
      });
      break;
    }

    // --- smog_walkout ---
    case 'green_scrubber_charter': {
      civ.ordinances.clean_air = true;
      const scrub = Math.max(4, Math.round(14 * scale));
      for (let y = 0; y < MAP_SIZE; y++) {
        for (let x = 0; x < MAP_SIZE; x++) {
          const t = ctx.tiles[y][x];
          if (t.ownerCivId === civ.id && (t.pollution ?? 0) > 0) {
            t.pollution = Math.max(0, (t.pollution ?? 0) - scrub);
          }
        }
      }
      upsertCharterBuff(civ, {
        id: 'charter_green_scrubbers',
        label: 'Emergency Smokestack Scrubbers',
        remainingTicks: 22,
        pollDelta: scaleNegPoll(-14),
        healthBonus: scalePosInt(5),
      });
      break;
    }
    case 'clean_air_compromise': {
      const scrub = Math.max(2, Math.round(7 * scale));
      for (let y = 0; y < MAP_SIZE; y++) {
        for (let x = 0; x < MAP_SIZE; x++) {
          const t = ctx.tiles[y][x];
          if (t.ownerCivId === civ.id && (t.pollution ?? 0) > 0) {
            t.pollution = Math.max(0, (t.pollution ?? 0) - scrub);
          }
        }
      }
      upsertCharterBuff(civ, {
        id: 'charter_low_sulfur',
        label: 'Low-Sulfur Fuel Mandate',
        remainingTicks: 18,
        pollDelta: scaleNegPoll(-8),
        healthBonus: scalePosInt(3),
      });
      break;
    }
    case 'subsidize_factories': {
      civ.gold += 30;
      upsertCharterBuff(civ, {
        id: 'charter_foundry_surge',
        label: 'Unfiltered Foundry Surge',
        remainingTicks: 18,
        goldMult: 1.1,
        pollDelta: 8,
      });
      break;
    }

    // --- guild_tax_revolt ---
    case 'cut_tax_free_trade': {
      applyFlatTaxRate(civ, Math.min(10, (civ.taxRate ?? 9) - 3));
      upsertCharterBuff(civ, {
        id: 'charter_free_trade_guild',
        label: 'Free-Trade Guild Charter',
        remainingTicks: 20,
        goldMult: scaleMult(1.14),
      });
      break;
    }
    case 'merchant_rebates': {
      applyFlatTaxRate(civ, (civ.taxRate ?? 9) - 1);
      upsertCharterBuff(civ, {
        id: 'charter_merchant_rebate',
        label: 'Commercial Tariff Rebate',
        remainingTicks: 18,
        goldMult: scaleMult(1.08),
      });
      break;
    }
    case 'crackdown_tax_evasion': {
      civ.gold += 35;
      upsertCharterBuff(civ, {
        id: 'charter_tax_crackdown',
        label: 'Capital Strike Friction',
        remainingTicks: 16,
        goldMult: 0.9,
      });
      break;
    }

    // --- bond_austerity ---
    case 'emergency_restructuring': {
      for (const b of civ.bonds ?? []) {
        b.arrears = 0;
        b.missedPayments = 0;
        b.principal = Math.max(10, Math.round(b.principal * (1 - 0.15 * scale)));
      }
      upsertCharterBuff(civ, {
        id: 'charter_bond_restructure',
        label: 'Creditor Confidence Compact',
        remainingTicks: 20,
        goldMult: scaleMult(1.08),
      });
      break;
    }
    case 'divine_treasury_bailout': {
      civ.gold += Math.round(90 * scale);
      for (const b of civ.bonds ?? []) {
        b.arrears = 0;
        b.missedPayments = 0;
      }
      upsertCharterBuff(civ, {
        id: 'charter_divine_bailout',
        label: 'Sacred Bullion Jubilee',
        remainingTicks: 18,
        faithMult: scaleMult(1.1),
        goldMult: scaleMult(1.06),
      });
      break;
    }
    case 'debt_moratorium': {
      for (const b of civ.bonds ?? []) {
        b.arrears = Math.floor((b.arrears ?? 0) * 0.5);
        b.missedPayments = Math.max(0, (b.missedPayments ?? 0) - 1);
        b.paymentPerTick = Number(Math.max(1, b.paymentPerTick * 0.8).toFixed(2));
      }
      upsertCharterBuff(civ, {
        id: 'charter_debt_moratorium',
        label: 'Capital Flight Penalty',
        remainingTicks: 20,
        goldMult: 0.88,
      });
      break;
    }

    // --- sacred_schism ---
    case 'consecrate_jubilee': {
      civ.deitySwitchCooldown = 0;
      civ.health = clamp(civ.health + Math.round(8 * scale), 0, 100);
      civ.festivalTimer = Math.max(civ.festivalTimer ?? 0, 6);
      upsertCharterBuff(civ, {
        id: 'charter_ecumenical_jubilee',
        label: 'Ecumenical Concordat',
        remainingTicks: 22,
        faithMult: scaleMult(1.22),
        healthBonus: scalePosInt(5),
      });
      break;
    }
    case 'scholastic_syncretism': {
      civ.knowledge += Math.round(35 * scale);
      civ.deitySwitchCooldown = Math.floor((civ.deitySwitchCooldown ?? 0) * 0.5);
      upsertCharterBuff(civ, {
        id: 'charter_syncretic_lore',
        label: 'Syncretic Lore Charter',
        remainingTicks: 18,
        faithMult: scaleMult(1.1),
        goldMult: scaleMult(1.04),
      });
      break;
    }
    case 'secularize_council': {
      civ.knowledge += 25;
      upsertCharterBuff(civ, {
        id: 'charter_secular_council',
        label: 'Secular Chambers Decree',
        remainingTicks: 18,
        faithMult: 0.88,
        goldMult: 1.06,
      });
      break;
    }

    // --- pothole_protest ---
    case 'repaving_blitz': {
      for (let y = 0; y < MAP_SIZE; y++) {
        for (let x = 0; x < MAP_SIZE; x++) {
          const t = ctx.tiles[y][x];
          if (t.ownerCivId === civ.id && isRoadPassable(t)) {
            const cur = t.roadCondition ?? 100;
            t.roadCondition =
              scale >= 0.99 ? 100 : Math.min(100, Math.max(78, Math.round(cur + (100 - cur) * scale)));
            ctx.markTileDirty?.(x, y);
          }
        }
      }
      upsertCharterBuff(civ, {
        id: 'charter_smooth_arterial',
        label: 'Smooth Arterial Charter',
        remainingTicks: 18,
        transitBoost: scalePosInt(10),
      });
      break;
    }
    case 'boost_roads_budget': {
      civ.budget.roadsTransit = Math.max(civ.budget.roadsTransit, 115);
      for (let y = 0; y < MAP_SIZE; y++) {
        for (let x = 0; x < MAP_SIZE; x++) {
          const t = ctx.tiles[y][x];
          if (t.ownerCivId === civ.id && isRoadPassable(t)) {
            t.roadCondition = Math.min(100, (t.roadCondition ?? 100) + Math.round(25 * scale));
            ctx.markTileDirty?.(x, y);
          }
        }
      }
      upsertCharterBuff(civ, {
        id: 'charter_road_levy',
        label: 'Dedicated Maintenance Levy',
        remainingTicks: 18,
        transitBoost: scalePosInt(6),
      });
      break;
    }
    case 'deflect_protesters': {
      upsertCharterBuff(civ, {
        id: 'charter_deferred_roads',
        label: 'Deferred Roadwork Backlash',
        remainingTicks: 16,
        goldMult: 0.95,
      });
      break;
    }
  }
}
