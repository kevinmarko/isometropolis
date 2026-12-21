import { afterEach, describe, expect, it } from 'vitest';
import { computeEnvironmentLighting } from '../render3d/renderer3d.ts';

const NOON = 0.5;
const MIDNIGHT = 0.0;
const setFlag = (on: boolean) => {
  (globalThis as { __perfAB?: object }).__perfAB = on ? {} : { cleanGrade: false };
};
afterEach(() => {
  delete (globalThis as { __perfAB?: object }).__perfAB;
});

describe('cleanGrade', () => {
  it('flag off keeps the previous numbers', () => {
    setFlag(false);
    const d = computeEnvironmentLighting(NOON, 'Summer', 'high', 0, 26);
    expect(d.grade.uContrast).toBe(0.08);
    expect(d.grade.uVignette).toBeCloseTo(0.16, 3);
    expect(d.bloom.radius).toBeCloseTo(0.38, 3);
    const n = computeEnvironmentLighting(MIDNIGHT, 'Summer', 'high', 0, 26);
    expect(n.grade.uVignette).toBeCloseTo(0.2, 3);
    expect(n.bloom.radius).toBeCloseTo(0.5, 3);
  });

  it('flag on: cleaner grade at noon and midnight', () => {
    setFlag(true);
    const d = computeEnvironmentLighting(NOON, 'Summer', 'high', 0, 26);
    expect(d.grade.uContrast).toBe(0.12);
    expect(d.grade.uVignette).toBeCloseTo(0.09, 3);
    expect(d.bloom.radius).toBeCloseTo(0.25, 3);
    const n = computeEnvironmentLighting(MIDNIGHT, 'Summer', 'high', 0, 26);
    expect(n.grade.uVignette).toBeCloseTo(0.17, 3);
    expect(n.bloom.radius).toBeCloseTo(0.35, 3);
    expect(n.bloom.enabled).toBe(true);
    expect(n.bloom.strength).toBeGreaterThan(0.4);
    expect(n.grade.uNight).toBeGreaterThan(0.9);
  });

  it('haze starts further from the camera by day, keeps aerial perspective', () => {
    setFlag(false);
    const off = computeEnvironmentLighting(NOON, 'Summer', 'high', 0, 26);
    setFlag(true);
    const on = computeEnvironmentLighting(NOON, 'Summer', 'high', 0, 26);
    expect(on.fogNear).toBeGreaterThan(off.fogNear + 10);
    expect(on.fogFar).toBeGreaterThan(on.fogNear);
    expect(on.fogFar).toBeGreaterThan(400);
    const offN = computeEnvironmentLighting(MIDNIGHT, 'Summer', 'high', 0, 26);
    setFlag(true);
    const onN = computeEnvironmentLighting(MIDNIGHT, 'Summer', 'high', 0, 26);
    expect(onN.fogNear).toBeCloseTo(offN.fogNear, 6);
    expect(onN.fogFar).toBeCloseTo(offN.fogFar, 6);
  });

  it('low quality ignores the flag', () => {
    setFlag(false);
    const off = computeEnvironmentLighting(NOON, 'Summer', 'low', 0, 26);
    setFlag(true);
    const on = computeEnvironmentLighting(NOON, 'Summer', 'low', 0, 26);
    expect(on.grade.uContrast).toBe(off.grade.uContrast);
    expect(on.fogNear).toBe(off.fogNear);
  });
});
