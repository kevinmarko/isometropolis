import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { emergentTraitEffects, evaluateEmergentDistrictTraits } from '../sim/emergentTraits.ts';
import { evaluateNeighborhoods } from '../sim/neighborhoods.ts';
import { computeEconomyBreakdown } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';

describe('Emergent Neighborhood Traits & Housing Pressure', () => {
  it('assigns up to 2 organic traits from local district cluster metrics with explicit pros and cons', () => {
    const techAndHistoric = evaluateEmergentDistrictTraits({
      buildingCount: 10,
      heritageScore: 68,
      historicLotCount: 4,
      blightPct: 0,
      avgLandValue: 78,
      avgTransit: 30,
      multiFamilyShare: 0.1,
      inclusionaryZoning: false,
      techCount: 4,
      portCount: 0,
      resortCount: 0,
    });
    const ids = techAndHistoric.traits.map((t) => t.id);
    expect(ids).toContain('tech_hub');
    expect(ids).toContain('historic_quarter');
    expect(techAndHistoric.traits.length).toBeLessThanOrEqual(2);
    expect(techAndHistoric.housingPressurePct).toBeGreaterThan(45);
    expect(techAndHistoric.commuterDemandMult).toBeGreaterThan(1.1);

    // Inclusionary zoning + transit + multifamily eases housing pressure meaningfully
    const relieved = evaluateEmergentDistrictTraits({
      buildingCount: 10,
      heritageScore: 68,
      historicLotCount: 4,
      blightPct: 0,
      avgLandValue: 78,
      avgTransit: 75,
      multiFamilyShare: 0.6,
      inclusionaryZoning: true,
      techCount: 4,
      portCount: 0,
      resortCount: 0,
    });
    expect(relieved.housingPressurePct).toBeLessThan(techAndHistoric.housingPressurePct);

    const eff = emergentTraitEffects(techAndHistoric.traits);
    expect(eff.landValueDelta).toBeGreaterThan(0);
    expect(eff.tourismMultBonus).toBeGreaterThan(0);
    expect(eff.officeGoldBonus).toBeGreaterThan(0);
  });

  it('computes emergentTraits and housingPressurePct on live CityDistrict reports', () => {
    const w = new WorldState('living_pantheon', 6101);
    const civ = w.getChosenCiv();
    const cap = civ.capital!;
    const dist = w.createDistrict(civ.id, 'Marina Tech Quarter');
    const techStructs = ['office_tower', 'data_center', 'university', 'business_park', 'house', 'apartment'] as const;
    for (let i = 0; i < techStructs.length; i++) {
      const t = w.tiles[cap.y + 1 + Math.floor(i / 3)][cap.x + 1 + (i % 3)];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civ.id;
      t.districtId = dist.id;
      t.structure = techStructs[i];
      t.buildProgress = 100;
      t.powered = true;
      t.watered = true;
      t.landValue = 75;
    }

    const rep = evaluateNeighborhoods(w, civ);
    const dRep = rep.districtReports.find((r) => r.districtId === dist.id);
    expect(dRep).toBeDefined();
    expect(dRep!.emergentTraits?.some((t) => t.id === 'tech_hub')).toBe(true);
    expect(dRep!.housingPressurePct ?? 0).toBeGreaterThan(0);
    expect(dRep!.commuterDemandMult ?? 1).toBeGreaterThan(1);

    // Compare civ economy with Tech Hub trait active vs no traits (reuse sys so evaluateCitySystems doesn't overwrite neighborhoodReport)
    const sys = evaluateCitySystems(w).get(civ.id);
    civ.neighborhoodReport = rep;
    const baseEcon = computeEconomyBreakdown(w, civ, sys);
    civ.neighborhoodReport = {
      civId: civ.id,
      avgBuildingAgeYears: 1,
      heritageScore: 0,
      historicLotCount: 0,
      blightPct: 0,
      affordabilityPct: 75,
      tourismHeritageMult: 1,
      laborStaffingMult: 1,
      districtReports: [],
    };
    const noTraitEcon = computeEconomyBreakdown(w, civ, sys);
    expect(baseEcon.goldPerTick).toBeGreaterThan(noTraitEcon.goldPerTick);
  });
});
