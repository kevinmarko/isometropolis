/**
 * Utilities overhaul, workstream D: the 12 new utility models in utilityPlants.ts build finite,
 * non-degenerate geometry with no coplanar z-fighting, stay inside their lot and above ground at every rotation and
 * size, go fully dark when unlit, derelict or damaged, and keep a light that reads at night (far view) when powered.
 * Uses its own copy of the buildingVariety harness so the files merge independently; registry routing is tested
 * with the registry.
 *
 * Batches are built with LOD enabled, as the renderer does, and every check runs on the near view (core + lodNear)
 * and the far view (core + lodFar) separately.
 */
import { isSmokeEmis } from '../render3d/smoke.ts';
import { describe, expect, it } from 'vitest';
import type { StructureType, Tile } from '../types.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { Frame, Lot, Style, frontRot, hash01, localSides } from '../render3d/buildings/kit.ts';
import { UTILITY_PLANT_BUILDERS, UtilityPlantStructureType, landfillFillBucket } from '../render3d/buildings/utilityPlants.ts';
import { getFixedMultiTileDims } from '../sim/constants.ts';
import type { VisualDistrict } from '../render3d/buildings/districtStyle.ts';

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

type View = 'near' | 'far' | 'all';
const KEYS = ['s', 'e', 'g', 'm'] as const;

/** The batches drawn in one LOD view: near = core + lodNear, far = core + lodFar, all = every batch. */
function views(r: Built, view: View): GeoBatch[] {
  const out: GeoBatch[] = [];
  for (const k of KEYS) {
    const bat = r.b[k];
    out.push(bat);
    if (view !== 'far' && bat.lodNear) out.push(bat.lodNear);
    if (view !== 'near' && bat.lodFar) out.push(bat.lodFar);
  }
  return out;
}
const VIEWS: View[] = ['near', 'far'];

function build(
  fn: (lot: Lot) => void,
  o: { st?: StructureType; tiles?: Tile[][]; tx?: number; ty?: number; seed: number; style?: Style; era?: number; lit?: number; abandoned?: boolean; district?: VisualDistrict; level?: number; density?: number; w?: number; h?: number; water?: boolean[]; rot?: number; damaged?: boolean }
): Built {
  const tiles = o.tiles ?? mkTiles();
  const tx = o.tx ?? 5, ty = o.ty ?? 5, w = o.w ?? 1, h = o.h ?? 1;
  const mk = (): GeoBatch => new GeoBatch().enableLod();
  const b = { s: mk(), e: mk(), g: mk(), m: mk() };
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
    waterSides: localSides(o.water ?? none, rot),
    waterWorld: o.water ?? none,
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
function coplanarHits(bats: GeoBatch[]): number {
  interface T { n: number[]; d: number; v: number[]; c: number[]; bb: number[] }
  const buckets = new Map<string, T[]>();
  for (const bat of bats) {
    for (let i = 0; i < bat.pos.length; i += 9) {
      if (isSmokeEmis(bat.emis[i / 3])) continue; // animated smoke puffs never z-fight
      const v = Array.from(bat.pos.slice(i, i + 9)), n = Array.from(bat.nor.slice(i, i + 3));
      const d = n[0] * v[0] + n[1] * v[1] + n[2] * v[2];
      const rec: T = { n, d, v, c: Array.from(bat.col.slice(i, i + 3)), bb: [Math.min(v[0], v[3], v[6]), Math.max(v[0], v[3], v[6]), Math.min(v[1], v[4], v[7]), Math.max(v[1], v[4], v[7]), Math.min(v[2], v[5], v[8]), Math.max(v[2], v[5], v[8])] };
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
        if (overlap(pa, [pr(q.v, 0), pr(q.v, 3), pr(q.v, 6)]) > 1e-3) hits++;
      }
    }
  }
  return hits;
}

/** Finite, non-degenerate, enough geometry and no coplanar overlap, on each LOD view. Returns problem strings. */
function check(label: string, r: Built, expectGeometry = true): string[] {
  const out: string[] = [];
  let tris = 0;
  for (const bat of views(r, 'all')) {
    tris += bat.pos.length / 9;
    for (let i = 0; i < bat.pos.length; i++) {
      if (!Number.isFinite(bat.pos[i])) { out.push(`${label}: non-finite coordinate at index ${i}`); break; }
    }
    for (let i = 0; i < bat.pos.length; i += 9) {
      const ax = bat.pos[i + 3] - bat.pos[i], ay = bat.pos[i + 4] - bat.pos[i + 1], az = bat.pos[i + 5] - bat.pos[i + 2];
      const bx = bat.pos[i + 6] - bat.pos[i], by = bat.pos[i + 7] - bat.pos[i + 1], bz = bat.pos[i + 8] - bat.pos[i + 2];
      const a2 = Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
      if (!(a2 > 1e-8)) { out.push(`${label}: degenerate triangle at vertex ${i / 3}`); break; }
    }
  }
  if (expectGeometry && tris <= 20) out.push(`${label}: geometry (${tris} tris)`);
  for (const v of VIEWS) {
    const hits = coplanarHits(views(r, v));
    if (hits !== 0) out.push(`${label}: ${hits} coplanar z-fighting pair(s) in ${v} view`);
  }
  return out;
}

function maxEmis(bats: GeoBatch[]): number {
  let m = 0;
  for (const bat of bats) for (const e of bat.emis) if (!isSmokeEmis(e)) m = Math.max(m, e); // animated smoke tags (>= 16) are not light
  return m;
}

/** Assert once; the message lists up to 12 offenders (each already names design, rotation and size). */
function expectNone(problems: string[]): void {
  expect(problems.length, problems.slice(0, 12).join('\n') + (problems.length > 12 ? `\n... ${problems.length - 12} more` : '')).toBe(0);
}

/** World-space bounds on every batch (LOD ones included): inside the lot +-0.02 and never below ground, except `reach` metres over the water side. */
function inside(label: string, r: Built, tx: number, ty: number, w: number, h: number, waterSide = -1): string[] {
  const reach = 0.95;
  const lo = [tx - 0.02, ty - 0.02];
  const hi = [tx + w + 0.02 + (waterSide === 1 ? reach : 0), ty + h + 0.02 + (waterSide === 0 ? reach : 0)];
  const out: string[] = [];
  for (const bat of views(r, 'all')) {
    for (let i = 0; i < bat.pos.length; i += 3) {
      const x = bat.pos[i], y = bat.pos[i + 1], z = bat.pos[i + 2];
      let bad = '';
      if (x < lo[0]) bad = `minX ${x}`;
      else if (x > hi[0]) bad = `maxX ${x}`;
      else if (z < lo[1]) bad = `minZ ${z}`;
      else if (z > hi[1]) bad = `maxZ ${z}`;
      else if (waterSide < 0 && y < -0.005) bad = `minY ${y}`;
      if (bad) { out.push(`${label}: outside lot, ${bad} at vertex ${i / 3}`); break; }
    }
  }
  return out;
}


const TYPES = Object.keys(UTILITY_PLANT_BUILDERS) as UtilityPlantStructureType[];
/** Near-view triangle budget per model (the biggest, the 3x3 nuclear plant, sits well under it). */
const TRI_BUDGET: Record<string, number> = { default: 3500, nuclear_plant: 6000, landfill: 4500, solar_farm: 5000 };

function dims(st: UtilityPlantStructureType): [number, number] {
  const d = getFixedMultiTileDims(st);
  return d ? [d.w, d.h] : [1, 1];
}
function shapes(st: UtilityPlantStructureType): [number, number][] {
  const [w, h] = dims(st);
  return w === h ? [[w, h]] : [[w, h], [h, w]];
}
const ERAS = [1, 3, 5];

describe('utilities overhaul D: 3D models', () => {
  it('covers all 14 utility plant structure types (including compost_yard and plasma_gasifier)', () => {
    expect(TYPES.length).toBe(14);
  });

  it('clean, inside the lot and grounded at every rotation, era and footprint', () => {
    const problems: string[] = [];
    for (const st of TYPES) {
      for (const [w, h] of shapes(st)) {
        for (let rot = 0; rot < 4; rot++) {
          for (const era of ERAS) {
            const label = `${st} ${w}x${h} rot=${rot} era=${era}`;
            const r = build(UTILITY_PLANT_BUILDERS[st], { st, seed: era, tx: 4, ty: 4, w, h, era, rot, level: 2 });
            problems.push(...check(label, r), ...inside(label, r, 4, 4, w, h));
          }
        }
      }
    }
    expectNone(problems);
  }, 120_000);

  it('street / corner lots, and water-facing sides for pump and outfall', () => {
    const problems: string[] = [];
    for (const st of TYPES) {
      const [w, h] = dims(st);
      for (const corner of [false, true]) {
        const tx = 4, ty = 6 - h;
        const label = `${st} street corner=${corner}`;
        const r = build(UTILITY_PLANT_BUILDERS[st], { st, seed: 2, tx, ty, w, h, era: 3, tiles: streetTiles(corner) });
        problems.push(...check(label, r), ...inside(label, r, tx, ty, w, h));
      }
      for (let side = 0; side < 4; side++) {
        const water = [false, false, false, false];
        water[side] = true;
        const label = `${st} water side ${side}`;
        const r = build(UTILITY_PLANT_BUILDERS[st], { st, seed: 3, tx: 4, ty: 4, w, h, era: 3, rot: 0, water });
        problems.push(...check(label, r), ...inside(label, r, 4, 4, w, h, side));
      }
    }
    expectNone(problems);
  }, 120_000);

  it('derelict and damaged lots stay clean and inside the lot', () => {
    const problems: string[] = [];
    for (const st of TYPES) {
      const [w, h] = dims(st);
      for (const flag of ['abandoned', 'damaged'] as const) {
        const label = `${st} ${flag}`;
        const r = build(UTILITY_PLANT_BUILDERS[st], { st, seed: 1, tx: 4, ty: 4, w, h, era: 3, [flag]: true });
        problems.push(...check(label, r), ...inside(label, r, 4, 4, w, h));
      }
    }
    expectNone(problems);
  }, 60_000);

  it('dark lots are dark; powered lots keep an e >= 0.9 light outside detail() in near and far views', () => {
    const problems: string[] = [];
    for (const st of TYPES) {
      const [w, h] = dims(st);
      for (const era of ERAS) {
        const o = { st, seed: era, tx: 4, ty: 4, w, h, era };
        const tag = `${st} era=${era}`;
        const fn = UTILITY_PLANT_BUILDERS[st];
        const dark = maxEmis(views(build(fn, { ...o, lit: 0 }), 'all'));
        if (dark !== 0) problems.push(`${tag}: unlit emissive ${dark}`);
        const derelict = maxEmis(views(build(fn, { ...o, abandoned: true }), 'all'));
        if (derelict !== 0) problems.push(`${tag}: derelict emissive ${derelict}`);
        const damaged = maxEmis(views(build(fn, { ...o, damaged: true, lit: 0.2 }), 'all'));
        if (damaged !== 0) problems.push(`${tag}: damaged emissive ${damaged}`);
        const powered = build(fn, { ...o, lit: 0.75 });
        for (const v of VIEWS) {
          const e = maxEmis(views(powered, v));
          if (e < 0.9) problems.push(`${tag}: powered ${v} view brightest e=${e} < 0.9`);
        }
      }
    }
    expectNone(problems);
  }, 60_000);

  it('stays under the triangle budget', () => {
    const problems: string[] = [];
    for (const st of TYPES) {
      const [w, h] = dims(st);
      for (const era of ERAS) {
        const r = build(UTILITY_PLANT_BUILDERS[st], { st, seed: 5, tx: 4, ty: 4, w, h, era, level: 3 });
        const near = views(r, 'near').reduce((a, b) => a + b.pos.length / 9, 0);
        const cap = TRI_BUDGET[st] ?? TRI_BUDGET.default;
        if (near > cap) problems.push(`${st} era=${era}: ${near} near tris > ${cap}`);
      }
    }
    expectNone(problems);
  });

  it('landfill mound grows with landfillFill (bucketed) and stays inside the lot', () => {
    const topY = (fill: number | undefined): number => {
      const tiles = mkTiles();
      if (fill !== undefined) tiles[4][4].landfillFill = fill;
      const r = build(UTILITY_PLANT_BUILDERS.landfill, { st: 'landfill', seed: 1, tx: 4, ty: 4, w: 3, h: 3, era: 3, tiles, lit: 0 });
      expect(inside('landfill', r, 4, 4, 3, 3)).toEqual([]);
      let m = 0;
      for (const bat of views(r, 'all')) for (let i = 1; i < bat.pos.length; i += 3) m = Math.max(m, bat.pos[i]);
      return m;
    };
    const heights = [0, 20, 40, 60, 80, 100].map((f) => topY(f));
    for (let i = 1; i < heights.length; i++) expect(heights[i], `fill step ${i}`).toBeGreaterThan(heights[i - 1]);
    expect(topY(undefined)).toBeCloseTo(heights[0], 6);
    expect(landfillFillBucket(NaN)).toBe(0);
    expect(landfillFillBucket(55)).toBe(landfillFillBucket(58));
    expect(landfillFillBucket(0)).not.toBe(landfillFillBucket(100));
  });
});
