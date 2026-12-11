/**
 * Pure maths for the City History chart in the City Hall dialog (no DOM, so it can be unit tested).
 * `modals.ts` owns the drawing; this file owns the scales, the axis ticks, the sample thinning and the hover text.
 */

/** Chart geometry in SVG user units (the `viewBox` is 560 x 156). */
export const HISTORY_CHART = {
  W: 560,
  H: 156,
  padL: 36,
  padR: 16,
  padT: 26,
  padB: 22,
} as const;

export const HISTORY_PLOT_W = HISTORY_CHART.W - HISTORY_CHART.padL - HISTORY_CHART.padR;
export const HISTORY_PLOT_H = HISTORY_CHART.H - HISTORY_CHART.padT - HISTORY_CHART.padB;

/** Never draw more points than this: past it the line has more vertices than the plot has useful pixels. */
export const HISTORY_MAX_POINTS = 240;

/** Round a positive maximum up to a "nice" axis top (1, 2, 2.5, 5 times a power of ten). 0 or less gives 1. */
export function niceCeil(max: number): number {
  if (!Number.isFinite(max) || max <= 0) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(max)));
  const f = max / pow;
  const step = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return step * pow;
}

/** Gridline values from 0 to `top`, `parts` equal steps (so 3 parts gives 4 values). */
export function axisTicks(top: number, parts = 2): number[] {
  const out: number[] = [];
  for (let i = 0; i <= parts; i++) out.push((top * i) / parts);
  return out;
}

/** Short axis label: 1200 -> "1.2k", 25 -> "25", 2.5 -> "2.5". */
export function formatAxisValue(v: number): string {
  const a = Math.abs(v);
  if (a >= 1_000_000) return `${trim(v / 1_000_000)}M`;
  if (a >= 1000) return `${trim(v / 1000)}k`;
  return trim(v);
}

function trim(v: number): string {
  return String(Math.round(v * 10) / 10);
}

/** X position (SVG units) of sample `idx` out of `count`. */
export function historyX(idx: number, count: number): number {
  return HISTORY_CHART.padL + (idx / Math.max(1, count - 1)) * HISTORY_PLOT_W;
}

/** Y position (SVG units) of a value on a 0..maxVal scale; values are clamped into the plot. */
export function historyY(v: number, maxVal: number): number {
  const clamped = Math.max(0, Math.min(maxVal, v));
  return HISTORY_CHART.padT + HISTORY_PLOT_H - (clamped / maxVal) * HISTORY_PLOT_H;
}

/** SVG path for one series. Builds an array and joins once; no string concatenation in the loop. */
export function historyPath(vals: readonly number[], maxVal: number): string {
  const parts = new Array<string>(vals.length);
  for (let i = 0; i < vals.length; i++) {
    parts[i] = `${i === 0 ? 'M' : 'L'}${historyX(i, vals.length).toFixed(1)},${historyY(vals[i], maxVal).toFixed(1)}`;
  }
  return parts.join(' ');
}

/**
 * Which indexes to keep when there are far more samples than the chart can show: evenly spread, always including
 * the first and the latest sample. Returns every index when `count <= maxPoints`.
 */
export function thinIndices(count: number, maxPoints = HISTORY_MAX_POINTS): number[] {
  if (count <= 0) return [];
  if (maxPoints < 2 || count <= maxPoints) return Array.from({ length: count }, (_, i) => i);
  const out: number[] = [];
  const stride = (count - 1) / (maxPoints - 1);
  let prev = -1;
  for (let i = 0; i < maxPoints; i++) {
    const idx = i === maxPoints - 1 ? count - 1 : Math.round(i * stride);
    if (idx !== prev) out.push(idx);
    prev = idx;
  }
  return out;
}

/** Which sample the pointer is over, from its x on screen. Clamps to the first/last sample. */
export function pickHistoryIndex(clientX: number, rectLeft: number, rectWidth: number, count: number): number {
  if (count < 1 || rectWidth <= 0) return -1;
  const svgX = ((clientX - rectLeft) / rectWidth) * HISTORY_CHART.W;
  const frac = Math.max(0, Math.min(1, (svgX - HISTORY_CHART.padL) / HISTORY_PLOT_W));
  return Math.round(frac * (count - 1));
}

/** Largest value of each pick in one pass (the chart needs two maxima over the same samples). */
export function maxOf(values: readonly number[], floor: number): number {
  let m = floor;
  for (let i = 0; i < values.length; i++) if (values[i] > m) m = values[i];
  return m;
}

export interface HoverValues {
  chosenPop: number;
  gold: number;
  landValue: number;
  pollution: number;
  traffic: number;
  transit: number;
  bondDebt: number;
}

/** Plain-language hover line for one sample. */
export function historyHoverText(when: string, ago: string, v: HoverValues): string {
  return `${when}${ago ? ` (${ago})` : ''}: Population ${v.chosenPop} · Gold ${v.gold}🪙 · Land value ${v.landValue} · Smog ${v.pollution} · Traffic ${v.traffic}% · Transit ${v.transit}% · Debt ${v.bondDebt}🪙`;
}
