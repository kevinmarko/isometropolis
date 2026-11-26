import { describe, expect, it } from 'vitest';
import { evaluateUtilityPeakCrises, powerPlantCapacityMw } from '../sim/gridCrises.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';

/**
 * PR #22 review F1/F2: the grid and water crises were tuned on 32-56 resident toy towns. These tests run
 * them at the scale real cities reach (the showcase is ~3,900 residents on 1 Power Works + 2 substations
 * + 2 aqueducts) so a reasonably built city is not stuck in Blackout / Low Pressure.
 */
describe('Grid & water crises at real city scale', () => {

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
