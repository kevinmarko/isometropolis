import { describe, expect, it } from 'vitest';
import {
  HISTORY_CHART,
  HISTORY_PLOT_W,
  axisTicks,
  formatAxisValue,
  historyHoverText,
  historyPath,
  historyX,
  historyY,
  maxOf,
  niceCeil,
  pickHistoryIndex,
  thinIndices,
} from '../ui/historyChartMath.ts';

describe('historyChartMath', () => {
  it('rounds axis tops up to nice values', () => {
    expect(niceCeil(25)).toBe(25);
    expect(niceCeil(26)).toBe(50);
    expect(niceCeil(60)).toBe(100);
    expect(niceCeil(101)).toBe(200);
    expect(niceCeil(1234)).toBe(2000);
    expect(niceCeil(0)).toBe(1);
    expect(niceCeil(NaN)).toBe(1);
    for (const v of [1, 7, 19, 33, 99, 480, 5000, 73210]) expect(niceCeil(v)).toBeGreaterThanOrEqual(v);
  });

  it('builds even ticks and compact labels', () => {
    expect(axisTicks(100)).toEqual([0, 50, 100]);
    expect(axisTicks(250, 5)).toEqual([0, 50, 100, 150, 200, 250]);
    expect(formatAxisValue(25)).toBe('25');
    expect(formatAxisValue(2.5)).toBe('2.5');
    expect(formatAxisValue(1200)).toBe('1.2k');
    expect(formatAxisValue(2_500_000)).toBe('2.5M');
  });

  it('maps samples into the plot and clamps values', () => {
    expect(historyX(0, 10)).toBe(HISTORY_CHART.padL);
    expect(historyX(9, 10)).toBeCloseTo(HISTORY_CHART.padL + HISTORY_PLOT_W);
    expect(historyY(0, 100)).toBe(HISTORY_CHART.H - HISTORY_CHART.padB);
    expect(historyY(100, 100)).toBe(HISTORY_CHART.padT);
    expect(historyY(500, 100)).toBe(HISTORY_CHART.padT);
    expect(historyY(-5, 100)).toBe(HISTORY_CHART.H - HISTORY_CHART.padB);
    const p = historyPath([0, 50, 100], 100);
    expect(p.startsWith('M36.0,')).toBe(true);
    expect(p.split(' ')).toHaveLength(3);
    expect(historyPath([], 100)).toBe('');
  });

  it('thins long series but keeps the first and latest sample', () => {
    expect(thinIndices(5, 10)).toEqual([0, 1, 2, 3, 4]);
    const idx = thinIndices(10_000, 240);
    expect(idx.length).toBeLessThanOrEqual(240);
    expect(idx[0]).toBe(0);
    expect(idx[idx.length - 1]).toBe(9999);
    expect(new Set(idx).size).toBe(idx.length);
    expect([...idx].sort((a, b) => a - b)).toEqual(idx);
    expect(thinIndices(0)).toEqual([]);
  });

  it('picks the sample under the pointer', () => {
    const left = 100;
    const width = HISTORY_CHART.W; // 1 px per SVG unit
    expect(pickHistoryIndex(left, left, width, 24)).toBe(0);
    expect(pickHistoryIndex(left + HISTORY_CHART.W, left, width, 24)).toBe(23);
    expect(pickHistoryIndex(left + HISTORY_CHART.padL + HISTORY_PLOT_W / 2, left, width, 3)).toBe(1);
    expect(pickHistoryIndex(0, 0, 0, 5)).toBe(-1);
  });

  it('finds a maximum with a floor in one pass', () => {
    expect(maxOf([3, 9, 4], 25)).toBe(25);
    expect(maxOf([3, 90, 4], 25)).toBe(90);
  });

  it('writes the hover line in plain words', () => {
    const t = historyHoverText('Year 3 · Winter', '1 min ago', {
      chosenPop: 10, gold: 20, landValue: 30, pollution: 4, traffic: 5, transit: 6, bondDebt: 7,
    });
    expect(t).toContain('Population 10');
    expect(t).toContain('Land value 30');
    expect(t).toContain('(1 min ago)');
    expect(t).not.toContain('Trf');
  });
});
