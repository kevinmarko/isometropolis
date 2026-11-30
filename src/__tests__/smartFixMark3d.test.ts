import { describe, expect, it } from 'vitest';
import { buildSmartFixGeometry, outerEdges, FILL_SUB } from '../render3d/smartFixMark3d.ts';

const flat = (): number => 1;
const set = (...k: string[]): Set<string> => new Set(k);

describe('smartFixMark3d geometry', () => {
  it('detects only outer edges of an L of 3 tiles', () => {
    const l = set('0,0', '0,1', '1,1');
    // 3 tiles * 4 sides - 2 shared edges * 2 sides = 8
    expect(outerEdges(l)).toHaveLength(8);
    const g = buildSmartFixGeometry({ area: l, spot: set() }, flat);
    expect(g.area.edgeCount).toBe(8);
    expect(g.area.tileCount).toBe(3);
    expect(g.area.linePositions.length / 3).toBe(8 * FILL_SUB * 4);
  });

  it('excludes interior shared edges of a 2x2 block', () => {
    expect(outerEdges(set('0,0', '1,0', '0,1', '1,1'))).toHaveLength(8);
  });

  it('builds both spot and area, with spot taking priority on overlap', () => {
    const g = buildSmartFixGeometry({ area: set('0,0', '1,0', '2,0'), spot: set('1,0') }, flat);
    expect(g.spot.tileCount).toBe(1);
    expect(g.spot.edgeCount).toBe(4);
    expect(g.area.tileCount).toBe(2);
    expect(g.area.fillPositions.length).toBeGreaterThan(0);
    expect(g.spot.fillPositions.length).toBeGreaterThan(0);
  });

  it('empty or null mark yields no geometry', () => {
    for (const m of [null, { area: set(), spot: set() }]) {
      const g = buildSmartFixGeometry(m, flat);
      for (const l of [g.area, g.spot]) {
        expect(l.fillPositions).toHaveLength(0);
        expect(l.linePositions).toHaveLength(0);
        expect(l.edgeCount).toBe(0);
      }
    }
  });

  it('uses the height sampler and lifts the outline above the fill', () => {
    const g = buildSmartFixGeometry({ area: set(), spot: set('3,4') }, () => 2);
    expect(g.spot.fillPositions[1]).toBe(2);
    expect(g.spot.linePositions[1]).toBeGreaterThan(2);
  });
});
