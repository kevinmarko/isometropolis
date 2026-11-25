/**
 * PR #3 review F1: bayStack's faces must wind outward (front-face-only materials cull the whole bay otherwise).
 */
import { describe, expect, it } from 'vitest';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { Frame, bayStack } from '../render3d/buildings/kit.ts';

describe('bayStack winding', () => {
  it('every vertical bay face points away from the bay centre line, caps face up, for all four rotations', () => {
    for (let rot = 0; rot < 4; rot++) {
      for (const lit of [0, 1]) {
        const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
        const f = new Frame(b, 5.5, 5.5, 0, rot);
        const uc = 0.1, edge = 0.4, depth = 0.03, w = 0.16;
        bayStack(f, uc, edge, 0.04, 3, 0.1, w, depth, rgb('#a4473a'), rgb('#eeeeee'), rgb('#555555'), lit, 3);
        const c = f.p(uc, 0, edge + depth / 2);
        let vertical = 0, up = 0;
        for (const bat of [b.s, b.e, b.g, b.m]) {
          for (let i = 0; i < bat.pos.length; i += 9) {
            const n = [bat.nor[i], bat.nor[i + 1], bat.nor[i + 2]];
            if (Math.abs(n[1]) > 0.5) {
              expect(n[1], `rot ${rot}: cap top faces up`).toBeGreaterThan(0);
              up++;
              continue;
            }
            const mx = (bat.pos[i] + bat.pos[i + 3] + bat.pos[i + 6]) / 3 - c[0];
            const mz = (bat.pos[i + 2] + bat.pos[i + 5] + bat.pos[i + 8]) / 3 - c[2];
            expect(n[0] * mx + n[2] * mz, `rot ${rot} lit ${lit}: outward normal`).toBeGreaterThanOrEqual(-1e-9);
            vertical++;
          }
        }
        expect(vertical).toBeGreaterThan(20);
        expect(up).toBeGreaterThan(0);
      }
    }
  });
});
