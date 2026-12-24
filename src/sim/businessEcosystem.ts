/**
 * Business Diversity, B2B Supply Chains & Commercial Ecosystem Synergy Engine.
 *
 * Complements `src/sim/supplyChain.ts` (spatial road/rail/canal freight reach) with real
 * commodity specialization and neighborhood business interactions:
 *   - Upstream extractors feed specialized midstream processors (`farm` -> `food_plant` / `brewery` / `textile_plant`;
 *     `lumber_camp` -> `furniture_mill`; `mine` / `forge` -> `electronics_plant`).
 *   - Specialized goods supply distinct commercial storefronts (`bistro`, `grocer`, `taproom`, `cocktail_bar`,
 *     `boutique_arcade`, `department_store`, `tavern`, `market`, `emporium`).
 *   - Department Stores & Emporiums act as Retail Anchors lifting nearby shops and dining; Parks, Beach Resorts,
 *     Zoos, Theme Parks, Offices & Homes drive Hospitality Footfall into cafés, taverns & cocktail lounges.
 *
 * Results attach per tick to `civ.businessEcosystem` so Tile Inspector and City Hall Supply Chain panels
 * explain every business's supply chain without mutating the packed `Tile` schema.
 */
import type {
  BusinessEcosystemReport,
  BusinessSupplyEdgeSummary,
  Civilization,
  CommodityKind,
  StructureType,
  Tile,
  WorldContext,
} from '../types.ts';
import {
  DIVERSE_COMMERCIAL_STRUCTURES,
  SPECIALTY_INDUSTRIAL_STRUCTURES,
  THEME_PARK_STRUCTURES,
  getMultiTileSize,
  isMultiTilePrimary,
  lotAreaRatio,
} from './constants.ts';
import { isNightlifeVenue } from './nightlife.ts';
import { isVacant } from './vacancy.ts';
import { type FreightComponents, buildFreightComponents } from './freightComponents.ts';
import { canAffordPortImports, getEnabledPortImportCommodities } from './exportContracts.ts';

export interface CommodityMeta {
  kind: CommodityKind;
  icon: string;
  label: string;
  shortLabel: string;
}

export const COMMODITY_META: Record<CommodityKind, CommodityMeta> = {
  grain_food: { kind: 'grain_food', icon: '🌾', label: 'Grain & Harvest', shortLabel: 'Grain' },
  raw_timber: { kind: 'raw_timber', icon: '🪵', label: 'Raw Timber', shortLabel: 'Timber' },
  raw_stone: { kind: 'raw_stone', icon: '🪨', label: 'Quarry Stone', shortLabel: 'Stone' },
  raw_ore: { kind: 'raw_ore', icon: '⛏️', label: 'Iron & Gold Ore', shortLabel: 'Ore' },
  coal_fuel: { kind: 'coal_fuel', icon: '🪨', label: 'Coal & Coke', shortLabel: 'Coal' },
  crude_oil: { kind: 'crude_oil', icon: '🛢️', label: 'Crude Oil', shortLabel: 'Crude Oil' },
  refined_fuel: { kind: 'refined_fuel', icon: '⛽', label: 'Refined Fuel', shortLabel: 'Refined Fuel' },
  fresh_seafood_game: {
    kind: 'fresh_seafood_game',
    icon: '🐟',
    label: 'Fresh Catch & Venison',
    shortLabel: 'Fish & Game',
  },
  manufactured_goods: {
    kind: 'manufactured_goods',
    icon: '📦',
    label: 'Manufactured Goods',
    shortLabel: 'Goods',
  },
  processed_food: {
    kind: 'processed_food',
    icon: '🥖',
    label: 'Bakery & Processed Food',
    shortLabel: 'Bakery/Food',
  },
  brewed_goods: {
    kind: 'brewed_goods',
    icon: '🍺',
    label: 'Craft Brews & Spirits',
    shortLabel: 'Craft Brews',
  },
  furniture_goods: {
    kind: 'furniture_goods',
    icon: '🪑',
    label: 'Fine Furniture & Joinery',
    shortLabel: 'Furniture',
  },
  apparel_goods: {
    kind: 'apparel_goods',
    icon: '👗',
    label: 'Apparel & Textiles',
    shortLabel: 'Apparel',
  },
  tech_goods: {
    kind: 'tech_goods',
    icon: '🔌',
    label: 'Tech & Appliances',
    shortLabel: 'Tech Goods',
  },
  steel_alloys: {
    kind: 'steel_alloys',
    icon: '🔩',
    label: 'Steel Alloys',
    shortLabel: 'Steel',
  },
  automobiles: {
    kind: 'automobiles',
    icon: '🚗',
    label: 'Automobiles & EVs',
    shortLabel: 'Autos',
  },
  semiconductors: {
    kind: 'semiconductors',
    icon: '💠',
    label: 'Semiconductors',
    shortLabel: 'Chips',
  },
};

const ALL_COMMODITIES: readonly CommodityKind[] = [
  'grain_food',
  'raw_timber',
  'raw_stone',
  'raw_ore',
  'coal_fuel',
  'crude_oil',
  'refined_fuel',
  'fresh_seafood_game',
  'manufactured_goods',
  'processed_food',
  'brewed_goods',
  'furniture_goods',
  'apparel_goods',
  'tech_goods',
  'steel_alloys',
  'automobiles',
  'semiconductors',
];

const SPECIALTY_COMMODITIES: readonly CommodityKind[] = [
  'refined_fuel',
  'processed_food',
  'brewed_goods',
  'furniture_goods',
  'apparel_goods',
  'tech_goods',
  'steel_alloys',
  'automobiles',
  'semiconductors',
];

/** What raw commodity an upstream producer needs to earn a B2B processing bonus. */
const UPSTREAM_INPUT_NEEDED: Partial<Record<StructureType, readonly CommodityKind[]>> = {
  refinery: ['crude_oil'],
  food_plant: ['grain_food', 'fresh_seafood_game'],
  brewery: ['grain_food'],
  textile_plant: ['grain_food'],
  furniture_mill: ['raw_timber'],
  workshop: ['raw_timber', 'raw_stone'],
  forge: ['raw_ore', 'raw_stone', 'coal_fuel'],
  factory: ['raw_ore', 'raw_timber', 'raw_stone', 'coal_fuel', 'refined_fuel'],
  electronics_plant: ['raw_ore', 'manufactured_goods', 'semiconductors'],
  pharma_lab: ['grain_food', 'raw_ore'],
  steel_mill: ['raw_ore', 'coal_fuel'],
  auto_plant: ['steel_alloys', 'raw_ore', 'raw_timber', 'manufactured_goods', 'refined_fuel'],
  semiconductor_fab: ['tech_goods', 'raw_ore'],
  titan_foundry: ['raw_ore', 'steel_alloys', 'coal_fuel'],
  logistics_hub: ['manufactured_goods', 'processed_food', 'refined_fuel'],
};

/** What commodities a commercial business buys/stocks to maximize retail margins. */
export const COMMERCIAL_SOUGHT_COMMODITIES: Partial<Record<StructureType, readonly CommodityKind[]>> = {
  market: ['grain_food', 'processed_food', 'fresh_seafood_game', 'manufactured_goods'],
  grocer: ['grain_food', 'processed_food', 'fresh_seafood_game'],
  bistro: ['grain_food', 'processed_food', 'fresh_seafood_game', 'brewed_goods'],
  tavern: ['brewed_goods', 'grain_food', 'processed_food', 'fresh_seafood_game'],
  taproom: ['brewed_goods', 'processed_food', 'fresh_seafood_game'],
  cocktail_bar: ['brewed_goods', 'apparel_goods', 'fresh_seafood_game'],
  boutique_arcade: ['apparel_goods', 'furniture_goods', 'tech_goods'],
  showroom: ['automobiles', 'furniture_goods', 'tech_goods', 'manufactured_goods'],
  business_park: ['semiconductors', 'tech_goods', 'processed_food', 'manufactured_goods'],
  data_center: ['semiconductors', 'tech_goods', 'manufactured_goods'],
  department_store: ['automobiles', 'semiconductors', 'apparel_goods', 'furniture_goods', 'processed_food', 'tech_goods', 'manufactured_goods'],
  emporium: ['automobiles', 'semiconductors', 'manufactured_goods', 'furniture_goods', 'apparel_goods', 'tech_goods'],
  bank: ['manufactured_goods', 'tech_goods'],
  office_tower: ['semiconductors', 'tech_goods', 'processed_food', 'manufactured_goods'],
  gallery_loft: ['furniture_goods', 'apparel_goods', 'tech_goods'],
  craft_market: ['grain_food', 'processed_food', 'furniture_goods', 'apparel_goods', 'brewed_goods'],
};

const HOSPITALITY_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'tavern',
  'bistro',
  'taproom',
  'cocktail_bar',
]);

const RETAIL_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'market',
  'grocer',
  'boutique_arcade',
  'showroom',
  'department_store',
  'emporium',
  'craft_market',
]);

const FINANCE_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'bank',
  'office_tower',
  'business_park',
  'data_center',
]);

const ANCHOR_STORE_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'department_store',
  'emporium',
]);

const MAGNET_ATTRACTION_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'park',
  'campsite',
  'naturist_camp',
  'beach_resort',
  'zoo',
  'botanical_dome',
  'stadium',
  'arena',
  'opera_house',
  'museum',
  'art_museum',
  'natural_history_museum',
  'regional_airport',
  'international_airport',
  'cruise_terminal',
  'cruise_pier',
  'airfield',
  'tour_bus_depot',
  'grand_hotel',
  'gallery_loft',
  'neon_casino',
  'amphitheater',
  'cathedral',
  'observation_tower',
  'wonder',
  'reserve_lodge',
  'wildlife_enclosure',
  'coastal_aquarium',
  'arcade_pier',
  'yacht_club',
  'ski_resort',
  'thermal_spa',
  'hilltop_observatory',
  'convention_center',
  'cinema',
  'aquatics_center',
  'botanical_conservatory',
  'solar_colossus',
  'titan_foundry',
  'poseidon_harbor',
  'world_tree_sanctum',
  ...THEME_PARK_STRUCTURES,
]);

export function isHospitalityBusiness(st: StructureType): boolean {
  return HOSPITALITY_STRUCTURES.has(st) || isNightlifeVenue(st);
}

export function isAnchorCommercial(st: StructureType): boolean {
  return ANCHOR_STORE_STRUCTURES.has(st);
}

export function isSpecialtyBusiness(st: StructureType): boolean {
  return SPECIALTY_INDUSTRIAL_STRUCTURES.has(st) || DIVERSE_COMMERCIAL_STRUCTURES.has(st);
}

export function getCommercialSoughtCommodities(st: StructureType): readonly CommodityKind[] {
  if (COMMERCIAL_SOUGHT_COMMODITIES[st]) return COMMERCIAL_SOUGHT_COMMODITIES[st]!;
  if (isNightlifeVenue(st)) return ['brewed_goods', 'processed_food', 'fresh_seafood_game'];
  return [];
}

/** True when a civilization has an active domestic Coal Mine (or Reserved/Balanced stockpile feed) supplying coal_fuel. */
export function hasDomesticCoalFeed(
  civ: Pick<Civilization, 'businessEcosystem' | 'coal' | 'coalTradePolicy'> | undefined
): boolean {
  return Boolean(
    civ?.businessEcosystem?.commodityFlows.some(
      (f) => f.commodity === 'coal_fuel' && f.supplierCount > 0
    ) ||
      ((civ?.coalTradePolicy === 'reserve' || civ?.coalTradePolicy === 'balanced') &&
        (civ?.coal ?? 0) >= 1)
  );
}

/** True when a civilization produces or imports refined fuel for aviation and heavy freight. */
export function hasRefinedFuelSupply(
  civ: Pick<Civilization, 'businessEcosystem' | 'oil'> | undefined
): boolean {
  if (!civ) return false;
  return Boolean(
    civ.businessEcosystem?.commodityFlows.some(
      (f) => f.commodity === 'refined_fuel' && f.supplierCount > 0
    )
  );
}

/** Tile commodity emissions shared across `supplyChain.ts`, `businessEcosystem.ts`, and `units.ts`. */
export function getBusinessTileCommodities(
  t: Pick<Tile, 'structure' | 'resourceNode' | 'blockaded'> & { resourceAmount?: number }
): CommodityKind[] {
  switch (t.structure) {
    case 'farm':
    case 'orchard':
    case 'vertical_farm':
    case 'botanical_conservatory':
    case 'granary':
      return ['grain_food'];
    case 'vineyard':
      return ['grain_food', 'brewed_goods'];
    case 'fishery_cannery':
      return ['fresh_seafood_game', 'processed_food'];
    case 'lumber_camp':
      return ['raw_timber'];
    case 'mine':
      return t.resourceNode === 'gold_ore'
        ? ['raw_ore']
        : t.resourceNode === 'stone'
          ? ['raw_stone']
          : ['raw_stone', 'raw_ore'];
    case 'coal_mine':
      return t.resourceNode === 'coal' && (t.resourceAmount ?? 1) > 0 ? ['coal_fuel'] : [];
    case 'oil_derrick':
      return t.resourceNode === 'oil' && (t.resourceAmount ?? 1) > 0 ? ['crude_oil'] : [];
    case 'refinery':
      return ['refined_fuel'];
    case 'hunting_lodge':
      return ['fresh_seafood_game'];
    case 'dock':
    case 'cargo_seaport':
    case 'cargo_quay':
    case 'poseidon_harbor':
    case 'rail_transfer_yard':
      return t.blockaded ? [] : ['grain_food', 'manufactured_goods'];
    case 'eco_arcology':
      return ['grain_food'];
    case 'food_plant':
      return ['processed_food'];
    case 'brewery':
      return ['brewed_goods'];
    case 'furniture_mill':
      return ['furniture_goods', 'manufactured_goods'];
    case 'textile_plant':
      return ['apparel_goods', 'manufactured_goods'];
    case 'electronics_plant':
    case 'pharma_lab':
      return ['tech_goods', 'manufactured_goods'];
    case 'auto_plant':
      return ['automobiles', 'tech_goods', 'manufactured_goods'];
    case 'steel_mill':
      return ['steel_alloys', 'manufactured_goods'];
    case 'semiconductor_fab':
      return ['semiconductors', 'tech_goods'];
    case 'logistics_hub':
      return ['manufactured_goods', 'processed_food'];
    case 'workshop':
    case 'forge':
    case 'factory':
    case 'warehouse':
    case 'freight_depot':
    case 'titan_foundry':
      return ['manufactured_goods'];
    default:
      return [];
  }
}

export interface TileBusinessBonus {
  /** Multiplier applied directly to this tile's commercial gold / industrial output. */
  outputMult: number;
  /** Plain-language summary line for the Tile Inspector. */
  note: string;
}

/** The ecosystem report, plus the reserved coal this city's industry takes from the stockpile on a world tick. */
export type ReserveFeedReport = BusinessEcosystemReport & { coalFeedTons: number };

/** Tons of reserved coal that feed industry each world tick while no Coal Mine supplies it. */
export const RESERVE_COAL_FEED_TONS = 1;

export interface BusinessEcosystemEvaluation {
  report: ReserveFeedReport;
  tileBonuses: Map<Tile, TileBusinessBonus>;
}

function dockHasFishNearby(tiles: Tile[][], dock: Tile): boolean {
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;
  const minY = Math.max(0, dock.y - 16);
  const maxY = Math.min(h - 1, dock.y + 16);
  const minX = Math.max(0, dock.x - 16);
  const maxX = Math.min(w - 1, dock.x + 16);
  for (let y = minY; y <= maxY; y++) {
    const row = tiles[y];
    for (let x = minX; x <= maxX; x++) {
      const n = row[x];
      if (n.resourceNode === 'fish' && n.terrain === 'water' && n.elevation === 0 && n.structure === 'none') {
        return true;
      }
    }
  }
  return false;
}

/**
 * Takes the reserved coal a report asks for out of the stockpile, at most once per world tick. The guard is saved with
 * the civ, so a reload never burns the same tick twice.
 */
export function billReserveFeed(
  ctx: Pick<WorldContext, 'totalTicks'>,
  civ: Civilization,
  report: BusinessEcosystemReport
): void {
  const tick = ctx.totalTicks ?? 0;
  const tons = (report as Partial<ReserveFeedReport>).coalFeedTons ?? 0;
  if (tick <= 0 || !(tons > 0) || civ.reserveFeedBilledTick === tick) return;
  civ.coal = Math.max(0, Number(((civ.coal ?? 0) - tons).toFixed(2)));
  civ.reserveFeedBilledTick = tick;
}

/** Tons of reserved coal the next world tick will take, for the top bar. 0 once exporting or with under a ton held. */
export function nextCoalFeedTons(
  civ: Pick<Civilization, 'coal' | 'coalTradePolicy' | 'businessEcosystem'>
): number {
  if (civ.coalTradePolicy !== 'reserve' && civ.coalTradePolicy !== 'balanced') return 0;
  if ((civ.coal ?? 0) < 1) return 0;
  return (civ.businessEcosystem as Partial<ReserveFeedReport> | undefined)?.coalFeedTons ?? 0;
}

/**
 * Evaluates B2B upstream input matching, B2C commodity variety, anchor-store halos, and park/office
 * footfall synergies for one civilization. Safe to call both from `citySystems.ts` and standalone tests.
 * Goods only pass between buildings that `freight` says are joined (by default it reads the whole map).
 */
export function evaluateBusinessEcosystem(
  tiles: Tile[][],
  civ: Pick<Civilization, 'id' | 'era' | 'supplyChainReport' | 'portImports' | 'fishingRate'> &
    Partial<Pick<Civilization, 'gold' | 'coal' | 'coalTradePolicy' | 'capital'>>,
  ownedTiles?: readonly Tile[],
  freight: FreightComponents = buildFreightComponents(tiles, civ)
): BusinessEcosystemEvaluation {
  const civTiles: Tile[] = [];
  if (ownedTiles) {
    for (let i = 0; i < ownedTiles.length; i++) {
      const t = ownedTiles[i];
      if (t.ownerCivId === civ.id) civTiles.push(t);
    }
  } else {
    for (let y = 0; y < tiles.length; y++) {
      const row = tiles[y];
      for (let x = 0; x < row.length; x++) {
        const t = row[x];
        if (t.ownerCivId === civ.id) civTiles.push(t);
      }
    }
  }

  const tileBonuses = new Map<Tile, TileBusinessBonus>();
  const commoditySupplierCounts = new Map<CommodityKind, number>();
  const commoditySuppliersList = new Map<CommodityKind, Tile[]>();
  const activeDistinctCommercialTypes = new Set<StructureType>();
  const activeDistinctIndustrialTypes = new Set<StructureType>();

  const processors: Tile[] = [];
  const commercials: Tile[] = [];
  const activePorts: Tile[] = [];
  interface HubNode {
    tile: Tile;
    reach: number;
    remainingCap: number;
  }
  const logisticsHubs: HubNode[] = [];
  const supplierRemaining = new Map<Tile, number>();
  const supplierDefaultCap = (t: Tile): number => {
    const st = t.structure;
    if (st === 'cargo_seaport') return 18;
    if (st === 'cargo_quay') return 12;
    if (st === 'poseidon_harbor') return 22;
    const lv = Math.max(1, Math.min(4, Math.round(t.level || 1)));
    const { w: mw, h: mh } = getMultiTileSize(t);
    const ratio = lotAreaRatio(st, mw, mh);
    const fixedArea = mw * mh;
    const areaScale =
      ratio > 1
        ? ratio * (ratio >= 9 ? 1.15 : 1.05)
        : fixedArea > 1
          ? Math.sqrt(fixedArea) * 1.25
          : 1;
    const base = st in UPSTREAM_INPUT_NEEDED ? 6 * lv : 4 * lv;
    return Math.round(base * areaScale);
  };

  let hospitalityCount = 0;
  let retailCount = 0;
  let financeCount = 0;
  let specialtyIndustryCount = 0;

  for (let i = 0; i < civTiles.length; i++) {
    const t = civTiles[i];
    if (t.structure === 'none' || t.buildProgress < 80 || !isMultiTilePrimary(t)) continue;
    const st = t.structure;
    const requiresFullBuild =
      st === 'coal_mine' || st === 'oil_derrick' || st === 'refinery' || st === 'hunting_lodge';
    if (requiresFullBuild && t.buildProgress < 100) continue;
    const vac = isVacant(t);

    if (!vac) {
      if ((st === 'cargo_seaport' || st === 'cargo_quay' || st === 'poseidon_harbor') && !t.blockaded) {
        activePorts.push(t);
      }
      // Refineries only emit `refined_fuel` after matching an upstream `crude_oil` source in Stage 2.
      const em = st === 'refinery' ? [] : getBusinessTileCommodities(t);
      if (st === 'dock' && !t.blockaded && ((civ.fishingRate ?? 0) > 0 || dockHasFishNearby(tiles, t))) {
        em.push('fresh_seafood_game');
      }
      if (em.length > 0) {
        supplierRemaining.set(t, supplierDefaultCap(t));
        for (let k = 0; k < em.length; k++) {
          const c = em[k];
          commoditySupplierCounts.set(c, (commoditySupplierCounts.get(c) ?? 0) + 1);
          let arr = commoditySuppliersList.get(c);
          if (!arr) {
            arr = [];
            commoditySuppliersList.set(c, arr);
          }
          arr.push(t);
        }
      }
    }

    if (
      !vac &&
      t.buildProgress >= 100 &&
      (st === 'warehouse' || st === 'freight_depot' || st === 'rail_transfer_yard' || st === 'logistics_hub')
    ) {
      const reach = st === 'logistics_hub' ? 34 : st === 'rail_transfer_yard' ? 30 : st === 'freight_depot' ? 24 : 18;
      const cap = st === 'logistics_hub' ? 24 : st === 'rail_transfer_yard' ? 18 : st === 'freight_depot' ? 14 : 8;
      logisticsHubs.push({ tile: t, reach, remainingCap: cap });
    }

    if (
      st === 'house' ||
      st === 'townhouse' ||
      st === 'villa' ||
      st === 'apartment' ||
      st === 'loft_apartments' ||
      st === 'eco_arcology' ||
      st === 'pedestrian_street'
    ) {
      continue;
    }

    if (st in UPSTREAM_INPUT_NEEDED) {
      if (!vac) processors.push(t);
      if (SPECIALTY_INDUSTRIAL_STRUCTURES.has(st)) {
        if (!vac) specialtyIndustryCount++;
        if (!vac) activeDistinctIndustrialTypes.add(st);
      } else if (!vac && (st === 'workshop' || st === 'forge' || st === 'factory' || st === 'refinery')) {
        activeDistinctIndustrialTypes.add(st);
      }
    }

    const isCom =
      DIVERSE_COMMERCIAL_STRUCTURES.has(st) ||
      st === 'gallery_loft' ||
      st === 'craft_market' ||
      st === 'market' ||
      st === 'tavern' ||
      st === 'bank' ||
      st === 'emporium' ||
      st === 'office_tower' ||
      isNightlifeVenue(st);

    if (isCom && !vac) {
      commercials.push(t);
      if (isHospitalityBusiness(st)) hospitalityCount++;
      if (RETAIL_STRUCTURES.has(st)) retailCount++;
      if (FINANCE_STRUCTURES.has(st)) financeCount++;
      activeDistinctCommercialTypes.add(st);
    }
  }

  // Credit Port Imports through active non-blockaded cargo_seaport / cargo_quay hubs when treasury covers tariffs
  if (activePorts.length > 0 && canAffordPortImports(civ)) {
    const importedKinds = getEnabledPortImportCommodities(civ);
    if (importedKinds.length > 0) {
      for (const imp of importedKinds) {
        let arr = commoditySuppliersList.get(imp);
        if (!arr) {
          arr = [];
          commoditySuppliersList.set(imp, arr);
        }
        let added = 0;
        for (const pTile of activePorts) {
          if (!arr.includes(pTile)) {
            arr.push(pTile);
            added++;
          }
        }
        if (added > 0) {
          commoditySupplierCounts.set(imp, (commoditySupplierCounts.get(imp) ?? 0) + added);
        }
      }
      for (const pTile of activePorts) {
        const curCap = supplierRemaining.get(pTile) ?? 12;
        supplierRemaining.set(pTile, curCap + importedKinds.length * 6);
      }
    }
  }

  let usedStockpileCoalFeed = false;
  if (
    (commoditySupplierCounts.get('coal_fuel') ?? 0) === 0 &&
    (civ.coalTradePolicy === 'reserve' || civ.coalTradePolicy === 'balanced') &&
    (civ.coal ?? 0) >= 1
  ) {
    usedStockpileCoalFeed = true;
    commoditySupplierCounts.set('coal_fuel', 1);
    const feedTile =
      logisticsHubs.find((hub) => freight.groupsOf(hub.tile).length > 0)?.tile ??
      activePorts[0] ??
      (civ.capital ? tiles[civ.capital.y]?.[civ.capital.x] : undefined);
    if (feedTile) {
      if (!supplierRemaining.has(feedTile)) supplierRemaining.set(feedTile, 6);
      let coalArr = commoditySuppliersList.get('coal_fuel');
      if (!coalArr) {
        coalArr = [];
        commoditySuppliersList.set('coal_fuel', coalArr);
      }
      coalArr.push(feedTile);
    }
  }

  let activeStockoutCount = 0;
  for (let i = 0; i < commercials.length; i++) {
    if (commercials[i].stockout) activeStockoutCount++;
  }
  const hasSupplyBlockage = commercials.length > 0 && activeStockoutCount > commercials.length * 0.5;
  let hubRelayedCount = 0;
  let outOfReachCount = 0;
  let capacityShortfallCount = 0;
  let notConnectedCount = 0;

  // Scratch for matchSpatialSupply: the hubs within reach of the consumer, in logisticsHubs order, and their distance
  const nearHubs: HubNode[] = [];
  const nearHubDist: number[] = [];
  const nearHubLinked: boolean[] = [];

  // `deliver` false only asks: nothing is taken from a supplier, and only a missing link is counted
  const matchSpatialSupply = (
    consumer: Tile,
    kind: CommodityKind,
    directRange: number,
    deliver = true
  ): 'direct' | 'hub' | 'out_of_reach' | 'not_connected' | 'no_capacity' | 'none' => {
    const srcs = commoditySuppliersList.get(kind);
    if (!srcs || srcs.length === 0) return 'none';
    let bestDirect: Tile | null = null;
    let bestDirectDist = Infinity;
    let bestRelay: { src: Tile; hub: HubNode; score: number } | null = null;
    let sawReachableFull = false;
    let sawExternalSupplier = false;
    // A supplier or hub near enough to serve this buyer, had freight a way to get here
    let sawUnlinked = false;

    // A hub out of the consumer's reach can relay nothing to it, so it is dropped once here rather than per supplier
    let near = 0;
    for (let hi = 0; hi < logisticsHubs.length; hi++) {
      const hub = logisticsHubs[hi];
      const d2 = Math.abs(hub.tile.x - consumer.x) + Math.abs(hub.tile.y - consumer.y);
      if (d2 <= hub.reach) {
        nearHubs[near] = hub;
        nearHubLinked[near] = freight.connected(hub.tile, consumer);
        nearHubDist[near++] = d2;
      }
    }

    for (let si = 0; si < srcs.length; si++) {
      const s = srcs[si];
      if (s === consumer) continue;
      sawExternalSupplier = true;
      const rem = supplierRemaining.get(s) ?? 0;
      const dist = Math.abs(s.x - consumer.x) + Math.abs(s.y - consumer.y);
      if (bestDirect && dist >= bestDirectDist) continue; // a nearer supplier already delivers direct
      if (dist <= directRange) {
        if (freight.connected(s, consumer)) {
          if (rem > 0) {
            bestDirectDist = dist;
            bestDirect = s;
          } else {
            sawReachableFull = true;
          }
          continue;
        }
        sawUnlinked = true; // a hub joined to both may still pass its goods on
      }
      if (bestDirect) continue; // a direct supplier beats any relay, so there is nothing left to relay
      for (let hi = 0; hi < near; hi++) {
        const hub = nearHubs[hi];
        const d1 = Math.abs(s.x - hub.tile.x) + Math.abs(s.y - hub.tile.y);
        const d2 = nearHubDist[hi];
        if (d1 <= hub.reach) {
          if (!nearHubLinked[hi] || !freight.connected(s, hub.tile)) {
            sawUnlinked = true;
          } else if (rem > 0 && hub.remainingCap > 0) {
            const score = d1 + d2;
            if (!bestRelay || score < bestRelay.score) {
              bestRelay = { src: s, hub, score };
            }
          } else {
            sawReachableFull = true;
          }
        }
      }
    }

    if (bestDirect) {
      if (!deliver) return 'direct';
      supplierRemaining.set(bestDirect, (supplierRemaining.get(bestDirect) ?? 1) - 1);
      return 'direct';
    }
    if (bestRelay) {
      if (!deliver) return 'hub';
      supplierRemaining.set(bestRelay.src, (supplierRemaining.get(bestRelay.src) ?? 1) - 1);
      bestRelay.hub.remainingCap -= 1;
      hubRelayedCount++;
      return 'hub';
    }
    if (sawReachableFull) {
      if (deliver) capacityShortfallCount++;
      return 'no_capacity';
    }
    if (!sawExternalSupplier) return 'none';
    if (sawUnlinked || freight.groupsOf(consumer).length === 0) {
      notConnectedCount++;
      return 'not_connected';
    }
    if (deliver) outOfReachCount++;
    return 'out_of_reach';
  };

  // Evaluate Stage 2 B2B upstream input matching (run refineries first so downstream freight/industry sees refined_fuel)
  const orderedProcessors = [
    ...processors.filter((p) => p.structure === 'refinery'),
    ...processors.filter((p) => p.structure !== 'refinery'),
  ];
  const commodityBuyerCounts = new Map<CommodityKind, number>();
  const commodityLinkedBuyers = new Map<CommodityKind, number>();
  let b2bMatchedProcessors = 0;
  let processorMultWeightSum = 0;
  let processorWeightTotal = 0;
  for (let i = 0; i < orderedProcessors.length; i++) {
    const p = orderedProcessors[i];
    const needed = UPSTREAM_INPUT_NEEDED[p.structure] ?? [];
    const matchedKinds: string[] = [];
    let procOutOfReach = false;
    let procNoCapacity = false;
    let procNotConnected = false;
    for (const rawKind of needed) {
      commodityBuyerCounts.set(rawKind, (commodityBuyerCounts.get(rawKind) ?? 0) + 1);
      const mRes = matchSpatialSupply(p, rawKind, 24);
      if (mRes === 'direct' || mRes === 'hub') {
        matchedKinds.push(COMMODITY_META[rawKind].shortLabel);
        if (!hasSupplyBlockage) {
          commodityLinkedBuyers.set(rawKind, (commodityLinkedBuyers.get(rawKind) ?? 0) + 1);
        }
      } else if (mRes === 'out_of_reach') {
        procOutOfReach = true;
      } else if (mRes === 'no_capacity') {
        procNoCapacity = true;
      } else if (mRes === 'not_connected') {
        procNotConnected = true;
      }
    }
    if (p.structure === 'refinery' && matchedKinds.length > 0 && !isVacant(p)) {
      commoditySupplierCounts.set('refined_fuel', (commoditySupplierCounts.get('refined_fuel') ?? 0) + 1);
      supplierRemaining.set(p, supplierDefaultCap(p));
      let refArr = commoditySuppliersList.get('refined_fuel');
      if (!refArr) {
        refArr = [];
        commoditySuppliersList.set('refined_fuel', refArr);
      }
      refArr.push(p);
    }
    const produced = getBusinessTileCommodities(p).map((c) => COMMODITY_META[c].shortLabel);
    const waterBrewBonus = p.structure === 'brewery' && p.watered ? 0.08 : 0;
    let mult = 1.0 + waterBrewBonus;
    if (matchedKinds.length > 0) {
      b2bMatchedProcessors++;
      mult += 0.16 + Math.min(0.12, (matchedKinds.length - 1) * 0.06);
    }
    if (
      (p.structure === 'electronics_plant' ||
        p.structure === 'pharma_lab' ||
        p.structure === 'auto_plant' ||
        p.structure === 'steel_mill' ||
        p.structure === 'semiconductor_fab') &&
      matchedKinds.length >= 2
    ) {
      mult += 0.06;
    }
    const pct = Math.round((mult - 1) * 100);
    const note =
      matchedKinds.length > 0
        ? `B2B Linked: receives ${matchedKinds.join(' + ')} → makes ${produced.join(' & ')} (+${pct}% output)`
        : freight.groupsOf(p).length === 0
          ? `No road, rail or canal reaches this building yet (makes ${produced.join(' & ')})`
          : procNoCapacity
            ? `Reachable suppliers/hubs are at full capacity — build another supplier or Logistics Hub`
            : procNotConnected
              ? `A supplier is close enough, but no road, rail or canal joins it to this building — close the gap or build a bridge`
              : procOutOfReach
                ? `Supplier too far (>24 tiles) — add a Warehouse or Logistics Hub within reach`
                : `Needs upstream ${needed.map((k) => COMMODITY_META[k].shortLabel).join(' or ')} supplier for +16–28% B2B boost`;
    const bonusMult = Number(mult.toFixed(2));
    tileBonuses.set(p, { outputMult: bonusMult, note });
    const { w: pw, h: ph } = getMultiTileSize(p);
    const pArea = Math.max(1, pw * ph);
    processorMultWeightSum += bonusMult * pArea;
    processorWeightTotal += pArea;
  }

  // Reported, not taken: this function runs many times a tick. billReserveFeed takes it, once.
  const coalFeedTons =
    usedStockpileCoalFeed &&
    ((commodityBuyerCounts.get('coal_fuel') ?? 0) > 0 ||
      civTiles.some((t) => isMultiTilePrimary(t) && t.buildProgress >= 80 && t.structure === 'power_plant'))
      ? RESERVE_COAL_FEED_TONS
      : 0;

  // Evaluate Stage 3 commercial businesses: commodity matching + anchor halos + footfall
  let anchorHalosHit = 0;
  let totalHospitalityFootfallPct = 0;
  let hospitalityEvaluated = 0;
  let commercialMultWeightSum = 0;
  let commercialWeightTotal = 0;

  const maxY = tiles.length - 1;
  const maxX = (tiles[0]?.length ?? 0) - 1;
  const isComStructure = (st: StructureType): boolean =>
    DIVERSE_COMMERCIAL_STRUCTURES.has(st) ||
    st === 'gallery_loft' ||
    st === 'craft_market' ||
    st === 'market' ||
    st === 'tavern' ||
    st === 'bank' ||
    st === 'emporium' ||
    st === 'office_tower' ||
    isNightlifeVenue(st);

  for (let i = 0; i < commercials.length; i++) {
    const c = commercials[i];
    const st = c.structure;
    const isAnchor = ANCHOR_STORE_STRUCTURES.has(st);
    const sought = getCommercialSoughtCommodities(st);
    const delivering = !c.stockout && !hasSupplyBlockage;
    const stockedLabels: string[] = [];
    let comOutOfReach = false;
    let comNoCapacity = false;
    let comNotConnected = false;

    for (const want of sought) {
      commodityBuyerCounts.set(want, (commodityBuyerCounts.get(want) ?? 0) + 1);
      const mRes = matchSpatialSupply(c, want, 22, delivering);
      if (mRes === 'not_connected') comNotConnected = true;
      if (!delivering) continue;
      if (mRes === 'direct' || mRes === 'hub') {
        commodityLinkedBuyers.set(want, (commodityLinkedBuyers.get(want) ?? 0) + 1);
        stockedLabels.push(COMMODITY_META[want].shortLabel);
      } else if (mRes === 'no_capacity') {
        comNoCapacity = true;
      } else if (mRes === 'out_of_reach') {
        comOutOfReach = true;
      }
    }

    let mult = 1.0;
    const parts: string[] = [];

    if (stockedLabels.length > 0) {
      const supplyBoost =
        st === 'department_store' || st === 'emporium'
          ? Math.min(0.32, stockedLabels.length * 0.07)
          : Math.min(0.24, stockedLabels.length * 0.08);
      mult += supplyBoost;
      parts.push(`Stocked: ${stockedLabels.slice(0, 3).join(', ')}${stockedLabels.length > 3 ? ` +${stockedLabels.length - 3}` : ''} (+${Math.round(supplyBoost * 100)}%)`);
    } else if (sought.length > 0) {
      const wantLbl = sought.slice(0, 2).map((k) => COMMODITY_META[k].shortLabel).join(' / ');
      if (comNoCapacity) parts.push(`Seeking ${wantLbl} (suppliers at capacity)`);
      else if (comNotConnected) parts.push(`Seeking ${wantLbl} (no road, rail or canal joins it to a supplier)`);
      else if (comOutOfReach) parts.push(`Seeking ${wantLbl} (>22t out of reach — add Warehouse/Hub)`);
      else parts.push(`Seeking ${wantLbl}`);
    }

    // Bounded local neighborhood scan (max Chebyshev radius = 6) replaces O(N^2) city-wide scans.
    let hasAnchorHalo = false;
    let neighborShops = 0;
    let nearbyHomes = 0;
    let nearbyMagnet = false;
    let nearbyOffice = false;
    let bestPlazaPct = 0;
    let bestPlazaName = '';

    const y0 = Math.max(0, c.y - 6);
    const y1 = Math.min(maxY, c.y + 6);
    const x0 = Math.max(0, c.x - 6);
    const x1 = Math.min(maxX, c.x + 6);
    for (let ny = y0; ny <= y1; ny++) {
      const row = tiles[ny];
      const dy = Math.abs(ny - c.y);
      for (let nx = x0; nx <= x1; nx++) {
        const o = row[nx];
        if (o.ownerCivId !== civ.id || o.structure === 'none' || o.buildProgress < 80 || !isMultiTilePrimary(o)) continue;
        const ost = o.structure;
        const fullReq = ost === 'coal_mine' || ost === 'oil_derrick' || ost === 'refinery' || ost === 'hunting_lodge';
        if (fullReq && o.buildProgress < 100) continue;

        const dist = Math.max(Math.abs(nx - c.x), dy);
        if (
          dist <= 4 &&
          (ost === 'house' ||
            ost === 'townhouse' ||
            ost === 'villa' ||
            ost === 'apartment' ||
            ost === 'loft_apartments' ||
            ost === 'eco_arcology')
        ) {
          nearbyHomes++;
        } else if (dist <= 2 && ost === 'pedestrian_street') {
          const pStyle = o.plazaStyle ?? 'cobble_plaza';
          const pct = pStyle === 'night_market_street' ? 25 : pStyle === 'cafe_promenade' ? 18 : 12;
          if (pct > bestPlazaPct) {
            bestPlazaPct = pct;
            bestPlazaName =
              pStyle === 'night_market_street'
                ? 'Night Market'
                : pStyle === 'cafe_promenade'
                  ? 'Café Promenade'
                  : 'Pedestrian Plaza';
          }
        }
        if (MAGNET_ATTRACTION_STRUCTURES.has(ost)) {
          nearbyMagnet = true;
        }
        if (dist <= 5 && !isVacant(o) && isComStructure(ost)) {
          const oAnchor = ANCHOR_STORE_STRUCTURES.has(ost);
          if (!isAnchor) {
            if (oAnchor) hasAnchorHalo = true;
          } else if (o !== c && !oAnchor) {
            neighborShops++;
          }
          if (
            o !== c &&
            (oAnchor || ost === 'office_tower' || ost === 'business_park' || ost === 'data_center' || ost === 'bank')
          ) {
            nearbyOffice = true;
          }
        }
      }
    }

    if (isAnchor && neighborShops > 0) {
      parts.push(`Anchor Halo: lifting ${neighborShops} nearby shop${neighborShops === 1 ? '' : 's'}`);
    }
    if (hasAnchorHalo) {
      mult += 0.14;
      anchorHalosHit++;
      parts.push('Anchor Halo (+14%)');
    }

    // Footfall / Walkability Synergy for hospitality & street retail
    let footfallPct = 0;
    if (HOSPITALITY_STRUCTURES.has(st) || isNightlifeVenue(st)) {
      hospitalityEvaluated++;
      if (nearbyHomes >= 2) footfallPct += 8;
      if (nearbyMagnet) footfallPct += 12;
      if (nearbyOffice) footfallPct += 10;
      if (footfallPct > 0) {
        mult += footfallPct / 100;
        totalHospitalityFootfallPct += footfallPct;
        const sources: string[] = [];
        if (nearbyHomes >= 2) sources.push('Homes');
        if (nearbyOffice) sources.push('Offices');
        if (nearbyMagnet) sources.push('Parks/Attractions');
        parts.push(`${sources.join('+')} Footfall (+${footfallPct}%)`);
      }
    } else if (st === 'grocer' && nearbyHomes >= 2) {
      mult += 0.12;
      parts.push('Neighborhood Pantry (+12%)');
    } else if (st === 'boutique_arcade' && nearbyMagnet) {
      mult += 0.1;
      parts.push('Tourist Stroll (+10%)');
    } else if (RETAIL_STRUCTURES.has(st) && nearbyMagnet) {
      mult += 0.08;
      parts.push('Tourist Stroll (+8%)');
    }

    // Car-free Pedestrian Plaza / Night Market / Café Promenade foot-traffic revenue uplift
    if (bestPlazaPct > 0) {
      mult += bestPlazaPct / 100;
      parts.push(`${bestPlazaName} (+${bestPlazaPct}%)`);
    }

    const finalOutputMult = Number(Math.min(1.85, mult).toFixed(2));
    const { w: cw, h: ch } = getMultiTileSize(c);
    const areaWt = Math.max(1, cw * ch);
    commercialMultWeightSum += finalOutputMult * areaWt;
    commercialWeightTotal += areaWt;

    tileBonuses.set(c, {
      outputMult: finalOutputMult,
      note: parts.join(' · ') || 'Active neighborhood business',
    });
  }

  let distinctProduced = 0;
  let specialtyActiveCount = 0;
  for (const kind of ALL_COMMODITIES) {
    if ((commoditySupplierCounts.get(kind) ?? 0) > 0) distinctProduced++;
  }
  for (const kind of SPECIALTY_COMMODITIES) {
    if ((commoditySupplierCounts.get(kind) ?? 0) > 0) specialtyActiveCount++;
  }

  const comVariety = Math.min(45, activeDistinctCommercialTypes.size * 6);
  const indVariety = Math.min(30, activeDistinctIndustrialTypes.size * 5);
  const goodVariety = Math.min(25, distinctProduced * 3);
  const diversityScore = Math.min(100, comVariety + indVariety + goodVariety);

  // Diverse cities & stocked specialty goods make flagship retail and commercial districts thrive
  const commodityVarietyMult = Number(
    (1.0 + Math.min(0.2, specialtyActiveCount * 0.032 + (distinctProduced >= 6 ? 0.04 : 0))).toFixed(2)
  );

  const commodityFlows: BusinessSupplyEdgeSummary[] = ALL_COMMODITIES.map((commodity) => {
    const supplierCount = commoditySupplierCounts.get(commodity) ?? 0;
    const buyerCount = commodityBuyerCounts.get(commodity) ?? 0;
    const linkedBuyers = commodityLinkedBuyers.get(commodity) ?? 0;
    return {
      commodity,
      supplierCount,
      buyerCount,
      linkedBuyers,
      b2bSynergyActive: supplierCount > 0 && linkedBuyers > 0,
    };
  });

  const buildingNotes: Record<string, string> = {};
  for (const [t, info] of tileBonuses.entries()) {
    buildingNotes[`${t.x},${t.y}`] = info.note;
  }

  const rawWeightedOutputMult =
    commercialWeightTotal > 0 ? commercialMultWeightSum / commercialWeightTotal : 1.0;
  const weightedOutputMult = Number(Math.max(1.0, Math.min(1.45, rawWeightedOutputMult)).toFixed(2));
  const rawWeightedProcessorMult =
    processorWeightTotal > 0 ? processorMultWeightSum / processorWeightTotal : 1.0;
  const weightedProcessorMult = Number(Math.max(1.0, Math.min(1.45, rawWeightedProcessorMult)).toFixed(2));

  const report: ReserveFeedReport = {
    civId: civ.id,
    coalFeedTons,
    diversityScore,
    distinctCommoditiesProduced: distinctProduced,
    commodityVarietyMult,
    b2bMatchedProcessors,
    b2bProcessorCount: processors.length,
    anchorStoreHalos: anchorHalosHit,
    hospitalityFootfallBonusPct:
      hospitalityEvaluated > 0 ? Math.round(totalHospitalityFootfallPct / hospitalityEvaluated) : 0,
    weightedOutputMult,
    weightedProcessorMult,
    hubRelayedCount,
    outOfReachCount,
    capacityShortfallCount,
    notConnectedCount,
    sectors: {
      hospitalityCount,
      retailCount,
      financeCount,
      specialtyIndustryCount,
    },
    commodityFlows,
    buildingNotes,
  };

  return { report, tileBonuses };
}
