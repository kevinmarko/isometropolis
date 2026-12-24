/**
 * AD11 (docs/art-direction/ad11_civic_industry.md): a landfill keeps its authored earth palette. The city colour grade
 * (kit.ts `gradeCol`) recolours any pale neutral flat top as a roof, which turned the grey tip surface into a
 * terracotta lid; the landfill builder now runs inside `keepColours`. The tip also gets refuse heaps and a dozer
 * while it is still being filled, as near-only detail.
 */
import { describe, expect, it } from 'vitest';
import type { Tile } from '../types.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { Frame, Lot, frontRot, hash01, localSides } from '../render3d/buildings/kit.ts';
import { UTILITY_PLANT_BUILDERS } from '../render3d/buildings/utilityPlants.ts';

const N = 16;
const TIP = rgb('#a39478');

function buildLandfill(tx: number, ty: number, fill: number): GeoBatch[] {
  const tiles: Tile[][] = [];
  for (let y = 0; y < N; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < N; x++) row.push({ x, y, structure: 'none', zone: 'none', level: 1, multiTileOrigin: null } as unknown as Tile);
    tiles.push(row);
  }
  tiles[ty][tx].landfillFill = fill;
  const mk = (): GeoBatch => new GeoBatch().enableLod();
  const b = { s: mk(), e: mk(), g: mk(), m: mk() };
  const rot = frontRot(tiles, tx, ty, 3, 3);
  const f = new Frame(b, tx + 1.5, ty + 1.5, 0, rot);
  const none = [false, false, false, false];
  const lot: Lot = {
    t: tiles[ty][tx], st: 'landfill', tx, ty, w: 3, h: 3, y0: 0, f, hu: 1.5, hv: 1.5, style: 'brick', theme: 'auto_era',
    level: 2, density: 2, era: 3, r: (salt: number) => hash01(tx, ty, salt), tiles, state: undefined as never,
    waterSides: localSides(none, rot), waterWorld: none, railSides: localSides(none, rot), railWorld: none,
    lit: 0.7, abandoned: false, damaged: false, scorched: false, civCol: rgb('#3b82f6'), season: 'Summer',
  };
  UTILITY_PLANT_BUILDERS.landfill(lot);
  return [b.s, ...(b.s.lodNear ? [b.s.lodNear] : [])];
}

/** Colours of the big horizontal triangles at the crown height (the tip surface itself). */
function crownColours(bats: GeoBatch[], y: number): number[][] {
  const out: number[][] = [];
  for (const bat of bats) {
    for (let i = 0; i < bat.pos.length; i += 9) {
      const ys = [bat.pos[i + 1], bat.pos[i + 4], bat.pos[i + 7]];
      if (Math.abs(Math.max(...ys) - y) > 1e-6 || Math.abs(Math.min(...ys) - y) > 1e-6) continue;
      const xs = [bat.pos[i], bat.pos[i + 3], bat.pos[i + 6]];
      if (Math.max(...xs) - Math.min(...xs) < 0.5) continue;
      out.push([bat.col[i], bat.col[i + 1], bat.col[i + 2]]);
    }
  }
  return out;
}

describe('landfill tip surface', () => {
  it('keeps the authored tip colour wherever the lot stands (not recoloured as a roof by the city grade)', () => {
    // fill 62 -> 3 of 5 steps -> crown at 0.008 + 0.05 + 0.6 * 0.52
    const y = 0.008 + 0.05 + 0.6 * 0.52;
    for (const [tx, ty] of [[2, 2], [5, 3], [8, 6], [3, 9], [10, 10], [6, 6], [11, 2]]) {
      const cols = crownColours(buildLandfill(tx, ty, 62), y);
      expect(cols.length, `crown at ${tx},${ty}`).toBeGreaterThan(0);
      for (const c of cols) {
        expect(Math.abs(c[0] - TIP[0]) + Math.abs(c[1] - TIP[1]) + Math.abs(c[2] - TIP[2]), `tip colour at ${tx},${ty}`).toBeLessThan(0.01);
      }
    }
  });

  it('a mound that is still being filled shows refuse heaps (tarp blue) on the crown; a capped one stays clean', () => {
    const TARP = rgb('#3f6fa8');
    const heapTops = (fill: number, crownY: number): number => {
      let n = 0;
      for (const bat of buildLandfill(5, 5, fill)) {
        for (let i = 0; i < bat.pos.length; i += 9) {
          const ys = [bat.pos[i + 1], bat.pos[i + 4], bat.pos[i + 7]];
          if (Math.min(...ys) < crownY + 0.01 || Math.max(...ys) - Math.min(...ys) > 1e-6) continue;
          const d = Math.abs(bat.col[i] - TARP[0]) + Math.abs(bat.col[i + 1] - TARP[1]) + Math.abs(bat.col[i + 2] - TARP[2]);
          if (d < 0.01) n++;
        }
      }
      return n;
    };
    expect(heapTops(62, 0.008 + 0.05 + 0.6 * 0.52)).toBeGreaterThan(0);
    expect(heapTops(100, 0.008 + 0.05 + 1.0 * 0.52)).toBe(0);
  });
});
