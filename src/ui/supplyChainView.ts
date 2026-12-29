/**
 * HTML for the "Spatial Supply Chain" section of the City Hall dialog (a pure string builder, so it is testable
 * without a DOM).
 *
 * Reading order: a one-line plain-English headline, the ranked problem cards (where, why, what to build), a compact
 * "how goods flow" strip and the per-district cards. Buttons carry data attributes the host wires up:
 *   data-supply-jump="x,y"   close the dialog and centre the camera on the spot
 */
import type {
  BusinessEcosystemReport,
  Civilization,
  DistrictSupplyStatus,
  ExportContract,
  ResourceTradePolicy,
  SpatialSupplyChainReport,
  SupplyChainId,
  SupplyProblem,
  SupplyProblemCause,
  SupplyShortage,
} from '../types.ts';
import {
  COMMODITY_META,
  RESERVE_COAL_FEED_TONS,
  RESERVE_OIL_FEED_TONS,
  hasDomesticCoalFeed,
  hasRefinedFuelSupply,
} from '../sim/businessEcosystem.ts';
import {
  COAL_PRICE_GOLD,
  COAL_SALE_FRACTION,
  ERA_DEFS,
  OIL_PRICE_GOLD,
  OIL_REFINED_PRICE_GOLD,
  OIL_SALE_FRACTION,
  RESERVE_OIL_VALUE_MULT,
  RESOURCE_RESERVE_FLOOR_TONS,
  STRUCTURE_DEFS,
} from '../sim/constants.ts';
import {
  EXPORT_CONTRACT_TICKS,
  PORT_IMPORT_CHANNEL_META,
  STOCKPILE_SHIP_TONS,
  SUPPLY_CHAINS,
  SUPPLY_CHAIN_ORDER,
  defaultPortImports,
  defaultProfitLedger,
  exportPenalty,
  hasExportPort,
  type PortImportChannel,
} from '../sim/exportContracts.ts';
import { INDUSTRY_CHAIN_ORDER, INDUSTRY_CHAIN_SPECS } from '../sim/industryChains.ts';
import type { ConnectedSupplyReport } from '../sim/supplyChain.ts';

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

const CAUSE_ICON: Record<SupplyProblemCause, string> = {
  no_suppliers: '🌾',
  no_road_link: '🛣️',
  jammed_road: '🚧',
  blockaded_port: '⚓',
  cut_off: '✂️',
  raw_cut_off: '🏭',
};

const CAUSE_SHORT: Record<SupplyProblemCause, string> = {
  no_suppliers: 'Nothing makes goods yet',
  no_road_link: 'Not on a road',
  jammed_road: 'Jammed street',
  blockaded_port: 'Blockaded port',
  cut_off: 'No route to a supplier',
  raw_cut_off: 'Factories short of raw materials',
};

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The one-line summary at the top of the section. */
export function supplyHeadline(sp: SpatialSupplyChainReport): string {
  const n = sp.stockoutBuildingCount;
  if (n > 0) return `${plural(n, 'shop is', 'shops are')} short of stock - here is what to do`;
  const raw = (sp.problems ?? []).find((p) => p.cause === 'raw_cut_off');
  if (raw) return 'All shops are stocked, but some factories cannot get raw materials';
  return 'All shops are stocked';
}

function problemHtml(p: SupplyProblem): string {
  const chip = p.severity === 'critical' ? 'Needs action' : 'Slowing down';
  const fixes = p.fixes.map((f) => `<li>${esc(f)}</li>`).join('');
  return `<div class="supply-problem supply-${p.severity}" data-supply-cause="${p.cause}">
    <div class="supply-problem-head">
      <span class="supply-chip">${chip}</span>
      <strong>${CAUSE_ICON[p.cause]} ${esc(p.title)}</strong>
      <button type="button" class="mini-btn" data-supply-jump="${p.x},${p.y}" title="Close this window and centre the map on the problem">Show on map (${p.x},${p.y})</button>
    </div>
    <div class="insp-k">${esc(p.detail)}</div>
    <div class="supply-fix-title">What to do</div>
    <ul class="supply-fixes">${fixes}</ul>
  </div>`;
}

const SHORTAGE_CHIP: Record<SupplyShortage['reason'], string> = {
  not_connected: 'Not joined up',
  supplier_full: 'Fully booked',
  too_far: 'Too far away',
  no_supplier: 'No supplier yet', // the maker may exist: unfinished, closed, or the waiting building itself
};

function shortageHtml(s: SupplyShortage): string {
  const meta = COMMODITY_META[s.commodity];
  const building = STRUCTURE_DEFS[s.structure].label;
  const title =
    s.count === 1 ? `${building} is waiting for ${meta.label}` : `${s.count} buildings are waiting for ${meta.label}`;
  const shown = s.count === 1 ? '' : `<div class="insp-k">The advice below is for the ${esc(building)} shown on the map.</div>`;
  return `<div class="supply-problem supply-warn" data-supply-shortage="${s.reason}">
    <div class="supply-problem-head">
      <span class="supply-chip">${SHORTAGE_CHIP[s.reason]}</span>
      <strong>${meta.icon} ${esc(title)}</strong>
      <button type="button" class="mini-btn" data-supply-jump="${s.x},${s.y}" title="Close this window and centre the map on the building">Show on map (${s.x},${s.y})</button>
    </div>
    ${shown}
    <ul class="supply-fixes"><li>${esc(s.fix)}</li></ul>
  </div>`;
}

/** The buildings that get none of the goods they look for, by cause, worst first. */
function waitingHtml(eco: BusinessEcosystemReport): string {
  const shortages = eco.shortages ?? [];
  if (shortages.length === 0) return '';
  const total = eco.waitingBuildingCount ?? 0;
  const unlisted = total - shortages.reduce((sum, s) => sum + s.count, 0);
  const more =
    unlisted > 0
      ? `<p class="city-subhint">${plural(unlisted, 'more building has', 'more buildings have')} other causes, listed as these are sorted out.</p>`
      : '';
  return `<div class="supply-fix-title">Who is waiting for goods? ${plural(total, 'building', 'buildings')}</div>
    <div class="supply-problems">${shortages.map(shortageHtml).join('')}</div>
    ${more}`;
}

function districtHtml(d: DistrictSupplyStatus): string {
  const badge = d.stockout
    ? '<span class="supply-badge supply-bad">Short of stock</span>'
    : d.railOrPortBypassed
      ? '<span class="supply-badge supply-info">Buffered by rail / port / warehouse</span>'
      : '<span class="supply-badge supply-ok">Stocked</span>';
  const cls = d.stockout ? ' supply-bad-card' : d.railOrPortBypassed ? ' supply-info-card' : '';
  const causeLine = d.cause
    ? `<div class="insp-k supply-cause">${CAUSE_ICON[d.cause]} <strong>${esc(CAUSE_SHORT[d.cause])}</strong>${d.fix ? ` - ${esc(d.fix)}` : ''}</div>`
    : '';
  const road = d.bottleneckBlocked ? 'Congested supply street' : 'Supply streets clear';
  return `<div class="regional-card${cls}" data-district-supply="${d.districtId}">
    <div class="supply-district-head"><strong>🏘️ ${esc(d.districtName)}</strong>${badge}</div>
    ${causeLine}
    <div class="insp-k">Deliveries reach it at <strong>${d.supplyAccessPct}%</strong> · shop income <strong>×${d.retailEfficiencyMult.toFixed(2)}</strong> · ${road}</div>
  </div>`;
}

/** What the warehouse bonus counts, and what to do about the warehouses that do not count. */
function warehouseHint(sp: SpatialSupplyChainReport): string {
  const total = sp.warehouseAndDepotCount;
  const joined = (sp as Partial<ConnectedSupplyReport>).connectedHubCount ?? total;
  const stranded = total - joined;
  if (stranded <= 0) return `${plural(total, 'warehouse or depot', 'warehouses and depots')}, ports and canals add stock buffers`;
  const what = `${stranded} of ${total} ${total === 1 ? 'warehouse or depot' : 'warehouses or depots'}`;
  return stranded === 1
    ? `${what} is not connected and gives no bonus: link it by road or rail to a factory, farm or port`
    : `${what} are not connected and give no bonus: link them by road or rail to a factory, farm or port`;
}

/** Plain-English strip: what each stage of the chain is and how well it is connected. */
function pipelineHtml(sp: SpatialSupplyChainReport): string {
  const factories = Math.max(0, sp.processorCount - sp.warehouseAndDepotCount);
  const cell = (label: string, value: string, hint: string) =>
    `<div class="supply-stat"><div class="supply-stat-v">${value}</div><div class="supply-stat-l">${esc(label)}</div><div class="insp-k">${esc(hint)}</div></div>`;
  return `<div class="supply-flow">
    ${cell('Farms, mills, mines, ports', String(sp.extractorCount), 'make raw goods')}
    ${cell('Factories', String(factories), 'turn them into products')}
    ${cell('Factories with raw goods', `${sp.rawToFactoryReachPct}%`, 'linked to a supplier by road, rail or canal')}
    ${cell('Shops with deliveries', `${sp.factoryToRetailReachPct}%`, 'can be reached by delivery trucks')}
    ${cell('Warehouse bonus', `+${sp.logisticsHubBonusPct}%`, warehouseHint(sp))}
    ${cell('Jammed freight streets', String(sp.jammedFreightCorridors), 'slow trucks down')}
  </div>`;
}

/** What a Coal or Oil policy button does, in words: the button's tooltip, and the line shown under the buttons. */
export function reservePolicyText(res: 'coal' | 'oil', p: ResourceTradePolicy): string {
  const coal = res === 'coal';
  if (p === 'export') {
    const share = Math.round((coal ? COAL_SALE_FRACTION : OIL_SALE_FRACTION) * 100);
    const price = coal ? `${COAL_PRICE_GOLD} gold a ton` : `${OIL_PRICE_GOLD} gold a ton (${OIL_REFINED_PRICE_GOLD} with a Refinery)`;
    const held = coal ? 'Stored coal does not feed industry.' : 'Stored oil does not run a Refinery.';
    return `Export: sells ${share}% of your ${res} every tick at ${price}. ${held}`;
  }
  const head =
    p === 'balanced'
      ? `Balanced: keeps ${RESOURCE_RESERVE_FLOOR_TONS} tons and sells 15% of anything above that.`
      : 'Reserve: sells nothing.';
  if (coal) {
    return `${head} With no Coal Mine or coal import, ${RESERVE_COAL_FEED_TONS} ton a tick feeds your mills and factories, and Coal Power Plants make 12% more.`;
  }
  const gas =
    p === 'reserve' ? `, and gas plants get ${Math.round((RESERVE_OIL_VALUE_MULT - 1) * 100)}% more from each ton` : '';
  return `${head} With no Oil Derrick or oil import, ${RESERVE_OIL_FEED_TONS} ton a tick runs your Refineries${gas}.`;
}

function resourcePolicyHtml(civ: Civilization, eco?: BusinessEcosystemReport): string {
  const coalLinked = hasDomesticCoalFeed(civ);
  const fuelLinked = hasRefinedFuelSupply(civ);
  const foodLinked = Boolean(eco?.commodityFlows.some((f) => f.commodity === 'fresh_seafood_game' && f.supplierCount > 0));
  const coalPolicy = civ.coalTradePolicy ?? 'export';
  const oilPolicy = civ.oilTradePolicy ?? 'export';
  const autoImportOn = civ.autoImportFuel !== false;
  const ppFueled = eco?.powerPlantsFueledByFreight ?? 0;
  const gpFueled = eco?.gasPlantsFueledByFreight ?? 0;
  const heavyFueled = eco?.heavyIndustryFueledByFreight ?? 0;
  const autoCost = eco?.fuelAutoImportGoldPerTick ?? civ.fuelAutoImportGoldPerTick ?? 0;
  const autoNote =
    autoCost > 0
      ? `Dry-seam auto-import active: -${autoCost.toFixed(1)}g/t`
      : autoImportOn
        ? 'Dry-seam auto-import ready'
        : 'Dry-seam auto-import paused';
  const policyBtns = (res: 'coal' | 'oil', cur: string) =>
    (['export', 'balanced', 'reserve'] as const)
      .map(
        (p) =>
          `<button type="button" class="${cur === p ? 'primary-btn' : 'mini-btn'}" data-resource-policy="${res}:${p}" title="${esc(reservePolicyText(res, p))}" aria-pressed="${cur === p}">${p === 'export' ? 'Export' : p === 'balanced' ? 'Balanced (40t floor)' : 'Reserve'}</button>`
      )
      .join('');
  return `<div class="insp-k" style="margin-top:6px;">
    Resource Logistics:
    <span class="supply-badge ${coalLinked ? 'supply-ok' : ''}">⛏️ Coal→Steel &amp; Power ${coalLinked ? '+12% MW' : 'Idle'}</span>
    <span class="supply-badge ${fuelLinked ? 'supply-ok' : ''}">⛽ Refined Oil→Air &amp; Freight ${fuelLinked ? '+10–15% Yield' : 'Idle'}</span>
    <span class="supply-badge ${foodLinked ? 'supply-ok' : ''}">🐟 Fish &amp; Game→Markets ${foodLinked ? 'Active' : 'Idle'}</span>
  </div>
  <div class="insp-k" style="margin-top:4px;">
    Freight Fuel Links: Power Plants <strong>${ppFueled}</strong> · Gas Plants <strong>${gpFueled}</strong> · Heavy Industry <strong>${heavyFueled}</strong> · ${esc(autoNote)}
    <button type="button" class="${autoImportOn ? 'primary-btn' : 'mini-btn'}" data-auto-import-fuel="${autoImportOn ? '0' : '1'}" aria-pressed="${autoImportOn}" style="margin-left:6px;">${autoImportOn ? 'Auto-Import: On' : 'Auto-Import: Off'}</button>
  </div>
  <div class="hud-toolbar" style="flex-wrap:wrap;gap:6px;margin-top:6px;">
    <span class="insp-k">⛏️ Coal:</span>${policyBtns('coal', coalPolicy)}
    <span class="insp-k" style="margin-left:8px;">⛽ Oil:</span>${policyBtns('oil', oilPolicy)}
  </div>
  <div class="insp-k">⛏️ <span data-policy-text="coal">${esc(reservePolicyText('coal', coalPolicy))}</span></div>
  <div class="insp-k">⛽ <span data-policy-text="oil">${esc(reservePolicyText('oil', oilPolicy))}</span></div>`;
}

function ecosystemHtml(eco: BusinessEcosystemReport, civ?: Civilization): string {
  const activeFlows = eco.commodityFlows.filter((f) => f.supplierCount > 0 || f.buyerCount > 0);
  const flowCells =
    activeFlows.length > 0
      ? activeFlows
          .map((f) => {
            const meta = COMMODITY_META[f.commodity];
            const status = f.b2bSynergyActive
              ? `✅ ${f.linkedBuyers}/${f.buyerCount} linked`
              : f.supplierCount > 0
                ? `${f.supplierCount} maker(s)`
                : `needs ${meta.shortLabel} maker`;
            return `<div class="supply-cell"><span class="supply-cell-n">${meta.icon} ${esc(meta.shortLabel)}</span> <strong>${f.supplierCount} → ${f.buyerCount}</strong> <span class="supply-cell-d">${esc(status)}</span></div>`;
          })
          .join('')
      : '<p class="city-subhint">Build specialized processors (Food Plant, Brewery, Furniture Mill, Textile Plant, Electronics Plant, Steel Mill, Auto Plant, Pharma Lab, Semiconductor Fab) &amp; shops (Bistro, Grocer, Taproom, Boutique, Department Store) to activate commodity trade links.</p>';
  const resourceStrip = civ ? resourcePolicyHtml(civ, eco) : '';
  const relayed = eco.hubRelayedCount ?? 0;
  const logisticsNote = relayed > 0 ? ` · Delivered through warehouses <strong>${relayed}</strong>` : '';
  const goodsNote = eco.b2bGoodsBonus !== undefined ? ` (+${eco.b2bGoodsBonus} goods)` : '';
  return `<div class="slider-header" style="margin-top:10px;">
      <h4>🏪 Business Ecosystem &amp; Specialty Commodities</h4>
      <span class="insp-k">Diversity <strong>${eco.diversityScore}/100</strong> · Variety <strong>×${eco.commodityVarietyMult.toFixed(2)}</strong> · B2B Linked <strong>${eco.b2bMatchedProcessors}/${eco.b2bProcessorCount}</strong> ${goodsNote} · Anchor Halos <strong>${eco.anchorStoreHalos}</strong> · Hospitality Footfall <strong>+${eco.hospitalityFootfallBonusPct}%</strong>${logisticsNote}</span>
    </div>
    ${waitingHtml(eco)}
    ${resourceStrip}
    <div class="supply-grid">${flowCells}</div>`;
}

/** Where each industry's orders come from, in the player's words. */
const ORDER_SOURCE: Record<SupplyChainId, string> = {
  food: 'farms, food plants and breweries',
  timber: 'lumber camps and furniture mills',
  steel_auto: 'steel mills and auto plants',
  clean_tech: 'electronics plants and semiconductor fabs',
};

/** A tick is 1.35 s at normal speed. */
const ORDER_MINUTES = Math.round((EXPORT_CONTRACT_TICKS * 1.35) / 60);

/** One export order: what it ships, where from, and what it costs to miss, all before it is accepted. */
function contractCardHtml(civ: Civilization, c: ExportContract): string {
  const desk = civ.businessEcosystem?.exportDesk;
  const portOpen = hasExportPort(civ);
  const meta = COMMODITY_META[c.commodity];
  const pct = c.targetUnits > 0 ? Math.min(100, Math.round((c.deliveredUnits / c.targetUnits) * 100)) : 0;
  const penalty = exportPenalty(c);
  const portEra = STRUCTURE_DEFS.cargo_quay.minEra;
  const needsPort = !portOpen
    ? `Needs a working port: ${civ.era < portEra ? `reach ${ERA_DEFS[portEra].name}, then build` : 'build'} a ${STRUCTURE_DEFS.cargo_quay.label} or ${STRUCTURE_DEFS.cargo_seaport.label} on the shore, and keep it clear of blockades.`
    : '';

  const lines: string[] = [];
  let action: string;
  if (c.status === 'completed') {
    action = `<span class="supply-badge supply-ok">Completed +${c.rewardGold}🪙</span>`;
  } else {
    if (c.chain === 'coal' || c.chain === 'oil') {
      const held = Math.floor(civ[c.chain] ?? 0);
      lines.push(
        `Your port loads it from your ${c.chain} stockpile, up to ${STOCKPILE_SHIP_TONS} tons a tick (you hold ${held}). Tons shipped are not returned.`
      );
    } else {
      lines.push(`Your port ships it, up to 2 a tick, from your ${ORDER_SOURCE[c.chain]}.`);
      if (portOpen && !((desk?.output[c.chain] ?? 0) > 0)) {
        lines.push(`Your city makes none of these right now: build ${ORDER_SOURCE[c.chain]} first.`);
      }
    }
    if (c.status === 'active') {
      const left = Math.max(0, (c.deadlineTick ?? 0) - (desk?.tick ?? c.startedTick ?? 0));
      lines.push(`${left} ticks left. ${penalty > 0 ? `Miss it and you pay ${penalty} gold.` : 'Missing it costs nothing.'}`);
      action = `<button type="button" class="mini-btn" data-cancel-contract="${esc(c.id)}">Cancel${penalty > 0 ? ` (pay ${penalty} gold)` : ''}</button>`;
    } else {
      const risk = penalty > 0 ? `Miss it or cancel and you pay ${penalty} gold.` : 'Missing it costs nothing.';
      lines.push(`${EXPORT_CONTRACT_TICKS} ticks to fill it (about ${ORDER_MINUTES} minutes at normal speed). ${risk}`);
      const off = portOpen ? '' : ` disabled title="${esc(needsPort)}"`;
      action = `<button type="button" class="mini-btn" data-accept-contract="${esc(c.id)}"${off}>Accept (+${c.rewardGold}🪙)</button>`;
    }
    if (needsPort) lines.push(c.status === 'active' ? `Nothing is being shipped. ${needsPort}` : needsPort);
  }

  return `<div class="regional-card${c.status === 'active' ? ' supply-info-card' : ''}" data-contract-id="${esc(c.id)}">
        <div class="supply-district-head"><strong>${meta.icon} ${esc(c.title)}</strong>${action}</div>
        <div class="insp-k">Deliver ${c.deliveredUnits}/${c.targetUnits} ${esc(meta.shortLabel)} (${pct}%) · Reward <strong>+${c.rewardGold}🪙</strong></div>
        ${lines.map((l) => `<div class="insp-k">${esc(l)}</div>`).join('')}
      </div>`;
}

function contractsAndImportsHtml(civ: Civilization): string {
  const portImports = civ.portImports ?? defaultPortImports();
  const exportContracts = civ.exportContracts ?? [];
  const supplyProfits = civ.supplyProfits ?? defaultProfitLedger();
  const channels: PortImportChannel[] = ['grain', 'timber', 'ore', 'silicon', 'coal', 'oil'];
  const importBtns = channels
    .map((ch) => {
      const m = PORT_IMPORT_CHANNEL_META[ch];
      const on = Boolean(portImports[ch]);
      return `<button type="button" class="mini-btn" data-port-import="${ch}" aria-pressed="${on}" title="Import ${esc(m.label)} through each active Seaport / Cargo Quay (+14 goods/hub, −${m.tariffPerTick}🪙/t tariff)">${m.icon} ${esc(m.label)} ${on ? 'ON' : 'OFF'}</button>`;
    })
    .join('');

  const profitChips = SUPPLY_CHAIN_ORDER.map((id) => {
    const def = SUPPLY_CHAINS[id];
    const amt = supplyProfits[id] ?? 0;
    return `<div class="supply-cell"><span class="supply-cell-n">${def.icon} ${esc(def.label)}</span> <strong>+${amt.toFixed(1)}🪙</strong></div>`;
  }).join('');

  const contractCards = exportContracts.map((c) => contractCardHtml(civ, c)).join('');

  return `<div class="slider-header" style="margin-top:12px;">
      <h4>🚛 Specialized Industry Profits, Port Imports &amp; Export Contracts</h4>
      <span class="insp-k">Deliveries <strong>${supplyProfits.totalDeliveredCount}</strong> · Exports <strong>+${supplyProfits.exportEarnings.toFixed(1)}🪙</strong> · Tariffs <strong>−${supplyProfits.importSpend.toFixed(1)}🪙</strong></span>
    </div>
    <div class="supply-grid">${profitChips}</div>
    <div class="slider-header" style="margin-top:8px;"><span>⚓ Seaport Raw Imports</span><span class="insp-k">Adds +14 goods/channel per active Seaport or Cargo Quay and feeds B2B factories</span></div>
    <div class="hud-toolbar" style="flex-wrap:wrap;gap:6px;margin:6px 0;">${importBtns}</div>
    <div class="regional-grid">${contractCards}</div>`;
}

function modularChainsHtml(civ: Civilization): string {
  const report = civ.industryChains;
  if (!report) return '';
  const cards = INDUSTRY_CHAIN_ORDER.map((key) => {
    const ch = report.chains[key];
    const spec = INDUSTRY_CHAIN_SPECS[key];
    const megaLabel = STRUCTURE_DEFS[spec.megaFactory].label;
    const tierBadge = `Cluster Tier ${ch.clusterTier}/3`;
    const megaState =
      ch.megaFactoryCount > 0
        ? `✅ ${esc(megaLabel)} (${ch.linkedMegaInputs}/${ch.requiredMegaInputs} inputs)`
        : `⬜ ${esc(megaLabel)} (Unique 3×3)`;
    const note = ch.bottleneckNote
      ? `<p class="city-subhint" style="margin:6px 0 0;">${esc(ch.bottleneckNote)}</p>`
      : `<p class="city-subhint" style="margin:6px 0 0;">Chain fully linked — earning peak export margins.</p>`;
    return `<div class="supply-cell" style="display:block;text-align:left;padding:8px 10px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
          <strong>${esc(ch.label)}</strong>
          <span class="insp-k">${esc(tierBadge)}</span>
        </div>
        <div class="insp-k" style="margin-top:4px;">
          Extractors: <strong>${ch.extractors}</strong> → Processors: <strong>${ch.processors}</strong> → Storage: <strong>${ch.storageBuffers}</strong>
        </div>
        <div class="insp-k" style="margin-top:3px;">${megaState}</div>
        <div class="insp-k" style="margin-top:3px;">
          Local: <strong>+${ch.localSalesGoldPerTick.toFixed(1)}🪙/t</strong> · Export Margin: <strong>+${ch.exportMarginGoldPerTick.toFixed(1)}🪙/t</strong>
        </div>
        ${note}
      </div>`;
  }).join('');
  return `<div class="slider-header" style="margin-top:12px;">
      <h4>🏭 Modular Industry Chains &amp; Unique Mega-Factories</h4>
      <span class="insp-k">Local <strong>+${report.totalLocalSalesGoldPerTick.toFixed(1)}🪙/t</strong> · Export Margins <strong>+${report.totalExportMarginGoldPerTick.toFixed(1)}🪙/t</strong></span>
    </div>
    <div class="regional-grid" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px;">${cards}</div>`;
}

export function renderSupplyChain(sp: SpatialSupplyChainReport, eco?: BusinessEcosystemReport, civ?: Civilization): string {
  const problems = sp.problems ?? [];
  const ok = sp.stockoutBuildingCount === 0 && problems.length === 0;
  const headCls = ok ? 'supply-headline supply-headline-ok' : 'supply-headline supply-headline-bad';
  const problemBlock =
    problems.length > 0
      ? `<div class="supply-problems">${problems.map(problemHtml).join('')}</div>`
      : sp.stockoutBuildingCount > 0
        ? '<p class="city-subhint">Connect the shops to a street that reaches a farm or factory, or build a Supply Warehouse nearby.</p>'
        : '';
  const districts =
    sp.districtStatuses.length > 0
      ? `<div class="regional-grid supply-districts">${sp.districtStatuses.map(districtHtml).join('')}</div>`
      : '<p class="city-subhint">Paint Named Districts (🗺️ District+) to see supply status for each neighborhood.</p>';
  const ecoBlock = eco ? ecosystemHtml(eco, civ) : civ ? resourcePolicyHtml(civ) : '';
  const modularBlock = civ ? modularChainsHtml(civ) : '';
  const contractsBlock = civ ? contractsAndImportsHtml(civ) : '';
  return `<div class="slider-header">
      <h3>📦 Spatial Supply Chain: are my shops stocked?</h3>
      <span class="insp-k">Supply score <strong>×${sp.spatialSupplyMult.toFixed(2)}</strong></span>
    </div>
    <p class="${headCls}">${ok ? '✅' : '⚠️'} ${esc(supplyHeadline(sp))}</p>
    ${problemBlock}
    ${pipelineHtml(sp)}
    ${modularBlock}
    ${ecoBlock}
    ${contractsBlock}
    ${districts}`;
}
