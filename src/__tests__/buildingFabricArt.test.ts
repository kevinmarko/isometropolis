/**
 * Building-fabric art pass (docs/art-direction/ad11_building_fabric.md):
 *  - old-town terracotta roofs vary lot to lot (no two neighbours share a tone),
 *  - the ground storey of a masonry block stands on a darker base course,
 *  - tall blocks get a plant-room penthouse that stays clear of the other roof items, is cut when a later block
 *    covers it, never lights a dark roof and never z-fights.
 */
import { describe, expect, it } from 'vitest';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { Frame, Lot, P, baseStoreyCol, cityWall, curtainTower, hash01, lum, roofClutter, terracottaRoof, windowedBlock } from '../render3d/buildings/kit.ts';
import { COPLANAR_STRICT, coplanarHits } from './helpers/coplanarProbe.ts';
import { isSmokeEmis } from '../render3d/smoke.ts';

type Bats = { s: GeoBatch; e: GeoBatch; g: GeoBatch; m: GeoBatch };
const mk = (): Bats => ({ s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() });
const verts = (b: Bats): number => (b.s.pos.length + b.e.pos.length + b.g.pos.length + b.m.pos.length) / 3;
const arr = (b: Bats): GeoBatch[] => [b.s, b.e, b.g, b.m];
const maxEmis = (b: Bats): number => {
  let m = 0;
  for (const bat of arr(b)) for (const e of bat.emis) if (!isSmokeEmis(e)) m = Math.max(m, e);
  return m;
};

describe('building fabric art pass', () => {
  it('terracottaRoof: no lot shares a tone with any of its 8 neighbours, and the whole family is used', () => {
    const used = new Set<number>();
    for (let ty = 0; ty < 24; ty++) {
      for (let tx = 0; tx < 24; tx++) {
        const here = terracottaRoof({ tx, ty });
        used.add(P.oldTownRoof.indexOf(here));
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            expect(terracottaRoof({ tx: tx + dx, ty: ty + dy }), `(${tx},${ty}) vs (${tx + dx},${ty + dy})`).not.toBe(here);
          }
        }
      }
    }
    expect(used.size).toBe(P.oldTownRoof.length);
    expect(used.has(-1)).toBe(false);
    // deterministic: the same lot always gets the same tile
    expect(terracottaRoof({ tx: 7, ty: 9 })).toBe(terracottaRoof({ tx: 7, ty: 9 }));
  });

  it('old-town roof tones span a real value range (the old batch sat within a few percent of one orange)', () => {
    const l = P.oldTownRoof.map((c) => lum(c));
    expect(Math.max(...l) - Math.min(...l)).toBeGreaterThan(0.06);
    // still terracotta, never slate or green: red channel leads on every tone
    for (const c of P.oldTownRoof) expect(c[0]).toBeGreaterThan(c[1] * 1.3);
  });

  it('baseStoreyCol is darker than the wall, a step deeper for pale walls, and never a black band', () => {
    const pale = rgb('#e8dcc4'), dark = rgb('#6a4a3a');
    const bp = baseStoreyCol(pale), bd = baseStoreyCol(dark);
    expect(lum(bp)).toBeLessThan(lum(pale) * 0.82);
    expect(lum(bd)).toBeLessThan(lum(dark));
    expect(lum(bp) / lum(pale)).toBeLessThan(lum(bd) / lum(dark));
    expect(lum(bd)).toBeGreaterThan(0.04);
  });

  it('windowedBlock: a 5-storey block stands on the base-course colour; 2-storey and boarded blocks do not', () => {
    const wall = rgb('#d9cbb0');
    const st = { wall, trim: rgb('#efe6d2'), roof: rgb('#6f6a64'), clutter: false } as const;
    const hasCol = (bat: GeoBatch, c: [number, number, number]): boolean => {
      for (let i = 0; i < bat.col.length; i += 3) {
        if (Math.abs(bat.col[i] - c[0]) < 1e-6 && Math.abs(bat.col[i + 1] - c[1]) < 1e-6 && Math.abs(bat.col[i + 2] - c[2]) < 1e-6) return true;
      }
      return false;
    };
    const run = (floors: number, boarded: boolean): { b: Bats; base: [number, number, number] } => {
      const b = mk();
      const f = new Frame(b, 5.5, 5.5, 0, 0);
      windowedBlock(f, -0.3, -0.3, 0.3, 0.3, 0.008, floors, { ...st, boarded }, 3);
      const g = cityWall(f, wall);
      return { b, base: baseStoreyCol(g) as [number, number, number] };
    };
    const five = run(5, false), boarded = run(5, true), two = run(2, false);
    expect(hasCol(five.b.s, five.base), '5 storeys has a base course').toBe(true);
    expect(hasCol(boarded.b.s, boarded.base), 'boarded keeps one wall colour').toBe(false);
    expect(hasCol(two.b.s, two.base), '2 storeys keeps one wall colour').toBe(false);
    // the base is the graded wall, darkened: same hue family, lower value
    const g = cityWall(new Frame(mk(), 5.5, 5.5, 0, 0), wall);
    expect(lum(five.base)).toBeLessThan(lum(g));
    for (const r of [five, boarded, two]) expect(coplanarHits(arr(r.b), COPLANAR_STRICT)).toBe(0);
  });

  it('plant room: tall blocks add a penthouse, short ones and industrial roofs do not, dark roofs stay dark', () => {
    const base = { era: 4, style: 'glass', use: 'office', lit: 0.75, boarded: false, tank: false, wall: rgb('#c9c3b4') } as const;
    let sawPenthouse = false;
    let shortVsTall = 0;
    for (let seed = 1; seed <= 24; seed++) {
      const tall = mk(), short = mk(), dark = mk(), ind = mk();
      roofClutter(new Frame(tall, 5.5, 5.5, 0, seed % 4), -0.45, -0.45, 0.45, 0.45, 0.3, seed, { ...base, floors: 12 });
      roofClutter(new Frame(short, 5.5, 5.5, 0, seed % 4), -0.45, -0.45, 0.45, 0.45, 0.3, seed, { ...base, floors: 4 });
      roofClutter(new Frame(dark, 5.5, 5.5, 0, seed % 4), -0.45, -0.45, 0.45, 0.45, 0.3, seed, { ...base, floors: 12, lit: 0 });
      roofClutter(new Frame(ind, 5.5, 5.5, 0, seed % 4), -0.45, -0.45, 0.45, 0.45, 0.3, seed, { ...base, floors: 12, use: 'industrial' });
      for (const r of [tall, short, dark, ind]) expect(coplanarHits(arr(r), COPLANAR_STRICT), `coplanar seed=${seed}`).toBe(0);
      expect(maxEmis(dark), `dark roof emissive seed=${seed}`).toBe(0);
      if (verts(tall) > verts(short) + 40) sawPenthouse = true;
      shortVsTall += verts(tall) - verts(short);
    }
    expect(sawPenthouse, 'at least one seed rolled a plant room').toBe(true);
    expect(shortVsTall).toBeGreaterThan(0);
  });

  it('plant room: a block built over it cuts it completely (no floating penthouse inside a taller tower)', () => {
    const wall = rgb('#cbbfa8');
    let tested = 0;
    for (let seed = 1; seed <= 20 && tested < 3; seed++) {
      const with_ = mk(), without = mk();
      const f1 = new Frame(with_, 5.5, 5.5, 0, 0), f2 = new Frame(without, 5.5, 5.5, 0, 0);
      const st = { wall, trim: rgb('#d9cdb2'), roof: rgb('#6f6a64'), era: 4, use: 'office' as const };
      const top1 = windowedBlock(f1, -0.4, -0.4, 0.4, 0.4, 0.008, 10, st, seed);
      const top2 = windowedBlock(f2, -0.4, -0.4, 0.4, 0.4, 0.008, 10, { ...st, clutter: false }, seed);
      if (verts(with_) <= verts(without) + 40) continue; // this seed rolled no clutter worth testing
      tested++;
      const cover = { wall, trim: rgb('#d9cdb2'), roof: rgb('#6f6a64'), clutter: false };
      windowedBlock(f1, -0.42, -0.42, 0.42, 0.42, top1, 3, cover, seed + 1);
      windowedBlock(f2, -0.42, -0.42, 0.42, 0.42, top2, 3, cover, seed + 1);
      expect(verts(with_), `seed=${seed}: everything on the covered roof is gone`).toBe(verts(without));
      expect(coplanarHits(arr(with_), COPLANAR_STRICT)).toBe(0);
    }
    expect(tested, 'enough seeds with a clutter set to test').toBeGreaterThan(0);
  });

  it('curtain-wall mullions are near-LOD only: the far LOD has no hairline vertical strips (wide-zoom moire)', () => {
    const mkLod = (): GeoBatch => {
      const b = new GeoBatch();
      b.lodNear = new GeoBatch();
      b.lodFar = new GeoBatch();
      return b;
    };
    // thin, tall solid slivers: the footprint of a mullion line (7 mm wide, a floor or more tall)
    const slivers = (bat: GeoBatch): number => {
      const p = bat.pos;
      let n = 0;
      for (let i = 0; i + 8 < p.length; i += 9) {
        const xs = [p[i], p[i + 3], p[i + 6]], ys = [p[i + 1], p[i + 4], p[i + 7]], zs = [p[i + 2], p[i + 5], p[i + 8]];
        const span = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
        if (Math.max(...ys) - Math.min(...ys) > 0.1 && span > 1e-4 && span < 0.0085) n++;
      }
      return n;
    };
    for (const setbacks of [false, true]) {
      const b = { s: mkLod(), e: mkLod(), g: mkLod(), m: mkLod() };
      const f = new Frame(b, 5.5, 5.5, 0, 0);
      const lot = { f, tx: 5, ty: 5, lit: 0.75, era: 4, style: 'glass', st: 'office_tower', theme: 'auto_era', level: 3, r: (salt: number) => hash01(5, 5, salt) } as unknown as Lot;
      curtainTower(lot, -0.35, -0.35, 0.35, 0.35, 0.008, 12, { setbacks });
      expect(slivers(b.s.lodNear!), `setbacks=${setbacks}: mullions exist in the near LOD`).toBeGreaterThan(20);
      expect(slivers(b.s.lodFar!), `setbacks=${setbacks}: none in the far LOD`).toBe(0);
    }
  });

  it('plant room: the far LOD keeps the mast or tank, so the skyline does not sink when zoomed out', () => {
    const mkLod = (): GeoBatch => {
      const b = new GeoBatch();
      b.lodNear = new GeoBatch();
      b.lodFar = new GeoBatch();
      return b;
    };
    // highest vertex of what is drawn at one zoom: the core batch plus that LOD's child
    const topAt = (b: Bats, lod: 'lodNear' | 'lodFar'): number => {
      let m = 0;
      for (const bat of arr(b)) {
        for (const g of [bat, bat[lod]!]) for (let i = 1; i < g.pos.length; i += 3) m = Math.max(m, g.pos[i]);
      }
      return m;
    };
    const base = { style: 'glass', use: 'office', lit: 0.75, boarded: false, wall: rgb('#c9c3b4') } as const;
    let roofsWithMast = 0;
    for (const [era, tank] of [[4, false], [3, true]] as const) {
      for (let seed = 1; seed <= 24; seed++) {
        const b = { s: mkLod(), e: mkLod(), g: mkLod(), m: mkLod() };
        roofClutter(new Frame(b, 5.5, 5.5, 0, seed % 4), -0.45, -0.45, 0.45, 0.45, 0.3, seed, { ...base, era, tank, floors: 12 });
        const near = topAt(b, 'lodNear'), far = topAt(b, 'lodFar');
        // the skyline-crown tests (nycSubwayBridgesStyles) allow the far LOD to be at most 0.09 lower than the near one
        expect(far, `era=${era} tank=${tank} seed=${seed}: far top ${far.toFixed(3)} vs near ${near.toFixed(3)}`).toBeGreaterThanOrEqual(near - 0.09);
        if (near > 0.3 + 0.1) roofsWithMast++;
      }
    }
    expect(roofsWithMast, 'some roofs stand a mast or tank clear of the coping').toBeGreaterThan(0);
  });
});
