import { describe, expect, it } from 'vitest';
import {
  type FleetBalanceAction,
  type FleetBalancePlan,
  applyTransitFleetBalancePlan,
  computeTransitFleetBalancePlan,
  formatLineFleetBadgeHtml,
  recommendLineFleetSize,
  renderTransitBalanceBannerHtml,
} from '../sim/transitAutoBalance.ts';
import { MAX_TRANSIT_FLEET } from '../sim/transitEconomics.ts';
import type { TransitLine } from '../types.ts';

function makeLine(overrides: Partial<TransitLine> = {}): TransitLine {
  return {
    id: 'line-1',
    civId: 1,
    name: 'M1 Central',
    from: { x: 1, y: 2 },
    to: { x: 8, y: 9 },
    mode: 'metro',
    fleetSize: 2,
    riders: 100,
    peakLoadPct: 60,
    fareRevenue: 10,
    operatingCost: 8,
    overcrowded: false,
    ...overrides,
  };
}

describe('transitAutoBalance', () => {
  describe('recommendLineFleetSize', () => {
    it('scales up overcrowded lines proportionally to peak load', () => {
      const r1 = recommendLineFleetSize(makeLine({ fleetSize: 2, peakLoadPct: 100, overcrowded: false }));
      expect(r1).toEqual({
        recommendedFleet: 3,
        status: 'overcrowded',
        reason: 'Peak load 100% — add +1 veh',
      });

      const r2 = recommendLineFleetSize(makeLine({ fleetSize: 4, peakLoadPct: 100, overcrowded: true }));
      expect(r2).toEqual({
        recommendedFleet: 6,
        status: 'overcrowded',
        reason: 'Peak load 100% — add +2 veh',
      });
    });

    it('treats overcrowded flag and >= 88% load as overcrowded even below 90%', () => {
      const byFlag = recommendLineFleetSize(makeLine({ fleetSize: 2, peakLoadPct: 50, overcrowded: true }));
      expect(byFlag.status).toBe('overcrowded');
      expect(byFlag.recommendedFleet).toBe(3);
      expect(byFlag.reason).toBe('Peak load 50% — add +1 veh');

      const byThreshold = recommendLineFleetSize(makeLine({ fleetSize: 2, peakLoadPct: 88, overcrowded: false }));
      expect(byThreshold.status).toBe('overcrowded');
      expect(byThreshold.recommendedFleet).toBe(3);
      expect(byThreshold.reason).toBe('Peak load 88% — add +1 veh');
    });

    it('caps recommended fleet at MAX_TRANSIT_FLEET and advises Cap Lv when maxed', () => {
      const nearCap = recommendLineFleetSize(
        makeLine({ fleetSize: MAX_TRANSIT_FLEET - 2, peakLoadPct: 100, overcrowded: true })
      );
      expect(nearCap.status).toBe('overcrowded');
      expect(nearCap.recommendedFleet).toBe(MAX_TRANSIT_FLEET);
      expect(nearCap.reason).toBe(`Peak load 100% — add +2 veh`);

      const atCap = recommendLineFleetSize(
        makeLine({ fleetSize: MAX_TRANSIT_FLEET, peakLoadPct: 95, overcrowded: true })
      );
      expect(atCap).toEqual({
        recommendedFleet: MAX_TRANSIT_FLEET,
        status: 'overcrowded',
        reason: `At max fleet (${MAX_TRANSIT_FLEET}) — upgrade Cap Lv`,
      });

      const aboveCap = recommendLineFleetSize(
        makeLine({ fleetSize: MAX_TRANSIT_FLEET + 5, peakLoadPct: 95, overcrowded: true })
      );
      expect(aboveCap.recommendedFleet).toBe(MAX_TRANSIT_FLEET);
      expect(aboveCap.status).toBe('overcrowded');
    });

    it('trims underused unprofitable lines down to at least 1 vehicle', () => {
      const r1 = recommendLineFleetSize(
        makeLine({ fleetSize: 3, peakLoadPct: 30, fareRevenue: 4, operatingCost: 10 })
      );
      expect(r1).toEqual({
        recommendedFleet: 2,
        status: 'underused',
        reason: 'Low load (30%) — trim -1 veh',
      });

      const r2 = recommendLineFleetSize(
        makeLine({ fleetSize: 2, peakLoadPct: 35, fareRevenue: 1, operatingCost: 4 })
      );
      expect(r2).toEqual({
        recommendedFleet: 1,
        status: 'underused',
        reason: 'Low load (35%) — trim -1 veh',
      });

      const breakEven = recommendLineFleetSize(
        makeLine({ fleetSize: 2, peakLoadPct: 35, fareRevenue: 4, operatingCost: 4 })
      );
      expect(breakEven.status).toBe('balanced');
      expect(breakEven.recommendedFleet).toBe(2);
    });

    it('trims very-low-load lines (<= 25%, fleet > 2) even when profitable', () => {
      const r1 = recommendLineFleetSize(
        makeLine({ fleetSize: 4, peakLoadPct: 20, fareRevenue: 20, operatingCost: 4 })
      );
      expect(r1).toEqual({
        recommendedFleet: 2,
        status: 'underused',
        reason: 'Low load (20%) — trim -2 veh',
      });

      const rZero = recommendLineFleetSize(
        makeLine({ fleetSize: 4, peakLoadPct: 0, fareRevenue: 20, operatingCost: 4 })
      );
      expect(rZero).toEqual({
        recommendedFleet: 1,
        status: 'underused',
        reason: 'Low load (0%) — trim -3 veh',
      });

      const smallProfitable = recommendLineFleetSize(
        makeLine({ fleetSize: 2, peakLoadPct: 20, fareRevenue: 20, operatingCost: 4 })
      );
      expect(smallProfitable.status).toBe('balanced');
      expect(smallProfitable.recommendedFleet).toBe(2);
    });

    it('leaves balanced lines and single-vehicle lines untouched', () => {
      const balanced = recommendLineFleetSize(
        makeLine({ fleetSize: 2, peakLoadPct: 60, fareRevenue: 10, operatingCost: 8 })
      );
      expect(balanced).toEqual({
        recommendedFleet: 2,
        status: 'balanced',
        reason: 'Fleet matches demand',
      });

      const single = recommendLineFleetSize(
        makeLine({ fleetSize: 1, peakLoadPct: 5, fareRevenue: 0, operatingCost: 4 })
      );
      expect(single).toEqual({
        recommendedFleet: 1,
        status: 'balanced',
        reason: 'Fleet matches demand',
      });
    });

    it('guards against missing or non-finite optional metrics', () => {
      const r = recommendLineFleetSize({
        fleetSize: Number.NaN,
        peakLoadPct: Number.NaN,
        overcrowded: undefined,
        fareRevenue: undefined,
        operatingCost: Number.POSITIVE_INFINITY,
      });
      expect(r).toEqual({
        recommendedFleet: 1,
        status: 'balanced',
        reason: 'Fleet matches demand',
      });
    });
  });

  describe('computeTransitFleetBalancePlan', () => {
    it('returns an empty zeroed plan when there are no lines', () => {
      expect(computeTransitFleetBalancePlan([])).toEqual({
        actions: [],
        changedCount: 0,
        overcrowdedCount: 0,
        underusedCount: 0,
        totalFareGoldPerTick: 0,
        totalUpkeepGoldPerTick: 0,
        totalNetGoldPerTick: 0,
        estimatedUpkeepDeltaPerTick: 0,
      });
    });

    it('aggregates P&L totals, fallback names, counts, and estimatedUpkeepDeltaPerTick', () => {
      const lines: TransitLine[] = [
        makeLine({
          id: 'a',
          name: 'Line A',
          mode: 'metro',
          fleetSize: 2,
          peakLoadPct: 100,
          fareRevenue: 12.34,
          operatingCost: 8,
        }),
        makeLine({
          id: 'b',
          name: undefined,
          mode: 'bus',
          from: { x: 2, y: 3 },
          to: { x: 5, y: 7 },
          fleetSize: 4,
          peakLoadPct: 20,
          fareRevenue: 3.12,
          operatingCost: 10,
        }),
        makeLine({
          id: 'c',
          name: 'Line C',
          mode: 'rail',
          fleetSize: MAX_TRANSIT_FLEET,
          peakLoadPct: 95,
          overcrowded: true,
          fareRevenue: 20,
          operatingCost: 24,
        }),
        makeLine({
          id: 'd',
          name: 'Line D',
          mode: 'tram',
          fleetSize: 2,
          peakLoadPct: 55,
          fareRevenue: 5,
          operatingCost: 4,
        }),
      ];

      const plan = computeTransitFleetBalancePlan(lines);
      expect(plan.changedCount).toBe(2);
      expect(plan.overcrowdedCount).toBe(2);
      expect(plan.underusedCount).toBe(1);
      expect(plan.totalFareGoldPerTick).toBe(40.5);
      expect(plan.totalUpkeepGoldPerTick).toBe(46);
      expect(plan.totalNetGoldPerTick).toBe(-5.5);
      expect(plan.estimatedUpkeepDeltaPerTick).toBe(-1);

      expect(plan.actions[0].delta).toBe(1);
      expect(plan.actions[1].lineName).toBe('bus (2,3→5,7)');
      expect(plan.actions[1].delta).toBe(-2);
      expect(plan.actions[1].netGoldPerTick).toBe(-6.9);
      expect(plan.actions[2].delta).toBe(0);
      expect(plan.actions[2].status).toBe('overcrowded');
      expect(plan.actions[3].delta).toBe(0);
      expect(plan.actions[3].status).toBe('balanced');
    });

    it('rounds fractional estimatedUpkeepDeltaPerTick to 1 decimal', () => {
      const plan = computeTransitFleetBalancePlan([
        makeLine({
          id: 'frac',
          fleetSize: 3,
          peakLoadPct: 30,
          fareRevenue: 1,
          operatingCost: 10,
        }),
      ]);
      expect(plan.actions[0].delta).toBe(-1);
      expect(plan.estimatedUpkeepDeltaPerTick).toBe(-3.3);
    });
  });

  describe('applyTransitFleetBalancePlan', () => {
    it('updates only lines with delta !== 0 and tallies successful additions and trims', () => {
      const plan = computeTransitFleetBalancePlan([
        makeLine({ id: 'add-ok', fleetSize: 2, peakLoadPct: 100, fareRevenue: 10, operatingCost: 4 }),
        makeLine({ id: 'trim-ok', fleetSize: 4, peakLoadPct: 20, fareRevenue: 10, operatingCost: 4 }),
        makeLine({ id: 'trim-fail', fleetSize: 4, peakLoadPct: 20, fareRevenue: 10, operatingCost: 4 }),
        makeLine({ id: 'maxed', fleetSize: MAX_TRANSIT_FLEET, peakLoadPct: 98, overcrowded: true }),
        makeLine({ id: 'balanced', fleetSize: 2, peakLoadPct: 60 }),
      ]);

      const calls: Array<{ id: string; fleetSize: number }> = [];
      const result = applyTransitFleetBalancePlan(
        {
          updateTransitLine(id, patch) {
            calls.push({ id, fleetSize: patch.fleetSize });
            return id !== 'trim-fail';
          },
        },
        plan
      );

      expect(calls).toEqual([
        { id: 'add-ok', fleetSize: 3 },
        { id: 'trim-ok', fleetSize: 2 },
        { id: 'trim-fail', fleetSize: 2 },
      ]);
      expect(result).toEqual({
        applied: 2,
        addedVehicles: 1,
        trimmedVehicles: 2,
      });
    });
  });

  describe('HTML renderers', () => {
    it('renders disabled balanced banner when changedCount is 0', () => {
      const plan: FleetBalancePlan = {
        actions: [],
        changedCount: 0,
        overcrowdedCount: 0,
        underusedCount: 0,
        totalFareGoldPerTick: 12,
        totalUpkeepGoldPerTick: 8,
        totalNetGoldPerTick: 4,
        estimatedUpkeepDeltaPerTick: 0,
      };
      const html = renderTransitBalanceBannerHtml(plan);
      expect(html).toContain('transit-balance-banner');
      expect(html).toContain('Fares +12.0🪙/t · Upkeep -8.0🪙/t · Net +4.0🪙/t');
      expect(html).not.toContain('Est. upkeep');
      expect(html).toContain('data-transit-op="auto-balance-fleet" disabled');
      expect(html).toContain('✓ Fleet Balanced');
    });

    it('renders singular and plural auto-balance banners with estimated upkeep delta', () => {
      const singlePlan: FleetBalancePlan = {
        actions: [],
        changedCount: 1,
        overcrowdedCount: 1,
        underusedCount: 0,
        totalFareGoldPerTick: 5,
        totalUpkeepGoldPerTick: 8.5,
        totalNetGoldPerTick: -3.5,
        estimatedUpkeepDeltaPerTick: 2.5,
      };
      const singleHtml = renderTransitBalanceBannerHtml(singlePlan);
      expect(singleHtml).toContain('Fares +5.0🪙/t · Upkeep -8.5🪙/t · Net -3.5🪙/t');
      expect(singleHtml).toContain('Est. upkeep +2.5🪙/t');
      expect(singleHtml).toContain('⚖️ Auto-Balance Fleet (1 line)');
      expect(singleHtml).not.toContain('disabled');

      const multiPlan: FleetBalancePlan = {
        ...singlePlan,
        changedCount: 2,
        underusedCount: 1,
        estimatedUpkeepDeltaPerTick: -1,
      };
      const multiHtml = renderTransitBalanceBannerHtml(multiPlan);
      expect(multiHtml).toContain('Est. upkeep -1.0🪙/t');
      expect(multiHtml).toContain('⚖️ Auto-Balance Fleet (2 lines)');
    });

    it('formats per-line badges and escapes XSS in title attributes', () => {
      expect(formatLineFleetBadgeHtml(undefined)).toBe('');

      const base: FleetBalanceAction = {
        lineId: 'x',
        lineName: 'X',
        mode: 'bus',
        currentFleet: 2,
        recommendedFleet: 2,
        delta: 0,
        peakLoadPct: 50,
        fareRevenue: 5,
        operatingCost: 4,
        netGoldPerTick: 1,
        status: 'balanced',
        reason: 'Fleet matches demand',
      };
      expect(formatLineFleetBadgeHtml(base)).toBe('');

      const over = formatLineFleetBadgeHtml({
        ...base,
        recommendedFleet: 4,
        delta: 2,
        status: 'overcrowded',
        reason: '<script>alert("x&\'y")</script>',
      });
      expect(over).toContain('transit-fleet-badge transit-fleet-over');
      expect(over).toContain('⚠️ +2 veh advised');
      expect(over).toContain(
        'title="&lt;script&gt;alert(&quot;x&amp;&#39;y&quot;)&lt;/script&gt;"'
      );
      expect(over).not.toContain('<script>');

      const cap = formatLineFleetBadgeHtml({
        ...base,
        currentFleet: MAX_TRANSIT_FLEET,
        recommendedFleet: MAX_TRANSIT_FLEET,
        delta: 0,
        status: 'overcrowded',
        reason: `At max fleet (${MAX_TRANSIT_FLEET}) — upgrade Cap Lv`,
      });
      expect(cap).toContain('transit-fleet-badge transit-fleet-over');
      expect(cap).toContain('⬆ Cap Lv advised');

      const trim = formatLineFleetBadgeHtml({
        ...base,
        currentFleet: 4,
        recommendedFleet: 2,
        delta: -2,
        status: 'underused',
        reason: 'Low load (20%) — trim -2 veh',
      });
      expect(trim).toContain('transit-fleet-badge transit-fleet-trim');
      expect(trim).toContain('✂️ -2 veh saves upkeep');
    });
  });
});
