import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { WeatherCell } from '../types.ts';
import { SNOWY_WINTER_CHANCE, isSnowyWinter, winterYearAt } from '../sim/seasons.ts';
import { seasonForMonth } from '../sim/calendar.ts';
import { WorldState } from '../sim/engine.ts';
import {
  Weather3D,
  precipitationTargets,
  seasonLookAt,
  type WeatherFrame,
} from '../render3d/fx/weather3d.ts';
import { getWeatherUniforms } from '../render3d/materials3d.ts';

const cell = (): WeatherCell => ({
  id: 1, type: 'rain', x: 50, y: 50, vx: 0, vy: 0, radius: 4.5, duration: 12, maxDuration: 22,
});

function frame(over: Partial<WeatherFrame> = {}): WeatherFrame {
  const camera = new THREE.OrthographicCamera(-10, 10, 6, -6, 1, 1000);
  camera.position.set(250, 200, 250);
  camera.lookAt(50, 0, 50);
  camera.updateMatrixWorld();
  return {
    camera, target: new THREE.Vector3(50, 0, 50), halfW: 14, halfH: 9, zoom: 1.2, dpr: 1, dayTime: 0.4,
    nightFactor: 0, timeSec: 0, season: 'Winter', weather: [], ...over,
  };
}

afterEach(() => {
  delete (globalThis as { __wx?: unknown }).__wx;
});

describe('isSnowyWinter', () => {
  it('is deterministic for a seed and year', () => {
    for (const seed of [1, 2026, 99991]) {
      for (let y = 1; y <= 20; y++) expect(isSnowyWinter(seed, y)).toBe(isSnowyWinter(seed, y));
    }
  });

  it('snows in roughly the target share of winters, across seeds', () => {
    for (const seed of [2026, 7, 424242]) {
      let snowy = 0;
      for (let y = 1; y <= 200; y++) if (isSnowyWinter(seed, y)) snowy++;
      const f = snowy / 200;
      expect(f).toBeGreaterThan(0.4);
      expect(f).toBeLessThan(0.7);
    }
    expect(SNOWY_WINTER_CHANCE).toBeCloseTo(0.55, 2);
  });

  it('differs between seeds and is not a constant', () => {
    const a = Array.from({ length: 60 }, (_, y) => isSnowyWinter(2026, y + 1));
    const b = Array.from({ length: 60 }, (_, y) => isSnowyWinter(31337, y + 1));
    expect(a.some(Boolean) && a.some((x) => !x)).toBe(true);
    expect(a).not.toEqual(b);
  });

  it('keeps one answer across a whole winter, its autumn build-up and its spring melt', () => {
    const seed = 2026;
    for (let year = 2; year <= 30; year++) {
      // Months 7-12 of `year` (Autumn build-up and Winter) all belong to this winter...
      for (let m = 7; m <= 12; m++) expect(winterYearAt(year, (m - 1) / 12)).toBe(year);
      // ...and the melt in Spring of the next year (months 1-6) still reads this winter.
      for (let m = 1; m <= 6; m++) expect(winterYearAt(year + 1, (m - 1) / 12)).toBe(year);
      expect(isSnowyWinter(seed, winterYearAt(year + 1, 0.05))).toBe(isSnowyWinter(seed, winterYearAt(year, 0.9)));
    }
    // Winter is months 10-12 of one visible year, so it never spans a year boundary.
    expect(seasonForMonth(10)).toBe('Winter');
    expect(seasonForMonth(12)).toBe('Winter');
    expect(seasonForMonth(1)).toBe('Spring');
  });

  it('WorldState exposes one flag per winter, from build-up through melt', () => {
    const w = new WorldState('living_pantheon', 2026, true);
    expect(w.worldSeed).toBe(2026);
    const flagAt = (year: number, month: number): boolean => {
      w.year = year;
      w.month = month;
      return w.getSnowyWinter();
    };
    for (let year = 2; year <= 25; year++) {
      const flag = isSnowyWinter(2026, year);
      // Autumn build-up (7-9) and Winter (10-12) of `year`, then Spring (1-6) of the next year: one winter, one answer.
      for (let m = 7; m <= 12; m++) expect(flagAt(year, m)).toBe(flag);
      for (let m = 1; m <= 6; m++) expect(flagAt(year + 1, m)).toBe(flag);
    }
  });
});

describe('mild winter weather', () => {
  it('has zero snow targets and rain or drizzle in its place; a snowy winter keeps snow', () => {
    expect(precipitationTargets('Winter', false, 0).snow).toBe(0);
    expect(precipitationTargets('Winter', false, 0).rain).toBeGreaterThan(0);
    expect(precipitationTargets('Winter', false, 0.9)).toEqual({ rain: 0.9, snow: 0 });
    expect(precipitationTargets('Winter', true, 0.9)).toEqual({ rain: 0, snow: 0.9 });
    expect(precipitationTargets('Winter', true, 0).snow).toBeGreaterThan(0);
    expect(precipitationTargets('Autumn', false, 0.5)).toEqual({ rain: 0.5, snow: 0 });
  });

  it('seasonLookAt gives a mild winter no snow cover but a frosty grade, all through the melt', () => {
    for (const y of [0.02, 0.1, 0.72, 0.9, 0.99]) expect(seasonLookAt('Winter', y, false).winter).toBe(0);
    expect(seasonLookAt('Winter', 0.9, true).winter).toBeGreaterThan(0.9);
    expect(seasonLookAt('Winter', 0.9, false).frost).toBeGreaterThan(0.5);
    expect(seasonLookAt('Winter', 0.9, true).frost).toBe(0);
    expect(seasonLookAt('Winter', undefined, false).flurry).toBe(0);
  });

  it('Weather3D shows rain, no snow, no snow cover and a cold grade', () => {
    const w = new Weather3D(new THREE.Scene());
    const g = { uAutumn: { value: 0 }, uWinterG: { value: 0 }, uWetG: { value: 0 } };
    for (let i = 0; i < 40; i++) w.update(frame({ timeSec: i * 0.25, snowyWinter: false, weather: [cell()] }), g);
    expect(w.snowPoints.visible).toBe(false);
    expect(w.rainLines.visible).toBe(true);
    expect(getWeatherUniforms().uWinter.value).toBeLessThan(0.01);
    expect(g.uWinterG.value).toBeGreaterThan(0.5);
  });

  it('a snowy winter still snows', () => {
    const w = new Weather3D(new THREE.Scene());
    for (let i = 0; i < 40; i++) w.update(frame({ timeSec: i * 0.25, snowyWinter: true }));
    expect(w.snowPoints.visible).toBe(true);
    expect(getWeatherUniforms().uWinter.value).toBeGreaterThan(0.9);
  });

  it('the __wx debug override can still force snow in a mild winter', () => {
    (globalThis as { __wx?: unknown }).__wx = { season: 'Winter', snow: 1 };
    const w = new Weather3D(new THREE.Scene());
    for (let i = 0; i < 40; i++) w.update(frame({ timeSec: i * 0.25, snowyWinter: false }));
    expect(w.snowPoints.visible).toBe(true);
    expect(getWeatherUniforms().uWinter.value).toBeGreaterThan(0.9);
  });
});

describe('snowy-winter seed survives a save', () => {
  it('serialize → deserialize keeps worldSeed, so the same winters stay snowy', () => {
    const w = new WorldState('living_pantheon', 777);
    const back = WorldState.deserialize(w.serialize());
    expect(back.worldSeed).toBe(777);
    for (let y = 1; y < 30; y++) {
      expect(isSnowyWinter(back.worldSeed, y)).toBe(isSnowyWinter(777, y));
    }
  });
});
