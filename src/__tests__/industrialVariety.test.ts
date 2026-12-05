/**
 * AD5 round 5 (docs/features/building-variety.md): the industrial and port designs in industrialVariants.ts build
 * finite, non-degenerate geometry with no coplanar z-fighting, stay inside their lot (quays may reach over the
 * water), go fully dark when unlit, derelict or damaged, keep a light that reads at night when powered, and are
 * actually picked by the registry. Uses its own copy of the buildingVariety harness so the two files merge
 * independently.
 *
 * Batches are built with LOD enabled, as the renderer does, and every check runs on the near view (core + lodNear)
 * and the far view (core + lodFar) separately: the far view has no detail() geometry yet must still keep a bright
 * light. Each loop collects problems into a list and asserts once, so a failure names the design, rotation and
 * coordinate without paying for one expect() call per vertex.
 */
import { isSmokeEmis } from '../render3d/smoke.ts';
import { describe, expect, it } from 'vitest';
import type { StructureType, Tile } from '../types.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { Frame, Lot, Style, frontRot, hash01, localSides } from '../render3d/buildings/kit.ts';
import { BUILDING_BUILDERS } from '../render3d/buildings/registry.ts';
import {
  buildBondedWarehouse,
  buildDaylightFactory,
  buildDistributionCentre,
  buildMaltings,
  buildQuonsetWorkshop,
  buildTankFarm,
  buildTextileMill,
  buildWorkingQuay,
} from '../render3d/buildings/industrialVariants.ts';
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

type Builder = (lot: Lot) => void;

/** Street along the front; water row behind it (world +Z beyond the street) for port lots. */
function waterTiles(side: 0 | 1): Tile[][] {
  const t = mkTiles();
  if (side === 0) {
    for (let x = 0; x < N; x++) for (let y = 7; y < N; y++) Object.assign(t[y][x], { terrain: 'water', elevation: 0 });
    for (let y = 0; y < N; y++) t[y][3].structure = 'road';
  } else {
    for (let y = 0; y < N; y++) for (let x = 7; x < N; x++) Object.assign(t[y][x], { terrain: 'water', elevation: 0 });
    for (let x = 0; x < N; x++) t[4][x].structure = 'road';
  }
  return t;
}

const SIZES: [number, number][] = [[1, 1], [2, 1], [2, 2]];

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

const LAND: [string, Builder, number[]][] = [
  ['textileMill', buildTextileMill, [2, 3]],
  ['daylightFactory', buildDaylightFactory, [3, 4]],
  ['distributionCentre', buildDistributionCentre, [4, 5]],
  ['quonsetWorkshop', buildQuonsetWorkshop, [3, 5]],
  ['maltings', buildMaltings, [2, 4]],
  ['bondedWarehouse', buildBondedWarehouse, [2, 3]],
  ['tankFarm', buildTankFarm, [4, 5]],
];

describe('AD5 round 5: industrial and port variety', () => {
  it('land designs: clean, inside the lot, grounded on 1x1 / 2x1 / 2x2 street and corner lots', () => {
    const problems: string[] = [];
    for (const [name, fn, eras] of LAND) {
      for (const [w, h] of SIZES) {
        for (const corner of [false, true]) {
          for (let seed = 0; seed < 3; seed++) {
            const era = eras[seed % eras.length];
            const tx = 4, ty = 6 - h;
            const label = `${name} ${w}x${h} corner=${corner} era=${era} seed=${seed}`;
            const r = build(fn, { seed, tx, ty, w, h, era, level: 1 + seed, tiles: streetTiles(corner) });
            problems.push(...check(label, r), ...inside(label, r, tx, ty, w, h));
          }
        }
      }
    }
    expectNone(problems);
  }, 120_000);

  it('land designs: clean and inside the lot at all 4 rotations on 1x1, 1x2, 2x1 and 2x2 lots', () => {
    const problems: string[] = [];
    for (const [name, fn, eras] of LAND) {
      for (const [w, h] of [[1, 1], [1, 2], [2, 1], [2, 2]] as [number, number][]) {
        for (let rot = 0; rot < 4; rot++) {
          for (let seed = 0; seed < 2; seed++) {
            const era = eras[seed % eras.length];
            const label = `${name} ${w}x${h} rot=${rot} era=${era} seed=${seed}`;
            const r = build(fn, { seed, tx: 4, ty: 4, w, h, era, level: 1 + seed * 2, rot });
            problems.push(...check(label, r), ...inside(label, r, 4, 4, w, h));
          }
        }
      }
    }
    expectNone(problems);
  }, 120_000);

  it('working quay: clean on front- and side-water lots; crane and boats only reach over the water', () => {
    const problems: string[] = [];
    for (const side of [0, 1] as const) {
      for (const [w, h] of [[1, 1], [2, 1], [1, 2]] as [number, number][]) {
        for (let seed = 0; seed < 4; seed++) {
          // lot touching the water on world side `side`
          const tx = side === 1 ? 7 - w : 5, ty = side === 0 ? 7 - h : 5;
          const water = [side === 0, side === 1, false, false];
          const label = `workingQuay side=${side} ${w}x${h} seed=${seed}`;
          const r = build(buildWorkingQuay, { st: 'quay', seed, tx, ty, w, h, era: 3 + (seed % 3), tiles: waterTiles(side), water, district: 'port' });
          problems.push(...check(label, r), ...inside(label, r, tx, ty, w, h, side));
        }
      }
    }
    expectNone(problems);
  }, 60_000);

  it('dark lots: nothing emissive when unlit, derelict or damaged; powered keeps an e >= 0.9 light outside detail() (far view)', () => {
    const all: [string, Builder, number][] = [...LAND.map(([n, f, e]) => [n, f, e[0]] as [string, Builder, number]), ['workingQuay', buildWorkingQuay, 4]];
    const problems: string[] = [];
    for (const [name, fn, era] of all) {
      for (const [w, h] of [...SIZES, [1, 2]] as [number, number][]) {
        for (let seed = 0; seed < 3; seed++) {
          const quay = name === 'workingQuay';
          const o = quay
            ? { st: 'quay' as StructureType, seed, tx: 5, ty: 7 - h, w, h, era, tiles: waterTiles(0), water: [true, false, false, false] }
            : { seed, tx: 4, ty: 6 - h, w, h, era, tiles: streetTiles(false) };
          const tag = `${name} ${w}x${h} seed=${seed}`;
          // dark means dark in every LOD batch, not just the core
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
    }
    expectNone(problems);
  }, 60_000);

  it('registry routes factory / warehouse / workshop / granary / quay lots to the new designs part of the time', () => {
    // Fingerprint each design by its triangle count on a fixed lot, then count which fingerprints the registry
    // produces over many seeds. Every new design must appear, and the base design must survive somewhere too.
    const cases: { st: StructureType; district: VisualDistrict; era: number; style: Style; expect: [string, Builder][]; water?: boolean }[] = [
      { st: 'factory', district: 'mixed', era: 3, style: 'brick', expect: [['textileMill', buildTextileMill], ['daylightFactory', buildDaylightFactory]] },
      { st: 'warehouse', district: 'mixed', era: 4, style: 'brick', expect: [['distributionCentre', buildDistributionCentre]] },
      { st: 'warehouse', district: 'port', era: 3, style: 'brick', expect: [['bondedWarehouse', buildBondedWarehouse]] },
      { st: 'warehouse', district: 'port', era: 5, style: 'glass', expect: [['tankFarm', buildTankFarm]] },
      { st: 'workshop', district: 'mixed', era: 4, style: 'brick', expect: [['quonsetWorkshop', buildQuonsetWorkshop]] },
      { st: 'granary', district: 'mixed', era: 3, style: 'brick', expect: [['maltings', buildMaltings]] },
      { st: 'quay', district: 'port', era: 4, style: 'brick', expect: [['workingQuay', buildWorkingQuay]], water: true },
    ];
    const tris = (r: Built): number => views(r, 'all').reduce((a, b) => a + b.pos.length / 9, 0);
    for (const c of cases) {
      const seen = new Map<number, number>();
      const want = new Map<string, number>();
      for (let seed = 0; seed < 60; seed++) {
        const o = c.water
          ? { st: c.st, seed, tx: 5, ty: 6, era: c.era, style: c.style, district: c.district, tiles: waterTiles(0), water: [true, false, false, false] }
          : { st: c.st, seed, tx: 4, ty: 5, era: c.era, style: c.style, district: c.district, tiles: streetTiles(false) };
        const n = tris(build(BUILDING_BUILDERS[c.st as keyof typeof BUILDING_BUILDERS], o));
        seen.set(n, (seen.get(n) ?? 0) + 1);
        for (const [name, fn] of c.expect) if (tris(build(fn, o)) === n) want.set(name, (want.get(name) ?? 0) + 1);
      }
      for (const [name] of c.expect) expect(want.get(name) ?? 0, `${c.st}/${c.district}/era${c.era}: ${name} picked`).toBeGreaterThan(3);
      const picked = [...want.values()].reduce((a, b) => a + b, 0);
      expect(picked, `${c.st}/${c.district}/era${c.era}: base design kept too`).toBeLessThan(60);
    }
  }, 120_000);
});
