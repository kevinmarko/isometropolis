import { describe, expect, it, vi } from 'vitest';
import { generateOracleReports } from '../sim/advisors.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { createIsolatedWorld } from './support/e2eWave4Harness.ts';
import {
  AI_BYPASS_CONGESTED_LOAD,
  BUSY_TRAFFIC_LOAD,
  CONGESTED_TRAFFIC_LOAD,
  SEVERE_TRAFFIC_LOAD,
  TRAFFIC_ROAD_STRUCTURES,
  countLineStops,
  formatAvgCommute,
  topFlowsByTrips,
  trafficBand,
  worstBottleneck,
} from '../sim/trafficThresholds.ts';
import { trafficColor } from '../render3d/overlays3d.ts';
import { isOverlayRoadTile } from '../render3d/overlays3d.ts';
import { AI_HIGHWAY_CFG } from '../sim/highwayBuild.ts';
import type { CommuteStats, Tile } from '../types.ts';

// The traffic solver (run inside evaluateCitySystems) rewrites civ.commuteStats, so inject ours after it runs.
let injectedStats: CommuteStats | null = null;
vi.mock('../sim/citySystems.ts', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../sim/citySystems.ts')>();
  return {
    ...orig,
    evaluateCitySystems: (ctx: Parameters<typeof orig.evaluateCitySystems>[0]) => {
      const r = orig.evaluateCitySystems(ctx);
      if (injectedStats) ctx.getCiv(ctx.chosenCivId)!.commuteStats = injectedStats;
      return r;
    },
  };
});

describe('traffic thresholds', () => {
  it('derives busy / severe / AI levels from the shared congested constant', () => {
    expect(CONGESTED_TRAFFIC_LOAD).toBe(70);
    expect(BUSY_TRAFFIC_LOAD).toBe(42);
    expect(SEVERE_TRAFFIC_LOAD).toBeGreaterThan(CONGESTED_TRAFFIC_LOAD);
    expect(AI_BYPASS_CONGESTED_LOAD).toBeLessThan(CONGESTED_TRAFFIC_LOAD);
    expect(AI_HIGHWAY_CFG.congestedLoad).toBe(AI_BYPASS_CONGESTED_LOAD);
  });

  it('bands loads at the shared levels', () => {
    expect(trafficBand(BUSY_TRAFFIC_LOAD - 1)).toBe('free');
    expect(trafficBand(BUSY_TRAFFIC_LOAD)).toBe('busy');
    expect(trafficBand(CONGESTED_TRAFFIC_LOAD - 1)).toBe('busy');
    expect(trafficBand(CONGESTED_TRAFFIC_LOAD)).toBe('congested');
  });

  it('colours roundabouts, toll booths, ramps and interchanges like roads', () => {
    for (const s of ['road', 'roundabout', 'toll_booth', 'highway_ramp', 'highway_interchange']) {
      expect(TRAFFIC_ROAD_STRUCTURES.has(s)).toBe(true);
    }
    expect(TRAFFIC_ROAD_STRUCTURES.has('villa')).toBe(false);
  });

  it('3D ramp turns red at the congested threshold', () => {
    const atCongested = trafficColor(CONGESTED_TRAFFIC_LOAD / 100);
    expect(atCongested[0]).toBeCloseTo(0.94, 2);
    expect(atCongested[1]).toBeCloseTo(0.27, 2);
  });

  it('3D overlay includes tunnel cells', () => {
    expect(isOverlayRoadTile({ structure: 'road', isTunnel: true } as Tile)).toBe(true);
    expect(isOverlayRoadTile({ structure: 'road', isTunnel: true, tunnelTube: { isPortal: true } } as unknown as Tile)).toBe(true);
  });
});

describe('panel formatting helpers', () => {
  it('shows n/a for average commute when there are no trips', () => {
    expect(formatAvgCommute({ totalDailyTrips: 0, avgCommuteMin: 6 })).toBe('n/a');
    expect(formatAvgCommute({ totalDailyTrips: 12, avgCommuteMin: 9 })).toBe('9m');
  });

  it('counts real line stops, path-based for ferries', () => {
    const base = { from: { x: 0, y: 0 }, to: { x: 5, y: 0 } };
    expect(countLineStops({ ...base, mode: 'bus' })).toBe(2);
    expect(countLineStops({ ...base, mode: 'bus', stops: [{ x: 2, y: 0 }, { x: 3, y: 0 }] })).toBe(4);
    const path = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 5, y: 0 }];
    expect(countLineStops({ ...base, mode: 'ferry', stops: [{ x: 3, y: 3 }], path })).toBe(2);
  });
});

describe('route query flows', () => {
  it('sorts flows by trips before taking the top n', () => {
    const flows = [{ trips: 2 }, { trips: 30 }, { trips: 7 }, { trips: 11 }, { trips: 5 }];
    expect(topFlowsByTrips(flows, 4).map((f) => f.trips)).toEqual([30, 11, 7, 5]);
    expect(flows[0].trips).toBe(2); // input not mutated
  });
});

describe('bottlenecks and steward advice', () => {
  it('picks the worst bottleneck by delay', () => {
    expect(worstBottleneck([])).toBeUndefined();
    const w = worstBottleneck([
      { x: 1, y: 1, delaySec: 5, vcRatio: 1.1 },
      { x: 9, y: 4, delaySec: 40, vcRatio: 1.6 },
    ]);
    expect(w).toMatchObject({ x: 9, y: 4 });
  });

  it('Steward focuses the worst bottleneck when congestion is the top issue', () => {
    const world = createIsolatedWorld('living_pantheon', 2026, { rivals: false });
    const chosen = world.getChosenCiv();
    const sys = evaluateCitySystems(world).get(chosen.id);
    // Only meaningful when no hard shortage outranks congestion in this fixture world.
    const hard = !sys || sys.unroadedBuildings > 0 || sys.unwateredBuildings > 0 || sys.unpoweredBuildings > 0;
    injectedStats = {
      civId: chosen.id,
      totalDailyTrips: 50,
      avgCommuteMin: 20,
      topBottlenecks: [
        { x: 3, y: 4, delaySec: 8, vcRatio: 1.05 },
        { x: 20, y: 21, delaySec: 35, vcRatio: 1.7 },
      ],
    } as unknown as CommuteStats;
    chosen.commuteStats = injectedStats;
    const steward = generateOracleReports(world).find((r) => r.id === 'treasury')!;
    if (!hard) {
      expect(steward.focusTile).toEqual({ x: 20, y: 21 });
      expect(steward.details.join(' ')).toContain('(20,21)');
    } else {
      expect(steward.focusTile).toBeDefined();
    }
  });
});
