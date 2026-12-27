/**
 * Pure, DOM-free HTML renderer for the Resources & Deposits Ledger in City Hall (Economy tab).
 * Uses navy-and-gold variables only (no sky-blue accents).
 */
import type { DepositSiteEntry, ResourceDepositsLedger } from '../sim/resourceLedger.ts';

function escHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function statusBadge(status: DepositSiteEntry['status']): string {
  switch (status) {
    case 'exhausted':
      return '<span class="resource-ledger-badge is-exhausted">Exhausted</span>';
    case 'poor_habitat':
      return '<span class="resource-ledger-badge is-warn">Low Habitat</span>';
    case 'recovering':
      return '<span class="resource-ledger-badge is-warn">Recovering</span>';
    case 'active':
      return '<span class="resource-ledger-badge is-active">Active</span>';
    case 'building':
      return '<span class="resource-ledger-badge is-muted">Building</span>';
    case 'unclaimed':
      return '<span class="resource-ledger-badge is-unclaimed">Unclaimed</span>';
  }
}

function renderSiteRow(site: DepositSiteEntry): string {
  return `<div class="resource-ledger-site-row" data-status="${site.status}">
    <div class="resource-ledger-site-copy">
      <div class="resource-ledger-site-title">${statusBadge(site.status)} <strong>${escHtml(site.label)}</strong></div>
      <div class="resource-ledger-site-detail">${escHtml(site.detail)}</div>
    </div>
    <button
      type="button"
      class="mini-btn resource-jump-btn"
      data-resource-jump-x="${site.x}"
      data-resource-jump-y="${site.y}"
      data-resource-jump-label="${escHtml(site.label)}"
      title="Jump camera to ${escHtml(site.label)}"
    >Jump</button>
  </div>`;
}

function renderGroup(
  title: string,
  meta: string,
  stats: string[],
  sites: DepositSiteEntry[],
  emptyText: string
): string {
  const rows = sites.length > 0 ? sites.map(renderSiteRow).join('') : `<p class="city-subhint">${escHtml(emptyText)}</p>`;
  return `<div class="resource-ledger-card">
    <div class="resource-ledger-card-head">
      <span class="resource-ledger-title">${escHtml(title)}</span>
      <span class="resource-ledger-meta">${escHtml(meta)}</span>
    </div>
    <div class="resource-ledger-stats">${stats.map((s) => `<span>${escHtml(s)}</span>`).join('')}</div>
    <div class="resource-ledger-sites">${rows}</div>
  </div>`;
}

export function renderResourceDepositsLedgerHtml(ledger: ResourceDepositsLedger): string {
  const cards: string[] = [];

  if (ledger.coal.visible) {
    const c = ledger.coal;
    const coalStats = [
      `Stock ${Math.floor(c.stock)} t`,
      `Yield +${c.yieldPerTick.toFixed(1)} t/t`,
      `Sales +${c.salesGoldPerTick.toFixed(1)}g/t`,
      `${Math.round(c.totalRemainingTons)} t left`,
      `Freight: ${c.b2bLinkedConsumers ?? 0} linked`,
    ];
    if ((c.freightDisconnectedSites ?? 0) > 0) {
      coalStats.push(`⚠️ ${c.freightDisconnectedSites} unlinked mine(s)`);
    }
    if ((c.autoImportTonsPerTick ?? 0) > 0) {
      coalStats.push(
        `Auto-import ${c.autoImportTonsPerTick!.toFixed(1)} t/t (-${(c.autoImportCostPerTick ?? 0).toFixed(1)}g/t)`
      );
    }
    if (c.exportContractActive) coalStats.push('Export contract active');
    cards.push(
      renderGroup(
        'Coal Seams',
        `${c.activeMines} active · ${c.exhaustedMines} exhausted · ${c.unclaimedSeams} unclaimed`,
        coalStats,
        c.sites,
        'No Coal Mines or nearby unclaimed seams yet. Open the Resources map layer (key 3) to scout seams.'
      )
    );
  }

  if (ledger.oil.visible) {
    const o = ledger.oil;
    const oilStats = [
      `Stock ${Math.floor(o.stock)} t`,
      `Pump +${o.yieldPerTick.toFixed(1)} t/t`,
      `Sales +${o.salesGoldPerTick.toFixed(1)}g/t (${o.refined ? 'Refined' : 'Crude'})`,
      `${Math.round(o.totalRemainingTons)} t left`,
      `Freight: ${o.b2bLinkedConsumers ?? 0} linked`,
    ];
    if ((o.freightDisconnectedSites ?? 0) > 0) {
      oilStats.push(`⚠️ ${o.freightDisconnectedSites} unlinked derrick(s)`);
    }
    if ((o.autoImportTonsPerTick ?? 0) > 0) {
      oilStats.push(
        `Auto-import ${o.autoImportTonsPerTick!.toFixed(1)} t/t (-${(o.autoImportCostPerTick ?? 0).toFixed(1)}g/t)`
      );
    }
    if (o.exportContractActive) oilStats.push('Export contract active');
    cards.push(
      renderGroup(
        'Oil Fields',
        `${o.activeDerricks} active · ${o.exhaustedDerricks} exhausted · ${o.unclaimedFields} unclaimed`,
        oilStats,
        o.sites,
        'No Oil Derricks or nearby unclaimed fields yet. Open the Resources map layer (key 3) to scout oil.'
      )
    );
  }

  const f = ledger.fish;
  cards.push(
    renderGroup(
      'Fish Shoals',
      `${f.activeShoals} active · ${f.recoveringShoals} recovering · ${f.activeHubs} hubs`,
      [
        `Yield +${f.fishingPerTick.toFixed(1)} food/t`,
        `Season ×${f.seasonalMult.toFixed(2)}`,
        f.hubsWithoutShoals > 0 ? `${f.hubsWithoutShoals} hub(s) out of reach` : 'All hubs near shoals',
      ],
      f.sites,
      'No coastal fish shoals spotted near your harbors yet.'
    )
  );

  const g = ledger.game;
  cards.push(
    renderGroup(
      'Hunting Grounds',
      `${g.activeLodges} good · ${g.poorHabitatLodges} low habitat`,
      [`Yield +${g.huntingPerTick.toFixed(1)} food/t`, `Season ×${g.seasonalMult.toFixed(2)}`],
      g.sites,
      'No Hunting Lodges built yet. Place one near woods or meadow for steady game food.'
    )
  );

  const alert =
    ledger.totalExhaustedCount > 0
      ? `<p class="resource-ledger-alert">⚠️ ${ledger.totalExhaustedCount} exhausted mine${ledger.totalExhaustedCount === 1 ? '' : 's'}/derrick${ledger.totalExhaustedCount === 1 ? '' : 's'} — jump to dry sites below to demolish or relocate.</p>`
      : '';

  return `<p class="util-season-note resource-ledger-season">${escHtml(ledger.seasonalHarvestNote)}</p>${alert}<div class="resource-ledger-grid">${cards.join('')}</div>`;
}
