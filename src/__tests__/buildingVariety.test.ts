/**
 * AD5 building variety (docs/features/building-variety.md): every new everyday archetype and variant builds
 * finite, non-degenerate geometry with no coplanar z-fighting, and nothing is emissive on dark lots.
 * Lots are built directly on a small hand-made tile grid so the test stays fast (no WorldState).
 */
import { describe, expect, it } from 'vitest';
import type { RoadStyle, StructureType, Tile, ZoneCategory } from '../types.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { Frame, Lot, Style, balconyRow, bayStack, frontRot, hash01, localSides, roofClutter, roofDeck, roofGarden, windowedBlock } from '../render3d/buildings/kit.ts';
import { ELEV_UNIT } from '../render3d/coords3d.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { WorldState } from '../sim/engine.ts';
import { makeBatches as makeLodBatches } from '../render3d/renderer3d.ts';
import { emitPedestrianStreetTile, emitSurfaceRoadTile } from '../render3d/roads/surfaceRoads.ts';
import { roadWidthSpec } from '../render3d/roads/splines.ts';
import { makeBatches, resetTile } from './helpers/render3dProbe.ts';
import { INDUSTRIAL_BUILDERS } from '../render3d/buildings/industrial.ts';
import { MODULAR_BUILDERS } from '../render3d/buildings/modular.ts';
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
  o: { st?: StructureType; tiles?: Tile[][]; tx?: number; ty?: number; seed: number; style?: Style; era?: number; lit?: number; abandoned?: boolean; damaged?: boolean; district?: VisualDistrict; level?: number; density?: number; w?: number; h?: number; rot?: number }
): Built {
  const tiles = o.tiles ?? mkTiles();
  const tx = o.tx ?? 5, ty = o.ty ?? 5, w = o.w ?? 1, h = o.h ?? 1;
  const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
  const rot = o.rot ?? frontRot(tiles, tx, ty, w, h);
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
    damaged: !!o.damaged,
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

  it('M1 industrial base roofs (workshop, warehouse, factory) vary across eras, stay clean, in bounds, and dark when unlit', async () => {
    const maxY = (r: Built): number => {
      let y = 0;
      for (const bat of [r.b.s, r.b.e, r.b.g, r.b.m]) {
        for (let i = 1; i < bat.pos.length; i += 3) y = Math.max(y, bat.pos[i]);
      }
      return y;
    };
    const types: Array<keyof typeof INDUSTRIAL_BUILDERS> = ['workshop', 'warehouse', 'factory'];
    const sizes: Array<[number, number]> = [[1, 1], [2, 1], [1, 2], [2, 2], [3, 2]];
    for (const st of types) {
      for (let era = 1; era <= 5; era++) {
        const sigs = new Set<string>();
        const style: Style = era >= 5 ? 'glass' : era === 4 ? 'brick' : 'medieval';
        // Legacy warehouse era 1..5 has pre-existing HEAD hoist/dock/sign-stripe sub-1e-3 overlaps; workshop & factory are held to COPLANAR_STRICT.
        const strict = st !== 'warehouse';
        await yieldToEventLoop();
        for (let seed = 0; seed < 12; seed++) {
          const tx = 4, ty = 5;
          const tiles = streetTiles(seed % 2 === 1);
          const o1 = { st, seed, era, style, w: 1, h: 1, tx, ty, tiles, level: 1 + (seed % 3) };
          const r1 = build(INDUSTRIAL_BUILDERS[st], o1);
          check(`M1 ${st} era=${era} 1x1 seed=${seed}`, r1, true, strict);
          const tris = (r1.b.s.pos.length + r1.b.e.pos.length + r1.b.g.pos.length + r1.b.m.pos.length) / 9;
          sigs.add(`${Math.round(maxY(r1) * 50)}:${Math.round(tris / 20)}`);
        }
        const minLooks = era >= 4 ? 3 : 2;
        expect(sigs.size, `M1 ${st} era=${era}: distinct roof silhouettes`).toBeGreaterThanOrEqual(minLooks);

        for (const [w, h] of sizes) {
          await yieldToEventLoop();
          for (let rot = 0; rot < 4; rot++) {
            for (let seed = 0; seed < 4; seed++) {
              const tx = 4, ty = 4;
              const tiles = streetTiles(seed % 2 === 1);
              const o = { st, seed, era, style, w, h, tx, ty, rot, tiles, level: 1 + (seed % 3) };
              const r = build(INDUSTRIAL_BUILDERS[st], o);
              check(`M1 ${st} era=${era} ${w}x${h} rot=${rot} seed=${seed}`, r, true, strict);
              for (const bat of [r.b.s, r.b.e, r.b.g, r.b.m]) {
                for (let i = 0; i < bat.pos.length; i += 3) {
                  expect(bat.pos[i], `${st} x`).toBeGreaterThanOrEqual(tx - 0.02);
                  expect(bat.pos[i], `${st} x`).toBeLessThanOrEqual(tx + w + 0.02);
                  expect(bat.pos[i + 2], `${st} z`).toBeGreaterThanOrEqual(ty - 0.02);
                  expect(bat.pos[i + 2], `${st} z`).toBeLessThanOrEqual(ty + h + 0.02);
                  expect(bat.pos[i + 1], `${st} y`).toBeGreaterThanOrEqual(-0.005);
                }
              }
              if (seed === 0 && rot === 0) {
                expect(maxEmis(build(INDUSTRIAL_BUILDERS[st], { ...o, lit: 0 })), `${st} dark`).toBe(0);
                expect(maxEmis(build(INDUSTRIAL_BUILDERS[st], { ...o, abandoned: true, lit: 0.75 })), `${st} abandoned`).toBe(0);
                expect(maxEmis(build(INDUSTRIAL_BUILDERS[st], { ...o, damaged: true, lit: 0.2 })), `${st} damaged`).toBe(0);
              }
            }
          }
        }
      }
    }
  }, 180_000);

  it('M1 corner side-street shopfrontUnits, bayStack, and balconyRow articulate sides 1 and 3 cleanly across rotations 0..3', () => {
    for (let rot = 0; rot < 4; rot++) {
      for (const side of [0, 1, 2, 3] as const) {
        const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
        const f = new Frame(b, 5.5, 5.5, 0, rot);
        const edge = side === 0 || side === 1 ? 0.42 : -0.42;
        bayStack(f, 0.06, edge, 0.04, 3, 0.09, 0.15, 0.03, rgb('#a4473a'), rgb('#eeeeee'), rgb('#555555'), 0.75, 11, side);
        const c = side === 0 ? f.p(0.06, 0, edge + 0.015) : side === 1 ? f.p(edge + 0.015, 0, 0.06) : side === 2 ? f.p(0.06, 0, edge - 0.015) : f.p(edge - 0.015, 0, 0.06);
        let vert = 0, up = 0;
        for (const bat of [b.s, b.e, b.g, b.m]) {
          for (let i = 0; i < bat.pos.length; i += 9) {
            const n = [bat.nor[i], bat.nor[i + 1], bat.nor[i + 2]];
            if (Math.abs(n[1]) > 0.5) {
              expect(n[1], `bayStack rot=${rot} side=${side}: cap +Y`).toBeGreaterThan(0);
              up++;
            } else {
              const mx = (bat.pos[i] + bat.pos[i + 3] + bat.pos[i + 6]) / 3 - c[0];
              const mz = (bat.pos[i + 2] + bat.pos[i + 5] + bat.pos[i + 8]) / 3 - c[2];
              expect(n[0] * mx + n[2] * mz, `bayStack rot=${rot} side=${side}: outward normal`).toBeGreaterThanOrEqual(-1e-9);
              vert++;
            }
          }
        }
        expect(vert).toBeGreaterThan(20);
        expect(up).toBeGreaterThan(0);
      }
      // Corner windowedBlock with shopSides [0, 1] and [0, 3] + side bayStack / balconyRow: zero COPLANAR_STRICT hits
      for (const corner of [1, 3] as const) {
        const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
        const f = new Frame(b, 5.5, 5.5, 0, rot);
        const topY = windowedBlock(f, -0.4, -0.4, 0.4, 0.4, 0.008, 4, {
          wall: rgb('#b66a54'),
          trim: rgb('#e8dcc0'),
          roof: rgb('#6f6a64'),
          shop: true,
          shopUnits: true,
          shopSides: [0, corner],
          awning: rgb('#7a2a2a'),
          awningSides: [corner],
          piers: true,
          lit: 0.75,
        }, 41 + rot + corner);
        const sEdge = corner === 1 ? 0.4 : -0.4;
        bayStack(f, -0.1, sEdge, 0.145, 2, 0.085, 0.15, 0.03, rgb('#b66a54'), rgb('#e8dcc0'), rgb('#555555'), 0.75, 19, corner);
        balconyRow(f, 0.06, 0.34, sEdge, 0.145, 0.028, rgb('#d8ccb0'), rgb('#2f353d'), true, corner);
        expect(topY).toBeGreaterThan(0.3);
        expect(coplanarHits([b.s, b.e, b.g, b.m], COPLANAR_STRICT), `corner block rot=${rot} side=${corner}`).toBe(0);
        expect(maxEmis({ b })).toBeGreaterThanOrEqual(0.9);
      }
    }
    // Real corner townhouse & apartment builds with left (col 4) and right (col 6) corner streets
    for (const cornerCol of [4, 6]) {
      const tiles = mkTiles();
      for (let x = 0; x < N; x++) tiles[6][x].structure = 'road';
      for (let y = 0; y < N; y++) tiles[y][cornerCol].structure = 'road';
      for (const st of ['townhouse', 'apartment'] as const) {
        const o = { st, seed: 3, style: 'classical' as Style, era: 4, tx: 5, ty: 5, tiles, level: 3, density: 3 };
        const r = build(MODULAR_BUILDERS[st], o);
        // Legacy apartment lShapeBlock/uShapeCourtyardBlock has pre-existing HEAD plinth sub-1e-3 overlaps; townhouse is COPLANAR_STRICT-clean.
        check(`corner ${st} col=${cornerCol}`, r, true, st === 'townhouse');
        expect(maxEmis(build(MODULAR_BUILDERS[st], { ...o, lit: 0 }))).toBe(0);
        expect(maxEmis(build(MODULAR_BUILDERS[st], { ...o, abandoned: true, lit: 0.75 }))).toBe(0);
        expect(maxEmis(build(MODULAR_BUILDERS[st], { ...o, damaged: true, lit: 0.2 }))).toBe(0);
      }
    }
  });

  it('M1 level-3 apartments & offices, classical townhouses, modern houses & commercial bases break flat-roof monotony', async () => {
    const maxYOf = (bats: GeoBatch[]): number => {
      let y = 0;
      for (const b of bats) for (let i = 1; i < b.pos.length; i += 3) y = Math.max(y, b.pos[i]);
      return y;
    };
    const mkLod = (): GeoBatch => {
      const b = new GeoBatch();
      b.lodNear = new GeoBatch();
      b.lodFar = new GeoBatch();
      return b;
    };

    for (const st of ['apartment', 'office_tower'] as const) {
      const sigs = new Set<string>();
      for (let seed = 0; seed < 16; seed++) {
        await yieldToEventLoop();
        const style: Style = (['classical', 'brick', 'glass'] as Style[])[seed % 3];
        const era = style === 'glass' ? 5 : style === 'brick' ? 4 : 3;
        const [w, h] = seed % 4 === 0 ? [2, 2] : [1, 1];
        const tx = 4, ty = 5 - (h - 1);
        const tiles = streetTiles(seed % 2 === 1);
        const r = build(BUILDING_BUILDERS[st], { st, seed, style, era, w, h, tx, ty, tiles, level: 3, density: 3 });
        // Legacy apartment has pre-existing HEAD plinth/roofGarden sub-1e-3 overlaps; office_tower is held to COPLANAR_STRICT.
        check(`M1 L3 ${st} ${style} seed=${seed}`, r, true, st === 'office_tower');
        expect(maxEmis(build(BUILDING_BUILDERS[st], { st, seed, style, era, w, h, tx, ty, tiles, level: 3, density: 3, lit: 0 }))).toBe(0);
        expect(maxEmis(build(BUILDING_BUILDERS[st], { st, seed, style, era, w, h, tx, ty, tiles, level: 3, density: 3, abandoned: true, lit: 0.75 }))).toBe(0);
        expect(maxEmis(build(BUILDING_BUILDERS[st], { st, seed, style, era, w, h, tx, ty, tiles, level: 3, density: 3, damaged: true, lit: 0.2 }))).toBe(0);

        const lb = { s: mkLod(), e: mkLod(), g: mkLod(), m: mkLod() };
        const rot = frontRot(tiles, tx, ty, w, h);
        const f = new Frame(lb, tx + w / 2, ty + h / 2, 0, rot);
        const none = [false, false, false, false];
        BUILDING_BUILDERS[st]({
          t: tiles[ty][tx], st, tx, ty, w, h, y0: 0, f,
          hu: f.odd ? h / 2 : w / 2, hv: f.odd ? w / 2 : h / 2,
          style, theme: style === 'glass' ? 'glass_metropolis' : style === 'classical' ? 'classical_mediterranean' : 'auto_era',
          level: 3, density: 3, era,
          r: (salt) => hash01(tx + seed * 17, ty + seed * 31, salt),
          tiles, state: undefined as never, waterSides: localSides(none, rot), waterWorld: none,
          railSides: localSides(none, rot), railWorld: none,
          lit: 0.75, abandoned: false, damaged: false, scorched: false, civCol: rgb('#3b82f6'), season: 'Summer', district: 'mixed',
        });
        const nearMaxY = maxYOf([lb.s, lb.e, lb.g, lb.m, lb.s.lodNear!, lb.e.lodNear!, lb.g.lodNear!, lb.m.lodNear!]);
        const farMaxY = maxYOf([lb.s, lb.e, lb.g, lb.m, lb.s.lodFar!, lb.e.lodFar!, lb.g.lodFar!, lb.m.lodFar!]);
        expect(farMaxY, `M1 L3 ${st} seed=${seed} lodFar retains crown`).toBeGreaterThanOrEqual(nearMaxY - 0.09);
        const tris = (r.b.s.pos.length + r.b.e.pos.length + r.b.g.pos.length + r.b.m.pos.length) / 9;
        sigs.add(`${Math.round(maxYOf([r.b.s, r.b.e, r.b.g, r.b.m]) * 40)}:${Math.round(tris / 30)}`);
      }
      expect(sigs.size, `M1 L3 ${st}: distinct silhouettes`).toBeGreaterThanOrEqual(6);
    }

    const baseRoofCases: Array<[keyof typeof MODULAR_BUILDERS, Style, number, number]> = [
      ['townhouse', 'classical', 3, 4],
      ['house', 'glass', 5, 3],
      ['emporium', 'classical', 4, 3],
      ['bank', 'brick', 4, 3],
      ['tavern', 'brick', 4, 3],
      ['market', 'glass', 5, 3],
    ];
    for (const [st, style, era, minLooks] of baseRoofCases) {
      const sigs = new Set<string>();
      for (let seed = 0; seed < 16; seed++) {
        const tiles = streetTiles(seed % 2 === 1);
        const o = { st, seed, style, era, tiles, level: 1 + (seed % 3) };
        const r = build(MODULAR_BUILDERS[st], o);
        // Legacy house has pre-existing HEAD fence/walkway sub-1e-3 overlaps; all other M1 base builders are held to COPLANAR_STRICT.
        check(`M1 base ${st} ${style} seed=${seed}`, r, true, st !== 'house');
        expect(maxEmis(build(MODULAR_BUILDERS[st], { ...o, lit: 0 }))).toBe(0);
        expect(maxEmis(build(MODULAR_BUILDERS[st], { ...o, abandoned: true, lit: 0.75 }))).toBe(0);
        expect(maxEmis(build(MODULAR_BUILDERS[st], { ...o, damaged: true, lit: 0.2 }))).toBe(0);
        const tris = (r.b.s.pos.length + r.b.e.pos.length + r.b.g.pos.length + r.b.m.pos.length) / 9;
        sigs.add(`${Math.round(maxYOf([r.b.s, r.b.e, r.b.g, r.b.m]) * 50)}:${Math.round(tris / 20)}`);
      }
      expect(sigs.size, `M1 base ${st} ${style}: distinct roof silhouettes`).toBeGreaterThanOrEqual(minLooks);
    }

    // Dedicated M1 dark-lot tx sweep across townhouse & base modular builders (catches coordinate-hashed mansard/dormer leaks)
    const sweepW = 22;
    const sweepTiles: Tile[][] = [];
    for (let y = 0; y < N; y++) {
      const row: Tile[] = [];
      for (let x = 0; x < sweepW; x++) row.push({ x, y, structure: y === 6 ? 'road' : 'none', zone: 'none', level: 2, multiTileOrigin: null } as unknown as Tile);
      sweepTiles.push(row);
    }
    const darkStates = [
      { lit: 0, abandoned: false, damaged: false },
      { lit: 0.75, abandoned: true, damaged: false },
      { lit: 0.2, abandoned: false, damaged: true },
    ];
    for (const st of ['townhouse', 'house', 'market', 'tavern', 'bank', 'emporium'] as const) {
      for (const style of ['classical', 'brick', 'glass', 'medieval'] as Style[]) {
        const era = style === 'medieval' ? 2 : style === 'glass' ? 5 : 3;
        for (let tx = 2; tx <= 18; tx++) {
          for (const w of st === 'townhouse' ? [1, 2] : [1]) {
            for (const ds of darkStates) {
              const dr = build(MODULAR_BUILDERS[st], { st, seed: 1, style, era, tx, ty: 5, w, h: 1, tiles: sweepTiles, level: 2, ...ds });
              expect(maxEmis(dr), `dark sweep ${st} ${style} tx=${tx} w=${w} ab=${ds.abandoned} dmg=${ds.damaged}`).toBe(0);
            }
          }
        }
      }
    }

    // Pergola cross-beam vertical support gap check (gap <= 0.005): steppedPergolaCrown, buildEmporium, buildHouse, buildVilla
    const maxBeamGap = (r: Built, targetCol: [number, number, number]): number => {
      interface BoxRec { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number; col: number[] }
      const boxes: BoxRec[] = [];
      // Extract axis-aligned top quads (2 tris sharing an edge with nY > 0.99) and match vertical wall tris
      const s = r.b.s;
      const vertYByXZ = new Map<string, [number, number]>();
      for (let i = 0; i < s.pos.length; i += 9) {
        if (Math.abs(s.nor[i + 1]) < 0.05) {
          const xs = [s.pos[i], s.pos[i + 3], s.pos[i + 6]];
          const ys = [s.pos[i + 1], s.pos[i + 4], s.pos[i + 7]];
          const zs = [s.pos[i + 2], s.pos[i + 5], s.pos[i + 8]];
          const k = `${Math.round(Math.min(...xs) * 2000)}:${Math.round(Math.max(...xs) * 2000)}:${Math.round(Math.min(...zs) * 2000)}:${Math.round(Math.max(...zs) * 2000)}`;
          const prev = vertYByXZ.get(k);
          const yLo = Math.min(...ys), yHi = Math.max(...ys);
          vertYByXZ.set(k, prev ? [Math.min(prev[0], yLo), Math.max(prev[1], yHi)] : [yLo, yHi]);
        }
      }
      for (let i = 0; i + 17 < s.pos.length; i += 9) {
        if (s.nor[i + 1] > 0.99 && s.nor[i + 10] > 0.99 && Math.abs(s.pos[i + 1] - s.pos[i + 10]) < 1e-5) {
          const xs = [s.pos[i], s.pos[i + 3], s.pos[i + 6], s.pos[i + 9], s.pos[i + 12], s.pos[i + 15]];
          const zs = [s.pos[i + 2], s.pos[i + 5], s.pos[i + 8], s.pos[i + 11], s.pos[i + 14], s.pos[i + 17]];
          const y1 = s.pos[i + 1];
          const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
          const col = s.col.slice(i, i + 3);
          let y0 = y1;
          for (const [vk, [vy0, vy1]] of vertYByXZ.entries()) {
            if (Math.abs(vy1 - y1) > 1e-4) continue;
            const [vx0, vx1, vz0, vz1] = vk.split(':').map((n) => Number(n) / 2000);
            if (vx0 >= x0 - 1e-3 && vx1 <= x1 + 1e-3 && vz0 >= z0 - 1e-3 && vz1 <= z1 + 1e-3) {
              y0 = Math.min(y0, vy0);
            }
          }
          boxes.push({ x0, x1, y0, y1, z0, z1, col });
          i += 9;
        }
      }
      let worst = 0;
      for (const b of boxes) {
        const h = b.y1 - b.y0;
        const dc = Math.hypot(b.col[0] - targetCol[0], b.col[1] - targetCol[1], b.col[2] - targetCol[2]);
        if (dc > 0.08 || h < 0.006 || h > 0.014 || b.y0 < 0.04) continue;
        // Skip cantilevered wall fascia/bands attached laterally to a taller wall/mass
        const wallAttached = boxes.some(
          (other) =>
            other !== b &&
            other.y1 > b.y0 + 0.002 &&
            other.x1 >= b.x0 - 1e-4 &&
            b.x1 >= other.x0 - 1e-4 &&
            other.z1 >= b.z0 - 1e-4 &&
            b.z1 >= other.z0 - 1e-4
        );
        if (wallAttached) continue;
        // Thin elevated beam: find highest box top intersecting its XZ footprint at or below b.y0 + 1e-4
        let supY = 0;
        for (const other of boxes) {
          if (other === b || other.y1 > b.y0 + 1e-4) continue;
          if (other.x1 >= b.x0 + 1e-4 && b.x1 >= other.x0 + 1e-4 && other.z1 >= b.z0 + 1e-4 && b.z1 >= other.z0 + 1e-4) {
            supY = Math.max(supY, other.y1);
          }
        }
        worst = Math.max(worst, b.y0 - supY);
      }
      return worst;
    };
    const woodLightCol = rgb('#9a7650');
    // steppedPergolaCrown (tavern glass seed=0, apartment classical seed=1), buildEmporium glass (seed=2), buildHouse glass (seed=0..15), buildVilla modern (era=4..5)
    for (const [st, style, era, level, seeds, col] of [
      ['tavern', 'glass', 5, 2, [0, 1, 2, 3], woodLightCol],
      ['apartment', 'classical', 3, 3, [0, 1, 2, 3], woodLightCol],
      ['office_tower', 'glass', 5, 3, [0, 1, 2, 3], woodLightCol],
      ['emporium', 'glass', 5, 2, [0, 1, 2, 3], woodLightCol],
      ['house', 'glass', 5, 2, [0, 1, 2, 3, 4, 5], woodLightCol],
      ['villa', 'glass', 5, 2, [0, 1, 2, 3], woodLightCol],
    ] as const) {
      for (const seed of seeds) {
        const pr = build(MODULAR_BUILDERS[st], { st, seed, style, era, level, tiles: streetTiles(false) });
        expect(maxBeamGap(pr, col), `pergola beam support gap ${st} ${style} seed=${seed}`).toBeLessThanOrEqual(0.005);
      }
    }
  }, 120_000);

  it('M2 active rooftop life: era/use presets, zero bare flat lids, dark-lot safety, cullBuriedClutter & lodFar retention', async () => {
    const mkLod = (): GeoBatch => {
      const b = new GeoBatch();
      b.lodNear = new GeoBatch();
      b.lodFar = new GeoBatch();
      return b;
    };
    const countVerts = (bats: GeoBatch[]): number => bats.reduce((a, b) => a + b.pos.length / 3, 0);

    // 1. Direct roofClutter, roofDeck & roofGarden matrix across eras, styles, uses, rotations, lit/dark/boarded
    const uses = ['residential', 'commercial', 'office', 'industrial'] as const;
    const styles: Style[] = ['medieval', 'classical', 'brick', 'glass', 'pantheon'];
    const roofSigs = new Set<string>();
    for (const era of [1, 2, 3, 4, 5]) {
      for (const use of uses) {
        for (const style of styles) {
          for (const rot of [0, 1, 2, 3]) {
            for (const [lit, boarded] of [[0.75, false], [0, false], [0.75, true]] as const) {
              const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
              const f = new Frame(b, 5.5, 5.5, 0, rot);
              roofClutter(f, -0.4, -0.4, 0.4, 0.4, 0.3, era * 13 + rot * 7 + use.length, {
                era,
                style,
                use,
                floors: 4,
                lit,
                boarded,
                tank: era <= 4,
                wall: rgb('#c9bfa8'),
              });
              const bats = [b.s, b.e, b.g, b.m];
              expect(coplanarHits(bats, COPLANAR_STRICT), `roofClutter era=${era} ${use} ${style} rot=${rot}`).toBe(0);
              for (const bat of bats) {
                for (let i = 0; i < bat.pos.length; i += 3) {
                  expect(bat.pos[i]).toBeGreaterThanOrEqual(5 - 0.02);
                  expect(bat.pos[i]).toBeLessThanOrEqual(6 + 0.02);
                  expect(bat.pos[i + 2]).toBeGreaterThanOrEqual(5 - 0.02);
                  expect(bat.pos[i + 2]).toBeLessThanOrEqual(6 + 0.02);
                  expect(bat.pos[i + 1]).toBeGreaterThanOrEqual(-0.005);
                }
              }
              if (lit === 0 || boarded) {
                expect(maxEmis({ b }), `roofClutter dark era=${era} ${use} ${style}`).toBe(0);
              } else {
                roofSigs.add(`${use}:${Math.round(countVerts(bats) / 12)}`);
              }
            }
          }
        }
      }
    }
    expect(roofSigs.size, 'distinct rooftop life presets across eras/uses').toBeGreaterThanOrEqual(6);

    // Direct roofGarden & roofDeck COPLANAR_STRICT and dark-lot check
    for (const seed of [1, 2, 5, 9]) {
      const gb = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
      roofGarden(new Frame(gb, 5.5, 5.5, 0, seed % 4), -0.35, -0.35, 0.35, 0.35, 0.25, seed, { lit: 0, boarded: false });
      expect(coplanarHits([gb.s, gb.e, gb.g, gb.m], COPLANAR_STRICT), `roofGarden strict seed=${seed}`).toBe(0);
      expect(maxEmis({ b: gb })).toBe(0);

      const db = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
      roofDeck(new Frame(db, 5.5, 5.5, 0, seed % 4), -0.35, -0.35, 0.35, 0.35, 0.25, seed, { lit: 0, boarded: false });
      expect(coplanarHits([db.s, db.e, db.g, db.m], COPLANAR_STRICT), `roofDeck strict seed=${seed}`).toBe(0);
      expect(maxEmis({ b: db })).toBe(0);
    }

    // 2. Zero bare flat lids on flat-roofed modular & archetype buildings
    for (const [name, fn, st] of [
      ['stripMall', buildStripMall, 'emporium'],
      ['cornerCafe', buildCornerCafe, 'market'],
      ['shopRow', buildShopRow, 'market'],
      ['midRiseOffice', buildMidRiseOffice, 'office_tower'],
      ['townhouse', MODULAR_BUILDERS.townhouse, 'townhouse'],
    ] as const) {
      for (let seed = 0; seed < 12; seed++) {
        await yieldToEventLoop();
        const r = build(fn, { st, seed, style: 'brick', era: 4, tiles: streetTiles(seed % 2 === 0), level: 2 });
        expect(coplanarHits([r.b.s, r.b.e, r.b.g, r.b.m], name === 'stripMall' ? COPLANAR_LOOSE : COPLANAR_STRICT), `${name} seed=${seed}`).toBe(0);
        // Verify active geometry above ground floor
        expect(countVerts([r.b.s, r.b.e, r.b.g, r.b.m])).toBeGreaterThan(80);
      }
    }

    // Explicit interior rooftop-life checks on previously bare flat-roof cases
    // (a) stripMall across eras 1..5 and 1x1 / 2x2 sizes
    for (const [w, h] of [[1, 1], [2, 2]] as const) {
      for (let era = 1; era <= 5; era++) {
        for (let seed = 0; seed < 8; seed++) {
          const r = build(buildStripMall, { st: 'emporium', seed, style: 'brick', era, w, h, tx: 4, ty: 6 - h, tiles: streetTiles(false), level: 2 });
          let maxInteriorY = 0;
          for (const bat of [r.b.s, r.b.e, r.b.g, r.b.m]) {
            for (let i = 0; i < bat.pos.length; i += 3) {
              const x = bat.pos[i], y = bat.pos[i + 1], z = bat.pos[i + 2];
              if (x >= 4 + 0.09 && x <= 4 + w - 0.09 && z >= 6 - h + 0.09 && z <= 6 - h + Math.min(0.34, h * 0.42) - 0.04) {
                maxInteriorY = Math.max(maxInteriorY, y);
              }
            }
          }
          expect(maxInteriorY, `stripMall ${w}x${h} era=${era} seed=${seed} non-bare roof`).toBeGreaterThan(0.215);
        }
      }
    }
    // (b) flat townhouse units across tx=1..20 (classical rk >= 0.88 selects roofKind==='flat'): every bay has rooftop life
    const thTiles: Tile[][] = [];
    for (let y = 0; y < 8; y++) {
      const row: Tile[] = [];
      for (let x = 0; x < 24; x++) row.push({ x, y, structure: y === 6 ? 'road' : 'none', zone: 'none', level: 2, multiTileOrigin: null } as unknown as Tile);
      thTiles.push(row);
    }
    let checkedFlatTownhouseBays = 0;
    for (let tx = 1; tx <= 20; tx++) {
      const bays = 2; // 1x1 non-oldTown: uStart=-0.44, uEnd=0.44 -> 2 bays
      const hasFlat = [0, 1].some((i) => hash01(tx * 7 + i, 5, 208) >= 0.88);
      if (!hasFlat) continue;
      const r = build(MODULAR_BUILDERS.townhouse, { st: 'townhouse', tx, ty: 5, seed: 0, style: 'classical', era: 3, tiles: thTiles, level: 2 });
      expect(coplanarHits([r.b.s, r.b.e, r.b.g, r.b.m], COPLANAR_STRICT), `townhouse flat tx=${tx}`).toBe(0);
      for (let i = 0; i < bays; i++) {
        if (hash01(tx * 7 + i, 5, 208) < 0.88) continue;
        checkedFlatTownhouseBays++;
        const bu0 = -0.44 + i * 0.44 + (i === 0 ? 0 : 0.006);
        const bu1 = -0.44 + (i + 1) * 0.44 - (i === bays - 1 ? 0 : 0.006);
        const fl = 4 + (i % 2 === 0 && hash01(tx * 17, 5 * 31, 40 + i) > 0.6 ? 1 : 0);
        const topY = 0.008 + (fl + 0.15) * 0.105;
        const bayHeights = new Set<number>();
        for (const bat of [r.b.s, r.b.e, r.b.g, r.b.m]) {
          for (let k = 0; k < bat.pos.length; k += 3) {
            const x = bat.pos[k], y = bat.pos[k + 1], z = bat.pos[k + 2];
            if (x >= tx + 0.5 + bu0 + 0.03 && x <= tx + 0.5 + bu1 - 0.03 && z >= 5.15 && z <= 5.83 && y > topY + 0.003) {
              bayHeights.add(Math.round(y * 1000));
            }
          }
        }
        expect(bayHeights.size, `flat townhouse tx=${tx} bay=${i} non-bare roof`).toBeGreaterThanOrEqual(2);
      }
    }
    expect(checkedFlatTownhouseBays).toBeGreaterThan(0);
    // Direct narrow bay (bu1 - bu0 < 0.26) check exercising chimney vs HVAC fallback on bay i=1 when r(53) <= 0.45
    const narrowB = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
    let pickedTx = 0;
    for (let tx = 1; tx <= 50; tx++) {
      if (hash01(tx * 7 + 1, 5, 208) >= 0.88 && hash01(tx + 17, 5 + 31, 53) <= 0.45) {
        pickedTx = tx;
        break;
      }
    }
    expect(pickedTx).toBeGreaterThan(0);
    const narrowFrame = new Frame(narrowB, pickedTx + 0.5, 5.5, 0, 0);
    const none4 = [false, false, false, false];
    MODULAR_BUILDERS.townhouse({
      t: thTiles[5][Math.min(23, pickedTx)], st: 'townhouse', tx: pickedTx, ty: 5, w: 1, h: 1, y0: 0, f: narrowFrame,
      hu: 0.29, hv: 0.5, style: 'classical', theme: 'auto_era', level: 2, density: 2, era: 3,
      r: (salt) => hash01(pickedTx + 17, 5 + 31, salt), tiles: thTiles, state: undefined as never,
      waterSides: none4, waterWorld: none4, railSides: none4, railWorld: none4,
      lit: 0.75, abandoned: false, damaged: false, scorched: false, civCol: rgb('#3b82f6'), season: 'Summer', district: 'mixed',
    });
    expect(coplanarHits([narrowB.s, narrowB.e, narrowB.g, narrowB.m], COPLANAR_STRICT)).toBe(0);
    const narrowBay1Heights = new Set<number>();
    const narrowTopY = 0.008 + 4.15 * 0.105;
    for (let k = 0; k < narrowB.s.pos.length; k += 3) {
      const x = narrowB.s.pos[k], y = narrowB.s.pos[k + 1], z = narrowB.s.pos[k + 2];
      if (x >= pickedTx + 0.5 + 0.01 && x <= pickedTx + 0.5 + 0.23 && z >= 5.15 && z <= 5.83 && y > narrowTopY + 0.003) {
        narrowBay1Heights.add(Math.round(y * 1000));
      }
    }
    expect(narrowBay1Heights.size, 'narrow flat townhouse bay (bu1-bu0<0.26, r(53)<=0.45) emits HVAC fallback').toBeGreaterThanOrEqual(2);

    // (c) buildGlassOffice twin-interlocking lower back blocks have rooftop clutter
    let checkedTwinGlass = 0;
    for (let seed = 0; seed < 30; seed++) {
      const arch = hash01(5 + seed * 17, 5 + seed * 31, 415);
      if (arch >= 0.4 && arch < 0.72) {
        checkedTwinGlass++;
        const r = build(buildGlassOffice, { st: 'office_tower', seed, style: 'glass', era: 5, tiles: streetTiles(false), level: 3, density: 3 });
        expect(coplanarHits([r.b.s, r.b.e, r.b.g, r.b.m], COPLANAR_STRICT), `glassOffice seed=${seed}`).toBe(0);
        const ysL = new Set<number>(), ysR = new Set<number>();
        for (const bat of [r.b.s, r.b.e, r.b.g, r.b.m]) {
          for (let i = 0; i < bat.pos.length; i += 3) {
            const x = bat.pos[i], y = bat.pos[i + 1], z = bat.pos[i + 2];
            if (z >= 5.15 && z <= 5.42 && y > 0.3) {
              if (x >= 5.15 && x <= 5.46) ysL.add(Math.round(y * 1000));
              if (x >= 5.58 && x <= 5.85) ysR.add(Math.round(y * 1000));
            }
          }
        }
        expect(ysL.size, `glassOffice back-left roof clutter seed=${seed}`).toBeGreaterThanOrEqual(2);
        expect(ysR.size, `glassOffice back-right roof clutter seed=${seed}`).toBeGreaterThanOrEqual(2);
      }
    }
    expect(checkedTwinGlass).toBeGreaterThan(0);

    // (d) narrow steppedPergolaCrown (office_tower era=3 classical 1x1 seed=2) falls back to roofClutter
    const narrowPerg = build(BUILDING_BUILDERS.office_tower, { st: 'office_tower', seed: 2, style: 'classical', era: 3, tiles: streetTiles(false), level: 3, density: 3 });
    expect(coplanarHits([narrowPerg.b.s, narrowPerg.b.e, narrowPerg.b.g, narrowPerg.b.m], COPLANAR_STRICT)).toBe(0);
    let pergMaxY = 0;
    for (const bat of [narrowPerg.b.s, narrowPerg.b.e, narrowPerg.b.g, narrowPerg.b.m]) {
      for (let i = 0; i < bat.pos.length; i += 3) pergMaxY = Math.max(pergMaxY, bat.pos[i + 1]);
    }
    const crownHeights = new Set<number>();
    for (const bat of [narrowPerg.b.s, narrowPerg.b.e, narrowPerg.b.g, narrowPerg.b.m]) {
      for (let i = 0; i < bat.pos.length; i += 3) {
        if (bat.pos[i + 1] > pergMaxY - 0.035) crownHeights.add(Math.round(bat.pos[i + 1] * 1000));
      }
    }
    expect(crownHeights.size, 'narrow steppedPergolaCrown emits clutter above slab').toBeGreaterThanOrEqual(3);

    // 3. cullBuriedClutter still removes podium clutter completely enclosed by an upper block
    const cb = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
    const cf = new Frame(cb, 5.5, 5.5, 0, 0);
    const pTop = windowedBlock(cf, -0.4, -0.4, 0.4, 0.4, 0.008, 2, { wall: rgb('#cbbfa8'), trim: rgb('#d9cdb2'), roof: rgb('#6f6a64'), era: 4, use: 'office' }, 11);
    const vertsBeforeTower = countVerts([cb.s, cb.e, cb.g, cb.m]);
    const cbNoClutter = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
    const cfNo = new Frame(cbNoClutter, 5.5, 5.5, 0, 0);
    const pTopNo = windowedBlock(cfNo, -0.4, -0.4, 0.4, 0.4, 0.008, 2, { wall: rgb('#cbbfa8'), trim: rgb('#d9cdb2'), roof: rgb('#6f6a64'), clutter: false }, 11);
    expect(vertsBeforeTower).toBeGreaterThan(countVerts([cbNoClutter.s, cbNoClutter.e, cbNoClutter.g, cbNoClutter.m]));
    windowedBlock(cf, -0.42, -0.42, 0.42, 0.42, pTop, 3, { wall: rgb('#cbbfa8'), trim: rgb('#d9cdb2'), roof: rgb('#6f6a64'), clutter: false }, 12);
    windowedBlock(cfNo, -0.42, -0.42, 0.42, 0.42, pTopNo, 3, { wall: rgb('#cbbfa8'), trim: rgb('#d9cdb2'), roof: rgb('#6f6a64'), clutter: false }, 12);
    expect(countVerts([cb.s, cb.e, cb.g, cb.m])).toBe(countVerts([cbNoClutter.s, cbNoClutter.e, cbNoClutter.g, cbNoClutter.m]));

    // 4. lodFar retains commercial billboard e >= 0.9 when powered and 0 when dark/boarded
    let sawCommercialFarSign = false;
    for (let seed = 0; seed < 16; seed++) {
      const lb = { s: mkLod(), e: mkLod(), g: mkLod(), m: mkLod() };
      const lf = new Frame(lb, 5.5, 5.5, 0, 0);
      roofClutter(lf, -0.4, -0.4, 0.4, 0.4, 0.3, seed, { era: 4, style: 'brick', use: 'commercial', floors: 3, lit: 0.75, boarded: false });
      let farE = 0;
      for (const e of lb.e.lodFar!.emis) farE = Math.max(farE, e);
      if (farE >= 0.9) sawCommercialFarSign = true;

      const db = { s: mkLod(), e: mkLod(), g: mkLod(), m: mkLod() };
      roofClutter(new Frame(db, 5.5, 5.5, 0, 0), -0.4, -0.4, 0.4, 0.4, 0.3, seed, { era: 4, style: 'brick', use: 'commercial', floors: 3, lit: 0, boarded: false });
      expect(maxEmis({ b: { s: db.s.lodFar!, e: db.e.lodFar!, g: db.g.lodFar!, m: db.m.lodFar! } })).toBe(0);
    }
    expect(sawCommercialFarSign, 'powered commercial roofClutter retains billboard e >= 0.9 in lodFar').toBe(true);
  }, 60_000);

  it('M2 street-level props (surfaceRoads.ts): lane-clear, grounded, bounds-clean, COPLANAR_STRICT, zero new emissives', () => {
    const world = new WorldState();
    const mesh = new TerrainMeshCache();
    const styles: RoadStyle[] = ['street', 'one_way', 'bus_tram', 'avenue_4lane', 'cobble'];
    const baseY = ELEV_UNIT;

    const setupFlatWorld = (): void => {
      for (const row of world.tiles) for (const t of row) resetTile(t);
    };

    const emitStrip = (style: RoadStyle, ns: boolean, tramMask: number, withLod: boolean) => {
      setupFlatWorld();
      for (let i = 34; i < 46; i++) {
        const tx = ns ? 40 : i;
        const ty = ns ? i : 40;
        const t = world.tiles[ty][tx];
        t.structure = 'road';
        t.roadStyle = style;
        t.level = 2;
        t.tramRouteMask = tramMask;
      }
      world.markAllRenderDirty();
      mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
      const batches = withLod ? makeLodBatches() : makeBatches();
      const ctx = { state: world, tiles: world.tiles, mesh, x0: 32, y0: 32, x1: 48, y1: 48, season: 'Summer' as const, batches };
      for (let i = 36; i < 44; i++) {
        const tx = ns ? 40 : i;
        const ty = ns ? i : 40;
        emitSurfaceRoadTile(ctx, tx, ty, world.tiles[ty][tx]);
      }
      return batches;
    };

    for (const style of styles) {
      const tramMasks = style === 'bus_tram' ? [0, 10] : [0];
      for (const tramMask of tramMasks) {
        for (const ns of [true, false]) {
          const lodB = emitStrip(style, ns, tramMask, true);
          const nearTris = (lodB.solid.lodNear!.pos.length + lodB.metal.lodNear!.pos.length) / 9;
          if (style !== 'street') {
            expect(nearTris, `${style} tram=${tramMask} ns=${ns} emits nearOnly sidewalk props`).toBeGreaterThan(0);
          }
          // M4 emissive boundary: nearOnly must not contain any emissive vertices
          expect(lodB.emissive.lodNear!.pos.length, `${style} zero new nearOnly emissives`).toBe(0);

          const plainB = emitStrip(style, ns, tramMask, false);
          const spec = roadWidthSpec(style, 2);
          const allPlain = [plainB.solid, plainB.emissive, plainB.glass, plainB.metal, plainB.ground];
          expect(coplanarHits(allPlain, COPLANAR_STRICT), `${style} tram=${tramMask} ns=${ns} coplanar strict`).toBe(0);

          // Check bounds, groundedness & vehicle-lane clearance on solid + metal props
          for (const bat of [lodB.solid.lodNear!, lodB.metal.lodNear!]) {
            for (let i = 0; i < bat.pos.length; i += 3) {
              const x = bat.pos[i], y = bat.pos[i + 1], z = bat.pos[i + 2];
              expect(y, `${style} prop grounded`).toBeGreaterThanOrEqual(baseY - 0.025);
              const lx = x - Math.floor(x), lz = z - Math.floor(z);
              const lat = ns ? lx : lz;
              const inLane = lat > 0.5 - spec.kRoad + 0.005 && lat < 0.5 + spec.kRoad - 0.005;
              const inMedian = style === 'avenue_4lane' && Math.abs(lat - 0.5) <= spec.medianHalfW + 0.015;
              if (y >= baseY + 0.004 && y <= baseY + 0.18 && inLane && !inMedian) {
                throw new Error(`${style} ns=${ns} prop vertex intrudes vehicle lane at (${x.toFixed(3)}, ${y.toFixed(3)}, ${z.toFixed(3)})`);
              }
            }
          }
        }
      }
    }

    // Pedestrian street plaza props + street intersection corner props (asserted independently)
    setupFlatWorld();
    for (let x = 36; x <= 44; x++) {
      world.tiles[40][x].structure = 'pedestrian_street';
      world.tiles[42][x].structure = 'road';
      world.tiles[42][x].roadStyle = 'street';
    }
    for (let y = 38; y <= 44; y++) {
      world.tiles[y][40].structure = 'road';
      world.tiles[y][40].roadStyle = 'street';
    }
    world.markAllRenderDirty();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const pedLod = makeLodBatches();
    const pedCtx = { state: world, tiles: world.tiles, mesh, x0: 32, y0: 32, x1: 48, y1: 48, season: 'Summer' as const, batches: pedLod };
    for (let x = 37; x <= 42; x++) emitPedestrianStreetTile(pedCtx, x, 40, world.tiles[40][x]);
    expect(pedLod.solid.lodNear!.pos.length + pedLod.metal.lodNear!.pos.length, 'pedestrian_street nearOnly props').toBeGreaterThan(0);
    expect(pedLod.emissive.lodNear!.pos.length).toBe(0);

    const intLod = makeLodBatches();
    const intCtx = { state: world, tiles: world.tiles, mesh, x0: 32, y0: 32, x1: 48, y1: 48, season: 'Summer' as const, batches: intLod };
    emitSurfaceRoadTile(intCtx, 40, 42, world.tiles[42][40]);
    expect(intLod.solid.lodNear!.pos.length + intLod.metal.lodNear!.pos.length, 'street intersection (40,42) nearOnly props').toBeGreaterThan(0);
    expect(intLod.emissive.lodNear!.pos.length).toBe(0);

    const pedPlain = makeBatches();
    const pedPlainCtx = { ...pedCtx, batches: pedPlain };
    for (let x = 37; x <= 42; x++) emitPedestrianStreetTile(pedPlainCtx, x, 40, world.tiles[40][x]);
    emitSurfaceRoadTile(pedPlainCtx, 40, 42, world.tiles[42][40]);
    expect(coplanarHits([pedPlain.solid, pedPlain.emissive, pedPlain.glass, pedPlain.metal, pedPlain.ground], COPLANAR_STRICT)).toBe(0);
  }, 60_000);

  it('M2 frontage life & corner articulation stay COPLANAR_STRICT, in bounds, and dark-lot safe', () => {
    const cornerTiles = streetTiles(true);
    for (const [name, fn, st, strict] of [
      ['parisian', buildParisianBlock, 'apartment', true],
      ['mixedUse', buildMixedUse, 'emporium', true],
      ['chicagoOffice', buildChicagoOffice, 'office_tower', false],
      ['artDecoOffice', buildArtDecoOffice, 'office_tower', false],
      ['brutalistOffice', buildBrutalistOffice, 'office_tower', false],
      ['streamlineOffice', buildStreamlineOffice, 'office_tower', true],
      ['finOffice', buildFinOffice, 'office_tower', true],
      ['midRiseOffice', buildMidRiseOffice, 'office_tower', true],
      ['shopRow', buildShopRow, 'market', true],
      ['townhouse', MODULAR_BUILDERS.townhouse, 'townhouse', true],
      ['emporium', MODULAR_BUILDERS.emporium, 'emporium', true],
      ['bank', MODULAR_BUILDERS.bank, 'bank', true],
      ['market', MODULAR_BUILDERS.market, 'market', true],
    ] as const) {
      for (const seed of [0, 1, 2, 3]) {
        const r = build(fn, { st, seed, style: 'brick', era: 4, tiles: cornerTiles, level: 3, density: 3 });
        check(`M2 frontage ${name} seed=${seed}`, r, true, strict);
        for (const bat of [r.b.s, r.b.e, r.b.g, r.b.m]) {
          for (let i = 0; i < bat.pos.length; i += 3) {
            expect(bat.pos[i]).toBeGreaterThanOrEqual(5 - 0.02);
            expect(bat.pos[i]).toBeLessThanOrEqual(6 + 0.02);
            expect(bat.pos[i + 2]).toBeGreaterThanOrEqual(5 - 0.02);
            expect(bat.pos[i + 2]).toBeLessThanOrEqual(6 + 0.02);
            expect(bat.pos[i + 1]).toBeGreaterThanOrEqual(-0.005);
          }
        }
        expect(maxEmis(build(fn, { st, seed, style: 'brick', era: 4, tiles: cornerTiles, level: 3, lit: 0 }))).toBe(0);
        expect(maxEmis(build(fn, { st, seed, style: 'brick', era: 4, tiles: cornerTiles, level: 3, abandoned: true, lit: 0.75 }))).toBe(0);
        expect(maxEmis(build(fn, { st, seed, style: 'brick', era: 4, tiles: cornerTiles, level: 3, damaged: true, lit: 0.2 }))).toBe(0);
      }
    }
  });
});
