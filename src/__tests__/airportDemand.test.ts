import { describe, expect, it } from 'vitest';
import {
  AIRPORT_NOISE,
  AIRPORT_TECH_DEMAND,
  AIRPORT_TOURISM_WEIGHT,
  airportTechDemandMult,
  airportTier,
  aviationNoisePenalty,
  refreshCivAviation,
} from '../sim/aviation.ts';
import { stampAirportDemo } from '../sim/aviationDemo.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { pickArchetypeForZone } from '../sim/civAi.ts';
import { computeHappiness, invalidateHappinessCache } from '../sim/happiness.ts';
import type { Desirability } from '../sim/desirability.ts';
import type { WorldState } from '../sim/engine.ts';
import type { Tile } from '../types.ts';
import { addPowerPlant, makeFlatAviationWorld } from './helpers/aviationWorld.ts';

function owned(w: WorldState): Tile[] {
  const out: Tile[] = [];
  for (const row of w.tiles) for (const t of row) if (t.ownerCivId === w.chosenCivId) out.push(t);
  return out;
}

function airArrivals(tier: 0 | 1 | 2 | 3): number {
  const w = makeFlatAviationWorld(3);
  if (tier > 0) stampAirportDemo(w, 40, 40, tier);
  addPowerPlant(w, 37, 41);
  evaluateCitySystems(w);
  const civ = w.getChosenCiv();
  expect(airportTier(civ)).toBe(tier);
  return civ.tourism?.arrivalsByGateway.airport ?? 0;
}

describe('high-tech demand bonus', () => {
  it('scales with tier, each step smaller than the last, and never reaches the cap', () => {
    const m = [0, 1, 2, 3].map(airportTechDemandMult);
    expect(m[0]).toBe(1);
    expect(m[1]).toBeCloseTo(1.125, 9);
    expect(m[2]).toBeCloseTo(1.1875, 9);
    expect(m[3]).toBeCloseTo(1.21875, 9);
    for (let i = 1; i < 4; i++) expect(m[i]).toBeGreaterThan(m[i - 1]);
    expect(m[2] - m[1]).toBeLessThan(m[1] - m[0]);
    expect(m[3] - m[2]).toBeLessThan(m[2] - m[1]);
    for (const t of [3, 4, 99, Number.POSITIVE_INFINITY]) {
      expect(airportTechDemandMult(t)).toBeLessThanOrEqual(1 + AIRPORT_TECH_DEMAND.cap);
    }
    expect(airportTechDemandMult(-2)).toBe(1);
    expect(airportTechDemandMult(Number.NaN)).toBe(1);
  });

  it('two international airports give the same bonus as one (tier is the best complex)', () => {
    const w = makeFlatAviationWorld(3);
    stampAirportDemo(w, 40, 40, 3);
    const civ = w.getChosenCiv();
    refreshCivAviation(w.tiles, civ, owned(w));
    const one = airportTechDemandMult(airportTier(civ));
    stampAirportDemo(w, 70, 40, 3);
    refreshCivAviation(w.tiles, civ, owned(w));
    expect(civ.aviation?.operatingAirports).toBe(2);
    expect(airportTechDemandMult(airportTier(civ))).toBe(one);
  });

  it('downtown commercial growth picks offices, business parks and data centers more often with an airport', () => {
    const w = makeFlatAviationWorld(3);
    const civ = w.getChosenCiv();
    civ.educationLevel = 85;
    const t = w.tiles[70][70];
    t.zone = 'commercial';
    t.powered = true;
    const des: Desirability = {
      zone: 'commercial',
      score: 80,
      tier: 3,
      factors: [],
      inputs: {
        landValue: 80,
        pollution: 0,
        noise: 0,
        crime: 0,
        blight: 0,
        transit: 50,
        education: 80,
        health: 50,
        police: 50,
        fire: 50,
        jobAccess: 50,
        customerAccess: 50,
        workerAccess: 50,
        freightAccess: 50,
        demand: 50,
      },
    };
    const TECH = new Set(['office_tower', 'business_park', 'data_center']);
    const techShare = (tier: 0 | 3): number => {
      civ.aviation = { tier, operatingAirports: tier ? 1 : 0, modularAirports: 0, modularArrivalWeight: 0, noisyHomes: 0, totalHomes: 0 };
      let hits = 0;
      const N = 400;
      for (let i = 0; i < N; i++) {
        const r = (i + 0.5) / N;
        if (TECH.has(pickArchetypeForZone(w, t, 'commercial', 3, des, undefined, () => r))) hits++;
      }
      return hits / N;
    };
    const without = techShare(0);
    const withAirport = techShare(3);
    expect(without).toBeGreaterThan(0.2);
    expect(withAirport).toBeGreaterThan(without);
    // Capped: weights rise by at most 25%, so the share cannot rise by more than that either
    expect(withAirport).toBeLessThanOrEqual(without * (1 + AIRPORT_TECH_DEMAND.cap) + 0.01);
  });
});

describe('tourism arrivals', () => {
  it('rise with airport tier', () => {
    const a = [0, 1, 2, 3].map((t) => airArrivals(t as 0 | 1 | 2 | 3));
    expect(a[0]).toBe(0);
    expect(a[1]).toBeGreaterThan(0);
    expect(a[2]).toBeGreaterThan(a[1]);
    expect(a[3]).toBeGreaterThan(a[2]);
    expect(AIRPORT_TOURISM_WEIGHT[3]).toBeGreaterThan(AIRPORT_TOURISM_WEIGHT[2]);
  });
});

describe('runway noise', () => {
  it('counts homes within the radius and costs at most the capped happiness points', () => {
    const w = makeFlatAviationWorld(3);
    stampAirportDemo(w, 40, 40, 1);
    const civ = w.getChosenCiv();
    const home = (x: number, y: number): void => {
      const t = w.tiles[y][x];
      t.structure = 'house';
      t.zone = 'residential';
      t.buildProgress = 100;
    };
    home(43 + AIRPORT_NOISE.radius, 40); // inside the radius
    home(43 + AIRPORT_NOISE.radius + 1, 40); // just outside
    for (let i = 0; i < 8; i++) home(80 + i, 90); // far away
    refreshCivAviation(w.tiles, civ, owned(w));
    expect(civ.aviation?.noisyHomes).toBe(1);
    expect(civ.aviation?.totalHomes).toBe(10);
    expect(aviationNoisePenalty(civ)).toBeCloseTo(0.1 * AIRPORT_NOISE.pointsPerShare, 9);
    civ.aviation = { ...civ.aviation!, noisyHomes: 10 };
    expect(aviationNoisePenalty(civ)).toBe(AIRPORT_NOISE.maxPenalty);
    expect(aviationNoisePenalty(undefined)).toBe(0);
  });

  it('lowers the "Clean air & quiet" need by the penalty and says why', () => {
    const w = makeFlatAviationWorld(3);
    const civ = w.getChosenCiv();
    evaluateCitySystems(w);
    civ.aviation = { tier: 1, operatingAirports: 1, modularAirports: 1, modularArrivalWeight: 18, noisyHomes: 0, totalHomes: 10 };
    invalidateHappinessCache();
    const quiet = computeHappiness(w, civ).needs.find((n) => n.id === 'air')!;
    civ.aviation = { ...civ.aviation, noisyHomes: 10 };
    invalidateHappinessCache();
    const loud = computeHappiness(w, civ).needs.find((n) => n.id === 'air')!;
    expect(quiet.score - loud.score).toBeGreaterThan(0);
    expect(quiet.score - loud.score).toBeLessThanOrEqual(AIRPORT_NOISE.maxPenalty + 1);
    expect(loud.detail).toMatch(/runway/);
    expect(quiet.detail).not.toMatch(/runway/);
  });
});
