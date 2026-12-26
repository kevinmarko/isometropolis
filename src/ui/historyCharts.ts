/**
 * Multi-Decade City History & Policy Impact Charts UI.
 *
 * Pure dependency-free SVG chart renderers (`renderSparklineSvg`, `renderMultiSeriesChartSvg`,
 * `renderStackedModalSplitSvg`, `renderPolicyImpactCardHtml`) plus the native `<dialog>`
 * `HistoryChartsDialog` with 4 tabbed views and clickable project/policy marker pins.
 *
 * Injects its own scoped stylesheet (`HISTORY_CHARTS_CSS`) so `index.html` and `src/style.css`
 * stay untouched.
 */
import {
  computePolicyImpactDelta,
  type CityHistoryLog,
  type CityHistoryMarker,
  type CityHistoryMarkerCategory,
  type CityHistorySample,
  type PolicyImpactDelta,
  type PolicyImpactMetricDelta,
} from '../sim/history.ts';
import { closeTopLayer, wireDialogFallback } from './a11yFallbacks.ts';

export type HistoryChartTabId = 'population' | 'modal' | 'treasury' | 'climate';

export interface SparklineOptions {
  width?: number;
  height?: number;
  color?: string;
  fillOpacity?: number;
  strokeWidth?: number;
  label?: string;
  unit?: string;
}

export interface ChartSeriesSpec {
  id: string;
  label: string;
  color: string;
  unit?: string;
  pick: (sample: CityHistorySample) => number;
  /** Optional area fill under the line (default false). */
  fillOpacity?: number;
  /** Optional SVG stroke-dasharray (e.g. "4 3" for capacity cap lines). */
  dashArray?: string;
  /** Which Y axis this series scales against (default 'left'). */
  axis?: 'left' | 'right';
}

export interface MultiSeriesChartOptions {
  width?: number;
  height?: number;
  title?: string;
  ariaLabel?: string;
  leftUnit?: string;
  rightUnit?: string;
  selectedMarkerTick?: number | null;
  selectedMarkerLabel?: string | null;
  /** Force Y-axis floor to 0 when all series values are non-negative (default true). */
  startAtZero?: boolean;
}

export interface StackedModalSplitOptions {
  width?: number;
  height?: number;
  title?: string;
  ariaLabel?: string;
  selectedMarkerTick?: number | null;
  selectedMarkerLabel?: string | null;
}

export interface HistoryChartsDialogOptions {
  /** Optional parent element to mount the `<dialog>` into (defaults to `document.body`). */
  mountParent?: HTMLElement;
  /** Number of samples before & after a marker averaged for Policy Impact deltas (default 5). */
  impactWindowSamples?: number;
  /** Optional callback invoked when the dialog closes. */
  onClose?: () => void;
}

const MARKER_META: Record<CityHistoryMarkerCategory, { color: string; icon: string; badge: string }> = {
  project: { color: '#38bdf8', icon: '★', badge: 'Project' },
  policy: { color: '#c084fc', icon: '§', badge: 'Policy' },
  milestone: { color: '#facc15', icon: '◆', badge: 'Milestone' },
  era: { color: '#f59e0b', icon: '▲', badge: 'Era' },
  disaster: { color: '#f87171', icon: '!', badge: 'Disaster' },
};

const TAB_DEFS: ReadonlyArray<{ id: HistoryChartTabId; label: string; subtitle: string }> = [
  {
    id: 'population',
    label: 'Population & Growth',
    subtitle: 'Population vs. Housing Capacity and Citizen Happiness across decades.',
  },
  {
    id: 'modal',
    label: 'Modal Split',
    subtitle: 'Daily commuter share split between Active (Bike & Walk), Mass Transit, and Car.',
  },
  {
    id: 'treasury',
    label: 'Treasury Breakdown',
    subtitle: 'Tax, Trade/Tourism/Toll revenue vs. Municipal Upkeep and Net Cashflow per tick.',
  },
  {
    id: 'climate',
    label: 'Climate & Sea Level',
    subtitle: 'Net Carbon Emissions per tick tracked alongside global Sea-Level Rise (cm).',
  },
];

const HISTORY_STYLE_ID = 'iso-history-charts-css';

export const HISTORY_CHARTS_CSS = `
dialog.hc-dialog {
  width: min(880px, calc(100vw - 28px));
  max-height: min(88vh, 820px);
  padding: 0;
  border: 1px solid var(--border-strong, #555963);
  border-radius: 14px;
  background: var(--bg-panel, #1e2025);
  color: var(--text-main, #f4f4f5);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65);
  overflow: hidden;
}
dialog.hc-dialog[open] {
  display: flex;
  flex-direction: column;
}
dialog.hc-dialog:modal {
  overscroll-behavior: contain;
}
dialog.hc-dialog::backdrop {
  background: rgba(8, 11, 18, 0.72);
  backdrop-filter: blur(3px);
  overflow: hidden;
  overscroll-behavior: contain;
}
.hc-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 18px 12px;
  border-bottom: 1px solid var(--border-subtle, #3a3d45);
  background: var(--bg-elevated, #282b31);
}
.hc-title-wrap {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.hc-title {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  color: var(--gold, #e5b454);
  letter-spacing: 0.01em;
}
.hc-subtitle {
  margin: 0;
  font-size: 11.5px;
  color: var(--text-muted, #9ca3af);
}
.hc-close-btn {
  appearance: none;
  border: 1px solid var(--border-subtle, #3a3d45);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-main, #f4f4f5);
  border-radius: 8px;
  padding: 5px 10px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.hc-close-btn:hover {
  border-color: var(--border-accent, #c89b3c);
  color: var(--gold, #e5b454);
}
.hc-close-btn:focus-visible {
  outline: 2px solid var(--focus-color, #fde047);
  outline-offset: 2px;
}
.hc-tablist {
  display: flex;
  flex-wrap: nowrap;
  overflow-x: auto;
  gap: 4px;
  padding: 0 16px;
  border-bottom: 1px solid var(--border-subtle, #3a3d45);
  background: var(--bg-deep, #15171a);
  scrollbar-width: thin;
}
.hc-tab {
  position: relative;
  flex: none;
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--text-muted, #9ca3af);
  padding: 10px 14px;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}
.hc-tab:hover {
  color: var(--text-main, #f4f4f5);
}
.hc-tab:focus-visible {
  outline: 2px solid var(--focus-color, #fde047);
  outline-offset: -2px;
}
.hc-tab[aria-selected="true"] {
  color: var(--gold, #e5b454);
}
.hc-tab[aria-selected="true"]::after {
  content: "";
  position: absolute;
  inset: auto 8px 0;
  border-block-end: 3px solid var(--gold, #e5b454);
}
.hc-body {
  overflow-y: auto;
  padding: 14px 18px 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.hc-panel-inner {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.hc-panel-desc {
  margin: 0;
  font-size: 12px;
  color: var(--text-muted, #9ca3af);
}
.hc-kpi-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 10px;
}
.hc-kpi-card {
  background: rgba(21, 23, 26, 0.72);
  border: 1px solid var(--border-subtle, #3a3d45);
  border-radius: 10px;
  padding: 9px 11px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.hc-kpi-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.hc-kpi-label {
  font-size: 11px;
  color: var(--text-muted, #9ca3af);
}
.hc-kpi-value {
  font-size: 16px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--text-main, #f4f4f5);
}
.hc-chart-box {
  background: rgba(15, 18, 24, 0.9);
  border: 1px solid var(--border-subtle, #3a3d45);
  border-radius: 10px;
  padding: 10px 12px 8px;
}
.hc-chart-svg {
  width: 100%;
  height: auto;
  display: block;
}
.hc-marker {
  cursor: pointer;
}
.hc-marker:hover line {
  stroke-opacity: 1;
  stroke-width: 1.8;
}
.hc-marker-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.hc-marker-bar-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-muted, #9ca3af);
  margin-right: 4px;
}
.hc-marker-pill {
  appearance: none;
  border: 1px solid var(--border-subtle, #3a3d45);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-main, #f4f4f5);
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 11.5px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.hc-marker-pill:hover {
  border-color: var(--border-accent, #c89b3c);
}
.hc-marker-pill[aria-pressed="true"] {
  border-color: var(--gold, #e5b454);
  background: rgba(229, 180, 84, 0.16);
  color: var(--gold, #e5b454);
  font-weight: 600;
}
.hc-marker-pill:focus-visible {
  outline: 2px solid var(--focus-color, #fde047);
  outline-offset: 2px;
}
.hc-impact-card {
  background: rgba(21, 23, 26, 0.85);
  border: 1px solid var(--border-accent, #c89b3c);
  border-radius: 10px;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.hc-impact-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.hc-impact-title {
  margin: 0;
  font-size: 13.5px;
  font-weight: 700;
  color: var(--gold, #e5b454);
}
.hc-impact-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--border-subtle, #3a3d45);
  color: var(--text-main, #f4f4f5);
}
.hc-impact-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(145px, 1fr));
  gap: 8px;
}
.hc-impact-item {
  background: rgba(40, 43, 49, 0.55);
  border: 1px solid var(--border-subtle, #3a3d45);
  border-radius: 8px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.hc-impact-metric {
  font-size: 11px;
  color: var(--text-muted, #9ca3af);
}
.hc-impact-delta {
  font-size: 13.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.hc-impact-delta.is-good {
  color: #4ade80;
}
.hc-impact-delta.is-bad {
  color: #f87171;
}
.hc-impact-delta.is-flat {
  color: var(--text-muted, #9ca3af);
}
.hc-impact-sub {
  font-size: 11px;
  color: var(--text-muted, #9ca3af);
  font-variant-numeric: tabular-nums;
}
.hc-impact-empty {
  margin: 0;
  font-size: 12px;
  color: var(--text-muted, #9ca3af);
}
`;

/** Safely escapes arbitrary strings for HTML/SVG text and attributes. */
export function escapeHtml(raw: string): string {
  return String(raw ?? '').replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      default:
        return ch;
    }
  });
}

function safeNum(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/** Formats SVG coordinates cleanly with 1 decimal place and never emits NaN/Infinity. */
function coord(n: number): string {
  const f = Number.isFinite(n) ? Math.round(n * 10) / 10 : 0;
  return String(Object.is(f, -0) ? 0 : f);
}

function fmtShort(n: number): string {
  const v = safeNum(n, 0);
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (abs >= 10_000) return `${(v / 1_000).toFixed(1)}k`;
  if (abs >= 1_000) return `${(v / 1_000).toFixed(1)}k`;
  if (abs >= 10) return String(Math.round(v));
  const r = Math.round(v * 10) / 10;
  return String(Object.is(r, -0) ? 0 : r);
}

interface NiceScale {
  min: number;
  max: number;
  step: number;
}

function computeNiceScale(rawMin: number, rawMax: number, startAtZero = true): NiceScale {
  let lo = safeNum(rawMin, 0);
  let hi = safeNum(rawMax, 1);
  if (startAtZero && lo >= 0) lo = 0;
  if (startAtZero && hi <= 0) hi = 0;
  if (!(hi > lo)) {
    const pad = Math.max(1, Math.abs(lo) * 0.2);
    lo = startAtZero && lo >= 0 ? 0 : lo - pad;
    hi = hi + pad;
  }
  const span = hi - lo;
  const rawStep = span / 4;
  const mag = Math.pow(10, Math.floor(Math.log10(Math.max(1e-9, rawStep))));
  const mults = [1, 2, 2.5, 5, 10, 20];
  let step = mag;
  let min = lo;
  let max = hi;
  for (let i = 0; i < mults.length; i++) {
    step = mag * mults[i];
    min = Math.floor(lo / step + 1e-9) * step;
    max = Math.ceil(hi / step - 1e-9) * step;
    if (Math.round((max - min) / step) <= 5) break;
  }
  if (!(max > min)) {
    max = min + Math.max(1, step);
  }
  return { min, max, step };
}

/**
 * Pure SVG sparkline renderer for compact HUD or KPI cards.
 * Guaranteed finite coordinates even for 0, 1, flat, negative, or non-finite inputs.
 */
export function renderSparklineSvg(values: readonly number[], options?: SparklineOptions): string {
  const w = Math.max(40, Math.round(safeNum(options?.width, 92)));
  const h = Math.max(18, Math.round(safeNum(options?.height, 28)));
  const color = options?.color ?? '#38bdf8';
  const fillOpacity = Math.max(0, Math.min(1, safeNum(options?.fillOpacity, 0.16)));
  const strokeWidth = Math.max(1, safeNum(options?.strokeWidth, 1.8));
  const label = options?.label ?? 'Trend sparkline';
  const unit = options?.unit ?? '';

  const clean: number[] = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (typeof v === 'number' && Number.isFinite(v)) clean.push(v);
  }

  const padX = 3;
  const padY = 4;
  const plotW = Math.max(1, w - padX * 2);
  const plotH = Math.max(1, h - padY * 2);

  if (clean.length === 0) {
    const midY = coord(h / 2);
    const desc = `${label}: no data recorded yet.`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${escapeHtml(desc)}" class="hc-sparkline"><title>${escapeHtml(desc)}</title><line x1="${padX}" y1="${midY}" x2="${w - padX}" y2="${midY}" stroke="#4b5563" stroke-width="1" stroke-dasharray="2 2"/></svg>`;
  }

  let lo = clean[0];
  let hi = clean[0];
  for (let i = 1; i < clean.length; i++) {
    if (clean[i] < lo) lo = clean[i];
    if (clean[i] > hi) hi = clean[i];
  }
  const span = hi - lo;
  const xAt = (idx: number): number =>
    clean.length === 1 ? padX + plotW / 2 : padX + (idx / (clean.length - 1)) * plotW;
  const yAt = (v: number): number =>
    span <= 1e-9 ? padY + plotH / 2 : padY + (1 - (v - lo) / span) * plotH;

  const first = clean[0];
  const last = clean[clean.length - 1];
  const desc =
    clean.length === 1
      ? `${label}: ${fmtShort(last)}${unit}.`
      : `${label}: ${fmtShort(first)}${unit} to ${fmtShort(last)}${unit} across ${clean.length} samples.`;

  if (clean.length === 1) {
    const cx = coord(xAt(0));
    const cy = coord(yAt(last));
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${escapeHtml(desc)}" class="hc-sparkline"><title>${escapeHtml(desc)}</title><line x1="${padX}" y1="${cy}" x2="${w - padX}" y2="${cy}" stroke="${escapeHtml(color)}" stroke-opacity="0.35" stroke-width="1"/><circle cx="${cx}" cy="${cy}" r="2.8" fill="${escapeHtml(color)}"/></svg>`;
  }

  const pts: string[] = new Array(clean.length);
  for (let i = 0; i < clean.length; i++) {
    pts[i] = `${i === 0 ? 'M' : 'L'}${coord(xAt(i))},${coord(yAt(clean[i]))}`;
  }
  const lineD = pts.join(' ');
  const baseY = coord(h - padY);
  const firstX = coord(xAt(0));
  const lastX = coord(xAt(clean.length - 1));
  const lastY = coord(yAt(last));
  const areaD = `${lineD} L${lastX},${baseY} L${firstX},${baseY} Z`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${escapeHtml(desc)}" class="hc-sparkline"><title>${escapeHtml(desc)}</title><path d="${areaD}" fill="${escapeHtml(color)}" fill-opacity="${fillOpacity}"/><path d="${lineD}" fill="none" stroke="${escapeHtml(color)}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${lastX}" cy="${lastY}" r="2.4" fill="${escapeHtml(color)}"/></svg>`;
}

function renderMarkerPinsSvg(
  markers: readonly CityHistoryMarker[],
  minTick: number,
  maxTick: number,
  padL: number,
  padR: number,
  padT: number,
  baseY: number,
  w: number,
  selectedMarkerTick: number | null | undefined,
  selectedMarkerLabel?: string | null
): string {
  if (!markers || markers.length === 0) return '';
  const plotW = Math.max(1, w - padL - padR);
  const tickSpan = maxTick - minTick;
  const xForTick = (t: number): number => {
    if (tickSpan <= 0) return padL + plotW / 2;
    const clamped = Math.max(minTick, Math.min(maxTick, t));
    return padL + ((clamped - minTick) / tickSpan) * plotW;
  };

  let out = '';
  for (let i = 0; i < markers.length; i++) {
    const m = markers[i];
    if (!m || !Number.isFinite(m.tick)) continue;
    // Show markers within or near the sampled timeline window
    if (tickSpan > 0 && (m.tick < minTick - 1 || m.tick > maxTick + 1)) continue;
    const meta = MARKER_META[m.category] ?? MARKER_META.project;
    const matchesTick =
      selectedMarkerTick !== null && selectedMarkerTick !== undefined && m.tick === selectedMarkerTick;
    const isSelected =
      matchesTick &&
      (selectedMarkerLabel === null ||
        selectedMarkerLabel === undefined ||
        selectedMarkerLabel === '' ||
        m.label === selectedMarkerLabel);
    const x = coord(xForTick(m.tick));
    const safeLabel = escapeHtml(m.label);
    const tip = `Year ${m.paceYear} (${meta.badge}): ${m.label}`;
    const strokeW = isSelected ? '2' : '1.2';
    const strokeOp = isSelected ? '1' : '0.72';
    const pinFill = isSelected ? '#fde047' : meta.color;
    const pinStroke = isSelected ? '#0b0f14' : '#0f172a';
    const badgeY = coord(padT - 8);
    // Keep <g> non-interactive in ARIA tree inside <svg role="img"> (avoids nested-interactive);
    // keyboard navigation is handled by the native <button class="hc-marker-pill"> controls below.
    out += `<g class="hc-marker${isSelected ? ' is-selected' : ''}" data-marker-tick="${m.tick}" data-marker-label="${safeLabel}" data-marker-category="${escapeHtml(m.category)}">`;
    out += `<line x1="${x}" x2="${x}" y1="${coord(padT)}" y2="${coord(baseY)}" stroke="${pinFill}" stroke-opacity="${strokeOp}" stroke-width="${strokeW}" stroke-dasharray="4 3"/>`;
    out += `<circle cx="${x}" cy="${badgeY}" r="${isSelected ? '6.5' : '5.2'}" fill="${pinFill}" stroke="${pinStroke}" stroke-width="1.2"/>`;
    out += `<text x="${x}" y="${coord(padT - 5.2)}" font-size="7.5" font-weight="700" fill="#0b0f14" text-anchor="middle">${meta.icon}</text>`;
    out += `<title>${escapeHtml(tip)}</title>`;
    out += `</g>`;
  }
  return out;
}

function renderXAxisLabelsSvg(
  samples: readonly CityHistorySample[],
  padL: number,
  padR: number,
  w: number,
  yPos: number
): string {
  if (samples.length === 0) return '';
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (samples.length === 1) {
    const cx = coord(padL + (w - padL - padR) / 2);
    return `<text x="${cx}" y="${coord(yPos)}" font-size="10" fill="#9ca3af" text-anchor="middle">Year ${first.paceYear}</text>`;
  }
  const mid = samples[Math.floor((samples.length - 1) / 2)];
  const midX = coord(padL + (w - padL - padR) / 2);
  return (
    `<text x="${coord(padL)}" y="${coord(yPos)}" font-size="10" fill="#9ca3af" text-anchor="start">Year ${first.paceYear}</text>` +
    `<text x="${midX}" y="${coord(yPos)}" font-size="10" fill="#9ca3af" text-anchor="middle">Year ${mid.paceYear}</text>` +
    `<text x="${coord(w - padR)}" y="${coord(yPos)}" font-size="10" fill="#9ca3af" text-anchor="end">Year ${last.paceYear}</text>`
  );
}

/**
 * Pure multi-series SVG line/area chart renderer with optional dual Y-axis, horizontal gridlines,
 * legend, and vertical dashed project/policy marker pins.
 */
export function renderMultiSeriesChartSvg(
  samples: readonly CityHistorySample[],
  series: readonly ChartSeriesSpec[],
  markers: readonly CityHistoryMarker[] = [],
  options?: MultiSeriesChartOptions
): string {
  const w = Math.max(260, Math.round(safeNum(options?.width, 760)));
  const h = Math.max(160, Math.round(safeNum(options?.height, 250)));
  const hasRightAxis = series.some((s) => s.axis === 'right');
  const padL = 52;
  const padR = hasRightAxis ? 50 : 20;
  const padT = 32;
  const padB = 42;
  const plotW = Math.max(1, w - padL - padR);
  const plotH = Math.max(1, h - padT - padB);
  const baseY = padT + plotH;

  const title = options?.title ?? 'City History Chart';
  const leftUnit = options?.leftUnit ?? '';
  const rightUnit = options?.rightUnit ?? '';
  const startAtZero = options?.startAtZero ?? true;

  if (samples.length === 0 || series.length === 0) {
    const emptyMsg = `${title}: awaiting simulation samples.`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${escapeHtml(options?.ariaLabel ?? emptyMsg)}" class="hc-chart-svg"><title>${escapeHtml(title)}</title><rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" rx="6" fill="#111622" stroke="#2d3648" stroke-width="1"/><text x="${coord(padL + plotW / 2)}" y="${coord(padT + plotH / 2)}" font-size="12" fill="#9ca3af" text-anchor="middle">${escapeHtml(emptyMsg)}</text></svg>`;
  }

  // Compute left and optional right scales
  let leftMin = Infinity;
  let leftMax = -Infinity;
  let rightMin = Infinity;
  let rightMax = -Infinity;

  for (let si = 0; si < series.length; si++) {
    const sp = series[si];
    for (let i = 0; i < samples.length; i++) {
      const val = safeNum(sp.pick(samples[i]), 0);
      if (sp.axis === 'right') {
        if (val < rightMin) rightMin = val;
        if (val > rightMax) rightMax = val;
      } else {
        if (val < leftMin) leftMin = val;
        if (val > leftMax) leftMax = val;
      }
    }
  }
  if (!Number.isFinite(leftMin)) {
    leftMin = 0;
    leftMax = 1;
  }
  const leftScale = computeNiceScale(leftMin, leftMax, startAtZero);
  const rightScale = hasRightAxis
    ? computeNiceScale(Number.isFinite(rightMin) ? rightMin : 0, Number.isFinite(rightMax) ? rightMax : 1, startAtZero)
    : null;

  const minTick = samples[0].tick;
  const maxTick = samples[samples.length - 1].tick;
  const tickSpan = maxTick - minTick;
  const xAt = (idx: number): number => {
    if (samples.length === 1) return padL + plotW / 2;
    if (tickSpan > 0) {
      return padL + ((samples[idx].tick - minTick) / tickSpan) * plotW;
    }
    return padL + (idx / (samples.length - 1)) * plotW;
  };
  const yAtScale = (v: number, sc: NiceScale): number => {
    const span = sc.max - sc.min;
    if (!(span > 0)) return padT + plotH / 2;
    const norm = Math.max(0, Math.min(1, (safeNum(v, sc.min) - sc.min) / span));
    return padT + (1 - norm) * plotH;
  };

  // Horizontal gridlines & left Y-axis ticks
  let gridSvg = '';
  const leftTicks = Math.max(1, Math.round((leftScale.max - leftScale.min) / leftScale.step));
  for (let k = 0; k <= leftTicks; k++) {
    const tv = leftScale.min + k * leftScale.step;
    const ty = coord(yAtScale(tv, leftScale));
    const isZero = Math.abs(tv) < leftScale.step * 1e-6;
    const stroke = isZero && leftScale.min < 0 ? '#64748b' : k === 0 ? '#3a4656' : '#232c3b';
    gridSvg += `<line x1="${padL}" x2="${w - padR}" y1="${ty}" y2="${ty}" stroke="${stroke}" stroke-width="${isZero ? '1.1' : '0.8'}"/>`;
    gridSvg += `<text x="${padL - 7}" y="${coord(Number(ty) + 3.5)}" font-size="10" fill="#9ca3af" text-anchor="end">${escapeHtml(fmtShort(tv) + leftUnit)}</text>`;
  }

  // Right Y-axis ticks when dual-axis is active
  if (rightScale) {
    const rightTicks = Math.max(1, Math.round((rightScale.max - rightScale.min) / rightScale.step));
    for (let k = 0; k <= rightTicks; k++) {
      const tv = rightScale.min + k * rightScale.step;
      const ty = coord(yAtScale(tv, rightScale));
      gridSvg += `<text x="${w - padR + 7}" y="${coord(Number(ty) + 3.5)}" font-size="10" fill="#9edbf0" text-anchor="start">${escapeHtml(fmtShort(tv) + rightUnit)}</text>`;
    }
  }

  // Series paths & points
  let seriesSvg = '';
  const summaryParts: string[] = [];
  for (let si = 0; si < series.length; si++) {
    const sp = series[si];
    const sc = sp.axis === 'right' && rightScale ? rightScale : leftScale;
    const stroke = escapeHtml(sp.color);
    const dashAttr = sp.dashArray ? ` stroke-dasharray="${escapeHtml(sp.dashArray)}"` : '';
    const unit = sp.unit ?? (sp.axis === 'right' ? rightUnit : leftUnit);

    const firstVal = safeNum(sp.pick(samples[0]), 0);
    const lastVal = safeNum(sp.pick(samples[samples.length - 1]), 0);
    summaryParts.push(`${sp.label}: ${fmtShort(firstVal)}${unit} to ${fmtShort(lastVal)}${unit}`);

    if (samples.length === 1) {
      const cx = coord(xAt(0));
      const cy = coord(yAtScale(lastVal, sc));
      seriesSvg += `<circle cx="${cx}" cy="${cy}" r="4.2" fill="${stroke}" stroke="#0b0f14" stroke-width="1.2"><title>${escapeHtml(`${sp.label} (Year ${samples[0].paceYear}): ${fmtShort(lastVal)}${unit}`)}</title></circle>`;
      continue;
    }

    const parts: string[] = new Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
      const val = safeNum(sp.pick(samples[i]), 0);
      parts[i] = `${i === 0 ? 'M' : 'L'}${coord(xAt(i))},${coord(yAtScale(val, sc))}`;
    }
    const lineD = parts.join(' ');

    if (sp.fillOpacity && sp.fillOpacity > 0) {
      const zeroY = coord(yAtScale(Math.max(sc.min, Math.min(sc.max, 0)), sc));
      const firstX = coord(xAt(0));
      const lastX = coord(xAt(samples.length - 1));
      seriesSvg += `<path d="${lineD} L${lastX},${zeroY} L${firstX},${zeroY} Z" fill="${stroke}" fill-opacity="${Math.min(0.6, sp.fillOpacity)}"/>`;
    }
    seriesSvg += `<path d="${lineD}" fill="none" stroke="${stroke}" stroke-width="2.1" stroke-linejoin="round" stroke-linecap="round"${dashAttr}/>`;

    // End dot with tooltip
    const endX = coord(xAt(samples.length - 1));
    const endY = coord(yAtScale(lastVal, sc));
    seriesSvg += `<circle cx="${endX}" cy="${endY}" r="3.4" fill="${stroke}" stroke="#0b0f14" stroke-width="1"><title>${escapeHtml(`${sp.label} (Year ${samples[samples.length - 1].paceYear}): ${fmtShort(lastVal)}${unit}`)}</title></circle>`;
  }

  // Marker pins
  const markersSvg = renderMarkerPinsSvg(
    markers,
    minTick,
    maxTick,
    padL,
    padR,
    padT,
    baseY,
    w,
    options?.selectedMarkerTick,
    options?.selectedMarkerLabel
  );

  // X-axis year ticks
  const xAxisSvg = renderXAxisLabelsSvg(samples, padL, padR, w, baseY + 15);

  // Inline legend row at bottom
  let legendSvg = '';
  const legendY = h - 7;
  let legendX = padL;
  for (let si = 0; si < series.length; si++) {
    const sp = series[si];
    const dashAttr = sp.dashArray ? ` stroke-dasharray="${escapeHtml(sp.dashArray)}"` : '';
    legendSvg += `<line x1="${coord(legendX)}" x2="${coord(legendX + 14)}" y1="${coord(legendY - 3.5)}" y2="${coord(legendY - 3.5)}" stroke="${escapeHtml(sp.color)}" stroke-width="2.4"${dashAttr}/>`;
    legendSvg += `<text x="${coord(legendX + 18)}" y="${coord(legendY)}" font-size="10.5" fill="#d1d5db">${escapeHtml(sp.label)}</text>`;
    legendX += 28 + sp.label.length * 6.5;
    if (legendX > w - padR - 40) break;
  }

  const aria =
    options?.ariaLabel ??
    `${title} (Year ${samples[0].paceYear} to Year ${samples[samples.length - 1].paceYear}). ${summaryParts.join('; ')}.`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${escapeHtml(aria)}" class="hc-chart-svg"><title>${escapeHtml(title)}</title>${gridSvg}${seriesSvg}${markersSvg}${xAxisSvg}${legendSvg}</svg>`;
}

/**
 * Pure stacked 0–100% area SVG renderer for Modal Split (Active / Transit / Car)
 * with vertical dashed project/policy marker pins.
 */
export function renderStackedModalSplitSvg(
  samples: readonly CityHistorySample[],
  markers: readonly CityHistoryMarker[] = [],
  options?: StackedModalSplitOptions
): string {
  const w = Math.max(260, Math.round(safeNum(options?.width, 760)));
  const h = Math.max(160, Math.round(safeNum(options?.height, 250)));
  const padL = 46;
  const padR = 20;
  const padT = 32;
  const padB = 42;
  const plotW = Math.max(1, w - padL - padR);
  const plotH = Math.max(1, h - padT - padB);
  const baseY = padT + plotH;

  const title = options?.title ?? 'Commuter Modal Split (%)';

  if (samples.length === 0) {
    const emptyMsg = `${title}: awaiting simulation samples.`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${escapeHtml(options?.ariaLabel ?? emptyMsg)}" class="hc-chart-svg"><title>${escapeHtml(title)}</title><rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" rx="6" fill="#111622" stroke="#2d3648" stroke-width="1"/><text x="${coord(padL + plotW / 2)}" y="${coord(padT + plotH / 2)}" font-size="12" fill="#9ca3af" text-anchor="middle">${escapeHtml(emptyMsg)}</text></svg>`;
  }

  const minTick = samples[0].tick;
  const maxTick = samples[samples.length - 1].tick;
  const tickSpan = maxTick - minTick;
  const xAt = (idx: number): number => {
    if (samples.length === 1) return padL + plotW / 2;
    if (tickSpan > 0) return padL + ((samples[idx].tick - minTick) / tickSpan) * plotW;
    return padL + (idx / (samples.length - 1)) * plotW;
  };
  const yPct = (pct: number): number => {
    const clamped = Math.max(0, Math.min(100, safeNum(pct, 0)));
    return padT + (1 - clamped / 100) * plotH;
  };

  // Gridlines at 0, 25, 50, 75, 100%
  let gridSvg = '';
  for (let p = 0; p <= 100; p += 25) {
    const ty = coord(yPct(p));
    gridSvg += `<line x1="${padL}" x2="${w - padR}" y1="${ty}" y2="${ty}" stroke="${p === 0 ? '#3a4656' : '#232c3b'}" stroke-width="0.8"/>`;
    gridSvg += `<text x="${padL - 7}" y="${coord(Number(ty) + 3.5)}" font-size="10" fill="#9ca3af" text-anchor="end">${p}%</text>`;
  }

  // Stacked bands: bottom = Active (Bike/Walk), middle = Transit, top = Car
  let bandsSvg = '';
  if (samples.length === 1) {
    const s = samples[0];
    const active = Math.max(0, Math.min(100, safeNum(s.modalActivePct, 0)));
    const transit = Math.max(0, Math.min(100 - active, safeNum(s.modalTransitPct, 0)));
    const car = Math.max(0, Math.min(100 - active - transit, safeNum(s.modalCarPct, 0)));
    const barW = Math.min(84, plotW * 0.25);
    const bx = coord(padL + (plotW - barW) / 2);
    const yAct = yPct(active);
    const yTr = yPct(active + transit);
    const yCar = yPct(active + transit + car);
    bandsSvg += `<rect x="${bx}" y="${coord(yAct)}" width="${coord(barW)}" height="${coord(baseY - yAct)}" fill="#34d399" fill-opacity="0.72"/>`;
    bandsSvg += `<rect x="${bx}" y="${coord(yTr)}" width="${coord(barW)}" height="${coord(yAct - yTr)}" fill="#38bdf8" fill-opacity="0.72"/>`;
    bandsSvg += `<rect x="${bx}" y="${coord(yCar)}" width="${coord(barW)}" height="${coord(yTr - yCar)}" fill="#f59e0b" fill-opacity="0.68"/>`;
  } else {
    const topActive: Array<[string, string]> = [];
    const topTransit: Array<[string, string]> = [];
    const topCar: Array<[string, string]> = [];
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const active = Math.max(0, Math.min(100, safeNum(s.modalActivePct, 0)));
      const transit = Math.max(0, Math.min(100 - active, safeNum(s.modalTransitPct, 0)));
      const car = Math.max(0, Math.min(100 - active - transit, safeNum(s.modalCarPct, 0)));
      const x = coord(xAt(i));
      topActive.push([x, coord(yPct(active))]);
      topTransit.push([x, coord(yPct(active + transit))]);
      topCar.push([x, coord(yPct(active + transit + car))]);
    }
    const buildBand = (upper: Array<[string, string]>, lower: Array<[string, string]>): string => {
      const fwd = upper.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]},${p[1]}`).join(' ');
      const rev = [...lower].reverse().map((p) => `L${p[0]},${p[1]}`).join(' ');
      return `${fwd} ${rev} Z`;
    };
    const floorPts: Array<[string, string]> = samples.map((_, i) => [coord(xAt(i)), coord(baseY)]);
    const lineOf = (pts: Array<[string, string]>): string =>
      pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]},${p[1]}`).join(' ');

    bandsSvg += `<path d="${buildBand(topActive, floorPts)}" fill="#34d399" fill-opacity="0.45"/>`;
    bandsSvg += `<path d="${buildBand(topTransit, topActive)}" fill="#38bdf8" fill-opacity="0.45"/>`;
    bandsSvg += `<path d="${buildBand(topCar, topTransit)}" fill="#f59e0b" fill-opacity="0.38"/>`;
    bandsSvg += `<path d="${lineOf(topActive)}" fill="none" stroke="#34d399" stroke-width="1.8"/>`;
    bandsSvg += `<path d="${lineOf(topTransit)}" fill="none" stroke="#38bdf8" stroke-width="1.8"/>`;
    bandsSvg += `<path d="${lineOf(topCar)}" fill="none" stroke="#f59e0b" stroke-width="1.8"/>`;
  }

  const markersSvg = renderMarkerPinsSvg(
    markers,
    minTick,
    maxTick,
    padL,
    padR,
    padT,
    baseY,
    w,
    options?.selectedMarkerTick,
    options?.selectedMarkerLabel
  );
  const xAxisSvg = renderXAxisLabelsSvg(samples, padL, padR, w, baseY + 15);

  const legendItems = [
    { label: 'Bike & Walk %', color: '#34d399' },
    { label: 'Mass Transit %', color: '#38bdf8' },
    { label: 'Car & Highway %', color: '#f59e0b' },
  ];
  const legendY = h - 7;
  let legendX = padL;
  let legendSvg = '';
  for (let i = 0; i < legendItems.length; i++) {
    const it = legendItems[i];
    legendSvg += `<rect x="${coord(legendX)}" y="${coord(legendY - 8)}" width="11" height="8" rx="2" fill="${it.color}" fill-opacity="0.75"/>`;
    legendSvg += `<text x="${coord(legendX + 15)}" y="${coord(legendY)}" font-size="10.5" fill="#d1d5db">${escapeHtml(it.label)}</text>`;
    legendX += 26 + it.label.length * 6.5;
  }

  const latest = samples[samples.length - 1];
  const aria =
    options?.ariaLabel ??
    `${title} (Year ${samples[0].paceYear} to Year ${latest.paceYear}). Latest split: Bike & Walk ${latest.modalActivePct}%, Transit ${latest.modalTransitPct}%, Car ${latest.modalCarPct}%.`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${escapeHtml(aria)}" class="hc-chart-svg"><title>${escapeHtml(title)}</title>${gridSvg}${bandsSvg}${markersSvg}${xAxisSvg}${legendSvg}</svg>`;
}

function renderImpactMetricHtml(
  label: string,
  metric: PolicyImpactMetricDelta,
  unit: string,
  better: 'up' | 'down',
  showPct = false
): string {
  const d = metric.delta;
  const sign = d > 0 ? '+' : '';
  const arrow = Math.abs(d) < 1e-6 ? '→' : d > 0 ? '↑' : '↓';
  const cls =
    Math.abs(d) < 1e-6
      ? 'is-flat'
      : better === 'up'
        ? d > 0
          ? 'is-good'
          : 'is-bad'
        : d < 0
          ? 'is-good'
          : 'is-bad';
  const pctStr =
    showPct && metric.pctChange !== null
      ? ` (${metric.pctChange > 0 ? '+' : ''}${metric.pctChange}%)`
      : '';
  return `<div class="hc-impact-item">
    <span class="hc-impact-metric">${escapeHtml(label)}</span>
    <span class="hc-impact-delta ${cls}">${arrow} ${sign}${fmtShort(d)}${escapeHtml(unit)}${escapeHtml(pctStr)}</span>
    <span class="hc-impact-sub">${fmtShort(metric.before)}${escapeHtml(unit)} → ${fmtShort(metric.after)}${escapeHtml(unit)}</span>
  </div>`;
}

/**
 * Pure HTML builder for the Before / After Policy Impact Summary card.
 * Escapes all marker labels safely.
 */
export function renderPolicyImpactCardHtml(impact: PolicyImpactDelta | null): string {
  if (!impact || !impact.marker) {
    return `<section class="hc-impact-card" aria-label="Policy Impact Summary">
      <p class="hc-impact-empty">Select any project or policy marker pin on the timeline to inspect Before vs. After city impact deltas.</p>
    </section>`;
  }

  const m = impact.marker;
  const meta = MARKER_META[m.category] ?? MARKER_META.project;
  const heading = `${meta.icon} ${m.label} — Year ${m.paceYear}`;

  if (!impact.hasComparison) {
    return `<section class="hc-impact-card" aria-label="Policy Impact Summary">
      <div class="hc-impact-head">
        <h2 class="hc-impact-title">${escapeHtml(heading)}</h2>
        <span class="hc-impact-badge" style="border-color:${meta.color};color:${meta.color}">${escapeHtml(meta.badge)}</span>
      </div>
      <p class="hc-impact-empty">Need samples both before and after Year ${m.paceYear} (${impact.beforeCount} before, ${impact.afterCount} after) to compute Before / After deltas.</p>
    </section>`;
  }

  const grid =
    renderImpactMetricHtml('Population', impact.population, '', 'up', true) +
    renderImpactMetricHtml('Transit Share', impact.transitSharePct, ' pp', 'up', false) +
    renderImpactMetricHtml('Bike & Walk', impact.activeSharePct, ' pp', 'up', false) +
    renderImpactMetricHtml('Net Cashflow', impact.netCashflow, '🪙/t', 'up', false) +
    renderImpactMetricHtml('Net Emissions', impact.carbonEmissions, '/t', 'down', false) +
    renderImpactMetricHtml('Sea-Level Rise', impact.seaLevelRise, ' cm', 'down', false) +
    renderImpactMetricHtml('Happiness', impact.happiness, ' pts', 'up', false);

  return `<section class="hc-impact-card" aria-label="Policy Impact Summary">
    <div class="hc-impact-head">
      <h2 class="hc-impact-title">${escapeHtml(heading)}</h2>
      <span class="hc-impact-badge" style="border-color:${meta.color};color:${meta.color}">${escapeHtml(meta.badge)} · avg ${impact.beforeCount} before vs ${impact.afterCount} after</span>
    </div>
    <div class="hc-impact-grid">${grid}</div>
  </section>`;
}

function ensureHistoryStylesInjected(): void {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.getElementById(HISTORY_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = HISTORY_STYLE_ID;
  style.textContent = HISTORY_CHARTS_CSS;
  document.head.appendChild(style);
}

/**
 * Native `<dialog>` for Multi-Decade City History & Policy Impact Charts.
 * Features 4 accessible tabs (Population & Growth, Modal Split, Treasury Breakdown,
 * Climate & Sea Level) and clickable project/policy markers showing Before/After impact deltas.
 */
export class HistoryChartsDialog {
  private dialog: HTMLDialogElement | null = null;
  private bodyEl: HTMLElement | null = null;
  private tabButtons = new Map<HistoryChartTabId, HTMLButtonElement>();
  private activeTab: HistoryChartTabId = 'population';
  private selectedMarkerTick: number | null = null;
  private selectedMarkerLabel: string | null = null;
  private lastRenderSig = '';
  private currentLog: CityHistoryLog | null = null;
  private readonly impactWindowSamples: number;
  private readonly onClose?: () => void;

  constructor(options?: HistoryChartsDialogOptions) {
    this.impactWindowSamples = Math.max(1, Math.floor(safeNum(options?.impactWindowSamples, 5)));
    this.onClose = options?.onClose;
    if (typeof document === 'undefined') return;

    ensureHistoryStylesInjected();
    const dialog = document.createElement('dialog');
    dialog.className = 'hc-dialog';
    dialog.id = 'iso-history-charts-dialog';
    dialog.setAttribute('closedby', 'any');
    dialog.setAttribute('aria-labelledby', 'hc-dialog-title');

    dialog.innerHTML = `
      <header class="hc-header">
        <div class="hc-title-wrap">
          <h1 id="hc-dialog-title" class="hc-title">City History &amp; Policy Impact</h1>
          <p class="hc-subtitle">Compare multi-decade trends and before/after project impacts.</p>
        </div>
        <button type="button" class="hc-close-btn" data-hc-close aria-label="Close City History dialog">Close</button>
      </header>
      <div class="hc-tablist" role="tablist" aria-label="City history chart views">
        ${TAB_DEFS.map(
          (t, idx) =>
            `<button type="button" role="tab" id="hc-tab-${t.id}" class="hc-tab" data-hc-tab="${t.id}" aria-selected="${idx === 0 ? 'true' : 'false'}" tabindex="${idx === 0 ? '0' : '-1'}">${escapeHtml(t.label)}</button>`
        ).join('')}
      </div>
      <div class="hc-body" role="tabpanel" aria-labelledby="hc-tab-population" tabindex="0"></div>
    `;

    const parent = options?.mountParent ?? document.body;
    parent?.appendChild(dialog);
    wireDialogFallback(dialog);

    this.dialog = dialog;
    this.bodyEl = dialog.querySelector<HTMLElement>('.hc-body');

    for (const tab of TAB_DEFS) {
      const btn = dialog.querySelector<HTMLButtonElement>(`button[data-hc-tab="${tab.id}"]`);
      if (btn) this.tabButtons.set(tab.id, btn);
    }

    const closeBtn = dialog.querySelector<HTMLButtonElement>('[data-hc-close]');
    closeBtn?.addEventListener('click', () => {
      this.close();
    });

    dialog.addEventListener('close', () => {
      this.onClose?.();
    });

    const tablist = dialog.querySelector<HTMLElement>('[role="tablist"]');
    tablist?.addEventListener('click', (ev) => {
      const target = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-hc-tab]');
      if (!target) return;
      const tabId = target.dataset.hcTab as HistoryChartTabId | undefined;
      if (tabId) this.setTab(tabId);
    });

    tablist?.addEventListener('keydown', (ev) => {
      const ids = TAB_DEFS.map((t) => t.id);
      const curIdx = ids.indexOf(this.activeTab);
      if (curIdx < 0) return;
      let nextIdx = curIdx;
      if (ev.key === 'ArrowRight') nextIdx = (curIdx + 1) % ids.length;
      else if (ev.key === 'ArrowLeft') nextIdx = (curIdx - 1 + ids.length) % ids.length;
      else if (ev.key === 'Home') nextIdx = 0;
      else if (ev.key === 'End') nextIdx = ids.length - 1;
      else return;
      ev.preventDefault();
      const nextId = ids[nextIdx];
      this.setTab(nextId);
      this.tabButtons.get(nextId)?.focus();
    });

    // Event delegation for pointer clicks on SVG marker pins or native marker pill buttons
    this.bodyEl?.addEventListener('click', (ev) => {
      const markerEl = (ev.target as Element | null)?.closest<Element>('[data-marker-tick]');
      if (!markerEl) return;
      const raw = markerEl.getAttribute('data-marker-tick');
      const label = markerEl.getAttribute('data-marker-label');
      if (raw !== null && Number.isFinite(Number(raw))) {
        this.selectMarker(Number(raw), label);
      }
    });
  }

  public get isOpen(): boolean {
    return Boolean(this.dialog?.open);
  }

  private computeLogSig(log: CityHistoryLog): string {
    const lastSample = log.samples[log.samples.length - 1];
    const lastMarker = log.markers[log.markers.length - 1];
    return `${this.activeTab}|${this.selectedMarkerTick ?? ''}|${this.selectedMarkerLabel ?? ''}|${lastSample?.tick ?? -1}:${log.samples.length}|${lastMarker?.tick ?? -1}:${lastMarker?.label ?? ''}:${log.markers.length}`;
  }

  public open(log: CityHistoryLog, initialTab?: HistoryChartTabId): void {
    this.currentLog = log;
    if (initialTab) this.activeTab = initialTab;
    // Default-select the most recent marker if none is selected
    if (this.selectedMarkerTick === null && log.markers.length > 0) {
      const latestMarker = log.markers[log.markers.length - 1];
      this.selectedMarkerTick = latestMarker.tick;
      this.selectedMarkerLabel = latestMarker.label;
    }
    this.lastRenderSig = '';
    this.syncTabAttributes();
    this.render();
    if (this.dialog && !this.dialog.open) {
      this.dialog.showModal();
    }
  }

  public update(log: CityHistoryLog): void {
    this.currentLog = log;
    if (!this.isOpen) return;
    const sig = this.computeLogSig(log);
    if (sig === this.lastRenderSig) return;
    this.render();
  }

  public setTab(tab: HistoryChartTabId): void {
    if (!TAB_DEFS.some((t) => t.id === tab)) return;
    this.activeTab = tab;
    this.syncTabAttributes();
    this.render();
  }

  public selectMarker(markerTick: number | null, markerLabel?: string | null): void {
    this.selectedMarkerTick = markerTick;
    this.selectedMarkerLabel = markerLabel ?? null;
    this.render();
  }

  public close(): void {
    if (this.dialog?.open) {
      void closeTopLayer(this.dialog);
    }
  }

  public destroy(): void {
    this.dialog?.remove();
    this.dialog = null;
    this.bodyEl = null;
    this.tabButtons.clear();
  }

  private syncTabAttributes(): void {
    for (const [id, btn] of this.tabButtons.entries()) {
      const selected = id === this.activeTab;
      btn.setAttribute('aria-selected', selected ? 'true' : 'false');
      btn.tabIndex = selected ? 0 : -1;
    }
    this.bodyEl?.setAttribute('aria-labelledby', `hc-tab-${this.activeTab}`);
  }

  private renderKpiCard(label: string, valueText: string, series: readonly number[], color: string, unit = ''): string {
    const spark = renderSparklineSvg(series, { width: 84, height: 26, color, label, unit });
    return `<div class="hc-kpi-card">
      <div class="hc-kpi-meta">
        <span class="hc-kpi-label">${escapeHtml(label)}</span>
        <span class="hc-kpi-value">${escapeHtml(valueText)}</span>
      </div>
      ${spark}
    </div>`;
  }

  private renderMarkerBar(markers: readonly CityHistoryMarker[]): string {
    if (markers.length === 0) return '';
    const pills = markers
      .map((m) => {
        const meta = MARKER_META[m.category] ?? MARKER_META.project;
        const pressed =
          this.selectedMarkerTick === m.tick &&
          (this.selectedMarkerLabel === null || this.selectedMarkerLabel === '' || this.selectedMarkerLabel === m.label);
        return `<button type="button" class="hc-marker-pill" data-marker-tick="${m.tick}" data-marker-label="${escapeHtml(m.label)}" aria-pressed="${pressed ? 'true' : 'false'}"><span style="color:${meta.color}">${meta.icon}</span><span>${escapeHtml(m.label)}</span><span style="opacity:0.7">Y${m.paceYear}</span></button>`;
      })
      .join('');
    return `<div class="hc-marker-bar" role="group" aria-label="Project and policy timeline markers"><span class="hc-marker-bar-label">Markers:</span>${pills}</div>`;
  }

  private render(): void {
    if (!this.bodyEl || !this.currentLog) return;
    const log = this.currentLog;
    this.lastRenderSig = this.computeLogSig(log);
    const samples = log.samples;
    const markers = log.markers;
    const latest = samples[samples.length - 1];
    const tabMeta = TAB_DEFS.find((t) => t.id === this.activeTab) ?? TAB_DEFS[0];

    let kpiHtml = '';
    let chartSvg = '';

    if (this.activeTab === 'population') {
      kpiHtml =
        this.renderKpiCard(
          'Population',
          latest ? fmtShort(latest.population) : '—',
          samples.map((s) => s.population),
          '#60a5fa'
        ) +
        this.renderKpiCard(
          'Housing Cap',
          latest ? fmtShort(latest.housingCap) : '—',
          samples.map((s) => s.housingCap),
          '#a78bfa'
        ) +
        this.renderKpiCard(
          'Jobs',
          latest ? fmtShort(latest.jobs) : '—',
          samples.map((s) => s.jobs),
          '#fbbf24'
        ) +
        this.renderKpiCard(
          'Happiness',
          latest ? `${latest.happiness}%` : '—',
          samples.map((s) => s.happiness),
          '#4ade80',
          '%'
        );
      chartSvg = renderMultiSeriesChartSvg(
        samples,
        [
          { id: 'population', label: 'Population', color: '#60a5fa', pick: (s) => s.population, fillOpacity: 0.14 },
          { id: 'housingCap', label: 'Housing Cap', color: '#a78bfa', pick: (s) => s.housingCap, dashArray: '5 4' },
          { id: 'happiness', label: 'Happiness %', color: '#4ade80', pick: (s) => s.happiness, axis: 'right', unit: '%' },
        ],
        markers,
        {
          title: 'Population, Housing Capacity & Happiness',
          rightUnit: '%',
          selectedMarkerTick: this.selectedMarkerTick,
          selectedMarkerLabel: this.selectedMarkerLabel,
        }
      );
    } else if (this.activeTab === 'modal') {
      kpiHtml =
        this.renderKpiCard(
          'Bike & Walk',
          latest ? `${latest.modalActivePct}%` : '—',
          samples.map((s) => s.modalActivePct),
          '#34d399',
          '%'
        ) +
        this.renderKpiCard(
          'Mass Transit',
          latest ? `${latest.modalTransitPct}%` : '—',
          samples.map((s) => s.modalTransitPct),
          '#38bdf8',
          '%'
        ) +
        this.renderKpiCard(
          'Car & Highway',
          latest ? `${latest.modalCarPct}%` : '—',
          samples.map((s) => s.modalCarPct),
          '#f59e0b',
          '%'
        );
      chartSvg = renderStackedModalSplitSvg(samples, markers, {
        title: 'Commuter Modal Split (%)',
        selectedMarkerTick: this.selectedMarkerTick,
        selectedMarkerLabel: this.selectedMarkerLabel,
      });
    } else if (this.activeTab === 'treasury') {
      kpiHtml =
        this.renderKpiCard(
          'Treasury',
          latest ? `${fmtShort(latest.treasury)}🪙` : '—',
          samples.map((s) => s.treasury),
          '#facc15',
          '🪙'
        ) +
        this.renderKpiCard(
          'Tax Income',
          latest ? `${fmtShort(latest.taxIncome)}/t` : '—',
          samples.map((s) => s.taxIncome),
          '#4ade80',
          '🪙'
        ) +
        this.renderKpiCard(
          'Trade & Tourism',
          latest ? `${fmtShort(latest.tradeTourismIncome)}/t` : '—',
          samples.map((s) => s.tradeTourismIncome),
          '#38bdf8',
          '🪙'
        ) +
        this.renderKpiCard(
          'Net Cashflow',
          latest ? `${latest.netCashflow >= 0 ? '+' : ''}${fmtShort(latest.netCashflow)}/t` : '—',
          samples.map((s) => s.netCashflow),
          '#e5b454',
          '🪙'
        );
      chartSvg = renderMultiSeriesChartSvg(
        samples,
        [
          { id: 'taxIncome', label: 'Tax Income', color: '#4ade80', pick: (s) => s.taxIncome },
          { id: 'tradeTourismIncome', label: 'Trade/Tourism/Toll', color: '#38bdf8', pick: (s) => s.tradeTourismIncome },
          { id: 'totalExpenses', label: 'Total Upkeep', color: '#f87171', pick: (s) => s.totalExpenses, dashArray: '4 3' },
          { id: 'netCashflow', label: 'Net Cashflow', color: '#facc15', pick: (s) => s.netCashflow, fillOpacity: 0.12 },
        ],
        markers,
        {
          title: 'Treasury Revenue, Upkeep & Net Cashflow (per tick)',
          leftUnit: '🪙',
          selectedMarkerTick: this.selectedMarkerTick,
          selectedMarkerLabel: this.selectedMarkerLabel,
          startAtZero: true,
        }
      );
    } else {
      kpiHtml =
        this.renderKpiCard(
          'Net Carbon',
          latest ? `${latest.carbonEmissions > 0 ? '+' : ''}${fmtShort(latest.carbonEmissions)}/t` : '—',
          samples.map((s) => s.carbonEmissions),
          '#fb923c'
        ) +
        this.renderKpiCard(
          'Sea-Level Rise',
          latest ? `+${fmtShort(latest.seaLevelRise)} cm` : '—',
          samples.map((s) => s.seaLevelRise),
          '#38bdf8',
          ' cm'
        ) +
        this.renderKpiCard(
          'Faith',
          latest ? `${latest.faith}/${latest.maxFaith}` : '—',
          samples.map((s) => s.faith),
          '#c084fc'
        );
      chartSvg = renderMultiSeriesChartSvg(
        samples,
        [
          {
            id: 'carbonEmissions',
            label: 'Net Emissions (/t)',
            color: '#fb923c',
            pick: (s) => s.carbonEmissions,
            fillOpacity: 0.14,
          },
          {
            id: 'seaLevelRise',
            label: 'Sea-Level Rise (cm)',
            color: '#38bdf8',
            pick: (s) => s.seaLevelRise,
            axis: 'right',
            unit: ' cm',
          },
        ],
        markers,
        {
          title: 'Carbon Emissions vs. Global Sea-Level Rise',
          rightUnit: 'cm',
          selectedMarkerTick: this.selectedMarkerTick,
          selectedMarkerLabel: this.selectedMarkerLabel,
          startAtZero: true,
        }
      );
    }

    const impact =
      this.selectedMarkerTick !== null
        ? computePolicyImpactDelta(
            log,
            this.selectedMarkerTick,
            this.impactWindowSamples,
            this.selectedMarkerLabel ?? undefined
          )
        : null;

    this.bodyEl.innerHTML = `<div class="hc-panel-inner">
      <p class="hc-panel-desc">${escapeHtml(tabMeta.subtitle)}</p>
      <div class="hc-kpi-row">${kpiHtml}</div>
      <div class="hc-chart-box">${chartSvg}</div>
      ${this.renderMarkerBar(markers)}
      ${renderPolicyImpactCardHtml(impact)}
    </div>`;
  }
}
