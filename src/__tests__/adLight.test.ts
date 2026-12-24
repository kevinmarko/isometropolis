/**
 * [ad-light] Light and atmosphere art-direction pass (docs/art-direction/ad11_light_atmosphere.md): a rosier dawn sun,
 * a lifted night horizon, the night contrast, the moonlit-ground fill and the day-weighted AO blend. Headless: pure
 * lighting numbers only.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AO_BLEND_DAY, NIGHT_CONTRAST, computeEnvironmentLighting, gtaoBlendFor } from '../render3d/renderer3d.ts';
import { MOON_FILL } from '../render3d/materials3d.ts';

const NOON = 0.45;
const DAWN = 0.19;
const MIDNIGHT = 0;

const lum = (hex: string): number => {
  const c = new THREE.Color(hex);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
};

describe('ad-light: dawn', () => {
  it('the dawn sun is a rosy orange (red well above green, green well above blue) and warmer than noon', () => {
    const dawn = computeEnvironmentLighting(DAWN, 'Summer', 'high');
    const day = computeEnvironmentLighting(NOON, 'Summer', 'high');
    const d = new THREE.Color(dawn.sunColor);
    const n = new THREE.Color(day.sunColor);
    expect(dawn.weights.dawn).toBeGreaterThan(0.95);
    expect(d.g / d.r).toBeLessThan(n.g / n.r);
    expect(d.b / d.r).toBeLessThan(0.78);
    expect(d.g).toBeGreaterThan(d.b);
  });
});

describe('ad-light: night horizon', () => {
  it('the night sky horizon is lifted clear of the night haze, so the dark sea has an edge to read against', () => {
    const e = computeEnvironmentLighting(MIDNIGHT, 'Summer', 'high');
    expect(lum(e.skyHorizonColor)).toBeGreaterThan(lum(e.fogColor) * 1.5);
    expect(lum(e.skyTopColor)).toBeLessThan(lum(e.skyHorizonColor));
  });
});

describe('ad-light: night contrast', () => {
  it('contrast is 0.12 by day and eases to NIGHT_CONTRAST at full night, smoothly', () => {
    expect(computeEnvironmentLighting(NOON, 'Summer', 'high').grade.uContrast).toBeCloseTo(0.12, 6);
    expect(computeEnvironmentLighting(MIDNIGHT, 'Summer', 'high').grade.uContrast).toBeCloseTo(NIGHT_CONTRAST, 6);
    let prev = computeEnvironmentLighting(0, 'Summer', 'high').grade.uContrast;
    for (let i = 1; i <= 500; i++) {
      const c = computeEnvironmentLighting((i % 500) / 500, 'Summer', 'high').grade.uContrast;
      expect(Math.abs(c - prev)).toBeLessThan(0.006);
      prev = c;
    }
  });
});

describe('ad-light: moonlit ground and AO blend', () => {
  it('the moonlight on open ground stays cool (blue at least twice red) and modest', () => {
    expect(MOON_FILL[2]).toBeGreaterThan(MOON_FILL[0] * 2);
    expect(MOON_FILL[2]).toBeLessThan(0.26);
    expect(MOON_FILL[0] + MOON_FILL[1] + MOON_FILL[2]).toBeGreaterThan(0.36);
  });

  it('AO blends in harder by day and returns to 1 at night, smoothly and without leaving [1, AO_BLEND_DAY]', () => {
    expect(gtaoBlendFor(0)).toBeCloseTo(AO_BLEND_DAY, 6);
    expect(gtaoBlendFor(1)).toBeCloseTo(1, 6);
    expect(gtaoBlendFor(Number.NaN)).toBeCloseTo(AO_BLEND_DAY, 6);
    let prev = gtaoBlendFor(0);
    for (let i = 1; i <= 20; i++) {
      const v = gtaoBlendFor(i / 20);
      expect(v).toBeLessThanOrEqual(prev + 1e-9);
      expect(v).toBeGreaterThanOrEqual(1 - 1e-9);
      prev = v;
    }
    expect(gtaoBlendFor(-3)).toBeCloseTo(AO_BLEND_DAY, 6);
    expect(gtaoBlendFor(7)).toBeCloseTo(1, 6);
  });
});
