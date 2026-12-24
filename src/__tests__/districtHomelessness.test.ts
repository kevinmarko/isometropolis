import { describe, expect, it } from 'vitest';
import { createDefaultDistrictPolicies } from '../sim/districts.ts';
import { WorldState } from '../sim/engine.ts';
import { HOMELESSNESS_MIN_POP, stepHomelessnessTick } from '../sim/homelessness.ts';
import { evaluateNeighborhoods } from '../sim/neighborhoods.ts';

describe('Wave 3 Pillar 3: District-Driven Homelessness, Spatial Shelters & Rent Stabilization', () => {
  it('with no districts the first camp appears by the most expensive homes', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.population = HOMELESSNESS_MIN_POP + 420;
    civ.housingCap = civ.population;
    civ.taxRate = 14;
    civ.homelessCount = 40;

    const owned: typeof w.tiles[0] = [];
    const lot = (x: number, y: number, structure: 'house' | 'park', landValue: number) => {
      const t = w.tiles[y][x];
      t.ownerCivId = civ.id;
      t.structure = structure;
      t.buildProgress = 100;
      t.landValue = landValue;
      t.districtId = null;
      owned.push(t);
      return t;
    };
    // Twelve cheap corners, each a park beside a cheap home, and one park beside the expensive homes.
    const cheapParks = [];
    for (let i = 0; i < 12; i++) {
      lot(20 + i * 2, 20, 'house', 48);
      cheapParks.push(lot(20 + i * 2, 21, 'park', 48));
    }
    for (let x = 60; x < 64; x++) lot(x, 60, 'house', 95);
    const richPark = lot(60, 61, 'park', 95);

    const report = stepHomelessnessTick(w, civ, owned, true);

    expect(report.encampmentCount).toBe(1);
    expect(richPark.hasEncampment).toBe(true);
    expect(cheapParks.some((t) => t.hasEncampment)).toBe(false);
  });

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

describe('Homelessness advice the player can follow', () => {
  /** A crowded, expensive, highly taxed town with `unhoused` people and no districts. */
  function town(era: 1 | 2, population = 500, unhoused = 60) {
    const w = new WorldState();
    w.districts = [];
    const civ = w.getChosenCiv();
    civ.era = era;
    civ.population = population;
    civ.housingCap = Math.round(population * 0.8);
    civ.taxRate = 14;
    civ.taxPolicy = undefined;
    civ.homelessCount = unhoused;
    const owned: typeof w.tiles[0] = [];
    for (let x = 20; x < 26; x++) {
      const h = w.tiles[20][x];
      h.ownerCivId = civ.id;
      h.structure = 'house';
      h.buildProgress = 100;
      h.landValue = 90;
      h.districtId = null;
      owned.push(h);
    }
    const summary = (): string => stepHomelessnessTick(w, civ, owned, false).summary;
    return { w, civ, owned, summary };
  }

  function paintDistrict(t: ReturnType<typeof town>, policies: Partial<ReturnType<typeof createDefaultDistrictPolicies>> = {}) {
    t.w.districts.push({
      id: 1,
      civId: t.civ.id,
      name: 'Old Town',
      color: '#10b981',
      specialization: 'general',
      policies: { ...createDefaultDistrictPolicies(), ...policies },
    });
    for (const h of t.owned) h.districtId = 1;
  }

  it('no districts: says to paint a district first', () => {
    const text = town(2).summary();
    expect(text).toMatch(/first paint a district/i);
    expect(text.indexOf('paint a district')).toBeLessThan(text.indexOf('Rent Stabilization'));
  });

  it('with a district: says to turn on the policies not yet covering every home', () => {
    const plain = town(2);
    paintDistrict(plain);
    expect(plain.summary()).toMatch(/turn on Rent Stabilization/i);
    expect(plain.summary()).not.toMatch(/paint a district/i);

    const stabilized = town(2);
    paintDistrict(stabilized, { rentStabilization: true });
    expect(stabilized.summary()).toMatch(/turn on Inclusionary Zoning/i);
    expect(stabilized.summary()).not.toMatch(/Rent Stabilization/);
  });

  it('with a home outside the district: never repeats a policy that is already on', () => {
    const partial = town(2);
    paintDistrict(partial, { rentStabilization: true });
    partial.owned[0].districtId = null;
    partial.owned[1].districtId = null;
    const text = partial.summary();
    expect(text).not.toMatch(/turn on Rent Stabilization/i);
    expect(text).toMatch(/turn on Inclusionary Zoning/i);
    expect(text).toMatch(/paint your districts over the homes still outside them/i);

    const both = town(2);
    paintDistrict(both, { rentStabilization: true, inclusionaryZoning: true });
    both.owned[0].districtId = null;
    expect(both.summary()).not.toMatch(/turn on/i);
    expect(both.summary()).toMatch(/homes still outside them/i);
  });

  it('early-era town is not told to add lofts', () => {
    const text = town(1).summary();
    expect(text).not.toMatch(/loft|Adapt Old Building/i);
    // Shelters cannot be built yet either; what is left can all be done today.
    expect(text).not.toMatch(/Homeless Shelter/i);
    expect(text).toMatch(/zone more homes/i);
    expect(text).toMatch(/lower the residential tax/i);
  });

  it('from Age II it names how to get lofts and a shelter', () => {
    const text = town(2).summary();
    expect(text).toMatch(/lofts with Adapt Old Building/);
    expect(text).toMatch(/build a Homeless Shelter/);
  });

  it('crisis with offline shelters says they lack road, water or power', () => {
    const t = town(2);
    const shelter = t.w.tiles[22][22];
    shelter.ownerCivId = t.civ.id;
    shelter.structure = 'homeless_shelter';
    shelter.buildProgress = 100;
    shelter.roadConnected = true;
    shelter.watered = true;
    shelter.powered = false;
    t.owned.push(shelter);

    const report = stepHomelessnessTick(t.w, t.civ, t.owned, false);
    expect(report.status).toBe('crisis');
    expect(report.summary).toMatch(/1 Homeless Shelter lacks power/);
    expect(report.summary).not.toMatch(/build a(nother)? Homeless Shelter/i);

    shelter.watered = false;
    shelter.roadConnected = false;
    expect(t.summary()).toMatch(/lacks road, water and power/);
  });

  it('a tight market also lists what is offline and what to do', () => {
    const t = town(2, 1000, 20);
    const report = stepHomelessnessTick(t.w, t.civ, t.owned, false);
    expect(report.status).toBe('tight');
    expect(report.summary).toMatch(/first paint a district/i);
  });
});
