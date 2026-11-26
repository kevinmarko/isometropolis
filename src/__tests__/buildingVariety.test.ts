/**
 * AD5 building variety (docs/features/building-variety.md): every new everyday archetype and variant builds
 * finite, non-degenerate geometry with no coplanar z-fighting, and nothing is emissive on dark lots.
 * Lots are built directly on a small hand-made tile grid so the test stays fast (no WorldState).
 */
import { describe, expect, it } from 'vitest';
import type { StructureType, Tile, ZoneCategory } from '../types.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { Frame, Lot, Style, frontRot, hash01, localSides } from '../render3d/buildings/kit.ts';
import {
  buildArtDecoOffice,
  buildBrutalistOffice,
  buildChicagoOffice,
  buildDiner,
  buildMarketHall,
  buildModernistVilla,
  buildPrairieVilla,
  buildStripMall,
  buildCornerCafe,
  buildCorrugatedShed,
  buildEmptyLot,
  buildFinOffice,
  buildShopRow,
  buildStreamlineOffice,
  buildGlassOffice,
  buildLoftWarehouse,
  buildMidRiseOffice,
  buildMixedUse,
  buildParisianBlock,
  buildPodiumTower,
} from '../render3d/buildings/archetypes.ts';
import { BUILDING_BUILDERS } from '../render3d/buildings/registry.ts';
import {
  buildBandshell,
  buildBeauxArtsOpera,
  buildBiomeDomes,
  buildBusGarage,
  buildFootballGround,
  buildMetroPavilion,
  buildTudorManor,
} from '../render3d/buildings/civicVariants.ts';
import type { VisualDistrict } from '../render3d/buildings/districtStyle.ts';
import { yieldToEventLoop } from './support/eventLoop.ts';

type P2 = [number, number];
const N = 14;

function mkTiles(): Tile[][] {
  const rows: Tile[][] = [];
  for (let y = 0; y < N; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < N; x++) row.push({ x, y, structure: 'none', zone: 'none', level: 1, multiTileOrigin: null } as unknown as Tile);
    rows.push(row);
  }
  return rows;
}

interface Built {
  b: { s: GeoBatch; e: GeoBatch; g: GeoBatch; m: GeoBatch };
}

function build(
  fn: (lot: Lot) => void,
  o: { st?: StructureType; tiles?: Tile[][]; tx?: number; ty?: number; seed: number; style?: Style; era?: number; lit?: number; abandoned?: boolean; district?: VisualDistrict; level?: number; density?: number; w?: number; h?: number }
): Built {
  const tiles = o.tiles ?? mkTiles();
  const tx = o.tx ?? 5, ty = o.ty ?? 5, w = o.w ?? 1, h = o.h ?? 1;
  const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
  const rot = frontRot(tiles, tx, ty, w, h);
  const f = new Frame(b, tx + w / 2, ty + h / 2, 0, rot);
  const none = [false, false, false, false];
  const lot: Lot = {
    t: tiles[ty][tx],
    st: o.st ?? 'apartment',
    tx,
    ty,
    w,
    h,
    y0: 0,
    f,
    hu: f.odd ? h / 2 : w / 2,
    hv: f.odd ? w / 2 : h / 2,
    style: o.style ?? 'brick',
    theme: 'auto_era',
    level: o.level ?? 2,
    density: o.density ?? 2,
    era: o.era ?? 4,
    r: (salt: number) => hash01(tx + o.seed * 17, ty + o.seed * 31, salt),
    tiles,
    state: undefined as never,
    waterSides: localSides(none, rot),
    waterWorld: none,
    railSides: localSides(none, rot),
    railWorld: none,
    lit: o.lit ?? 0.7,
    abandoned: !!o.abandoned,
    damaged: false,
    scorched: false,
    civCol: rgb('#3b82f6'),
    season: 'Summer',
    district: o.district,
  };
  fn(lot);
  return { b };
}

/** Street along the front (world +Z row) and, for corners, down the +X side. */
function streetTiles(corner: boolean): Tile[][] {
  const t = mkTiles();
  for (let x = 0; x < N; x++) t[6][x].structure = 'road';
  if (corner) for (let y = 0; y < N; y++) t[y][6].structure = 'road';
  return t;
}

/* ---------------- coplanar overlap probe (same algorithm as T5-01) ---------------- */
// Debug aid: run with CPDBG=1 to print each offending face pair (normal, vertices, colours).
const CPDBG = !!(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.CPDBG;
function clip(poly: P2[], a: P2, b: P2): P2[] {
  if (poly.length === 0) return [];
  const ex = b[0] - a[0], ey = b[1] - a[1];
  const ins = (p: P2): number => ex * (p[1] - a[1]) - ey * (p[0] - a[0]);
  const out: P2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i], prev = poly[(i + poly.length - 1) % poly.length];
    const dc = ins(cur), dp = ins(prev);
    if (dc >= 0) {
      if (dp < 0) { const t = dp / (dp - dc); out.push([prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])]); }
      out.push(cur);
    } else if (dp >= 0) { const t = dp / (dp - dc); out.push([prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])]); }
  }
  return out;
}
function area(poly: P2[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return Math.abs(a) / 2;
}
function overlap(p: P2[], q: P2[]): number {
  const qa = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]);
  const c = qa >= 0 ? q : [q[0], q[2], q[1]];
  let poly = p;
  for (let i = 0; i < 3; i++) { poly = clip(poly, c[i], c[(i + 1) % 3]); if (poly.length < 3) return 0; }
  return area(poly);
}
// PR #3 review F5: 2e-5 catches the 12 mm x 40 mm pilaster / plinth overlaps that a 1e-3 threshold let through.
// The AD5 archetypes and empty lots are held to it; older builders (houses, villas) still have sub-1e-3 overlaps.
const COPLANAR_STRICT = 2e-5, COPLANAR_LOOSE = 1e-3;
function coplanarHits(bats: GeoBatch[], minArea = COPLANAR_LOOSE): number {
  interface T { n: number[]; d: number; v: number[]; c: number[]; bb: number[] }
  const buckets = new Map<string, T[]>();
  for (const bat of bats) {
    for (let i = 0; i < bat.pos.length; i += 9) {
      const v = bat.pos.slice(i, i + 9), n = bat.nor.slice(i, i + 3);
      const d = n[0] * v[0] + n[1] * v[1] + n[2] * v[2];
      const rec: T = { n, d, v, c: bat.col.slice(i, i + 3), bb: [Math.min(v[0], v[3], v[6]), Math.max(v[0], v[3], v[6]), Math.min(v[1], v[4], v[7]), Math.max(v[1], v[4], v[7]), Math.min(v[2], v[5], v[8]), Math.max(v[2], v[5], v[8])] };
      const key = `${Math.round(n[0] * 20)}:${Math.round(n[1] * 20)}:${Math.round(n[2] * 20)}:${Math.round(d * 200)}`;
      (buckets.get(key) ?? buckets.set(key, []).get(key)!).push(rec);
    }
  }
  let hits = 0;
  for (const list of buckets.values()) {
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const rx = Math.abs(a.n[0]) < 0.8 ? 1 : 0, ry = Math.abs(a.n[0]) < 0.8 ? 0 : 1;
      let ux = ry * a.n[2], uy = -rx * a.n[2], uz = rx * a.n[1] - ry * a.n[0];
      const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
      const vx = a.n[1] * uz - a.n[2] * uy, vy = a.n[2] * ux - a.n[0] * uz, vz = a.n[0] * uy - a.n[1] * ux;
      const pr = (v: number[], k: number): P2 => [v[k] * ux + v[k + 1] * uy + v[k + 2] * uz, v[k] * vx + v[k + 1] * vy + v[k + 2] * vz];
      const pa = [pr(a.v, 0), pr(a.v, 3), pr(a.v, 6)];
      for (let j = i + 1; j < list.length; j++) {
        const q = list[j];
        if (a.bb[1] < q.bb[0] - 1e-4 || q.bb[1] < a.bb[0] - 1e-4 || a.bb[3] < q.bb[2] - 1e-4 || q.bb[3] < a.bb[2] - 1e-4 || a.bb[5] < q.bb[4] - 1e-4 || q.bb[5] < a.bb[4] - 1e-4) continue;
        if (a.n[0] * q.n[0] + a.n[1] * q.n[1] + a.n[2] * q.n[2] <= 0.999 || Math.abs(a.d - q.d) >= 1e-3) continue;
        if (Math.hypot(a.c[0] - q.c[0], a.c[1] - q.c[1], a.c[2] - q.c[2]) <= 0.05) continue;
        if (overlap(pa, [pr(q.v, 0), pr(q.v, 3), pr(q.v, 6)]) > minArea) {
          hits++;
          if (CPDBG) {
            const fx = (v: number[], k: number): string => v.map((x) => x.toFixed(k)).join(',');
            console.log(`HIT n ${fx(a.n, 2)}\n  A ${fx(a.v, 3)} col ${fx(a.c, 2)}\n  B ${fx(q.v, 3)} col ${fx(q.c, 2)}`);
          }
        }
      }
    }
  }
  return hits;
}

function check(label: string, r: Built, expectGeometry = true, strict = false): void {
  const bats = [r.b.s, r.b.e, r.b.g, r.b.m];
  let tris = 0;
  for (const bat of bats) {
    tris += bat.pos.length / 9;
    for (const x of bat.pos) expect(Number.isFinite(x), `${label}: finite`).toBe(true);
    for (let i = 0; i < bat.pos.length; i += 9) {
      const ax = bat.pos[i + 3] - bat.pos[i], ay = bat.pos[i + 4] - bat.pos[i + 1], az = bat.pos[i + 5] - bat.pos[i + 2];
      const bx = bat.pos[i + 6] - bat.pos[i], by = bat.pos[i + 7] - bat.pos[i + 1], bz = bat.pos[i + 8] - bat.pos[i + 2];
      const a2 = Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
      expect(a2, `${label}: degenerate triangle`).toBeGreaterThan(1e-8);
    }
  }
  if (expectGeometry) expect(tris, `${label}: geometry`).toBeGreaterThan(20);
  expect(coplanarHits(bats, strict ? COPLANAR_STRICT : COPLANAR_LOOSE), `${label}: coplanar z-fighting`).toBe(0);
}

function maxEmis(r: Built): number {
  let m = 0;
  for (const bat of [r.b.s, r.b.e, r.b.g, r.b.m]) for (const e of bat.emis) m = Math.max(m, e);
  return m;
}

const NEW_ARCHETYPES: [string, (lot: Lot) => void][] = [
  ['parisian', buildParisianBlock],
  ['mixedUse', buildMixedUse],
  ['midRiseOffice', buildMidRiseOffice],
  ['podiumTower', buildPodiumTower],
  ['loft', buildLoftWarehouse],
  ['shed', buildCorrugatedShed],
  ['glassOffice', buildGlassOffice],
  ['shopRow', buildShopRow],
  ['cornerCafe', buildCornerCafe],
  ['streamlineOffice', buildStreamlineOffice],
  ['finOffice', buildFinOffice],
];

describe('AD5 building variety', () => {
  it('new archetypes: finite, non-degenerate, z-fight free on mid-block and corner lots, all districts', async () => {
    for (const [name, fn] of NEW_ARCHETYPES) {
      for (let seed = 0; seed < 10; seed++) {
        await yieldToEventLoop(); // one event-loop turn per seed: see support/eventLoop.ts
        for (const corner of [false, true]) {
          const district: VisualDistrict = seed % 3 === 0 ? 'oldtown' : seed % 3 === 1 ? 'mixed' : 'portFringe';
          const r = build(fn, { seed, tiles: streetTiles(corner), district, level: 1 + (seed % 3), density: 1 + (seed % 3) });
          check(`${name} seed=${seed} corner=${corner}`, r, true, true);
        }
      }
    }
  }, 90_000);

  it('everyday types (house / townhouse / villa / apartment / emporium / tavern / office) vary and stay clean across styles', () => {
    const styles: Style[] = ['medieval', 'classical', 'brick', 'glass'];
    const types: StructureType[] = ['house', 'townhouse', 'apartment', 'emporium', 'tavern', 'office_tower'];
    for (const st of types) {
      const sigs = new Set<string>();
      for (let seed = 0; seed < (st === 'house' ? 80 : 12); seed++) {
        const style = styles[seed % styles.length];
        const era = style === 'medieval' ? 2 : style === 'glass' ? 5 : style === 'classical' ? 3 : 4;
        const r = build(BUILDING_BUILDERS[st as keyof typeof BUILDING_BUILDERS], { st, seed, style, era, tiles: streetTiles(seed % 2 === 1), level: 1 + (seed % 3) });
        check(`${st} style=${style} seed=${seed}`, r);
        const tris = (r.b.s.pos.length + r.b.e.pos.length + r.b.g.pos.length + r.b.m.pos.length) / 9;
        sigs.add(`${Math.round(tris / 25)}`);
      }
      // tavern only varies in the old town (district routing), so it is checked for cleanliness only
      if (st !== 'tavern') expect(sigs.size, `${st}: distinct looks`).toBeGreaterThanOrEqual(st === 'house' ? 8 : 5);
    }
  }, 90_000);

  it('dark lots: nothing emissive on unlit / abandoned everyday buildings; lit shop signs stay on (e >= 0.9)', () => {
    let litSign = 0;
    for (const [name, fn] of NEW_ARCHETYPES) {
      for (let seed = 0; seed < 6; seed++) {
        const dark = build(fn, { seed, tiles: streetTiles(seed % 2 === 0), lit: 0 });
        expect(maxEmis(dark), `${name} seed=${seed} lit=0`).toBe(0);
        const aband = build(fn, { seed, tiles: streetTiles(seed % 2 === 0), abandoned: true });
        expect(maxEmis(aband), `${name} seed=${seed} abandoned`).toBe(0);
        litSign = Math.max(litSign, maxEmis(build(fn, { seed, tiles: streetTiles(true), lit: 0.75 })));
      }
    }
    for (const st of ['house', 'townhouse', 'apartment'] as StructureType[]) {
      for (let seed = 0; seed < 8; seed++) {
        const dark = build(BUILDING_BUILDERS[st as keyof typeof BUILDING_BUILDERS], { st, seed, tiles: streetTiles(true), lit: 0 });
        expect(maxEmis(dark), `${st} seed=${seed} lit=0`).toBe(0);
      }
    }
    expect(litSign).toBeGreaterThanOrEqual(0.9);
  });

  it('empty zoned lots: tidy gravel / grass parcels that merge, fence + sale board, never emissive', () => {
    const zones: ZoneCategory[] = ['residential', 'commercial', 'industrial'];
    for (const zone of zones) {
      const tiles = streetTiles(false);
      // a 3x2 run of empty lots in front of the street plus a lone lot
      for (let y = 4; y <= 5; y++) for (let x = 3; x <= 5; x++) tiles[y][x].zone = zone;
      tiles[2][9].zone = zone;
      for (const [tx, ty] of [[3, 4], [4, 4], [5, 4], [3, 5], [4, 5], [5, 5], [9, 2]]) {
        for (let seed = 0; seed < 4; seed++) {
          const r = build(buildEmptyLot, { seed, tiles, tx, ty, lit: seed % 2 === 0 ? 0 : 0.7 });
          check(`empty ${zone} (${tx},${ty}) seed=${seed}`, r, true, true);
          expect(maxEmis(r)).toBe(0);
        }
      }
      // merged parcel: all six lots built into the SAME batches must not z-fight either
      const shared = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
      for (const [tx, ty] of [[3, 4], [4, 4], [5, 4], [3, 5], [4, 5], [5, 5]]) {
        build((lot) => buildEmptyLot({ ...lot, f: new Frame(shared, lot.f.cx, lot.f.cz, 0, lot.f.rot) }), { seed: 1, tiles, tx, ty });
      }
      expect(coplanarHits([shared.s, shared.e, shared.g, shared.m], COPLANAR_STRICT), `empty ${zone} merged parcel`).toBe(0);
    }
  }, 60_000);

  it('civic / landmark variants: clean, inside the lot, grounded, dark when unlit, lit when powered', () => {
    const civic: [string, (lot: Lot) => void, number][] = [
      ['footballGround', buildFootballGround, 2],
      ['beauxArtsOpera', buildBeauxArtsOpera, 2],
      ['biomeDomes', buildBiomeDomes, 2],
      ['tudorManor', buildTudorManor, 1],
      ['metroPavilion', buildMetroPavilion, 1],
      ['busGarage', buildBusGarage, 1],
      ['bandshell', buildBandshell, 1],
    ];
    for (const [name, fn, size] of civic) {
      for (let seed = 0; seed < 4; seed++) {
        const tx = 4, ty = 3;
        const r = build(fn, { seed, tx, ty, w: size, h: size, tiles: streetTiles(false) });
        check(`${name} seed=${seed}`, r);
        // bounds (same tolerances as graphicsMeshAndCache): within the lot +-0.02, never below ground
        for (const bat of [r.b.s, r.b.e, r.b.g, r.b.m]) {
          for (let i = 0; i < bat.pos.length; i += 3) {
            expect(bat.pos[i], `${name} minX`).toBeGreaterThanOrEqual(tx - 0.02);
            expect(bat.pos[i], `${name} maxX`).toBeLessThanOrEqual(tx + size + 0.02);
            expect(bat.pos[i + 2], `${name} minZ`).toBeGreaterThanOrEqual(ty - 0.02);
            expect(bat.pos[i + 2], `${name} maxZ`).toBeLessThanOrEqual(ty + size + 0.02);
            expect(bat.pos[i + 1], `${name} minY`).toBeGreaterThanOrEqual(-0.005);
          }
        }
        expect(maxEmis(build(fn, { seed, tx, ty, w: size, h: size, tiles: streetTiles(false), lit: 0 })), `${name} dark`).toBe(0);
        expect(maxEmis(build(fn, { seed, tx, ty, w: size, h: size, tiles: streetTiles(false), abandoned: true })), `${name} abandoned`).toBe(0);
        expect(maxEmis(build(fn, { seed, tx, ty, w: size, h: size, tiles: streetTiles(false), lit: 0.75 })), `${name} powered`).toBeGreaterThanOrEqual(0.9);
      }
    }
  }, 60_000);

  it('round 4 archetypes (villas, diner, strip mall, market hall, deco / brutalist / Chicago offices): clean, in bounds, dark when unlit', async () => {
    const r4: [string, (lot: Lot) => void, boolean][] = [
      ['prairieVilla', buildPrairieVilla, false],
      ['modernistVilla', buildModernistVilla, false],
      ['diner', buildDiner, true],
      ['stripMall', buildStripMall, true],
      ['marketHall', buildMarketHall, false],
      ['artDecoOffice', buildArtDecoOffice, true],
      ['brutalistOffice', buildBrutalistOffice, false],
      ['chicagoOffice', buildChicagoOffice, false],
    ];
    let lit = 0;
    for (const [name, fn, signs] of r4) {
      let best = 0;
      for (let seed = 0; seed < 5; seed++) {
        await yieldToEventLoop(); // one event-loop turn per seed: see support/eventLoop.ts
        for (const [w, h, corner] of [[1, 1, false], [1, 1, true], [2, 1, false], [2, 2, true]] as [number, number, boolean][]) {
          const tx = 4, ty = 3;
          const district: VisualDistrict = seed % 2 ? 'mixed' : 'portFringe';
          const o = { seed, tx, ty, w, h, tiles: streetTiles(corner), district, level: 1 + (seed % 3), density: 1 + (seed % 2) };
          const r = build(fn, o);
          check(`${name} ${w}x${h} corner=${corner} seed=${seed}`, r);
          for (const bat of [r.b.s, r.b.e, r.b.g, r.b.m]) {
            for (let i = 0; i < bat.pos.length; i += 3) {
              expect(bat.pos[i], `${name} ${w}x${h} minX`).toBeGreaterThanOrEqual(tx - 0.02);
              expect(bat.pos[i], `${name} ${w}x${h} maxX`).toBeLessThanOrEqual(tx + w + 0.02);
              expect(bat.pos[i + 2], `${name} ${w}x${h} minZ`).toBeGreaterThanOrEqual(ty - 0.02);
              expect(bat.pos[i + 2], `${name} ${w}x${h} maxZ`).toBeLessThanOrEqual(ty + h + 0.02);
              expect(bat.pos[i + 1], `${name} minY`).toBeGreaterThanOrEqual(-0.005);
            }
          }
          expect(maxEmis(build(fn, { ...o, lit: 0 })), `${name} seed=${seed} dark`).toBe(0);
          expect(maxEmis(build(fn, { ...o, abandoned: true })), `${name} seed=${seed} abandoned`).toBe(0);
          best = Math.max(best, maxEmis(build(fn, { ...o, lit: 0.75 })));
        }
      }
      // signs / neon / floodlit crowns must survive the night window schedule
      if (signs) expect(best, `${name}: lit sign e`).toBeGreaterThanOrEqual(0.9);
      lit = Math.max(lit, best);
    }
    expect(lit).toBeGreaterThanOrEqual(0.9);
  }, 120_000);

  it('round 4 homes (Queen Anne, gambrel, A-frame) and stepped-gable townhouses: clean and in bounds across styles', async () => {
    const cases: [StructureType, Style, number, VisualDistrict | undefined][] = [
      ['house', 'brick', 4, undefined],
      ['house', 'classical', 3, undefined],
      ['house', 'glass', 5, undefined],
      ['townhouse', 'brick', 4, 'mixed'],
      ['townhouse', 'brick', 4, 'portFringe'],
    ];
    for (const [st, style, era, district] of cases) {
      const sigs = new Set<string>();
      for (let seed = 0; seed < (st === 'house' ? 60 : 24); seed++) {
        await yieldToEventLoop(); // one event-loop turn per seed: see support/eventLoop.ts
        const tx = 4, ty = 3;
        const r = build(BUILDING_BUILDERS[st as keyof typeof BUILDING_BUILDERS], { st, seed, style, era, district, tx, ty, tiles: streetTiles(seed % 2 === 1), level: 1 + (seed % 3) });
        check(`${st} ${style} era=${era} seed=${seed}`, r);
        for (const bat of [r.b.s, r.b.e, r.b.g, r.b.m]) {
          for (let i = 0; i < bat.pos.length; i += 3) {
            expect(bat.pos[i], `${st} seed=${seed} x`).toBeGreaterThanOrEqual(tx - 0.02);
            expect(bat.pos[i], `${st} seed=${seed} x`).toBeLessThanOrEqual(tx + 1.02);
            expect(bat.pos[i + 2], `${st} seed=${seed} z`).toBeGreaterThanOrEqual(ty - 0.02);
            expect(bat.pos[i + 2], `${st} seed=${seed} z`).toBeLessThanOrEqual(ty + 1.02);
          }
        }
        expect(maxEmis(build(BUILDING_BUILDERS[st as keyof typeof BUILDING_BUILDERS], { st, seed, style, era, district, tx, ty, tiles: streetTiles(true), lit: 0 })), `${st} seed=${seed} dark`).toBe(0);
        sigs.add(`${Math.round((r.b.s.pos.length + r.b.e.pos.length + r.b.g.pos.length + r.b.m.pos.length) / 9 / 25)}`);
      }
      // modern (glass) lots have four house designs, two of which share a triangle-count bucket
      expect(sigs.size, `${st} ${style}: distinct looks`).toBeGreaterThanOrEqual(st === 'house' ? (style === 'glass' ? 3 : 6) : 4);
    }
  }, 90_000);
});
