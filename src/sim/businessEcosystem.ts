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
  ResourceTradePolicy,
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
import { canAffordPortImports, getEnabledPortImportCommodities, nextShipTons } from './exportContracts.ts';
import { HUB_REACH, listSupplyShortages, type HubNode, type WaitingBuilding } from './supplyShortages.ts';
import {
  CANNERY_STRUCTURE,
  FISHING_WHARF_REACH,
  isCannery,
  isFishingWharf,
} from './fishing.ts';
import { commodityToSupplyChainId, isUniqueMegaFactory } from './industryChains.ts';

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
  planed_timber: {
    kind: 'planed_timber',
    icon: '🪵',
    label: 'Planed Timber',
    shortLabel: 'Planks',
  },
  paper_pulp: {
    kind: 'paper_pulp',
    icon: '🧻',
    label: 'Paper Pulp',
    shortLabel: 'Paper',
  },
  gourmet_exports: {
    kind: 'gourmet_exports',
    icon: '🥐',
    label: 'Gourmet Exports',
    shortLabel: 'Gourmet',
  },
  publishing_exports: {
    kind: 'publishing_exports',
    icon: '📰',
    label: 'Publishing Exports',
    shortLabel: 'Publishing',
  },
  industrial_exports: {
    kind: 'industrial_exports',
    icon: '🤖',
    label: 'Industrial Exports',
    shortLabel: 'Ind. Exports',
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
  'planed_timber',
  'paper_pulp',
  'gourmet_exports',
  'publishing_exports',
  'industrial_exports',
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
  'planed_timber',
  'paper_pulp',
  'gourmet_exports',
  'publishing_exports',
  'industrial_exports',
];

/** What raw commodity an upstream producer needs to earn a B2B processing bonus. */
const UPSTREAM_INPUT_NEEDED: Partial<Record<StructureType, readonly CommodityKind[]>> = {
  refinery: ['crude_oil'],
  [CANNERY_STRUCTURE]: ['fresh_seafood_game'],
  sawmill: ['raw_timber'],
  paper_mill: ['raw_timber'],
  food_plant: ['grain_food', 'fresh_seafood_game'],
  brewery: ['grain_food'],
  textile_plant: ['grain_food'],
  furniture_mill: ['planed_timber', 'raw_timber'],
  workshop: ['raw_timber', 'raw_stone'],
  forge: ['raw_ore', 'raw_stone', 'coal_fuel'],
  factory: ['raw_ore', 'raw_timber', 'raw_stone', 'coal_fuel', 'refined_fuel'],
  electronics_plant: ['raw_ore', 'manufactured_goods', 'semiconductors'],
  pharma_lab: ['grain_food', 'raw_ore'],
  steel_mill: ['raw_ore', 'coal_fuel'],
  auto_plant: ['steel_alloys', 'raw_ore', 'raw_timber', 'manufactured_goods', 'refined_fuel'],
  semiconductor_fab: ['tech_goods', 'raw_ore'],
  titan_foundry: ['raw_ore', 'steel_alloys', 'coal_fuel'],
  grand_bakery: ['processed_food', 'grain_food', 'fresh_seafood_game'],
  printing_press_works: ['paper_pulp', 'planed_timber'],
  mega_gigafactory: ['steel_alloys', 'semiconductors', 'refined_fuel'],
  logistics_hub: ['manufactured_goods', 'processed_food', 'refined_fuel'],
  power_plant: ['coal_fuel'],
  gas_plant: ['refined_fuel', 'crude_oil'],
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
  shophouse: ['grain_food', 'processed_food', 'fresh_seafood_game', 'brewed_goods'],
  mixed_block: ['grain_food', 'processed_food', 'fresh_seafood_game', 'apparel_goods', 'furniture_goods', 'manufactured_goods'],
  mixed_tower: ['automobiles', 'semiconductors', 'apparel_goods', 'furniture_goods', 'processed_food', 'tech_goods', 'manufactured_goods'],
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
  'shophouse',
  'mixed_block',
  'mixed_tower',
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
  if (isFishingWharf(t.structure)) {
    return t.blockaded ? [] : ['fresh_seafood_game'];
  }
  if (isCannery(t.structure)) {
    return ['processed_food', 'fresh_seafood_game'];
  }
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
    case 'ore_extractor':
      return ['raw_ore'];
    case 'sawmill':
      return ['planed_timber'];
    case 'paper_mill':
      return ['paper_pulp'];
    case 'grand_bakery':
      return ['gourmet_exports', 'processed_food'];
    case 'printing_press_works':
      return ['publishing_exports'];
    case 'mega_gigafactory':
      return ['industrial_exports', 'automobiles'];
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

/** The ecosystem report, plus the reserved coal and oil this city's industry takes from stock on a world tick. */
export type ReserveFeedReport = BusinessEcosystemReport & { coalFeedTons: number; oilFeedTons: number };

/** How far, in tiles, a supplier delivers to a factory or mill with no warehouse in between. */
const PROCESSOR_RANGE = 24;

/** Tons of reserved coal that feed industry each world tick while no Coal Mine supplies it. */
export const RESERVE_COAL_FEED_TONS = 1;
/** Tons of reserved oil that run the Refineries each world tick while no Oil Derrick or import brings crude. */
export const RESERVE_OIL_FEED_TONS = 1;
/** How many buildings a stockpile supplies when it comes in somewhere that supplies nothing of its own. */
const STOCK_FEED_CAPACITY = 6;
/** Automatic dry-seam coal import cost per ton when seams run dry. */
export const COAL_AUTO_IMPORT_PRICE = 0.55;
/** Automatic dry-seam oil import cost per ton when fields run dry. */
export const OIL_AUTO_IMPORT_PRICE = 0.7;
/** Extra surcharge multiplier when auto-importing solely over an unlinked border gateway (no active seaport). */
export const FUEL_AUTO_IMPORT_UNLINKED_MULT = 1.5;
/** Minimum treasury cushion before automatic dry-seam fuel imports spend gold. */
export const FUEL_AUTO_IMPORT_CUSHION_GOLD = 150;
const MAX_AUTO_IMPORT_FUEL_TONS = 6;
const HEAVY_INDUSTRY_FUEL_CONSUMERS: ReadonlySet<StructureType> = new Set<StructureType>([
  'forge',
  'steel_mill',
  'factory',
  'auto_plant',
  'titan_foundry',
]);

export function billFuelAutoImports(
  ctx: Pick<WorldContext, 'totalTicks'>,
  civ: Civilization,
  report: BusinessEcosystemReport
): void {
  const tick = ctx.totalTicks ?? 0;
  const cost = report.fuelAutoImportGoldPerTick ?? 0;
  const coalTons = report.coalAutoImportTons ?? 0;
  const oilTons = report.oilAutoImportTons ?? 0;
  civ.fuelAutoImportGoldPerTick = cost;
  civ.fuelAutoImportedCoalTons = coalTons;
  civ.fuelAutoImportedOilTons = oilTons;
  if (tick <= 0 || cost <= 0 || civ.fuelAutoImportBilledTick === tick) return;
  if (civ.gold < FUEL_AUTO_IMPORT_CUSHION_GOLD) return;
  const spend = Math.min(cost, Math.max(0, civ.gold - FUEL_AUTO_IMPORT_CUSHION_GOLD));
  if (spend > 0) {
    civ.gold = Number((civ.gold - spend).toFixed(2));
  }
  civ.fuelAutoImportBilledTick = tick;
}

export interface BusinessEcosystemEvaluation {
  report: ReserveFeedReport;
  tileBonuses: Map<Tile, TileBusinessBonus>;
}

function dockHasFishNearby(tiles: Tile[][], dock: Tile, radius = 16): boolean {
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;
  const minY = Math.max(0, dock.y - radius);
  const maxY = Math.min(h - 1, dock.y + radius);
  const minX = Math.max(0, dock.x - radius);
  const maxX = Math.min(w - 1, dock.x + radius);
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
  const { coalFeedTons: coal = 0, oilFeedTons: oil = 0 } = report as Partial<ReserveFeedReport>;
  if (tick <= 0 || !(coal > 0 || oil > 0) || civ.reserveFeedBilledTick === tick) return;
  if (coal > 0) civ.coal = Math.max(0, Number(((civ.coal ?? 0) - coal).toFixed(2)));
  if (oil > 0) civ.oil = Math.max(0, Number(((civ.oil ?? 0) - oil).toFixed(2)));
  civ.reserveFeedBilledTick = tick;
}

/** True when a stockpile feeds industry: the policy holds some back and there is at least a ton. */
function stockFeeds(policy: ResourceTradePolicy | undefined, stock: number | undefined): boolean {
  return (policy === 'reserve' || policy === 'balanced') && (stock ?? 0) >= 1;
}

/** Tons of reserved coal the next world tick will take, for the top bar. 0 once exporting or with under a ton held. */
export function nextCoalFeedTons(
  civ: Pick<Civilization, 'coal' | 'coalTradePolicy' | 'businessEcosystem'>
): number {
  if (!stockFeeds(civ.coalTradePolicy, civ.coal)) return 0;
  return (civ.businessEcosystem as Partial<ReserveFeedReport> | undefined)?.coalFeedTons ?? 0;
}

/** The same for reserved oil, which a Refinery takes. */
export function nextOilFeedTons(
  civ: Pick<Civilization, 'oil' | 'oilTradePolicy' | 'businessEcosystem'>
): number {
  if (!stockFeeds(civ.oilTradePolicy, civ.oil)) return 0;
  return (civ.businessEcosystem as Partial<ReserveFeedReport> | undefined)?.oilFeedTons ?? 0;
}

/** Coal the next tick's sale has to work on before anything new is dug: industry and any export order go first. */
export function coalLeftForSale(
  civ: Parameters<typeof nextCoalFeedTons>[0] & Parameters<typeof nextShipTons>[0]
): number {
  const left = Math.max(0, (civ.coal ?? 0) - nextCoalFeedTons(civ));
  return left - nextShipTons(civ, 'coal', left);
}

/** Oil the next tick's sale has to work on before anything new is pumped, the gas plants having burned `burned` tons. */
export function oilLeftForSale(
  civ: Parameters<typeof nextOilFeedTons>[0] & Parameters<typeof nextShipTons>[0],
  burned: number
): number {
  const left = Math.max(0, (civ.oil ?? 0) - nextOilFeedTons(civ) - burned);
  return left - nextShipTons(civ, 'oil', left);
}

/**
 * Evaluates B2B upstream input matching, B2C commodity variety, anchor-store halos, and park/office
 * footfall synergies for one civilization. Safe to call both from `citySystems.ts` and standalone tests.
 * Goods only pass between buildings that `freight` says are joined (by default it reads the whole map).
 */
export function evaluateBusinessEcosystem(
  tiles: Tile[][],
  civ: Pick<Civilization, 'id' | 'era' | 'supplyChainReport' | 'portImports' | 'fishingRate'> &
    Partial<
      Pick<
        Civilization,
        'gold' | 'coal' | 'coalTradePolicy' | 'oil' | 'oilTradePolicy' | 'capital' | 'autoImportFuel'
      >
    >,
  ownedTiles?: readonly Tile[],
  freight: FreightComponents = buildFreightComponents(tiles, civ),
  /** `listShortages: false` leaves out "Who is waiting for goods?", which only the player's panel reads. */
  {
    listShortages = true,
    depositCandidates,
    hasBorderFreightGateway = false,
  }: {
    listShortages?: boolean;
    depositCandidates?: readonly Tile[];
    hasBorderFreightGateway?: boolean;
  } = {}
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

  // Ties between equally near buyers or suppliers go by map position, so the order handed in must not matter
  const byPosition = (a: Tile, b: Tile): number => a.y - b.y || a.x - b.x;
  for (let i = 1; i < civTiles.length; i++) {
    if (byPosition(civTiles[i - 1], civTiles[i]) > 0) {
      civTiles.sort(byPosition);
      break;
    }
  }

  const tileBonuses = new Map<Tile, TileBusinessBonus>();
  const commoditySupplierCounts = new Map<CommodityKind, number>();
  const commoditySuppliersList = new Map<CommodityKind, Tile[]>();
  const activeDistinctCommercialTypes = new Set<StructureType>();
  const activeDistinctIndustrialTypes = new Set<StructureType>();

  const processors: Tile[] = [];
  const fuelPlants: Tile[] = [];
  const commercials: Tile[] = [];
  const activePorts: Tile[] = [];
  const logisticsHubs: HubNode[] = [];
  let exhaustedCoalMines = 0;
  let liveCoalMines = 0;
  let exhaustedOilDerricks = 0;
  let liveOilDerricks = 0;
  const supplierRemaining = new Map<Tile, number>();
  const supplierDefaultCap = (t: Tile): number => {
    const st = t.structure;
    if (st === 'cargo_seaport') return 18;
    if (st === 'cargo_quay') return 12;
    if (st === 'poseidon_harbor') return 22;
    const lv = Math.max(1, Math.min(4, Math.round(t.level || 1)));
    if (isFishingWharf(st)) return 10 * lv;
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
    if (st === 'coal_mine' && t.buildProgress >= 100) {
      if (t.resourceNode === 'coal' && (t.resourceAmount ?? 1) > 0) liveCoalMines++;
      else exhaustedCoalMines++;
    } else if (st === 'oil_derrick' && t.buildProgress >= 100) {
      if (t.resourceNode === 'oil' && (t.resourceAmount ?? 1) > 0) liveOilDerricks++;
      else exhaustedOilDerricks++;
    }
    const requiresFullBuild =
      st === 'coal_mine' ||
      st === 'oil_derrick' ||
      st === 'refinery' ||
      st === 'hunting_lodge' ||
      isFishingWharf(st) ||
      isCannery(st);
    if (requiresFullBuild && t.buildProgress < 100) continue;
    const vac = isVacant(t);

    if (!vac) {
      if ((st === 'cargo_seaport' || st === 'cargo_quay' || st === 'poseidon_harbor') && !t.blockaded) {
        activePorts.push(t);
      }
      // Stage 1 processors (refinery, cannery, sawmill, paper_mill) and Unique Mega-Factories emit outputs
      // only after matching upstream supply in the 3-stage topological pass below.
      // Fishing wharves emit fresh_seafood_game only when unblocked and near shoals or landing fish.
      let em: CommodityKind[];
      if (
        st === 'refinery' ||
        isCannery(st) ||
        st === 'sawmill' ||
        st === 'paper_mill' ||
        isUniqueMegaFactory(st)
      ) {
        em = [];
      } else if (isFishingWharf(st)) {
        em =
          !t.blockaded && ((civ.fishingRate ?? 0) > 0 || dockHasFishNearby(tiles, t, FISHING_WHARF_REACH))
            ? ['fresh_seafood_game']
            : [];
      } else {
        em = getBusinessTileCommodities(t);
        if (
          (st === 'dock' || st === 'poseidon_harbor' || st === 'cargo_seaport' || st === 'cargo_quay') &&
          !t.blockaded &&
          ((civ.fishingRate ?? 0) > 0 || dockHasFishNearby(tiles, t, 16))
        ) {
          em.push('fresh_seafood_game');
        }
      }
      if (em.length > 0) {
        const capMult = st === 'ore_extractor' ? 1.6 : 1.0;
        supplierRemaining.set(t, Math.round(supplierDefaultCap(t) * capMult));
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
      const reach = HUB_REACH[st];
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

    if (st === 'power_plant' || st === 'gas_plant') {
      if (!vac) fuelPlants.push(t);
      continue;
    }

    if (st in UPSTREAM_INPUT_NEEDED) {
      if (!vac) processors.push(t);
      if (SPECIALTY_INDUSTRIAL_STRUCTURES.has(st) || isCannery(st)) {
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

  let activeStockoutCount = 0;
  for (let i = 0; i < commercials.length; i++) {
    if (commercials[i].stockout) activeStockoutCount++;
  }
  const hasSupplyBlockage = commercials.length > 0 && activeStockoutCount > commercials.length * 0.5;
  let hubRelayedCount = 0;
  let outOfReachCount = 0;
  let capacityShortfallCount = 0;
  let notConnectedCount = 0;

  /** One good one building looks for. */
  interface Demand {
    buyer: Tile;
    kind: CommodityKind;
    /** How far a supplier delivers with no warehouse in between. */
    range: number;
    linked: boolean;
  }
  /** A way to fill a demand: `cost` is the distance the goods travel. */
  interface Offer {
    cost: number;
    src: Tile;
    hub: HubNode | null;
  }

  const distanceBetween = (a: Tile, b: Tile): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  const hasRoom = (src: Tile): boolean => (supplierRemaining.get(src) ?? 0) > 0;

  // The warehouses whose reach takes in a buyer, worked out once per buyer
  interface NearHub {
    hub: HubNode;
    distance: number;
    joined: boolean;
  }
  const nearHubsByBuyer = new Map<Tile, NearHub[]>();
  const nearHubs = (buyer: Tile): NearHub[] => {
    let list = nearHubsByBuyer.get(buyer);
    if (!list) {
      list = [];
      for (const hub of logisticsHubs) {
        const distance = distanceBetween(hub.tile, buyer);
        if (distance <= hub.reach) list.push({ hub, distance, joined: freight.connected(hub.tile, buyer) });
      }
      nearHubsByBuyer.set(buyer, list);
    }
    return list;
  };

  const directOffer = (d: Demand): Offer | null => {
    const srcs = commoditySuppliersList.get(d.kind);
    if (!srcs) return null;
    let best: Tile | null = null;
    let cost = d.range;
    for (const src of srcs) {
      if (src === d.buyer) continue;
      const distance = distanceBetween(src, d.buyer);
      if (distance > cost || (best && distance === cost && byPosition(src, best) >= 0)) continue;
      if (!hasRoom(src) || !freight.connected(src, d.buyer)) continue;
      best = src;
      cost = distance;
    }
    return best ? { cost, src: best, hub: null } : null;
  };

  const relayOffer = (d: Demand): Offer | null => {
    const srcs = commoditySuppliersList.get(d.kind);
    if (!srcs) return null;
    const near = nearHubs(d.buyer);
    if (near.length === 0) return null;
    let best: Offer | null = null;
    for (const src of srcs) {
      if (src === d.buyer || !hasRoom(src)) continue;
      for (const { hub, distance, joined } of near) {
        if (!joined || hub.remainingCap <= 0) continue;
        const inward = distanceBetween(src, hub.tile);
        if (inward > hub.reach) continue;
        const cost = inward + distance;
        if (best && (cost > best.cost || (cost === best.cost && byPosition(src, best.src) >= 0))) continue;
        if (freight.connected(src, hub.tile)) best = { cost, src, hub };
      }
    }
    return best;
  };

  // Where a reserved stockpile enters the city's trade: a warehouse, else a port, else the town hall, from which it can
  // get to a building that uses it. When none can, the first of them there is, so the panel can still say where it is.
  const findFeedTile = (kind: CommodityKind): Tile | undefined => {
    const users = processors.filter((p) => UPSTREAM_INPUT_NEEDED[p.structure]?.includes(kind));
    const reachesUser = (feed: Tile): boolean =>
      users.some(
        (buyer) =>
          (distanceBetween(feed, buyer) <= PROCESSOR_RANGE && freight.connected(feed, buyer)) ||
          nearHubs(buyer).some(
            ({ hub, joined }) =>
              joined && distanceBetween(feed, hub.tile) <= hub.reach && freight.connected(feed, hub.tile)
          )
      );
    const capital = civ.capital ? tiles[civ.capital.y]?.[civ.capital.x] : undefined;
    return (
      logisticsHubs.find((hub) => reachesUser(hub.tile))?.tile ??
      activePorts.find(reachesUser) ??
      (capital && reachesUser(capital) ? capital : undefined) ??
      logisticsHubs.find((hub) => freight.groupsOf(hub.tile).length > 0)?.tile ??
      activePorts[0] ??
      capital
    );
  };

  // Tiles that supply only what comes in from stock
  const stockOnlyTiles = new Set<Tile>();
  /** Puts a stockpile on the market while nothing else in the city brings that good. True when it is feeding. */
  const feedFromStock = (kind: CommodityKind, policy: ResourceTradePolicy | undefined, stock?: number): boolean => {
    if ((commoditySupplierCounts.get(kind) ?? 0) > 0 || !stockFeeds(policy, stock)) return false;
    commoditySupplierCounts.set(kind, 1);
    const feedTile = findFeedTile(kind);
    if (feedTile) {
      // Coal and oil coming in at the same empty spot each bring room of their own
      if (stockOnlyTiles.has(feedTile) || !supplierRemaining.has(feedTile)) {
        supplierRemaining.set(feedTile, (supplierRemaining.get(feedTile) ?? 0) + STOCK_FEED_CAPACITY);
        stockOnlyTiles.add(feedTile);
      }
      let arr = commoditySuppliersList.get(kind);
      if (!arr) {
        arr = [];
        commoditySuppliersList.set(kind, arr);
      }
      arr.push(feedTile);
    }
    return true;
  };
  const feedingCoal = feedFromStock('coal_fuel', civ.coalTradePolicy, civ.coal);
  const feedingOil = feedFromStock('crude_oil', civ.oilTradePolicy, civ.oil);

  // Automatic dry-seam fuel import over freight gateways when local mines/derricks are exhausted (or explicitly forced).
  let autoImportCoalActive = false;
  let autoImportOilActive = false;
  const gatewayTile =
    activePorts[0] ??
    logisticsHubs.find((hub) => freight.groupsOf(hub.tile).length > 0)?.tile ??
    (civ.capital ? tiles[civ.capital.y]?.[civ.capital.x] : undefined);
  const hasFreightGateway = activePorts.length > 0 || hasBorderFreightGateway;
  const autoImportAllowed =
    civ.autoImportFuel !== false &&
    hasFreightGateway &&
    (civ.gold ?? 0) >= FUEL_AUTO_IMPORT_CUSHION_GOLD &&
    Boolean(gatewayTile);
  const manualCoalImport = Boolean(civ.portImports?.coal);
  const manualOilImport = Boolean(civ.portImports?.oil);
  const hasCoalConsumer =
    fuelPlants.some((t) => t.structure === 'power_plant') ||
    processors.some((t) => Boolean(UPSTREAM_INPUT_NEEDED[t.structure]?.includes('coal_fuel')));
  const hasOilConsumer =
    fuelPlants.some((t) => t.structure === 'gas_plant') ||
    processors.some(
      (t) =>
        Boolean(UPSTREAM_INPUT_NEEDED[t.structure]?.includes('crude_oil')) ||
        Boolean(UPSTREAM_INPUT_NEEDED[t.structure]?.includes('refined_fuel'))
    );
  const injectAutoFuel = (kind: CommodityKind, tile: Tile): void => {
    const cap = Math.max(1, activePorts.length || 1) * STOCK_FEED_CAPACITY;
    if (stockOnlyTiles.has(tile) || !supplierRemaining.has(tile)) {
      supplierRemaining.set(tile, (supplierRemaining.get(tile) ?? 0) + cap);
      stockOnlyTiles.add(tile);
    }
    let arr = commoditySuppliersList.get(kind);
    if (!arr) {
      arr = [];
      commoditySuppliersList.set(kind, arr);
    }
    if (!arr.includes(tile)) arr.push(tile);
    commoditySupplierCounts.set(kind, (commoditySupplierCounts.get(kind) ?? 0) + 1);
  };
  if (
    autoImportAllowed &&
    gatewayTile &&
    civ.coal !== undefined &&
    liveCoalMines === 0 &&
    !manualCoalImport &&
    !feedingCoal &&
    (exhaustedCoalMines > 0 || civ.autoImportFuel === true) &&
    hasCoalConsumer
  ) {
    injectAutoFuel('coal_fuel', gatewayTile);
    autoImportCoalActive = true;
  }
  if (
    autoImportAllowed &&
    gatewayTile &&
    civ.oil !== undefined &&
    liveOilDerricks === 0 &&
    !manualOilImport &&
    !feedingOil &&
    (exhaustedOilDerricks > 0 || civ.autoImportFuel === true) &&
    hasOilConsumer
  ) {
    injectAutoFuel('crude_oil', gatewayTile);
    autoImportOilActive = true;
  }

  const freightLinks: NonNullable<BusinessEcosystemReport['freightLinks']> = [];
  const freightLinkKeys = new Set<string>();
  const recordFreightLink = (src: Tile, buyer: Tile, kind: CommodityKind, relayed: boolean): void => {
    if (freightLinks.length >= 120) return;
    if (src.x === buyer.x && src.y === buyer.y) return;
    const key = `${src.x},${src.y}>${buyer.x},${buyer.y}:${kind}`;
    if (freightLinkKeys.has(key)) return;
    freightLinkKeys.add(key);
    freightLinks.push({
      fromX: src.x,
      fromY: src.y,
      toX: buyer.x,
      toY: buyer.y,
      chain: commodityToSupplyChainId(kind),
      commodity: kind,
      relayed: relayed || undefined,
    });
  };

  /**
   * Hands out capacity shortest link first. At the same distance the demand listed first wins: buildings in map order,
   * then each one's goods in its own order. Capacity only ever runs out, so a demand whose best offer has filled up
   * simply asks again and waits its turn at the new, longer distance.
   */
  const serveNearest = (demands: readonly Demand[], offerFor: (d: Demand) => Offer | null): void => {
    const byDistance: number[][] = [];
    const offers: Offer[] = [];
    const queue = (i: number, offer: Offer): void => {
      offers[i] = offer;
      (byDistance[offer.cost] ??= []).push(i);
    };
    for (let i = 0; i < demands.length; i++) {
      if (demands[i].linked) continue;
      const offer = offerFor(demands[i]);
      if (offer) queue(i, offer);
    }
    for (let cost = 0; cost < byDistance.length; cost++) {
      const turn = byDistance[cost];
      if (!turn) continue;
      turn.sort((a, b) => a - b);
      for (const i of turn) {
        let offer: Offer | null = offers[i];
        if (!hasRoom(offer.src) || (offer.hub && offer.hub.remainingCap <= 0)) {
          offer = offerFor(demands[i]);
          if (!offer) continue;
          if (offer.cost > cost) {
            queue(i, offer);
            continue;
          }
        }
        supplierRemaining.set(offer.src, supplierRemaining.get(offer.src)! - 1);
        if (offer.hub) {
          offer.hub.remainingCap -= 1;
          hubRelayedCount++;
        }
        demands[i].linked = true;
        recordFreightLink(offer.src, demands[i].buyer, demands[i].kind, Boolean(offer.hub));
      }
    }
  };
  // Every direct delivery is made before any warehouse passes goods on
  const serve = (demands: readonly Demand[]): void => {
    serveNearest(demands, directOffer);
    serveNearest(demands, relayOffer);
  };

  /** Why `d` went without. 'linkable': there was a way, and only the buyer's stockout keeps it empty. */
  const missReason = (d: Demand): 'linkable' | 'none' | 'no_capacity' | 'not_connected' | 'out_of_reach' => {
    const srcs = commoditySuppliersList.get(d.kind);
    if (!srcs || srcs.length === 0) return 'none';
    if (directOffer(d) || relayOffer(d)) return 'linkable';
    // Nothing with room reaches it: is something that would reach it full, cut off, or simply too far?
    let external = false;
    let unjoined = false;
    for (const src of srcs) {
      if (src === d.buyer) continue;
      external = true;
      if (distanceBetween(src, d.buyer) <= d.range) {
        if (freight.connected(src, d.buyer)) return 'no_capacity';
        unjoined = true;
      }
      for (const { hub, joined } of nearHubs(d.buyer)) {
        if (distanceBetween(src, hub.tile) > hub.reach) continue;
        if (joined && freight.connected(src, hub.tile)) return 'no_capacity';
        unjoined = true;
      }
    }
    if (!external) return 'none';
    return unjoined || freight.groupsOf(d.buyer).length === 0 ? 'not_connected' : 'out_of_reach';
  };

  const demandsOf = (buyer: Tile, wants: readonly CommodityKind[], range: number): Demand[] =>
    wants.map((kind) => ({ buyer, kind, range, linked: false }));
  const waiting: WaitingBuilding[] = [];
  const SHORTAGE_REASON = {
    none: 'no_supplier',
    no_capacity: 'supplier_full',
    not_connected: 'not_connected',
    out_of_reach: 'too_far',
  } as const;

  // 3-Stage Ordered Topological Matching:
  //   Stage 1: primary processors (refinery, cannery, sawmill, paper_mill) match raw inputs & emit midstream goods.
  //   Stage 2: midstream processors (food_plant, furniture_mill, steel_mill, semiconductor_fab, auto_plant, ...) match.
  //   Stage 3: Unique Mega-Factories (grand_bakery, printing_press_works, mega_gigafactory) match ALL upstream outputs.
  const isStage1Primary = (st: StructureType): boolean =>
    st === 'refinery' || isCannery(st) || st === 'sawmill' || st === 'paper_mill';
  const stage1Procs = processors.filter((p) => isStage1Primary(p.structure));
  const stage2Procs = processors.filter((p) => !isStage1Primary(p.structure) && !isUniqueMegaFactory(p.structure));
  const stage3MegaProcs = processors.filter((p) => isUniqueMegaFactory(p.structure));
  const orderedProcessors = [...stage1Procs, ...stage2Procs, ...stage3MegaProcs];
  const processorDemands = orderedProcessors.map((p) =>
    demandsOf(p, UPSTREAM_INPUT_NEEDED[p.structure] ?? [], PROCESSOR_RANGE)
  );
  const stage1Count = stage1Procs.length;
  const stage2End = stage1Count + stage2Procs.length;

  const registerDynamicSupplier = (p: Tile, outKinds: readonly CommodityKind[], capMult = 1.0): void => {
    supplierRemaining.set(p, Math.round(supplierDefaultCap(p) * capMult));
    for (const outKind of outKinds) {
      commoditySupplierCounts.set(outKind, (commoditySupplierCounts.get(outKind) ?? 0) + 1);
      let outArr = commoditySuppliersList.get(outKind);
      if (!outArr) {
        outArr = [];
        commoditySuppliersList.set(outKind, outArr);
      }
      outArr.push(p);
    }
  };

  // Stage 1: match primary processors and expose their outputs to Stage 2/3
  serve(processorDemands.slice(0, stage1Count).flat());
  for (let i = 0; i < stage1Count; i++) {
    const p = orderedProcessors[i];
    if (!processorDemands[i].some((d) => d.linked)) continue;
    if (p.structure === 'refinery') {
      registerDynamicSupplier(p, ['refined_fuel']);
    } else if (isCannery(p.structure)) {
      registerDynamicSupplier(p, ['processed_food', 'fresh_seafood_game'], 1.4);
    } else if (p.structure === 'sawmill') {
      registerDynamicSupplier(p, ['planed_timber'], 1.3);
    } else if (p.structure === 'paper_mill') {
      registerDynamicSupplier(p, ['paper_pulp'], 1.3);
    }
  }

  // Stage 2: midstream processors match against Stage 0 + Stage 1 suppliers
  serve(processorDemands.slice(stage1Count, stage2End).flat());

  // Stage 3: Unique Mega-Factories match against Stage 0 + Stage 1 + Stage 2 outputs
  serve(processorDemands.slice(stage2End).flat());
  for (let i = stage2End; i < orderedProcessors.length; i++) {
    const p = orderedProcessors[i];
    if (!processorDemands[i].some((d) => d.linked)) continue;
    registerDynamicSupplier(p, getBusinessTileCommodities(p), 1.8);
  }

  // Route fuel over real freight to power_plant and gas_plant without affecting legacy processor counts.
  const fuelPlantDemands = fuelPlants.map((fp) => demandsOf(fp, UPSTREAM_INPUT_NEEDED[fp.structure] ?? [], PROCESSOR_RANGE));
  serve(fuelPlantDemands.flat());
  let powerPlantsFueledByFreight = 0;
  let gasPlantsFueledByFreight = 0;
  for (let i = 0; i < fuelPlants.length; i++) {
    const fp = fuelPlants[i];
    const linked = fuelPlantDemands[i].some((d) => d.linked);
    if (fp.structure === 'power_plant') {
      if (linked) powerPlantsFueledByFreight++;
      tileBonuses.set(fp, {
        outputMult: linked ? 1.06 : 1.0,
        note: linked
          ? 'Freight-linked coal supply (+6% MW bonus)'
          : 'No freight coal link (plant still runs at base output)',
      });
    } else if (fp.structure === 'gas_plant') {
      if (linked) gasPlantsFueledByFreight++;
      tileBonuses.set(fp, {
        outputMult: linked ? 1.08 : 1.0,
        note: linked
          ? 'Freight-linked oil/refined fuel supply (+8% MW bonus)'
          : 'No freight fuel link (runs on base fuel budget)',
      });
    }
  }

  const commodityBuyerCounts = new Map<CommodityKind, number>();
  const commodityLinkedBuyers = new Map<CommodityKind, number>();
  let b2bMatchedProcessors = 0;
  let heavyIndustryFueledByFreight = 0;
  let processorMultWeightSum = 0;
  let processorWeightTotal = 0;
  for (let i = 0; i < orderedProcessors.length; i++) {
    const p = orderedProcessors[i];
    const needed = UPSTREAM_INPUT_NEEDED[p.structure] ?? [];
    const matchedKinds: string[] = [];
    let procOutOfReach = false;
    let procNoCapacity = false;
    let procNotConnected = false;
    const misses: WaitingBuilding['misses'] = [];
    for (const d of processorDemands[i]) {
      const rawKind = d.kind;
      commodityBuyerCounts.set(rawKind, (commodityBuyerCounts.get(rawKind) ?? 0) + 1);
      if (d.linked) {
        matchedKinds.push(COMMODITY_META[rawKind].shortLabel);
        if (!hasSupplyBlockage) {
          commodityLinkedBuyers.set(rawKind, (commodityLinkedBuyers.get(rawKind) ?? 0) + 1);
        }
        continue;
      }
      const why = missReason(d);
      if (why === 'out_of_reach') {
        outOfReachCount++;
        procOutOfReach = true;
      } else if (why === 'no_capacity') {
        capacityShortfallCount++;
        procNoCapacity = true;
      } else if (why === 'not_connected') {
        notConnectedCount++;
        procNotConnected = true;
      }
      if (why !== 'linkable') misses.push({ kind: rawKind, range: d.range, reason: SHORTAGE_REASON[why] });
    }
    if (matchedKinds.length === 0 && misses.length > 0) waiting.push({ buyer: p, misses });
    const produced = getBusinessTileCommodities(p).map((c) => COMMODITY_META[c].shortLabel);
    const waterBrewBonus = p.structure === 'brewery' && p.watered ? 0.08 : 0;
    let mult = 1.0 + waterBrewBonus;
    if (matchedKinds.length > 0) {
      b2bMatchedProcessors++;
      if (
        HEAVY_INDUSTRY_FUEL_CONSUMERS.has(p.structure) &&
        processorDemands[i].some(
          (d) => d.linked && (d.kind === 'coal_fuel' || d.kind === 'refined_fuel' || d.kind === 'crude_oil')
        )
      ) {
        heavyIndustryFueledByFreight++;
      }
      mult += 0.16 + Math.min(0.12, (matchedKinds.length - 1) * 0.06);
      if (isCannery(p.structure)) mult += 0.06;
      if (isUniqueMegaFactory(p.structure)) {
        const ratio = needed.length > 0 ? matchedKinds.length / needed.length : 1;
        mult += 0.19 + ratio * 0.18; // +35%..+65% total output boost when supplied
      }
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
    if (
      p.structure === 'furniture_mill' &&
      processorDemands[i].some((d) => d.linked && d.kind === 'planed_timber')
    ) {
      mult += 0.08;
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
  // Coal that no building receives and no power plant burns stays in the stockpile, and so does oil no Refinery gets
  const received = (kind: CommodityKind): boolean =>
    processorDemands.some((demands) => demands.some((d) => d.kind === kind && d.linked));
  const coalFeedTons =
    feedingCoal &&
    (received('coal_fuel') ||
      civTiles.some((t) => isMultiTilePrimary(t) && t.buildProgress >= 80 && t.structure === 'power_plant'))
      ? RESERVE_COAL_FEED_TONS
      : 0;
  const oilFeedTons = feedingOil && received('crude_oil') ? RESERVE_OIL_FEED_TONS : 0;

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

  // A shop that is stocked out takes nothing: it is only asked what keeps it from a supplier
  const shopDemands = commercials.map((c) => demandsOf(c, getCommercialSoughtCommodities(c.structure), 22));
  const delivers = (c: Tile): boolean => !c.stockout && !hasSupplyBlockage;
  serve(shopDemands.filter((_, i) => delivers(commercials[i])).flat());

  for (let i = 0; i < commercials.length; i++) {
    const c = commercials[i];
    const st = c.structure;
    const isAnchor = ANCHOR_STORE_STRUCTURES.has(st);
    const sought = getCommercialSoughtCommodities(st);
    const delivering = delivers(c);
    const stockedLabels: string[] = [];
    let comOutOfReach = false;
    let comNoCapacity = false;
    let comNotConnected = false;
    const misses: WaitingBuilding['misses'] = [];

    for (const d of shopDemands[i]) {
      const want = d.kind;
      commodityBuyerCounts.set(want, (commodityBuyerCounts.get(want) ?? 0) + 1);
      if (d.linked) {
        commodityLinkedBuyers.set(want, (commodityLinkedBuyers.get(want) ?? 0) + 1);
        stockedLabels.push(COMMODITY_META[want].shortLabel);
        continue;
      }
      const why = missReason(d);
      if (why === 'not_connected') {
        notConnectedCount++;
        comNotConnected = true;
      } else if (!delivering) {
        continue; // the delivery problem cards say what to do for a stocked-out shop
      } else if (why === 'no_capacity') {
        capacityShortfallCount++;
        comNoCapacity = true;
      } else if (why === 'out_of_reach') {
        outOfReachCount++;
        comOutOfReach = true;
      }
      if (why !== 'linkable') misses.push({ kind: want, range: d.range, reason: SHORTAGE_REASON[why] });
    }
    if (stockedLabels.length === 0 && misses.length > 0) waiting.push({ buyer: c, misses });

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

  // What a building would supply were it finished, open and clear of any blockade
  const makes = (t: Tile): readonly CommodityKind[] => {
    const kinds = getBusinessTileCommodities({
      structure: t.structure,
      resourceNode: t.resourceNode,
      resourceAmount: (t as { resourceAmount?: number }).resourceAmount,
      blockaded: false,
    });
    if (t.structure === 'dock' && ((civ.fishingRate ?? 0) > 0 || dockHasFishNearby(tiles, t))) {
      kinds.push('fresh_seafood_game');
    }
    if (t.structure === 'cargo_seaport' || t.structure === 'cargo_quay' || t.structure === 'poseidon_harbor') {
      kinds.push(...getEnabledPortImportCommodities(civ));
    }
    return kinds;
  };

  const shortageList = listShortages
    ? listSupplyShortages(
        {
          tiles,
          civ,
          civTiles,
          freight,
          suppliers: commoditySuppliersList,
          capacityLeft: supplierRemaining,
          hubs: logisticsHubs,
          ports: activePorts,
          depositCandidates,
          stock:
            waiting.length > 0
              ? {
                  coal_fuel: { tile: findFeedTile('coal_fuel'), feeding: feedingCoal },
                  crude_oil: { tile: findFeedTile('crude_oil'), feeding: feedingOil },
                }
              : {},
          makes,
        },
        waiting
      )
    : undefined;

  const unlinkedMult = activePorts.length === 0 ? FUEL_AUTO_IMPORT_UNLINKED_MULT : 1.0;
  const linkedCoalConsumers =
    powerPlantsFueledByFreight +
    processorDemands.filter((ds) => ds.some((d) => d.kind === 'coal_fuel' && d.linked)).length;
  const linkedOilConsumers =
    gasPlantsFueledByFreight +
    processorDemands.filter((ds) =>
      ds.some((d) => (d.kind === 'crude_oil' || d.kind === 'refined_fuel') && d.linked)
    ).length;
  const coalAutoImportTons = autoImportCoalActive
    ? Math.min(MAX_AUTO_IMPORT_FUEL_TONS, Math.max(0, linkedCoalConsumers))
    : 0;
  const oilAutoImportTons = autoImportOilActive
    ? Math.min(MAX_AUTO_IMPORT_FUEL_TONS, Math.max(0, linkedOilConsumers))
    : 0;
  const fuelAutoImportGoldPerTick = Number(
    (
      (coalAutoImportTons * COAL_AUTO_IMPORT_PRICE + oilAutoImportTons * OIL_AUTO_IMPORT_PRICE) *
      unlinkedMult
    ).toFixed(2)
  );

  // Record fuel-plant freight links in commodityFlows for UI visibility without changing processor counts.
  for (let i = 0; i < fuelPlantDemands.length; i++) {
    for (const d of fuelPlantDemands[i]) {
      commodityBuyerCounts.set(d.kind, (commodityBuyerCounts.get(d.kind) ?? 0) + 1);
      if (d.linked && !hasSupplyBlockage) {
        commodityLinkedBuyers.set(d.kind, (commodityLinkedBuyers.get(d.kind) ?? 0) + 1);
      }
    }
  }

  const report: ReserveFeedReport = {
    civId: civ.id,
    coalFeedTons,
    oilFeedTons,
    powerPlantsFueledByFreight,
    gasPlantsFueledByFreight,
    heavyIndustryFueledByFreight,
    coalAutoImportTons,
    oilAutoImportTons,
    fuelAutoImportGoldPerTick,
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
    shortages: shortageList?.shortages,
    waitingBuildingCount: shortageList?.waitingBuildingCount,
    sectors: {
      hospitalityCount,
      retailCount,
      financeCount,
      specialtyIndustryCount,
    },
    commodityFlows,
    freightLinks,
    buildingNotes,
  };

  return { report, tileBonuses };
}
