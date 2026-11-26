/**
 * PR #5 art-director follow-ups: tunnel road tone = highway deck tone, and wild trees stay out of the scenic
 * stream bed (near and far LOD; that whole-map check is in followUpsPr5.showcase.test.ts, a heavy test). Plaza
 * lamp lens gating is covered by the unlit-lot cases in civicWaterfront.test.ts and the lamp case below.
 */
import { describe, expect, it } from 'vitest';
import { Frame, groundPlaza } from '../render3d/buildings/kit.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { HIGHWAY_DECK_ASPHALT } from '../render3d/roads/elevated.ts';
// @ts-ignore vite ?raw import (no vite/client types in this tsconfig)
import tunnelSrc from '../render3d/roads/tunnelsRail.ts?raw';

describe('tunnel road tone', () => {
  it('tunnelsRail uses the highway deck asphalt constant, with no hand-picked asphalt literal', () => {
    const src = tunnelSrc as string;
    expect(src).toContain('HIGHWAY_DECK_ASPHALT');
    expect(src).not.toMatch(/asphalt:\s*rgb\(/);
    expect(HIGHWAY_DECK_ASPHALT).toEqual(rgb('#55524e'));
  });
});

describe('plaza lamps', () => {
  it('lit plaza lamps glow with the V1 lantern head; unlit plaza lamps emit nothing', () => {
    const emissiveVerts = (lit: boolean): number => {
      const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
      const f = new Frame(b, 0, 0, 0, 0);
      groundPlaza(f, -0.3, -0.3, 0.3, 0.3, 0, { lamps: true, lit });
      return b.e.pos.length;
    };
    expect(emissiveVerts(true)).toBeGreaterThan(0);
    expect(emissiveVerts(false)).toBe(0);
  });
});
