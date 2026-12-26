/**
 * Pure, DOM-free SVG & table renderer for City Hall's Multi-Year City History chart.
 */
import {
  HISTORY_SAMPLE_TICKS,
  formatGameDate,
  formatTicksAsRealTime,
  seasonForMonth,
} from '../sim/calendar.ts';
import type { Civilization, HistorySample, Season } from '../types.ts';
import {
  HISTORY_CHART,
  HISTORY_MAX_POINTS,
  HISTORY_PLOT_H,
  axisTicks,
  formatAxisValue,
  historyPath,
  historyY,
  maxOf,
  niceCeil,
  thinIndices,
  type HoverValues,
} from './historyChartMath.ts';

function esc(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function historyDateLabel(s: HistorySample): string {
  const season = s.season ?? (s.month !== undefined ? seasonForMonth(s.month) : undefined);
  return season ? formatGameDate(s.year, season) : `Year ${s.year}`;
}

export function historyAgoLabel(s: HistorySample, nowTick: number): string {
  if (s.tick === undefined) return '';
  const ago = nowTick - s.tick;
  return ago <= 0 ? 'now' : `${formatTicksAsRealTime(ago)} ago`;
}

export interface CityHistoryChartViewInput {
  history: ReadonlyArray<HistorySample>;
  civs: ReadonlyArray<Pick<Civilization, 'population'>>;
  chosen: Pick<Civilization, 'population' | 'era' | 'gold'>;
  civName: string;
  paceYear: number;
  season: Season;
  totalTicks: number;
  yearLengthTicks: number;
  faith: number;
  liveDebt: number;
  liveLandVal: number;
  livePollution: number;
  liveTraffic: number;
  liveTransitPct: number;
  visibleSeries: ReadonlySet<string>;
}

export interface CityHistoryChartViewResult {
  key: string;
  svgHtml: string;
  caption: string;
  tbodyHtml: string;
  plotted: HistorySample[];
  seriesMap: Map<string, { vals: number[]; max: number }>;
  fallback: HoverValues;
}

export function buildCityHistoryChartView(input: CityHistoryChartViewInput): CityHistoryChartViewResult {
  const {
    history,
    civs,
    chosen,
    civName,
    paceYear,
    season,
    totalTicks,
    yearLengthTicks,
    faith,
    liveDebt,
    liveLandVal,
    livePollution,
    liveTraffic,
    liveTransitPct,
    visibleSeries,
  } = input;

  const livePoint: HistorySample = {
    year: paceYear,
    season,
    tick: totalTicks,
    totalPop: civs.reduce((s, c) => s + c.population, 0),
    chosenPop: chosen.population,
    faith: Math.round(faith),
    avgEra: chosen.era,
    gold: Math.round(chosen.gold),
    landValue: liveLandVal,
    pollution: livePollution,
    traffic: liveTraffic,
    transit: liveTransitPct,
    bondDebt: liveDebt,
  };

  const raw = history.slice(-24);
  const lastRaw = raw[raw.length - 1];
  const lastIsLive =
    lastRaw !== undefined &&
    (lastRaw.tick !== undefined ? lastRaw.tick === totalTicks : lastRaw.year === paceYear);
  const samples: HistorySample[] =
    raw.length >= 2
      ? [...raw, ...(lastIsLive ? [] : [livePoint])]
      : [
          {
            ...livePoint,
            tick: Math.max(0, totalTicks - HISTORY_SAMPLE_TICKS),
            chosenPop: Math.max(6, chosen.population - 2),
            gold: Math.max(20, Math.round(chosen.gold * 0.9)),
          },
          livePoint,
        ];
  const plotted =
    samples.length > HISTORY_MAX_POINTS ? thinIndices(samples.length).map((i) => samples[i]) : samples;

  const { W, H, padL, padR, padT } = HISTORY_CHART;
  const plotH = HISTORY_PLOT_H;
  const n = plotted.length;

  const popVals = new Array<number>(n);
  const goldVals = new Array<number>(n);
  const lvVals = new Array<number>(n);
  const pollVals = new Array<number>(n);
  const trafficVals = new Array<number>(n);
  const transitVals = new Array<number>(n);
  const debtVals = new Array<number>(n);
  let rawMaxPop = 25;
  let rawMaxGold = 60;
  for (let i = 0; i < n; i++) {
    const sm = plotted[i];
    const pop = sm.chosenPop;
    const gold = sm.gold ?? 40;
    const debt = sm.bondDebt ?? liveDebt;
    popVals[i] = pop;
    goldVals[i] = gold;
    lvVals[i] = sm.landValue ?? liveLandVal;
    pollVals[i] = sm.pollution ?? livePollution;
    trafficVals[i] = sm.traffic ?? liveTraffic;
    transitVals[i] = sm.transit ?? liveTransitPct;
    debtVals[i] = debt;
    if (pop > rawMaxPop) rawMaxPop = pop;
    const g = gold > debt ? gold : debt;
    if (g > rawMaxGold) rawMaxGold = g;
  }
  const maxPop = niceCeil(maxOf(popVals, rawMaxPop));
  const maxGold = niceCeil(rawMaxGold);

  const startYr = historyDateLabel(plotted[0]);
  const endYr = historyDateLabel(plotted[n - 1]);
  const spanAgo = historyAgoLabel(plotted[0], totalTicks);
  const titleText = `${civName} Trends (${startYr} – ${endYr}): Pop ${chosen.population}, Gold ${Math.round(chosen.gold)}, Transit ${liveTransitPct}%, Debt ${liveDebt}`;

  const show = (id: string) => visibleSeries.has(id);
  const seriesDefs: Array<[string, string, string, string, number, number[], number, string]> = [
    ['pop', `Pop ${chosen.population}`, 'Population', '#4ade80', 0, popVals, maxPop, 'stroke-width="2.4" stroke-linecap="round"'],
    ['gold', `Gold ${Math.round(chosen.gold)}`, 'Gold', '#fbbf24', 70, goldVals, maxGold, 'stroke-width="2.2" stroke-linecap="round"'],
    ['lv', `LV ${liveLandVal}`, 'Land value (out of 100)', '#38bdf8', 152, lvVals, 100, 'stroke-width="2.0" stroke-linecap="round"'],
    ['poll', `Smog ${livePollution}`, 'Smog (out of 100)', '#f97316', 210, pollVals, 100, 'stroke-width="1.8" stroke-dasharray="4,3"'],
    ['traffic', `Trf ${liveTraffic}%`, 'Traffic jam level', '#ef4444', 278, trafficVals, 100, 'stroke-width="1.6" stroke-dasharray="2,2"'],
    ['transit', `Trn ${liveTransitPct}%`, 'Transit use', '#22d3ee', 344, transitVals, 100, 'stroke-width="1.8"'],
    ['debt', `Debt ${liveDebt}`, 'Bond debt', '#c084fc', 416, debtVals, maxGold, 'stroke-width="1.6" stroke-dasharray="5,2"'],
  ];

  const percentShown = seriesDefs.some((d) => d[6] === 100 && show(d[0]));
  const countDef = seriesDefs.find((d) => d[6] !== 100 && show(d[0]));
  const axisTop = percentShown || !countDef ? 100 : countDef[6];
  const axisColor = percentShown || !countDef ? '#94a3b8' : countDef[3];

  const keyParts: Array<string | number> = [civName, titleText, spanAgo, endYr, [...visibleSeries].sort().join(','), n];
  for (const d of seriesDefs) keyParts.push(d[1], d[5].join(','));
  const key = keyParts.join('|');

  const seriesMap = new Map<string, { vals: number[]; max: number }>();
  const paths: string[] = [];
  const dotMarkup: string[] = [];
  for (const [k, , , color, , vals, max, style] of seriesDefs) {
    if (!show(k)) continue;
    seriesMap.set(k, { vals, max });
    paths.push(`<path d="${historyPath(vals, max)}" fill="none" stroke="${color}" ${style} />`);
    dotMarkup.push(`<circle data-dot="${k}" r="3" cx="${padL}" cy="${padT + plotH}" fill="${color}" stroke="#0f172a" stroke-width="1" />`);
  }
  const gridLines = axisTicks(axisTop, 2)
    .map((v) => {
      const y = historyY(v, axisTop);
      const base = v === 0;
      return (
        `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="${base ? '#475569' : '#334155'}"${base ? '' : ' stroke-dasharray="3,3"'} />` +
        `<text x="${padL - 4}" y="${y + 3}" fill="${axisColor}" font-size="9" text-anchor="end">${esc(formatAxisValue(v))}</text>`
      );
    })
    .join('');
  const legend = seriesDefs
    .map(
      ([k, label, fullName, color, ox]) =>
        `<text x="${padL + ox}" y="14" fill="${color}" opacity="${show(k) ? '1' : '0.35'}" font-size="10.5" font-weight="600" style="cursor:pointer" data-series="${k}" tabindex="0" role="button" aria-pressed="${show(k)}" aria-label="${esc(`${fullName}: ${show(k) ? 'shown' : 'hidden'}. Press Enter to ${show(k) ? 'hide' : 'show'}.`)}"><title>${esc(fullName)}</title>● ${esc(label)}</text>`
    )
    .join('');
  const svgHtml =
    `<title>${esc(titleText)}</title>` +
    gridLines +
    paths.join('') +
    `<g data-cursor visibility="hidden" pointer-events="none"><line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#e2e8f0" stroke-opacity="0.6" />${dotMarkup.join('')}</g>` +
    legend +
    `<text x="${padL}" y="${H - 6}" fill="#94a3b8" font-size="10">${esc(spanAgo || startYr)}</text>` +
    `<text x="${W - padR}" y="${H - 6}" fill="#94a3b8" font-size="10" text-anchor="end">${esc(endYr)}</text>`;

  const firstTick = samples[0]?.tick;
  const spanTicks = firstTick !== undefined ? Math.max(0, totalTicks - firstTick) : 0;
  const seasonTicks = Math.floor(yearLengthTicks / 4);
  const seasonNote =
    spanTicks > 0 && spanTicks < seasonTicks
      ? ` · Covers ${formatTicksAsRealTime(spanTicks)} of play; one season lasts ${formatTicksAsRealTime(seasonTicks)}.`
      : '';
  const caption = `Showing ${samples.length} checkpoints (${startYr}${spanAgo ? `, ${spanAgo}` : ''} – ${endYr}) for ${civName}${seasonNote} · Hover the graph to read a checkpoint; click or press Enter on a legend item to show or hide it.`;

  const recentRows = samples.slice(-5).reverse();
  const tbodyHtml = recentRows
    .map(
      (s) => `<tr>
          <th scope="row">${esc(historyDateLabel(s))}${s.tick !== undefined && s.tick !== totalTicks ? `<div class="insp-k">${esc(historyAgoLabel(s, totalTicks))}</div>` : ''}</th>
          <td>${s.chosenPop}</td>
          <td>${s.gold ?? Math.round(chosen.gold)}🪙</td>
          <td>${s.landValue ?? liveLandVal} LV</td>
          <td>${s.pollution ?? livePollution} smog · ${s.traffic ?? liveTraffic}% trf</td>
        </tr>`
    )
    .join('');

  return {
    key,
    svgHtml,
    caption,
    tbodyHtml,
    plotted,
    seriesMap,
    fallback: {
      chosenPop: chosen.population,
      gold: Math.round(chosen.gold),
      landValue: liveLandVal,
      pollution: livePollution,
      traffic: liveTraffic,
      transit: liveTransitPct,
      bondDebt: liveDebt,
    },
  };
}
