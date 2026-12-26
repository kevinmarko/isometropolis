import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { renderCityTransitManagerHtml } from '../ui/transitManagerView.ts';
import type { AerialTransitLine, CommuteStats, TransitLine } from '../types.ts';

function makeCommuteStats(civId: number): CommuteStats {
  return {
    civId,
    totalDailyTrips: 240,
    avgCommuteMin: 18,
    unreachableTrips: 2,
    modeSplitPct: {
      walk: 10,
      bike: 5,
      car: 25,
      highway: 8,
      park_and_ride: 4,
      bus: 12,
      tram: 6,
      subway: 18,
      rail: 8,
      hsr: 0,
      gondola: 0,
      ferry: 4,
      water_taxi: 0,
    },
    freightRailSharePct: 10,
    parkAndRideTransfers: 9,
    transitRidership: 115,
    transitFareGold: 27,
    transitUpkeepGold: 23,
    fareboxRecoveryPct: 117,
    totalTollGold: 6,
    congestionZoneGold: 4,
    rushSurgeActive: true,
    overcrowdedLineCount: 1,
    expressLineCount: 1,
    avgRoadCondition: 92,
    potholedRoadCount: 1,
    avgNoise: 48,
    topBottlenecks: [{ x: 12, y: 14, delaySec: 22, vcRatio: 1.15 }],
  };
}

function makeTransitLine(civId: number, overrides: Partial<TransitLine>): TransitLine {
  return {
    id: 'line-default',
    civId,
    from: { x: 4, y: 4 },
    to: { x: 10, y: 4 },
    mode: 'metro',
    riders: 80,
    fleetSize: 2,
    capacityLevel: 1,
    fareTier: 'standard',
    schedule: 'all_day',
    headwayMin: 8,
    peakLoadPct: 60,
    fareRevenue: 12,
    operatingCost: 10,
    overcrowded: false,
    ...overrides,
  };
}

function makeAerialLine(ownerCivId: number, overrides: Partial<AerialTransitLine> = {}): AerialTransitLine {
  return {
    id: 'aerial-1',
    ownerCivId,
    kind: 'gondola',
    name: 'Ridge Gondola',
    from: { x: 5, y: 5 },
    to: { x: 12, y: 5 },
    pylons: [],
    cabins: 4,
    riders: 30,
    dailyTourists: 12,
    headwayMin: 4,
    peakLoadPct: 55,
    fareRevenue: 9,
    operatingCost: 5,
    ...overrides,
  };
}

function makeWorld() {
  const state = new WorldState('living_pantheon', 42);
  const chosen = state.getChosenCiv();
  chosen.gold = 500;
  chosen.commuteStats = undefined;
  state.commuteStatsByCiv.delete(chosen.id);
  state.transitLines = [];
  state.aerialLines = [];
  return { state, chosen };
}

describe('renderCityTransitManagerHtml', () => {
  it('renders quick-build buttons and omits transit-balance-banner when there are no lines', () => {
    const { state, chosen } = makeWorld();
    const html = renderCityTransitManagerHtml({
      state,
      chosen,
      transitRenamingId: null,
      aerialRenamingId: null,
    });

    expect(html).toContain('data-transit-op="open-builder"');
    expect(html).toContain('data-transit-op="auto-line"');
    expect(html).not.toContain('transit-balance-banner');
    expect(html).toContain('No active transit lines for this realm yet.');
  });

  it('renders mode-split card, balance banner, transfers, P&L, fleet advice, and inline rename input', () => {
    const { state, chosen } = makeWorld();
    chosen.commuteStats = makeCommuteStats(chosen.id);
    const line1 = makeTransitLine(chosen.id, {
      id: 'line-a',
      name: 'Red Line',
      mode: 'metro',
      from: { x: 4, y: 4 },
      stops: [{ x: 7, y: 4 }],
      to: { x: 10, y: 4 },
      fleetSize: 2,
      riders: 120,
      peakLoadPct: 95,
      overcrowded: true,
      fareRevenue: 24,
      operatingCost: 14,
      schedule: 'rush_express',
      headwayMin: 6,
    });
    const line2 = makeTransitLine(chosen.id, {
      id: 'line-b',
      name: 'Crosstown 7',
      mode: 'bus',
      from: { x: 7, y: 4 },
      to: { x: 7, y: 12 },
      fleetSize: 3,
      riders: 20,
      peakLoadPct: 20,
      overcrowded: false,
      fareRevenue: 3,
      operatingCost: 9,
      headwayMin: 12,
    });
    state.transitLines = [line1, line2];

    const html = renderCityTransitManagerHtml({
      state,
      chosen,
      transitRenamingId: 'line-a',
      aerialRenamingId: null,
    });

    expect(html).toContain('Mode Split &amp; Network Performance');
    expect(html).toContain('transit-balance-banner');
    expect(html).toContain('data-transit-op="auto-balance-fleet"');
    expect(html).toContain('⇄');
    expect(html).toContain('Crosstown 7');
    expect(html).toContain('+10.0🪙/t net');
    expect(html).toContain('-6.0🪙/t net');
    expect(html).toContain('transit-fleet-badge');
    expect(html).toContain('transit-fleet-over');
    expect(html).toContain('transit-fleet-trim');
    expect(html).toContain('<input type="text"');
    expect(html).toContain('data-transit-rename-input="line-a"');
    expect(html).toContain('value="Red Line"');
  });

  it('XSS-escapes malicious custom transit line names and aerial line names', () => {
    const { state, chosen } = makeWorld();
    const evilTransitName = '<img src=x onerror="alert(1)"> & "Red"';
    const evilAerialName = '<script>alert("x")</script> & Summit';

    state.transitLines = [
      makeTransitLine(chosen.id, {
        id: 'line-xss',
        name: evilTransitName,
      }),
    ];
    state.aerialLines = [
      makeAerialLine(chosen.id, {
        id: 'aerial-xss',
        name: evilAerialName,
      }),
    ];

    const html = renderCityTransitManagerHtml({
      state,
      chosen,
      transitRenamingId: 'line-xss',
      aerialRenamingId: 'aerial-xss',
      aerialDeletingId: 'aerial-xss',
    });

    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &quot;Red&quot;');
    expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; Summit');
    expect(html).toContain('data-aerial-rename-input="aerial-xss"');
    expect(html).toContain('data-aerial-op="delete-keep"');
  });
});
