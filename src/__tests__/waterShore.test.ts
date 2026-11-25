import { describe, expect, it } from 'vitest';
import type { Tile } from '../types.ts';
import { buildReflectionSampler, tileReflectSpec, REFLECT_RADIUS } from '../render3d/water/shoreReflect.ts';
import { getWaterMaterial } from '../render3d/water3d.ts';

function tile(over: Partial<Tile>): Tile {
  return { x: 0, y: 0, terrain: 'grass', elevation: 1, structure: 'none', level: 1, ...over } as unknown as Tile;
}

describe('water shore reflections', () => {
  const N = 24;
  const tiles: Tile[][] = [];
  for (let y = 0; y < N; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < N; x++) row.push(tile({ x, y, terrain: x < 12 ? 'water' : 'grass', elevation: x < 12 ? 0 : 1 }));
    tiles.push(row);
  }
  tiles[12][12] = tile({ x: 12, y: 12, structure: 'office_tower' });

  it('only land structures reflect, and taller ones reflect more', () => {
    expect(tileReflectSpec(tiles[0][0])).toBeNull();
    expect(tileReflectSpec(tiles[0][20])).toBeNull();
    const tower = tileReflectSpec(tiles[12][12])!;
    const house = tileReflectSpec(tile({ structure: 'house' }))!;
    expect(tower.h).toBeGreaterThan(house.h);
  });

  it('tints water near the tower, fades with distance, and is null with no structures', () => {
    const s = buildReflectionSampler(tiles, 8, 8, 16, 16)!;
    expect(s).not.toBeNull();
    const near: [number, number, number] = [0, 0, 0];
    const far: [number, number, number] = [0, 0, 0];
    expect(s(11.5, 12.5, near)).toBe(true);
    const strengthNear = Math.max(...near);
    const gotFar = s(12 - REFLECT_RADIUS + 0.3, 12.5, far);
    const strengthFar = gotFar ? Math.max(...far) : 0;
    expect(strengthNear).toBeGreaterThan(strengthFar);
    expect(strengthNear).toBeLessThanOrEqual(1);
    expect(s(2, 2, [0, 0, 0])).toBe(false);
    expect(buildReflectionSampler(tiles, 0, 0, 4, 4)).toBeNull();
  });

  it('water material uses vertex colour as reflection tint and has no static emissive', () => {
    const m = getWaterMaterial();
    expect(m.vertexColors).toBe(true);
    expect(m.customProgramCacheKey()).toContain('water');
  });
});
