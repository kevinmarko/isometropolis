/**
 * AD5 round 7 commercial variety (render3d/buildings/shopVariants.ts): every market / bank / tavern / emporium
 * variant builds finite, non-degenerate geometry inside its lot with no coplanar z-fighting, stays dark on unlit and
 * derelict lots, keeps a lit sign or lamp (e >= 0.9) on powered ones, stays within 1.6x the base builder's vertex
 * count, and the picker spreads each era over several designs while keeping the base on 30–45% of lots.
 * Lots are built directly on a small hand-made tile grid (same harness as buildingVariety.test.ts).
 */
import { describe, expect, it } from 'vitest';
import type { StructureType, Tile } from '../types.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { Frame, Lot, Style, frontRot, hash01, localSides } from '../render3d/buildings/kit.ts';
import { MODULAR_BUILDERS } from '../render3d/buildings/modular.ts';
import { buildCornerCafe, buildShopRow, buildStripMall } from '../render3d/buildings/archetypes.ts';
import type { VisualDistrict } from '../render3d/buildings/districtStyle.ts';
import {
  COMMERCE_BASE_SHARE,
  buildBarterRing,
  buildBrewpub,
  buildCanopyMarket,
  buildCantina,
  buildCaravanserai,
  buildCoachingInn,
  buildCrystalVault,
  buildFloatingBazaar,
  buildFoodTruckLot,
  buildMacellum,
  buildMarketCross,
  buildMeadHall,
  buildMoneyChanger,
  buildNeoBank,
  buildPub,
  buildRoundAlehouse,
  buildStoa,
  buildStrongTower,
  buildTabernaeRow,
  buildThermopolium,
  buildTradingPost,
  buildTreasury,
  pickShopVariant,
} from '../render3d/buildings/shopVariants.ts';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { isSmokeEmis } from '../render3d/smoke.ts';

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

interface BuildOpts {
  st?: StructureType;
  tiles?: Tile[][];
  tx?: number;
  ty?: number;
  seed: number;
  style?: Style;
  era?: number;
  lit?: number;
  abandoned?: boolean;
  damaged?: boolean;
  district?: VisualDistrict;
  level?: number;
  w?: number;
  h?: number;
}

function mkLot(o: BuildOpts, b: Built['b']): Lot {
  const tiles = o.tiles ?? mkTiles();
  const tx = o.tx ?? 5, ty = o.ty ?? 5, w = o.w ?? 1, h = o.h ?? 1;
  const rot = frontRot(tiles, tx, ty, w, h);
  const f = new Frame(b, tx + w / 2, ty + h / 2, 0, rot);
  const none = [false, false, false, false];
  return {
    t: tiles[ty][tx],
    st: o.st ?? 'market',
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
    density: 2,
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
}

function build(fn: (lot: Lot) => void, o: BuildOpts): Built {
  const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
  fn(mkLot(o, b));
  return { b };
}

/** Street along the front (world +Z row 6) and, for corners, down the +X side (column 6). */
function streetTiles(corner: boolean): Tile[][] {
  const t = mkTiles();
  for (let x = 0; x < N; x++) t[6][x].structure = 'road';
  if (corner) for (let y = 0; y < N; y++) t[y][6].structure = 'road';
  return t;
}

/* ---------------- coplanar overlap probe (same algorithm as T5-01 / buildingVariety) ---------------- */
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
// strict threshold (2e-5), as the AD5 archetypes use
const COPLANAR_STRICT = 2e-5;
function coplanarHits(bats: GeoBatch[], minArea = COPLANAR_STRICT): number {
  interface T { n: number[]; d: number; v: number[]; c: number[]; bb: number[] }
  const buckets = new Map<string, T[]>();
  for (const bat of bats) {
    for (let i = 0; i < bat.pos.length; i += 9) {
      if (isSmokeEmis(bat.emis[i / 3])) continue; // animated smoke puffs never z-fight
      const v = Array.from(bat.pos.subarray(i, i + 9)), n = Array.from(bat.nor.subarray(i, i + 3));
      const d = n[0] * v[0] + n[1] * v[1] + n[2] * v[2];
      const rec: T = { n, d, v, c: Array.from(bat.col.subarray(i, i + 3)), bb: [Math.min(v[0], v[3], v[6]), Math.max(v[0], v[3], v[6]), Math.min(v[1], v[4], v[7]), Math.max(v[1], v[4], v[7]), Math.min(v[2], v[5], v[8]), Math.max(v[2], v[5], v[8])] };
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

function verts(r: Built): number {
  return r.b.s.vertexCount + r.b.e.vertexCount + r.b.g.vertexCount + r.b.m.vertexCount;
}

function check(label: string, r: Built, o: BuildOpts): void {
  const bats = [r.b.s, r.b.e, r.b.g, r.b.m];
  const tx = o.tx ?? 5, ty = o.ty ?? 5, w = o.w ?? 1, h = o.h ?? 1;
  // plain loops with one expect per property: an expect per vertex makes the sweep ~20x slower
  let finite = true, minTri = Infinity;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y0 = Infinity;
  for (const bat of bats) {
    const p = bat.pos;
    for (const x of p) if (!Number.isFinite(x)) finite = false;
    for (let i = 0; i < p.length; i += 9) {
      const ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2];
      const bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2];
      minTri = Math.min(minTri, Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx));
    }
    for (let i = 0; i < p.length; i += 3) {
      x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]);
      y0 = Math.min(y0, p[i + 1]);
      z0 = Math.min(z0, p[i + 2]); z1 = Math.max(z1, p[i + 2]);
    }
  }
  expect(finite, `${label}: finite`).toBe(true);
  expect(minTri, `${label}: degenerate triangle`).toBeGreaterThan(1e-8);
  // inside the lot (+-0.02, same tolerance as the other variant tests) and never below ground
  expect(x0, `${label}: minX`).toBeGreaterThanOrEqual(tx - 0.02);
  expect(x1, `${label}: maxX`).toBeLessThanOrEqual(tx + w + 0.02);
  expect(z0, `${label}: minZ`).toBeGreaterThanOrEqual(ty - 0.02);
  expect(z1, `${label}: maxZ`).toBeLessThanOrEqual(ty + h + 0.02);
  expect(y0, `${label}: minY`).toBeGreaterThanOrEqual(-0.005);
  expect(verts(r) / 3, `${label}: geometry`).toBeGreaterThan(20);
  expect(coplanarHits(bats), `${label}: coplanar z-fighting`).toBe(0);
}

function maxEmis(r: Built): number {
  let m = 0;
  for (const bat of [r.b.s, r.b.e, r.b.g, r.b.m]) for (const e of bat.emis) m = Math.max(m, e);
  return m;
}

type Commerce = 'market' | 'bank' | 'tavern' | 'emporium';
/** name, builder, type, eras the picker uses it in */
const VARIANTS: [string, (lot: Lot) => void, Commerce, number[]][] = [
  ['barterRing', buildBarterRing, 'market', [1]],
  ['tradingPost', buildTradingPost, 'market', [1]],
  ['stoa', buildStoa, 'market', [2, 3]],
  ['macellum', buildMacellum, 'market', [2]],
  ['marketCross', buildMarketCross, 'market', [3, 4, 5]],
  ['canopyMarket', buildCanopyMarket, 'market', [4]],
  ['foodTruckLot', buildFoodTruckLot, 'market', [4, 5]],
  ['floatingBazaar', buildFloatingBazaar, 'market', [5]],
  ['treasury', buildTreasury, 'bank', [1, 2]],
  ['strongTower', buildStrongTower, 'bank', [1, 2, 3]],
  ['moneyChanger', buildMoneyChanger, 'bank', [2, 3]],
  ['neoBank', buildNeoBank, 'bank', [4, 5]],
  ['crystalVault', buildCrystalVault, 'bank', [5]],
  ['meadHall', buildMeadHall, 'tavern', [1, 2]],
  ['roundAlehouse', buildRoundAlehouse, 'tavern', [1]],
  ['thermopolium', buildThermopolium, 'tavern', [2]],
  ['coachingInn', buildCoachingInn, 'tavern', [2, 3, 4, 5]],
  ['pub', buildPub, 'tavern', [3, 4, 5]],
  ['brewpub', buildBrewpub, 'tavern', [4, 5]],
  ['cantina', buildCantina, 'tavern', [5]],
  ['caravanserai', buildCaravanserai, 'emporium', [1, 2]],
  ['tabernaeRow', buildTabernaeRow, 'emporium', [2]],
];

const ERA_STYLES: Record<number, Style[]> = { 1: ['medieval'], 2: ['medieval', 'classical'], 3: ['classical', 'brick'], 4: ['brick', 'glass'], 5: ['glass', 'brick'] };
/** w, h, corner, tx, ty (front on the street row 6). */
const SIZES: [number, number, boolean, number, number][] = [
  [1, 1, false, 4, 5],
  [1, 1, true, 5, 5],
  [2, 1, false, 3, 5],
  [2, 2, true, 4, 4],
];

/** Base modular.ts builder's mean vertex count for a type / era / footprint (same lots as the variants). */
const baseCache = new Map<string, number>();
function baseVerts(st: Commerce, era: number, w: number, h: number, tx: number, ty: number, corner: boolean): number {
  const key = `${st}|${era}|${w}x${h}|${corner}`;
  const hit = baseCache.get(key);
  if (hit !== undefined) return hit;
  let sum = 0, n = 0;
  for (const style of ERA_STYLES[era]) {
    for (let seed = 0; seed < 9; seed++) {
      sum += verts(build(MODULAR_BUILDERS[st], { st, seed, style, era, w, h, tx, ty, tiles: streetTiles(corner), level: 1 + (seed % 3) }));
      n++;
    }
  }
  baseCache.set(key, sum / n);
  return sum / n;
}

describe('AD5 commercial variety', () => {
  it('every variant: finite, in bounds, z-fight free and within 1.6x the base vertex count', async () => {
    const report: string[] = [];
    for (const [name, fn, st, eras] of VARIANTS) {
      let worst = 0;
      for (const era of eras) {
        await yieldToEventLoop(); // one event-loop turn per variant era: see support/eventLoop.ts
        for (const [w, h, corner, tx, ty] of SIZES) {
          const cap = 1.6 * baseVerts(st, era, w, h, tx, ty, corner);
          for (let seed = 0; seed < 4; seed++) {
            const district: VisualDistrict = seed % 3 === 0 ? 'oldtown' : seed % 3 === 1 ? 'mixed' : 'financial';
            const style = ERA_STYLES[era][seed % ERA_STYLES[era].length];
            const o: BuildOpts = { st, seed, era, style, w, h, tx, ty, tiles: streetTiles(corner), district, level: 1 + (seed % 3) };
            const r = build(fn, o);
            const label = `${name} era=${era} ${w}x${h} corner=${corner} seed=${seed}`;
            check(label, r, o);
            const v = verts(r);
            expect(v, `${label}: vertex cap ${Math.round(cap)}`).toBeLessThanOrEqual(cap);
            worst = Math.max(worst, v / cap * 1.6);
          }
        }
      }
      report.push(`${name.padEnd(15)} worst ${worst.toFixed(2)}x base`);
    }
    if (CPDBG) console.log(report.join('\n'));
  }, 60_000);

  it('dark lots: nothing emissive when unlit or abandoned; powered lots keep a light at e >= 0.9', () => {
    for (const [name, fn, st, eras] of VARIANTS) {
      for (const era of eras) {
        let best = 0;
        for (let seed = 0; seed < 3; seed++) {
          for (const [w, h, corner, tx, ty] of [SIZES[0], SIZES[3]]) {
            const o: BuildOpts = { st, seed, era, w, h, tx, ty, tiles: streetTiles(corner), level: 1 + seed };
            expect(maxEmis(build(fn, { ...o, lit: 0 })), `${name} era=${era} seed=${seed} lit=0`).toBe(0);
            expect(maxEmis(build(fn, { ...o, abandoned: true })), `${name} era=${era} seed=${seed} abandoned`).toBe(0);
            best = Math.max(best, maxEmis(build(fn, { ...o, lit: 0.72 })));
          }
        }
        expect(best, `${name} era=${era}: lit sign / lamp e`).toBeGreaterThanOrEqual(0.9);
      }
    }
  });

  it('picker: deterministic, keeps the base on 30-45% of lots, several designs per era, respects districts', () => {
    const tiles = streetTiles(false);
    const districts: VisualDistrict[] = ['mixed', 'port', 'oldtown', 'financial'];
    const min: Record<Commerce, number[]> = {
      // distinct designs per era including the base (index = era - 1)
      market: [3, 3, 2, 3, 3],
      // banks: round 7's palazzo / jewel-box / drive-up banks (commerceVariants.ts) are picked before this file's
      bank: [3, 4, 3, 2, 3],
      tavern: [3, 4, 3, 4, 4],
      emporium: [2, 3, 1, 1, 1],
    };
    const HISTORIC = new Set<unknown>([buildCanopyMarket, buildFoodTruckLot, buildFloatingBazaar, buildCrystalVault, buildBrewpub, buildCantina]);
    const RUSTIC = new Set<unknown>([buildBarterRing, buildStrongTower, buildMoneyChanger, buildRoundAlehouse, buildFoodTruckLot]);
    for (const st of ['market', 'bank', 'tavern', 'emporium'] as Commerce[]) {
      for (let era = 1; era <= 5; era++) {
        const seen = new Set<unknown>();
        let base = 0, n = 0;
        for (const d of districts) {
          for (let seed = 0; seed < 150; seed++) {
            const style = ERA_STYLES[era][seed % ERA_STYLES[era].length];
            const lot = mkLot({ st, seed, era, style, tiles, district: d, tx: 1 + (seed % 9), ty: 5 }, { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() });
            const v = pickShopVariant(st, lot, d);
            expect(pickShopVariant(st, lot, d), `${st} era=${era} deterministic`).toBe(v);
            seen.add(v);
            n++;
            if (v === null) base++;
            if (d === 'oldtown') expect(HISTORIC.has(v), `${st} era=${era}: modern design in the old town`).toBe(false);
            if (d === 'financial') expect(RUSTIC.has(v), `${st} era=${era}: rustic design in the financial core`).toBe(false);
          }
        }
        expect(seen.size, `${st} era=${era}: distinct designs`).toBeGreaterThanOrEqual(min[st][era - 1]);
        if (st !== 'emporium' || era <= 2) {
          expect(base / n, `${st} era=${era}: base share`).toBeGreaterThanOrEqual(0.3);
          // era-3 banks in the financial core keep the base here: round 7 gives them the palazzo bank first
          expect(base / n, `${st} era=${era}: base share`).toBeLessThanOrEqual(st === 'bank' && era === 3 ? 0.6 : 0.45);
        } else expect(base, `${st} era=${era}: emporium era 3+ untouched`).toBe(n);
      }
    }
    expect(COMMERCE_BASE_SHARE).toBeGreaterThanOrEqual(0.3);
    // other types are never touched
    const lot = mkLot({ seed: 1, era: 3, tiles }, { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() });
    expect(pickShopVariant('office_tower', lot, 'mixed')).toBe(null);
    expect(pickShopVariant('house', lot, 'mixed')).toBe(null);
  });

  it('M1 base commercial builders (market, bank, tavern, emporium) vary era 3-5 roofs cleanly under COPLANAR_STRICT and lodFar', async () => {
    const mkLod = (): GeoBatch => {
      const b = new GeoBatch();
      b.lodNear = new GeoBatch();
      b.lodFar = new GeoBatch();
      return b;
    };
    const maxYOf = (bats: GeoBatch[]): number => {
      let y = 0;
      for (const b of bats) for (let i = 1; i < b.pos.length; i += 3) y = Math.max(y, b.pos[i]);
      return y;
    };
    for (const st of ['market', 'bank', 'tavern', 'emporium'] as Commerce[]) {
      const sigs = new Set<string>();
      for (const era of [3, 4, 5]) {
        await yieldToEventLoop();
        for (const style of ERA_STYLES[era]) {
          for (const [w, h, corner, tx, ty] of SIZES) {
            for (let seed = 0; seed < 4; seed++) {
              const o: BuildOpts = { st, seed, era, style, w, h, tx, ty, tiles: streetTiles(corner), level: 1 + (seed % 3) };
              const r = build(MODULAR_BUILDERS[st], o);
              check(`M1 ${st} era=${era} ${style} ${w}x${h} seed=${seed}`, r, o);
              expect(maxEmis(build(MODULAR_BUILDERS[st], { ...o, lit: 0 })), `M1 ${st} dark`).toBe(0);
              expect(maxEmis(build(MODULAR_BUILDERS[st], { ...o, abandoned: true, lit: 0.75 })), `M1 ${st} abandoned`).toBe(0);
              expect(maxEmis(build(MODULAR_BUILDERS[st], { ...o, damaged: true, lit: 0.2 })), `M1 ${st} damaged`).toBe(0);
              if (w === 1 && h === 1 && (seed < 2 || (st === 'bank' && style === 'classical'))) {
                const lb = { s: mkLod(), e: mkLod(), g: mkLod(), m: mkLod() };
                MODULAR_BUILDERS[st](mkLot({ ...o, lit: 0.75 }, lb));
                const nearMaxY = maxYOf([lb.s, lb.e, lb.g, lb.m, lb.s.lodNear!, lb.e.lodNear!, lb.g.lodNear!, lb.m.lodNear!]);
                const farBats = [lb.s, lb.e, lb.g, lb.m, lb.s.lodFar!, lb.e.lodFar!, lb.g.lodFar!, lb.m.lodFar!];
                const farMaxY = maxYOf(farBats);
                expect(farMaxY, `M1 ${st} era=${era} ${style} lodFar crown`).toBeGreaterThanOrEqual(nearMaxY - 0.1);
                if (st === 'bank' && style === 'classical') {
                  let farEmis = 0;
                  for (const bat of farBats) for (const e of bat.emis) farEmis = Math.max(farEmis, e);
                  expect(farEmis, `M1 bank classical era=${era} seed=${seed} lodFar maxEmis`).toBeGreaterThanOrEqual(0.9);
                }
                if (seed < 2) sigs.add(`${Math.round(nearMaxY * 50)}:${Math.round(verts(r) / 60)}`);
              }
            }
          }
        }
      }
      expect(sigs.size, `M1 base ${st}: distinct era 3-5 roof silhouettes`).toBeGreaterThanOrEqual(3);
    }
  }, 60_000);

  it('M2 commercial flat-roof billboards/terraces & frontage life emit e >= 0.9 in lodFar when powered and 0 when dark', () => {
    const mkLod = (): GeoBatch => {
      const b = new GeoBatch();
      b.lodNear = new GeoBatch();
      b.lodFar = new GeoBatch();
      return b;
    };
    const commercialFlat: Array<[string, (lot: Lot) => void, Commerce, boolean]> = [
      ['shopRow', buildShopRow, 'market', true],
      ['cornerCafe', buildCornerCafe, 'market', true],
      ['stripMall', buildStripMall, 'emporium', false],
      ['emporium', MODULAR_BUILDERS.emporium, 'emporium', true],
    ];
    for (const [name, fn, st, strict] of commercialFlat) {
      let sawFarLit = false;
      for (let seed = 0; seed < 8; seed++) {
        const o: BuildOpts = { st, seed, era: 4, style: 'brick', w: 1, h: 1, tx: 4, ty: 5, tiles: streetTiles(seed % 2 === 1), level: 2, lit: 0.75 };
        const r = build(fn, o);
        if (strict) check(`M2 commercial ${name} seed=${seed}`, r, o);
        else expect(coplanarHits([r.b.s, r.b.e, r.b.g, r.b.m], 1e-3), `M2 commercial ${name} seed=${seed} loose`).toBe(0);
        expect(maxEmis(build(fn, { ...o, lit: 0 })), `M2 ${name} dark`).toBe(0);
        expect(maxEmis(build(fn, { ...o, abandoned: true, lit: 0.75 })), `M2 ${name} abandoned`).toBe(0);
        expect(maxEmis(build(fn, { ...o, damaged: true, lit: 0.2 })), `M2 ${name} damaged`).toBe(0);

        const lb = { s: mkLod(), e: mkLod(), g: mkLod(), m: mkLod() };
        fn(mkLot(o, lb));
        let farEmis = 0;
        for (const bat of [lb.s, lb.e, lb.g, lb.m, lb.s.lodFar!, lb.e.lodFar!, lb.g.lodFar!, lb.m.lodFar!]) {
          for (const e of bat.emis) farEmis = Math.max(farEmis, e);
        }
        if (farEmis >= 0.9) sawFarLit = true;
      }
      expect(sawFarLit, `M2 ${name} powered commercial retains e >= 0.9 in lodFar`).toBe(true);
    }

    // All 4 base commercial builders across ALL eras (1..5) and ERA_STYLES retain e >= 0.9 in lodFar when powered
    for (const st of ['market', 'bank', 'tavern', 'emporium'] as Commerce[]) {
      for (let era = 1; era <= 5; era++) {
        for (const style of ERA_STYLES[era]) {
          for (const [w, h, corner, tx, ty] of SIZES) {
            for (let seed = 0; seed < 4; seed++) {
              const o: BuildOpts = { st, seed, era, style, w, h, tx, ty, tiles: streetTiles(corner), level: 1 + (seed % 3), lit: 0.75 };
              const lb = { s: mkLod(), e: mkLod(), g: mkLod(), m: mkLod() };
              MODULAR_BUILDERS[st](mkLot(o, lb));
              let farEmis = 0;
              for (const bat of [lb.s, lb.e, lb.g, lb.m, lb.s.lodFar!, lb.e.lodFar!, lb.g.lodFar!, lb.m.lodFar!]) {
                for (const e of bat.emis) farEmis = Math.max(farEmis, e);
              }
              expect(farEmis, `base ${st} era=${era} ${style} ${w}x${h} seed=${seed} lodFar maxEmis`).toBeGreaterThanOrEqual(0.9);
              for (const darkState of [
                { lit: 0, abandoned: false, damaged: false },
                { lit: 0.75, abandoned: true, damaged: false },
                { lit: 0.75, abandoned: false, damaged: true },
              ]) {
                expect(maxEmis(build(MODULAR_BUILDERS[st], { ...o, ...darkState })), `base ${st} era=${era} ${style} dark`).toBe(0);
              }
            }
          }
        }
      }
    }
  }, 60_000);
});
