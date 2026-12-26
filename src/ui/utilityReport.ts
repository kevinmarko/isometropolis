/**
 * Utilities report (utilities overhaul, docs/features/utilities-overhaul.md, workstream D): four tabs (Power, Water,
 * Sewage, Trash), each with a supply-versus-demand meter, a few key figures and a table of the sources that make it.
 *
 * Everything is read from `civ.utilityLedger` (types.ts `UtilityLedger`); any field may be missing or zero (a new
 * game, an old save, a sim module that has not filled its part yet), so every read goes through `n()` / `arr()`.
 *
 * Split so it can be tested without a DOM: `renderUtilityPanelHtml` is a pure string builder, `utilityTabState`
 * and `utilityTabKeyTarget` are the tab logic, and `UtilityReportView` is the thin DOM layer (the static tablist and
 * tabpanels live in index.html, rendered in their initial state so nothing flashes before script runs).
 *
 * Markup follows the modern-web-guidance guides: tabs (role tablist / tab / tabpanel, aria-selected, `hidden` on the
 * panels that are not selected, selection follows focus, the selected tab is the one that takes focus), responsive-table
 * (real table headers, a focusable named scroll region, a stacked card layout in a container query) and progress
 * (native <progress> with an accessible name; the status is also written in words, never colour alone).
 */
import type { Season, StructureType, Tile, UtilityLedger, UtilitySourceLine } from '../types.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { formatSeasonalUtilityNote } from '../sim/seasons.ts';
import { disposalCapacityPerTick } from '../sim/utilities/waste.ts';

export type UtilityTab = 'power' | 'water' | 'sewage' | 'trash';
export const UTILITY_TABS: readonly UtilityTab[] = ['power', 'water', 'sewage', 'trash'];

export const UTILITY_TAB_LABEL: Record<UtilityTab, string> = {
  power: 'Power',
  water: 'Water',
  sewage: 'Sewage',
  trash: 'Trash',
};

const TAB_ICON: Record<UtilityTab, string> = { power: '⚡', water: '💧', sewage: '🚽', trash: '🗑️' };

const UNIT: Record<UtilityTab, { supply: string; output: string; demand: string }> = {
  power: { supply: 'MW', output: 'MW', demand: 'MW' },
  water: { supply: 'residents', output: 'residents', demand: 'residents' },
  sewage: { supply: 'residents', output: 'residents', demand: 'residents' },
  trash: { supply: 't/tick', output: 't/tick', demand: 't/tick' },
};

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A finite non-negative number, else 0. */
function n(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
}
function arr<T>(v: T[] | undefined | null): T[] {
  return Array.isArray(v) ? v : [];
}
const fmt = (v: number): string => Math.round(v).toLocaleString('en-US');
const fmt1 = (v: number): string => (Math.round(v * 10) / 10).toLocaleString('en-US', { maximumFractionDigits: 1 });

export function structureLabel(st: StructureType): string {
  return STRUCTURE_DEFS[st]?.label ?? String(st).replace(/_/g, ' ');
}

/* ------------------------------------------------------------------------------------------ */
/* Tab logic                                                                                   */
/* ------------------------------------------------------------------------------------------ */
export interface UtilityTabAttrs {
  selected: boolean;
  /** Roving tabindex: only the selected tab is in the Tab order. */
  tabindex: 0 | -1;
  /** The panel's `hidden` attribute (true = hidden). */
  panelHidden: boolean;
}

export function utilityTabState(active: UtilityTab): Record<UtilityTab, UtilityTabAttrs> {
  const out = {} as Record<UtilityTab, UtilityTabAttrs>;
  for (const t of UTILITY_TABS) out[t] = { selected: t === active, tabindex: t === active ? 0 : -1, panelHidden: t !== active };
  return out;
}

/** The tab a key moves to (Left/Right wrap, Home/End jump), or null for any other key. Selection follows focus. */
export function utilityTabKeyTarget(key: string, current: UtilityTab): UtilityTab | null {
  const i = UTILITY_TABS.indexOf(current);
  if (i < 0) return null;
  const last = UTILITY_TABS.length - 1;
  switch (key) {
    case 'ArrowRight':
      return UTILITY_TABS[i === last ? 0 : i + 1];
    case 'ArrowLeft':
      return UTILITY_TABS[i === 0 ? last : i - 1];
    case 'Home':
      return UTILITY_TABS[0];
    case 'End':
      return UTILITY_TABS[last];
    default:
      return null;
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Panel content                                                                               */
/* ------------------------------------------------------------------------------------------ */
export type CoverageLevel = 'none' | 'ok' | 'tight' | 'short';

export interface Coverage {
  level: CoverageLevel;
  /** Supply as a share of demand, 0-100 (capped), or 100 when there is no demand. */
  pct: number;
  label: string;
  icon: string;
}

export function coverageOf(supply: number, demand: number): Coverage {
  const s = n(supply), d = n(demand);
  if (d <= 0) return { level: 'none', pct: 100, label: 'No demand yet', icon: '➖' };
  const ratio = s / d;
  const pct = Math.max(0, Math.min(100, Math.round(ratio * 100)));
  if (ratio >= 1) return { level: 'ok', pct: 100, label: s > d * 1.5 ? 'Large surplus' : 'Covered', icon: '✅' };
  if (ratio >= 0.9) return { level: 'tight', pct, label: 'Tight', icon: '⚠️' };
  return { level: 'short', pct, label: 'Short', icon: '🛑' };
}

function sourcesOf(ledger: UtilityLedger | undefined, tab: UtilityTab): UtilitySourceLine[] {
  const sec = ledger?.[tab === 'trash' ? 'waste' : tab];
  return arr(sec?.sources).filter((l) => l && typeof l.structure === 'string');
}

/** The meter's two numbers for a tab. */
export function tabSupplyDemand(ledger: UtilityLedger | undefined, tab: UtilityTab): { supply: number; demand: number } {
  switch (tab) {
    case 'power':
      return { supply: n(ledger?.power?.supplyMw), demand: n(ledger?.power?.demandMw) };
    case 'water':
      return { supply: n(ledger?.water?.supplyResidents), demand: n(ledger?.water?.demandResidents) };
    case 'sewage':
      return { supply: n(ledger?.sewage?.capacityResidents), demand: n(ledger?.sewage?.demandResidents) };
    case 'trash':
      return { supply: n(ledger?.waste?.disposalCapPerTick), demand: n(ledger?.waste?.generatedPerTick) };
  }
}

function summaryHtml(tab: UtilityTab, ledger: UtilityLedger | undefined): string {
  const { supply, demand } = tabSupplyDemand(ledger, tab);
  const u = UNIT[tab];
  const cov = coverageOf(supply, demand);
  const name = `${UTILITY_TAB_LABEL[tab]} ${tab === 'trash' ? 'disposal' : tab === 'sewage' ? 'treatment' : 'supply'}`;
  const figs: string[] = [];
  const stat = (k: string, v: string): void => {
    figs.push(`<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`);
  };
  const dec = tab === 'power' || tab === 'trash' ? fmt1 : fmt;
  stat(tab === 'trash' ? 'Disposal capacity' : tab === 'sewage' ? 'Treatment capacity' : 'Supply', `${dec(supply)} ${u.supply}`);
  stat(tab === 'trash' ? 'Trash made' : 'Demand', `${dec(demand)} ${u.demand}`);
  if (tab === 'power') stat('Fuel cost', `${fmt1(n(ledger?.power?.fuelGoldPerTick))} gold/tick`);
  if (tab === 'water') {
    stat('Water towers', fmt(n(ledger?.water?.towerCount)));
    stat('Contaminated pumps', fmt(n(ledger?.water?.contaminatedPumps)));
  }
  if (tab === 'sewage') stat('Untreated', `${fmt(Math.min(100, n(ledger?.sewage?.untreatedPct)))}%`);
  if (tab === 'trash') stat('Backlog on the map', `${fmt(n(ledger?.waste?.backlog))} t`);
  const pctText = demand > 0 ? `${Math.round((supply / demand) * 100)}% of demand` : 'nothing to serve';
  return `<div class="util-summary util-${cov.level}">
  <p class="util-status"><span aria-hidden="true">${cov.icon}</span> <strong>${esc(cov.label)}</strong> <span class="util-pct">${esc(pctText)}</span></p>
  <progress class="sys-progress util-meter" max="100" value="${cov.pct}" aria-label="${esc(name)}: ${esc(cov.label)}, ${esc(pctText)}"></progress>
  <dl class="util-stats">${figs.join('')}</dl>
</div>`;
}

function sourcesTableHtml(tab: UtilityTab, lines: UtilitySourceLine[]): string {
  const u = UNIT[tab];
  const capId = `util-cap-${tab}`;
  const rows = lines
    .map((l) => {
      const out = n(l.output);
      return `<tr><th scope="row">${esc(structureLabel(l.structure))}</th><td>${fmt(n(l.count))}</td><td>${fmt1(out)} ${u.output}</td></tr>`;
    })
    .join('');
  const body = rows || `<tr><td colspan="3" class="util-empty">None built yet.</td></tr>`;
  return `<div class="util-table-wrap" role="region" tabindex="0" aria-labelledby="${capId}">
  <table class="util-table">
    <caption id="${capId}">${esc(UTILITY_TAB_LABEL[tab])} sources</caption>
    <thead><tr><th scope="col">Structure</th><th scope="col">Count</th><th scope="col">Output</th></tr></thead>
    <tbody>${body}</tbody>
  </table>
</div>`;
}

function landfillsHtml(ledger: UtilityLedger | undefined): string {
  const lf = arr(ledger?.waste?.landfills).filter((l) => l && typeof l === 'object');
  const capId = 'util-cap-landfills';
  const rows = lf
    .map((l) => {
      const pct = Math.min(100, Math.round(n(l.fillPct)));
      const word = pct >= 90 ? 'Almost full' : pct >= 60 ? 'Filling' : 'Room left';
      // modals.ts closes the report and flies to the tile on the button
      const jump = Number.isFinite(l.x) && Number.isFinite(l.y)
        ? `<button type="button" class="mini-btn" data-landfill-x="${l.x}" data-landfill-y="${l.y}" aria-label="Jump to the landfill at ${fmt(l.x)}, ${fmt(l.y)}">Jump</button>`
        : '';
      return `<tr><th scope="row">Landfill at ${fmt(n(l.x))}, ${fmt(n(l.y))}</th><td><progress class="sys-progress util-fill" max="100" value="${pct}" aria-label="Landfill at ${fmt(n(l.x))}, ${fmt(n(l.y))} is ${pct}% full"></progress></td><td>${pct}% · ${word}</td><td>${jump}</td></tr>`;
    })
    .join('');
  const body = rows || `<tr><td colspan="4" class="util-empty">No landfills.</td></tr>`;
  return `<div class="util-table-wrap" role="region" tabindex="0" aria-labelledby="${capId}">
  <table class="util-table util-table-landfill">
    <caption id="${capId}">Landfills</caption>
    <thead><tr><th scope="col">Site</th><th scope="col">Fill</th><th scope="col">Status</th><th scope="col">Find it</th></tr></thead>
    <tbody>${body}</tbody>
  </table>
</div>`;
}

/** The inner HTML of one tab's panel. `ledger` may be undefined (no tick has run yet). */
export function renderUtilityPanelHtml(tab: UtilityTab, ledger: UtilityLedger | undefined, season?: Season): string {
  const note = ledger ? '' : `<p class="util-note" role="status">No utility figures yet. They appear after the first tick.</p>`;
  const seasonNote =
    season && (tab === 'power' || tab === 'water')
      ? `<p class="util-season-note">${esc(formatSeasonalUtilityNote(season, tab))}</p>`
      : '';
  const tail = tab === 'trash' ? landfillsHtml(ledger) : '';
  return `${note}${summaryHtml(tab, ledger)}${seasonNote}${sourcesTableHtml(tab, sourcesOf(ledger, tab))}${tail}`;
}

/* ------------------------------------------------------------------------------------------ */
/* Inspector                                                                                   */
/* ------------------------------------------------------------------------------------------ */
/**
 * One extra inspector row for a selected utility building: a landfill's fill, a pump's intake contamination.
 * `tileAt` reads a map tile (for the water next to a pump). Returns null for any other structure.
 */
export function utilityInspectorInfo(tile: Tile, tileAt: (x: number, y: number) => Tile | undefined): { label: string; value: string } | null {
  if (tile.structure === 'landfill') {
    const o = tile.multiTileOrigin;
    const base = (o ? tileAt(o.x, o.y) : undefined) ?? tile;
    const pct = Math.min(100, Math.round(n(base.landfillFill)));
    const word = pct >= 100 ? 'full, takes no more trash' : pct >= 90 ? 'almost full, build another soon' : pct >= 60 ? 'filling up' : 'room left';
    return { label: 'Landfill', value: `${pct}% full (${word})` };
  }
  if (tile.structure === 'recycling_center') {
    const o = tile.multiTileOrigin;
    const base = (o ? tileAt(o.x, o.y) : undefined) ?? tile;
    return { label: 'Recycling', value: `${fmt(disposalCapacityPerTick(base))} t/tick · -30% local trash` };
  }
  if (tile.structure === 'compost_yard') {
    const o = tile.multiTileOrigin;
    const base = (o ? tileAt(o.x, o.y) : undefined) ?? tile;
    return { label: 'Compost', value: `${fmt(disposalCapacityPerTick(base))} t/tick · +Fertility` };
  }
  if (tile.structure === 'incinerator') {
    const o = tile.multiTileOrigin;
    const base = (o ? tileAt(o.x, o.y) : undefined) ?? tile;
    return { label: 'Waste-to-Energy', value: `${fmt(disposalCapacityPerTick(base))} t/tick · mines landfills` };
  }
  if (tile.structure === 'plasma_gasifier') {
    const o = tile.multiTileOrigin;
    const base = (o ? tileAt(o.x, o.y) : undefined) ?? tile;
    return { label: 'Plasma WTE', value: `${fmt(disposalCapacityPerTick(base))} t/tick · mines landfills` };
  }
  if (tile.structure === 'water_pump') {
    let worst = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) worst = Math.max(worst, n(tileAt(tile.x + dx, tile.y + dy)?.waterContam));
    const pct = Math.min(100, Math.round(worst));
    const word = pct >= 60 ? 'badly fouled, output cut' : pct >= 20 ? 'polluted, output reduced' : pct > 0 ? 'slightly polluted' : 'clean';
    return { label: 'Intake', value: `${pct}% contaminated (${word})` };
  }
  return null;
}

/* ------------------------------------------------------------------------------------------ */
/* DOM layer                                                                                   */
/* ------------------------------------------------------------------------------------------ */
/** Wires the static tablist / tabpanels in index.html: click and arrow keys switch tabs, `update` refreshes panels. */
export class UtilityReportView {
  private active: UtilityTab = 'power';
  private readonly tabs = new Map<UtilityTab, HTMLElement>();
  private readonly panels = new Map<UtilityTab, HTMLElement>();

  constructor(root: ParentNode) {
    for (const t of UTILITY_TABS) {
      const tab = root.querySelector<HTMLElement>(`#util-tab-${t}`);
      const panel = root.querySelector<HTMLElement>(`#util-panel-${t}`);
      if (tab && panel) {
        this.tabs.set(t, tab);
        this.panels.set(t, panel);
        tab.addEventListener('click', () => this.select(t, false));
        tab.addEventListener('keydown', (e) => {
          const to = utilityTabKeyTarget((e as KeyboardEvent).key, t);
          if (!to) return;
          e.preventDefault();
          this.select(to, true);
        });
      }
    }
    // find-in-page reveals a hidden panel (hidden="until-found"); keep the tabs in step with it
    for (const [t, panel] of this.panels) panel.addEventListener('beforematch', () => this.select(t, false));
  }

  getActive(): UtilityTab {
    return this.active;
  }

  select(tab: UtilityTab, focus: boolean): void {
    this.active = tab;
    const st = utilityTabState(tab);
    for (const t of UTILITY_TABS) {
      const el = this.tabs.get(t), panel = this.panels.get(t);
      if (!el || !panel) continue;
      el.setAttribute('aria-selected', String(st[t].selected));
      el.tabIndex = st[t].tabindex;
      if (st[t].panelHidden) panel.setAttribute('hidden', 'until-found');
      else panel.removeAttribute('hidden');
    }
    const sel = this.tabs.get(tab);
    if (sel) {
      sel.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      if (focus) sel.focus();
    }
  }

  update(ledger: UtilityLedger | undefined, season?: Season): void {
    for (const t of UTILITY_TABS) {
      const panel = this.panels.get(t);
      // a refresh must not pull a focused table out from under a keyboard user
      if (panel && !panel.contains(document.activeElement)) panel.innerHTML = renderUtilityPanelHtml(t, ledger, season);
    }
  }
}

export { TAB_ICON as UTILITY_TAB_ICON };
