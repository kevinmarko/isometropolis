/**
 * The slow, whole-showcase run from gridCrisesScale.test.ts, moved here with its assertions unchanged so that file stays in the fast tier.
 * It steps a full world for dozens of ticks (tens of seconds locally, ~2.2x that on CI), so this file is listed in
 * HEAVY_TESTS (vitest.config.ts), passes its own timeout (support/timeouts.ts) and yields to the event loop each tick
 * (support/eventLoop.ts) so vitest's 60 s worker RPC timeout cannot fire mid-test.
 */
import { describe, expect, it } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import type { GridCrisisStatus, StructureType } from '../types.ts';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { SHOWCASE_SIM_TIMEOUT_MS } from './support/timeouts.ts';

describe('Grid & water crises at real city scale', () => {
  it('keeps the showcase metropolis out of blackout, pressurized in Spring, and still flags an under-built grid', async () => {
    const world = createShowcaseMetropolis();
    const civ = world.getChosenCiv();

    // ~60 ticks, then on to the next Spring. Advance the day clock as stepRealtime(1.35) would so the
    // run sees nights too (stepWorldTick alone never moves dayTime).
    const gridCounts: Partial<Record<GridCrisisStatus, number>> = {};
    let ticks = 0;
    while ((ticks < 60 || world.season !== 'Spring') && ticks < 84) {
      await yieldToEventLoop(); // one event-loop turn per tick: see support/eventLoop.ts
      world.stepWorldTick();
      world.dayTime = (world.dayTime + 1.35 * 0.014) % 1;
      ticks++;
      const peak = civ.utilityPeakReport!;
      gridCounts[peak.gridStatus] = (gridCounts[peak.gridStatus] ?? 0) + 1;
      expect(peak.gridStatus, `tick ${ticks} (${world.season}, load ${peak.powerLoadPct}%)`).not.toBe(
        'grid_blackout'
      );
    }
    expect(world.season).toBe('Spring');
    expect(civ.population).toBeGreaterThan(3000);
    expect(civ.utilityPeakReport!.waterStatus).toBe('pressurized');
    expect(civ.utilityPeakReport!.lowPressureBuildingCount).toBe(0);
    // Mostly nominal / peaking strain; brownouts are an occasional night-time nudge
    expect((gridCounts.nominal ?? 0) + (gridCounts.peaking_strain ?? 0)).toBeGreaterThanOrEqual(
      Math.round(ticks * 0.75)
    );

    // Spring midday is nominal; the Winter-midnight worst case is at most rolling brownouts...
    world.dayTime = 0.45;
    evaluateCitySystems(world);
    expect(civ.utilityPeakReport!.gridStatus).toBe('nominal');
    world.season = 'Winter';
    world.dayTime = 0.92;
    evaluateCitySystems(world);
    expect(civ.utilityPeakReport!.gridStatus).not.toBe('grid_blackout');
    expect(civ.utilityPeakReport!.powerLoadPct).toBeLessThanOrEqual(135);

    // ...and Emergency Peaking (affordable from this treasury) takes it back to strain or better
    world.setGridPriorityMode('emergency_peaking');
    expect(['nominal', 'peaking_strain']).toContain(civ.utilityPeakReport!.gridStatus);
    world.setGridPriorityMode('balanced');

    // Under-built: strip the substations, aqueducts, granaries and domes. Summer midnight now browns out
    // (or blacks out) and water drops to Low Pressure.
    const strip = new Set<StructureType>([
      'substation',
      'aqueduct',
      'granary',
      'botanical_dome',
      // The utilities overhaul's extra generation and water buffers (the showcase's wind turbine and water
      // towers, an incinerator the AI may build mid-run): without them the "under-built" city is not under-built.
      'wind_turbine',
      'solar_farm',
      'gas_plant',
      'nuclear_plant',
      'incinerator',
      'water_tower',
      // Without player auto-build sprawl during the 60-84 tick warmup, Showcase City's main power_plant alone holds
      // Summer midnight at peaking_strain unless it is also stripped.
      'power_plant',
    ]);
    let stripped = 0;
    for (const row of world.tiles) {
      for (const t of row) {
        if (t.ownerCivId === civ.id && strip.has(t.structure)) {
          t.structure = 'none';
          t.multiTileOrigin = null;
          t.multiTileSize = null;
          stripped++;
        }
      }
    }
    expect(stripped).toBeGreaterThanOrEqual(4);
    world.season = 'Summer';
    world.dayTime = 0.92;
    evaluateCitySystems(world);
    const under = civ.utilityPeakReport!;
    expect(under.substationCount).toBe(0);
    expect(['rolling_brownouts', 'grid_blackout']).toContain(under.gridStatus);
    expect(under.brownoutBuildingCount).toBeGreaterThan(0);
    expect(under.waterStatus).toBe('low_pressure');
    expect(under.lowPressureBuildingCount).toBeGreaterThan(0);
  }, SHOWCASE_SIM_TIMEOUT_MS);
});
