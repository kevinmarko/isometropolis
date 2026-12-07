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
  DistrictSupplyStatus,
  SpatialSupplyChainReport,
  SupplyProblem,
  SupplyProblemCause,
} from '../types.ts';
import { COMMODITY_META } from '../sim/businessEcosystem.ts';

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
    ${cell('Warehouse bonus', `+${sp.logisticsHubBonusPct}%`, `${plural(sp.warehouseAndDepotCount, 'warehouse or depot', 'warehouses and depots')}, ports and canals add stock buffers`)}
    ${cell('Jammed freight streets', String(sp.jammedFreightCorridors), 'slow trucks down')}
  </div>`;
}

function ecosystemHtml(eco: BusinessEcosystemReport): string {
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
      : '<p class="city-subhint">Build specialized processors (Food Plant, Brewery, Furniture Mill, Textile Mill, Tech Plant) &amp; shops (Bistro, Grocer, Taproom, Boutique, Department Store) to activate commodity trade links.</p>';
  return `<div class="slider-header" style="margin-top:10px;">
      <h4>🏪 Business Ecosystem &amp; Specialty Commodities</h4>
      <span class="insp-k">Diversity <strong>${eco.diversityScore}/100</strong> · Variety <strong>×${eco.commodityVarietyMult.toFixed(2)}</strong> · B2B Linked <strong>${eco.b2bMatchedProcessors}/${eco.b2bProcessorCount}</strong> · Anchor Halos <strong>${eco.anchorStoreHalos}</strong> · Hospitality Footfall <strong>+${eco.hospitalityFootfallBonusPct}%</strong></span>
    </div>
    <div class="supply-grid">${flowCells}</div>`;
}

export function renderSupplyChain(sp: SpatialSupplyChainReport, eco?: BusinessEcosystemReport): string {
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
  const ecoBlock = eco ? ecosystemHtml(eco) : '';
  return `<div class="slider-header">
      <h3>📦 Spatial Supply Chain: are my shops stocked?</h3>
      <span class="insp-k">Supply score <strong>×${sp.spatialSupplyMult.toFixed(2)}</strong></span>
    </div>
    <p class="${headCls}">${ok ? '✅' : '⚠️'} ${esc(supplyHeadline(sp))}</p>
    ${problemBlock}
    ${pipelineHtml(sp)}
    ${ecoBlock}
    ${districts}`;
}
