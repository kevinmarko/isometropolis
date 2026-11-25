import { describe, expect, it } from 'vitest';
import { overlaySurfaceTransform } from '../render/sprites.ts';
import { ELEVATION_PX, TILE_H, TILE_W } from '../types.ts';

function apply(m: number[], x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

describe('3D overlay surface lift (hills)', () => {
  const z = 1.5;
  const tw = TILE_W * z;
  const th = TILE_H * z;
  const sx = 400;
  const sy = 300;
  const K = ELEVATION_PX * z;

  it('is a no-op when the rendered surface equals the tile elevation (2D parity)', () => {
    expect(overlaySurfaceTransform({ hN: 2, hE: 2, hS: 2, hW: 2 }, 2, sx, sy, tw, th, z)).toBeNull();
  });

  it('raises a flat overlay diamond onto a relief-lifted tile (HILL_GAIN > 1)', () => {
    // Tile elevation 2, rendered surface lifted to 2.5 (planar)
    const m = overlaySurfaceTransform({ hN: 2.5, hE: 2.5, hS: 2.5, hW: 2.5 }, 2, sx, sy, tw, th, z)!;
    expect(m).not.toBeNull();
    const [, ny] = apply(m, sx, sy);
    expect(ny).toBeCloseTo(sy - 0.5 * K, 5);
  });

  it('follows the N/E/W corner heights of a sloped rendered tile', () => {
    const c = { hN: 3, hE: 3.6, hS: 4.2, hW: 3.6 };
    const m = overlaySurfaceTransform(c, 2, sx, sy, tw, th, z)!;
    const [, yN] = apply(m, sx, sy);
    const [, yE] = apply(m, sx + tw / 2, sy + th / 2);
    const [, yW] = apply(m, sx - tw / 2, sy + th / 2);
    expect(yN).toBeCloseTo(sy - (c.hN - 2) * K, 5);
    expect(yE).toBeCloseTo(sy + th / 2 - (c.hE - 2) * K, 5);
    expect(yW).toBeCloseTo(sy + th / 2 - (c.hW - 2) * K, 5);
  });
});
