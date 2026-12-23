// A design that reuses one emissive value for every pane must not be able to switch off as one block.
import { describe, expect, it } from 'vitest';
import { GeoBatch } from '../render3d/geoKit.ts';
import { Frame, type Lot } from '../render3d/buildings/kit.ts';
import { mottled } from '../render3d/buildings/catalog/mottleWindows.ts';

/** Appends one flat quad (two triangles sharing a diagonal) at x, with one emissive value. */
function pane(b: GeoBatch, x: number, emis: number): void {
  const corners = [
    [x, 0, 0], [x + 0.1, 0, 0], [x + 0.1, 0.1, 0],
    [x, 0, 0], [x + 0.1, 0.1, 0], [x, 0.1, 0],
  ];
  for (const [px, py, pz] of corners) b.pushVertex(px, py, pz, 0, 0, 1, 0.5, 0.5, 0.5, emis);
}

function build(values: readonly number[]): { emis: number[]; before: number } {
  const batches = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
  pane(batches.g, -5, 0.18); // written by another building in the same chunk
  const lot = { f: new Frame(batches, 0, 0, 0, 0) } as unknown as Lot;
  const [entry] = mottled([{ fn: (_lot: Lot) => values.forEach((v, i) => pane(batches.g, i, v)) }]);
  entry.fn(lot);
  const all = Array.from(batches.g.emis);
  return { emis: all.slice(6), before: all[0] };
}

const faces = (emis: number[]): number[] => emis.filter((_, i) => i % 6 === 0);

describe('mottled window faces', () => {
  it('gives every pane its own value while keeping both halves of a pane equal', () => {
    const { emis } = build(new Array(40).fill(0.18));
    expect(new Set(faces(emis)).size).toBe(40);
    for (let i = 0; i < emis.length; i += 6) expect(new Set(emis.slice(i, i + 6)).size).toBe(1);
  });

  it('moves a value by at most 0.003 and never out of its window band', () => {
    const values = [0.12, 0.121, 0.198, 0.228, 0.23, 0.231, 0.55, 0.87];
    const out = faces(build(values).emis);
    out.forEach((e, i) => {
      expect(Math.abs(e - values[i])).toBeLessThanOrEqual(0.003);
      expect(e >= 0.23).toBe(values[i] >= 0.23);
      expect(e).toBeGreaterThanOrEqual(0.12);
    });
  });

  it('leaves unlit surfaces, lamps, signs and earlier buildings alone', () => {
    const values = [0, 0.95, 1.4, 2.85];
    const result = build(values);
    expect(faces(result.emis)).toEqual(values);
    expect(result.before).toBe(0.18);
  });

  it('keeps a handle on the original build for the design-sheet tool', () => {
    const original = (_lot: Lot): void => {};
    const [entry] = mottled([{ id: 'x', fn: original }]);
    expect(entry.id).toBe('x');
    expect((entry.fn as { source?: unknown }).source).toBe(original);
  });
});
