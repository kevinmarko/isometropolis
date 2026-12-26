import { describe, expect, it } from 'vitest';
import {
  FISHING_SEASON_MULT,
  HUNTING_SEASON_MULT,
  fishingSeasonFactor,
  formatSeasonalHarvestNote,
  huntingSeasonFactor,
} from '../sim/seasons.ts';
import { huntFoodFor } from '../sim/hunting.ts';
import { seasonalFishYieldMultiplier } from '../sim/fishing.ts';
import { WorldState } from '../sim/engine.ts';
import { findBuildSiteForCiv } from '../sim/civAi.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

describe('Seasonal fishing & hunting scaling', () => {
  it('exposes consistent seasonal multipliers and 1.0 fallback when omitted', () => {
    expect(huntingSeasonFactor()).toBe(1);
    expect(fishingSeasonFactor()).toBe(1);
    expect(huntingSeasonFactor('Spring')).toBe(1.0);
    expect(huntingSeasonFactor('Autumn')).toBeGreaterThan(huntingSeasonFactor('Summer'));
    expect(huntingSeasonFactor('Winter')).toBeLessThan(huntingSeasonFactor('Spring'));
    expect(fishingSeasonFactor('Summer')).toBeGreaterThan(fishingSeasonFactor('Autumn'));
    expect(fishingSeasonFactor('Winter')).toBeLessThan(fishingSeasonFactor('Autumn'));
    expect(FISHING_SEASON_MULT.Summer).toBe(1.3);
    expect(HUNTING_SEASON_MULT.Autumn).toBe(1.25);
    expect(formatSeasonalHarvestNote('Autumn')).toContain('+25%');
    expect(formatSeasonalHarvestNote('Winter')).toContain('−20%');
  });

  it('scales huntFoodFor by season while keeping 1-arg compatibility', () => {
    expect(huntFoodFor(1)).toBe(11);
    expect(huntFoodFor(1, 'Spring')).toBe(11);
    expect(huntFoodFor(1, 'Autumn')).toBeGreaterThan(huntFoodFor(1, 'Spring'));
    expect(huntFoodFor(1, 'Winter')).toBeLessThan(huntFoodFor(1, 'Spring'));
    expect(huntFoodFor(3, 'Autumn')).toBe(Math.round(20 * 1.25));
    expect(huntFoodFor(3, 'Winter')).toBe(Math.round(20 * 0.8));
  });

  it('drives seasonalFishYieldMultiplier from the shared FISHING_SEASON_MULT baseline', () => {
    const sSummer = seasonalFishYieldMultiplier('Summer', 64, 115, 2026);
    const sWinter = seasonalFishYieldMultiplier('Winter', 64, 115, 2026);
    expect(sSummer).toBeGreaterThan(sWinter);
  });
});

describe('Rival AI library, campus & deposit site scoring parity', () => {
  it('clusters rival AI campus wings near its university and libraries near civic hubs', () => {
    const w = cachedWorldFromKey('ai-parity:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const rival = w.civs.find((c) => c.id !== w.chosenCivId)!;
    rival.era = 3;
    rival.population = 220;

    // Relocate rival's arena anchor to (60, 60) by removing distant town halls and placing one here.
    for (let y = 0; y < w.tiles.length; y++) {
      for (let x = 0; x < w.tiles[y].length; x++) {
        const t = w.tiles[y][x];
        if (t.ownerCivId === rival.id && t.structure === 'town_hall') {
          t.structure = 'none';
          t.ownerCivId = null;
        }
      }
    }
    // Carve flat buildable arena owned by rival with a road spine, town hall and university at (60, 60).
    for (let y = 50; y <= 72; y++) {
      for (let x = 50; x <= 72; x++) {
        const t = w.tiles[y][x];
        t.terrain = 'grass';
        t.elevation = 1;
        t.structure = 'none';
        t.zone = 'none';
        t.resourceNode = 'none';
        t.resourceAmount = 0;
        t.ownerCivId = rival.id;
      }
    }
    for (let x = 52; x <= 70; x++) {
      const road = w.tiles[61][x];
      road.structure = 'road';
      road.buildProgress = 100;
    }
    const th = w.tiles[60][58];
    th.structure = 'town_hall';
    th.buildProgress = 100;
    rival.capital = { x: 58, y: 60 };
    rival.cities = [{ x: 58, y: 60 }];
    const uni = w.tiles[60][60];
    uni.structure = 'university';
    uni.buildProgress = 100;

    const quadSite = findBuildSiteForCiv(w, rival, 'campus_quad');
    expect(quadSite).not.toBeNull();
    expect(Math.hypot(quadSite!.x - 60, quadSite!.y - 60)).toBeLessThanOrEqual(5);

    const libSite = findBuildSiteForCiv(w, rival, 'library');
    expect(libSite).not.toBeNull();
    expect(Math.hypot(libSite!.x - 60, libSite!.y - 60)).toBeLessThanOrEqual(6);

    // Deposit exploitation parity: coal_mine only lands on a coal seam, oil_derrick only on an oil field
    const seam = w.tiles[60][66];
    seam.resourceNode = 'coal';
    seam.resourceAmount = 140;
    const field = w.tiles[60][68];
    field.resourceNode = 'oil';
    field.resourceAmount = 180;
    expect(findBuildSiteForCiv(w, rival, 'coal_mine')).toMatchObject({ x: 66, y: 60 });
    expect(findBuildSiteForCiv(w, rival, 'oil_derrick')).toMatchObject({ x: 68, y: 60 });
  });
});
