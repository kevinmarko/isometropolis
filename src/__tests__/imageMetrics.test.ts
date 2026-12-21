import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs tool module without type declarations
import { edgeMetrics } from '../../tools/imageMetrics.mjs';

type M = { sharp: number; mean: number; sd: number; bright: number; pixels: number };
const em = edgeMetrics as (d: Uint8Array, w: number, h: number, crop?: number[]) => M;

function image(w: number, h: number, f: (x: number, y: number) => number): Uint8Array {
  const d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = f(x, y);
      d[i + 3] = 255;
    }
  return d;
}

describe('edgeMetrics', () => {
  it('a flat image has no edges and no spread', () => {
    const m = em(image(16, 12, () => 100), 16, 12);
    expect(m.sharp).toBe(0);
    expect(m.sd).toBeCloseTo(0, 5);
    expect(m.mean).toBeCloseTo(100, 3);
    expect(m.bright).toBe(0);
  });

  it('a 0/255 checkerboard has edge gradient 255, mean 127.5, sd 127.5, half bright', () => {
    const m = em(image(16, 16, (x, y) => ((x + y) & 1 ? 255 : 0)), 16, 16);
    expect(m.sharp).toBeCloseTo(255, 3);
    expect(m.mean).toBeCloseTo(127.5, 3);
    expect(m.sd).toBeCloseTo(127.5, 3);
    expect(m.bright).toBeCloseTo(0.5, 5);
  });

  it('uses Rec.709 luma weights', () => {
    const d = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255]);
    expect(em(d, 2, 1).mean).toBeCloseTo((0.2126 * 255 + 0.7152 * 255) / 2, 3);
    expect(em(d, 2, 1).sharp).toBeCloseTo(0.7152 * 255 - 0.2126 * 255, 3);
  });

  it('a vertical step counts only the horizontal pairs that cross it', () => {
    // 4x2, left half 0, right half 200: horizontal pairs 3*2=6 (2 cross, diff 200); vertical pairs 4 (diff 0)
    const m = em(image(4, 2, (x) => (x < 2 ? 0 : 200)), 4, 2);
    expect(m.sharp).toBeCloseTo((2 * 200) / 10, 5);
  });

  it('respects the crop: edges outside it do not count', () => {
    // checkerboard in the left 8 columns, flat on the right
    const d = image(16, 8, (x, y) => (x < 8 ? ((x + y) & 1 ? 255 : 0) : 50));
    expect(em(d, 16, 8, [8, 0, 8, 8]).sharp).toBe(0);
    expect(em(d, 16, 8, [0, 0, 8, 8]).sharp).toBeCloseTo(255, 3);
    expect(em(d, 16, 8, [8, 0, 8, 8]).pixels).toBe(64);
  });

  it('clamps an oversized crop and returns zeros for an empty one', () => {
    const d = image(8, 8, () => 10);
    expect(em(d, 8, 8, [4, 4, 100, 100]).pixels).toBe(16);
    expect(em(d, 8, 8, [20, 20, 5, 5]).pixels).toBe(0);
  });
});
