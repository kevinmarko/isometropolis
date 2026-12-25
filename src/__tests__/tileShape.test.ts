import { describe, expect, it } from 'vitest';
import { withCanonicalTileShape } from '../sim/tileShape.ts';
import type { Tile } from '../types.ts';

const tile = (extra: string): Tile => JSON.parse(`{"x":3,"y":4,"terrain":"grass","structure":"none"${extra}}`) as Tile;

describe('withCanonicalTileShape', () => {
  it('keeps a field it does not know (from an old save), after the shared ones', () => {
    const out = withCanonicalTileShape(tile(',"retiredField":7,"powered":true'));
    const keys = Object.keys(out);
    expect((out as unknown as Record<string, unknown>).retiredField).toBe(7);
    expect(keys[keys.length - 1]).toBe('retiredField');
    expect(out.powered).toBe(true);
    expect(out.x).toBe(3);
  });

  it('gives every tile the same key order, whatever order its fields arrived in', () => {
    const a = withCanonicalTileShape(tile(',"districtId":2,"wasteLoad":1'));
    const b = withCanonicalTileShape(tile(',"wasteLoad":1,"districtId":2'));
    expect(Object.keys(a)).toEqual(Object.keys(b));
    expect(Object.keys(withCanonicalTileShape(tile('')))).toEqual(Object.keys(a));
  });

  it('never lets a save key named like an Object member replace the tile prototype or shadow it', () => {
    const out = withCanonicalTileShape(tile(',"__proto__":{"powered":true},"constructor":1'));
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    expect(out.constructor).toBe(Object);
    expect(out.powered).toBeUndefined();
  });
});
