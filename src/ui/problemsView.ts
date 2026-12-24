/**
 * The Problems tab as HTML strings, with no DOM: the list, its badge and the minimap pins. `problemsModel.ts` decides
 * what is wrong; `problemsPanel.ts` writes these strings into the page and keeps them from flickering.
 *
 * The markup keeps the attribute names the existing click handlers read (`main.ts` `#city-growth-advisor`, `hud.ts`
 * Smart Fix), so do not rename a `data-*` here without changing those.
 */
import { TOOL_DEFS } from '../sim/constants.ts';
import type { Coord } from '../types.ts';
import { ICONS } from './icons.ts';
import type { ProblemEntry, ProblemGroups } from './problemsModel.ts';

/** Same escaping as `hud.ts`; kept as its own copy so this file stays free of the HUD. */
export function esc(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Worst first. */
const GROUPS: ReadonlyArray<{ key: keyof Pick<ProblemGroups, 'urgent' | 'soon' | 'grow' | 'explore' | 'rebuild'>; heading: string }> = [
  { key: 'urgent', heading: 'Fix now' },
  { key: 'soon', heading: 'Soon' },
  { key: 'grow', heading: 'Ways to grow' },
  { key: 'explore', heading: 'Unexplored ruins' },
  { key: 'rebuild', heading: 'Rebuild' },
];

/** The entry's map spot, or undefined when it has none (or a broken one), so no attribute ever prints `NaN`. */
function spotOf(e: ProblemEntry): Coord | undefined {
  const c = e.focus;
  return c && Number.isFinite(c.x) && Number.isFinite(c.y) ? c : undefined;
}

/** `data-advisor-focus-x/-y` and, when the row names a problem, `data-advisor-problem`: what Show and Fix both carry. */
function spotAttrs(e: ProblemEntry, spot: Coord): string {
  return ` data-advisor-focus-x="${spot.x}" data-advisor-focus-y="${spot.y}"${e.problem ? ` data-advisor-problem="${esc(e.problem)}"` : ''}`;
}

interface FixButtonOpts {
  id: string;
  label: string;
  ariaLabel: string;
}

/**
 * Fix. A rebuild row arms its Smart Fix tool at the lot's tile (read by the click plumbing for `button[data-smart-tool]`);
 * it carries no `data-suggest-tool` or focus attributes so the list's own advisor handler leaves it alone. Every other
 * row is built the way `hud.ts` built the advisor rows before: the tool to arm unless the row means "select the
 * building", and the spot to jump to.
 */
function fixButtonHtml(e: ProblemEntry, spot: Coord | undefined, opts?: FixButtonOpts): string {
  const label = opts ? opts.label : `${ICONS.wrench} ${esc(e.fixLabel)}`;
  const tag = (attrs: string, title: string): string =>
    `<button type="button"${opts ? ` id="${opts.id}"` : ''} class="mini-btn advisor-act-btn"${attrs} title="${esc(title)}"${opts ? ` aria-label="${esc(opts.ariaLabel)}"` : ''}>${label}</button>`;
  if (e.smartFixAt && e.toolId) {
    const at = e.smartFixAt;
    return tag(
      ` data-smart-tool="${esc(e.toolId)}" data-tile-x="${at.x}" data-tile-y="${at.y}"`,
      `Jump to (${at.x}, ${at.y}) and select the ${TOOL_DEFS[e.toolId].label} tool`,
    );
  }
  if (e.selectAtFocus) {
    if (!spot) return '';
    const title = e.selectTitle ?? `Jump to (${spot.x}, ${spot.y}) and select the building`;
    return tag(`${spotAttrs(e, spot)} data-advisor-select="1"`, title);
  }
  if (!e.toolId) return '';
  const toolLabel = TOOL_DEFS[e.toolId].label;
  const title = spot ? `Jump to (${spot.x}, ${spot.y}) and select the ${toolLabel} tool` : `Select ${toolLabel} tool`;
  return tag(` data-suggest-tool="${esc(e.toolId)}"${spot ? spotAttrs(e, spot) : ''}`, title);
}

/** The Layers tab's one-click "Fix the weakest area" button for the worst-served spot of the shown service; '' when none. */
export function renderLayerFixHtml(entry: ProblemEntry | undefined): string {
  if (!entry) return '';
  return fixButtonHtml(entry, spotOf(entry), {
    id: 'layers-fix-btn',
    label: `${ICONS.wrench} Fix the weakest area`,
    ariaLabel: `Fix the weakest area: ${entry.title}`,
  });
}

/** Show: fly there and outline the spot, never pick a tool, so it carries no `data-suggest-tool`. */
function showButtonHtml(e: ProblemEntry, spot: Coord): string {
  const title = `Jump to (${spot.x}, ${spot.y}) and outline the spot`;
  return `<button type="button" class="mini-btn problem-show-btn" data-advisor-mode="show"${spotAttrs(e, spot)} title="${esc(title)}" aria-label="${esc(`Show: ${e.title}`)}">${ICONS.pin} Show</button>`;
}

function rowHtml(e: ProblemEntry, openWhyIds: ReadonlySet<string>): string {
  const spot = spotOf(e);
  const show = spot ? showButtonHtml(e, spot) : '';
  const cost = e.costText ? `<span class="problem-cost">Costs ${esc(e.costText)}</span>` : '';
  const open = openWhyIds.has(e.id) ? ' open' : '';
  return (
    `<li class="growth-rec-item problem-row" data-severity="${esc(e.severity)}">` +
    `<div class="growth-rec-copy">` +
    `<span class="growth-rec-title">${esc(e.title)}</span>` +
    cost +
    `<details class="problem-why" data-why-id="${esc(e.id)}"${open}><summary>Why</summary>${esc(e.cause)}</details>` +
    `</div>` +
    `<div class="problem-actions">${show}${fixButtonHtml(e, spot)}</div>` +
    `</li>`
  );
}

/**
 * The list's rows under a heading per non-empty group. Empty string when there is nothing to list: the panel shows its
 * own "nothing urgent" message then. `openWhyIds` are the rows whose Why the player has open, so a refresh does not
 * snap them shut.
 */
export function renderProblemsHtml(g: ProblemGroups, openWhyIds: ReadonlySet<string>): string {
  let html = '';
  for (const { key, heading } of GROUPS) {
    const entries = g[key] ?? [];
    if (entries.length === 0) continue;
    const total = key === 'explore' ? (g.exploreTotal ?? 0) : 0;
    const count = total > entries.length ? ` (nearest ${entries.length} of ${total})` : '';
    html += `<li class="problem-group-head" role="presentation">${heading}${count}</li>`;
    for (const e of entries) html += rowHtml(e, openWhyIds);
  }
  return html;
}

/** The tab's count: Fix now plus Soon only. Red while there is anything to fix, green at zero. */
export function renderProblemsBadge(g: ProblemGroups): { text: string; tone: 'bad' | 'ok' } {
  return { text: String(g.badgeCount), tone: g.badgeCount > 0 ? 'bad' : 'ok' };
}

const percent = (tile: number, mapSize: number): number => Math.round((tile / mapSize) * 10000) / 100;

/** One minimap pin per entry that has a map spot, positioned in percent of the map; each acts as Show. */
export function renderPinsHtml(entries: readonly ProblemEntry[], mapSize: number): string {
  let html = '';
  for (const e of entries) {
    const spot = spotOf(e);
    if (!spot) continue;
    const label = esc(`Show: ${e.title}`);
    html +=
      `<button type="button" class="problem-pin" data-severity="${esc(e.severity)}" data-advisor-mode="show"${spotAttrs(e, spot)}` +
      ` style="left:${percent(spot.x, mapSize)}%;top:${percent(spot.y, mapSize)}%" aria-label="${label}" title="${label}"></button>`;
  }
  return html;
}
