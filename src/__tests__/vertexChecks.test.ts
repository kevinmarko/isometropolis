import { describe, expect, it } from 'vitest';
import { firstBadVertex, firstDegenerateTriangle, firstNonFiniteIndex, firstNonUnitNormal } from './helpers/vertexChecks.ts';

// The building suites replaced per-vertex `expect()` calls with these helpers, so a helper that quietly
// passes everything would make those suites vacuous. Each case below is one way a real building goes wrong.
describe('geometry check helpers used by the building tests', () => {
  it('firstBadVertex accepts good geometry and reports the first vertex that breaks a bound', () => {
    const lot = { minX: 0, maxX: 2, minY: 0, maxY: 5, minZ: 0, maxZ: 2 };
    expect(firstBadVertex(new Float32Array([0, 0, 0, 2, 5, 2, 1, 1, 1]), lot)).toBeNull();
    expect(firstBadVertex(new Float32Array([]), lot)).toBeNull();

    // Each bound is checked, and the message names the vertex so a failure points at it.
    expect(firstBadVertex([1, 1, 1, -0.5, 1, 1], lot)).toMatch(/^vertex 1 .*x < 0/);
    expect(firstBadVertex([2.5, 1, 1], lot)).toMatch(/x > 2/);
    expect(firstBadVertex([1, -0.1, 1], lot)).toMatch(/y < 0/);
    expect(firstBadVertex([1, 5.1, 1], lot)).toMatch(/y > 5/);
    expect(firstBadVertex([1, 1, -0.1], lot)).toMatch(/z < 0/);
    expect(firstBadVertex([1, 1, 2.1], lot)).toMatch(/z > 2/);
  });

  it('firstBadVertex rejects NaN and Infinity even when no bounds are given', () => {
    expect(firstBadVertex([0, 0, 0])).toBeNull();
    expect(firstBadVertex([0, 0, 0, 1, NaN, 1])).toMatch(/^vertex 1 .*not finite/);
    expect(firstBadVertex([Infinity, 0, 0])).toMatch(/not finite/);
    // NaN must not slip through a bound comparison (NaN < min and NaN > max are both false).
    expect(firstBadVertex([0, NaN, 0], { minY: -1, maxY: 1 })).toMatch(/not finite/);
  });

  it('firstBadVertex treats belowY as exclusive and the other upper bounds as inclusive', () => {
    expect(firstBadVertex([0, 2.59, 0], { belowY: 2.6 })).toBeNull();
    expect(firstBadVertex([0, 2.6, 0], { belowY: 2.6 })).toMatch(/not below 2.6/);
    expect(firstBadVertex([0, 2.6, 0], { maxY: 2.6 })).toBeNull();
  });

  it('firstNonFiniteIndex returns the first bad coordinate or -1', () => {
    expect(firstNonFiniteIndex([1, 2, 3])).toBe(-1);
    expect(firstNonFiniteIndex([])).toBe(-1);
    expect(firstNonFiniteIndex([1, 2, NaN, Infinity])).toBe(2);
    expect(firstNonFiniteIndex(new Float32Array([0, -Infinity]))).toBe(1);
  });

  it('firstDegenerateTriangle flags zero-area triangles and passes real ones', () => {
    const real = [0, 0, 0, 1, 0, 0, 0, 1, 0];
    const collinear = [0, 0, 0, 1, 0, 0, 2, 0, 0];
    const pinched = [1, 1, 1, 1, 1, 1, 1, 1, 1];
    expect(firstDegenerateTriangle(real)).toBeNull();
    expect(firstDegenerateTriangle([...real, ...collinear])).toMatch(/^triangle 1 /);
    expect(firstDegenerateTriangle([...pinched, ...real])).toMatch(/^triangle 0 /);
    // A NaN corner gives a NaN cross product, which must count as degenerate rather than pass.
    expect(firstDegenerateTriangle([0, 0, 0, 1, 0, 0, 0, NaN, 0])).toMatch(/^triangle 0 /);
  });

  it('firstNonUnitNormal returns the index of the first normal that is not unit length', () => {
    expect(firstNonUnitNormal([0, 1, 0, 1, 0, 0, 0, 0, -1])).toBe(-1);
    expect(firstNonUnitNormal([0, 1, 0, 0, 2, 0])).toBe(1);
    expect(firstNonUnitNormal([0, 0, 0])).toBe(0);
    expect(firstNonUnitNormal([0, 1, 0, NaN, 0, 0])).toBe(1);
    // Within tolerance passes, just outside fails.
    expect(firstNonUnitNormal([0, 1.0005, 0])).toBe(-1);
    expect(firstNonUnitNormal([0, 1.002, 0])).toBe(0);
  });
});
