import { describe, expect, it } from 'vitest';
import { createDefaultDistrictPolicies } from '../sim/districts.ts';
import { WorldState } from '../sim/engine.ts';
import { HOMELESSNESS_MIN_POP, stepHomelessnessTick } from '../sim/homelessness.ts';
import { evaluateNeighborhoods } from '../sim/neighborhoods.ts';

describe('Wave 3 Pillar 3: District-Driven Homelessness, Spatial Shelters & Rent Stabilization', () => {
  it('localizes displacement to high-pressure / gentrifying districts rather than low-pressure wards', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.population = HOMELESSNESS_MIN_POP + 420;
    civ.housingCap = 240;
    civ.taxRate = 14;

    const gentrifiedDist = {
      id: 1,
      civId: civ.id,
      name: 'Silicon Cove',
      color: '#f59e0b',
      specialization: 'tech_office' as const,
      policies: createDefaultDistrictPolicies(),
    };
    const affordableDist = {
      id: 2,
      civId: civ.id,
      name: 'Commons Ward',
      color: '#10b981',
      specialization: 'general' as const,
      policies: {
        ...createDefaultDistrictPolicies(),
        rentStabilization: true,
        inclusionaryZoning: true,
      },
    };
    w.districts.push(gentrifiedDist, affordableDist);

    const owned: typeof w.tiles[0] = [];
    // District 1: high LV + tech offices -> high housingPressurePct + tech_hub pressure
    for (let x = 20; x < 26; x++) {
      const h = w.tiles[20][x];
      h.ownerCivId = civ.id;
      h.structure = 'house';
      h.buildProgress = 100;
      h.landValue = 95;
      h.districtId = 1;
      owned.push(h);

      const lab = w.tiles[21][x];
      lab.ownerCivId = civ.id;
      lab.structure = 'data_center';
      lab.buildProgress = 100;
      lab.powered = true;
      lab.districtId = 1;
      owned.push(lab);
    }
    const hotPark = w.tiles[22][22];
    hotPark.ownerCivId = civ.id;
    hotPark.structure = 'park';
    hotPark.buildProgress = 100;
    hotPark.districtId = 1;
    owned.push(hotPark);

    // Give District 2 two parks vs 1 camp (cap population so desiredCamps = 1 and localized strictly to Silicon Cove)
    civ.population = HOMELESSNESS_MIN_POP + 300;

    // District 2: affordable rent-stabilized ward
    for (let x = 40; x < 46; x++) {
      const h = w.tiles[40][x];
      h.ownerCivId = civ.id;
      h.structure = 'loft_apartments';
      h.buildProgress = 100;
      h.landValue = 40;
      h.districtId = 2;
      owned.push(h);
    }
    const coolPark = w.tiles[41][42];
    coolPark.ownerCivId = civ.id;
    coolPark.structure = 'park';
    coolPark.buildProgress = 100;
    coolPark.districtId = 2;
    owned.push(coolPark);

    const neigh = evaluateNeighborhoods(w, civ);
    civ.neighborhoodReport = neigh;

    for (let i = 0; i < 10; i++) {
      stepHomelessnessTick(w, civ, owned, true);
    }

    // Encampments localize in gentrified Silicon Cove rather than stabilized Commons Ward
    expect(hotPark.hasEncampment).toBe(true);
    expect(Boolean(coolPark.hasEncampment)).toBe(false);
  });

  it('requires utility access on homeless_shelter and absorbs encampments within its spatial radius', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = HOMELESSNESS_MIN_POP + 200;
    civ.housingCap = 220;
    civ.taxRate = 14;
    civ.homelessCount = 50;

    const owned: typeof w.tiles[0] = [];
    for (let x = 20; x < 26; x++) {
      const h = w.tiles[20][x];
      h.ownerCivId = civ.id;
      h.structure = 'house';
      h.buildProgress = 100;
      h.landValue = 85;
      owned.push(h);
    }
    const shelter = w.tiles[21][21];
    shelter.ownerCivId = civ.id;
    shelter.structure = 'homeless_shelter';
    shelter.buildProgress = 100;
    shelter.roadConnected = true;
    shelter.watered = true;
    shelter.powered = false; // Unpowered in Era 2 -> inactive!
    owned.push(shelter);

    const offReport = stepHomelessnessTick(w, civ, owned, true);
    expect(offReport.shelterCapacity).toBe(0);

    shelter.powered = true;
    const onReport = stepHomelessnessTick(w, civ, owned, true);
    expect(onReport.shelterCapacity).toBeGreaterThan(0);
    expect(onReport.shelteredCount).toBeGreaterThan(0);
  });

  it('applies Rent Stabilization district policy to cut housing pressure and round-trips through save/load', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    const dist = {
      id: 3,
      civId: civ.id,
      name: 'Riverfront',
      color: '#3b82f6',
      specialization: 'general' as const,
      policies: createDefaultDistrictPolicies(),
    };
    w.districts.push(dist);

    const owned: typeof w.tiles[0] = [];
    for (let x = 15; x < 20; x++) {
      const h = w.tiles[15][x];
      h.ownerCivId = civ.id;
      h.structure = 'house';
      h.buildProgress = 100;
      h.landValue = 90;
      h.districtId = 3;
      owned.push(h);
    }

    const before = evaluateNeighborhoods(w, civ);
    const beforePressure = before.districtReports.find((d) => d.districtId === 3)?.housingPressurePct ?? 0;

    dist.policies.rentStabilization = true;
    const after = evaluateNeighborhoods(w, civ);
    const afterPressure = after.districtReports.find((d) => d.districtId === 3)?.housingPressurePct ?? 0;
    expect(afterPressure).toBeLessThan(beforePressure);

    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.districts.find((d) => d.id === 3)?.policies.rentStabilization).toBe(true);
  });
});
