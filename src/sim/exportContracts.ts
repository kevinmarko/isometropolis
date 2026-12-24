import type {
  Civilization,
  CommodityKind,
  ExportContract,
  ExportContractKind,
  PortImportConfig,
  SupplyChainId,
  SupplyChainProfitLedger,
  Tile,
  WorldContext,
} from '../types.ts';
import { isRoadPassable } from './maritime.ts';

/** How long an accepted order has to be filled, in ticks. */
export const EXPORT_CONTRACT_TICKS = 90;
/** Missing (or cancelling) an order costs this share of its reward. */
export const EXPORT_PENALTY_SHARE = 0.5;
/** Tons of coal or crude a port loads for an order each tick. */
export const STOCKPILE_SHIP_TONS = 5;

export interface SupplyChainDef {
  id: SupplyChainId;
  label: string;
  icon: string;
  rawInputs: readonly CommodityKind[];
  finishedCommodity: CommodityKind;
  unitGoldValue: number;
}

export const SUPPLY_CHAINS: Record<SupplyChainId, SupplyChainDef> = {
  food: {
    id: 'food',
    label: 'Food Processing',
    icon: '🌾',
    rawInputs: ['grain_food'],
    finishedCommodity: 'processed_food',
    unitGoldValue: 1.8,
  },
  timber: {
    id: 'timber',
    label: 'Timber & Furniture',
    icon: '🪵',
    rawInputs: ['raw_timber'],
    finishedCommodity: 'furniture_goods',
    unitGoldValue: 2.2,
  },
  steel_auto: {
    id: 'steel_auto',
    label: 'Steel & Auto',
    icon: '⚙️',
    rawInputs: ['raw_ore', 'steel_alloys'],
    finishedCommodity: 'automobiles',
    unitGoldValue: 3.1,
  },
  clean_tech: {
    id: 'clean_tech',
    label: 'Clean-Tech & Semis',
    icon: '💠',
    rawInputs: ['tech_goods', 'raw_ore'],
    finishedCommodity: 'semiconductors',
    unitGoldValue: 3.8,
  },
};

export const SUPPLY_CHAIN_ORDER: readonly SupplyChainId[] = [
  'food',
  'timber',
  'steel_auto',
  'clean_tech',
];

export type PortImportChannel = 'grain' | 'timber' | 'ore' | 'silicon' | 'coal' | 'oil';

export const PORT_IMPORT_CHANNEL_META: Record<
  PortImportChannel,
  { commodity: CommodityKind; label: string; icon: string; tariffPerTick: number }
> = {
  grain: { commodity: 'grain_food', label: 'Imported Grain', icon: '🌾', tariffPerTick: 0.4 },
  timber: { commodity: 'raw_timber', label: 'Imported Timber', icon: '🪵', tariffPerTick: 0.5 },
  ore: { commodity: 'raw_ore', label: 'Imported Ore & Steel Feed', icon: '⛏️', tariffPerTick: 0.7 },
  silicon: { commodity: 'tech_goods', label: 'Imported Wafer Silicon', icon: '💠', tariffPerTick: 0.9 },
  coal: { commodity: 'coal_fuel', label: 'Imported Coal & Coke', icon: '🪨', tariffPerTick: 0.5 },
  oil: { commodity: 'crude_oil', label: 'Imported Crude Oil', icon: '🛢️', tariffPerTick: 0.6 },
};

const OFFER_TEMPLATES: readonly {
  chain: ExportContractKind;
  title: string;
  commodity: CommodityKind;
  targetUnits: number;
  rewardGold: number;
  tariffPerUnit: number;
}[] = [
  {
    chain: 'food',
    title: 'Continental Pantry Supply Pact',
    commodity: 'processed_food',
    targetUnits: 12,
    rewardGold: 48,
    tariffPerUnit: 0.2,
  },
  {
    chain: 'timber',
    title: 'Archipelago Joinery Export Order',
    commodity: 'furniture_goods',
    targetUnits: 10,
    rewardGold: 62,
    tariffPerUnit: 0.25,
  },
  {
    chain: 'steel_auto',
    title: 'Metro Fleet & Alloy Export Contract',
    commodity: 'automobiles',
    targetUnits: 10,
    rewardGold: 95,
    tariffPerUnit: 0.4,
  },
  {
    chain: 'clean_tech',
    title: 'Next-Gen Semiconductor Consortium',
    commodity: 'semiconductors',
    targetUnits: 8,
    rewardGold: 135,
    tariffPerUnit: 0.5,
  },
  // Offered only to a city with a stockpile of its own; worth about three times what the tons would sell for
  {
    chain: 'coal',
    title: 'Overseas Furnace Coal Charter',
    commodity: 'coal_fuel',
    targetUnits: 40,
    rewardGold: 48,
    tariffPerUnit: 0,
  },
  {
    chain: 'oil',
    title: 'Deep-Water Tanker Charter',
    commodity: 'crude_oil',
    targetUnits: 40,
    rewardGold: 48,
    tariffPerUnit: 0,
  },
];

/** The gold a missed or cancelled order costs: 0 for orders from before there was a penalty. */
export function exportPenalty(c: Pick<ExportContract, 'penaltyGold'>): number {
  const p = c.penaltyGold;
  return typeof p === 'number' && Number.isFinite(p) && p > 0 ? p : 0;
}

/** Takes the order's penalty, or what gold there is. */
function chargePenalty(civ: Civilization, c: ExportContract): number {
  const paid = Math.min(exportPenalty(c), Math.max(0, civ.gold));
  civ.gold -= paid;
  return paid;
}

/** Whether the city had a working port when it was last evaluated. */
export function hasExportPort(civ: Pick<Civilization, 'businessEcosystem'>): boolean {
  return civ.businessEcosystem?.exportDesk?.portOpen === true;
}

/** True when (x, y) touches one of the civ's finished, unblockaded ports. */
export function isPortRoad(tiles: Tile[][], civId: number, x: number, y: number): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const t = tiles[y + dy]?.[x + dx];
      if (!t || t.ownerCivId !== civId || (t.structure !== 'cargo_seaport' && t.structure !== 'cargo_quay')) continue;
      const lot = t.multiTileOrigin ? (tiles[t.multiTileOrigin.y]?.[t.multiTileOrigin.x] ?? t) : t;
      if (lot.buildProgress >= 100 && !lot.blockaded && !t.blockaded) return true;
    }
  }
  return false;
}

/**
 * True when what a truck drove to, stopping on the road at (x, y), was itself a port. A truck remembers only that road,
 * so a port counts only when nothing else of the city's stands at the stop: with a shop or a works there, the trip was
 * a delivery to it.
 */
export function isPortDelivery(tiles: Tile[][], civId: number, x: number, y: number): boolean {
  if (!isPortRoad(tiles, civId, x, y)) return false;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const t = tiles[y + dy]?.[x + dx];
      if (!t || t.ownerCivId !== civId || t.structure === 'none' || isRoadPassable(t.structure)) continue;
      if (t.structure !== 'cargo_seaport' && t.structure !== 'cargo_quay') return false;
    }
  }
  return true;
}

/** Tons the port loads for a coal or crude order in one tick: whole tons, never more than is held. */
function shipTons(c: ExportContract, stock: number): number {
  const held = Number.isFinite(stock) ? stock : 0;
  return Math.max(0, Math.floor(Math.min(STOCKPILE_SHIP_TONS, c.targetUnits - c.deliveredUnits, held)));
}

/** Tons the next tick will take from a stockpile holding `stock` for a running order, for the top bar. */
export function nextShipTons(
  civ: Pick<Civilization, 'exportContracts' | 'businessEcosystem'>,
  resource: 'coal' | 'oil',
  stock: number
): number {
  const desk = civ.businessEcosystem?.exportDesk;
  if (!desk?.portOpen) return 0;
  const c = civ.exportContracts?.find((x) => x.chain === resource && x.status === 'active');
  if (!c || (c.deadlineTick !== undefined && desk.tick + 1 > c.deadlineTick)) return 0;
  return shipTons(c, stock);
}

export function defaultPortImports(): PortImportConfig {
  return {
    enabled: false,
    grain: false,
    timber: false,
    ore: false,
    silicon: false,
    coal: false,
    oil: false,
  };
}

export function defaultProfitLedger(): SupplyChainProfitLedger {
  return {
    food: 0,
    timber: 0,
    steel_auto: 0,
    clean_tech: 0,
    importSpend: 0,
    exportEarnings: 0,
    totalDeliveredCount: 0,
  };
}

export function ensureCivSupplyEconomy(civ: Civilization): {
  portImports: PortImportConfig;
  exportContracts: ExportContract[];
  supplyProfits: SupplyChainProfitLedger;
} {
  if (!civ.portImports) {
    civ.portImports = defaultPortImports();
  }
  if (!civ.exportContracts) {
    civ.exportContracts = [];
  }
  if (!civ.supplyProfits) {
    civ.supplyProfits = defaultProfitLedger();
  }
  return {
    portImports: civ.portImports,
    exportContracts: civ.exportContracts,
    supplyProfits: civ.supplyProfits,
  };
}

export function getEnabledPortImportCommodities(civ: Pick<Civilization, 'portImports'>): CommodityKind[] {
  const cfg = civ.portImports;
  if (!cfg || !cfg.enabled) return [];
  const out: CommodityKind[] = [];
  if (cfg.grain) out.push('grain_food');
  if (cfg.timber) out.push('raw_timber');
  if (cfg.ore) out.push('raw_ore');
  if (cfg.silicon) out.push('tech_goods');
  if (cfg.coal) out.push('coal_fuel');
  if (cfg.oil) out.push('crude_oil');
  return out;
}

export function getPortImportTariffPerTick(civ: Pick<Civilization, 'portImports'>): number {
  const cfg = civ.portImports;
  if (!cfg || !cfg.enabled) return 0;
  let total = 0;
  if (cfg.grain) total += PORT_IMPORT_CHANNEL_META.grain.tariffPerTick;
  if (cfg.timber) total += PORT_IMPORT_CHANNEL_META.timber.tariffPerTick;
  if (cfg.ore) total += PORT_IMPORT_CHANNEL_META.ore.tariffPerTick;
  if (cfg.silicon) total += PORT_IMPORT_CHANNEL_META.silicon.tariffPerTick;
  if (cfg.coal) total += PORT_IMPORT_CHANNEL_META.coal.tariffPerTick;
  if (cfg.oil) total += PORT_IMPORT_CHANNEL_META.oil.tariffPerTick;
  return Number(total.toFixed(2));
}

export function canAffordPortImports(civ: Pick<Civilization, 'portImports'> & Partial<Pick<Civilization, 'gold'>>): boolean {
  const tariff = getPortImportTariffPerTick(civ);
  return tariff <= 0 || (civ.gold ?? Infinity) >= tariff;
}

export function setPortImportEnabled(
  civ: Civilization,
  channel: PortImportChannel,
  enabled: boolean
): PortImportConfig {
  const { portImports } = ensureCivSupplyEconomy(civ);
  portImports[channel] = enabled;
  portImports.enabled = Boolean(
    portImports.grain ||
      portImports.timber ||
      portImports.ore ||
      portImports.silicon ||
      portImports.coal ||
      portImports.oil
  );
  return portImports;
}

export function refreshExportContracts(
  civ: Civilization,
  totalTicks: number,
  /** Told about an order that just ran out of time. */
  say?: (message: string) => void
): ExportContract[] {
  const { exportContracts } = ensureCivSupplyEconomy(civ);
  // Expire overdue active contracts and prune old completed/expired entries
  const kept: ExportContract[] = [];
  const activeOrAvailChains = new Set<ExportContractKind>();

  for (let i = 0; i < exportContracts.length; i++) {
    const c = exportContracts[i];
    if (c.status === 'active') {
      if (c.deadlineTick !== undefined && totalTicks > c.deadlineTick) {
        // Dropped from the board here, so the penalty can only ever be taken once
        c.status = 'expired';
        const paid = chargePenalty(civ, c);
        say?.(
          `Export order missed: ${c.title} (${c.deliveredUnits}/${c.targetUnits} shipped).` +
            (paid > 0 ? ` You paid ${Math.round(paid)} gold.` : '')
        );
      } else {
        kept.push(c);
        activeOrAvailChains.add(c.chain);
      }
    } else if (c.status === 'available') {
      kept.push(c);
      activeOrAvailChains.add(c.chain);
    } else if (c.status === 'completed') {
      // Retain most recent completed record briefly until replaced or kept for ledger clarity
      if (kept.filter((x) => x.status === 'completed').length < 2) {
        kept.push(c);
      }
    }
  }

  const epoch = Math.floor(Math.max(0, totalTicks) / 24);
  for (let i = 0; i < OFFER_TEMPLATES.length; i++) {
    const tpl = OFFER_TEMPLATES[i];
    if (activeOrAvailChains.has(tpl.chain)) continue;
    if ((tpl.chain === 'coal' || tpl.chain === 'oil') && civ[tpl.chain] === undefined) continue;
    const scale = 1 + Math.min(2, Math.max(0, civ.era - 1)) * 0.25;
    const baseId = `exp-${civ.id}-${tpl.chain}-${epoch}`;
    let id = baseId;
    if (kept.some((x) => x.id === id)) {
      let seq = Math.max(0, Math.round(totalTicks));
      id = `${baseId}-${seq}`;
      while (kept.some((x) => x.id === id)) {
        seq++;
        id = `${baseId}-${seq}`;
      }
    }
    kept.push({
      id,
      title: tpl.title,
      chain: tpl.chain,
      commodity: tpl.commodity,
      targetUnits: Math.round(tpl.targetUnits * scale),
      deliveredUnits: 0,
      rewardGold: Math.round(tpl.rewardGold * scale),
      penaltyGold: Math.round(Math.round(tpl.rewardGold * scale) * EXPORT_PENALTY_SHARE),
      tariffPerUnit: tpl.tariffPerUnit,
      status: 'available',
    });
  }

  civ.exportContracts = kept;
  return kept;
}

export function acceptExportContract(
  civ: Civilization,
  contractId: string,
  totalTicks: number,
  /** False refuses the order: there is nowhere to ship it from. */
  hasPort = true
): boolean {
  const { exportContracts } = ensureCivSupplyEconomy(civ);
  const c = exportContracts.find((item) => item.id === contractId && item.status === 'available');
  if (!c || !hasPort) return false;
  c.status = 'active';
  c.deliveredUnits = 0;
  c.startedTick = totalTicks;
  c.deadlineTick = totalTicks + EXPORT_CONTRACT_TICKS;
  return true;
}

export function cancelExportContract(civ: Civilization, contractId: string): boolean {
  const { exportContracts } = ensureCivSupplyEconomy(civ);
  const c = exportContracts.find((item) => item.id === contractId);
  if (!c || c.status !== 'active') return false;
  chargePenalty(civ, c); // the same as missing it, or the deadline could always be dodged
  c.status = 'available';
  c.deliveredUnits = 0;
  c.startedTick = undefined;
  c.deadlineTick = undefined;
  return true;
}

export function recordFreightDeliveryProfit(
  civ: Civilization,
  chain: SupplyChainId,
  goldValue: number,
  units = 1,
  /** `export`: the goods went to the port, so they count toward a running order. City deliveries only earn. */
  opts: { export?: boolean } = {}
): { completedContract?: ExportContract } {
  const { exportContracts, supplyProfits } = ensureCivSupplyEconomy(civ);
  const safeGold = Math.max(0, Number.isFinite(goldValue) ? goldValue : 0);
  const safeUnits = Math.max(1, Math.round(units));

  civ.gold += safeGold;
  supplyProfits[chain] = Number((supplyProfits[chain] + safeGold).toFixed(2));
  supplyProfits.totalDeliveredCount += safeUnits;

  let completedContract: ExportContract | undefined;
  for (let i = 0; opts.export && i < exportContracts.length; i++) {
    const c = exportContracts[i];
    if (c.status === 'active' && c.chain === chain) {
      c.deliveredUnits = Math.min(c.targetUnits, c.deliveredUnits + safeUnits);
      const unitExportFee = Math.max(0.2, safeGold * 0.35);
      supplyProfits.exportEarnings = Number((supplyProfits.exportEarnings + unitExportFee).toFixed(2));
      civ.gold += unitExportFee;
      if (c.deliveredUnits >= c.targetUnits) {
        c.status = 'completed';
        civ.gold += c.rewardGold;
        supplyProfits.exportEarnings = Number((supplyProfits.exportEarnings + c.rewardGold).toFixed(2));
        completedContract = c;
      }
      break;
    }
  }
  return { completedContract };
}

export function stepExportContractsTick(
  ctx: Pick<WorldContext, 'totalTicks'> & Partial<Pick<WorldContext, 'addChronicle'>>,
  civ: Civilization,
  hasActiveSeaport: boolean,
  producedByChain?: Partial<Record<SupplyChainId, number>>
): void {
  const { supplyProfits } = ensureCivSupplyEconomy(civ);
  refreshExportContracts(civ, ctx.totalTicks, (m) => ctx.addChronicle?.(m, 'urgent', civ.capital ?? undefined));

  if (!hasActiveSeaport) return;

  // Port Import tariffs charged only when active seaport/cargo_quay is importing
  const tariff = getPortImportTariffPerTick(civ);
  if (tariff > 0 && civ.gold >= tariff) {
    civ.gold -= tariff;
    supplyProfits.importSpend = Number((supplyProfits.importSpend + tariff).toFixed(2));
  }

  const contracts = civ.exportContracts!;
  for (let i = 0; i < contracts.length; i++) {
    const c = contracts[i];
    if (c.status !== 'active') continue;
    if (c.chain === 'coal' || c.chain === 'oil') {
      const tons = shipTons(c, civ[c.chain] ?? 0);
      if (tons <= 0) continue;
      civ[c.chain] = (civ[c.chain] ?? 0) - tons;
      c.deliveredUnits += tons;
      if (c.deliveredUnits >= c.targetUnits) {
        c.status = 'completed';
        civ.gold += c.rewardGold;
        supplyProfits.exportEarnings = Number((supplyProfits.exportEarnings + c.rewardGold).toFixed(2));
      }
      continue;
    }
    // Advance active contracts from city surplus output (1..2 units/tick baseline)
    const supply = producedByChain?.[c.chain] ?? 0;
    if (supply <= 0) continue;
    const autoUnits = Math.min(2, Math.max(1, Math.floor(supply / 8)));
    const value = autoUnits * SUPPLY_CHAINS[c.chain].unitGoldValue * 0.5;
    recordFreightDeliveryProfit(civ, c.chain, value, autoUnits, { export: true });
  }
}
