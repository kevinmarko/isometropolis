import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { computeCityAttractiveness, computeEconomyBreakdown } from '../sim/civAi.ts';
import { getLatestCitySystemsReport } from '../sim/citySystems.ts';
import {
  renderCityPillarsHtml,
  renderCityRecommendationsHtml,
  renderCityWorkforceHtml,
} from '../ui/cityHallOverviewView.ts';
import { renderCityTourismCurationHtml } from '../ui/cityHallTourismView.ts';
import { buildCityHistoryChartView } from '../ui/cityHallHistoryView.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

describe('City Hall pure view renderers', () => {
  it('renders overview pillars, recommendations, workforce, tourism curation, and history SVG cleanly', () => {
    const w = cachedWorldFromKey('cityhall-views:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const chosen = w.getChosenCiv();
    const sys = getLatestCitySystemsReport(w, chosen.id);
    const econ = computeEconomyBreakdown(w, chosen, sys);
    const attract = computeCityAttractiveness(w, chosen, econ, undefined, undefined, { serviceGaps: true });

    const pillars = renderCityPillarsHtml(attract.pillars);
    expect(pillars).toContain('prog-pillar-');
    expect(pillars).toContain('meter-card');

    const recs = renderCityRecommendationsHtml(attract.recommendations);
    expect(recs).toContain('growth-rec-item');

    const workforce = renderCityWorkforceHtml(chosen, sys);
    expect(workforce).toContain('3-Tier Workforce Pipeline');
    expect(workforce).toContain('Education System Ladder');

    const tourism = renderCityTourismCurationHtml({
      chosen,
      sys,
      transitLines: w.transitLines,
      season: w.season,
    });
    expect(tourism).toContain('Multi-Gateway Visitor Arrivals');
    expect(tourism).toContain('Archaeology &amp; Museum/Cathedral Curation');

    const chart = buildCityHistoryChartView({
      history: w.history,
      civs: w.civs,
      chosen,
      civName: chosen.name,
      paceYear: w.paceYear,
      season: w.season,
      totalTicks: w.totalTicks,
      yearLengthTicks: w.yearLengthTicks,
      faith: w.faith,
      liveDebt: 0,
      liveLandVal: econ.systems.avgLandValue,
      livePollution: econ.systems.avgPollution,
      liveTraffic: econ.systems.avgTraffic,
      liveTransitPct: econ.systems.transitPct,
      visibleSeries: new Set(['pop', 'gold', 'lv']),
    });
    expect(chart.svgHtml).toContain('<path');
    expect(chart.tbodyHtml).toContain('<tr');
    expect(chart.caption).toContain(chosen.name);
  });
});
