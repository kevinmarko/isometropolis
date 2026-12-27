/**
 * Pure, DOM-free Resources & Deposits Ledger for City Hall and Inspector drill-downs.
 * Called on demand when City Hall renders — zero per-tick cost.
 * Summarizes active vs. exhausted coal seams, oil fields, fish shoals, and hunting lodges
 * with per-tick yields/revenue and 1-click camera jump targets (exhausted sites first).
 */
import { MAP_SIZE, type Season, type Tile, type WorldContext } from '../types.ts';
import type { EconomyBreakdown } from './civAi.ts';
import {
  COAL_MINE_YIELD_PER_TICK,
  COAL_PRICE_GOLD,
  OIL_DERRICK_YIELD_PER_TICK,
  OIL_PRICE_GOLD,
  OIL_REFINED_PRICE_GOLD,
} from './constants.ts';
import {
  FISH_MIN_CATCH,
  FISHING_WHARF_REACH,
  fishStock,
  isFishShoal,
  isFishingHub,
} from './fishing.ts';
import { habitatCount, herdCap } from './hunting.ts';
import { isCoalSeam, isOilField, isWorkingRefinery } from './mineSites.ts';
import {
  fishingSeasonFactor,
  formatSeasonalHarvestNote,
  huntingSeasonFactor,
} from './seasons.ts';

export type DepositSiteStatus = 'exhausted' | 'active' | 'building' | 'unclaimed' | 'recovering' | 'poor_habitat';

export interface DepositSiteEntry {
  kind: 'coal' | 'oil' | 'fish' | 'game';
  status: DepositSiteStatus;
  x: number;
  y: number;
  label: string;
  detail: string;
  remainingTons?: number;
  yieldPerTick?: number;
  distanceFromCapital: number;
}

export interface CoalLedgerSummary {
  visible: boolean;
  stock: number;
  activeMines: number;
  buildingMines: number;
  exhaustedMines: number;
  unclaimedSeams: number;
  totalRemainingTons: number;
  yieldPerTick: number;
  salesGoldPerTick: number;
  pricePerTon: number;
  freightConnectedSites?: number;
  freightDisconnectedSites?: number;
  b2bLinkedConsumers?: number;
  exportContractActive?: boolean;
  autoImportTonsPerTick?: number;
  autoImportCostPerTick?: number;
  tradePolicy?: import('../types.ts').ResourceTradePolicy;
  sites: DepositSiteEntry[];
}

export interface OilLedgerSummary {
  visible: boolean;
  stock: number;
  activeDerricks: number;
  buildingDerricks: number;
  exhaustedDerricks: number;
  unclaimedFields: number;
  workingRefineries: number;
  refined: boolean;
  totalRemainingTons: number;
  yieldPerTick: number;
  burnedPerTick: number;
  salesGoldPerTick: number;
  pricePerTon: number;
  freightConnectedSites?: number;
  freightDisconnectedSites?: number;
  b2bLinkedConsumers?: number;
  exportContractActive?: boolean;
  autoImportTonsPerTick?: number;
  autoImportCostPerTick?: number;
  tradePolicy?: import('../types.ts').ResourceTradePolicy;
  sites: DepositSiteEntry[];
}

export interface FishLedgerSummary {
  activeHubs: number;
  hubsWithoutShoals: number;
  activeShoals: number;
  recoveringShoals: number;
  fishingPerTick: number;
  seasonalMult: number;
  sites: DepositSiteEntry[];
}

export interface GameLedgerSummary {
  activeLodges: number;
  poorHabitatLodges: number;
  huntingPerTick: number;
  seasonalMult: number;
  sites: DepositSiteEntry[];
}

export interface ResourceDepositsLedger {
  season: Season;
  seasonalHarvestNote: string;
  coal: CoalLedgerSummary;
  oil: OilLedgerSummary;
  fish: FishLedgerSummary;
  game: GameLedgerSummary;
  totalExhaustedCount: number;
}

const MAX_UNCLAIMED_SHOWN = 6;
const MAX_SHOAL_SITES_SHOWN = 8;

function manhattan(ax: number, ay: number, bx: number, by: number): number {
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

function findCapitalAnchor(ctx: WorldContext, civId: number): { x: number; y: number } {
  let fallback: { x: number; y: number } | null = null;
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = ctx.tiles[y];
    if (!row) continue;
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (!t || t.ownerCivId !== civId) continue;
      if (t.structure === 'town_hall') return { x, y };
      if (!fallback) fallback = { x, y };
    }
  }
  return fallback ?? { x: Math.floor(MAP_SIZE / 2), y: Math.floor(MAP_SIZE / 2) };
}

function statusPriority(status: DepositSiteStatus): number {
  switch (status) {
    case 'exhausted':
      return 0;
    case 'poor_habitat':
      return 1;
    case 'recovering':
      return 2;
    case 'active':
      return 3;
    case 'building':
      return 4;
    case 'unclaimed':
      return 5;
  }
}

export function buildResourceDepositsLedger(
  ctx: WorldContext,
  civId: number,
  econ?: Partial<
    Pick<
      EconomyBreakdown,
      'coalPerTick' | 'coalSalesGoldPerTick' | 'oilPerTick' | 'oilBurnedPerTick' | 'oilSalesGoldPerTick' | 'oilRefined' | 'fishingPerTick' | 'huntingPerTick'
    >
  >
): ResourceDepositsLedger {
  const civ = ctx.civs.find((c) => c.id === civId);
  const season = ctx.season;
  const anchor = findCapitalAnchor(ctx, civId);

  const coalVisible = Boolean(civ && civ.coal !== undefined);
  const oilVisible = Boolean(civ && civ.oil !== undefined);

  const coalMineSites: DepositSiteEntry[] = [];
  const unclaimedCoal: DepositSiteEntry[] = [];
  let coalActive = 0;
  let coalBuilding = 0;
  let coalExhausted = 0;
  let coalRemainingTons = 0;

  const oilDerrickSites: DepositSiteEntry[] = [];
  const unclaimedOil: DepositSiteEntry[] = [];
  let oilActive = 0;
  let oilBuilding = 0;
  let oilExhausted = 0;
  let oilRemainingTons = 0;
  let workingRefineries = 0;

  const fishingHubs: Tile[] = [];
  const shoalTiles: Tile[] = [];
  const lodgeSites: DepositSiteEntry[] = [];
  let activeLodges = 0;
  let poorHabitatLodges = 0;

  for (let y = 0; y < MAP_SIZE; y++) {
    const row = ctx.tiles[y];
    if (!row) continue;
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (!t) continue;
      const dist = manhattan(x, y, anchor.x, anchor.y);

      if (coalVisible) {
        if (t.structure === 'coal_mine' && t.ownerCivId === civId) {
          const seam = isCoalSeam(t);
          const tons = seam ? Math.max(0, t.resourceAmount) : 0;
          if (!seam || tons <= 0) {
            coalExhausted++;
            coalMineSites.push({
              kind: 'coal',
              status: 'exhausted',
              x,
              y,
              label: `Dry Coal Mine (${x},${y})`,
              detail: 'Seam exhausted — demolish or relocate to an active seam.',
              remainingTons: 0,
              yieldPerTick: 0,
              distanceFromCapital: dist,
            });
          } else if (t.buildProgress >= 100) {
            coalActive++;
            coalRemainingTons += tons;
            coalMineSites.push({
              kind: 'coal',
              status: 'active',
              x,
              y,
              label: `Coal Mine (${x},${y})`,
              detail: `${Math.round(tons)} t left · +${COAL_MINE_YIELD_PER_TICK.toFixed(1)} t/t`,
              remainingTons: tons,
              yieldPerTick: COAL_MINE_YIELD_PER_TICK,
              distanceFromCapital: dist,
            });
          } else {
            coalBuilding++;
            coalRemainingTons += tons;
            coalMineSites.push({
              kind: 'coal',
              status: 'building',
              x,
              y,
              label: `Coal Mine (${x},${y})`,
              detail: `Under construction (${Math.round(t.buildProgress)}%) · ${Math.round(tons)} t seam`,
              remainingTons: tons,
              yieldPerTick: 0,
              distanceFromCapital: dist,
            });
          }
        } else if (isCoalSeam(t) && t.structure === 'none' && (t.ownerCivId === civId || t.ownerCivId === null)) {
          const tons = Math.max(0, t.resourceAmount);
          if (tons > 0) {
            unclaimedCoal.push({
              kind: 'coal',
              status: 'unclaimed',
              x,
              y,
              label: `Coal Seam (${x},${y})`,
              detail: `${Math.round(tons)} t unclaimed (${dist} tiles out)`,
              remainingTons: tons,
              yieldPerTick: 0,
              distanceFromCapital: dist,
            });
          }
        }
      }

      if (oilVisible) {
        if (t.structure === 'refinery' && t.ownerCivId === civId && isWorkingRefinery(t)) {
          workingRefineries++;
        }
        if (t.structure === 'oil_derrick' && t.ownerCivId === civId) {
          const field = isOilField(t);
          const tons = field ? Math.max(0, t.resourceAmount) : 0;
          if (!field || tons <= 0) {
            oilExhausted++;
            oilDerrickSites.push({
              kind: 'oil',
              status: 'exhausted',
              x,
              y,
              label: `Dry Oil Derrick (${x},${y})`,
              detail: 'Field exhausted — demolish or relocate to an active field.',
              remainingTons: 0,
              yieldPerTick: 0,
              distanceFromCapital: dist,
            });
          } else if (t.buildProgress >= 100) {
            oilActive++;
            oilRemainingTons += tons;
            oilDerrickSites.push({
              kind: 'oil',
              status: 'active',
              x,
              y,
              label: `Oil Derrick (${x},${y})`,
              detail: `${Math.round(tons)} t left · +${OIL_DERRICK_YIELD_PER_TICK.toFixed(1)} t/t`,
              remainingTons: tons,
              yieldPerTick: OIL_DERRICK_YIELD_PER_TICK,
              distanceFromCapital: dist,
            });
          } else {
            oilBuilding++;
            oilRemainingTons += tons;
            oilDerrickSites.push({
              kind: 'oil',
              status: 'building',
              x,
              y,
              label: `Oil Derrick (${x},${y})`,
              detail: `Under construction (${Math.round(t.buildProgress)}%) · ${Math.round(tons)} t field`,
              remainingTons: tons,
              yieldPerTick: 0,
              distanceFromCapital: dist,
            });
          }
        } else if (isOilField(t) && t.structure === 'none' && (t.ownerCivId === civId || t.ownerCivId === null)) {
          const tons = Math.max(0, t.resourceAmount);
          if (tons > 0) {
            unclaimedOil.push({
              kind: 'oil',
              status: 'unclaimed',
              x,
              y,
              label: `Oil Field (${x},${y})`,
              detail: `${Math.round(tons)} t unclaimed (${dist} tiles out)`,
              remainingTons: tons,
              yieldPerTick: 0,
              distanceFromCapital: dist,
            });
          }
        }
      }

      if (isFishingHub(t.structure) && t.ownerCivId === civId && t.buildProgress >= 100) {
        fishingHubs.push(t);
      }
      if (isFishShoal(t) && t.structure === 'none') {
        shoalTiles.push(t);
      }
      if (t.structure === 'hunting_lodge' && t.ownerCivId === civId) {
        const cap = herdCap(habitatCount(ctx, x, y));
        const poor = cap < 2;
        if (poor) poorHabitatLodges++;
        else activeLodges++;
        lodgeSites.push({
          kind: 'game',
          status: poor ? 'poor_habitat' : t.buildProgress >= 100 ? 'active' : 'building',
          x,
          y,
          label: `Hunting Lodge (${x},${y})`,
          detail: poor
            ? `Low wild country (herd cap ${cap}/5) — relocate near woods or meadow.`
            : t.buildProgress >= 100
              ? `Good wild country (herd cap ${cap}/5)`
              : `Under construction (${Math.round(t.buildProgress)}%) · herd cap ${cap}/5`,
          distanceFromCapital: dist,
        });
      }
    }
  }

  unclaimedCoal.sort((a, b) => a.distanceFromCapital - b.distanceFromCapital);
  coalMineSites.sort((a, b) => statusPriority(a.status) - statusPriority(b.status) || a.distanceFromCapital - b.distanceFromCapital);
  const coalSites = [...coalMineSites, ...unclaimedCoal.slice(0, MAX_UNCLAIMED_SHOWN)];

  unclaimedOil.sort((a, b) => a.distanceFromCapital - b.distanceFromCapital);
  oilDerrickSites.sort((a, b) => statusPriority(a.status) - statusPriority(b.status) || a.distanceFromCapital - b.distanceFromCapital);
  const oilSites = [...oilDerrickSites, ...unclaimedOil.slice(0, MAX_UNCLAIMED_SHOWN)];

  // Fish shoals near the civ's hubs (or owned water / nearest coastal shoals when no hub stands yet).
  let activeShoals = 0;
  let recoveringShoals = 0;
  const fishSites: DepositSiteEntry[] = [];
  for (const s of shoalTiles) {
    const nearHub = fishingHubs.some((h) => Math.hypot(s.x - h.x, s.y - h.y) <= FISHING_WHARF_REACH);
    if (!nearHub && s.ownerCivId !== civId && manhattan(s.x, s.y, anchor.x, anchor.y) > FISHING_WHARF_REACH + 12) {
      continue;
    }
    const stock = fishStock(s);
    const recovering = stock < FISH_MIN_CATCH;
    if (recovering) recoveringShoals++;
    else activeShoals++;
    fishSites.push({
      kind: 'fish',
      status: recovering ? 'recovering' : 'active',
      x: s.x,
      y: s.y,
      label: recovering ? `Recovering Shoal (${s.x},${s.y})` : `Fish Shoal (${s.x},${s.y})`,
      detail: recovering
        ? `${Math.floor(stock)} stock (refilling)`
        : `${Math.floor(stock)} stock · ${nearHub ? 'in hub reach' : 'coastal'}`,
      remainingTons: stock,
      distanceFromCapital: manhattan(s.x, s.y, anchor.x, anchor.y),
    });
  }
  const hubsWithoutShoals = fishingHubs.filter(
    (h) => !shoalTiles.some((s) => Math.hypot(s.x - h.x, s.y - h.y) <= FISHING_WHARF_REACH)
  ).length;
  fishSites.sort((a, b) => statusPriority(a.status) - statusPriority(b.status) || a.distanceFromCapital - b.distanceFromCapital);

  lodgeSites.sort((a, b) => statusPriority(a.status) - statusPriority(b.status) || a.distanceFromCapital - b.distanceFromCapital);

  const coalYield = econ?.coalPerTick ?? coalActive * COAL_MINE_YIELD_PER_TICK;
  const coalGold = econ?.coalSalesGoldPerTick ?? 0;
  const oilYield = econ?.oilPerTick ?? oilActive * OIL_DERRICK_YIELD_PER_TICK;
  const oilBurned = econ?.oilBurnedPerTick ?? 0;
  const oilGold = econ?.oilSalesGoldPerTick ?? 0;
  const refined = econ?.oilRefined ?? workingRefineries > 0;
  const eco = civ?.businessEcosystem;
  const coalFlow = eco?.commodityFlows.find((f) => f.commodity === 'coal_fuel');
  const crudeFlow = eco?.commodityFlows.find((f) => f.commodity === 'crude_oil');
  const refinedFlow = eco?.commodityFlows.find((f) => f.commodity === 'refined_fuel');
  const hasCoalExport = Boolean(civ?.exportContracts?.some((c) => c.chain === 'coal' && c.status === 'active'));
  const hasOilExport = Boolean(civ?.exportContracts?.some((c) => c.chain === 'oil' && c.status === 'active'));
  const hasRoadLink = (x: number, y: number): boolean => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nt = ctx.tiles[y + dy]?.[x + dx];
        if (
          nt &&
          (nt.structure === 'road' ||
            nt.structure === 'bridge' ||
            nt.structure === 'roundabout' ||
            nt.structure === 'rail_track' ||
            nt.structure === 'rail_bridge' ||
            nt.structure === 'canal' ||
            nt.structure === 'cargo_seaport' ||
            nt.structure === 'cargo_quay')
        ) {
          return true;
        }
      }
    }
    return false;
  };
  let coalFreightConnected = 0;
  let coalFreightDisconnected = 0;
  for (const s of coalMineSites) {
    if (s.status !== 'active') continue;
    if (hasRoadLink(s.x, s.y)) coalFreightConnected++;
    else coalFreightDisconnected++;
  }
  let oilFreightConnected = 0;
  let oilFreightDisconnected = 0;
  for (const s of oilDerrickSites) {
    if (s.status !== 'active') continue;
    if (hasRoadLink(s.x, s.y)) oilFreightConnected++;
    else oilFreightDisconnected++;
  }
  const autoCoalTons = eco?.coalAutoImportTons ?? civ?.fuelAutoImportedCoalTons ?? 0;
  const autoOilTons = eco?.oilAutoImportTons ?? civ?.fuelAutoImportedOilTons ?? 0;
  const totalAutoTons = autoCoalTons + autoOilTons;
  const totalAutoCost = eco?.fuelAutoImportGoldPerTick ?? civ?.fuelAutoImportGoldPerTick ?? 0;
  const autoCoalCost =
    totalAutoTons > 0 ? Number(((totalAutoCost * autoCoalTons) / totalAutoTons).toFixed(2)) : 0;
  const autoOilCost =
    totalAutoTons > 0 ? Number(((totalAutoCost * autoOilTons) / totalAutoTons).toFixed(2)) : 0;

  return {
    season,
    seasonalHarvestNote: formatSeasonalHarvestNote(season),
    coal: {
      visible: coalVisible,
      stock: coalVisible ? Math.max(0, civ?.coal ?? 0) : 0,
      activeMines: coalActive,
      buildingMines: coalBuilding,
      exhaustedMines: coalExhausted,
      unclaimedSeams: unclaimedCoal.length,
      totalRemainingTons: coalRemainingTons,
      yieldPerTick: coalYield,
      salesGoldPerTick: coalGold,
      pricePerTon: COAL_PRICE_GOLD,
      freightConnectedSites: coalFreightConnected,
      freightDisconnectedSites: coalFreightDisconnected,
      b2bLinkedConsumers: coalFlow?.linkedBuyers ?? 0,
      exportContractActive: hasCoalExport,
      autoImportTonsPerTick: autoCoalTons,
      autoImportCostPerTick: autoCoalCost,
      tradePolicy: civ?.coalTradePolicy ?? 'export',
      sites: coalSites,
    },
    oil: {
      visible: oilVisible,
      stock: oilVisible ? Math.max(0, civ?.oil ?? 0) : 0,
      activeDerricks: oilActive,
      buildingDerricks: oilBuilding,
      exhaustedDerricks: oilExhausted,
      unclaimedFields: unclaimedOil.length,
      workingRefineries,
      refined,
      totalRemainingTons: oilRemainingTons,
      yieldPerTick: oilYield,
      burnedPerTick: oilBurned,
      salesGoldPerTick: oilGold,
      pricePerTon: refined ? OIL_REFINED_PRICE_GOLD : OIL_PRICE_GOLD,
      freightConnectedSites: oilFreightConnected,
      freightDisconnectedSites: oilFreightDisconnected,
      b2bLinkedConsumers: (crudeFlow?.linkedBuyers ?? 0) + (refinedFlow?.linkedBuyers ?? 0),
      exportContractActive: hasOilExport,
      autoImportTonsPerTick: autoOilTons,
      autoImportCostPerTick: autoOilCost,
      tradePolicy: civ?.oilTradePolicy ?? 'export',
      sites: oilSites,
    },
    fish: {
      activeHubs: fishingHubs.length,
      hubsWithoutShoals,
      activeShoals,
      recoveringShoals,
      fishingPerTick: econ?.fishingPerTick ?? civ?.fishingRate ?? 0,
      seasonalMult: fishingSeasonFactor(season),
      sites: fishSites.slice(0, MAX_SHOAL_SITES_SHOWN),
    },
    game: {
      activeLodges,
      poorHabitatLodges,
      huntingPerTick: econ?.huntingPerTick ?? civ?.huntingRate ?? 0,
      seasonalMult: huntingSeasonFactor(season),
      sites: lodgeSites,
    },
    totalExhaustedCount: coalExhausted + oilExhausted,
  };
}
