/**
 * AD5 round 7 (render3d/buildings/homeVariants.ts): every residential variant builds finite, non-degenerate geometry
 * inside its lot with no coplanar z-fighting, is dark on unlit / abandoned lots, stays within 1.6x the base builder's
 * vertex count, and the picker spreads lots over several designs per era while keeping the base on 35-50% of them.
 * Lots are built directly on a small hand-made tile grid (no WorldState), as in buildingVariety.test.ts.
 */
import { isSmokeEmis } from '../render3d/smoke.ts';
import { describe, expect, it } from 'vitest';
import type { StructureType, Tile } from '../types.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { Frame, Lot, Style, frontRot, hash01, localSides } from '../render3d/buildings/kit.ts';
import { MODULAR_BUILDERS } from '../render3d/buildings/modular.ts';
import { HOME_VARIANTS, LotBuilder, buildStiltHouse, pickHomeVariant } from '../render3d/buildings/homeVariants.ts';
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

/** Street along the front (world +Z row) and, for corners, down the +X side. */
function streetTiles(corner: boolean): Tile[][] {
  const t = mkTiles();
  for (let x = 0; x < N; x++) t[6][x].structure = 'road';
  if (corner) for (let y = 0; y < N; y++) t[y][6].structure = 'road';
  return t;
}

interface Opts {
  st?: StructureType;
  tiles?: Tile[][];
  tx?: number;
  ty?: number;
  seed: number;
  style?: Style;
  era?: number;
  lit?: number;
  abandoned?: boolean;
  district?: VisualDistrict;
  level?: number;
  w?: number;
  h?: number;
  /** World sides (0=+Z, 1=+X, 2=-Z, 3=-X) facing water. */
  water?: boolean[];
}
type Bats = { s: GeoBatch; e: GeoBatch; g: GeoBatch; m: GeoBatch };

function mkLot(o: Opts, b: Bats): Lot {
  const tiles = o.tiles ?? streetTiles(false);
  const tx = o.tx ?? 4, ty = o.ty ?? 3, w = o.w ?? 1, h = o.h ?? 1;
  const rot = frontRot(tiles, tx, ty, w, h);
  const f = new Frame(b, tx + w / 2, ty + h / 2, 0, rot);
  const none = [false, false, false, false];
  const water = o.water ?? none;
  return {
    t: tiles[ty][tx],
    st: o.st ?? 'house',
    tx,
    ty,
    w,
    h,
    y0: 0,
    f,
    hu: f.odd ? h / 2 : w / 2,
    hv: f.odd ? w / 2 : h / 2,
    style: o.style ?? 'medieval',
    theme: 'auto_era',
    level: o.level ?? 2,
    density: o.level ?? 2,
    era: o.era ?? 1,
    r: (salt: number) => hash01(tx + o.seed * 17, ty + o.seed * 31, salt),
    tiles,
    state: undefined as never,
    waterSides: localSides(water, rot),
    waterWorld: water,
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
}

function build(fn: LotBuilder, o: Opts): Bats {
  const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
  fn(mkLot(o, b));
  return b;
}

const all = (b: Bats): GeoBatch[] => [b.s, b.e, b.g, b.m];
const verts = (b: Bats): number => all(b).reduce((n, bat) => n + bat.vertexCount, 0);
function maxEmis(b: Bats): number {
  let m = 0;
  for (const bat of all(b)) for (const e of bat.emis) if (!isSmokeEmis(e)) m = Math.max(m, e); // animated smoke tags (>= 16) are not light
  return m;
}

/* ---------------- coplanar overlap probe (same algorithm as T5-01 / buildingVariety.test.ts) ---------------- */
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
/** Strict threshold (2e-5), the one the AD5 archetypes are held to. */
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

function check(label: string, b: Bats, tx: number, ty: number, w: number, h: number, coplanar = true): void {
  // accumulate, then assert once (an expect() per vertex made this file take ~25 s)
  let tris = 0, finite = true, minX = Infinity, maxX = -Infinity, minY = Infinity, minZ = Infinity, maxZ = -Infinity, minArea = Infinity;
  for (const bat of all(b)) {
    tris += bat.pos.length / 9;
    for (let i = 0; i < bat.pos.length; i += 3) {
      const x = bat.pos[i], y = bat.pos[i + 1], z = bat.pos[i + 2];
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) finite = false;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    for (let i = 0; i < bat.pos.length; i += 9) {
      const ax = bat.pos[i + 3] - bat.pos[i], ay = bat.pos[i + 4] - bat.pos[i + 1], az = bat.pos[i + 5] - bat.pos[i + 2];
      const bx = bat.pos[i + 6] - bat.pos[i], by = bat.pos[i + 7] - bat.pos[i + 1], bz = bat.pos[i + 8] - bat.pos[i + 2];
      minArea = Math.min(minArea, Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx));
    }
  }
  expect(finite, `${label}: finite`).toBe(true);
  expect(minX, `${label}: minX`).toBeGreaterThanOrEqual(tx - 0.02);
  expect(maxX, `${label}: maxX`).toBeLessThanOrEqual(tx + w + 0.02);
  expect(minZ, `${label}: minZ`).toBeGreaterThanOrEqual(ty - 0.02);
  expect(maxZ, `${label}: maxZ`).toBeLessThanOrEqual(ty + h + 0.02);
  expect(minY, `${label}: minY`).toBeGreaterThanOrEqual(-0.005);
  expect(minArea, `${label}: degenerate triangle`).toBeGreaterThan(1e-8);
  expect(tris, `${label}: geometry`).toBeGreaterThan(20);
  if (coplanar) expect(coplanarHits(all(b)), `${label}: coplanar z-fighting`).toBe(0);
}

const STYLE: Record<number, Style> = { 1: 'medieval', 2: 'classical', 3: 'classical', 4: 'brick', 5: 'pantheon' };
const FOOTPRINTS: [number, number, boolean][] = [[1, 1, false], [1, 1, true], [2, 1, false], [1, 2, false], [2, 2, true]];
const SEEDS = 8;
const VERTEX_CAP = 1.6;

describe('AD5 round 7: residential variants', () => {
  it('every variant: finite, in bounds, z-fight free, dark when unlit / abandoned, lean (<= 1.6x the base builder)', async () => {
    const worst: string[] = [];
    for (const v of HOME_VARIANTS) {
      for (const era of v.eras) {
        for (const [w, h, corner] of FOOTPRINTS) {
          await yieldToEventLoop(); // one event-loop turn per footprint: see support/eventLoop.ts
          const tiles = streetTiles(corner);
          const base = (seed: number, st: StructureType): Opts => ({ st, seed, tiles, w, h, era, style: STYLE[era], level: 1 + (seed % 3), district: seed % 4 === 3 ? 'oldtown' : 'mixed' });
          // base builder cost on the same lots (the cheapest of the types this design serves)
          let cap = Infinity;
          for (const st of v.types) {
            let mx = 0;
            for (let seed = 0; seed < SEEDS; seed++) mx = Math.max(mx, verts(build(MODULAR_BUILDERS[st as keyof typeof MODULAR_BUILDERS], base(seed, st))));
            cap = Math.min(cap, mx * VERTEX_CAP);
          }
          let mine = 0;
          for (let seed = 0; seed < SEEDS; seed++) {
            const o = base(seed, v.types[seed % v.types.length]);
            const label = `${v.name} era=${era} ${w}x${h} corner=${corner} seed=${seed}`;
            const b = build(v.fn, o);
            check(label, b, o.tx ?? 4, o.ty ?? 3, w, h);
            mine = Math.max(mine, verts(b));
            expect(maxEmis(build(v.fn, { ...o, lit: 0 })), `${label}: dark`).toBe(0);
            expect(maxEmis(build(v.fn, { ...o, abandoned: true })), `${label}: abandoned`).toBe(0);
          }
          expect(mine, `${v.name} era=${era} ${w}x${h}: vertices vs ${VERTEX_CAP}x base`).toBeLessThanOrEqual(cap);
          if (w === 1 && h === 1 && !corner) worst.push(`${v.name}@e${era}: ${mine} (cap ${Math.round(cap)})`);
        }
      }
    }
    if (CPDBG) console.log(worst.join('\n'));
  }, 120_000);

  it('lit lots glow: doorways, hatches, shop openings or windows light up at night on every variant', () => {
    for (const v of HOME_VARIANTS) {
      let best = 0;
      for (let seed = 0; seed < 12; seed++) best = Math.max(best, maxEmis(build(v.fn, { st: v.types[0], seed, era: v.eras[0], style: STYLE[v.eras[0]], lit: 0.75 })));
      expect(best, `${v.name}: some night light`).toBeGreaterThan(0.3);
    }
  });

  it('stilt house leans out over whichever side faces water and stays clean', () => {
    for (let side = 0; side < 4; side++) {
      const water = [0, 1, 2, 3].map((k) => k === side);
      for (let seed = 0; seed < 4; seed++) {
        const o: Opts = { seed, water, tiles: streetTiles(seed % 2 === 1) };
        const b = build(buildStiltHouse, o);
        check(`stilt water=${side} seed=${seed}`, b, 4, 3, 1, 1);
        const lot = mkLot(o, { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() });
        expect(pickHomeVariant('house', { ...lot, r: (s: number) => (s === 434 ? 0.1 : lot.r(s)) }, 'mixed')).toBe(buildStiltHouse);
      }
    }
  });

  it('deterministic: the same lot builds the same geometry', () => {
    for (const v of HOME_VARIANTS) {
      const o: Opts = { st: v.types[0], seed: 3, era: v.eras[0], style: STYLE[v.eras[0]] };
      const a = build(v.fn, o), b = build(v.fn, o);
      expect(a.s.pos, v.name).toEqual(b.s.pos);
      expect(a.e.emis, v.name).toEqual(b.e.emis);
    }
  });

  it('picker: several designs per era, base kept on 35-50% of lots, old town stays period / terracotta', () => {
    // minimum distinct picks per era (the base counts as one), dry lots in a mixed district
    const MIN: Record<string, number[]> = {
      house: [5, 6],
      villa: [5, 5, 4, 3, 3],
      townhouse: [3, 4],
      apartment: [3, 3],
    };
    const dummy = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
    for (const [st, mins] of Object.entries(MIN) as [StructureType, number[]][]) {
      mins.forEach((min, i) => {
        const era = i + 1;
        const picks = new Map<LotBuilder | null, number>();
        const n = 400;
        for (let seed = 0; seed < n; seed++) {
          const lot = mkLot({ st, seed, era, style: STYLE[era], tiles: streetTiles(seed % 2 === 1) }, dummy);
          const p = pickHomeVariant(st, lot, 'mixed');
          picks.set(p, (picks.get(p) ?? 0) + 1);
        }
        expect(picks.size, `${st} era ${era}: distinct designs`).toBeGreaterThanOrEqual(min);
        const baseShare = (picks.get(null) ?? 0) / n;
        expect(baseShare, `${st} era ${era}: base share`).toBeGreaterThanOrEqual(0.35);
        expect(baseShare, `${st} era ${era}: base share`).toBeLessThanOrEqual(0.5);
      });
    }
    // later-era houses / rows keep their own (already varied) builders
    for (const st of ['house', 'townhouse', 'apartment'] as StructureType[]) {
      for (const era of [3, 4, 5]) expect(pickHomeVariant(st, mkLot({ st, seed: 1, era }, dummy), 'mixed')).toBeNull();
    }
    // old town: only the terracotta domus (house, era 2) or the base; rows always the base
    const terracotta = new Set(HOME_VARIANTS.filter((v) => ['domus', 'villaRustica', 'gatehouseManor'].includes(v.name)).map((v) => v.fn));
    for (let seed = 0; seed < 200; seed++) {
      for (const st of ['house', 'villa', 'townhouse', 'apartment'] as StructureType[]) {
        for (const era of [1, 2, 3, 4, 5]) {
          const p = pickHomeVariant(st, mkLot({ st, seed, era }, dummy), 'oldtown');
          if (p) expect(terracotta.has(p), `${st} era ${era} oldtown`).toBe(true);
        }
      }
    }
    // other structure types are never touched
    expect(pickHomeVariant('office_tower', mkLot({ seed: 1 }, dummy), 'mixed')).toBeNull();
  });

  it('variants differ: each era-1/2 type yields several triangle-count / height signatures', () => {
    for (const st of ['house', 'villa', 'townhouse', 'apartment'] as StructureType[]) {
      for (const era of [1, 2]) {
        const sigs = new Set<string>();
        for (let seed = 0; seed < 60; seed++) {
          const o: Opts = { st, seed, era, style: STYLE[era], tiles: streetTiles(seed % 2 === 1), level: 1 + (seed % 3) };
          const lot = mkLot(o, { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() });
          const fn = pickHomeVariant(st, lot, 'mixed') ?? MODULAR_BUILDERS[st as keyof typeof MODULAR_BUILDERS];
          const b = build(fn, o);
          let maxY = 0;
          for (let i = 1; i < b.s.pos.length; i += 3) maxY = Math.max(maxY, b.s.pos[i]);
          sigs.add(`${Math.round(verts(b) / 60)}|${Math.round(maxY * 4)}`);
        }
        expect(sigs.size, `${st} era ${era}: distinct looks`).toBeGreaterThanOrEqual(6);
      }
    }
  });
});
