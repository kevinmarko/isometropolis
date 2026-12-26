import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  MAX_HISTORY_MARKERS,
  MAX_HISTORY_SAMPLES,
  computePolicyImpactDelta,
  createCityHistoryLog,
  deserializeCityHistory,
  extractCityHistorySample,
  recordHistoryMarker,
  recordHistorySample,
  serializeCityHistory,
  type CityHistoryMarker,
  type CityHistorySample,
} from '../sim/history.ts';
import {
  escapeHtml,
  renderMultiSeriesChartSvg,
  renderPolicyImpactCardHtml,
  renderSparklineSvg,
  renderStackedModalSplitSvg,
  type ChartSeriesSpec,
} from '../ui/historyCharts.ts';

function makeSample(overrides: Partial<CityHistorySample> = {}): CityHistorySample {
  return {
    tick: 12,
    paceYear: 2,
    paceMonth: 1,
    population: 400,
    housingCap: 500,
    jobs: 320,
    modalCarPct: 60,
    modalTransitPct: 25,
    modalActivePct: 15,
    treasury: 1200,
    taxIncome: 40,
    tradeTourismIncome: 15,
    totalExpenses: 25,
    netCashflow: 30,
    carbonEmissions: 4.5,
    seaLevelRise: 8.2,
    happiness: 72,
    faith: 60,
    maxFaith: 100,
    ...overrides,
  };
}

function assertNoInvalidSvgNumbers(svg: string): void {
  expect(svg).toContain('<svg');
  expect(svg).toContain('</svg>');
  expect(svg).not.toMatch(/\bNaN\b/);
  expect(svg).not.toMatch(/\bInfinity\b/);
  expect(svg).not.toContain('undefined');
}

describe('City History & Policy Impact (sim/history.ts)', () => {
  it('samples real WorldState across multiple ticks with valid, bounded, finite metrics', () => {
    const world = new WorldState();
    const log = createCityHistoryLog();

    expect(recordHistorySample(log, world, { force: true })).toBe(true);

    // Step multiple macro ticks (a full 12-tick test pace year) so city systems, commute stats, happiness, and sea-level populate
    for (let i = 0; i < 12; i++) {
      world.stepWorldTick();
      recordHistorySample(log, world, { cadenceTicks: 3 });
    }

    expect(log.samples.length).toBeGreaterThanOrEqual(4);
    for (const s of log.samples) {
      for (const value of Object.values(s)) {
        expect(typeof value).toBe('number');
        expect(Number.isFinite(value)).toBe(true);
      }
      expect(s.paceYear).toBeGreaterThanOrEqual(1);
      expect(s.paceMonth).toBeGreaterThanOrEqual(1);
      expect(s.paceMonth).toBeLessThanOrEqual(12);
      expect(s.population).toBeGreaterThanOrEqual(0);
      expect(s.housingCap).toBeGreaterThanOrEqual(0);
      expect(s.jobs).toBeGreaterThanOrEqual(0);
      expect(s.happiness).toBeGreaterThanOrEqual(0);
      expect(s.happiness).toBeLessThanOrEqual(100);
      expect(s.seaLevelRise).toBeGreaterThanOrEqual(0);
      expect(s.seaLevelRise).toBeLessThanOrEqual(150);
      expect(s.modalCarPct).toBeGreaterThanOrEqual(0);
      expect(s.modalTransitPct).toBeGreaterThanOrEqual(0);
      expect(s.modalActivePct).toBeGreaterThanOrEqual(0);

      if (s.population > 0) {
        expect(s.modalCarPct + s.modalTransitPct + s.modalActivePct).toBe(100);
      } else {
        expect(s.modalCarPct + s.modalTransitPct + s.modalActivePct).toBe(0);
      }
      expect(s.netCashflow).toBeCloseTo(s.taxIncome + s.tradeTourismIncome - s.totalExpenses, 1);
    }

    // Zero-population city produces 0/0/0 modal split
    const civ = world.getChosenCiv();
    civ.population = 0;
    const zeroPopSample = extractCityHistorySample(world);
    expect(zeroPopSample.population).toBe(0);
    expect(zeroPopSample.modalCarPct).toBe(0);
    expect(zeroPopSample.modalTransitPct).toBe(0);
    expect(zeroPopSample.modalActivePct).toBe(0);
  });

  it('respects sampling cadence, paceYear transitions, and force override without duplicating ticks', () => {
    const world = new WorldState();
    const log = createCityHistoryLog();

    expect(recordHistorySample(log, world, { cadenceTicks: 12 })).toBe(true);
    expect(log.samples).toHaveLength(1);

    // Within cadence and same paceYear -> skipped
    world.totalTicks = 5;
    expect(recordHistorySample(log, world, { cadenceTicks: 12 })).toBe(false);
    expect(log.samples).toHaveLength(1);

    // Forced sample records immediately
    expect(recordHistorySample(log, world, { force: true })).toBe(true);
    expect(log.samples).toHaveLength(2);
    expect(log.samples[1].tick).toBe(5);

    // Same tick with force updates in place rather than duplicating
    expect(recordHistorySample(log, world, { force: true })).toBe(true);
    expect(log.samples).toHaveLength(2);

    // Pace year advance records even if fewer than cadenceTicks elapsed
    world.totalTicks = 8;
    world.paceYear = log.lastSamplePaceYear + 1;
    expect(recordHistorySample(log, world, { cadenceTicks: 12 })).toBe(true);
    expect(log.samples).toHaveLength(3);
  });

  it('enforces ring buffer caps on samples (> 240) and markers (> 64) with marker deduplication', () => {
    const world = new WorldState();
    const log = createCityHistoryLog();

    // Push 310 samples (> MAX_HISTORY_SAMPLES = 240)
    for (let i = 0; i < 310; i++) {
      world.totalTicks = i * 12;
      world.paceYear = 1 + Math.floor(i / 4);
      recordHistorySample(log, world, { cadenceTicks: 12 });
    }
    expect(log.samples.length).toBe(MAX_HISTORY_SAMPLES);
    // Oldest kept sample should be index 310 - 240 = 70 -> tick 840
    expect(log.samples[0].tick).toBe((310 - MAX_HISTORY_SAMPLES) * 12);
    expect(log.samples[log.samples.length - 1].tick).toBe(309 * 12);

    // Verify chronological monotonicity
    for (let i = 1; i < log.samples.length; i++) {
      expect(log.samples[i].tick).toBeGreaterThan(log.samples[i - 1].tick);
    }

    // Deduplicate identical (tick, label) and reject empty labels
    expect(
      recordHistoryMarker(log, { tick: 100, paceYear: 3, label: '   ', category: 'policy' })
    ).toBe(false);
    expect(
      recordHistoryMarker(log, { tick: 100, paceYear: 3, label: 'Zero-Carbon Decree', category: 'policy' })
    ).toBe(true);
    expect(
      recordHistoryMarker(log, { tick: 100, paceYear: 3, label: 'Zero-Carbon Decree', category: 'policy' })
    ).toBe(false);
    expect(log.markers.length).toBe(1);

    // Push 85 more markers (> MAX_HISTORY_MARKERS = 64)
    for (let i = 1; i <= 85; i++) {
      expect(
        recordHistoryMarker(log, {
          tick: 100 + i * 20,
          paceYear: 3 + i,
          label: `Project #${i}`,
          category: i % 2 === 0 ? 'project' : 'milestone',
        })
      ).toBe(true);
    }
    expect(log.markers.length).toBe(MAX_HISTORY_MARKERS);
    expect(log.markers[log.markers.length - 1].label).toBe('Project #85');
    expect(log.markers[0].label).toBe(`Project #${85 - MAX_HISTORY_MARKERS + 1}`);
  });

  it('round-trips serializeCityHistory / deserializeCityHistory and handles legacy or malformed saves', () => {
    const log = createCityHistoryLog();
    log.samples.push(
      makeSample({ tick: 12, paceYear: 1, population: 250, modalCarPct: 50, modalTransitPct: 30, modalActivePct: 20 }),
      makeSample({ tick: 24, paceYear: 2, population: 360, modalCarPct: 40, modalTransitPct: 38, modalActivePct: 22 })
    );
    log.lastSampleTick = 24;
    log.lastSamplePaceYear = 2;
    recordHistoryMarker(log, {
      tick: 24,
      paceYear: 2,
      label: 'High-Speed Rail',
      category: 'project',
    });

    const serialized = serializeCityHistory(log);
    const jsonRoundTrip = JSON.parse(JSON.stringify(serialized));
    const restored = deserializeCityHistory(jsonRoundTrip);

    expect(restored.samples).toEqual(log.samples);
    expect(restored.markers).toEqual(log.markers);
    expect(restored.lastSampleTick).toBe(24);
    expect(restored.lastSamplePaceYear).toBe(2);

    // Legacy missing / undefined / malformed inputs
    for (const bad of [undefined, null, 42, 'legacy', [], { samples: 'nope', markers: 123 }]) {
      const empty = deserializeCityHistory(bad);
      expect(empty.samples).toEqual([]);
      expect(empty.markers).toEqual([]);
      expect(empty.lastSampleTick).toBe(-1);
    }

    // Malformed partial entries + oversized arrays + NaN values get sanitized and capped
    const malformed = {
      samples: [
        { tick: Number.NaN, population: 100 }, // dropped
        null,
        ...Array.from({ length: 260 }, (_, idx) => ({
          tick: idx * 10,
          paceYear: 1 + idx,
          paceMonth: 99,
          population: 100 + idx,
          modalCarPct: 60,
          modalTransitPct: 30,
          modalActivePct: 30, // sums to 120 -> normalized to 100
          carbonEmissions: Number.POSITIVE_INFINITY, // sanitized to 0
          seaLevelRise: 999, // clamped to 150
          happiness: -12, // clamped to 0
        })),
      ],
      markers: Array.from({ length: 80 }, (_, idx) => ({
        tick: idx * 10,
        paceYear: 1 + idx,
        label: `Marker ${idx}`,
        category: 'unknown_cat',
      })),
    };
    const cleaned = deserializeCityHistory(malformed);
    expect(cleaned.samples.length).toBe(MAX_HISTORY_SAMPLES);
    expect(cleaned.markers.length).toBe(MAX_HISTORY_MARKERS);
    const last = cleaned.samples[cleaned.samples.length - 1];
    expect(last.paceMonth).toBe(12);
    expect(last.modalCarPct + last.modalTransitPct + last.modalActivePct).toBe(100);
    expect(last.carbonEmissions).toBe(0);
    expect(last.seaLevelRise).toBe(150);
    expect(last.happiness).toBe(0);
    expect(cleaned.markers[0].category).toBe('project');
  });

  it('computes accurate before/after deltas in computePolicyImpactDelta', () => {
    const log = createCityHistoryLog();
    // 3 samples before tick 48
    log.samples.push(
      makeSample({
        tick: 12,
        paceYear: 2,
        population: 200,
        modalCarPct: 70,
        modalTransitPct: 15,
        modalActivePct: 15,
        netCashflow: 10,
        carbonEmissions: 8,
        seaLevelRise: 10,
        happiness: 60,
      }),
      makeSample({
        tick: 24,
        paceYear: 3,
        population: 200,
        modalCarPct: 70,
        modalTransitPct: 15,
        modalActivePct: 15,
        netCashflow: 10,
        carbonEmissions: 8,
        seaLevelRise: 11,
        happiness: 60,
      }),
      makeSample({
        tick: 36,
        paceYear: 4,
        population: 200,
        modalCarPct: 70,
        modalTransitPct: 15,
        modalActivePct: 15,
        netCashflow: 10,
        carbonEmissions: 8,
        seaLevelRise: 12,
        happiness: 60,
      }),
      // 3 samples at/after tick 48
      makeSample({
        tick: 48,
        paceYear: 5,
        population: 300,
        modalCarPct: 40,
        modalTransitPct: 40,
        modalActivePct: 20,
        netCashflow: 25,
        carbonEmissions: 2,
        seaLevelRise: 12,
        happiness: 78,
      }),
      makeSample({
        tick: 60,
        paceYear: 6,
        population: 300,
        modalCarPct: 40,
        modalTransitPct: 40,
        modalActivePct: 20,
        netCashflow: 25,
        carbonEmissions: 2,
        seaLevelRise: 12,
        happiness: 78,
      }),
      makeSample({
        tick: 72,
        paceYear: 7,
        population: 300,
        modalCarPct: 40,
        modalTransitPct: 40,
        modalActivePct: 20,
        netCashflow: 25,
        carbonEmissions: 2,
        seaLevelRise: 12,
        happiness: 78,
      })
    );
    recordHistoryMarker(log, {
      tick: 48,
      paceYear: 5,
      label: 'Metro & Zero-Carbon Decree',
      category: 'policy',
    });

    const impact = computePolicyImpactDelta(log, 48, 3);
    expect(impact.hasComparison).toBe(true);
    expect(impact.beforeCount).toBe(3);
    expect(impact.afterCount).toBe(3);
    expect(impact.marker?.label).toBe('Metro & Zero-Carbon Decree');
    expect(impact.population.before).toBe(200);
    expect(impact.population.after).toBe(300);
    expect(impact.population.delta).toBe(100);
    expect(impact.population.pctChange).toBe(50);
    expect(impact.transitSharePct.delta).toBe(25);
    expect(impact.activeSharePct.delta).toBe(5);
    expect(impact.carSharePct.delta).toBe(-30);
    expect(impact.netCashflow.delta).toBe(15);
    expect(impact.carbonEmissions.delta).toBe(-6);
    expect(impact.happiness.delta).toBe(18);

    // Marker before first sample has no before window
    const noBefore = computePolicyImpactDelta(log, 12, 3);
    expect(noBefore.hasComparison).toBe(false);
    expect(noBefore.beforeCount).toBe(0);
    expect(noBefore.afterCount).toBe(3);
    expect(noBefore.population.pctChange).toBeNull();

    // Marker after the last sample has no after window
    const noAfter = computePolicyImpactDelta(log, 999, 3);
    expect(noAfter.hasComparison).toBe(false);
    expect(noAfter.beforeCount).toBe(3);
    expect(noAfter.afterCount).toBe(0);
    expect(noAfter.population.pctChange).toBeNull();

    // Empty (0-sample) and 1-sample logs compute finite zero-safe deltas
    const emptyImpact = computePolicyImpactDelta(createCityHistoryLog(), 48, 3);
    expect(emptyImpact.hasComparison).toBe(false);
    expect(emptyImpact.beforeCount).toBe(0);
    expect(emptyImpact.afterCount).toBe(0);
    expect(Number.isFinite(emptyImpact.population.delta)).toBe(true);

    const singleLog = createCityHistoryLog();
    singleLog.samples.push(makeSample({ tick: 48, paceYear: 5, population: 150 }));
    const singleImpact = computePolicyImpactDelta(singleLog, 48, 3);
    expect(singleImpact.hasComparison).toBe(false);
    expect(singleImpact.beforeCount).toBe(0);
    expect(singleImpact.afterCount).toBe(1);

    // Same-tick markers can be disambiguated via optional markerLabel
    recordHistoryMarker(log, {
      tick: 48,
      paceYear: 5,
      label: 'Seawall Completion',
      category: 'project',
    });
    const disambiguated = computePolicyImpactDelta(log, 48, 3, 'Seawall Completion');
    expect(disambiguated.marker?.label).toBe('Seawall Completion');
    expect(disambiguated.marker?.category).toBe('project');
  });
});

describe('City History SVG Renderers (ui/historyCharts.ts)', () => {
  const popSeries: ChartSeriesSpec[] = [
    { id: 'pop', label: 'Population', color: '#60a5fa', pick: (s) => s.population, fillOpacity: 0.14 },
    { id: 'cap', label: 'Housing Cap', color: '#a78bfa', pick: (s) => s.housingCap, dashArray: '4 3' },
    { id: 'hap', label: 'Happiness %', color: '#4ade80', pick: (s) => s.happiness, axis: 'right', unit: '%' },
  ];

  const xssMarker: CityHistoryMarker = {
    tick: 24,
    paceYear: 3,
    label: '<script>alert("xss")</script> & \'Seawall\'',
    category: 'project',
  };

  it('handles 0 samples and 1 sample without NaN or Infinity coordinates', () => {
    const emptySpark = renderSparklineSvg([], { label: 'Treasury' });
    const singleSpark = renderSparklineSvg([42], { label: 'Treasury' });
    const flatSpark = renderSparklineSvg([50, 50, 50], { label: 'Flat' });
    const badSpark = renderSparklineSvg([Number.NaN, Number.POSITIVE_INFINITY, -10, 20], { label: 'Mixed' });
    assertNoInvalidSvgNumbers(emptySpark);
    assertNoInvalidSvgNumbers(singleSpark);
    assertNoInvalidSvgNumbers(flatSpark);
    assertNoInvalidSvgNumbers(badSpark);

    const emptyMulti = renderMultiSeriesChartSvg([], popSeries, [xssMarker], { title: 'Pop' });
    const singleMulti = renderMultiSeriesChartSvg([makeSample({ tick: 24, paceYear: 3 })], popSeries, [xssMarker], {
      title: 'Pop',
    });
    assertNoInvalidSvgNumbers(emptyMulti);
    assertNoInvalidSvgNumbers(singleMulti);

    const emptyModal = renderStackedModalSplitSvg([], [xssMarker]);
    const singleModal = renderStackedModalSplitSvg([makeSample({ tick: 24, paceYear: 3 })], [xssMarker]);
    assertNoInvalidSvgNumbers(emptyModal);
    assertNoInvalidSvgNumbers(singleModal);
  });

  it('renders accessible SVG charts with marker annotations and safely escapes HTML/script labels', () => {
    const samples = [
      makeSample({ tick: 12, paceYear: 2, population: 300, netCashflow: -12, carbonEmissions: 6 }),
      makeSample({ tick: 24, paceYear: 3, population: 450, netCashflow: 8, carbonEmissions: 1 }),
      makeSample({ tick: 36, paceYear: 4, population: 620, netCashflow: 24, carbonEmissions: -2 }),
    ];

    const multiSvg = renderMultiSeriesChartSvg(samples, popSeries, [xssMarker], {
      title: 'Population & Growth',
      selectedMarkerTick: 24,
      selectedMarkerLabel: xssMarker.label,
    });
    assertNoInvalidSvgNumbers(multiSvg);
    expect(multiSvg).toContain('role="img"');
    expect(multiSvg).toContain('<title>Population &amp; Growth</title>');
    expect(multiSvg).toContain('data-marker-tick="24"');
    expect(multiSvg).toContain('stroke-dasharray="4 3"');
    // No WAI-ARIA nested-interactive controls inside <svg role="img">
    expect(multiSvg).not.toContain('role="button"');
    expect(multiSvg).not.toContain('tabindex="0"');
    // Marker <title> should not duplicate the marker label twice
    expect(multiSvg).toContain(
      `<title>Year 3 (Project): ${escapeHtml(xssMarker.label)}</title>`
    );
    expect(multiSvg).not.toContain('<script>');
    expect(multiSvg).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');

    const modalSvg = renderStackedModalSplitSvg(samples, [xssMarker], {
      selectedMarkerTick: 24,
      selectedMarkerLabel: xssMarker.label,
    });
    assertNoInvalidSvgNumbers(modalSvg);
    expect(modalSvg).toContain('data-marker-tick="24"');
    expect(modalSvg).not.toContain('role="button"');
    expect(modalSvg).not.toContain('tabindex="0"');
    expect(modalSvg).not.toContain('<script>');
    expect(modalSvg).toContain('Bike &amp; Walk %');

    // Edge cases: flat (min === max) series and negative-only netCashflow series
    const flatSamples = [
      makeSample({ tick: 12, paceYear: 2, population: 500, housingCap: 500, happiness: 70, netCashflow: -15 }),
      makeSample({ tick: 24, paceYear: 3, population: 500, housingCap: 500, happiness: 70, netCashflow: -30 }),
      makeSample({ tick: 36, paceYear: 4, population: 500, housingCap: 500, happiness: 70, netCashflow: -45 }),
    ];
    const flatMultiSvg = renderMultiSeriesChartSvg(flatSamples, popSeries, [], { title: 'Flat Series' });
    assertNoInvalidSvgNumbers(flatMultiSvg);

    const negOnlySeries: ChartSeriesSpec[] = [
      { id: 'net', label: 'Net Cashflow', color: '#f87171', pick: (s) => s.netCashflow, fillOpacity: 0.14 },
    ];
    const negOnlySvg = renderMultiSeriesChartSvg(flatSamples, negOnlySeries, [], {
      title: 'Deficit Cashflow',
      leftUnit: '🪙',
    });
    assertNoInvalidSvgNumbers(negOnlySvg);
    expect(negOnlySvg).toContain('-45');

    // Policy Impact card also escapes marker labels cleanly
    const log = createCityHistoryLog();
    log.samples.push(...samples);
    recordHistoryMarker(log, xssMarker);
    const impact = computePolicyImpactDelta(log, 24, 2);
    const cardHtml = renderPolicyImpactCardHtml(impact);
    expect(cardHtml).not.toContain('<script>');
    expect(cardHtml).toContain(escapeHtml(xssMarker.label));
    expect(cardHtml).toContain('Population');
    expect(cardHtml).toContain('Transit Share');
    expect(cardHtml).toContain('Net Cashflow');
    expect(cardHtml).toContain('Net Emissions');
  });
});
