import { describe, expect, it } from 'vitest';
import { YEAR_LEDGER_MAX } from '../sim/calendar.ts';
import { WorldState } from '../sim/engine.ts';
import { TREND_METRICS, metricSeries, niceAxis, renderTrendChart, renderTrendsPanel, trendsKey } from '../ui/chronicleDashboard.ts';
import type { YearEvent, YearRecord } from '../types.ts';

const row = (year: number, over: Partial<YearRecord> = {}): YearRecord => ({
  paceYear: year,
  pop: 10 * year,
  gold: 100 + year,
  health: 80,
  landValue: 40,
  pollution: 10,
  traffic: 20,
  transitPct: 5,
  visitors: 0,
  ordinances: 0,
  ...over,
});

describe('Chronicle trend charts', () => {
  it('says what to expect before the first year closes', () => {
    expect(renderTrendsPanel([], [])).toContain('first full year');
  });

  it('draws one labelled chart per metric', () => {
    const ledger = [row(1), row(2), row(3)];
    const html = renderTrendsPanel(ledger, []);
    for (const m of TREND_METRICS) expect(html).toContain(`data-metric="${m.id}"`);
    expect((html.match(/role="img"/g) ?? []).length).toBe(TREND_METRICS.length);
    expect(html).toContain('3 years recorded');
  });

  it('describes the change in words for screen readers', () => {
    const html = renderTrendChart(TREND_METRICS[0], [row(1, { pop: 10 }), row(5, { pop: 90 })], []);
    expect(html).toMatch(/aria-label="Population went from 10 in year 1 to 90 in year 5, up 80/);
  });

  it('marks an improvement and a decline by the metric’s own direction (less smog is good)', () => {
    const smog = TREND_METRICS.find((m) => m.id === 'pollution')!;
    expect(renderTrendChart(smog, [row(1, { pollution: 30 }), row(2, { pollution: 10 })], [])).toContain('trend-delta good');
    expect(renderTrendChart(smog, [row(1, { pollution: 10 }), row(2, { pollution: 30 })], [])).toContain('trend-delta bad');
  });

  it('handles one year, flat data and 40 years without NaN', () => {
    const one = renderTrendsPanel([row(1)], []);
    const flat = renderTrendsPanel([row(1, { pop: 5 }), row(2, { pop: 5 })], []);
    const many = renderTrendsPanel(Array.from({ length: YEAR_LEDGER_MAX }, (_, i) => row(i + 1)), []);
    for (const html of [one, flat, many]) {
      expect(html).not.toContain('NaN');
      expect(html).not.toContain('Infinity');
    }
  });

  it('puts event markers on the chart, groups same-year markers, and escapes their text', () => {
    const events: YearEvent[] = [
      { paceYear: 2, kind: 'ordinance', text: 'Enacted: <b>Pricing</b>' },
      { paceYear: 2, kind: 'council', text: 'Council: Green Mandate' },
    ];
    const html = renderTrendChart(TREND_METRICS[0], [row(1), row(2), row(3)], events);
    expect((html.match(/class="trend-mark"/g) ?? []).length).toBe(1);
    expect(html).toContain('📜×2');
    expect(html).toContain('Year 2: Enacted: &lt;b&gt;Pricing&lt;/b&gt;');
    expect(html).toContain('Year 2: Council: Green Mandate');
    expect(html).not.toContain('<b>Pricing');
  });

  it('only changes its cache key when a year closes or a marker is added', () => {
    const a = trendsKey([row(1)], []);
    expect(trendsKey([row(1)], [])).toBe(a);
    expect(trendsKey([row(1), row(2)], [])).not.toBe(a);
    expect(trendsKey([row(1)], [{ paceYear: 1, kind: 'scenario', text: 'x' }])).not.toBe(a);
  });

  it('skips non-finite values in a series', () => {
    expect(metricSeries([row(1), row(2, { pop: Number.NaN })], TREND_METRICS[0]).length).toBe(1);
  });
});

describe('Chronicle trend chart quality', () => {
  it('puts the y-axis ends and gridlines on round numbers', () => {
    expect(niceAxis(0, 97)).toEqual({ min: 0, max: 100, step: 50 });
    const a = niceAxis(3, 47);
    expect(a.min).toBeLessThanOrEqual(3);
    expect(a.max).toBeGreaterThanOrEqual(47);
    expect(Math.round((a.max - a.min) / a.step)).toBeLessThanOrEqual(4);
    expect(a.min % a.step).toBe(0);
    const flat = niceAxis(5, 5);
    expect(flat.max).toBeGreaterThan(flat.min);
    const neg = niceAxis(-30, 70);
    expect(neg.min).toBeLessThanOrEqual(-30);
    expect(neg.max).toBeGreaterThanOrEqual(70);
  });

  it('starts counts at zero when the data stays low, but zooms a steady value', () => {
    const pop = TREND_METRICS[0];
    const grow = renderTrendChart(pop, [row(1, { pop: 10 }), row(2, { pop: 400 })], []);
    expect(grow).toMatch(/>0<\/text>/);
    const health = TREND_METRICS.find((m) => m.id === 'health')!;
    const steady = renderTrendChart(health, [row(1, { health: 80 }), row(2, { health: 84 })], []);
    expect(steady).not.toMatch(/>0<\/text>/);
  });

  it('draws a stronger zero line when the treasury goes negative', () => {
    const gold = TREND_METRICS.find((m) => m.id === 'gold')!;
    const html = renderTrendChart(gold, [row(1, { gold: -50 }), row(2, { gold: 120 })], []);
    expect(html).toContain('stroke="#7c8a9b"');
    expect(html).not.toContain('NaN');
  });

  it('labels the latest value on the chart', () => {
    const html = renderTrendChart(TREND_METRICS[0], [row(1, { pop: 10 }), row(2, { pop: 90 })], []);
    expect(html).toMatch(/text-anchor="end"[^>]*>90<\/text>/);
  });

  it('merges ordinance flags that would overlap, and keeps far-apart ones separate', () => {
    const ledger = Array.from({ length: 40 }, (_, i) => row(i + 1));
    const close: YearEvent[] = [3, 4, 5].map((y) => ({ paceYear: y, kind: 'ordinance', text: `Enacted ${y}` }));
    const html = renderTrendChart(TREND_METRICS[0], ledger, close);
    expect((html.match(/class="trend-mark"/g) ?? []).length).toBe(1);
    expect(html).toContain('📜×3');
    expect(html).toContain('Year 4: Enacted 4');
    const far: YearEvent[] = [2, 20, 38].map((y) => ({ paceYear: y, kind: 'ordinance', text: `Enacted ${y}` }));
    expect((renderTrendChart(TREND_METRICS[0], ledger, far).match(/class="trend-mark"/g) ?? []).length).toBe(3);
  });

  it('keeps a hover target for every year on a long chart', () => {
    const ledger = Array.from({ length: 30 }, (_, i) => row(i + 1, { pop: i * 5 }));
    const html = renderTrendChart(TREND_METRICS[0], ledger, []);
    expect((html.match(/<title>Y\d+:/g) ?? []).length).toBe(30);
  });

  it('keeps the cache key cheap and sensitive to the newest row', () => {
    const a = trendsKey([row(1), row(2)], []);
    expect(trendsKey([row(1), row(2, { gold: 999 })], [])).not.toBe(a);
    expect(trendsKey([row(1), row(2)], [{ paceYear: 2, kind: 'council', text: 'x' }])).not.toBe(
      trendsKey([row(1), row(2)], [{ paceYear: 2, kind: 'ordinance', text: 'x' }])
    );
    expect(trendsKey([], [])).toBe(trendsKey([], []));
  });
});

describe('year ledger in the world', () => {
  function stepYears(w: WorldState, years: number): void {
    const ticks = years * w.paceYearTicks;
    for (let i = 0; i < ticks; i++) w.stepWorldTick();
  }

  it('records one row per completed pace year, in order', () => {
    const w = new WorldState();
    stepYears(w, 3);
    expect(w.yearLedger.length).toBeGreaterThanOrEqual(2);
    const years = w.yearLedger.map((r) => r.paceYear);
    expect(new Set(years).size).toBe(years.length);
    expect([...years].sort((a, b) => a - b)).toEqual(years);
    expect(years[years.length - 1]).toBe(w.paceYear - 1);
  }, 120000);

  it('keeps at most YEAR_LEDGER_MAX rows and trims old markers', () => {
    const w = new WorldState();
    w.stepWorldTick(); // creates a city report
    w.yearLedger = Array.from({ length: YEAR_LEDGER_MAX }, (_, i) => row(i + 1));
    w.yearEvents = [{ paceYear: 1, kind: 'ordinance', text: 'old' }];
    w.paceYear = YEAR_LEDGER_MAX + 2;
    w.recordYearLedger();
    expect(w.yearLedger.length).toBe(YEAR_LEDGER_MAX);
    expect(w.yearLedger[0].paceYear).toBe(2);
    expect(w.yearEvents.length).toBe(0);
  });

  it('enacting an ordinance leaves a marker', () => {
    const w = new WorldState();
    w.toggleOrdinance(w.chosenCivId, 'congestion_pricing');
    expect(w.yearEvents.at(-1)?.kind).toBe('ordinance');
    expect(w.yearEvents.at(-1)?.text).toContain('Enacted');
  });

  it('round-trips through a save, and an old save loads with empty charts', () => {
    const w = new WorldState();
    w.yearLedger = [row(1), row(2)];
    w.yearEvents = [{ paceYear: 2, kind: 'scenario', text: 'Scenario won' }];
    const back = WorldState.deserialize(w.serialize());
    expect(back.yearLedger).toEqual(w.yearLedger);
    expect(back.yearEvents).toEqual(w.yearEvents);
    const raw = JSON.parse(w.serialize());
    delete raw.yearLedger;
    delete raw.yearEvents;
    const old = WorldState.deserialize(JSON.stringify(raw));
    expect(old.yearLedger).toEqual([]);
    expect(old.yearEvents).toEqual([]);
  });

  it('drops malformed saved rows instead of crashing the charts', () => {
    const w = new WorldState();
    const raw = JSON.parse(w.serialize());
    raw.yearLedger = [row(1), { paceYear: 'x' }, null, row(2)];
    const back = WorldState.deserialize(JSON.stringify(raw));
    expect(back.yearLedger.map((r) => r.paceYear)).toEqual([1, 2]);
  });
});
