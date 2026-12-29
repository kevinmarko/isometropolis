/**
 * Modular Industry Supply Chains (CS1 Industries DLC style):
 *
 * Three 3-tier industrial chains with cluster tiering (0..3), Unique Mega-Factories (max 1 per civ),
 * intermediate commodities, and export-margin bonuses:
 *   1. Farming & Food       (farm/orchard/vineyard/fishing_wharf -> food_plant/cannery/brewery -> grand_bakery)
 *   2. Forestry & Paper     (lumber_camp -> sawmill/paper_mill/furniture_mill -> printing_press_works)
 *   3. Ore, Steel & Tech    (ore_extractor/mine/coal_mine -> steel_mill/electronics_plant/semiconductor_fab -> mega_gigafactory)
 *
 * Runs strictly on `ownedTiles` / `getCivStructureCounts` — never scans all 65k map tiles.
 */
import type {
  Civilization,
  CommodityKind,
  IndustryChainKey,
  IndustryChainReport,
  ModularIndustryChainStatus,
  StructureType,
  SupplyChainId,
  Tile,
  WorldContext,
} from '../types.ts';
import { getCivStructureCounts } from './structureCensus.ts';
import { isMultiTilePrimary } from './constants.ts';
import { isVacant } from './vacancy.ts';

export const CLUSTER_LINK_RADIUS = 12;
export const PORT_LINK_RADIUS = 14;
export const MEGA_FACTORY_GOLD_CAP_PER_TICK = 22;

export const UNIQUE_MEGA_FACTORIES: ReadonlySet<StructureType> = new Set<StructureType>([
  'grand_bakery',
  'printing_press_works',
  'mega_gigafactory',
]);

export function isUniqueMegaFactory(st: string): st is 'grand_bakery' | 'printing_press_works' | 'mega_gigafactory' {
  return UNIQUE_MEGA_FACTORIES.has(st as StructureType);
}

const MEGA_LABELS: Record<'grand_bakery' | 'printing_press_works' | 'mega_gigafactory', string> = {
  grand_bakery: 'Grand Bakery',
  printing_press_works: 'Printing Press Works',
  mega_gigafactory: 'Mega Gigafactory',
};

export function canPlaceUniqueMegaFactory(
  ctx: Pick<WorldContext, 'tiles' | 'totalTicks'>,
  civId: number,
  st: StructureType
): { ok: boolean; reason?: string } {
  if (!isUniqueMegaFactory(st)) return { ok: true };
  // Check finished structures first via cached census, then also catch under-construction sites (< 80%).
  const counts = getCivStructureCounts(ctx as WorldContext, civId, 80);
  let exists = (counts.get(st) ?? 0) >= 1;
  if (!exists) {
    const tiles = ctx.tiles;
    for (let y = 0; y < tiles.length && !exists; y++) {
      const row = tiles[y];
      for (let x = 0; x < row.length; x++) {
        const t = row[x];
        if (t.ownerCivId === civId && t.structure === st && isMultiTilePrimary(t)) {
          exists = true;
          break;
        }
      }
    }
  }
  if (exists) {
    const label = MEGA_LABELS[st];
    return {
      ok: false,
      reason: `Your city already has a ${label}. Only one of each Unique Mega-Factory can be built.`,
    };
  }
  return { ok: true };
}

/** Heavy Ore Extractor requires a stone/gold_ore deposit or hillside elevation >= 2 somewhere in its 2×2 footprint. */
export function isValidOreExtractorSite(
  tiles: readonly (readonly Tile[])[],
  ox: number,
  oy: number,
  mw: number,
  mh: number
): boolean {
  for (let dy = 0; dy < mh; dy++) {
    for (let dx = 0; dx < mw; dx++) {
      const t = tiles[oy + dy]?.[ox + dx];
      if (!t) return false;
      if (t.elevation <= 0 || t.terrain === 'water' || t.terrain === 'deep_water' || t.terrain === 'lava') {
        return false;
      }
    }
  }
  for (let dy = 0; dy < mh; dy++) {
    for (let dx = 0; dx < mw; dx++) {
      const t = tiles[oy + dy][ox + dx];
      if (t.resourceNode === 'gold_ore' || t.resourceNode === 'stone' || t.elevation >= 2) {
        return true;
      }
    }
  }
  return false;
}

export interface IndustryChainSpec {
  key: IndustryChainKey;
  supplyChainId: SupplyChainId;
  label: string;
  extractors: ReadonlySet<StructureType>;
  processors: ReadonlySet<StructureType>;
  megaFactory: 'grand_bakery' | 'printing_press_works' | 'mega_gigafactory';
  megaRequiredInputs: readonly CommodityKind[];
  megaOutputCommodity: CommodityKind;
  baseLocalGold: number;
  baseExportMarginGold: number;
  hintMissingExtractor: string;
  hintMissingProcessor: string;
  hintMissingStorage: string;
  hintMissingMega: string;
}

export const INDUSTRY_CHAIN_ORDER: readonly IndustryChainKey[] = [
  'farming_food',
  'forestry_paper',
  'ore_electronics',
];

export const INDUSTRY_CHAIN_SPECS: Record<IndustryChainKey, IndustryChainSpec> = {
  farming_food: {
    key: 'farming_food',
    supplyChainId: 'food',
    label: 'Farming & Food',
    extractors: new Set<StructureType>([
      'farm',
      'orchard',
      'vineyard',
      'vertical_farm',
      'fishing_wharf',
      'hunting_lodge',
    ]),
    processors: new Set<StructureType>(['food_plant', 'brewery', 'cannery', 'fishery_cannery']),
    megaFactory: 'grand_bakery',
    megaRequiredInputs: ['processed_food', 'grain_food', 'fresh_seafood_game'],
    megaOutputCommodity: 'gourmet_exports',
    baseLocalGold: 5.5,
    baseExportMarginGold: 6.5,
    hintMissingExtractor: 'Build a Farm, Orchard, or Fishing Wharf near your food processors.',
    hintMissingProcessor: 'Build a Food Plant, Brewery, or Cannery within 12 tiles of farms or wharves.',
    hintMissingStorage: 'Add a Granary or Warehouse within 12 tiles to unlock Cluster Tier 2.',
    hintMissingMega: 'Build the unique Grand Bakery (3×3) to turn Processed Food into Gourmet Exports.',
  },
  forestry_paper: {
    key: 'forestry_paper',
    supplyChainId: 'timber',
    label: 'Forestry & Paper',
    extractors: new Set<StructureType>(['lumber_camp']),
    processors: new Set<StructureType>(['sawmill', 'paper_mill', 'furniture_mill']),
    megaFactory: 'printing_press_works',
    megaRequiredInputs: ['paper_pulp', 'planed_timber'],
    megaOutputCommodity: 'publishing_exports',
    baseLocalGold: 6.0,
    baseExportMarginGold: 7.5,
    hintMissingExtractor: 'Build a Lumber Mill near forested tiles to feed your timber chain.',
    hintMissingProcessor: 'Build a Sawmill (2×1) and Paper Mill (2×2) within 12 tiles of Lumber Mills.',
    hintMissingStorage: 'Add a Warehouse or Freight Depot within 12 tiles to unlock Cluster Tier 2.',
    hintMissingMega: 'Build the unique Printing Press Works (3×3) to produce high-margin Publishing Exports.',
  },
  ore_electronics: {
    key: 'ore_electronics',
    supplyChainId: 'steel_auto',
    label: 'Ore, Steel & Tech',
    extractors: new Set<StructureType>(['ore_extractor', 'mine', 'coal_mine']),
    processors: new Set<StructureType>([
      'forge',
      'steel_mill',
      'electronics_plant',
      'semiconductor_fab',
      'auto_plant',
    ]),
    megaFactory: 'mega_gigafactory',
    megaRequiredInputs: ['steel_alloys', 'semiconductors', 'refined_fuel'],
    megaOutputCommodity: 'industrial_exports',
    baseLocalGold: 7.5,
    baseExportMarginGold: 10.0,
    hintMissingExtractor: 'Build an Ore Extractor (2×2 on stone/ore or hills) or Mine.',
    hintMissingProcessor: 'Build a Steel Mill and Semiconductor Fab within 12 tiles of ore extractors.',
    hintMissingStorage: 'Add a Logistics Hub, Warehouse, or Freight Depot to unlock Cluster Tier 2.',
    hintMissingMega: 'Build the unique Mega Gigafactory (3×3, Age III) for high-margin Industrial Exports.',
  },
};

export const STORAGE_BUFFER_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'granary',
  'warehouse',
  'freight_depot',
  'logistics_hub',
  'container_yard',
  'rail_transfer_yard',
]);

const EXPORT_TERMINAL_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'cargo_seaport',
  'cargo_quay',
  'freight_depot',
  'rail_transfer_yard',
]);

function manhattan(a: Tile, b: Tile): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function anyWithin(groupA: readonly Tile[], groupB: readonly Tile[], maxDist: number): boolean {
  for (let i = 0; i < groupA.length; i++) {
    const a = groupA[i];
    for (let j = 0; j < groupB.length; j++) {
      if (manhattan(a, groupB[j]) <= maxDist) return true;
    }
  }
  return false;
}

/** Map a commodity kind to its visual SupplyChainId for freight links & truck dispatch. */
export function commodityToSupplyChainId(kind: CommodityKind): SupplyChainId {
  switch (kind) {
    case 'grain_food':
    case 'fresh_seafood_game':
    case 'processed_food':
    case 'brewed_goods':
    case 'gourmet_exports':
      return 'food';
    case 'raw_timber':
    case 'planed_timber':
    case 'paper_pulp':
    case 'furniture_goods':
    case 'apparel_goods':
    case 'publishing_exports':
      return 'timber';
    case 'tech_goods':
    case 'semiconductors':
    case 'industrial_exports':
      return 'clean_tech';
    default:
      return 'steel_auto';
  }
}

export function industryChainForStructure(st: StructureType): IndustryChainKey | null {
  for (const key of INDUSTRY_CHAIN_ORDER) {
    const spec = INDUSTRY_CHAIN_SPECS[key];
    if (spec.extractors.has(st) || spec.processors.has(st) || spec.megaFactory === st) return key;
  }
  return null;
}

/** Returns export contract bonus multiplier when a chain's Unique Mega-Factory is operational and supplied. */
export function getMegaFactoryContractBonusMult(civ: Civilization, chain: SupplyChainId): number {
  const report = civ.industryChains;
  if (!report) return 1.0;
  const key: IndustryChainKey | null =
    chain === 'food'
      ? 'farming_food'
      : chain === 'timber'
        ? 'forestry_paper'
        : chain === 'steel_auto' || chain === 'clean_tech'
          ? 'ore_electronics'
          : null;
  if (!key) return 1.0;
  const status = report.chains[key];
  return status.megaFactoryCount > 0 && status.linkedMegaInputs > 0 ? 1.25 : 1.0;
}

export function evaluateModularIndustryClusters(
  _ctx: Pick<WorldContext, 'tiles'>,
  civ: Civilization,
  ownedTiles: readonly Tile[],
  megaInputCounts?: Partial<Record<IndustryChainKey, number>>
): IndustryChainReport {
  const storageTiles: Tile[] = [];
  const exportTiles: Tile[] = [];
  const byChainExt: Record<IndustryChainKey, Tile[]> = {
    farming_food: [],
    forestry_paper: [],
    ore_electronics: [],
  };
  const byChainProc: Record<IndustryChainKey, Tile[]> = {
    farming_food: [],
    forestry_paper: [],
    ore_electronics: [],
  };
  const byChainMega: Record<IndustryChainKey, Tile[]> = {
    farming_food: [],
    forestry_paper: [],
    ore_electronics: [],
  };

  for (let i = 0; i < ownedTiles.length; i++) {
    const t = ownedTiles[i];
    if (t.ownerCivId !== civ.id || t.structure === 'none' || t.buildProgress < 80 || !isMultiTilePrimary(t)) {
      continue;
    }
    if (isVacant(t)) continue;
    const st = t.structure;
    if (STORAGE_BUFFER_STRUCTURES.has(st)) storageTiles.push(t);
    if (EXPORT_TERMINAL_STRUCTURES.has(st) && !t.blockaded) exportTiles.push(t);
    for (const key of INDUSTRY_CHAIN_ORDER) {
      const spec = INDUSTRY_CHAIN_SPECS[key];
      if (spec.extractors.has(st)) byChainExt[key].push(t);
      if (spec.processors.has(st)) byChainProc[key].push(t);
      if (spec.megaFactory === st && t.buildProgress >= 100) byChainMega[key].push(t);
    }
  }

  const hasActivePort = exportTiles.some((t) => t.structure === 'cargo_seaport' || t.structure === 'cargo_quay');
  const hasAnyExportTerminal = exportTiles.length > 0;
  const chains = {} as Record<IndustryChainKey, ModularIndustryChainStatus>;
  let totalExportMarginGoldPerTick = 0;
  let totalLocalSalesGoldPerTick = 0;

  for (const key of INDUSTRY_CHAIN_ORDER) {
    const spec = INDUSTRY_CHAIN_SPECS[key];
    const exts = byChainExt[key];
    const procs = byChainProc[key];
    const megas = byChainMega[key];
    const allChainNodes = [...exts, ...procs, ...megas];
    const nearStorage = allChainNodes.length > 0 ? storageTiles.filter((s) => anyWithin([s], allChainNodes, CLUSTER_LINK_RADIUS)) : [];

    // Cluster Tier (0..3)
    let clusterTier: 0 | 1 | 2 | 3 = 0;
    const hasTier1 = exts.length > 0 && procs.length > 0 && anyWithin(exts, procs, CLUSTER_LINK_RADIUS);
    if (hasTier1) clusterTier = 1;
    if (hasTier1 && nearStorage.length > 0) clusterTier = 2;
    const portOrRailNear =
      hasActivePort || (allChainNodes.length > 0 && anyWithin(allChainNodes, exportTiles, PORT_LINK_RADIUS));
    if (clusterTier === 2 && (megas.length > 0 || portOrRailNear)) clusterTier = 3;

    // Mega-factory matched inputs count (fallback reads buildingNotes if caller did not pass direct counts)
    let linkedMegaInputs = megaInputCounts?.[key] ?? 0;
    if (megaInputCounts === undefined && megas.length > 0) {
      const note = civ.businessEcosystem?.buildingNotes?.[`${megas[0].x},${megas[0].y}`] ?? '';
      if (note.includes('receives ')) {
        const match = note.match(/receives ([^→]+)→/);
        if (match) linkedMegaInputs = match[1].split('+').map((s) => s.trim()).filter(Boolean).length;
      }
    }
    const reqInputs = spec.megaRequiredInputs.length;
    linkedMegaInputs = Math.min(reqInputs, Math.max(0, linkedMegaInputs));

    // Cluster & export margins
    const clusterBonusMult = clusterTier === 3 ? 1.35 : clusterTier === 2 ? 1.2 : clusterTier === 1 ? 1.1 : 1.0;
    const portExportMult = hasActivePort ? 1.45 : hasAnyExportTerminal ? 1.2 : 1.0;
    const megaPowered = megas.length > 0 && Boolean(megas[0].powered);
    const inputRatio = reqInputs > 0 ? linkedMegaInputs / reqInputs : 0;

    let localSalesGoldPerTick = 0;
    let exportMarginGoldPerTick = 0;

    if (clusterTier >= 1) {
      localSalesGoldPerTick += procs.length * 0.6 * (clusterBonusMult - 1) * 4;
    }
    if (megaPowered) {
      const eff = 0.25 + 0.75 * inputRatio; // unlinked mega-factory still runs lightly on base imports
      const rawLocal = spec.baseLocalGold * eff * clusterBonusMult;
      const rawExport = spec.baseExportMarginGold * eff * clusterBonusMult * portExportMult;
      localSalesGoldPerTick += rawLocal;
      exportMarginGoldPerTick += Math.min(MEGA_FACTORY_GOLD_CAP_PER_TICK, rawExport);
    }

    localSalesGoldPerTick = Number(Math.min(18, localSalesGoldPerTick).toFixed(2));
    exportMarginGoldPerTick = Number(Math.min(MEGA_FACTORY_GOLD_CAP_PER_TICK, exportMarginGoldPerTick).toFixed(2));

    let bottleneckNote: string | undefined;
    if (exts.length === 0) bottleneckNote = spec.hintMissingExtractor;
    else if (procs.length === 0) bottleneckNote = spec.hintMissingProcessor;
    else if (clusterTier === 0) bottleneckNote = `Move an extractor and processor within ${CLUSTER_LINK_RADIUS} tiles to form a Cluster.`;
    else if (clusterTier === 1) bottleneckNote = spec.hintMissingStorage;
    else if (megas.length === 0) bottleneckNote = spec.hintMissingMega;
    else if (!megas[0].powered) bottleneckNote = `${MEGA_LABELS[spec.megaFactory]} needs power to run full production.`;
    else if (linkedMegaInputs < reqInputs) {
      const note = civ.businessEcosystem?.buildingNotes?.[`${megas[0].x},${megas[0].y}`];
      bottleneckNote = note ?? `${MEGA_LABELS[spec.megaFactory]} is receiving ${linkedMegaInputs}/${reqInputs} required chain inputs.`;
    } else if (!hasActivePort) {
      bottleneckNote = `Build a Cargo Seaport or Cargo Quay to boost export margins by +45%.`;
    }

    chains[key] = {
      key,
      label: spec.label,
      extractors: exts.length,
      processors: procs.length,
      storageBuffers: nearStorage.length,
      megaFactoryCount: megas.length,
      clusterTier,
      linkedMegaInputs,
      requiredMegaInputs: reqInputs,
      exportMarginGoldPerTick,
      localSalesGoldPerTick,
      bottleneckNote,
    };
    totalExportMarginGoldPerTick += exportMarginGoldPerTick;
    totalLocalSalesGoldPerTick += localSalesGoldPerTick;
  }

  return {
    chains,
    totalExportMarginGoldPerTick: Number(totalExportMarginGoldPerTick.toFixed(2)),
    totalLocalSalesGoldPerTick: Number(totalLocalSalesGoldPerTick.toFixed(2)),
  };
}
