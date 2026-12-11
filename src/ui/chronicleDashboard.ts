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
const H = 84;
const PAD_L = 6;
const PAD_R = 6;
const PAD_T = 16;
const PAD_B = 16;

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

const nf = (n: number): string => (Math.abs(n) >= 10000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n)));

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

function renderEventMarks(events: readonly YearEvent[], y0: number, y1: number, baseY: number): string {
  const xAt = (year: number): number =>
    y1 === y0 ? W / 2 : PAD_L + ((year - y0) / (y1 - y0)) * (W - PAD_L - PAD_R);
  const byYear = new Map<number, YearEvent[]>();
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.paceYear < y0 || e.paceYear > y1 + 1) continue;
    const bucket = Math.min(e.paceYear, y1);
    const list = byYear.get(bucket);
    if (list) list.push(e);
    else byYear.set(bucket, [e]);
  }
  let out = '';
  for (const [yr, list] of byYear.entries()) {
    const x = xAt(yr).toFixed(1);
    const first = list[0];
    const flag = first.kind === 'scenario' ? '🏆' : first.kind === 'council' ? '🏛' : '📜';
    const label = list.length > 1 ? `${flag}×${list.length}` : flag;
    const tip = list.map((e) => `Year ${e.paceYear}: ${e.text}`).join('\n');
    out += `<g class="trend-mark"><line x1="${x}" x2="${x}" y1="${PAD_T}" y2="${baseY}" stroke="#e8edf3" stroke-opacity="0.45" stroke-dasharray="2 2"/><text x="${x}" y="${PAD_T - 4}" font-size="8" text-anchor="middle">${label}</text><title>${esc(tip)}</title></g>`;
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
  const pts = metricSeries(ledger, m);
  if (pts.length === 0) return '';
  const first = pts[0];
  const last = pts[pts.length - 1];
  const delta = last.value - first.value;
  const improved = m.better === 'up' ? delta > 0 : delta < 0;
  const worse = m.better === 'up' ? delta < 0 : delta > 0;
  const arrow = delta === 0 ? '→' : delta > 0 ? '▲' : '▼';
  const cls = improved ? 'good' : worse ? 'bad' : 'flat';

  let rawLo = pts[0].value;
  let rawHi = pts[0].value;
  for (let i = 1; i < pts.length; i++) {
    const v = pts[i].value;
    if (v < rawLo) rawLo = v;
    if (v > rawHi) rawHi = v;
  }
  const lo = rawHi === rawLo ? rawLo - 1 : rawLo;
  const hi = rawHi === rawLo ? rawHi + 1 : rawHi;
  const y0 = first.at;
  const y1 = last.at;
  const xAt = (year: number): number =>
    y1 === y0 ? W / 2 : PAD_L + ((year - y0) / (y1 - y0)) * (W - PAD_L - PAD_R);
  const yAt = (v: number): number => PAD_T + (1 - (v - lo) / (hi - lo)) * (H - PAD_T - PAD_B);

  const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(p.at).toFixed(1)},${yAt(p.value).toFixed(1)}`).join(' ');
  const baseY = H - PAD_B;
  const area =
    pts.length > 1
      ? `<path d="${line} L${xAt(last.at).toFixed(1)},${baseY} L${xAt(first.at).toFixed(1)},${baseY} Z" fill="${m.color}" opacity="0.14"/>`
      : '';
  const dots =
    pts.length <= 12
      ? pts
          .map(
            (p) =>
              `<circle cx="${xAt(p.at).toFixed(1)}" cy="${yAt(p.value).toFixed(1)}" r="2.2" fill="${m.color}"><title>Y${p.at}: ${nf(p.value)}${esc(m.unit)}</title></circle>`
          )
          .join('')
      : '';
  const lastDot = `<circle cx="${xAt(last.at).toFixed(1)}" cy="${yAt(last.value).toFixed(1)}" r="3.2" fill="${m.color}" stroke="#0b0f14" stroke-width="1"><title>Y${last.at}: ${nf(last.value)}${esc(m.unit)}</title></circle>`;

  const marks = precomputedMarks !== undefined ? precomputedMarks : renderEventMarks(events, y0, y1, baseY);

  const yLabels = `<text x="${PAD_L + 1}" y="${PAD_T + 7}" font-size="7" fill="#7c8a9b" opacity="0.75">${nf(rawHi)}</text><text x="${PAD_L + 1}" y="${baseY - 2}" font-size="7" fill="#7c8a9b" opacity="0.75">${nf(rawLo)}</text>`;
  const axis = `${yLabels}<text x="${PAD_L}" y="${H - 3}" font-size="8" fill="#9aa5b4">Y${y0}</text><text x="${W - PAD_R}" y="${H - 3}" font-size="8" fill="#9aa5b4" text-anchor="end">Y${y1}</text>`;
  const desc =
    pts.length === 1
      ? `${m.label}: ${nf(last.value)}${m.unit} in year ${last.at}.`
      : `${m.label} went from ${nf(first.value)}${m.unit} in year ${y0} to ${nf(last.value)}${m.unit} in year ${y1}, ${
          delta === 0 ? 'unchanged' : delta > 0 ? 'up' : 'down'
        } ${nf(Math.abs(delta))}${m.unit}. Range ${nf(rawLo)} to ${nf(rawHi)}.`;

  return `<figure class="trend-card" data-metric="${m.id}">
    <figcaption><span class="trend-name">${esc(m.label)}</span><span class="trend-now">${nf(last.value)}${esc(m.unit)} <span class="trend-delta ${cls}">${arrow} ${nf(Math.abs(delta))}</span></span></figcaption>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(desc)}" class="trend-svg">
      <line x1="${PAD_L}" x2="${W - PAD_R}" y1="${baseY}" y2="${baseY}" stroke="#2a3340"/>
      ${area}<path d="${line}" fill="none" stroke="${m.color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>
      ${dots}${lastDot}${marks}${axis}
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
  const cards = TREND_METRICS.map((m) => renderTrendChart(m, ledger, events, sharedMarks)).filter(Boolean).join('');
  const key = ledger.length === 1 ? 'one year recorded' : `${ledger.length} years recorded`;
  const legend = `<p class="trend-legend">${key} · 📜 ordinance · 🏛 council · 🏆 scenario</p>`;
  return `${legend}<div class="trend-grid">${cards}</div>`;
}

/** Cache key: the panel only needs redrawing when a year closes or an event is added. */
export function trendsKey(ledger: readonly YearRecord[], events: readonly YearEvent[]): string {
  const last = ledger[ledger.length - 1];
  const lastEv = events[events.length - 1];
  return `${ledger.length}:${last?.paceYear ?? 0}:${last?.pop ?? 0}:${events.length}:${lastEv?.paceYear ?? 0}:${lastEv?.text ?? ''}`;
}
