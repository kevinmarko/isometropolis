import { describe, expect, it } from 'vitest';
import type { Tile } from '../types.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { Frame, Lot, hash01, localSides } from '../render3d/buildings/kit.ts';
import { REAL_WORLD_DESIGNS, RealWorldDesign } from '../render3d/buildings/realWorld/index.ts';
import { COPLANAR_STRICT, coplanarHits } from './helpers/coplanarProbe.ts';
import { countDegenerate, findCoplanarOverlaps } from './helpers/render3dProbe.ts';

function build(d: RealWorldDesign, w: number, h: number, o: { rot?: number; lit?: number; abandoned?: boolean; era?: number; tx?: number; level?: number; lod?: boolean } = {}) {
  const { rot = 0, lit = 0.7, abandoned = false, era = Math.min(d.maxEra ?? 5, Math.max(4, d.minEra)), tx = 10, level = 2, lod = false } = o;
  const mk = (): GeoBatch => {
    const x = new GeoBatch();
    if (lod) {
      x.lodNear = new GeoBatch();
      x.lodFar = new GeoBatch();
    }
    return x;
  };
  const ty = 10;
  const tiles: Tile[][] = Array.from({ length: 24 }, (_, y) =>
    Array.from({ length: 24 }, (_, x) => ({ x, y, structure: 'none', zone: 'none', level: 1, multiTileOrigin: null }) as unknown as Tile)
  );
  const b = { s: mk(), e: mk(), g: mk(), m: mk() };
  const f = new Frame(b, tx + w / 2, ty + h / 2, 0, rot);
  const none = [false, false, false, false];
  const lot = {
    t: tiles[ty][tx], st: d.structure, tx, ty, w, h, y0: 0, f, hu: (f.odd ? h : w) / 2, hv: (f.odd ? w : h) / 2,
    style: 'brick', theme: 'auto_era', level, density: 3, era, r: (salt: number) => hash01(tx, ty, salt), tiles,
    state: undefined as never, waterSides: localSides(none, rot), waterWorld: none, railSides: localSides(none, rot), railWorld: none,
    lit, abandoned, damaged: false, scorched: false, civCol: rgb('#3b82f6'), season: 'Summer', district: 'mixed',
  } as Lot;
  d.build(lot);
  const batches = [b.s, b.e, b.g, b.m];
  return { batches, tx, ty, w, h, tris: batches.reduce((n, x) => n + x.pos.length / 9, 0) };
}

const SIZES: [number, number][] = [[1, 1], [2, 1], [2, 2], [3, 3], [4, 4]];
const sizesFor = (d: RealWorldDesign) => SIZES.filter(([w, h]) => w * h >= (d.minArea ?? 1) && w * h <= (d.maxArea ?? 16));
const snapshot = (batches: GeoBatch[]) => JSON.stringify(batches.map((x) => x.pos));

describe('real-world building designs', () => {
  it('have unique ids and name the real building', () => {
    expect(new Set(REAL_WORLD_DESIGNS.map((d) => d.id)).size).toBe(REAL_WORLD_DESIGNS.length);
    for (const d of REAL_WORLD_DESIGNS) {
      expect(d.label.length, d.id).toBeGreaterThan(0);
      expect(d.inspiredBy.length, d.id).toBeGreaterThan(0);
    }
  });

  for (const d of REAL_WORLD_DESIGNS) {
    describe(d.id, () => {
      it('draws finite geometry inside its lot, with no flickering faces, at every size and rotation', () => {
        expect(sizesFor(d).length).toBeGreaterThan(0);
        for (const [w, h] of sizesFor(d)) {
          for (let rot = 0; rot < 4; rot++) {
            const where = `${d.id} ${w}x${h} rot ${rot}`;
            const r = build(d, w, h, { rot });
            expect(r.tris, where).toBeGreaterThan(100);
            expect(r.tris, `${where} triangle budget`).toBeLessThan(w * h === 1 ? 7000 : 12000);
            for (const batch of r.batches) {
              for (let i = 0; i < batch.pos.length; i += 3) {
                const [x, y, z] = [batch.pos[i], batch.pos[i + 1], batch.pos[i + 2]];
                if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) throw new Error(`${where}: non-finite vertex`);
                if (x < r.tx - 0.02 || x > r.tx + w + 0.02 || z < r.ty - 0.02 || z > r.ty + h + 0.02) {
                  throw new Error(`${where}: vertex (${x.toFixed(3)}, ${y.toFixed(3)}, ${z.toFixed(3)}) leaves the lot`);
                }
              }
            }
            expect(findCoplanarOverlaps(r.batches).slice(0, 3), where).toEqual([]);
            expect(coplanarHits(r.batches, COPLANAR_STRICT), `${where} overlapping faces (run with CPDBG=1)`).toBe(0);
            expect(r.batches.reduce((n, x) => n + countDegenerate(x), 0), `${where} zero-size triangles`).toBe(0);
          }
        }
      }, 60_000);

      it('has no flickering faces across eras, levels and tile rolls', () => {
        const [w, h] = sizesFor(d)[0];
        for (let tx = 6; tx < 14; tx++) {
          for (const era of new Set([d.minEra, Math.min(d.maxEra ?? 5, Math.max(d.minEra, 3)), d.maxEra ?? 5])) {
            for (const level of [1, 3]) {
              const r = build(d, w, h, { tx, era, level });
              const where = `${d.id} tx ${tx} era ${era} level ${level}`;
              expect(findCoplanarOverlaps(r.batches).slice(0, 3), where).toEqual([]);
              expect(coplanarHits(r.batches, COPLANAR_STRICT), `${where} overlapping faces (run with CPDBG=1)`).toBe(0);
            expect(coplanarHits(r.batches, COPLANAR_STRICT), `${where} overlapping faces (run with CPDBG=1)`).toBe(0);
              expect(r.batches.reduce((n, x) => n + countDegenerate(x), 0), `${where} zero-size triangles`).toBe(0);
            }
          }
        }
      }, 60_000);

      it('lights up when powered, goes fully dark when not, and survives abandonment', () => {
        const [w, h] = sizesFor(d)[0];
        const glow = (r: ReturnType<typeof build>) => r.batches.reduce((m, x) => x.emis.reduce((a, e) => Math.max(a, e), m), 0);
        expect(glow(build(d, w, h, { lit: 0.75 }))).toBeGreaterThan(0);
        expect(glow(build(d, w, h, { lit: 0 }))).toBe(0);
        expect(glow(build(d, w, h, { lit: 0, abandoned: true }))).toBe(0);
        expect(build(d, w, h, { lit: 0, abandoned: true }).tris).toBeGreaterThan(100);
      });

      it('keeps its height at far zoom, and puts some detail in the near-only layer', () => {
        const top = (list: GeoBatch[]): number => list.reduce((m, x) => x.pos.reduce((a, v, i) => (i % 3 === 1 ? Math.max(a, v) : a), m), 0);
        for (const [w, h] of sizesFor(d)) {
          const core = build(d, w, h, { lod: true }).batches;
          const near = core.map((x) => x.lodNear!), far = core.map((x) => x.lodFar!);
          expect(top([...core, ...far]), `${d.id} ${w}x${h}`).toBeGreaterThanOrEqual(top([...core, ...near]) - 0.09);
          expect(near.reduce((n, x) => n + x.pos.length, 0), `${d.id} ${w}x${h} near-only detail`).toBeGreaterThan(0);
        }
      });

      it('looks the same every time it is built', () => {
        const [w, h] = sizesFor(d)[0];
        expect(snapshot(build(d, w, h).batches)).toBe(snapshot(build(d, w, h).batches));
      });
    });
  }
});
