import { describe, expect, it } from 'vitest';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { WORLD_SIM_TIMEOUT_MS } from './support/timeouts.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { evaluateUtilityPeakCrises, powerPlantCapacityMw } from '../sim/gridCrises.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import type { GridCrisisStatus, StructureType } from '../types.ts';

/**
 * PR #22 review F1/F2: the grid and water crises were tuned on 32-56 resident toy towns. These tests run
 * them at the scale real cities reach (the showcase is ~3,900 residents on 1 Power Works + 2 substations
 * + 2 aqueducts) so a reasonably built city is not stuck in Blackout / Low Pressure.
 */
describe('Grid & water crises at real city scale', () => {
  it('keeps the showcase metropolis out of blackout, pressurized in Spring, and still flags an under-built grid', async () => {
    const world = createShowcaseMetropolis();
    const civ = world.getChosenCiv();

    // ~60 ticks, then on to the next Spring. Advance the day clock as stepRealtime(1.35) would so the
    // run sees nights too (stepWorldTick alone never moves dayTime).
    const gridCounts: Partial<Record<GridCrisisStatus, number>> = {};
    let ticks = 0;
    while ((ticks < 60 || world.season !== 'Spring') && ticks < 84) {
      world.stepWorldTick();
      world.dayTime = (world.dayTime + 1.35 * 0.014) % 1;
      ticks++;
      const peak = civ.utilityPeakReport!;
      gridCounts[peak.gridStatus] = (gridCounts[peak.gridStatus] ?? 0) + 1;
      expect(peak.gridStatus, `tick ${ticks} (${world.season}, load ${peak.powerLoadPct}%)`).not.toBe(
        'grid_blackout'
      );
      await yieldToEventLoop();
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
    const strip = new Set<StructureType>(['substation', 'aqueduct', 'granary', 'botanical_dome']);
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
  }, WORLD_SIM_TIMEOUT_MS);

  it('rates one plant / one aqueduct for a few thousand residents, not for an ~8,000-resident city', () => {
    const world = createShowcaseMetropolis();
    const civ = world.getChosenCiv();
    civ.era = 5;
    civ.cities = civ.cities.slice(0, 1);
    world.season = 'Spring';
    world.dayTime = 0.45;

    const plantMw = powerPlantCapacityMw(5);
    expect(powerPlantCapacityMw(1)).toBe(57); // unchanged early-era rating
    expect(plantMw).toBeGreaterThan(450);

    const base = {
      basePowerCapacity: plantMw,
      powerPlants: 1,
      powerStageActive: true,
      buildingsTotal: 420,
      substationCount: 0,
      aqueductCount: 1,
      domeCount: 0,
      granaryCount: 1,
      waterPipeCount: 1,
      utilBudgetMult: 1.0,
    };

    // A ~3,000-resident city (~330 MW) on one plant + one aqueduct is healthy in Spring
    civ.population = 2600;
    const healthy = evaluateUtilityPeakCrises(world, civ, { ...base, powerDemand: 330 });
    expect(healthy.gridStatus).toBe('nominal');
    expect(healthy.waterStatus).toBe('pressurized');

    // An ~8,000-resident city (~900 MW) on the same single plant and aqueduct is badly under-built
    civ.population = 8000;
    const overgrown = evaluateUtilityPeakCrises(world, civ, { ...base, powerDemand: 900 });
    expect(overgrown.gridStatus).toBe('grid_blackout');
    expect(overgrown.industrialOutputMult).toBeLessThan(1);
    expect(overgrown.waterStatus).toBe('low_pressure');
    expect(overgrown.lowPressureBuildingCount).toBeGreaterThan(0);

    // In between (~600 MW): rolling brownouts
    const strained = evaluateUtilityPeakCrises(world, civ, { ...base, powerDemand: 600 });
    expect(strained.gridStatus).toBe('rolling_brownouts');
  });
});
