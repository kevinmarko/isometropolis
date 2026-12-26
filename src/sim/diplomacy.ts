import type {
  ActiveRegionalBid,
  BilateralStanding,
  Civilization,
  DiplomaticStandingTier,
  RegionalBidKind,
  RegionalCompetitionProfile,
  Tile,
  TradeRoute,
  WorldContext,
} from '../types.ts';
import type { CitySystemsReport } from './citySystems.ts';
import {
  CLIMATE_ACCORD,
  brokePromiseLately,
  carryClimateFields,
  leavingBreaksPromise,
  pledgeStatus,
  realmNetCarbon,
  sanitizeClimateFields,
} from './climatePledge.ts';
import { upsertCharterBuff } from './factions.ts';
import { applyFlatTaxRate } from './macroFinance.ts';
import { eraWeight } from './constants.ts';
import { stepRegionalMegaprojectTick } from './regionalMegaprojects.ts';
import { countCivStructureCached } from './structureCensus.ts';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export const ALLIANCE_TRUST_REQ = 65;
export const COMPACT_TRUST_REQ = 62;
export const TRADE_PACT_TRUST_REQ = 45;
export const CULTURAL_ENVOY_FAITH_COST = 15;
export const SISTER_CITY_COMPACT_GOLD_COST = 40;
export const REGIONAL_BID_BOOST_GOLD_COST = 40;
export const REGIONAL_BID_BOOST_FAITH_COST = 18;

export const REGIONAL_BID_DEFS: Record<
  RegionalBidKind,
  { kind: RegionalBidKind; title: string; icon: string; summary: string; totalTicks: number }
> = {
  worlds_fair_bid: {
    kind: 'worlds_fair_bid',
    title: "Continental World's Fair Host Bid",
    icon: '🎡',
    summary: 'Realms compete on Land Value, Culture/Landmarks, Transit & Clean Air to host the World Expo.',
    totalTicks: 10,
  },
  maritime_regatta: {
    kind: 'maritime_regatta',
    title: 'Grand Maritime & Harbor Regatta',
    icon: '⛵',
    summary: 'Seaports, Ferries, Trade Routes & clean coastal waters vie for the Golden Sextant Charter.',
    totalTicks: 10,
  },
  scholars_olympiad: {
    kind: 'scholars_olympiad',
    title: 'Astral Scholars & Lore Olympiad',
    icon: '🔭',
    summary: 'Academies, Universities, Education & Lore output compete for continental research prestige.',
    totalTicks: 10,
  },
};

export const REGIONAL_BID_ORDER: readonly RegionalBidKind[] = [
  'worlds_fair_bid',
  'maritime_regatta',
  'scholars_olympiad',
];

export function trustToStandingTier(
  trust: number,
  relation?: Civilization['relations'][number]
): DiplomaticStandingTier {
  if (relation === 'war' || trust < 25) return 'hostile';
  if (relation === 'alliance' && trust >= 72) return 'sworn_ally';
  if (trust >= 70) return 'trusted';
  if (trust >= 45) return 'cordial';
  return 'wary';
}

export function getStandingWith(
  civ: Pick<Civilization, 'id' | 'relations' | 'diplomacyStandings' | 'doctrine'>,
  otherId: number
): BilateralStanding {
  const existing = civ.diplomacyStandings?.[otherId];
  if (existing) return existing;
  const rel = civ.relations?.[otherId] ?? 'neutral';
  const baseTrust =
    rel === 'war'
      ? 15
      : rel === 'alliance'
        ? 78
        : rel === 'trade'
          ? 64
          : civ.doctrine === 'conquest'
            ? 46
            : 55;
  return {
    otherCivId: otherId,
    trust: baseTrust,
    tier: trustToStandingTier(baseTrust, rel),
    trend: 0,
    borderSmogSpillover: 0,
    embargoActive: false,
    sisterCityCompact: false,
    driverSummary: rel === 'war' ? 'Active hostilities' : 'Baseline diplomatic relations',
  };
}

export function cloneDiplomacyStandings(
  rec: Record<number, BilateralStanding> | undefined
): Record<number, BilateralStanding> | undefined {
  if (!rec) return undefined;
  const out: Record<number, BilateralStanding> = {};
  for (const [k, v] of Object.entries(rec)) {
    if (!v) continue;
    const cloned: BilateralStanding = sanitizeClimateFields(v);
    if (typeof v.sanctionActive === 'boolean') {
      cloned.sanctionActive = v.sanctionActive;
    }
    if (typeof v.envoyCooldown === 'number' && Number.isFinite(v.envoyCooldown)) {
      cloned.envoyCooldown = Math.max(0, Math.floor(v.envoyCooldown));
    }
    if (typeof v.climateAccordActive === 'boolean') {
      cloned.climateAccordActive = v.climateAccordActive;
    }
    if (typeof v.carbonTariffActive === 'boolean') {
      cloned.carbonTariffActive = v.carbonTariffActive;
    }
    if (typeof v.relicSwapCooldown === 'number' && Number.isFinite(v.relicSwapCooldown)) {
      cloned.relicSwapCooldown = Math.max(0, Math.floor(v.relicSwapCooldown));
    }
    if (typeof v.climateAccordCooldown === 'number' && Number.isFinite(v.climateAccordCooldown)) {
      cloned.climateAccordCooldown = Math.max(0, Math.floor(v.climateAccordCooldown));
    }
    if (typeof v.playerEmbargoActive === 'boolean') {
      cloned.playerEmbargoActive = v.playerEmbargoActive;
    }
    if (typeof v.tourismRivalryActive === 'boolean') {
      cloned.tourismRivalryActive = v.tourismRivalryActive;
    }
    if (typeof v.tourismCampaignTicks === 'number' && Number.isFinite(v.tourismCampaignTicks)) {
      cloned.tourismCampaignTicks = Math.max(0, Math.floor(v.tourismCampaignTicks));
    }
    out[Number(k)] = cloned;
  }
  return out;
}

export function adjustBilateralTrust(
  a: Civilization,
  b: Civilization,
  delta: number,
  reasonSummary?: string
): BilateralStanding {
  if (!a.diplomacyStandings) a.diplomacyStandings = {};
  if (!b.diplomacyStandings) b.diplomacyStandings = {};

  const curAB = getStandingWith(a, b.id);
  const curBA = getStandingWith(b, a.id);
  const rel = a.relations[b.id] ?? 'neutral';

  const nextTrustAB = clamp(Math.round(curAB.trust + delta), 0, 100);
  const nextTrustBA = clamp(Math.round(curBA.trust + delta), 0, 100);

  const embargoCleared = nextTrustAB >= 40 && delta > 0;
  const clearEmbargoAB = embargoCleared ? false : curAB.embargoActive;
  const clearPlayerEmbargoAB = embargoCleared ? false : curAB.playerEmbargoActive;
  const clearEmbargoBA = nextTrustBA >= 40 && delta > 0 ? false : curBA.embargoActive;
  const clearPlayerEmbargoBA = nextTrustBA >= 40 && delta > 0 ? false : curBA.playerEmbargoActive;

  const updatedAB: BilateralStanding = {
    ...curAB,
    trust: nextTrustAB,
    tier: trustToStandingTier(nextTrustAB, rel),
    trend: nextTrustAB - curAB.trust,
    embargoActive: clearEmbargoAB,
    playerEmbargoActive: clearPlayerEmbargoAB,
    driverSummary: reasonSummary ?? curAB.driverSummary,
  };
  const updatedBA: BilateralStanding = {
    ...curBA,
    trust: nextTrustBA,
    tier: trustToStandingTier(nextTrustBA, b.relations[a.id] ?? rel),
    trend: nextTrustBA - curBA.trust,
    embargoActive: clearEmbargoBA,
    playerEmbargoActive: clearPlayerEmbargoBA,
    driverSummary: reasonSummary ?? curBA.driverSummary,
  };
  a.diplomacyStandings[b.id] = updatedAB;
  b.diplomacyStandings[a.id] = updatedBA;
  return updatedAB;
}

/**
 * Scans border tiles where a civilization's industrial/road pollution spills within 3 tiles
 * of another civilization's owned land or shared coastal harbor waters.
 */
export function scanTransboundaryPollution(tiles: Tile[][]): {
  pairSpillover: Map<string, number>;
  sentByCiv: Map<number, number>;
  receivedByCiv: Map<number, number>;
} {
  const pairSum = new Map<string, number>();
  const pairCnt = new Map<string, number>();
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;

  for (let y = 0; y < h; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = 0; x < w; x++) {
      const t = row[x];
      if (!t || t.ownerCivId === null) continue;
      const poll = t.pollution ?? 0;
      const isCleanPark = t.structure === 'park' || t.structure === 'botanical_dome' || t.structure === 'world_tree_sanctum';
      if (poll < 24 && !isCleanPark) continue;

      // Sample 3-tile cardinal/diagonal border neighborhood for foreign owned tiles
      const checkOffsets: ReadonlyArray<readonly [number, number]> = [
        [2, 0],
        [-2, 0],
        [0, 2],
        [0, -2],
        [3, 0],
        [-3, 0],
        [0, 3],
        [0, -3],
        [2, 2],
        [-2, -2],
        [2, -2],
        [-2, 2],
      ];
      const seenNeighbors = new Set<number>();
      for (let oi = 0; oi < checkOffsets.length; oi++) {
        const nx = x + checkOffsets[oi][0];
        const ny = y + checkOffsets[oi][1];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nt = tiles[ny]?.[nx];
        if (!nt || nt.ownerCivId === null || nt.ownerCivId === t.ownerCivId) continue;
        if (seenNeighbors.has(nt.ownerCivId)) continue;
        seenNeighbors.add(nt.ownerCivId);

        const key = `${t.ownerCivId}->${nt.ownerCivId}`;
        const excess = isCleanPark ? -8 : Math.max(0, poll - 20);
        pairSum.set(key, (pairSum.get(key) ?? 0) + excess);
        pairCnt.set(key, (pairCnt.get(key) ?? 0) + 1);
      }
    }
  }

  const pairSpillover = new Map<string, number>();
  const sentByCiv = new Map<number, number>();
  const receivedByCiv = new Map<number, number>();

  for (const [key, sum] of pairSum.entries()) {
    const cnt = pairCnt.get(key) ?? 1;
    // Scale by both intensity and breadth of polluted border (capped 0..60)
    const raw = (sum / Math.max(1, cnt)) * Math.min(1.6, 0.55 + cnt * 0.12);
    const val = clamp(Math.round(raw), -10, 60);
    pairSpillover.set(key, val);
    if (val > 0) {
      const [fromStr, toStr] = key.split('->');
      const fromId = Number(fromStr);
      const toId = Number(toStr);
      sentByCiv.set(fromId, (sentByCiv.get(fromId) ?? 0) + val);
      receivedByCiv.set(toId, (receivedByCiv.get(toId) ?? 0) + val);
    }
  }

  return { pairSpillover, sentByCiv, receivedByCiv };
}

/**
 * Scans coal seams, oil fields, and fish shoals within 14 tiles of multiple living civilizations' cities
 * to quantify territorial resource competition (`0..20`).
 */
export function scanContestedResources(ctx: Pick<WorldContext, 'tiles' | 'civs'>): Map<string, number> {
  const pairScore = new Map<string, number>();
  const aliveCivs = ctx.civs.filter((c) => c.isAlive);
  if (aliveCivs.length < 2) return pairScore;

  const tiles = ctx.tiles;
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;
  // Sample strategic deposits in 2-tile stride or check within 16 tiles of each civ's cities (fast, O(cities))
  const seenTiles = new Set<number>();
  const deposits: Tile[] = [];
  for (const civ of aliveCivs) {
    const anchors = civ.cities.length > 0 ? civ.cities : civ.capital ? [civ.capital] : [];
    for (const c of anchors) {
      const minY = Math.max(0, c.y - 16);
      const maxY = Math.min(h - 1, c.y + 16);
      const minX = Math.max(0, c.x - 16);
      const maxX = Math.min(w - 1, c.x + 16);
      for (let y = minY; y <= maxY; y++) {
        const row = tiles[y];
        for (let x = minX; x <= maxX; x++) {
          const t = row[x];
          if (
            t.resourceNode === 'coal' ||
            t.resourceNode === 'oil' ||
            t.resourceNode === 'fish'
          ) {
            const k = y * 4096 + x;
            if (!seenTiles.has(k)) {
              seenTiles.add(k);
              deposits.push(t);
            }
          }
        }
      }
    }
  }

  for (const dep of deposits) {
    const nearCivs: number[] = [];
    for (const civ of aliveCivs) {
      const anchors = civ.cities.length > 0 ? civ.cities : civ.capital ? [civ.capital] : [];
      const close =
        dep.ownerCivId === civ.id ||
        anchors.some((a) => Math.hypot(a.x - dep.x, a.y - dep.y) <= 16);
      if (close) nearCivs.push(civ.id);
    }
    if (nearCivs.length < 2) continue;
    const weight = dep.resourceNode === 'oil' ? 3 : dep.resourceNode === 'coal' ? 2 : 1;
    for (let i = 0; i < nearCivs.length; i++) {
      for (let j = i + 1; j < nearCivs.length; j++) {
        const a = Math.min(nearCivs[i], nearCivs[j]);
        const b = Math.max(nearCivs[i], nearCivs[j]);
        const key = `${a}:${b}`;
        pairScore.set(key, Math.min(20, (pairScore.get(key) ?? 0) + weight));
      }
    }
  }
  return pairScore;
}

export function computeResourceLeverage(exporter: Civilization, importer: Civilization): string | undefined {
  const has = (civ: Civilization, k: 'coal_fuel' | 'crude_oil' | 'refined_fuel' | 'fresh_seafood_game'): boolean =>
    Boolean(civ.businessEcosystem?.commodityFlows.some((f) => f.commodity === k && f.supplierCount > 0));
  const edges: string[] = [];
  if (has(exporter, 'refined_fuel') && !has(importer, 'refined_fuel')) edges.push('Refined Fuel');
  else if (has(exporter, 'crude_oil') && !has(importer, 'crude_oil')) edges.push('Oil');
  if (has(exporter, 'coal_fuel') && !has(importer, 'coal_fuel')) edges.push('Coal');
  if (has(exporter, 'fresh_seafood_game') && !has(importer, 'fresh_seafood_game')) edges.push('Fish & Game');
  if (edges.length === 0) return undefined;
  return `${edges.slice(0, 2).join(' & ')} Exporter`;
}

export const SANCTION_TRADE_ROUTE_MULT = 0.35;

export function isSanctionActiveBetween(a: Civilization, b: Civilization): boolean {
  return Boolean(
    a.diplomacyStandings?.[b.id]?.sanctionActive ||
      b.diplomacyStandings?.[a.id]?.sanctionActive
  );
}

export function syncSanctionedTradeRoutes(ctx: Pick<WorldContext, 'tradeRoutes' | 'getCiv'>): void {
  for (const route of ctx.tradeRoutes) {
    if (!route || route.fromCivId === route.toCivId) continue;
    const a = ctx.getCiv(route.fromCivId);
    const b = ctx.getCiv(route.toCivId);
    if (!a || !b) continue;
    const sanctionedNow = isSanctionActiveBetween(a, b);
    // The pre-sanction gold lives on the route (and in saves), so a reload or a fresh WorldState can't
    // re-apply the cut to an already-cut route or forget the value to restore.
    if (sanctionedNow && route.unsanctionedGoldPerTick === undefined) {
      route.unsanctionedGoldPerTick = route.goldPerTick;
      route.goldPerTick = Number((route.goldPerTick * SANCTION_TRADE_ROUTE_MULT).toFixed(1));
    } else if (!sanctionedNow && route.unsanctionedGoldPerTick !== undefined) {
      route.goldPerTick = Number(route.unsanctionedGoldPerTick.toFixed(1));
      delete route.unsanctionedGoldPerTick;
    }
  }
}

export function getBilateralTradeMultiplier(
  a: Civilization,
  b: Civilization,
  ctx?: Pick<WorldContext, 'seaLevelReport' | 'tiles'>
): number {
  const stAB = a.diplomacyStandings?.[b.id];
  const stBA = b.diplomacyStandings?.[a.id];
  const embargo = Boolean(stAB?.embargoActive || stBA?.embargoActive || stAB?.playerEmbargoActive || stBA?.playerEmbargoActive);
  const sanction = Boolean(stAB?.sanctionActive || stBA?.sanctionActive);
  const compact = Boolean(stAB?.sisterCityCompact || stBA?.sisterCityCompact);
  const accord = Boolean(stAB?.climateAccordActive || stBA?.climateAccordActive);
  const avgTrust = ((stAB?.trust ?? 55) + (stBA?.trust ?? 55)) * 0.5;

  let embassyCount = 0;
  if (ctx?.tiles) {
    const aEmb = countCivStructureCached(ctx, a.id, 'embassy', 100) > 0;
    const bEmb = countCivStructureCached(ctx, b.id, 'embassy', 100) > 0;
    embassyCount = (aEmb ? 1 : 0) + (bEmb ? 1 : 0);
  }

  let mult = 1.0;
  if (embargo) mult *= stAB?.playerEmbargoActive || stBA?.playerEmbargoActive ? 0.35 : 0.55;
  if (sanction) {
    const leveraged = Boolean(
      (stAB?.sanctionActive && stAB.resourceLeverage) || (stBA?.sanctionActive && stBA.resourceLeverage)
    );
    mult *= leveraged ? 0.22 : SANCTION_TRADE_ROUTE_MULT;
  }
  if (compact) mult *= 1.25;
  if (accord) mult *= embassyCount > 0 ? 1.14 : 1.08;
  if (embassyCount === 1) mult *= 1.12;
  else if (embassyCount >= 2) mult *= 1.2;
  void ctx?.seaLevelReport;
  if (avgTrust >= 75) mult *= 1.1;
  else if (avgTrust < 32) mult *= 0.82;
  return Number(mult.toFixed(3));
}

/**
 * The one Carbon Tariff rule, in percent of a route's gold. `imposerBonusPct` is what the city levying the tariff
 * collects (only from a rival that emits more than it does); `targetCutPct` is what the tariffed city loses from its
 * own share. A rival with no net emissions is not affected.
 */
export function carbonTariffEffect(
  imposerNet: number,
  targetNet: number
): { imposerBonusPct: number; targetCutPct: number } {
  if (!(targetNet > 0)) return { imposerBonusPct: 0, targetCutPct: 0 };
  return {
    imposerBonusPct: imposerNet < targetNet ? Math.min(25, targetNet * 3) : 0,
    targetCutPct: Math.min(35, targetNet * 5),
  };
}

/**
 * Gold per tick `civId` earns from `route`, Carbon Tariffs included: the sender keeps the whole route, the receiver
 * 65%. The world tick and the economy panel both use this.
 */
export function tradeRouteGoldFor(
  ctx: Pick<WorldContext, 'getCiv' | 'seaLevelReport'>,
  route: TradeRoute,
  civId: number
): number {
  if (!route.active) return 0;
  const sends = route.fromCivId === civId;
  if (!sends && route.toCivId !== civId) return 0;
  if (route.fromCivId === route.toCivId) return route.goldPerTick;
  const otherId = sends ? route.toCivId : route.fromCivId;
  const myNet = ctx.seaLevelReport?.byCiv?.[civId]?.netCarbonPerTick ?? 0;
  const otherNet = ctx.seaLevelReport?.byCiv?.[otherId]?.netCarbonPerTick ?? 0;
  let gold = sends ? route.goldPerTick : route.goldPerTick * 0.65;
  if (ctx.getCiv(otherId)?.diplomacyStandings?.[civId]?.carbonTariffActive) {
    gold *= 1 - carbonTariffEffect(otherNet, myNet).targetCutPct / 100;
  }
  if (ctx.getCiv(civId)?.diplomacyStandings?.[otherId]?.carbonTariffActive) {
    gold += (route.goldPerTick * carbonTariffEffect(myNet, otherNet).imposerBonusPct) / 100;
  }
  return gold;
}

export const TOURISM_CAMPAIGN_GOLD_COST = 45;
export const TOURISM_CAMPAIGN_FAITH_COST = 15;
export const TOURISM_CAMPAIGN_TICKS = 8;

export function togglePlayerTradeEmbargo(
  ctx: Pick<WorldContext, 'getCiv' | 'addChronicle' | 'tradeRoutes'>,
  targetCivId: number,
  actorCivId: number
): { ok: boolean; embargoActive: boolean; message: string } {
  const actor = ctx.getCiv(actorCivId);
  const target = ctx.getCiv(targetCivId);
  if (!actor || !target || !actor.isAlive || !target.isAlive || actor.id === target.id) {
    return { ok: false, embargoActive: false, message: 'Select a living foreign realm to toggle Trade Embargo.' };
  }
  if (actor.relations[target.id] === 'war' || target.relations[actor.id] === 'war') {
    return { ok: false, embargoActive: true, message: `Trade with ${target.name} is already severed by open war.` };
  }
  if (!actor.diplomacyStandings) actor.diplomacyStandings = {};
  if (!target.diplomacyStandings) target.diplomacyStandings = {};
  const stAB = getStandingWith(actor, target.id);
  const nextActive = !Boolean(stAB.playerEmbargoActive);
  if (nextActive) {
    adjustBilateralTrust(actor, target, -14, '-Declared Trade Embargo');
    if (actor.relations[target.id] === 'trade') {
      actor.relations[target.id] = 'neutral';
      target.relations[actor.id] = 'neutral';
    }
  } else {
    adjustBilateralTrust(actor, target, 6, '+Lifted Trade Embargo');
  }
  const upAB = getStandingWith(actor, target.id);
  const upBA = getStandingWith(target, actor.id);
  const otherPlayerEmbargo = Boolean(upBA.playerEmbargoActive);
  const sharedEmbargo = nextActive || otherPlayerEmbargo;
  actor.diplomacyStandings[target.id] = {
    ...upAB,
    playerEmbargoActive: nextActive,
    embargoActive: sharedEmbargo,
    driverSummary: nextActive ? '-Declared Trade Embargo' : 'Trade Embargo Lifted',
  };
  target.diplomacyStandings[actor.id] = {
    ...upBA,
    embargoActive: sharedEmbargo,
    driverSummary: nextActive ? `-Embargoed by ${actor.name}` : otherPlayerEmbargo ? upBA.driverSummary : 'Trade Embargo Lifted',
  };
  ctx.addChronicle(
    nextActive
      ? `🚫 ${actor.name} declared a full Trade Embargo against ${target.name} (-65% bilateral trade, -14 Trust).`
      : `🤝 ${actor.name} lifted its Trade Embargo against ${target.name} (+6 Trust).`,
    nextActive ? 'warn' : 'good',
    actor.capital ?? undefined
  );
  return {
    ok: true,
    embargoActive: nextActive,
    message: nextActive ? `Trade Embargo active against ${target.name}.` : `Trade Embargo against ${target.name} lifted.`,
  };
}

export function launchTourismRivalryCampaign(
  ctx: Pick<WorldContext, 'getCiv' | 'addChronicle' | 'spendFaith' | 'infiniteMana' | 'tiles' | 'chosenCivId'>,
  targetCivId: number,
  actorCivId: number
): { ok: boolean; message: string } {
  const actor = ctx.getCiv(actorCivId);
  const target = ctx.getCiv(targetCivId);
  if (!actor || !target || !actor.isAlive || !target.isAlive || actor.id === target.id) {
    return { ok: false, message: 'Select a living foreign realm to contest in tourism.' };
  }
  if (!actor.diplomacyStandings) actor.diplomacyStandings = {};
  const st = getStandingWith(actor, target.id);
  if ((st.tourismCampaignTicks ?? 0) > 0) {
    return {
      ok: false,
      message: `Tourism rivalry campaign against ${target.name} is already active (${st.tourismCampaignTicks}t left).`,
    };
  }
  if (!ctx.infiniteMana) {
    if (actor.gold < TOURISM_CAMPAIGN_GOLD_COST) {
      return { ok: false, message: `Need ${TOURISM_CAMPAIGN_GOLD_COST}🪙 Gold to fund a Tourism Rivalry Campaign.` };
    }
    if (actor.id === ctx.chosenCivId && !ctx.spendFaith(TOURISM_CAMPAIGN_FAITH_COST)) {
      return { ok: false, message: `Need ${TOURISM_CAMPAIGN_FAITH_COST}⚡ Faith to launch a Tourism Rivalry Campaign.` };
    }
    actor.gold -= TOURISM_CAMPAIGN_GOLD_COST;
  }
  actor.diplomacyStandings[target.id] = {
    ...st,
    tourismRivalryActive: true,
    tourismCampaignTicks: TOURISM_CAMPAIGN_TICKS,
  };
  adjustBilateralTrust(actor, target, -3, 'Tourism Rivalry Campaign');
  ctx.addChronicle(
    `🧳 ${actor.name} launched a ${TOURISM_CAMPAIGN_TICKS}-tick Tourism Rivalry Campaign targeting ${target.name}'s travelers!`,
    'info',
    actor.capital ?? undefined
  );
  return {
    ok: true,
    message: `Tourism Rivalry Campaign active against ${target.name} for ${TOURISM_CAMPAIGN_TICKS} ticks!`,
  };
}

export function toggleClimateAccordBetween(
  ctx: Pick<WorldContext, 'getCiv' | 'addChronicle' | 'totalTicks' | 'seaLevelReport'>,
  actorCivId: number,
  targetCivId: number
): { ok: boolean; active: boolean; message: string } {
  const actor = ctx.getCiv(actorCivId);
  const target = ctx.getCiv(targetCivId);
  if (!actor || !target || !actor.isAlive || !target.isAlive || actor.id === target.id) {
    return { ok: false, active: false, message: 'No active diplomatic partner.' };
  }
  if (actor.relations[target.id] === 'war' || target.relations[actor.id] === 'war') {
    return { ok: false, active: false, message: 'Cannot sign a Climate Accord during war.' };
  }
  if (!actor.diplomacyStandings) actor.diplomacyStandings = {};
  if (!target.diplomacyStandings) target.diplomacyStandings = {};
  const stAB = getStandingWith(actor, target.id);
  const stBA = getStandingWith(target, actor.id);
  const currentlyActive = Boolean(stAB.climateAccordActive || stBA.climateAccordActive);
  const nextActive = !currentlyActive;
  if (nextActive && ((stAB.climateAccordCooldown ?? 0) > 0 || (stBA.climateAccordCooldown ?? 0) > 0)) {
    const cd = Math.max(stAB.climateAccordCooldown ?? 0, stBA.climateAccordCooldown ?? 0);
    return {
      ok: false,
      active: false,
      message: `Climate Accord negotiations with ${target.name} are on cooldown (${cd} ticks remaining).`,
    };
  }
  if (nextActive && Math.min(stAB.trust, stBA.trust) < 42) {
    return {
      ok: false,
      active: false,
      message: `Need 42+ Trust with ${target.name} to sign a Climate Accord.`,
    };
  }
  // Cancelling is no way round a warning: leaving while over your own limit breaks the promise.
  const walkedOut = !nextActive && leavingBreaksPromise(pledgeStatus(ctx, actor, stAB));
  const cooldown = walkedOut ? CLIMATE_ACCORD.brokenCooldownTicks : 12;
  // Each side's promise is measured from its own carbon on the day it signs (climatePledge.ts).
  const accordFields = (civ: Civilization): Partial<BilateralStanding> => ({
    climateAccordActive: nextActive,
    climateAccordSinceTick: nextActive ? (ctx.totalTicks ?? 0) : undefined,
    climateAccordBaseline: nextActive ? realmNetCarbon(ctx, civ.id) : undefined,
    climateAccordWarnedTick: undefined,
    ...(nextActive ? {} : { climateAccordCooldown: cooldown }),
    ...(walkedOut && civ === actor ? { climateAccordBrokenTick: ctx.totalTicks ?? 0 } : {}),
  });
  actor.diplomacyStandings[target.id] = { ...stAB, ...accordFields(actor) };
  target.diplomacyStandings[actor.id] = { ...stBA, ...accordFields(target) };
  if (nextActive) {
    adjustBilateralTrust(actor, target, 4, 'Signed Bilateral Climate Accord');
    ctx.addChronicle(
      `🌿 Climate Accord signed between ${actor.name} and ${target.name} (-15% fossil emissions, +8% clean trade).`,
      'good',
      actor.capital ?? undefined
    );
  } else {
    const trustLost = walkedOut ? CLIMATE_ACCORD.brokenTrust : -5;
    adjustBilateralTrust(actor, target, trustLost, walkedOut ? '-Broken Climate Promise' : 'Cancelled Climate Accord');
    ctx.addChronicle(
      walkedOut
        ? `🌿 Climate Accord ended: ${actor.name} walked out while over its promise to ${target.name}, which breaks it (${trustLost} Trust).`
        : `🌿 Climate Accord ended between ${actor.name} and ${target.name} (-5 Trust).`,
      'warn',
      actor.capital ?? undefined
    );
  }
  const ended = walkedOut
    ? `Climate Accord ended with ${target.name}. You were over your limit, so this broke your promise: ${CLIMATE_ACCORD.brokenTrust} Trust.`
    : `Climate Accord ended with ${target.name}.`;
  return {
    ok: true,
    active: nextActive,
    message: nextActive ? `Climate Accord active with ${target.name}.` : ended,
  };
}

export function toggleCarbonTariffBetween(
  ctx: Pick<WorldContext, 'getCiv' | 'addChronicle' | 'seaLevelReport'>,
  actorCivId: number,
  targetCivId: number
): { ok: boolean; active: boolean; message: string } {
  const actor = ctx.getCiv(actorCivId);
  const target = ctx.getCiv(targetCivId);
  if (!actor || !target || !actor.isAlive || !target.isAlive || actor.id === target.id) {
    return { ok: false, active: false, message: 'No active diplomatic partner.' };
  }
  if (!actor.diplomacyStandings) actor.diplomacyStandings = {};
  const stAB = getStandingWith(actor, target.id);
  const nextActive = !Boolean(stAB.carbonTariffActive);
  if (nextActive && (actor.relations[target.id] === 'war' || target.relations[actor.id] === 'war')) {
    return { ok: false, active: false, message: `Cannot levy a Carbon Tariff on ${target.name} during war.` };
  }
  actor.diplomacyStandings[target.id] = { ...stAB, carbonTariffActive: nextActive };
  const targetNet = ctx.seaLevelReport?.byCiv?.[target.id]?.netCarbonPerTick ?? 0;
  if (nextActive) {
    ctx.addChronicle(
      `🏭 ${actor.name} levied a Carbon Border Tariff on ${target.name}${
        targetNet > 0 ? ` (${targetNet.toFixed(1)} net CO₂/t)` : ''
      }.`,
      'warn',
      actor.capital ?? undefined
    );
  } else {
    ctx.addChronicle(`🏭 ${actor.name} lifted its Carbon Tariff on ${target.name}.`, 'info', actor.capital ?? undefined);
  }
  return {
    ok: true,
    active: nextActive,
    message: nextActive ? `Carbon Tariff levied on ${target.name}.` : `Carbon Tariff lifted on ${target.name}.`,
  };
}

export function computeRegionalCompetition(
  ctx: WorldContext,
  systemsByCiv?: Map<number, CitySystemsReport>,
  spilloverOpt?: ReturnType<typeof scanTransboundaryPollution>
): Map<number, RegionalCompetitionProfile> {
  const spillover = spilloverOpt ?? scanTransboundaryPollution(ctx.tiles);
  const aliveCivs = ctx.civs.filter((c) => c.isAlive);
  const out = new Map<number, RegionalCompetitionProfile>();
  if (aliveCivs.length === 0) return out;

  const rawScores = new Map<number, number>();
  for (const civ of aliveCivs) {
    const sys = systemsByCiv?.get(civ.id);
    const rawTax = civ.taxRate ?? 9;
    const taxRate = Number.isFinite(rawTax) ? rawTax : 9;
    const taxPull = (11 - taxRate) * 2.8; // Lower tax attracts regional business & commuters
    const lvScore = (sys?.avgLandValue ?? 45) * 0.34;
    const smogDrag = (sys?.avgPollution ?? 12) * 0.36;
    const transitScore = (sys?.transitPct ?? 0) * 0.24 + (sys?.ferryLinesCount ?? 0) * 4;
    const eduScore = (sys?.educationLevel ?? civ.educationLevel ?? 25) * 0.2;
    const healthScore = (civ.health ?? 75) * 0.14;
    const envoyPrestigeBonus = Math.min(12, Math.max(0, civ.envoyPrestigeCount ?? 0) * 3);
    const tourismData = sys?.tourism ?? civ.tourism;
    const rawSets = sys?.archaeology?.activeSetCount ?? civ.archaeology?.activeSetCount ?? 0;
    const curationSets = Number.isFinite(rawSets) ? Math.max(0, rawSets) : 0;
    const rawVisitors = tourismData?.visitorsTotal ?? 0;
    const visitors = Number.isFinite(rawVisitors) ? Math.max(0, rawVisitors) : 0;
    const rawAppeal = tourismData?.culturalAppealScore ?? 0;
    const appeal = Number.isFinite(rawAppeal) ? Math.max(0, rawAppeal) : 0;
    const tourismCompBoost =
      visitors > 0
        ? Math.min(10, visitors * 0.05) + Math.min(8, appeal * 0.04 + curationSets * 1.8)
        : Math.min(3, (appeal * 0.04 + curationSets * 1.8) * 0.2);
    const wonderScore =
      (civ.wonderBuilt ? 12 : 0) +
      (civ.regionalTrophies ?? 0) * 6 +
      envoyPrestigeBonus +
      eraWeight(civ.era) * 3.5;
    const compScore = clamp(
      Math.round(
        22 +
          taxPull +
          lvScore -
          smogDrag +
          transitScore +
          eduScore +
          healthScore +
          wonderScore +
          tourismCompBoost
      ),
      8,
      120
    );
    rawScores.set(civ.id, compScore);
  }

  const sorted = [...aliveCivs].sort(
    (a, b) => (rawScores.get(b.id) ?? 0) - (rawScores.get(a.id) ?? 0)
  );
  const rankMap = new Map<number, number>();
  sorted.forEach((c, idx) => rankMap.set(c.id, idx + 1));

  // Softmax-weighted tourism share across living realms (sums to 100%)
  const weights = aliveCivs.map((c) => {
    const sys = systemsByCiv?.get(c.id);
    const tm = sys?.tourism ?? c.tourism;
    const rawSets = sys?.archaeology?.activeSetCount ?? c.archaeology?.activeSetCount ?? 0;
    const sets = Number.isFinite(rawSets) ? Math.max(0, rawSets) : 0;
    const rawVisitors = tm?.visitorsTotal ?? 0;
    const visitors = Number.isFinite(rawVisitors) ? Math.max(0, rawVisitors) : 0;
    const rawAppeal = tm?.culturalAppealScore ?? 0;
    const appeal = Number.isFinite(rawAppeal) ? Math.max(0, rawAppeal) : 0;
    const tourismWeightBonus =
      visitors > 0
        ? Math.min(14, visitors * 0.08) + Math.min(12, appeal * 0.06 + sets * 2.5)
        : Math.min(4, (appeal * 0.06 + sets * 2.5) * 0.2);
    const hasCampaign = Object.values(c.diplomacyStandings ?? {}).some((s) => (s?.tourismCampaignTicks ?? 0) > 0);
    return Math.exp(((rawScores.get(c.id) ?? 40) + tourismWeightBonus + (hasCampaign ? 14 : 0)) / 22);
  });
  const weightSum = weights.reduce((s, w) => s + w, 0) || 1;
  const shareByCiv = new Map<number, number>();
  const rawShares = aliveCivs.map((c, i) => {
    const exact = (weights[i] / weightSum) * 100;
    const floored = Math.floor(exact);
    return { cid: c.id, floored, rem: exact - floored, idx: i };
  });
  let floorSum = 0;
  for (const r of rawShares) floorSum += r.floored;
  const remaining = Math.max(0, 100 - floorSum);
  const byRem = [...rawShares].sort((a, b) => b.rem - a.rem || a.idx - b.idx);
  for (let k = 0; k < remaining && k < byRem.length; k++) {
    byRem[k].floored++;
  }
  for (const r of rawShares) {
    shareByCiv.set(r.cid, r.floored);
  }

  const avgCompScore =
    aliveCivs.reduce((s, c) => s + (rawScores.get(c.id) ?? 50), 0) / Math.max(1, aliveCivs.length);
  const avgTaxRate =
    aliveCivs.reduce((s, c) => {
      const tr = c.taxRate ?? 9;
      return s + (Number.isFinite(tr) ? tr : 9);
    }, 0) / Math.max(1, aliveCivs.length);

  for (const civ of aliveCivs) {
    const myScore = rawScores.get(civ.id) ?? 50;
    const rank = rankMap.get(civ.id) ?? 1;
    const tourismSharePct = shareByCiv.get(civ.id) ?? Math.round(100 / aliveCivs.length);
    const equalShare = 100 / Math.max(1, aliveCivs.length);

    // Commuter & shopper poaching driven by competitiveness & tax differential vs non-hostile peers
    let nonHostilePeers = 0;
    let compactBonusCount = 0;
    let embargoPenaltyCount = 0;
    for (const other of aliveCivs) {
      if (other.id === civ.id) continue;
      if ((civ.relations[other.id] ?? 'neutral') !== 'war') {
        nonHostilePeers++;
        const st = civ.diplomacyStandings?.[other.id];
        if (st?.sisterCityCompact) compactBonusCount++;
        if (st?.embargoActive) embargoPenaltyCount++;
      }
    }

    let poachedWorkersDelta = 0;
    let competitionGoldPerTick = 0;
    if (nonHostilePeers > 0 && aliveCivs.length > 1) {
      const scoreEdge = myScore - avgCompScore;
      const rawCivTax = civ.taxRate ?? 9;
      const taxEdge = avgTaxRate - (Number.isFinite(rawCivTax) ? rawCivTax : 9);
      const rawMig = civ.migration?.netSkilledDelta ?? 0;
      const migEdge = Number.isFinite(rawMig) ? Math.round(rawMig) : 0;
      poachedWorkersDelta = clamp(
        Math.round(scoreEdge * 0.16 + taxEdge * 0.55 + compactBonusCount * 2 - embargoPenaltyCount * 2) +
          migEdge,
        -10,
        12
      );
      const tourismEdgeGold = ((tourismSharePct - equalShare) / 10) * (1.1 + eraWeight(civ.era) * 0.35);
      const poachGold = poachedWorkersDelta * 0.42;
      const compactGold = compactBonusCount * 1.6;
      const embargoLoss = embargoPenaltyCount * 1.8;
      competitionGoldPerTick = Number(
        clamp(tourismEdgeGold + poachGold + compactGold - embargoLoss, -4.5, 12.0).toFixed(2)
      );
    }

    const profile: RegionalCompetitionProfile = {
      civId: civ.id,
      competitivenessScore: myScore,
      rank,
      tourismSharePct,
      poachedWorkersDelta,
      competitionGoldPerTick,
      transboundarySmogSent: spillover.sentByCiv.get(civ.id) ?? 0,
      transboundarySmogReceived: spillover.receivedByCiv.get(civ.id) ?? 0,
    };
    civ.regionalCompetition = profile;
    out.set(civ.id, profile);
  }

  return out;
}

function computeBidIncrementForCiv(
  ctx: WorldContext,
  civ: Civilization,
  kind: RegionalBidKind,
  sys?: CitySystemsReport
): number {
  const envoyPrestigeBonus = Math.min(12, Math.max(0, civ.envoyPrestigeCount ?? 0) * 3);
  if (kind === 'worlds_fair_bid') {
    const lv = sys?.avgLandValue ?? 45;
    const clean = Math.max(0, 45 - (sys?.avgPollution ?? 15));
    const transit = sys?.transitPct ?? 0;
    return (
      Math.max(3, Math.round(lv * 0.14 + clean * 0.12 + transit * 0.1 + eraWeight(civ.era) * 2)) +
      envoyPrestigeBonus
    );
  }
  if (kind === 'maritime_regatta') {
    const portGold = sys?.seaportExport?.goldPerTick ?? 0;
    const ferries = sys?.ferryLinesCount ?? 0;
    const routes = ctx.tradeRoutes.filter(
      (r) => r.active && (r.fromCivId === civ.id || r.toCivId === civ.id)
    ).length;
    return (
      Math.max(3, Math.round(4 + portGold * 0.45 + ferries * 4 + routes * 3 + eraWeight(civ.era) * 1.5)) +
      envoyPrestigeBonus
    );
  }
  const edu = sys?.educationLevel ?? civ.educationLevel ?? 25;
  const offices = sys?.officeCount ?? 0;
  return (
    Math.max(
      3,
      Math.round(edu * 0.18 + offices * 2.5 + Math.min(12, civ.knowledge * 0.04) + eraWeight(civ.era) * 2)
    ) + envoyPrestigeBonus
  );
}

export function boostActiveRegionalBid(
  ctx: WorldContext,
  civId: number,
  mode: 'gold' | 'faith' = 'gold'
): { ok: boolean; message: string } {
  const bid = ctx.activeRegionalBid;
  if (!bid || bid.remainingTicks <= 0) {
    return { ok: false, message: 'No active Regional Summit Bid is underway right now.' };
  }
  const civ = ctx.getCiv(civId);
  if (!civ || !civ.isAlive) {
    return { ok: false, message: 'Civilization is not active.' };
  }
  const alreadyBoosted = bid.boostedByCiv[civ.id] ?? 0;
  if (!ctx.infiniteMana && alreadyBoosted >= 2) {
    return { ok: false, message: `${civ.name} already sponsored 2 maximum bid surges for "${bid.title}".` };
  }
  if (mode === 'gold') {
    if (!ctx.infiniteMana && civ.gold < REGIONAL_BID_BOOST_GOLD_COST) {
      return {
        ok: false,
        message: `Need ${REGIONAL_BID_BOOST_GOLD_COST}🪙 Gold to sponsor a Regional Bid Pavilion.`,
      };
    }
    if (!ctx.infiniteMana) civ.gold -= REGIONAL_BID_BOOST_GOLD_COST;
  } else {
    if (!ctx.infiniteMana && !ctx.spendFaith(REGIONAL_BID_BOOST_FAITH_COST)) {
      return {
        ok: false,
        message: `Need ${REGIONAL_BID_BOOST_FAITH_COST}⚡ Faith to bless the Regional Bid.`,
      };
    }
  }

  bid.scoresByCiv[civ.id] = (bid.scoresByCiv[civ.id] ?? 0) + 25;
  bid.boostedByCiv[civ.id] = alreadyBoosted + 1;
  let bestCiv: number | null = null;
  let bestScore = -1;
  for (const [k, sc] of Object.entries(bid.scoresByCiv)) {
    if (sc > bestScore) {
      bestScore = sc;
      bestCiv = Number(k);
    }
  }
  bid.leaderCivId = bestCiv;
  ctx.addChronicle(
    `🏆 ${civ.name} surged +25 pts in "${bid.title}" (now ${bid.scoresByCiv[civ.id]} pts)!`,
    'good',
    civ.capital ?? undefined
  );
  return {
    ok: true,
    message: `${civ.name} surged +25 Bid Score in "${bid.title}"!`,
  };
}

export function stepDiplomacyAndCompetitionTick(
  ctx: WorldContext,
  systemsByCiv?: Map<number, CitySystemsReport>
): void {
  const spillover = scanTransboundaryPollution(ctx.tiles);
  const contestedResources = scanContestedResources(ctx);
  const aliveCivs = ctx.civs.filter((c) => c.isAlive);

  // 0) Sanctions end with their target: a fallen realm can't be traded with, so drop the flag (and its industry
  //    boost, export drag and world-tension friction) instead of leaving it in force forever.
  for (const civ of aliveCivs) {
    const standings = civ.diplomacyStandings;
    if (!standings) continue;
    for (const key of Object.keys(standings)) {
      const st = standings[Number(key)];
      if (!st?.sanctionActive && !st?.climateAccordActive && !st?.carbonTariffActive) continue;
      const other = ctx.getCiv(Number(key));
      if (!other || !other.isAlive) {
        standings[Number(key)] = {
          ...st,
          sanctionActive: false,
          climateAccordActive: false,
          carbonTariffActive: false,
          driverSummary: 'Diplomatic Treaties Lapsed',
        };
      }
    }
  }

  // 1) Step Pairwise Trust, Border Pollution Spillover, Embargoes & Sister-City Compacts
  for (let i = 0; i < aliveCivs.length; i++) {
    for (let j = i + 1; j < aliveCivs.length; j++) {
      const a = aliveCivs[i];
      const b = aliveCivs[j];
      if (!a.diplomacyStandings) a.diplomacyStandings = {};
      if (!b.diplomacyStandings) b.diplomacyStandings = {};

      const rel = a.relations[b.id] ?? 'neutral';
      const prevAB = getStandingWith(a, b.id);
      const prevBA = getStandingWith(b, a.id);

      const smogAtoB = spillover.pairSpillover.get(`${a.id}->${b.id}`) ?? 0;
      const smogBtoA = spillover.pairSpillover.get(`${b.id}->${a.id}`) ?? 0;
      const resFriction = contestedResources.get(`${Math.min(a.id, b.id)}:${Math.max(a.id, b.id)}`) ?? 0;
      const levAoverB = computeResourceLeverage(a, b);
      const levBoverA = computeResourceLeverage(b, a);

      const sharedRoute = ctx.tradeRoutes.some(
        (r) =>
          r.active &&
          ((r.fromCivId === a.id && r.toCivId === b.id) || (r.fromCivId === b.id && r.toCivId === a.id))
      );
      const sharedCommuters =
        ((a.crossCivLabor?.residentsWorkingAbroad ?? 0) > 0 &&
          (b.crossCivLabor?.foreignWorkersIn ?? 0) > 0) ||
        ((b.crossCivLabor?.residentsWorkingAbroad ?? 0) > 0 &&
          (a.crossCivLabor?.foreignWorkersIn ?? 0) > 0);

      const computeTargetTrust = (viewer: Civilization, subject: Civilization, smogFromSubject: number, compact: boolean): { target: number; summary: string } => {
        if (rel === 'war') {
          return { target: 10, summary: 'Open warfare between realms' };
        }
        let target = 54;
        const notes: string[] = [];
        if (rel === 'alliance') {
          target += 24;
          notes.push('+Alliance');
        } else if (rel === 'trade') {
          target += 10;
          notes.push('+Trade Pact');
        }
        if (sharedRoute) {
          target += 8;
          notes.push('+Active Caravans/Ships');
        }
        if (sharedCommuters) {
          target += 6;
          notes.push('+Shared Commuters');
        }
        if (compact) {
          target += 10;
          notes.push('+Sister-City Compact');
        }
        if (Boolean(prevAB.climateAccordActive || prevBA.climateAccordActive)) {
          target += 8;
          notes.push('+Climate Accord');
        }
        const subjectTariffed = viewer.id === a.id ? Boolean(prevBA.carbonTariffActive) : Boolean(prevAB.carbonTariffActive);
        if (subjectTariffed) {
          target -= 7;
          notes.push('-Carbon Tariff');
        }
        const viewerNetCarbon = ctx.seaLevelReport?.byCiv?.[viewer.id]?.netCarbonPerTick ?? 0;
        const subjectNetCarbon = ctx.seaLevelReport?.byCiv?.[subject.id]?.netCarbonPerTick ?? 0;
        if (viewerNetCarbon <= 0 && subjectNetCarbon >= 4) {
          target -= 4;
          notes.push('-Heavy Emissions');
        }
        if (brokePromiseLately(viewer.id === a.id ? prevBA : prevAB, ctx.totalTicks ?? 0)) {
          target -= 12;
          notes.unshift('-Broken Climate Promise');
        }
        if (viewer.doctrine === 'peaceful' && subject.doctrine === 'peaceful') {
          target += 6;
          notes.push('+Shared Peace');
        } else if (subject.doctrine === 'conquest' && subject.militaryStance === 'assault') {
          target -= 12;
          notes.push('-Aggressive Armies');
        }
        if (smogFromSubject >= 8) {
          const pen = Math.min(28, Math.round(smogFromSubject * 0.7));
          target -= pen;
          notes.push(`-${pen} Border Smog`);
        } else if (smogFromSubject < 0) {
          target += 5;
          notes.push('+Greenbelt Border');
        }
        if (resFriction >= 4 && rel !== 'alliance') {
          const rfPen = Math.min(10, Math.round(resFriction * 0.45));
          target -= rfPen;
          notes.push(`-${rfPen} Contested Resources`);
        }
        return {
          target: clamp(target, 5, 98),
          summary: notes.length > 0 ? notes.slice(0, 3).join(' · ') : 'Steady border relations',
        };
      };

      const compact = Boolean(prevAB.sisterCityCompact || prevBA.sisterCityCompact) && rel !== 'war';
      const climateAccord = Boolean(prevAB.climateAccordActive || prevBA.climateAccordActive) && rel !== 'war';
      const sanctionActive = Boolean(prevAB.sanctionActive || prevBA.sanctionActive);
      const nextCooldownAB =
        typeof prevAB.envoyCooldown === 'number' && prevAB.envoyCooldown > 0
          ? Math.max(0, Math.floor(prevAB.envoyCooldown) - 1)
          : 0;
      const nextCooldownBA =
        typeof prevBA.envoyCooldown === 'number' && prevBA.envoyCooldown > 0
          ? Math.max(0, Math.floor(prevBA.envoyCooldown) - 1)
          : 0;
      const nextRelicCdAB =
        typeof prevAB.relicSwapCooldown === 'number' && prevAB.relicSwapCooldown > 0
          ? Math.max(0, Math.floor(prevAB.relicSwapCooldown) - 1)
          : 0;
      const nextRelicCdBA =
        typeof prevBA.relicSwapCooldown === 'number' && prevBA.relicSwapCooldown > 0
          ? Math.max(0, Math.floor(prevBA.relicSwapCooldown) - 1)
          : 0;
      const nextAccordCdAB =
        typeof prevAB.climateAccordCooldown === 'number' && prevAB.climateAccordCooldown > 0
          ? Math.max(0, Math.floor(prevAB.climateAccordCooldown) - 1)
          : 0;
      const nextAccordCdBA =
        typeof prevBA.climateAccordCooldown === 'number' && prevBA.climateAccordCooldown > 0
          ? Math.max(0, Math.floor(prevBA.climateAccordCooldown) - 1)
          : 0;

      // B's view of A (stored on A's standing entry for B so player sees how B feels about A!)
      const evalBofA = computeTargetTrust(b, a, smogAtoB, compact);
      const evalAofB = computeTargetTrust(a, b, smogBtoA, compact);
      const prestigeA = Math.min(12, Math.max(0, a.envoyPrestigeCount ?? 0) * 3);
      const prestigeB = Math.min(12, Math.max(0, b.envoyPrestigeCount ?? 0) * 3);
      const aEmbassy = countCivStructureCached(ctx, a.id, 'embassy', 100) > 0;
      const bEmbassy = countCivStructureCached(ctx, b.id, 'embassy', 100) > 0;
      const embassyTrustA = rel !== 'war' && aEmbassy ? 6 : 0;
      const embassyTrustB = rel !== 'war' && bEmbassy ? 6 : 0;
      const targetBofA = clamp(
        evalBofA.target + (rel !== 'war' ? prestigeA : 0) + embassyTrustA - (sanctionActive ? 8 : 0),
        5,
        98
      );
      const targetAofB = clamp(
        evalAofB.target + (rel !== 'war' ? prestigeB : 0) + embassyTrustB - (sanctionActive ? 8 : 0),
        5,
        98
      );
      const summaryBofA = sanctionActive
        ? `-Trade Sanctions · ${evalBofA.summary}`
        : prestigeA > 0 && rel !== 'war'
          ? `+${prestigeA} Envoy Prestige · ${evalBofA.summary}`
          : evalBofA.summary;
      const summaryAofB = sanctionActive
        ? `-Trade Sanctions · ${evalAofB.summary}`
        : prestigeB > 0 && rel !== 'war'
          ? `+${prestigeB} Envoy Prestige · ${evalAofB.summary}`
          : evalAofB.summary;

      const nextTrustAB =
        rel === 'war'
          ? Math.min(18, Math.round(prevAB.trust * 0.5 + 8))
          : clamp(Math.round(prevAB.trust * 0.72 + targetBofA * 0.28), 0, 100);
      const nextTrustBA =
        rel === 'war'
          ? Math.min(18, Math.round(prevBA.trust * 0.5 + 8))
          : clamp(Math.round(prevBA.trust * 0.72 + targetAofB * 0.28), 0, 100);

      // Rival Tariff Embargo trigger: heavy border smog (>= 26) or collapsed trust (<= 24), evaluated symmetrically
      const playerEmbargo = Boolean(prevAB.playerEmbargoActive || prevBA.playerEmbargoActive);
      let embargoActive = playerEmbargo || Boolean(prevAB.embargoActive || prevBA.embargoActive);
      if (rel !== 'war' && b.vassalOf !== a.id && a.vassalOf !== b.id) {
        const aTriggered = nextTrustAB <= 24 || smogAtoB >= 26;
        const bTriggered = nextTrustBA <= 24 || smogBtoA >= 26;
        if (!embargoActive && (aTriggered || bTriggered)) {
          embargoActive = true;
          if (rel === 'trade') {
            a.relations[b.id] = 'neutral';
            b.relations[a.id] = 'neutral';
          }
          if (a.id === ctx.chosenCivId || b.id === ctx.chosenCivId) {
            const imposer = aTriggered ? b : a;
            const offender = aTriggered ? a : b;
            const smogVal = aTriggered ? smogAtoB : smogBtoA;
            const trustVal = aTriggered ? nextTrustAB : nextTrustBA;
            ctx.addChronicle(
              `🚫 TARIFF EMBARGO: ${imposer.name} sanctioned ${offender.name} over ${smogVal >= 26 ? `border smog spillover (${smogVal})` : `low diplomatic trust (${trustVal}/100)`}!`,
              'warn',
              imposer.capital ?? offender.capital ?? undefined
            );
          }
        } else if (
          embargoActive &&
          !playerEmbargo &&
          nextTrustAB >= 42 &&
          nextTrustBA >= 42 &&
          smogAtoB < 18 &&
          smogBtoA < 18
        ) {
          embargoActive = false;
          if (a.id === ctx.chosenCivId || b.id === ctx.chosenCivId) {
            const partner = a.id === ctx.chosenCivId ? b : a;
            const selfCiv = a.id === ctx.chosenCivId ? a : b;
            ctx.addChronicle(
              `🤝 ${partner.name} lifted its Tariff Embargo on ${selfCiv.name} as border relations recovered.`,
              'good',
              selfCiv.capital ?? undefined
            );
          }
        }
      } else if (rel === 'war') {
        embargoActive = true;
      }

      const nextTourCampAB = Math.max(0, (prevAB.tourismCampaignTicks ?? 0) - 1);
      const nextTourCampBA = Math.max(0, (prevBA.tourismCampaignTicks ?? 0) - 1);

      a.diplomacyStandings[b.id] = {
        otherCivId: b.id,
        trust: nextTrustAB,
        tier: trustToStandingTier(nextTrustAB, a.relations[b.id]),
        trend: nextTrustAB - prevAB.trust,
        borderSmogSpillover: Math.max(0, smogAtoB),
        embargoActive,
        ...(prevAB.playerEmbargoActive ? { playerEmbargoActive: true } : {}),
        sisterCityCompact: compact,
        sanctionActive: Boolean(prevAB.sanctionActive), // one-sided: set only on the imposer's standing
        climateAccordActive: climateAccord,
        carbonTariffActive: Boolean(prevAB.carbonTariffActive),
        envoyCooldown: nextCooldownAB,
        ...(nextRelicCdAB > 0 ? { relicSwapCooldown: nextRelicCdAB } : {}),
        ...(nextAccordCdAB > 0 ? { climateAccordCooldown: nextAccordCdAB } : {}),
        ...carryClimateFields(prevAB, climateAccord),
        ...(nextTourCampAB > 0 ? { tourismCampaignTicks: nextTourCampAB } : {}),
        driverSummary: summaryBofA,
        ...(resFriction > 0 ? { resourceFriction: resFriction } : {}),
        ...(levAoverB ? { resourceLeverage: levAoverB } : {}),
      };
      b.diplomacyStandings[a.id] = {
        otherCivId: a.id,
        trust: nextTrustBA,
        tier: trustToStandingTier(nextTrustBA, b.relations[a.id]),
        trend: nextTrustBA - prevBA.trust,
        borderSmogSpillover: Math.max(0, smogBtoA),
        embargoActive,
        ...(prevBA.playerEmbargoActive ? { playerEmbargoActive: true } : {}),
        sisterCityCompact: compact,
        sanctionActive: Boolean(prevBA.sanctionActive),
        climateAccordActive: climateAccord,
        carbonTariffActive: Boolean(prevBA.carbonTariffActive),
        envoyCooldown: nextCooldownBA,
        ...(nextRelicCdBA > 0 ? { relicSwapCooldown: nextRelicCdBA } : {}),
        ...(nextAccordCdBA > 0 ? { climateAccordCooldown: nextAccordCdBA } : {}),
        ...carryClimateFields(prevBA, climateAccord),
        ...(nextTourCampBA > 0 ? { tourismCampaignTicks: nextTourCampBA } : {}),
        driverSummary: summaryAofB,
        ...(resFriction > 0 ? { resourceFriction: resFriction } : {}),
        ...(levBoverA ? { resourceLeverage: levBoverA } : {}),
      };

      // Warm high-trust peaceful/balanced neighbors into automatic Trade Pact offers
      const activeTruce =
        (a.aiRivalry?.truceUntil?.[b.id] ?? 0) > ctx.totalTicks ||
        (b.aiRivalry?.truceUntil?.[a.id] ?? 0) > ctx.totalTicks;
      if (
        a.relations[b.id] === 'neutral' &&
        b.relations[a.id] === 'neutral' &&
        !embargoActive &&
        !sanctionActive &&
        nextTrustAB >= 76 &&
        nextTrustBA >= 76 &&
        a.doctrine !== 'conquest' &&
        b.doctrine !== 'conquest' &&
        !activeTruce
      ) {
        a.relations[b.id] = 'trade';
        b.relations[a.id] = 'trade';
        if (a.id === ctx.chosenCivId || b.id === ctx.chosenCivId) {
          const minTrust = Math.min(nextTrustAB, nextTrustBA);
          ctx.addChronicle(
            `📜 High mutual trust (${minTrust}/100) inspired a spontaneous Trade Pact between ${a.name} & ${b.name}!`,
            'good',
            a.capital ?? undefined
          );
        }
      }
    }
  }

  // Also decrement envoyCooldown on any bilateral standings toward non-alive civs
  const aliveSet = new Set(aliveCivs.map((c) => c.id));
  for (const civ of aliveCivs) {
    if (!civ.diplomacyStandings) continue;
    for (const st of Object.values(civ.diplomacyStandings)) {
      if (!st || aliveSet.has(st.otherCivId)) continue;
      if (typeof st.envoyCooldown === 'number' && st.envoyCooldown > 0) {
        st.envoyCooldown = Math.max(0, Math.floor(st.envoyCooldown) - 1);
      }
    }
  }

  // Apply 0.35x trade route penalty for active bilateral trade sanctions
  syncSanctionedTradeRoutes(ctx);

  // 2) Compute Regional Competitiveness, Tourism Share & Worker/Shopper Poaching
  const compMap = computeRegionalCompetition(ctx, systemsByCiv, spillover);
  // Flag tourism rivalries where a living rival's tourism share is within 15% of ours or ahead
  for (let i = 0; i < aliveCivs.length; i++) {
    const a = aliveCivs[i];
    const pA = compMap.get(a.id);
    if (!pA || !a.diplomacyStandings) continue;
    for (let j = 0; j < aliveCivs.length; j++) {
      if (i === j) continue;
      const b = aliveCivs[j];
      const pB = compMap.get(b.id);
      const st = a.diplomacyStandings[b.id];
      if (!pB || !st) continue;
      const closeOrAhead = pB.tourismSharePct >= pA.tourismSharePct - 15;
      st.tourismRivalryActive = (a.relations[b.id] ?? 'neutral') !== 'war' && closeOrAhead;
    }
  }

  // Rival AI tax competition: AI realms trailing in regional rank may trim high tax rates to compete for commuters
  if (ctx.totalTicks % 6 === 0) {
    for (const civ of aliveCivs) {
      if (civ.id === ctx.chosenCivId || !civ.autoBuild) continue;
      const prof = compMap.get(civ.id);
      if (!prof) continue;
      if (prof.rank > 1 && civ.gold >= 90 && (civ.taxRate ?? 9) > 7) {
        applyFlatTaxRate(civ, Math.max(6, (civ.taxRate ?? 9) - 1));
      } else if (civ.gold < 20 && (civ.taxRate ?? 9) < 11) {
        applyFlatTaxRate(civ, Math.min(12, (civ.taxRate ?? 9) + 1));
      }
    }
  }

  // 3) Step Contested Regional Summit Bids (Era 2+ across living realms)
  const maxEra = aliveCivs.reduce((m, c) => Math.max(m, c.era), 1);
  if (ctx.activeRegionalBid) {
    const bid = ctx.activeRegionalBid;
    for (const civ of aliveCivs) {
      const inc = computeBidIncrementForCiv(ctx, civ, bid.kind, systemsByCiv?.get(civ.id));
      bid.scoresByCiv[civ.id] = (bid.scoresByCiv[civ.id] ?? 0) + inc;

      // Rival AI bid competition: wealthy rivals boost their bid once to contest #1!
      if (
        civ.id !== ctx.chosenCivId &&
        civ.autoBuild &&
        civ.gold >= 110 &&
        (bid.boostedByCiv[civ.id] ?? 0) === 0 &&
        bid.remainingTicks <= 5
      ) {
        civ.gold -= 35;
        bid.scoresByCiv[civ.id] += 20;
        bid.boostedByCiv[civ.id] = 1;
      }
    }

    let leaderId: number | null = null;
    let bestScore = -1;
    for (const civ of aliveCivs) {
      const sc = bid.scoresByCiv[civ.id] ?? 0;
      if (sc > bestScore) {
        bestScore = sc;
        leaderId = civ.id;
      }
    }
    bid.leaderCivId = leaderId;
    bid.remainingTicks = Math.max(0, bid.remainingTicks - 1);

    if (bid.remainingTicks === 0 && leaderId !== null) {
      const winner = ctx.getCiv(leaderId);
      if (winner) {
        winner.gold += 120;
        winner.knowledge += 45;
        winner.regionalTrophies = (winner.regionalTrophies ?? 0) + 1;
        upsertCharterBuff(winner, {
          id: 'regional_champion',
          label: `🏆 ${bid.title} Host`,
          remainingTicks: 18,
          goldMult: 1.12,
          transitBoost: 10,
          healthBonus: 4,
        });
        if (winner.id === ctx.chosenCivId) {
          ctx.addFaith(25);
          ctx.addChronicle(
            `🏆 REGIONAL VICTORY: ${winner.name} won "${bid.title}" (${bestScore} pts — +120🪙, +45 Lore, +25⚡ & Host Prestige)!`,
            'good',
            winner.capital ?? undefined
          );
        } else {
          const chosenScore = bid.scoresByCiv[ctx.chosenCivId] ?? 0;
          ctx.addChronicle(
            `📣 Rival ${winner.name} won "${bid.title}" (${bestScore} pts vs your ${chosenScore} pts), attracting regional prestige & visitors!`,
            'warn',
            winner.capital ?? undefined
          );
        }
      }
      ctx.activeRegionalBid = null;
    }
  } else if (aliveCivs.length >= 2 && maxEra >= 2 && ctx.totalTicks >= 12 && ctx.totalTicks % 18 === 0) {
    const kind = REGIONAL_BID_ORDER[Math.floor(ctx.totalTicks / 18) % REGIONAL_BID_ORDER.length];
    const def = REGIONAL_BID_DEFS[kind];
    const scoresByCiv: Record<number, number> = {};
    for (const civ of aliveCivs) {
      scoresByCiv[civ.id] = computeBidIncrementForCiv(ctx, civ, kind, systemsByCiv?.get(civ.id));
    }
    let leaderCivId: number | null = aliveCivs[0]?.id ?? null;
    for (const civ of aliveCivs) {
      if ((scoresByCiv[civ.id] ?? 0) > (scoresByCiv[leaderCivId ?? 0] ?? -1)) {
        leaderCivId = civ.id;
      }
    }
    const started: ActiveRegionalBid = {
      id: `rbid-${kind}-${ctx.paceYear}-${ctx.totalTicks}`,
      kind,
      title: def.title,
      summary: def.summary,
      startedYear: ctx.paceYear,
      remainingTicks: def.totalTicks,
      totalTicks: def.totalTicks,
      scoresByCiv,
      boostedByCiv: {},
      leaderCivId,
    };
    ctx.activeRegionalBid = started;
    ctx.addChronicle(
      `${def.icon} REGIONAL BID OPENED: "${def.title}" (${def.totalTicks} ticks — compete against rival realms in Pantheon)!`,
      'info',
      ctx.getCiv(ctx.chosenCivId)?.capital ?? undefined
    );
  }

  // 4) Step Shared or Contested Regional Megaprojects
  stepRegionalMegaprojectTick(ctx, systemsByCiv);
}
