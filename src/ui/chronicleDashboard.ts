/**
 * City Chronicle "Trends" tab: multi-year charts built from `WorldState.yearLedger` (one row per pace year) with the
 * ordinance / scenario markers from `WorldState.yearEvents`.
 *
 * Pure string builders (no DOM), dependency-free inline SVG, so they are cheap to unit test and safe to cache by key.
 * Every chart is an `<svg role="img">` with a plain-language `aria-label`, and the numbers are also in a text line
 * under the chart, so the data never depends on seeing the drawing.
 */
import type { YearEvent, YearRecord } from '../types.ts';
import { YEAR_LEDGER_MAX } from '../sim/calendar.ts';

export interface TrendMetric {
  id: string;
  label: string;
  unit: string;
  pick: (r: YearRecord) => number;
  color: string;
  /** Which direction counts as an improvement, for the green/red change arrow. */
  better: 'up' | 'down';
}

export const TREND_METRICS: readonly TrendMetric[] = [
  { id: 'pop', label: 'Population', unit: '', pick: (r) => r.pop, color: '#6fd3ff', better: 'up' },
  { id: 'gold', label: 'Treasury', unit: '🪙', pick: (r) => r.gold, color: '#ffd166', better: 'up' },
  { id: 'health', label: 'Citizen Health', unit: '%', pick: (r) => r.health, color: '#7be08a', better: 'up' },
  { id: 'landValue', label: 'Land Value', unit: '', pick: (r) => r.landValue, color: '#c79bff', better: 'up' },
  { id: 'pollution', label: 'Smog', unit: '', pick: (r) => r.pollution, color: '#b0b7c3', better: 'down' },
  { id: 'traffic', label: 'Traffic', unit: '', pick: (r) => r.traffic, color: '#ff9f6b', better: 'down' },
  { id: 'transit', label: 'Transit Share', unit: '%', pick: (r) => r.transitPct, color: '#5ee0c8', better: 'up' },
  { id: 'visitors', label: 'Visitors', unit: '', pick: (r) => r.visitors, color: '#ff7eb6', better: 'up' },
];

const W = 220;
const H = 96;
/** Left gutter holds the y-axis tick labels so they never sit on top of the line. */
const PAD_L = 30;
const PAD_R = 8;
const PAD_T = 16;
const PAD_B = 16;
/** Closest two marker flags may sit before they are merged into one "flag x N". */
const MARK_GAP = 16;
const AXIS_TEXT = '#a9b4c2';

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Short player-facing number: whole numbers from 10 up, a decimal or two for small values, k from 10,000. */
const nf = (n: number): string => {
  const a = Math.abs(n);
  if (a >= 10000) return `${(n / 1000).toFixed(1)}k`;
  if (a >= 10) return String(Math.round(n));
  if (a >= 1) return String(Math.round(n * 10) / 10);
  const r = Math.round(n * 100) / 100;
  return String(r === 0 ? 0 : r);
};

/** Coordinates to one decimal, without toFixed's trailing zeros. */
const c1 = (n: number): number => Math.round(n * 10) / 10;

export interface TrendPoint {
  /** The pace year of the point. */
  at: number;
  value: number;
}

export function metricSeries(ledger: readonly YearRecord[], m: TrendMetric): TrendPoint[] {
  const out: TrendPoint[] = [];
  for (const r of ledger) {
    const v = m.pick(r);
    if (Number.isFinite(v)) out.push({ at: r.paceYear, value: v });
  }
  return out;
}

export interface NiceAxis {
  min: number;
  max: number;
  step: number;
}

/** A y-axis whose ends and gridlines fall on round numbers (1, 2 or 5 times a power of ten), at most 4 intervals. */
export function niceAxis(lo: number, hi: number): NiceAxis {
  if (!(hi > lo)) {
    const pad = Math.max(1, Math.abs(lo) * 0.1);
    lo -= pad;
    hi += pad;
  }
  const mag = Math.pow(10, Math.floor(Math.log10((hi - lo) / 3)));
  const mults = [1, 2, 5, 10, 20, 50];
  let step = mag;
  let min = lo;
  let max = hi;
  for (const k of mults) {
    step = mag * k;
    min = Math.floor(lo / step + 1e-9) * step;
    max = Math.ceil(hi / step - 1e-9) * step;
    if (Math.round((max - min) / step) <= 4) break;
  }
  return { min, max, step };
}

function tickLabel(v: number, step: number): string {
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(Math.abs(v) % 1_000_000 === 0 ? 0 : 1)}M`;
  if (Math.abs(v) >= 10000) return `${(v / 1000).toFixed(Math.abs(v) % 1000 === 0 ? 0 : 1)}k`;
  const decimals = step >= 1 ? 0 : Math.min(3, Math.ceil(-Math.log10(step) - 1e-9));
  const t = v.toFixed(decimals);
  return Number(t) === 0 ? (0).toFixed(decimals) : t;
}

/**
 * Marker flags for the chart's years. Flags that would touch (a 40-year chart is only ~5px a year) are merged into one
 * flag with a count, and flags near the edges are anchored inward so they are never clipped.
 */
function renderEventMarks(events: readonly YearEvent[], y0: number, y1: number, baseY: number): string {
  if (events.length === 0) return '';
  const xAt = (year: number): number =>
    y1 === y0 ? (PAD_L + W - PAD_R) / 2 : PAD_L + ((year - y0) / (y1 - y0)) * (W - PAD_L - PAD_R);
  const byYear = new Map<number, YearEvent[]>();
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.paceYear < y0 || e.paceYear > y1 + 1) continue;
    const bucket = Math.min(e.paceYear, y1);
    const list = byYear.get(bucket);
    if (list) list.push(e);
    else byYear.set(bucket, [e]);
  }
  if (byYear.size === 0) return '';
  const years = Array.from(byYear.keys()).sort((a, b) => a - b);
  let out = '';
  let i = 0;
  while (i < years.length) {
    const x0 = xAt(years[i]);
    const group: YearEvent[] = [...byYear.get(years[i])!];
    i++;
    while (i < years.length && xAt(years[i]) - x0 < MARK_GAP) {
      for (const e of byYear.get(years[i])!) group.push(e);
      i++;
    }
    const first = group[0];
    const flag = first.kind === 'scenario' ? '🏆' : first.kind === 'council' ? '🏛' : '📜';
    const label = group.length > 1 ? `${flag}×${group.length}` : flag;
    const tip = group.map((e) => `Year ${e.paceYear}: ${e.text}`).join('\n');
    const anchor = x0 > W - PAD_R - 10 ? 'end' : x0 < PAD_L + 6 ? 'start' : 'middle';
    const x = c1(x0);
    out += `<g class="trend-mark"><line x1="${x}" x2="${x}" y1="${PAD_T}" y2="${baseY}" stroke="#e8edf3" stroke-opacity="0.45" stroke-dasharray="2 2"/><text x="${x}" y="${PAD_T - 4}" font-size="9" fill="#e8edf3" text-anchor="${anchor}">${label}</text><title>${esc(tip)}</title></g>`;
  }
  return out;
}

/** One chart card: title, latest value with its change since the first year, the SVG, and a text summary. */
export function renderTrendChart(
  m: TrendMetric,
  ledger: readonly YearRecord[],
  events: readonly YearEvent[],
  precomputedMarks?: string
): string {
  // One pass for the first / last point and the range; no intermediate point array.
  let count = 0;
  let firstAt = 0;
  let firstV = 0;
  let lastAt = 0;
  let lastV = 0;
  let rawLo = Infinity;
  let rawHi = -Infinity;
  for (let i = 0; i < ledger.length; i++) {
    const r = ledger[i];
    const v = m.pick(r);
    if (!Number.isFinite(v)) continue;
    if (count === 0) {
      firstAt = r.paceYear;
      firstV = v;
    }
    count++;
    lastAt = r.paceYear;
    lastV = v;
    if (v < rawLo) rawLo = v;
    if (v > rawHi) rawHi = v;
  }
  if (count === 0) return '';
  const delta = lastV - firstV;
  const improved = m.better === 'up' ? delta > 0 : delta < 0;
  const worse = m.better === 'up' ? delta < 0 : delta > 0;
  const arrow = delta === 0 ? '→' : delta > 0 ? '▲' : '▼';
  const cls = improved ? 'good' : worse ? 'bad' : 'flat';

  // Counts and percentages that stay in the lower part of their range start the axis at zero, so a 5% wobble does
  // not look like a collapse. Otherwise zoom to the data.
  let wantLo = rawLo;
  let wantHi = rawHi;
  if (rawLo >= 0 && rawHi > 0 && rawLo <= rawHi * 0.4) wantLo = 0;
  else if (rawHi <= 0 && rawLo < 0 && rawHi >= rawLo * 0.4) wantHi = 0;
  const axis = niceAxis(wantLo, wantHi);
  const lo = axis.min;
  const hi = axis.max;
  const span = hi - lo;
  const y0 = firstAt;
  const y1 = lastAt;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;
  const baseY = H - PAD_B;
  const xAt = (year: number): number => (y1 === y0 ? PAD_L + plotW / 2 : PAD_L + ((year - y0) / (y1 - y0)) * plotW);
  const yAt = (v: number): number => PAD_T + (1 - (v - lo) / span) * plotH;

  // Gridlines + tick labels at the round numbers; the zero line is drawn stronger when the data crosses it.
  let grid = '';
  const nTicks = Math.round(span / axis.step);
  for (let k = 0; k <= nTicks; k++) {
    const tv = lo + k * axis.step;
    const ty = c1(yAt(tv));
    const isZero = Math.abs(tv) < axis.step * 1e-6;
    const stroke = isZero && lo < 0 ? '#7c8a9b' : k === 0 ? '#3a4656' : '#242d39';
    grid += `<line x1="${PAD_L}" x2="${W - PAD_R}" y1="${ty}" y2="${ty}" stroke="${stroke}" stroke-width="0.8"/><text x="${PAD_L - 3}" y="${c1(ty + 2.5)}" font-size="7.5" fill="${AXIS_TEXT}" text-anchor="end">${tickLabel(tv, axis.step)}</text>`;
  }

  // Line, dots and tooltips in a single walk.
  const showDots = count <= 12;
  let line = '';
  let dots = '';
  let n = 0;
  let firstX = 0;
  let lastX = 0;
  let lastY = 0;
  for (let i = 0; i < ledger.length; i++) {
    const r = ledger[i];
    const v = m.pick(r);
    if (!Number.isFinite(v)) continue;
    lastX = c1(xAt(r.paceYear));
    lastY = c1(yAt(v));
    if (n === 0) firstX = lastX;
    line += `${n === 0 ? 'M' : 'L'}${lastX},${lastY} `;
    n++;
    // Past 12 points the dots would clutter the line, but every year still gets a hover target.
    if (n < count) {
      dots += `<circle cx="${lastX}" cy="${lastY}" r="${showDots ? 2.2 : 3}" fill="${m.color}"${showDots ? '' : ' fill-opacity="0"'}><title>Y${r.paceYear}: ${nf(v)}${esc(m.unit)}</title></circle>`;
    }
  }
  line = line.trimEnd();
  const zeroY = c1(yAt(Math.min(hi, Math.max(lo, 0))));
  const area =
    count > 1 ? `<path d="${line} L${lastX},${zeroY} L${firstX},${zeroY} Z" fill="${m.color}" opacity="0.14"/>` : '';
  const lastDot = `<circle cx="${lastX}" cy="${lastY}" r="3.2" fill="${m.color}" stroke="#0b0f14" stroke-width="1"><title>Y${lastAt}: ${nf(lastV)}${esc(m.unit)}</title></circle>`;
  // Latest value written next to its dot: below it when the dot is in the upper half (the marker flags live up top).
  const below = lastY < PAD_T + plotH / 2;
  const endLabel = `<text x="${c1(lastX - 5)}" y="${c1(below ? lastY + 11 : lastY - 6)}" font-size="8.5" font-weight="700" fill="${m.color}" text-anchor="end" stroke="#0b0f14" stroke-width="2.5" paint-order="stroke" stroke-linejoin="round">${nf(lastV)}${esc(m.unit)}</text>`;

  const marks = precomputedMarks !== undefined ? precomputedMarks : renderEventMarks(events, y0, y1, baseY);
  const years = `<text x="${PAD_L}" y="${H - 3}" font-size="8" fill="${AXIS_TEXT}">Y${y0}</text><text x="${W - PAD_R}" y="${H - 3}" font-size="8" fill="${AXIS_TEXT}" text-anchor="end">Y${y1}</text>`;
  const desc =
    count === 1
      ? `${m.label}: ${nf(lastV)}${m.unit} in year ${lastAt}.`
      : `${m.label} went from ${nf(firstV)}${m.unit} in year ${y0} to ${nf(lastV)}${m.unit} in year ${y1}, ${
          delta === 0 ? 'unchanged' : delta > 0 ? 'up' : 'down'
        } ${nf(Math.abs(delta))}${m.unit}. Range ${nf(rawLo)} to ${nf(rawHi)}.`;

  return `<figure class="trend-card" data-metric="${m.id}">
    <figcaption><span class="trend-name">${esc(m.label)}</span><span class="trend-now">${nf(lastV)}${esc(m.unit)} <span class="trend-delta ${cls}">${arrow} ${nf(Math.abs(delta))}</span></span></figcaption>
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(desc)}" class="trend-svg" focusable="false">
      ${grid}${area}<path d="${line}" fill="none" stroke="${m.color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>
      ${dots}${lastDot}${endLabel}${marks}${years}
    </svg>
    <p class="trend-desc">${esc(desc)}</p>
  </figure>`;
}

/** The whole Trends tab body. */
export function renderTrendsPanel(ledger: readonly YearRecord[], events: readonly YearEvent[]): string {
  if (ledger.length === 0) {
    return `<p class="trend-empty">Trends appear after your city's first full year. Each chart gets a point at every year-end, up to ${YEAR_LEDGER_MAX} years, and 📜 marks the ordinances you enact.</p>`;
  }
  const sharedMarks = renderEventMarks(events, ledger[0].paceYear, ledger[ledger.length - 1].paceYear, H - PAD_B);
  let cards = '';
  for (let i = 0; i < TREND_METRICS.length; i++) cards += renderTrendChart(TREND_METRICS[i], ledger, events, sharedMarks);
  const key = ledger.length === 1 ? 'one year recorded' : `${ledger.length} years recorded`;
  const legend = `<p class="trend-legend">${key} · 📜 ordinance · 🏛 council · 🏆 scenario</p>`;
  return `${legend}<div class="trend-grid">${cards}</div>`;
}

/**
 * Cache key: the panel only needs redrawing when a year closes or an event is added. O(1): it reads the first and
 * last rows and the last event, never walks the ledger. Finished rows do not change, so the newest row's figures plus
 * the count and year span identify the whole series.
 */
export function trendsKey(ledger: readonly YearRecord[], events: readonly YearEvent[]): string {
  const n = ledger.length;
  const f = ledger[0];
  const l = ledger[n - 1];
  const e = events[events.length - 1];
  const row = l ? `${l.paceYear}:${l.pop}:${l.gold}:${l.health}:${l.landValue}:${l.pollution}:${l.traffic}:${l.transitPct}:${l.visitors}` : '';
  return `${n}:${f?.paceYear ?? 0}:${row}|${events.length}:${e?.paceYear ?? 0}:${e?.kind ?? ''}:${e?.text ?? ''}`;
}
